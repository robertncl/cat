import * as THREE from 'three';
import { clamp, lerp, smooth, soften, reachOut, ease, spring, glide, still, wrapAngle } from './springs.js';

// Where the paws go, and how the legs bend to put them there.
//
// A foot is either planted, and stays exactly where it stands while the body moves over it; or it is on its way to the next
// foothold; or it is held somewhere on purpose (washing, scratching, batting); or it hangs loose, posed with the body.

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const goal = new THREE.Vector3();
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const aside = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();

const plane = new THREE.Quaternion();

/** Which way one end of the curving back points, compared with the cat as a whole. The paws point the same way. */
const endYaw = (body, leg) => body.p.yaw + (leg.front ? body.curve + 2 * body.p.bend : -body.curve);

/**
 * Turn a joint so that a point beyond it goes up by so much. If it hangs straight down it can only do that by going to one
 * side, so say which: then it swings round that way instead of flipping from front to back.
 */
export function raise(joint, point, by, sideways = null) {
  const arm = goal.copy(point).sub(joint.getWorldPosition(v2));
  const up = by / arm.length();
  const to = v3.copy(arm.normalize());
  if (sideways) to.addScaledVector(sideways, Math.sqrt(2 * up)); // as wide as the ring it has to stay out of
  const y = clamp(arm.y + up, -1, 1);
  to.multiplyScalar(Math.sqrt(1 - y * y) / Math.max(1e-6, Math.hypot(to.x, to.z))).y = y;
  q1.setFromUnitVectors(arm, to); // in the world…
  joint.parent.getWorldQuaternion(q2);
  joint.quaternion.premultiply(q3.copy(q2).invert().multiply(q1).multiply(q2)); // …and as the joint's parent sees it
  joint.updateWorldMatrix(false, true);
}

/** How much to raise something that is `over` the floor to keep it out of there. It settles gently, over a distance of `soft`. */
export const clearance = (over, soft) => (over < 5 * soft ? soft * Math.log(1 + Math.exp(-over / soft)) : 0);

/** A rise and fall that starts and ends at rest, and is quickest to rise. It peaks at 1, two fifths of the way through. */
const hump = (u) => 28.94 * u * u * (1 - u) ** 3;

export class Legs {
  constructor(body) {
    this.body = body;
    this.feet = body.cat.legs.map((leg) => ({
      pos: leg.home.clone(),
      yaw: 0, // which way the paw points
      roll: still(), // heel raised, tipping the foot onto its toes; negative is heel down
      flat: still(1), // 1 while the toes are pressed flat on the ground
      grip: still(1), // 1 while the paw goes where it is put, 0 while the leg is posed with the body
      elbow: still(), // how far it is swung back or forward to rest on the floor
      swivel: still(), // how far it is turned out to stay off the floor
      short: 0, // how far the ground is out of reach, even up on its toes
      strain: 0, // how far the elbow is bent back beyond what is comfortable
      astray: 0, // how far from its place it stands, while the cat stands still
      loose: false, // let go of
      under: still(), // 1 on the side that the cat lies on, or is about to roll onto
      seen: leg.home.clone(), // where the paw really was in the last frame, while it is loose
      swing: false,
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      fromYaw: 0,
      fromRoll: 0,
      rollTo: 0,
      time: 0, // how long this swing takes, if it is not part of a stride
      air: false, // it set out from up in the air
      lead: 0, // how long before the body is over the foot again once it is down
      slack: 0, // in mid-swing the leg need not follow the path of the foot to the letter
      held: false,
      hand: [still(), still(), still()], // smoothed position while it is held
      brisk: 0, // how closely it follows where it is to be held
      lifted: still(), // 1 while it is held, and for a moment after
    }));
    // Paws placed by hand: set `pos` and `pitch`, and turn it `on`. Say so if it is to be raised without any hurry.
    this.reach = body.cat.legs.map(() => ({ pos: new THREE.Vector3(), pitch: 0, on: false, easy: false }));
    this.out = 0; // how far the forepaws have been slid out in front
  }

