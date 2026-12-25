import * as THREE from 'three';
import * as POSE from './poses.js';
import { CatBody, STALK_SPEED, WALK, TROT, RUN, wrapAngle, smooth } from './motion.js';
import { ROAM_RADIUS, BALL_R } from './room.js';

// The cat's mind. A handful of needs rise and fall; whenever the cat has nothing to do it picks the
// behaviour that suits them best. Each behaviour is a generator that runs a step per frame and can be
// dropped at any point when something more interesting happens.

// `hold` marks poses that are kept until another command.
export const ACTIONS = {
  sit: { label: 'Sit', key: 's', hold: true },
  lie: { label: 'Lie down', key: 'l', hold: true },
  loaf: { label: 'Loaf', key: 'f', hold: true },
  sleep: { label: 'Sleep', key: 'z', hold: true },
  groom: { label: 'Groom', key: 'g' },
  stretch: { label: 'Stretch', key: 't' },
  roll: { label: 'Roll over', key: 'r' },
  jump: { label: 'Jump', key: 'j' },
  pounce: { label: 'Pounce', key: 'p' },
  climb: { label: 'Climb', key: 'c' },
  scratch: { label: 'Scratch', key: 'x' },
  zoom: { label: 'Zoomies', key: 'q' },
  meow: { label: 'Meow', key: 'm', overlay: true },
  purr: { label: 'Purr', key: 'u', overlay: true },
};

// How much one behaviour matters while it runs. Only something more important interrupts it.
const IDLE = 0;
const BUSY = 1;
const TOLD = 2;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const DOWN = new Set(['lie', 'loaf', 'nap', 'curl', 'side', 'roll']); // postures with the body on the ground
const HOLDS = { sit: POSE.SIT, lie: POSE.LIE, loaf: POSE.LOAF, nap: POSE.NAP, curl: POSE.CURL, side: POSE.SIDE };

export class CatController {
  constructor(cat, audio, room, viewer) {
    this.cat = cat;
    this.audio = audio;
    this.room = room;
    this.viewer = viewer; // where the person is, in world space: the camera
    this.body = new CatBody(cat, room);
    this.target = vec(0, 0, 2.5); // the laser dot
    this.follow = true;
    this.onStatus = () => {};
    this.status = '';

    // Needs, from 0 (content) to 1 (urgent) — except energy, which runs the other way.
    this.needs = { energy: 0.85, hunger: 0.35, thirst: 0.3, play: 0.7, affection: 0.4, hygiene: 0.3, claws: 0.4 };
    this.last = {}; // when each behaviour last ran, to avoid repeats
    this.posture = 'stand';
    this.time = 0;

    this.dot = { last: this.target.clone(), speed: 0, still: 99, seen: false, bored: 0 };
    this.pets = { heat: 0, t: 99 };
    this.waiting = null; // a command that arrived mid-leap
    this.run('settleIn', this.watch(4), IDLE, 'Settling in');
  }

  // ---------- Commands ----------

  /** Do something by name (see ACTIONS). */
  do(name) {
    if (!ACTIONS[name]) return;
    if (name === 'meow') return this.meow();
    if (name === 'purr') return void (this.purrFor = 4, this.audio.purr(4));
    if (ACTIONS[name].hold && this.current.name === name && this.current.level === TOLD) return this.call(); // pressing a held pose again releases it
    const script = {
      sit: () => this.hold('sit'), lie: () => this.hold('lie'), loaf: () => this.hold('loaf'),
      sleep: () => this.sleep(Infinity, null), groom: () => this.groom(), stretch: () => this.stretch(),
      roll: () => this.rollOver(), jump: () => this.hop(), pounce: () => this.pounceNow(),
      climb: () => this.climb(), scratch: () => this.scratch(), zoom: () => this.zoomies(),
    }[name];
    this.command(name, script);
  }

  /** Call the cat, to a spot on the floor or a perch if one is given. */
  call(to = null) {
    if (to?.r) this.command('climb', () => this.climb(to));
    else this.command('come', () => this.come(to ? to.clone() : null));
  }

  feed() {
    this.room.food = 1;
    this.command('eat', () => this.eat(), 'Heard the food');
  }

  throwBall() {
    this.room.ball.toss();
    this.needs.play = Math.max(this.needs.play, 0.6);
    this.command('ball', () => this.playBall());
  }

  pet() {
    this.pets.heat += 1;
    this.pets.t = 0;
    this.needs.affection = clamp(this.needs.affection - 0.09);
    if (this.pets.heat > 9) {
      // Every cat has its limit.
      this.pets.heat = 0;
      this.purrFor = 0;
      this.command('enough', () => this.hadEnough());
      return;
    }
    this.purrFor = 3.5;
    if (this.purring < 0.1) this.audio.purr(3.5);
    if (this.current.level === IDLE && !this.body.leap && !['petted', 'sleep'].includes(this.current.name)) this.run('petted', this.petted(), BUSY, 'Enjoying that');
  }

  scare() { this.command('scared', () => this.startle()); }

  meow() {
    this.body.meow();
    this.audio.meow();
  }

  command(name, script, status) {
    if (this.body.leap) this.waiting = { name, script, status }; // nothing can be done about it in mid-air
    else this.run(name, script(), TOLD, status);
  }

  run(name, script, level, status) {
    const { body } = this;
    // Whatever the last behaviour was doing with the body stops here.
    body.halt();
    body.face = null;
    body.gaze = null;
    body.pursuit = false;
    body.sleeping = false;
    body.arousal = body.lash = body.twitch = body.wiggle = body.squint = body.mood = body.puff = 0;
    for (const r of body.reach) r.on = false;
    if (this.posture === 'roll') this.posture = 'side';
    body.setPose(HOLDS[this.posture] ?? POSE.STAND, 6);
    this.current = { name, script, level, t: 0 };
    this.last[name] = this.time;
    this.say(status ?? this.status);
  }

