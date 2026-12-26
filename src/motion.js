import * as THREE from 'three';
import { STAND, SIT, BOW, GATHER, LAUNCH, LANDING, airPose } from './poses.js';
import { Gait } from './gait.js';
import { Legs, raise, clearance } from './legs.js';
import { Tail } from './tail.js';
import { GRAVITY } from './room.js';
import { clamp, lerp, smooth, reachOut, soften, wrapAngle, ease, spring, glide, swing, bridge, still } from './springs.js';

// The cat's body: turns intentions ("go there", "crouch", "look at that", "leap") into bone rotations.
// It knows nothing about why the cat does anything; that is decided in behavior.js.
//
// Nothing here snaps from one state to the next. Poses, glances, steps and leaps all start from however the body is moving
// at that moment and ease in and out of it, so each movement runs on into the next.

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const IDENTITY = new THREE.Quaternion();

// Some parts of a pose arrive before others, as they do in an animal: the eyes lead, and the back and tail follow.
const HASTE = { eyes: 1.6, mouth: 1.6, ears: 1.4, headPitch: 1.1, headYaw: 1.1, spine: 0.9, bend: 0.9, tailUp: 0.8, tailCurl: 0.8, tailWrap: 0.7, tailYaw: 0.7, slide: 2.2 };

/** How a leaping body is tilted, going up (or down) and forward at these speeds. */
const airPitch = (up, across) => clamp(-0.6 * Math.atan2(up, across + 1.1), -0.75, 0.42);

export class CatBody {
  constructor(cat, room) {
    this.cat = cat;
    this.room = room;
    this.pos = cat.root.position; // on whatever the cat is standing on
    this.heading = 0;
    this.speed = 0;
    this.accel = 0;
    this.spin = still(); // turning speed
    this.time = 0;

    // --- What the brain asks for ---
    this.goal = null; // { x, z, speed, stop }: where to walk
    this.face = null; // heading to turn to while standing
    this.target = STAND; // pose
    this.haste = 7; // how briskly to move into it
    this.gaze = null; // world-space point to look at
    this.pursuit = false; // follow the gaze point smoothly rather than in glances
    this.mouthTo = null; // world-space point to bring the mouth to
    this.arousal = 0; // widens the pupils
    this.mood = 0; // tail carriage on the move: 1 is the upright tail of a friendly cat
    this.lash = 0; // tail lashing: an irritated cat
    this.twitch = 0; // tail-tip flicks: a hunting cat
    this.puff = 0; // fur on end
    this.wiggle = 0; // hindquarters shuffle before a pounce
    this.purr = 0;
    this.squint = 0; // slow blink
    this.sleeping = false;
    this.perch = null; // the raised surface the cat is on
    this.leap = null;
    this.drift = new THREE.Vector3(); // how far a leap has carried the trunk since the last frame
    this.meowT = 0;
    this.meowFor = 0.75;
    this.meowWide = 1;

    // --- Body state ---
    this.pose = {};
    for (const [k, v] of Object.entries(STAND)) if (k !== 'ik') this.pose[k] = Array.isArray(v) ? v.map((x) => still(x)) : still(v);
    this.p = structuredClone(STAND); // the pose as it is at the moment, as plain numbers
    this.beats = {}; // quick rhythms on top of it (see `rhythm`)
    this.beat = { rate: 0, size: {}, phase: 0 };
    this.stance = { fore: 0, hind: 0 }; // how far the feet stand ahead of where they do in a plain stance
    this.gait = new Gait();
    this.curve = 0; // bend of each joint in the back along a turn
    this.toStop = 0; // distance left to run, as the feet expect it
    this.climb = 0; // upward speed
    this.headYaw = still();
    this.headPitch = still();
    this.eyeYaw = still();
    this.eyePitch = still();
    this.glance = { yaw: 0, pitch: 0 };
    this.stoop = still(); // what the neck and the trunk add to bring the mouth to something
    this.lean = still();
    this.chin = still(); // and how far it is tucked in to bring the face to a paw
    this.reached = { stoop: 0, lean: 0, chin: 0 };
    this.bank = 0; // how far it leans into a turn
    this.blinkT = 0;
    this.nextBlink = 2;
    this.earTurn = cat.ears.map(() => ({ to: 0, next: Math.random() * 3, x: still(), y: still(), z: still() }));
    this.pupil = still(0.3);
    this.breathing = 0;
    this.puffed = 0; // out of breath
    this.asleep = 0;
    this.shuffle = still();
    this.surge = still(); // rocks back to speed up, and forward to slow down
    this.lids = still();
    this.jaw = still();
    this.jiggle = { x: still(), y: still() };
    this.wind = { x: still(), y: still(), z: still() };
    this.whisk = still();
    this.float = still(); // the height of the shoulders on average
    this.legs = new Legs(this);
    this.tail = new Tail(this);
    this.fit();
  }