  /** Where a foot stands under the resting body once that has moved `ahead` metres and turned by `turn`. */
  home(leg, ahead, out, turn = 0) {
    const { body } = this;
    const { cat, gait, stance, p } = body;
    // Cats place their feet almost in a single line, the more so the faster they go. But in a gallop the hind feet reach
    // forward past the forefeet, and go outside them.
    const narrow = 1 - 0.38 * gait.going.v / Math.max(1, cat.anatomy.shape.width) + (leg.front ? 0 : 0.7 * gait.gallop.v);
    const shift = leg.front ? stance.fore : stance.hind;
    // Leaning into a turn, the body moves to the inside of its feet.
    const inside = body.bank * (cat.rest.hips.y - 0.1 * cat.size);
    out.set(leg.home.x * narrow - inside, 0, leg.home.z + shift);
    if (leg.front && Math.abs(p.bend) > 1e-3) {
      // Under the shoulders, wherever a curled back has them
      const { spine, chest } = cat.anatomy.J;
      out.z -= chest[2];
      out.applyAxisAngle(UP, p.bend).z += chest[2] - spine[2];
      out.applyAxisAngle(UP, p.bend).z += spine[2];
    }
    out.applyAxisAngle(UP, body.heading + turn + p.yaw + (leg.front ? body.curve : -body.curve));
    const way = body.heading + turn / 2;
    out.x += body.pos.x + Math.sin(way) * ahead;
    out.z += body.pos.z + Math.cos(way) * ahead;
    return this.onto(out);
  }

  /** Put a point on the ground, or keep it on the platform the cat is on. */
  onto(out) {
    const { perch, room, pos, leap } = this.body;
    const on = this.body.leaping ? leap.perch : perch;
    if (!on) {
      out.y = room.groundAt(out.x, out.z, this.body.leaping ? leap.to.y : pos.y);
      return out;
    }
    const dx = out.x - on.x;
    const dz = out.z - on.z;
    const d = Math.hypot(dx, dz);
    const most = on.r - 0.05;
    if (d > most) { out.x = on.x + (dx / d) * most; out.z = on.z + (dz / d) * most; }
    out.y = on.y;
    return out;
  }

  /** Send a foot off to its next foothold, taking `time` seconds, or as long as the stride gives it. */
  step(foot, beat, time = 0) {
    Object.assign(foot, { swing: true, air: foot.held || foot.loose, loose: false, held: false, time, lead: this.lead, fromYaw: foot.yaw, fromRoll: foot.roll.v });
    foot.from.copy(foot.pos);
    this.body.gait.turn(beat, true);
  }

  /** Feet come down half a stance ahead, so that the body passes over them in the middle of it. */
  get lead() {
    const { gait, leaping } = this.body;
    return gait.moving && !leaping ? (0.5 * gait.duty) / gait.cadence : 0;
  }