  say(text) {
    const name = this.current.name;
    if (text === this.status && name === this.shown) return;
    this.status = text;
    this.shown = name;
    this.onStatus(text, name);
  }

  // ---------- Every frame ----------

  update(dt) {
    if (dt <= 0) return;
    this.time += dt;
    this.dt = dt;
    this.room.update(dt);
    this.sense(dt);
    this.live(dt);

    if (this.waiting && !this.body.leap) {
      const { name, script, status } = this.waiting;
      this.waiting = null;
      this.run(name, script(), TOLD, status);
    }
    this.react();
    this.current.t += dt;
    if (this.current.script.next().done) this.choose();

    this.purrFor = Math.max(0, (this.purrFor ?? 0) - dt);
    this.purring = this.body.purr += ((this.purrFor > 0 ? 1 : 0) - this.body.purr) * (1 - Math.exp(-dt * 4));
    this.body.update(dt);
    if (!this.body.perch && !this.body.airborne) {
      const { pos, heading, speed } = this.body;
      for (const along of [0.16, -0.05, -0.28]) this.room.ball.shove(pos.x + Math.sin(heading) * along, pos.z + Math.cos(heading) * along, 0.13, speed);
    }
  }

  /** Watch the dot. */
  sense(dt) {
    const { dot, target } = this;
    const moved = target.distanceTo(dot.last);
    dot.speed += (moved / dt - dot.speed) * (1 - Math.exp(-dt * 9));
    dot.last.copy(target);
    if (moved > 0.004) { dot.still = 0; dot.seen = true; } else dot.still += dt;
    this.pets.t += dt;
    if (this.pets.t > 1.5) this.pets.heat = Math.max(0, this.pets.heat - dt * 0.6);
  }

  /** Needs drift with time and with what the cat is up to. */
  live(dt) {
    const n = this.needs;
    const add = (key, perSecond) => { n[key] = clamp(n[key] + perSecond * dt); };
    const asleep = this.body.sleeping;
    const effort = this.body.speed / RUN;
    add('energy', asleep ? 1 / 70 : DOWN.has(this.posture) ? 1 / 400 : -1 / 420 - effort / 50);
    add('hunger', asleep ? 1 / 600 : 1 / 260);
    add('thirst', 1 / 240 + effort / 120);
    add('play', asleep ? 1 / 200 : 1 / 130);
    add('affection', 1 / 220);
    add('hygiene', 1 / 170);
    add('claws', 1 / 190);
  }

  /** Does the dot deserve dropping what the cat is doing? */
  react() {
    const { dot, body, current } = this;
    if (!this.follow || !dot.seen || current.level > IDLE || body.leap) return;
    if (body.sleeping) {
      // Only something lively and close wakes a sleeping cat.
      const stir = dot.speed > 0.8 && body.distanceTo(this.target) < 1.6;
      this.stir = Math.max(0, (this.stir ?? 0) + (stir ? this.dt : -this.dt * 0.3));
      if (this.stir < 1.2) return;
      this.stir = 0;
    }
    if (dot.still > 0.1 || dot.speed < 0.15 || this.time < dot.bored) return;
    this.run('hunt', this.hunt(), BUSY, 'Spotted something');
  }

  /** Pick the behaviour that best suits how the cat feels. */
  choose() {
    const n = this.needs;
    const tired = 1 - n.energy;
    const perched = !!this.body.perch;
    const options = {
      eat: [n.hunger > 0.5 ? n.hunger * 1.35 : 0, () => this.eat()],
      drink: [n.thirst > 0.45 ? n.thirst * 1.15 : 0, () => this.drink()],
      sleep: [tired > 0.4 ? tired * 1.5 : 0, () => this.sleep(rand(35, 60), perched || Math.random() < 0.25 ? null : 'bed')],
      groom: [n.hygiene * 0.95, () => this.groom()],
      scratch: [n.claws * 0.85, () => this.scratch()],
      ball: [n.play * n.energy * 0.95, () => this.playBall()],
      zoom: [n.play > 0.8 && n.energy > 0.75 ? 0.75 : 0, () => this.zoomies()],
      visit: [n.affection * 0.85, () => this.visit()],
      climb: [perched ? 0 : 0.45, () => this.climb()],
      explore: [0.42 + 0.15 * n.energy, () => this.explore()],
      watch: [0.42, () => this.watch(rand(5, 11))],
      loaf: [0.3 + 0.4 * tired, () => this.hold(pick(['loaf', 'lie', 'lie', 'side']), rand(9, 18))],
      roll: [0.12 + 0.25 * n.affection, () => this.rollOver()],
    };
    let best = null;
    let top = -Infinity;
    for (const [name, [score, script]] of Object.entries(options)) {
      if (score <= 0) continue;
      const since = this.time - (this.last[name] ?? -999);
      const total = score + rand(0, 0.32) - 0.6 * Math.exp(-since / 35);
      if (total > top) { top = total; best = [name, script]; }
    }
    this.run(best[0], best[1](), IDLE);
  }

  // ---------- Building blocks ----------

  *wait(seconds) {
    for (let t = 0; t < seconds; t += this.dt) yield;
  }