  /** Take the measure of the cat's body: how far it can stride, crouch and reach. To be called again when the breed changes. */
  fit() {
    const { legs, anatomy } = this.cat;
    const { J, probes, foreHome, hindHome, size } = anatomy;
    this.limb = (J.shoulder[1] + J.hip[1]) / 0.82; // length of the legs next to an ordinary cat's…
    this.pace = Math.sqrt(this.limb); // …and speed at the same gait, which goes with the square root of that
    this.drop = Math.min(...['hips', 'spine', 'chest'].map((k) => probes[k][0][1] - probes[k][1])) / 0.272; // room under the belly, likewise

    // Lying down, the paws stay where they stood and the body folds down behind them until the elbows rest on the floor.
    const under = (k) => probes[k][0][1] - 0.94 * probes[k][1];
    const elbow = Math.max(0, J.shoulder[1] - under('chest'));
    const behind = Math.sqrt(Math.max(0, legs[0].len1 ** 2 - elbow ** 2));
    const lie = J.wrist[2] - J.shoulder[2] + behind - 0.97 * legs[0].len2;
    this.prone = {
      pitch: -Math.atan2(under('hips') - under('chest'), probes.chest[0][2] - probes.hips[0][2]), // resting evenly from end to end
      z: lie, hind: J.hip[2] + lie + 0.13 * this.limb - hindHome[2],
    };

    // Sitting, the rump is on the floor and the back is as steep as straight forelegs make it.
    const turned = (from, to, a) => {
      const y = to[1] - from[1];
      const z = to[2] - from[2];
      return [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
    };
    const shoulder = (pitch, spine) => { // how far it is above and ahead of the hips
      const parts = [turned(J.hips, J.spine, pitch), turned(J.spine, J.chest, pitch + spine), turned(J.chest, J.shoulder, pitch + 2 * spine)];
      return [0, 1].map((k) => parts.reduce((sum, part) => sum + part[k], 0));
    };
    const rump = (a) => 0.94 * probes.hips[1] - turned(J.hips, probes.hips[0], a)[0]; // height of the hips when it is on the floor
    let [steep, level] = [-1.35, -0.1];
    for (let k = 0; k < 20; k++) {
      const a = (steep + level) / 2;
      if (rump(a) + shoulder(a, SIT.spine)[0] > 1.05 * J.shoulder[1]) steep = a; else level = a;
    }
    const z = -0.03 * size;
    this.seat = {
      pitch: level, z,
      fore: J.hips[2] + z + shoulder(level, SIT.spine)[1] - 0.02 * size - foreHome[2],
      hind: J.hips[2] + z + turned(J.hips, J.hip, level)[1] + 0.16 * this.limb - hindHome[2],
    };

    // Bowing, the chest comes down to the floor, however high the rump is.
    const brisket = (a) => turned(J.hips, J.spine, a)[0] + turned(J.spine, J.chest, a + BOW.spine)[0] + turned(J.chest, probes.chest[0], a + 2 * BOW.spine)[0] - 0.94 * probes.chest[1];
    [level, steep] = [0, 1.3];
    for (let k = 0; k < 20; k++) {
      const a = (steep + level) / 2;
      if (J.hips[1] + Math.min(brisket(a), shoulder(a, BOW.spine)[0] - 0.08 * size) < 0) steep = a; else level = a;
    }
    this.bow = level / BOW.pitch;

    // How far the forepaws are slid out in front in each of these. That is put right as they go down.
    this.ahead = { slide: 0, prone: 0, tuck: 0 };
  }

  /** The closer a cat is to the ground, the less it can tip its nose down. */
  tip(pitch) { return pitch > 0 ? lerp(Math.asin(Math.min(0.95, this.drop * Math.sin(pitch))), this.bow * pitch, this.p.slide) : pitch; }

  // ---------- Intentions ----------

  setPose(pose, rate = 7) {
    this.target = pose;
    this.haste = rate;
  }

  /**
   * A quick, regular movement on top of the pose, such as licking: `size` says how far each part of the pose swings, and
   * `rate` how fast, in radians a second. It fades in, and out again once it is no longer asked for.
   */
  rhythm(rate = 0, size = {}) {
    if (rate) this.beat.rate = rate;
    this.beat.size = size;
  }

  go(x, z, speed, stop = 0.12) {
    this.goal = { x, z, speed, stop };
    this.face = null;
  }

  halt() { this.goal = null; }

  headingTo(p) { return Math.atan2(p.x - this.pos.x, p.z - this.pos.z); }
  distanceTo(p) { return Math.hypot(p.x - this.pos.x, p.z - this.pos.z); }

  /** Up on all four feet, so able to walk. */
  get standing() { return this.p.down < 0.12 && this.p.y > -0.24 && this.legs.feet.every((f) => f.grip.v > 0.85); }
  get airborne() { return this.leap?.stage === 'air'; }
  /** Past the point of no return: the body is in the hands of the leap. */
  get leaping() { return !!this.leap && this.leap.stage !== 'gather'; }
  get reach() { return this.legs.reach; }
  /** How far a cat going down on its elbows has its forepaws out in front. */
  get out() { return Object.entries(this.ahead).reduce((sum, [k, far]) => sum + this.p[k] * far, 0); }
  get feet() { return this.legs.feet; }

  /** Crouch, spring, and land with the body centred on `to` ({ x, y, z }), clearing the higher end by `clear`. */
  jump(to, { clear = 0.2, gather = 0.42, perch = null, aim = true } = {}) {
    this.goal = null;
    this.leap = { stage: 'gather', t: 0, gather, to: new THREE.Vector3(to.x, to.y ?? 0, to.z), clear, perch, aim };
  }

  /** Open the mouth for a call that lasts so long, `wide` from 0 to 1. */
  meow(seconds = 0.75, wide = 1) {
    this.meowT = this.meowFor = seconds;
    this.meowWide = wide;
  }

  // ---------- Update ----------

  update(dt) {
    if (dt <= 0) return;
    this.time += dt;
    const height = this.pos.y + this.p.y * this.drop;
    this.updateLeap(dt);
    if (!this.leap || this.leap.stage === 'gather') this.travel(dt);
    const { spin, speed, pace, gait } = this;
    gait.update(speed / pace, spin.v / pace, this.cat.breed.gait, dt);
    this.updatePose(dt);
    this.climb += ((this.pos.y + this.p.y * this.drop - height) / dt - this.climb) * ease(dt, 30);
    this.updateTrunk(dt);
    this.updateHead(dt);
    this.updateFace(dt);
    this.legs.update(dt);
    this.tail.update(dt);

    // Fur streams back a little at speed and settles again, and stands on end in a fright.
    const { wind } = this;
    const { fur } = this.cat;
    fur.uWind.value.set(swing(wind.x, -spin.v * 0.05, 13, 0.4, dt), swing(wind.y, -this.climb * 0.12, 13, 0.4, dt), swing(wind.z, -speed * 0.08, 13, 0.4, dt));
    fur.uPuff.value += (this.puff - fur.uPuff.value) * ease(dt, this.puff > 0.1 ? 14 : 1.5);
    this.cat.root.updateMatrixWorld(true);
  }

  // ---------- Leaping ----------

  updateLeap(dt) {
    const j = this.leap;
    if (!j) return;
    j.t += dt;
    if (j.stage === 'gather') {
      if (j.aim) {
        this.setPose(GATHER, 9);
        this.gaze = j.to;
        this.face = this.headingTo(j.to);
      } else {
        this.face = this.heading; // sideways or backward, still facing the same way
      }
      const aimed = Math.abs(wrapAngle(this.face - this.heading)) < 0.12;
      const set = aimed && !this.feet.some((foot) => foot.swing); // facing the right way with all four feet under it
      if (j.t < j.gather || (!set && j.t < 2) || this.speed > 0.3) return;
      this.takeOff(j);
    }

    const { pos, pose, drop } = this;
    const t = j.t;
    if (j.stage === 'push' && t > j.push) j.stage = 'air';
    if (j.stage === 'air' && t > j.push + j.fall) {
      j.stage = 'land';
      this.perch = j.perch;
      this.setPose(LANDING, 15);
    }
    if (j.stage === 'land') {
      const run = j.slide(Math.min(t - j.push - j.fall, j.absorb));
      pos.set(j.from.x + j.way[0] * run.v, j.to.y, j.from.z + j.way[1] * run.v);
      if (t > j.push + j.fall + 0.1) this.setPose(STAND, 7);
      if (t < j.push + j.fall + j.absorb) return;
      this.leap = null;
      this.speed = this.accel = 0;
      return;
    }

    // Off the ground, or on the way off it: the trunk is where the push and then gravity have taken it.
    const fall = t - j.push;
    const run = fall < 0 ? j.along(t).v : j.start + j.across * fall;
    const up = fall < 0 ? j.up(t) : { v: j.tip + j.rise * fall - 0.5 * GRAVITY * fall * fall, d: j.rise - GRAVITY * fall, a: -GRAVITY };
    const whole = j.push + j.fall;
    const ground = j.from.y + (j.to.y - j.from.y) * reachOut(t / whole); // `pos` goes from one floor to the other, and the pose makes up the rest
    const before = pose.y.v;
    this.drift.copy(pos).setY(pos.y + before * drop);
    pos.set(j.from.x + j.way[0] * run, ground, j.from.z + j.way[1] * run);
    pose.y.v = (j.from.y + up.v - ground) / drop;
    this.drift.set(pos.x - this.drift.x, pos.y + pose.y.v * drop - this.drift.y, pos.z - this.drift.z);
    pose.y.d = (pose.y.v - before) / dt;
    pose.y.a = up.a / drop;
    this.heading = wrapAngle(j.heading + j.turn * reachOut(t / whole));
    // The body follows its own path through the air: nose up on the way up, nose down on the way down.
    // It is a little ahead of time in this, as the tilt takes a moment to follow.
    const pitch = airPitch(fall < 0 ? up.d : Math.max(up.d - 0.15 * GRAVITY, j.rise - GRAVITY * j.fall), j.across);
    if (fall < 0) this.setPose({ ...LAUNCH, pitch: LAUNCH.pitch + pitch }, 14);
    else this.setPose(airPose(smooth(1.25 * (fall / j.fall) - 0.1), pitch), 11);
  }

  /** Work the leap out: a push off the ground, a free fall, and a landing that uses up the speed that is left. */
  takeOff(j) {
    const { pos, pose, drop, limb } = this;
    const g = GRAVITY;
    const far = Math.hypot(j.to.x - pos.x, j.to.z - pos.z);
    const rise = j.to.y - pos.y;
    const tip = 0.055 * limb; // the legs drive it from the crouch until it is up on its toes
    const top = Math.max(0, rise) + Math.max(j.clear, tip + 0.04); // of the trunk, over where it stands now
    const crouch = { v: pose.y.v * drop, d: pose.y.d * drop, a: pose.y.a * drop };
    j.stage = 'push';
    j.t = 0;
    j.from = pos.clone();
    j.way = far > 1e-3 ? [(j.to.x - pos.x) / far, (j.to.z - pos.z) / far] : [0, 0];
    j.heading = this.heading;
    j.turn = wrapAngle(this.face - this.heading);
    j.tip = tip;
    j.rise = Math.sqrt(2 * g * (top - j.tip));
    j.push = clamp((2 * (j.tip - crouch.v)) / j.rise, 0.1, 0.24);
    j.absorb = 0.26;
    // It lands nose down, so the hips are still high when the forepaws touch. Were they not, the shoulders would be so low
    // that the forelegs had no room to take the weight. How far the nose is down depends on how steeply it falls, and that
    // on how far it falls.
    const { shoulder, hips } = this.cat.anatomy.J;
    j.high = 0;
    for (let k = 0; k < 3; k++) {
      const drop = Math.sqrt(2 * g * (top - rise - j.high));
      j.fall = (j.rise + drop) / g;
      j.across = far / (0.5 * j.push + j.fall + 0.5 * j.absorb);
      j.high = clamp(0.75 * (shoulder[2] - hips[2]) * Math.sin(this.tip(airPitch(-drop, j.across))), 0, 0.6 * (top - rise));
    }
    j.fall = (j.rise + Math.sqrt(2 * g * (top - rise - j.high))) / g;
    j.across = far / (0.5 * j.push + j.fall + 0.5 * j.absorb);
    j.start = 0.5 * j.across * j.push;
    j.up = bridge(crouch, { v: j.tip, d: j.rise, a: -g }, j.push);
    j.along = bridge(still(), { v: j.start, d: j.across, a: 0 }, j.push);
    j.slide = bridge({ v: far - 0.5 * j.across * j.absorb, d: j.across, a: 0 }, { v: far, d: 0, a: 0 }, j.absorb);
    this.perch = null;
    this.speed = this.accel = 0;
    this.spin = still();
  }

  /** Should this foot be on the ground now, whatever else it may be doing? */
  wantsDown(i) {
    const j = this.leap;
    const planted = this.target.ik[i] > 0.5 && Math.abs(this.p.roll) < 0.5 && !this.cramped(i); // not while it is still rolling over
    if (!j || j.stage === 'gather' || j.stage === 'land') return planted;
    const fore = i < 2;
    if (j.stage === 'push') return !fore || j.t < 0.4 * j.push; // the hind legs do the driving
    return j.push + j.fall - j.t < 0.2; // and the forelegs land first
  }

  /** Is there no room yet to put down a forepaw that hangs loose? */
  cramped(i) {
    const leg = this.cat.legs[i];
    const { p } = this;
    if (!leg.front || !this.feet[i].loose) return false;
    if (this.legs.onElbows) return Math.abs(p.roll) + Math.abs(p.bend) > 0.25; // the chest has to be the right way up first
    return leg.parent.localToWorld(v1.copy(leg.root)).y - this.pos.y < 0.5 * (leg.len1 + leg.len2);
  }

  /** How long a foot takes to get to the ground from where it is. */
  stepTime(foot, i) {
    const j = this.leap;
    if (j) return Math.max(0.07, j.push + j.fall - j.t) + (i < 2 ? 0 : 0.05);
    return clamp(0.2 + 0.7 * Math.abs(foot.pos.y - this.pos.y), 0.22, 0.5);
  }

  /** Where a foot comes down after a leap. */
  landing(leg, out) {
    const j = this.leap;
    out.set(leg.home.x, 0, leg.home.z + (leg.front ? 0.02 : 0.05) * this.limb).applyAxisAngle(UP, j.heading + j.turn);
    out.x += j.to.x;
    out.z += j.to.z;
    return this.legs.onto(out);
  }

  // ---------- Getting about ----------

  /** Turn an objective beyond a piece of furniture into the next point to steer for. */
  steerPoint(goal, out) {
    out.set(goal.x, 0, goal.z);
    const dx = goal.x - this.pos.x;
    const dz = goal.z - this.pos.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    let first = Infinity;
    for (const o of this.room.obstacles) {
      if (Math.hypot(goal.x - o.x, goal.z - o.z) < o.r) continue; // going to the thing itself
      const ox = o.x - this.pos.x;
      const oz = o.z - this.pos.z;
      const along = (ox * dx + oz * dz) / len;
      const side = (ox * dz - oz * dx) / len; // how far the obstacle sits to one side of the path
      if (along < 0 || along > len + o.r || Math.abs(side) >= o.r || along > first) continue;
      first = along;
      const s = side > 0 ? -1 : 1; // pass on the nearer side
      const clear = o.r * 1.18;
      out.set(o.x + (s * dz * clear) / len, 0, o.z - (s * dx * clear) / len);
    }
  }

  travel(dt) {
    const { pos, goal, pace } = this;
    let want = 0;
    let turn = 0;
    let slowing = 0; // how fast the speed asked for is itself falling
    let run = this.speed * 0.24 + this.speed ** 2 / 18; // how much further it goes: this far if it just stops
    if (goal && this.standing && !this.leap) {
      this.steerPoint(goal, v1);
      const left = this.distanceTo(goal);
      turn = wrapAngle(this.headingTo(v1) - this.heading);
      if (left < goal.stop) {
        this.goal = null;
      } else {
        // Slow down in time to stop, firmly at first and then ever more gently, and for sharp turns; start by turning on the spot.
        const brake = goal.speed > 1.5 ? 6 : 2.4;
        const soft = brake / 6;
        run = Math.max(0, left - goal.stop * 0.7);
        const arrive = Math.sqrt(2 * brake * run + soft * soft) - soft;
        const bend = Math.abs(turn) > 1.9 ? 0 : clamp(Math.cos(turn * 0.8), 0.12, 1);
        want = goal.speed * pace;
        if (arrive < want) { want = arrive; slowing = (this.speed * brake) / (arrive + soft); }
        want *= bend;
        slowing *= bend;
      }
    } else if (this.face !== null && (this.standing || this.leap)) {
      turn = wrapAngle(this.face - this.heading);
      if (Math.abs(turn) < 0.03) turn = 0;
    }
    // Feet in the air are on their way to where the body will be, so a change of plan has to reach them gradually.
    const rest = Math.max(0, this.toStop - this.speed * dt);
    this.toStop = rest + (run - rest) * ease(dt, 12);
    const push = goal?.speed > 3 ? 9 : 3.2;
    const accel = clamp(5.5 * (want - this.speed) - slowing, -8, push);
    this.accel += (accel - this.accel) * ease(dt, 13);
    this.speed += this.accel * dt;
    if (this.speed <= 0) this.speed = this.accel = 0;

    // Turning has momentum too.
    const most = this.leap ? 5 : 2.5 + this.speed * 0.9;
    spring(this.spin, soften(turn * (3.6 + 0.8 * this.speed), most), 14, dt);
    this.heading = wrapAngle(this.heading + this.spin.v * dt);
    pos.x += Math.sin(this.heading) * this.speed * dt;
    pos.z += Math.cos(this.heading) * this.speed * dt;

    if (this.perch) {
      // Keep all four feet on the platform.
      const dx = pos.x - this.perch.x;
      const dz = pos.z - this.perch.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.08) { pos.x = this.perch.x + (dx / d) * 0.08; pos.z = this.perch.z + (dz / d) * 0.08; }
      pos.y = this.perch.y;
    } else {
      // Brushing past furniture slides the cat round it.
      for (const o of this.room.obstacles) {
        const dx = pos.x - o.x;
        const dz = pos.z - o.z;
        const d = Math.hypot(dx, dz) || 1e-3;
        if (d >= o.r) continue;
        const out = ((o.r - d) / d) * ease(dt, 12);
        pos.x += dx * out;
        pos.z += dz * out;
      }
      const s = Math.sin(this.heading) * this.cat.size;
      const c = Math.cos(this.heading) * this.cat.size;
      const ground = 0.5 * (this.room.groundAt(pos.x + s * 0.17, pos.z + c * 0.17, pos.y) + this.room.groundAt(pos.x - s * 0.26, pos.z - c * 0.26, pos.y));
      this.floor ??= still(pos.y);
      this.floor.v = pos.y;
      pos.y = spring(this.floor, ground, 14, dt);
    }
  }