  update(dt) {
    const { body, feet } = this;
    const { cat, gait } = body;
    const running = gait.moving && !body.leaping;
    const scale = body.limb;
    const ahead = [Math.sin(body.heading), Math.cos(body.heading)];

    // Going down on its elbows, a cat slides its paws out in front of it. Getting up again, it steps back.
    if (body.p.slide > 0.01) body.ahead.slide = this.stretched(ahead);
    const { out } = body;
    const lying = this.onElbows;
    const slid = lying || out > this.out ? out - this.out : 0;
    const settled = lying ? smooth((body.p[lying] - 0.5) / 0.4) : 0;
    this.out = out;

    cat.legs.forEach((leg, i) => {
      const foot = feet[i];
      const beat = gait.feet[i];
      const hand = this.reach[i];
      const down = body.wantsDown(i);
      glide(foot.grip, +(down || hand.on), body.leap ? 45 : hand.on ? 30 : 16, dt);
      const grip = clamp(foot.grip.v, 0, 1);
      let rollTo = 0;
      let flatTo = 1;

      if (hand.on) {
        // The paw goes to whatever it is after from wherever it was.
        if (!foot.held) {
          foot.held = true;
          foot.brisk = hand.easy ? 9 : 34;
          foot.swing = foot.loose = beat.swing = false;
          foot.pos.toArray().forEach((v, k) => { foot.hand[k] = still(v); });
        }
        foot.brisk += ((hand.easy ? 24 : 34) - foot.brisk) * ease(dt, 3);
        // …as far as it will reach
        const shoulder = leg.upper.getWorldPosition(v1);
        goal.copy(hand.pos).sub(shoulder).clampLength(0, 1.05 * (leg.len1 + leg.len2)).add(shoulder);
        foot.pos.fromArray(foot.hand.map((s, k) => glide(s, goal.getComponent(k), foot.brisk, dt)));
        rollTo = hand.pitch;
        flatTo = 0;
        foot.yaw += wrapAngle(body.heading - foot.yaw) * ease(dt, 12);
      } else if (!down) {
        foot.loose = true;
        foot.held = foot.swing = beat.swing = false;
        flatTo = 0;
        rollTo = foot.roll.v;
      } else {
        const flying = foot.swing;
        if (foot.loose) foot.pos.copy(foot.seen);
        if (foot.held || foot.loose) this.step(foot, beat, body.stepTime(foot, i));
        const home = this.home(leg, 0, v1);
        if (leg.front && !foot.swing && !body.leaping) {
          // A paw left behind the other catches up while the elbows settle.
          const short = (home.x - foot.pos.x) * ahead[0] + (home.z - foot.pos.z) * ahead[1];
          const by = slid + short * ease(dt, 8 * settled);
          const { y } = foot.pos;
          foot.pos.x += ahead[0] * by;
          foot.pos.z += ahead[1] * by;
          if (by) foot.pos.y = lerp(y, this.onto(foot.pos).y, ease(dt, 25)); // over whatever lies in the way, but not off a perch
        }
        const off = Math.hypot(foot.pos.x - home.x, foot.pos.z - home.z) / scale;
        beat.behind = ((home.x - foot.pos.x) * ahead[0] + (home.z - foot.pos.z) * ahead[1]) / scale;
        const beside = Math.abs((home.x - foot.pos.x) * ahead[1] - (home.z - foot.pos.z) * ahead[0]) / scale;
        foot.astray = 0;

        if (!foot.swing) {
          if (running) {
            beat.u += gait.rate(beat) * dt;
            const mate = feet[i ^ 1];
            const dragged = beat.u > 0.5 && foot.short > 0.004 * cat.size; // left behind, with the leg stretched as far as it goes
            const clear = !mate.swing || gait.feet[i ^ 1].u > (dragged ? 0.5 : 0.8) || gait.gallop.v > 0.4; // one foot of a pair bears the weight
            const late = beat.behind > 0.66 * gait.travel + 0.05 || beside > 0.16 || off > 0.5; // the body has moved on, or turned away
            if (clear && (beat.u >= 1 || late || dragged || foot.strain > 0.2)) this.step(foot, beat);
            else beat.u = Math.min(1, beat.u);
          } else if (!body.leaping) {
            // Standing still, whichever foot ended up furthest out of place is moved, and then the next. With the weight
            // off the legs a forefoot and a hind foot can go together.
            const twisted = Math.abs(wrapAngle(foot.yaw - body.heading - endYaw(body, leg))) > 0.4;
            const waits = (k) => feet[k].swing && (k === (i ^ 1) ? gait.feet[k].u < 0.7 : body.p.down < 0.4);
            const free = ![0, 1, 2, 3].some(waits);
            foot.astray = leg.front && lying ? beside : off; // on its elbows a cat slides its paws forward and back
            beat.u = 0.5;
            if ((foot.astray > 0.04 || twisted) && free && feet.every((f) => f.astray <= foot.astray)) this.step(foot, beat, 0.3);
          }
        }
        if (foot.swing) this.fly(leg, foot, beat, i, flying ? dt : 0); // a foot just leaving the ground has its share of this time step already
        rollTo = foot.swing ? foot.rollTo : this.stanceRoll(leg, beat);
        flatTo = (foot.swing ? smooth((beat.u - 0.75) / 0.2) : 1) * (leg.front ? 1 - body.p.tuck : 1);
      }

      foot.flat.v += (flatTo - foot.flat.v) * ease(dt, 25);
      // Lay the sole at the angle asked for, and raise the heel further if the leg could not reach otherwise. A paw
      // about to come down gets ready for that, so that it does not land flat and then go up on its toes.
      const bears = foot.swing ? !body.leaping && smooth((beat.u - 0.5) / 0.4) : 1;
      foot.short = 0;
      if (down && bears && !hand.on && !(leg.front && lying)) rollTo = lerp(rollTo, this.heelLift(leg, foot, rollTo), bears);
      glide(foot.roll, rollTo, foot.held ? foot.brisk : 60, dt);
      glide(foot.lifted, +foot.held, 25, dt);
      if (grip > 0.01) this.place(leg, foot, grip, dt);
      const { roll } = body.p;
      glide(foot.under, smooth((-leg.side * (roll + body.target.roll) - 0.1) / 0.3), 25, dt);
      if (grip < 1) this.keepUp(leg, 1 - grip, foot.under.v);
      if (foot.loose) {
        // Keep track of where the hanging leg leaves the paw, so that it can set out from there.
        leg.upper.updateWorldMatrix(false, true);
        leg.paw.localToWorld(foot.seen.copy(leg.ankle).negate());
        if (grip <= 0.01) { foot.yaw = body.heading; foot.roll = still(); foot.elbow = still(); foot.swivel = still(); }
      }
    });
  }