  /** Move between postures the way a cat does: through the ones in between. */
  *settle(to, rate = 5) {
    const { body } = this;
    const from = this.posture;
    if (from === to) return;
    if (DOWN.has(to) && !DOWN.has(from)) {
      while (body.speed > 0.1) { body.halt(); yield; }
      if (from === 'stand') {
        body.setPose(POSE.LOWERING, 6);
        yield* this.wait(0.4);
      }
    }
    if ((DOWN.has(from) && from !== 'lie' && to !== 'lie') || (DOWN.has(from) && !DOWN.has(to))) {
      // Gather the legs underneath first.
      this.posture = 'lie';
      body.setPose(POSE.LIE, 5.5);
      yield* this.wait(from === 'lie' ? 0 : 0.6);
    }
    if (to === 'stand') {
      if (DOWN.has(from)) {
        body.setPose(POSE.LOWERING, 7);
        yield* this.wait(0.3);
      }
      this.posture = 'stand';
      body.setPose(POSE.STAND, 6.5);
      while (!body.standing) yield;
      return;
    }
    while (to === 'sit' && body.speed > 0.1) { body.halt(); yield; }
    this.posture = to;
    if (HOLDS[to]) body.setPose(HOLDS[to], rate);
    yield* this.wait(0.7);
  }

  /** Turn to face a point, on the spot. */
  *turnTo(point, within = 0.18) {
    const { body } = this;
    yield* this.settle('stand');
    for (let t = 0; t < 2.5; t += this.dt) {
      body.face = body.headingTo(point);
      if (Math.abs(wrapAngle(body.face - body.heading)) < within) break;
      yield;
    }
  }

  /** Walk to a point, which may move. Gives up if it is not getting there. */
  *walkTo(point, speed = WALK, stop = 0.12) {
    const { body } = this;
    yield* this.settle('stand');
    if (body.perch) yield* this.climbDown(point);
    let best = Infinity;
    let stuck = 0;
    while (stuck < 3) {
      const left = body.distanceTo(point);
      if (left <= stop) break;
      if (left < best - 0.03) { best = left; stuck = 0; } else stuck += this.dt;
      body.go(point.x, point.z, typeof speed === 'function' ? speed(left) : speed, stop);
      yield;
    }
    body.halt();
  }

  *stopMoving() {
    this.body.halt();
    while (this.body.speed > 0.05) yield;
  }

  *leapTo(to, options) {
    const { body } = this;
    yield* this.settle('stand');
    body.jump(to, options);
    while (body.leap) yield;
    this.posture = 'stand';
  }

  /** The spot on the floor from which to jump to or from the low perch, on whichever side suits `near`. */
  takeOff(near) {
    const { low, high } = this.room;
    const away = Math.atan2(low.x - high.x, low.z - high.z);
    const spots = [-0.9, -0.2, 0.5, 1.1].map((a) => vec(low.x + Math.sin(away + a) * (low.r + 0.62), 0, low.z + Math.cos(away + a) * (low.r + 0.62)));
    return spots.reduce((a, b) => (a.distanceTo(near) < b.distanceTo(near) ? a : b));
  }

  *climbDown(toward = this.body.pos) {
    const { body, room } = this;
    this.say('Climbing down');
    if (body.perch === room.high) yield* this.leapTo(room.low, { perch: room.low, clear: 0.1, gather: 0.7 });
    if (body.perch) yield* this.leapTo(this.takeOff(vec(toward.x, 0, toward.z)), { clear: 0.08, gather: 0.55 });
  }