  /** How far the cat will have gone `t` seconds from now, if it carries on as it is and stops where it means to. */
  coast(t) {
    if (this.speed < 1e-3 || this.toStop < 1e-3) return 0;
    return this.toStop * (1 - Math.exp((-this.speed * t) / this.toStop));
  }

  // ---------- Posture ----------

  updatePose(dt) {
    const { pose, p, target, haste, leap, beat, beats } = this;
    for (const k in pose) {
      const s = pose[k];
      const w = haste * 1.5 * (k === 'slide' && target[k] < s.v ? 0.8 : HASTE[k] ?? 1); // paws slide out before the chest goes down, and back after it is up
      if (Array.isArray(s)) {
        for (let i = 0; i < s.length; i++) p[k][i] = glide(s[i], target[k][i], w, dt);
      } else {
        p[k] = k === 'y' && this.leaping && leap.stage !== 'land' ? s.v : glide(s, target[k], w, dt); // a leap has its own way with `y`
      }
    }
    beat.phase += beat.rate * dt;
    for (const k in beat.size) beats[k] ??= still();
    for (const k in beats) {
      const swung = glide(beats[k], beat.size[k] ?? 0, 16, dt) * Math.sin(beat.phase);
      if (k === 'paws') for (const i of [2, 5, 8, 11]) p.legs[i] += swung;
      else p[k] += swung;
    }
  }