  /** A leg that hangs loose does not hang through the floor. One that is only just let go of may still lie close to it. */
  keepUp(leg, loose, under) {
    const { room, pos, cat } = this.body;
    leg.upper.updateWorldMatrix(true, true);
    // It slips out to its own side; but one that is underneath comes out past the belly.
    const { matrixWorld } = leg.parent;
    aside.setFromMatrixColumn(matrixWorld, 0).multiplyScalar(leg.side * (1 - 2 * under));
    aside.sub(v1.setFromMatrixColumn(matrixWorld, 1)).setY(0).clampLength(0, 1);
    for (const [joint, end] of [[leg.upper, leg.lower], [leg.lower, leg.paw], [leg.paw, leg.toes]]) {
      const at = end.getWorldPosition(v1);
      const over = at.y - room.groundAt(at.x, at.z, pos.y) - lerp(-0.02, 0.026, loose) * cat.size;
      const by = clearance(over, 0.008 * cat.size);
      if (by) raise(joint, at, by, aside);
    }
  }

  /** Carry a foot through the air to where the body will want it. */
  fly(leg, foot, beat, i, dt) {
    const { body } = this;
    const { gait, cat } = body;
    const style = cat.breed.gait;
    const inStride = gait.moving && !foot.time;
    const rate = foot.time ? 1 / foot.time : Math.max(inStride ? gait.rate(beat) : 0, 3.2);
    beat.u += rate * dt;
    const u = Math.min(1, beat.u);
    foot.lead += (this.lead - foot.lead) * ease(dt, 14); // it may set off or stop meanwhile
    const until = (1 - u) / rate + foot.lead;
    if (body.leaping) {
      body.landing(leg, foot.to);
      foot.from.add(body.drift); // it swings with the body until it comes down
    } else this.home(leg, body.coast(until), foot.to, body.spin.v * until * 0.9);
    const yawTo = body.heading + body.spin.v * until * 0.9 + endYaw(body, leg);

    // At speed a foot has to be snatched off the ground, or the body would leave it behind.
    const s = lerp(reachOut(u), smooth(u), inStride ? clamp(0.4 * gait.trot.v + 0.6 * gait.gallop.v, 0, 1) : 0);
    foot.slack = 16 * u * u * (1 - u) * (1 - u);
    const { from, to } = foot;
    const far = Math.hypot(to.x - from.x, to.z - from.z);
    const up = to.y - from.y;
    foot.pos.set(lerp(from.x, to.x, s), 0, lerp(from.z, to.z, s));
    // Up onto something first, and down off it last; but a raised paw comes straight down in front
    const climb = foot.air ? (body.leaping ? s : reachOut(1.25 * u)) : lerp(s, reachOut(up > 0 ? 1.7 * u : 1.7 * u - 0.7), smooth(Math.abs(up) / 0.08));
    const height = (inStride ? gait.lift * (leg.front ? 1 : 0.8) * style.lift : Math.min(0.05, 0.012 + 0.22 * far)) * body.limb;
    foot.pos.y = from.y + up * climb + (body.leaping ? 0 : height * hump(u));
    foot.yaw = foot.fromYaw + wrapAngle(yawTo - foot.fromYaw) * s;

    // The wrist flicks back as the paw leaves the ground, and straightens to meet it again.
    const brisk = inStride ? 0.7 + 0.3 * clamp(gait.trot.v, 0, 1) : Math.min(0.5, 3 * far);
    foot.rollTo = lerp(foot.fromRoll, this.fold(leg), reachOut(u * 2.2)) + (leg.front ? 1.25 : 0.75) * brisk * hump(u) - 0.14 * gait.going.v * hump(1 - u);
    if (u < 1) return;
    foot.swing = false;
    foot.time = foot.slack = 0;
    foot.pos.y = to.y;
    gait.turn(beat, false);
  }