  /** Somewhere on open floor. */
  somewhere(far = ROAM_RADIUS - 1) {
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(Math.random()) * far;
      const p = vec(Math.sin(a) * r, 0, Math.cos(a) * r);
      if (this.isOpen(p) && this.body.distanceTo(p) > 1) return p;
    }
    return vec(0, 0, 1);
  }

  isOpen(p) { return this.room.obstacles.every((o) => Math.hypot(p.x - o.x, p.z - o.z) > o.r + 0.3); }

  /** The nearest floor to a point that is not under the furniture. */
  reachable(point) {
    const p = vec(point.x, 0, point.z);
    for (const o of this.room.obstacles) {
      const dx = p.x - o.x;
      const dz = p.z - o.z;
      const d = Math.hypot(dx, dz) || 1e-3;
      if (d < o.r + 0.1) { p.x = o.x + (dx / d) * (o.r + 0.12); p.z = o.z + (dz / d) * (o.r + 0.12); }
    }
    const d = Math.hypot(p.x, p.z);
    return d > ROAM_RADIUS ? p.multiplyScalar(ROAM_RADIUS / d) : p;
  }

  /** A point a little way around the room at about head height, to glance at. */
  glancePoint() {
    const { body } = this;
    if (Math.random() < 0.3) return this.viewer;
    if (this.follow && this.dot.still < 4) return this.target;
    if (Math.random() < 0.25) return this.room.ball.pos;
    const a = body.heading + rand(-1.2, 1.2);
    return vec(body.pos.x + Math.sin(a) * 3, body.pos.y + rand(0, 0.9), body.pos.z + Math.cos(a) * 3);
  }

  /** Look about for a while, holding the current posture. */
  *lookAround(seconds) {
    const { body } = this;
    let next = 0;
    for (let t = 0; t < seconds; t += this.dt) {
      if (t >= next) {
        const at = this.glancePoint();
        body.gaze = at;
        next = t + rand(1.2, 4);
        // Eye contact and a slow blink: as near as a cat comes to a smile.
        this.blinkAt = at === this.viewer && Math.random() < 0.6 ? t + 0.7 : Infinity;
      }
      body.squint = Math.sin(Math.PI * clamp((t - this.blinkAt) / 1.3));
      yield;
    }
    body.squint = 0;
  }

  // ---------- Behaviours ----------

  *watch(seconds) {
    this.say('Watching the room');
    yield* this.settle('sit');
    yield* this.lookAround(seconds);
  }

  *hold(name, seconds = Infinity) {
    this.say({ sit: 'Sitting', lie: 'Lying down', loaf: 'Loafing', side: 'Sprawled out' }[name]);
    yield* this.settle(name, 4.5);
    yield* this.lookAround(seconds);
  }

  *explore() {
    const { body } = this;
    this.say('Exploring');
    const stops = 1 + Math.floor(rand(1, 3.5));
    for (let i = 0; i < stops; i++) {
      const p = this.somewhere();
      body.mood = Math.random() < 0.4 ? 1 : 0;
      yield* this.walkTo(p, rand(0.75, 1.05));
      yield* this.stopMoving();
      if (Math.random() < 0.65) yield* this.sniff(rand(1.2, 2.6));
      else yield* this.lookAround(rand(1, 2.5));
    }
  }

  *sniff(seconds) {
    const { body } = this;
    for (let t = 0; t < seconds; t += this.dt) {
      // Sniffs come in quick bursts
      const s = Math.sin(t * 24) * (Math.sin(t * 2.6) > -0.2 ? 1 : 0);
      body.setPose({ ...POSE.SNIFF, headPitch: POSE.SNIFF.headPitch + 0.035 * s, headYaw: 0.3 * Math.sin(t * 1.5) }, 9);
      yield;
    }
    body.setPose(POSE.STAND, 6);
    yield* this.wait(0.35);
  }

  /** Come when called: up goes the tail, over it trots, and it sits down to see what this is about. */
  *come(to) {
    const { body, viewer } = this;
    this.say('Coming!');
    body.gaze = to ?? viewer;
    yield* this.wait(0.25);
    const goal = to ? this.reachable(to) : null;
    if (!goal) {
      yield* this.settle('stand');
      yield* this.lookAround(2.5);
      return;
    }
    if (body.distanceTo(goal) > 0.3) {
      body.mood = 1;
      yield* this.walkTo(goal, (left) => (left > 1.3 ? TROT : WALK), 0.15);
      yield* this.stopMoving();
    }
    body.gaze = viewer;
    yield* this.turnTo(viewer, 0.5);
    if (Math.random() < 0.35) this.meow();
    yield* this.watch(rand(3, 6));
  }

  /** Seek out the person: walk over, sit, look up, ask for attention. */
  *visit() {
    const { body, viewer } = this;
    this.say('Wants attention');
    this.needs.affection *= 0.75;
    const toward = Math.atan2(viewer.x - body.pos.x * 0.4, viewer.z);
    const goal = this.reachable(vec(Math.sin(toward) * 2, 0, Math.cos(toward) * 2));
    body.mood = 1;
    yield* this.walkTo(goal, WALK);
    yield* this.stopMoving();
    body.gaze = viewer;
    yield* this.turnTo(viewer, 0.25);
    yield* this.settle('sit');
    this.meow();
    yield* this.lookAround(rand(4, 7));
    if (Math.random() < 0.45) yield* this.rollOver();
  }

  *petted() {
    const { body } = this;
    // Leans into the hand: head up, eyes closed, tail aloft.
    while (this.pets.t < 2.2) {
      const push = Math.sin(this.current.t * 2.6);
      body.mood = 1;
      body.squint = 0.9;
      const base = HOLDS[this.posture] ?? POSE.STAND;
      const down = DOWN.has(this.posture);
      body.setPose({
        ...base, look: 0, lock: down ? base.lock : 1, headPitch: (down ? base.headPitch : -0.25) - 0.08 * push,
        headTilt: base.headTilt + 0.22 * push, headYaw: base.headYaw + 0.15 * push, y: base.y + (this.posture === 'stand' ? 0.012 * push : 0),
      }, 6);
      yield;
    }
    body.setPose(HOLDS[this.posture] ?? POSE.STAND, 6);
    if (this.posture === 'stand' && Math.random() < 0.4) yield* this.rollOver();
    yield* this.lookAround(2);
  }

  /** Overstimulated: ears back, tail lashing, and off it goes. */
  *hadEnough() {
    const { body, viewer } = this;
    this.say('Had enough');
    body.lash = 1;
    body.gaze = viewer;
    body.arousal = 0.8;
    yield* this.settle('stand');
    body.setPose({ ...POSE.STAND, ears: -1, y: -0.04 }, 9);
    yield* this.wait(1.1);
    const away = vec(-body.pos.x, 0, -1.2 - Math.random());
    body.gaze = null;
    yield* this.walkTo(this.reachable(away), WALK * 1.15, 0.3);
    yield* this.stopMoving();
    body.lash = 0.6;
    yield* this.settle('sit');
    yield* this.wait(1.5);
    yield* this.groom(); // hurt dignity is best washed off
  }

  /** Arched back, fur on end, a hop sideways. */
  *startle() {
    const { body, viewer } = this;
    this.say('Startled!');
    if (body.perch) return;
    body.gaze = viewer;
    body.arousal = 1;
    body.puff = 1;
    this.posture = 'stand';
    const side = body.heading + (Math.random() < 0.5 ? 1 : -1) * Math.PI / 2;
    const to = this.reachable(vec(body.pos.x + Math.sin(side) * 0.55 - Math.sin(body.heading) * 0.3, 0, body.pos.z + Math.cos(side) * 0.55 - Math.cos(body.heading) * 0.3));
    body.setPose(POSE.SCARED, 22);
    yield* this.wait(0.12);
    body.jump(to, { clear: 0.3, gather: 0, aim: false });
    while (body.leap) yield;
    body.setPose(POSE.SCARED, 14);
    yield* this.wait(1.8);
    body.puff = 0;
    yield* this.walkTo(this.somewhere(), RUN, 0.4);
    yield* this.stopMoving();
    body.gaze = viewer;
    yield* this.watch(4);
  }

  *stretch() {
    const { body } = this;
    this.say('Streeetching');
    yield* this.settle('stand');
    yield* this.stopMoving();
    const from = this.time;
    while (this.time - from < 2.4) {
      const t = this.time - from;
      const yawn = smooth((t - 0.6) / 0.5) * (1 - smooth((t - 1.7) / 0.5));
      body.setPose({ ...POSE.BOW, headPitch: -0.3 - 0.25 * yawn, eyes: 0.5 + 0.5 * yawn, mouth: yawn, ears: -0.4 * yawn }, 5);
      yield;
    }
    body.setPose(POSE.STAND, 5);
    yield* this.wait(0.5);
    body.setPose(POSE.ARCH, 4.5);
    yield* this.wait(1.4);
    body.setPose(POSE.STAND, 5);
    yield* this.wait(0.6);
  }

  *rollOver() {
    const { body } = this;
    this.say('Rolling around');
    if (body.perch) { yield* this.hold('side', 5); return; }
    yield* this.settle('side', 5);
    yield* this.wait(0.3);
    this.posture = 'roll';
    const from = this.time;
    while (this.time - from < 4) {
      const t = this.time - from;
      body.setPose(POSE.rollPose(Math.sin(t * 2.6), 0.28 * Math.sin(t * 4.1)), 5.5);
      yield;
    }
    this.posture = 'side';
    body.setPose(POSE.SIDE, 5);
    yield* this.lookAround(rand(1.5, 4));
    yield* this.settle('lie');
  }

  *groom() {
    const { body, cat } = this;
    this.say('Grooming');
    yield* this.settle('sit');
    const paw = body.reach[1];
    const rounds = 2 + Math.floor(rand(0, 2));
    for (let i = 0; i < rounds; i++) {
      // Lick the paw…
      let from = this.time;
      while (this.time - from < 1.9) {
        body.setPose(POSE.lickPaw(Math.sin((this.time - from) * 21)), 9);
        yield;
      }
      // …then wipe it over the ear and down the cheek.
      from = this.time;
      while (this.time - from < 2.4) {
        const down = (1 - Math.cos((this.time - from) * 5.2)) / 2;
        body.setPose(POSE.wipeFace(down), 8);
        paw.on = true;
        paw.pitch = 0.9;
        cat.head.localToWorld(paw.pos.set(0.085, 0.085 - 0.13 * down, 0.02 + 0.09 * down));
        paw.pos.y -= 0.03;
        yield;
      }
      paw.on = false;
    }
    const from = this.time;
    while (this.time - from < 3.4) {
      body.setPose(POSE.lickFlank(Math.sin((this.time - from) * 13)), 6);
      yield;
    }
    this.needs.hygiene = 0;
    body.setPose(POSE.SIT, 5);
    yield* this.wait(0.8);
  }

  /** Find a place, knead it, turn round, lie down, drift off. */
  *sleep(seconds, where) {
    const { body, room } = this;
    this.say('Sleepy');
    if (where === 'bed') {
      yield* this.walkTo(room.bed, WALK * 0.8, 0.1);
      yield* this.stopMoving();
      yield* this.knead(3.5);
      // The customary turn on the spot
      const start = body.heading;
      for (const a of [2, 4, 6]) {
        body.face = wrapAngle(start + a);
        while (Math.abs(wrapAngle(body.face - body.heading)) > 0.3) yield;
      }
      body.face = null;
    }
    yield* this.settle('lie', 4);
    const from = this.time;
    while (this.time - from < 1.8) { // eyelids getting heavy
      body.squint = 0.4 + 0.45 * smooth((this.time - from) / 1.8);
      yield;
    }
    const pose = body.perch ? 'nap' : pick(['curl', 'curl', 'nap']);
    yield* this.settle(pose, 2.6);
    this.say('Sleeping… zzz');
    body.squint = 0;
    body.sleeping = true;
    for (let t = 0; t < seconds; t += this.dt) {
      // Now and then a dream sets the paws twitching.
      const dream = Math.sin(t * 0.45) > 0.86 ? 0.07 * Math.sin(t * 31) * Math.sin(t * 7) : 0;
      const p = HOLDS[pose];
      body.setPose({ ...p, legs: p.legs.map((a, i) => (i % 3 === 2 ? a + dream * 2 : a)), headPitch: p.headPitch + dream * 0.2 }, dream ? 18 : 2.6);
      if (seconds !== Infinity && this.needs.energy > 0.97 && t > 12) break;
      yield;
    }
    body.sleeping = false;
    this.say('Waking up');
    yield* this.settle('lie', 3.5);
    yield* this.lookAround(1.5);
    yield* this.stretch();
  }

  *knead(seconds) {
    const { body, cat } = this;
    this.say('Making biscuits');
    this.purrFor = seconds + 1;
    this.audio.purr(seconds);
    const from = this.time;
    const home = [0, 1].map((i) => body.footHome(cat.legs[i], 0.03, vec(0, 0, 0)));
    while (this.time - from < seconds) {
      body.squint = 0.6;
      for (const i of [0, 1]) {
        const push = Math.sin((this.time - from) * 5 + i * Math.PI);
        body.reach[i].on = true;
        body.reach[i].pos.copy(home[i]);
        body.reach[i].pos.y += 0.05 * Math.max(0, push);
        body.reach[i].pitch = 0.5 * Math.max(0, push);
      }
      body.setPose({ ...POSE.STAND, y: -0.05, pitch: 0.08, look: 0.3, headPitch: 0.3, roll: 0.03 * Math.sin((this.time - from) * 5) }, 8);
      yield;
    }
    body.reach[0].on = body.reach[1].on = false;
    body.squint = 0;
  }

  /** Stand at a bowl. */
  *toBowl(at) {
    const { body } = this;
    const from = Math.atan2(clamp(body.pos.x - at.x, -0.8, 0.8) + 0.001, Math.max(0.8, body.pos.z - at.z));
    const spot = (d) => vec(at.x + Math.sin(from) * d, 0, at.z + Math.cos(from) * d);
    yield* this.walkTo(spot(0.95), WALK, 0.15);
    body.gaze = vec(at.x, 0.05, at.z);
    yield* this.turnTo(at);
    yield* this.walkTo(spot(0.51), 0.5, 0.05);
    yield* this.stopMoving();
    yield* this.turnTo(at, 0.08);
  }

  *eat() {
    const { body, room, viewer } = this;
    this.say('Hungry');
    yield* this.toBowl(room.foodAt);
    if (room.food < 0.05) {
      this.say('The bowl is empty!');
      yield* this.sniff(1.2);
      body.gaze = viewer;
      yield* this.turnTo(viewer, 0.5);
      yield* this.settle('sit');
      for (let i = 0; i < 3 && room.food < 0.05; i++) {
        this.meow();
        yield* this.lookAround(rand(1.6, 2.8));
      }
      if (room.food < 0.05) { this.needs.hunger = Math.min(this.needs.hunger, 0.55); return; }
      yield* this.toBowl(room.foodAt);
    }
    this.say('Eating');
    const from = this.time;
    while (this.time - from < 9 && room.food > 0 && this.needs.hunger > 0.02) {
      // Dip for a mouthful, then lift the head a little and chew.
      const t = (this.time - from) % 2.1;
      const chew = t > 0.55 ? Math.max(0, Math.sin((t - 0.55) * 22)) : 0;
      const up = smooth((t - 0.45) / 0.25) * (1 - smooth((t - 1.8) / 0.3));
      body.setPose({ ...POSE.EAT, neck: POSE.EAT.neck - 0.22 * up, headPitch: POSE.EAT.headPitch - 0.1 * up + 0.03 * chew, headTilt: 0.12 * up, mouth: t < 0.45 ? 0.4 : 0.14 * chew }, 9);
      room.food -= this.dt * 0.07;
      this.needs.hunger = clamp(this.needs.hunger - this.dt * 0.1);
      yield;
    }
    this.needs.hygiene = clamp(this.needs.hygiene + 0.4); // a wash comes after dinner
    body.setPose(POSE.STAND, 6);
    yield* this.wait(0.5);
  }

  *drink() {
    const { body, room } = this;
    this.say('Thirsty');
    yield* this.toBowl(room.waterAt);
    this.say('Drinking');
    const from = this.time;
    while (this.time - from < 6 && this.needs.thirst > 0.02) {
      const lap = Math.sin((this.time - from) * 22); // three or four laps a second
      body.setPose({ ...POSE.EAT, headPitch: POSE.EAT.headPitch + 0.03 * lap, mouth: 0.12 + 0.12 * lap }, 9);
      this.needs.thirst = clamp(this.needs.thirst - this.dt * 0.16);
      yield;
    }
    body.setPose(POSE.STAND, 6);
    yield* this.wait(0.5);
  }

  *scratch() {
    const { body, room } = this;
    this.say('Off to the scratching post');
    const post = room.high;
    const from = 0.35; // the open side of the tall post
    const spot = (d) => vec(post.x + Math.sin(from) * d, 0, post.z + Math.cos(from) * d);
    yield* this.walkTo(spot(0.95), WALK, 0.12);
    yield* this.turnTo(post);
    yield* this.walkTo(spot(0.44), 0.45, 0.05);
    yield* this.stopMoving();
    yield* this.turnTo(post, 0.08);
    this.say('Sharpening claws');
    body.setPose(POSE.REAR, 6.5);
    const start = this.time;
    while (this.time - start < 4.5) {
      const t = this.time - start;
      const face = body.heading;
      for (const i of [0, 1]) {
        // Reach up, hook in, drag down; one paw after the other.
        const c = (t * 1.7 + i * 0.5) % 1;
        const down = c < 0.65 ? c / 0.65 : 1 - (c - 0.65) / 0.35;
        const off = c > 0.65 ? 0.045 * Math.sin((Math.PI * (c - 0.65)) / 0.35) : 0;
        const side = (i ? -1 : 1) * 0.045;
        const r = body.reach[i];
        r.on = t > 0.25;
        r.pitch = -1.45;
        r.pos.set(
          post.x - Math.sin(face) * (0.11 + off) + Math.cos(face) * side,
          0.88 - 0.17 * down,
          post.z - Math.cos(face) * (0.11 + off) - Math.sin(face) * side,
        );
      }
      body.setPose({ ...POSE.REAR, yaw: 0.04 * Math.sin(t * 10.7), y: POSE.REAR.y - 0.015 * Math.sin(t * 21) }, 7);
      yield;
    }
    body.reach[0].on = body.reach[1].on = false;
    this.needs.claws = 0;
    body.setPose(POSE.STAND, 7);
    yield* this.wait(0.8);
  }

  *climb(to = null) {
    const { body, room } = this;
    const goal = to ?? (body.perch === room.high ? room.low : body.perch === room.low || Math.random() < 0.65 ? room.high : room.low);
    this.say('Climbing the cat tree');
    if (goal !== body.perch) {
      if (!body.perch) {
        const spot = this.takeOff(body.pos);
        yield* this.walkTo(spot, WALK, 0.08);
        yield* this.stopMoving();
        body.gaze = vec(room.low.x, room.low.y, room.low.z);
        yield* this.turnTo(room.low, 0.1);
        yield* this.leapTo(room.low, { perch: room.low, gather: 0.6 });
      } else if (body.perch === room.high) {
        yield* this.leapTo(room.low, { perch: room.low, clear: 0.1, gather: 0.7 });
      }
      if (goal === room.high) {
        yield* this.wait(0.4);
        yield* this.leapTo(room.high, { perch: room.high, gather: 0.65 });
      }
    }
    this.say('Surveying its kingdom');
    yield* this.turnTo(this.viewer, 0.4);
    yield* this.settle(pick(['sit', 'lie', 'loaf']), 4.5);
    yield* this.lookAround(rand(8, 16));
  }

  *zoomies() {
    const { body } = this;
    this.say('Zoomies!');
    body.arousal = 0.9;
    yield* this.settle('stand');
    if (body.perch) yield* this.climbDown();
    let side = Math.random() < 0.5 ? 1 : -1;
    let angle = Math.atan2(body.pos.x, body.pos.z);
    for (let i = 0; i < 6; i++) {
      // Tear round the room, doubling back now and then.
      if (Math.random() < 0.25) side = -side;
      angle += side * rand(1.3, 2.1);
      const p = this.reachable(vec(Math.sin(angle) * rand(1.8, 2.7), 0, Math.cos(angle) * rand(1.6, 2.4)));
      yield* this.walkTo(p, RUN, 0.55);
    }
    yield* this.stopMoving();
    this.needs.play = clamp(this.needs.play - 0.45);
    this.say('As if nothing happened');
    yield* this.settle('sit');
    yield* this.lookAround(3);
  }

  *hop() {
    const { body } = this;
    this.say('Jumping');
    if (body.perch) { yield* this.climbDown(); return; }
    const ahead = this.reachable(vec(body.pos.x + Math.sin(body.heading) * 0.35, 0, body.pos.z + Math.cos(body.heading) * 0.35));
    yield* this.stopMoving();
    yield* this.leapTo(ahead, { clear: 0.85, gather: 0.5 });
    yield* this.wait(0.3);
  }

  // ---------- Hunting ----------

  /** Creep, wiggle and spring at a point that may move until the last moment. */
  *pounceOn(getPoint) {
    const { body } = this;
    body.halt();
    body.arousal = 1;
    this.say('Getting ready…');
    const wait = rand(0.55, 1.1);
    for (let t = 0; t < wait; t += this.dt) {
      const at = getPoint();
      body.gaze = at;
      body.face = body.headingTo(at);
      body.setPose({ ...POSE.STALK, y: -0.17, pitch: 0.12 }, 8);
      body.wiggle = smooth(t / 0.3);
      yield;
    }
    body.wiggle = 0;
    const at = getPoint();
    // Land with the forepaws on the prey, not the middle of the body.
    const d = body.distanceTo(at);
    const h = body.headingTo(at);
    const go = clamp(d - 0.27, 0.12, 1.9);
    this.say('Pouncing!');
    body.jump(this.reachable(vec(body.pos.x + Math.sin(h) * go, 0, body.pos.z + Math.cos(h) * go)), { clear: 0.16 + 0.12 * go, gather: 0.14 });
    while (body.leap) yield;
    this.posture = 'stand';
    this.needs.play = clamp(this.needs.play - 0.13);
    const now = getPoint();
    return Math.hypot(now.x - body.pos.x - Math.sin(body.heading) * 0.3, now.z - body.pos.z - Math.cos(body.heading) * 0.3) < 0.28;
  }

  /** Swat at something just in front, with whichever paw is nearer. */
  *bat(getPoint, onHit) {
    const { body } = this;
    const at = getPoint();
    const i = wrapAngle(body.headingTo(at) - body.heading) > 0 ? 1 : 0; // FL is on the -x side
    const r = body.reach[i];
    const start = vec(0, 0, 0).copy(body.feet[i].pos);
    const end = getPoint().clone();
    let struck = false;
    for (let t = 0; t < 0.42; t += this.dt) {
      const u = t / 0.42;
      // Lift, then strike down and across.
      const strike = smooth((u - 0.35) / 0.3);
      r.on = u < 0.85;
      r.pitch = 0.9 * (1 - strike);
      r.pos.lerpVectors(start, end, 0.45 + 0.55 * strike);
      r.pos.y = 0.27 * (1 - strike) + 0.02;
      if (!struck && u > 0.6) { struck = true; onHit?.(i); }
      yield;
    }
    r.on = false;
    yield* this.wait(0.12);
  }

  *hunt() {
    const { body, dot } = this;
    const spot = () => this.reachable(this.target);
    body.gaze = this.target;
    body.pursuit = true;
    body.arousal = 0.7;
    yield* this.wait(0.3);

    // Not in the mood: just keep an eye on it, and stroll after it if it goes far.
    if (this.needs.play < 0.22 || this.needs.energy < 0.12) {
      this.say('Watching the dot');
      body.arousal = 0.3;
      while (dot.still < 5) {
        if (!body.perch && body.distanceTo(this.target) > 2.4) yield* this.walkTo(spot(), WALK * 0.8, 1.2);
        yield* this.settle('sit');
        body.gaze = this.target;
        body.pursuit = true;
        yield* this.wait(1);
      }
      dot.bored = this.time + 8;
      return;
    }

    if (body.perch) {
      // Watch from above first; then it is too much to resist.
      yield* this.wait(rand(0.8, 1.8));
      yield* this.climbDown(this.target);
    }
    yield* this.settle('stand');
    let ready = 0; // time spent within range
    while (this.follow) {
      body.gaze = this.target;
      body.pursuit = true;
      const d = body.distanceTo(spot());
      if (dot.still > 6 || this.needs.play < 0.08) break;

      if (d > 1.9 || (dot.speed > 1.6 && d > 1)) {
        // Chase
        ready = 0;
        body.arousal = 0.85;
        body.setPose(POSE.STAND, 7);
        const p = spot();
        body.go(p.x, p.z, dot.speed > 0.7 || d > 3 ? RUN : TROT, 0.8);
        this.say('Chasing');
        yield;
      } else if (d > 1.05) {
        // Stalk: flat to the floor, freezing now and then.
        body.arousal = 1;
        body.twitch = 0.6;
        body.setPose(POSE.STALK, 6);
        this.say('Stalking');
        const p = spot();
        const frozen = Math.sin(this.time * 1.3) + Math.sin(this.time * 2.9) > 0.9;
        if (frozen) body.halt();
        else body.go(p.x, p.z, STALK_SPEED, 1);
        body.face = frozen ? body.headingTo(p) : null;
        ready += this.dt;
        if (ready > 3.5 && dot.still > 0.3) {
          yield* this.catchDot(spot);
          ready = 0;
        }
        yield;
      } else if (d > 0.52) {
        yield* this.catchDot(spot);
        ready = 0;
      } else {
        body.halt();
        body.face = body.headingTo(spot());
        body.setPose({ ...POSE.STALK, y: -0.09 }, 8);
        this.say('Batting at it');
        if (Math.abs(wrapAngle(body.face - body.heading)) < 0.6 && d > 0.2) {
          yield* this.bat(() => vec(this.target.x, 0, this.target.z));
          this.needs.play = clamp(this.needs.play - 0.03);
          yield* this.wait(rand(0.1, 0.6));
        } else {
          // It is right underneath: back off by turning round after it.
          if (d < 0.2) { const h = body.heading; yield* this.walkTo(vec(body.pos.x + Math.sin(h + 1) * 0.6, 0, body.pos.z + Math.cos(h + 1) * 0.6), 0.7, 0.2); }
          yield;
        }
      }
    }
    body.twitch = 0;
    body.pursuit = false;
    body.arousal = 0.2;
    body.setPose(POSE.STAND, 6);
    dot.bored = this.time + (this.needs.play < 0.1 ? 10 : 1);
    this.say('Lost interest');
    yield* this.watch(rand(2, 4));
  }

  *catchDot(spot) {
    const { body } = this;
    body.twitch = 0.6;
    const caught = yield* this.pounceOn(spot);
    body.pursuit = true;
    if (!caught) return;
    this.say('Got it?');
    body.setPose(POSE.PIN, 11);
    body.twitch = 1;
    yield* this.wait(rand(0.7, 1.3));
    body.setPose(POSE.STAND, 7);
    yield* this.wait(0.3);
  }

  *pounceNow() {
    const { body } = this;
    yield* this.settle('stand');
    if (body.perch) yield* this.climbDown(this.target);
    yield* this.stopMoving();
    // At the dot if it is in range, or else at something only the cat can see.
    const d = body.distanceTo(this.target);
    const dotNear = this.follow && d > 0.4 && d < 2.3;
    const at = dotNear ? null : vec(body.pos.x + Math.sin(body.heading) * 1.1, 0, body.pos.z + Math.cos(body.heading) * 1.1);
    yield* this.catchDot(() => at ?? this.reachable(this.target));
  }

  *playBall() {
    const { body, room } = this;
    const { ball } = room;
    this.say('Eyeing the ball');
    body.gaze = ball.pos;
    body.pursuit = true;
    body.arousal = 0.7;
    yield* this.settle('stand');
    if (body.perch) yield* this.climbDown(ball.pos);
    const goes = 3 + Math.floor(rand(0, 4));
    for (let i = 0; i < goes; i++) {
      const at = () => vec(ball.pos.x, 0, ball.pos.z);
      let chase = 0;
      // Get within reach, creeping the last stretch if it is lying still.
      while (body.distanceTo(ball.pos) > 0.5 && chase < 9) {
        body.gaze = ball.pos;
        body.pursuit = true;
        chase += this.dt;
        const d = body.distanceTo(ball.pos);
        const still = ball.speed < 0.25;
        if (i === 0 && still && d < 1.35 && d > 0.75) {
          yield* this.pounceOn(at);
          ball.hit(body.heading + rand(-0.4, 0.4), rand(1.2, 2.2), 0.6);
          break;
        }
        this.say(still && d < 1.8 ? 'Stalking the ball' : 'Chasing the ball');
        body.setPose(still && d < 1.8 ? POSE.STALK : POSE.STAND, 7);
        body.go(ball.pos.x, ball.pos.z, still && d < 1.8 ? 0.55 : d > 1.6 ? RUN * 0.8 : TROT, 0.44);
        yield;
      }
      if (body.distanceTo(ball.pos) > 0.62) continue;
      yield* this.stopMoving();
      this.say('Batting the ball');
      body.setPose({ ...POSE.STALK, y: -0.07 }, 8);
      yield* this.turnToward(ball.pos, 0.5);
      yield* this.bat(() => vec(ball.pos.x, BALL_R, ball.pos.z), (paw) => {
        if (body.distanceTo(ball.pos) < 0.75) ball.hit(body.headingTo(ball.pos) + (paw ? -1 : 1) * rand(0.1, 0.7), rand(0.9, 2.6), rand(0, 0.7));
      });
      this.needs.play = clamp(this.needs.play - 0.09);
      yield* this.wait(rand(0.15, 0.7));
    }
    body.setPose(POSE.STAND, 6);
    body.pursuit = false;
    yield* this.watch(rand(2, 5));
  }

  /** Face a point without leaving the current pose. */
  *turnToward(point, within) {
    const { body } = this;
    for (let t = 0; t < 1.2; t += this.dt) {
      body.face = body.headingTo(point);
      if (Math.abs(wrapAngle(body.face - body.heading)) < within) return;
      yield;
    }
  }
}