  updateTrunk(dt) {
    const { cat, p, gait, time, seat, prone } = this;
    const { size, spine, chest, hips } = cat;
    const style = cat.breed.gait;
    const go = gait.going.v;
    const race = go * gait.gallop.v;
    const fore = gait.ride('fore');
    const hind = gait.ride('hind');

    this.puffed += ((race > 0.5 ? 1 : 0) - this.puffed) * ease(dt, race > 0.5 ? 0.35 : 0.12);
    this.asleep += (this.sleeping - this.asleep) * ease(dt, 0.6);
    this.breathing += dt * lerp(2.6 + 6 * this.puffed, 1.6, this.asleep) * (1 + 0.2 * this.purr);
    const tremble = this.purr * 0.0014 * Math.sin(time * 163); // a purr runs at about 26 Hz

    // The trunk rides on its two pairs of legs, bends into turns, and is never quite still.
    const { limb } = this;
    const bob = limb * style.bob;
    const length = cat.legs[0].root.z + chest.position.z + spine.position.z - cat.legs[2].root.z;
    const rock = (bob * (hind.rise - fore.rise)) / length;
    this.curve = soften(this.spin.v * 0.14 * Math.sqrt(style.flex), 0.4);
    const lean = this.bank = soften((this.spin.v * this.speed * 0.8) / GRAVITY, 0.36);
    const idle = (1 - go) * (1 - p.down) * 0.5 * (Math.sin(time * 0.43) + Math.sin(time * 0.71 + 1));
    const shuffle = glide(this.shuffle, this.wiggle, 20, dt) * Math.sin(time * 21);
    const flex = 0.22 * gait.fold * style.flex;
    const crouch = style.crouch * (1 - p.down) - 0.03 * race * limb;
    this.stance.fore = size * p.fore + p.prop * seat.fore + this.out;
    this.stance.hind = size * p.hind + p.prop * seat.hind + p.prone * prone.hind;
    this.pitch = this.tip(p.pitch) + p.prop * seat.pitch + p.prone * prone.pitch;

    hips.position.set(
      cat.rest.hips.x + size * (p.x + style.sway * hind.side + 0.005 * idle + 0.012 * shuffle) + 0.1 * lean * size,
      0,
      cat.rest.hips.z + size * p.z + p.prop * seat.z + p.prone * prone.z + this.lean.v,
    );
    const fold = (flex * (chest.position.z + 1.45 * cat.legs[0].root.z)) / length; // as the back folds the pelvis tucks under, and the shoulders stay up
    hips.rotation.set(
      this.pitch - glide(this.surge, soften(this.accel * 0.013, 0.1), 22, dt) + rock - fold,
      p.yaw - this.curve + style.sway * hind.twist + 0.09 * shuffle,
      p.roll + style.sway * hind.tilt - lean + 0.03 * shuffle - 0.012 * idle,
    );
    // Whatever the shoulders do differently from the hips is shared out along the back.
    const twist = 0.5 * style.sway * (fore.twist - hind.twist);
    const tilt = 0.5 * style.sway * (fore.tilt - hind.tilt);
    spine.rotation.set(p.spine + flex, p.bend + this.curve + twist - 0.05 * shuffle, tilt);
    chest.rotation.set(p.spine + 0.45 * flex, p.bend + this.curve + twist - 0.04 * shuffle, tilt);

    // Breath fills the flanks more than the chest, quicker in than out, and a sleeping cat breathes slowly and deeply.
    const breath = 1 + lerp(0.013 + 0.012 * this.puffed, 0.024, this.asleep) * Math.sin(this.breathing + 0.4 * Math.sin(this.breathing));
    spine.scale.set(breath, breath, 1);
    chest.scale.set(1 / breath, 1 / breath, 1);

    cat.root.rotation.y = this.heading;
    cat.legs.forEach((leg, i) => {
      (leg.blade ?? leg.upper).position.copy(leg.root);
      leg.upper.rotation.set(p.legs[i * 3], 0, leg.side * p.splay[leg.front ? 0 : 1]);
      leg.lower.rotation.set(p.legs[i * 3 + 1], 0, 0);
      leg.paw.rotation.set(p.legs[i * 3 + 2], 0, 0);
      leg.toes.rotation.x = 0;
    });

    // The trunk is held up by the legs, or else it rests on whatever part of it is lowest.
    const down = clamp(p.down, 0, 1);
    const sharp = 70 / size; // blending the parts that touch keeps the trunk from knocking as its weight goes from one to the next
    let trunk = 0;
    let limbs = 0;
    cat.root.updateMatrixWorld(true);
    for (const probe of cat.probes) {
      if (!probe.rests || (probe.leg >= 0 && down < 1e-3)) continue; // the head may dip below its resting height
      const planted = probe.leg < 0 ? 0 : 0.45 * size * smooth(this.feet[probe.leg].grip.v); // these are seen to by the legs, which take over gently
      const push = Math.exp(sharp * (0.94 * probe.r - probe.bone.localToWorld(v1.copy(probe.offset)).y + this.pos.y - planted));
      if (probe.leg < 0) trunk += push; else limbs += push;
    }
    const stood = cat.rest.hips.y + this.drop * p.y + crouch + bob * hind.rise + tremble;
    const rested = Math.log(trunk + limbs) / sharp + this.drop * p.y + tremble;
    const height = lerp(Math.log(trunk + Math.exp(sharp * stood)) / sharp, rested, down); // even on its legs it cannot sink into the floor
    hips.position.y = height;

    // The loose skin of the belly swings after the rest.
    const slack = clamp(0.55 + 0.7 * cat.anatomy.shape.belly, 0.12, 1.1) * size;
    const dy = soften(swing(this.jiggle.y, this.pos.y + height, 17, 0.28, dt) - this.pos.y - height, 0.022) * slack;
    const dx = soften(swing(this.jiggle.x, 0.02 * (hind.side + fore.side) / 0.011 + 0.04 * this.spin.v, 15, 0.28, dt), 0.05) * slack;
    cat.belly.position.set(cat.belly.userData.rest.x - 0.5 * dx, cat.belly.userData.rest.y + dy, cat.belly.userData.rest.z);
    cat.root.updateMatrixWorld(true);
  }