  /** The hind feet are laid down flat to sit on, and the forepaws can be folded back under the chest. */
  fold(leg) {
    const { p } = this.body;
    return leg.front ? 2.4 * p.tuck : p.heel * leg.heelDown;
  }

  /** On the ground: as the body passes over the foot, its heel comes up. */
  stanceRoll(leg, beat) {
    const { gait, speed, pace } = this.body;
    const behind = beat.behind + (0.045 * speed) / pace; // a little ahead of time, as the paw takes a moment to follow
    return smooth((behind - 0.03) / 0.22) * (leg.front ? 0.8 : 0.7) * gait.going.v + this.fold(leg);
  }

  /** How far out in front the forepaws are when the forelegs are all but straight, wherever the shoulders are now. */
  stretched(ahead) {
    const { cat, pos } = this.body;
    const [leg] = cat.legs;
    const full = 0.975 * (leg.len1 + leg.len2);
    const at = v1.set(0, leg.root.y - 0.014 * cat.size, leg.root.z + this.glide(full)); // between the shoulders
    leg.parent.localToWorld(at).sub(pos);
    const far = Math.sqrt(Math.max(0, full * full - (at.y - leg.ankle.y) ** 2));
    return at.x * ahead[0] + at.z * ahead[1] + far - leg.ankle.z - leg.home.z;
  }

  /** How far a shoulder blade glides toward a paw that is so far in front. */
  glide(z) {
    const most = 0.07 * this.body.cat.size;
    return most * Math.tanh((0.45 * z) / most);
  }

  /** Which posture, if any, has the cat going down on its elbows or resting on them. */
  get onElbows() {
    const { p, target } = this.body;
    return ['slide', 'tuck', 'prone'].find((k) => p[k] > 0.5 && target[k] > 0);
  }

  /** How far the knee or elbow is turned out. The foot turns with it, about its ball. */
  splay(leg, foot) {
    const { p, gait } = this.body;
    return leg.side * (leg.front ? p.splay[0] : p.splay[1] + 0.45 * gait.gallop.v * foot.slack);
  }

  /** The wrist or hock above a planted foot, seen from the joint the leg hangs by. */
  ankle(leg, foot, roll, out) {
    const { p, cat } = this.body;
    out.copy(leg.ankle).sub(leg.ball).applyAxisAngle(RIGHT, roll).applyAxisAngle(UP, foot.yaw + 0.6 * this.splay(leg, foot));
    out.add(v2.copy(leg.ball).applyAxisAngle(UP, foot.yaw)).add(foot.pos);
    if (leg.front) out.y += 0.045 * p.tuck * cat.size; // a folded paw takes up room
    return leg.parent.worldToLocal(out);
  }