  // ---------- Head ----------

  updateHead(dt) {
    const { cat, p, gait } = this;
    // ----- Where to look: in quick glances, unless tracking prey -----
    cat.head.getWorldPosition(v1);
    let yaw = 0;
    let pitch = 0.12;
    if (this.gaze) {
      const dx = this.gaze.x - v1.x;
      const dz = this.gaze.z - v1.z;
      const flat = Math.hypot(dx, dz);
      const near = smooth((flat - 0.08) / 0.3);
      yaw = wrapAngle(Math.atan2(dx, dz) - this.heading) * near;
      if (Math.abs(yaw) > 2.3) yaw = this.glance.yaw; // right behind: do not flip from one shoulder to the other
      pitch = Math.atan2(v1.y - this.gaze.y, Math.max(flat, 0.15));
    } else {
      yaw = clamp(this.spin.v * 0.35, -0.6, 0.6); // look where it is going
    }
    yaw = clamp(yaw, -1.35, 1.35);
    pitch = clamp(pitch, -0.75, 0.85);
    const off = Math.hypot(yaw - this.glance.yaw, pitch - this.glance.pitch);
    if (this.pursuit || !this.gaze || off > 0.14) this.glance = { yaw, pitch };
    const w = this.pursuit ? 24 : 15;
    const hy = glide(this.headYaw, this.glance.yaw * 0.92, w, dt);
    const hx = glide(this.headPitch, this.glance.pitch * 0.85, w, dt);
    // The eyes get there first, and the head catches up.
    const eyeYaw = glide(this.eyeYaw, clamp((yaw - hy) * p.look, -0.32, 0.32), 70, dt);
    const eyePitch = glide(this.eyePitch, clamp((pitch - hx) * p.look, -0.2, 0.2), 70, dt);
    for (const eye of cat.eyes) eye.ball.rotation.set(eyePitch, eyeYaw * eye.side, 0);

    // ----- Aim the head in the world frame (or the chest's, when it is lying loose), and share the turn with the neck -----
    const call = spring(this.jaw, this.meowing, 45, dt);
    e1.set(p.headPitch + this.chin.v + hx * p.look - 0.35 * call, p.headYaw + hy * p.look, p.headTilt, 'YXZ');
    const aim = q1.setFromEuler(e1);
    const level = cat.chest.getWorldQuaternion(q2).invert().multiply(q3.setFromAxisAngle(UP, this.heading)); // world frame, seen from the chest
    // Upside down there are two ways round to level, so it does not try until it is past that.
    level.slerp(IDENTITY, 1 - clamp(p.lock, 0, 1) * smooth(Math.abs(level.w) / 0.35));
    const total = q3.copy(level).multiply(aim);
    const angle = 2 * Math.acos(clamp(Math.abs(total.w), 0, 1));
    const most = soften(angle, 2.2); // as far as a neck turns
    if (angle > 1e-3) total.slerp(IDENTITY, 1 - most / angle);

    // On the move the neck stays level however the back heaves, and takes up the rise and fall of the shoulders, so that
    // the head floats along.
    const going = clamp(gait.going.v, 0, 1);
    const height = cat.neck.getWorldPosition(v1).y - this.pos.y;
    const steady = (0.8 * going * (height - glide(this.float, height, lerp(60, 5, going), dt))) / cat.head.position.length();
    cat.neck.quaternion.copy(IDENTITY).slerp(level, lerp(0.48, 1, going)).multiply(aim.slerp(IDENTITY, 0.52));
    cat.neck.quaternion.multiply(q1.setFromAxisAngle(RIGHT, p.neck + steady + this.stoop.v - 0.9 * this.chin.v));
    cat.head.quaternion.copy(cat.neck.quaternion).invert().multiply(total);
    cat.head.updateWorldMatrix(true, true);
    this.restHead();
    this.bringMouth(dt);
  }

  /** A head hanging low comes to rest on the floor, and settles gently. */
  restHead() {
    const { cat, pos, room } = this;
    const skull = cat.probes.find((p) => !p.rests);
    const centre = cat.head.localToWorld(v1.copy(skull.offset));
    const by = clearance(centre.y - room.groundAt(centre.x, centre.z, pos.y) - 0.92 * skull.r, 0.02 * cat.size);
    if (by) raise(cat.neck, centre, by);
  }

  /** Lower the neck and shift the trunk until the mouth is where it should be, whatever the build of the cat. */
  bringMouth(dt) {
    const { cat, reached, mouthTo } = this;
    if (mouthTo) {
      cat.mouth.getWorldPosition(v1);
      v2.copy(mouthTo).sub(v1);
      const ahead = v2.x * Math.sin(this.heading) + v2.z * Math.cos(this.heading);
      reached.stoop = clamp(reached.stoop - (v2.y / (0.2 * cat.size)) * ease(dt, 5), -0.8, 1.1);
      reached.lean = clamp(reached.lean + ahead * ease(dt, 5), -0.14 * cat.size, 0.14 * cat.size);
    } else {
      reached.stoop = reached.lean = 0;
    }
    const w = mouthTo ? 14 : 9;
    glide(this.stoop, reached.stoop, w, dt);
    glide(this.lean, reached.lean, w, dt);

    // Washing, a cat with short legs has to sit up and tuck its chin in, as its paw will not come all the way.
    const i = this.reach.findIndex((r) => r.on && r.easy);
    const leg = cat.legs[i];
    const short = leg ? leg.upper.getWorldPosition(v1).distanceTo(this.reach[i].pos) / (leg.len1 + leg.len2) - 0.95 : 0;
    reached.chin = leg ? clamp(reached.chin + 2 * short * ease(dt, 5), 0, 0.9) : 0;
    glide(this.chin, reached.chin, 9, dt);
  }