  /** The angle asked for, or a higher heel if the leg would not reach the ground otherwise: as high as it takes, or as helps. */
  heelLift(leg, foot, from) {
    const most = 0.965 * (leg.len1 + leg.len2) + (leg.blade ? 0.03 * this.body.cat.size : 0);
    const short = (roll) => this.ankle(leg, foot, roll, goal).distanceTo(leg.root) - most;
    if (short(from) <= 0) return from;
    // The ankle comes nearest when it is in line with the toes and the joint that the leg hangs by.
    const up = leg.parent.localToWorld(v3.copy(leg.root)).sub(foot.pos).applyAxisAngle(UP, -foot.yaw).sub(leg.ball);
    let lo = from;
    let hi = clamp(Math.atan2(up.z, up.y) - Math.atan2(leg.ankle.z - leg.ball.z, leg.ankle.y - leg.ball.y), from, 1.35);
    foot.short = Math.max(0, short(hi));
    if (foot.short) return hi;
    for (let k = 0; k < 6; k++) { const mid = (lo + hi) / 2; if (short(mid) > 0) lo = mid; else hi = mid; }
    return hi;
  }

  /** Two-bone IK: bend the leg so that the paw is where it is meant to be. */
  place(leg, foot, weight, dt) {
    const { cat, pos } = this.body;
    const { size } = cat;
    const { len1, len2 } = leg;
    const slack = foot.swing ? foot.slack : 0;
    const full = (len1 + len2) * (1 - 0.03 * slack);
    this.ankle(leg, foot, foot.roll.v, goal);
    if (leg.front) {
      // A paw that swings forward passes under the shoulder, as far as there is room…
      const near = 0.4 * full;
      const lifted = clamp(foot.lifted.v, 0, 1);
      const under = slack * (1 - lifted) * (1 - smooth((goal.z - leg.root.z) / (0.7 * full)));
      const room = leg.parent.localToWorld(v1.copy(leg.root)).y - pos.y;
      const { y } = goal;
      goal.y -= under * clearance(leg.root.y - y - slack * clamp(room - 0.45 * full, 0, 0.3 * full), 0.05 * full);
      // …but a raised one in front of it.
      const least = near - 2 * full * smooth((Math.abs(y - leg.root.y) - 0.2 * near) / (2 * near));
      goal.z += lifted * clearance(goal.z - leg.root.z - least, 0.05 * full);
    }

    const joint = leg.blade ?? leg.upper;
    joint.position.copy(leg.root);
    if (leg.blade) {
      // The shoulder blade glides toward the reach and rides up over a loaded leg.
      const z = goal.z - leg.root.z;
      const spare = full * 0.93 - Math.hypot(goal.y - leg.root.y, z);
      joint.position.z += this.glide(z) * weight;
      joint.position.y += clamp(spare * 0.35, -0.014 * size, 0.035 * size) * weight;
    }
    goal.sub(joint.position);

    // The leg bends in the upright plane that runs fore and aft through the paw, or as near to that as can be.
    const reach = Math.max(goal.length(), 1e-3);
    const way = v1.copy(goal).divideScalar(reach);
    const wide = clamp(way.x, -0.9, 0.9);
    plane.setFromUnitVectors(RIGHT, v2.set(1, 0, 0).addScaledVector(way, -wide).normalize());
    const flat = v2.copy(way).applyQuaternion(q1.copy(plane).invert());
    const hang = 1.2 * smooth((Math.abs(way.x) - 0.85) / 0.15); // a leg out to the side has no fore or aft to speak of
    const aim = Math.atan2(flat.z, hang - flat.y); // direction to the paw, forward of straight down

    // The last bit of reach is given up gradually, or the leg would snap straight.
    const give = (0.035 + 0.17 * slack) * full;
    let d = reach > full - give ? full - give * Math.exp((full - give - reach) / give) : reach;
    d = Math.max(d, Math.abs(len1 - len2) + 0.03 * size);
    const inner = Math.acos(clamp((len1 ** 2 + d * d - len2 ** 2) / (2 * len1 * d), -1, 1));
    // The elbows of a crouching cat come up behind its shoulders, but not much higher than its back. Knees stay in its flanks.
    foot.strain = leg.front ? Math.max(0, inner - aim - 1.35) : 0;
    let a1 = leg.front ? Math.max(aim - inner, -1.35) - soften(foot.strain, 0.35) : Math.min(aim + inner, 1.8);
    const lying = this.onElbows;
    let clear = 0;
    let turn = 0;
    if (leg.front && !foot.held && !this.body.leaping) {
      const chest = leg.parent.matrixWorld;
      const height = v2.copy(joint.position).applyMatrix4(chest).y - pos.y - 0.036 * size;
      if (lying) {
        // The elbow rests on the floor, behind the shoulder or in front of it; it does not go through it.
        const least = Math.acos(clamp(height / len1, 0, 1));
        const pitch = Math.asin(clamp(-chest.elements[9], -1, 1));
        if (Math.abs(a1 - pitch) < least) clear = pitch + (a1 - pitch > -0.15 ? least : -least) - a1;
      } else {
        // With the chest low and the paw out in front, it is turned out to the side. That leaves the paw where it is.
        const line = height + len1 * Math.cos(aim - a1) * v2.copy(way).transformDirection(chest).y;
        const drop = len1 * Math.sin(aim - a1) * v2.set(0, Math.sin(aim), Math.cos(aim)).applyQuaternion(plane).transformDirection(chest).y;
        if (drop > line) turn = Math.acos(clamp(line / drop, 0, 1));
      }
    }
    a1 += spring(foot.elbow, clear, 35, dt);
    const forearm = (far) => [far * Math.sin(aim) - len1 * Math.sin(a1), far * Math.cos(aim) - len1 * Math.cos(a1)]; // from the elbow or knee to a paw that far off
    const a2 = Math.atan2(...forearm(d));
    if (leg.front && !foot.swing && !foot.held && lying && lying !== 'slide') {
      // With the elbows on the floor, the paws belong where the forearms end. The body remembers that for the next time.
      this.body.ahead[lying] += 0.5 * (len2 - Math.hypot(...forearm(reach))) * ease(dt, 12);
    }

    // Knees and elbows turn out a little when the leg is folded up beside the body.
    const out = this.splay(leg, foot);
    const swivel = leg.side * Math.max(leg.side * out, spring(foot.swivel, turn, 25, dt));
    // From hanging loose it gets here past straight down, not over the top, so its swing and its tilt are blended apart.
    const swung = leg.upper.rotation.x;
    const tilt = q3.copy(leg.upper.quaternion).multiply(q2.setFromAxisAngle(RIGHT, -swung));
    tilt.slerp(q1.setFromAxisAngle(way, -swivel).multiply(plane), weight);
    leg.upper.quaternion.copy(tilt).multiply(q2.setFromAxisAngle(RIGHT, lerp(swung, leg.rest1 - a1, weight)));
    const way1 = leg.front ? -1 : 1; // elbows fold one way, and knees the other
    // It bends to point at the paw. But if the upper leg is at its limit, far from where it should be, the leg keeps its shape:
    // pointing would take the joint past straight, or right round.
    const bent = Math.PI - Math.acos(clamp((len1 ** 2 + len2 ** 2 - d * d) / (2 * len1 * len2), -1, 1));
    const able = smooth((2 * way1 * (a1 - aim)) / Math.max(inner, 1e-3));
    const fold = lerp(bent, way1 * wrapAngle(a1 - a2), able) + way1 * (leg.rest2 - leg.rest1);
    leg.lower.rotation.x = lerp(leg.lower.rotation.x, way1 * clamp(fold, -leg.straight, 2.9), weight);

    // Keep the sole at the angle asked for whatever the rest of the leg is doing, and the toes on the ground.
    const inverse = leg.lower.getWorldQuaternion(q1).invert();
    q2.setFromAxisAngle(UP, foot.yaw + out * 0.6).multiply(q3.setFromAxisAngle(RIGHT, foot.roll.v));
    leg.paw.quaternion.slerp(inverse.multiply(q2), weight);
    leg.toes.rotation.x = -foot.roll.v * clamp(foot.flat.v, 0, 1) * weight;
  }
}