  /** How wide a meow has opened the mouth. */
  get meowing() { return this.meowWide * Math.sin(Math.PI * smooth(this.meowT / this.meowFor)) ** 1.5; }

  updateFace(dt) {
    const { cat, p, gait } = this;
    this.meowT = Math.max(0, this.meowT - dt);

    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blinkT = 0.2;
      this.nextBlink = 2.5 + Math.random() * 5 + this.arousal * 6; // a cat on the hunt hardly blinks
    }
    this.blinkT = Math.max(0, this.blinkT - dt);
    const blink = Math.sin(Math.PI * clamp(this.blinkT / 0.2, 0, 1)) ** 2;
    const closed = clamp(Math.max(p.eyes, blink, spring(this.lids, this.squint, 24, dt), 0.7 * this.purr), 0, 1);
    cat.lid.uOpen.value = 1 - closed;
    cat.eye.uPupil.value = glide(this.pupil, lerp(0.2, 0.6, clamp(this.arousal, 0, 1)), 9, dt);

    // Each ear swivels on its own, toward whatever the cat is attending to or a sound only it can hear.
    const flat = clamp(-p.ears + 0.35 * clamp(gait.gallop.v, 0, 1) + this.puff, 0, 1);
    const alert = clamp(p.ears + this.arousal * 0.5, 0, 1);
    const loose = cat.anatomy.shape.fold ? 0.4 : 1; // folded ears have less to turn
    this.earTurn.forEach((ear, i) => {
      const side = i ? 1 : -1;
      ear.next -= dt;
      if (ear.next < 0) {
        ear.to = Math.random() < 0.55 ? 0 : side * (0.15 + Math.random() * 0.75);
        ear.next = (ear.to ? 0.3 : 1.2) + Math.random() * (this.sleeping ? 7 : 3);
      }
      cat.ears[i].rotation.set(
        glide(ear.x, (0.12 * alert - 0.55 * flat) * loose, 26, dt),
        glide(ear.y, (ear.to * (1 - alert) + side * 0.75 * flat - side * 0.1 * alert) * loose, 26, dt),
        glide(ear.z, -side * 0.55 * flat * loose, 26, dt),
      );
    });

    // Whiskers fan forward toward whatever has the cat's attention, and trail as the head turns.
    const fan = glide(this.whisk, 0.4 * alert - 0.35 * flat, 14, dt);
    cat.whiskers.forEach((pad, i) => { pad.rotation.y = (i ? -1 : 1) * fan - 0.035 * this.headYaw.d; });

    const open = clamp(Math.max(p.mouth, this.jaw.v), 0, 1);
    const { headScale } = cat.anatomy;
    cat.mouth.scale.set(1 + 0.3 * open, 0.12 + 1.1 * open, 1).multiplyScalar(headScale);
    cat.mouth.position.y = cat.rest.mouth.y - 0.012 * open * headScale;
  }
}
