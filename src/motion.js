import * as THREE from 'three';
import { STAND, GATHER, LANDING, airPose } from './poses.js';

// The cat's body: turns intentions ("go there", "crouch", "look at that", "leap") into bone rotations.
// It knows nothing about why the cat does anything; that is decided in behavior.js.

export const STALK_SPEED = 0.38;
export const WALK = 1.0;
export const TROT = 2.1;
export const RUN = 4.4;
const GRAVITY = 9.8;
const TAU = Math.PI * 2;

// ---------- Gaits ----------
// `beat` is when each foot (FL, FR, HL, HR) touches down, as a fraction of the stride. `duty` is the
// fraction of the stride a foot spends on the ground, and `travel` how far the body moves over it in that time.
const GAITS = {
  walk: { beat: [0.25, 0.75, 0, 0.5], duty: 0.64, travel: 0.4, step: 0.05 }, // four-beat: hind, then fore, on each side
  trot: { beat: [0.5, 1, 0, 0.5], duty: 0.45, travel: 0.43, step: 0.075 }, // diagonal pairs
  gallop: { beat: [0.58, 0.46, 0, 0.1], duty: 0.27, travel: 0.47, step: 0.13 }, // hind pair, then fore pair
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (dt, rate) => 1 - Math.exp(-dt * rate);
const frac = (v) => v - Math.floor(v);

/** Critically damped spring: moves s.v toward `to` with no overshoot and no sudden starts. */
function spring(s, to, w, dt) {
  const e = Math.exp(-w * dt);
  const d = s.v - to;
  const c = (s.d + w * d) * dt;
  s.d = (s.d - w * c) * e;
  s.v = to + (d + c) * e;
  return s.v;
}
const makeSpring = (v = 0) => ({ v, d: 0 });

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const IDENTITY = new THREE.Quaternion();

export class CatBody {
  constructor(cat, room) {
    this.cat = cat;
    this.room = room;
    this.pos = cat.root.position; // on whatever the cat is standing on
    this.heading = 0;
    this.speed = 0;
    this.turnRate = 0;
    this.time = 0;

    // --- What the brain asks for ---
    this.goal = null; // { x, z, speed, stop }: where to walk
    this.face = null; // heading to turn to while standing
    this.target = STAND; // pose
    this.rate = 7; // how briskly to move into it
    this.gaze = null; // world-space point to look at
    this.pursuit = false; // follow the gaze point smoothly rather than in glances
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
    this.reach = cat.legs.map(() => ({ pos: new THREE.Vector3(), pitch: 0, on: false, w: 0 })); // paws placed by hand
    this.leap = null;
    this.meowT = 0;

    // --- Body state ---
    this.pose = {};
    for (const [k, v] of Object.entries(STAND)) this.pose[k] = Array.isArray(v) ? v.map((x) => makeSpring(x)) : makeSpring(v);
    this.p = structuredClone(STAND); // the sprung pose, as plain numbers
    this.phase = 0;
    this.trot = 0;
    this.gallop = 0;
    this.gait = 'walk';
    this.accel = 0;
    this.headYaw = makeSpring();
    this.headPitch = makeSpring();
    this.glance = { yaw: 0, pitch: 0 };
    this.blinkT = 0;
    this.nextBlink = 2;
    this.earTurn = cat.ears.map(() => ({ s: makeSpring(), to: 0, next: Math.random() * 3 }));
    this.pupil = 0.3;
    this.breathing = 0;
    this.lift = 0; // how far the trunk had to rise to keep the body out of the ground
    this.feet = cat.legs.map((leg) => ({ pos: leg.home.clone(), from: new THREE.Vector3(), swing: false, u: 0, dur: 0.2, roll: 0, roll0: 0, armed: true }));
    this.tail = cat.tail.map(() => ({ pitch: makeSpring(), yaw: makeSpring() }));
    this.furLength = cat.fur.uFurLength.value;
  }

  // ---------- Intentions ----------

  setPose(pose, rate = 7) {
    this.target = pose;
    this.rate = rate;
  }

  go(x, z, speed, stop = 0.12) {
    this.goal = { x, z, speed, stop };
    this.face = null;
  }

  halt() { this.goal = null; }

  headingTo(p) { return Math.atan2(p.x - this.pos.x, p.z - this.pos.z); }
  distanceTo(p) { return Math.hypot(p.x - this.pos.x, p.z - this.pos.z); }

  /** Up on all four planted feet, so able to walk. */
  get standing() { return Math.min(...this.p.ik) > 0.85 && this.p.y > -0.24; }
  get airborne() { return this.leap?.stage === 'air'; }

  /** Crouch, spring, and land with the body centred on `to` ({ x, y, z }). */
  jump(to, { clear = 0.22, gather = 0.42, perch = null, aim = true } = {}) {
    this.goal = null;
    this.leap = { stage: 'gather', t: 0, gather, to: new THREE.Vector3(to.x, to.y ?? 0, to.z), from: new THREE.Vector3(), clear, perch, aim, v: 0, T: 0, u: 0 };
  }

  meow() { this.meowT = 0.75; }

  // ---------- Update ----------

  update(dt) {
    if (dt <= 0) return;
    this.time += dt;
    this.updateLeap(dt);
    if (this.leap?.stage !== 'air') this.travel(dt);
    this.updatePose(dt);
    this.updateTrunk(dt);
    this.updateHead(dt);
    this.updateFace(dt);
    this.updateLegs(dt);
    this.updateTail(dt);

    // Fur streams back a little at speed, and stands on end in a fright.
    const { fur } = this.cat;
    fur.uWind.value.set(-this.turnRate * 0.04, 0, -this.speed * 0.08);
    fur.uFurLength.value += (this.furLength * (1 + 0.75 * this.puff) - fur.uFurLength.value) * ease(dt, this.puff > 0.1 ? 14 : 1.5);
    this.cat.root.updateMatrixWorld(true);
  }

  updateLeap(dt) {
    const j = this.leap;
    if (!j) return;
    j.t += dt;
    if (j.stage === 'gather') {
      if (j.aim) {
        this.setPose(GATHER, 11);
        this.gaze = j.to;
        this.face = this.headingTo(j.to);
      } else {
        this.face = this.heading; // sideways or backward, still facing the same way
      }
      const aimed = Math.abs(wrapAngle(this.face - this.heading)) < 0.12;
      if (j.t < j.gather || (!aimed && j.t < 2) || this.speed > 0.3) return;
      j.stage = 'air';
      j.t = 0;
      j.from.copy(this.pos);
      j.fromHeading = this.heading;
      j.turn = wrapAngle(this.face - this.heading);
      const rise = Math.max(0, j.to.y - j.from.y) + j.clear;
      const drop = j.from.y + rise - j.to.y;
      j.v = Math.sqrt(2 * GRAVITY * rise);
      j.T = j.v / GRAVITY + Math.sqrt((2 * drop) / GRAVITY);
      this.perch = null;
      this.speed = 0;
      this.turnRate = 0;
    } else if (j.stage === 'air') {
      j.u = clamp(j.t / j.T, 0, 1);
      this.pos.lerpVectors(j.from, j.to, j.u);
      this.pos.y = j.from.y + j.v * j.t - 0.5 * GRAVITY * j.t * j.t;
      this.heading = j.fromHeading + j.turn * smooth(j.u);
      // The body follows its own path through the air: nose up on the way up, nose down on the way down.
      const across = Math.hypot(j.to.x - j.from.x, j.to.z - j.from.z) / j.T;
      const climb = Math.atan2(j.v - GRAVITY * j.t, across + 0.8);
      this.setPose(airPose(smooth(j.u * 1.3 - 0.1), clamp(-0.65 * climb, -0.75, 0.55)), 20);
      if (j.u < 1) return;
      this.pos.copy(j.to);
      this.perch = j.perch;
      j.stage = 'land';
      j.t = 0;
      this.setPose(LANDING, 24);
      this.cat.legs.forEach((leg, i) => {
        if (leg.front) this.footHome(leg, 0.03, this.feet[i].pos);
      });
    } else if (j.t > 0.34) {
      this.leap = null;
    } else if (j.t > 0.13) {
      this.setPose(STAND, 9);
    }
  }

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
    const { pos, goal } = this;
    let want = 0;
    let turn = 0;
    if (goal && this.standing && !this.leap) {
      this.steerPoint(goal, v1);
      const left = this.distanceTo(goal);
      turn = wrapAngle(this.headingTo(v1) - this.heading);
      if (left < goal.stop) {
        this.goal = null;
      } else {
        // Slow down in time to stop, and for sharp turns; start by turning on the spot.
        const brake = goal.speed > 1.5 ? 5 : 2.2;
        want = Math.min(goal.speed, Math.max(0.22, Math.sqrt(2 * brake * Math.max(0, left - goal.stop * 0.7))));
        want *= Math.abs(turn) > 1.9 ? 0 : clamp(Math.cos(turn * 0.8), 0.12, 1);
      }
    } else if (this.face !== null && (this.standing || this.leap)) {
      turn = wrapAngle(this.face - this.heading);
      if (Math.abs(turn) < 0.04) turn = 0;
    }
    const before = this.speed;
    const rate = want > this.speed ? (goal?.speed > 3 ? 7.5 : 2.6) : 5.5;
    this.speed += clamp(want - this.speed, -rate * dt, rate * dt);
    this.accel += ((this.speed - before) / dt - this.accel) * ease(dt, 8);

    // Turning has momentum too.
    const most = this.leap ? 5 : 2.4 + this.speed * 0.9;
    const spin = clamp(turn * (4 + this.speed), -most, most);
    this.turnRate += clamp(spin - this.turnRate, -22 * dt, 22 * dt);
    this.heading = wrapAngle(this.heading + this.turnRate * dt);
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
      const s = Math.sin(this.heading);
      const c = Math.cos(this.heading);
      const ground = 0.5 * (this.room.groundAt(pos.x + s * 0.17, pos.z + c * 0.17, pos.y) + this.room.groundAt(pos.x - s * 0.26, pos.z - c * 0.26, pos.y));
      pos.y += (ground - pos.y) * ease(dt, 9);
    }

    // ----- Gait: chosen by speed, with some reluctance to change back and forth -----
    const v = this.speed;
    if (this.gait === 'walk' && v > 1.4) this.gait = 'trot';
    else if (this.gait === 'trot' && v > 2.8) this.gait = 'gallop';
    else if (this.gait === 'gallop' && v < 2.3) this.gait = 'trot';
    else if (this.gait === 'trot' && v < 1.15) this.gait = 'walk';
    this.trot += ((this.gait !== 'walk') - this.trot) * ease(dt, 7);
    this.gallop += ((this.gait === 'gallop') - this.gallop) * ease(dt, 7);
    const mix = (f) => lerp(lerp(f(GAITS.walk), f(GAITS.trot), this.trot), f(GAITS.gallop), this.gallop);
    const slow = clamp(1 - v / WALK, 0, 1) * (1 - this.trot);
    this.duty = mix((g) => g.duty) + 0.1 * slow; // slower walks keep more feet down
    this.stride = (mix((g) => g.travel) - 0.17 * slow);
    this.step = mix((g) => g.step);
    this.beat = [0, 1, 2, 3].map((i) => mix((g) => g.beat[i]));
    this.moving = v > 0.08 || Math.abs(this.turnRate) > 0.35;
    // Strides per second: whatever keeps the planted feet still on the ground.
    this.cadence = this.moving ? Math.max((v * this.duty) / this.stride, 1.25 * clamp(Math.abs(this.turnRate) / 1.2, 0, 1), 0.7) : 0;
    this.phase = frac(this.phase + this.cadence * dt);
  }

  updatePose(dt) {
    const { pose, p, target, rate } = this;
    for (const k in pose) {
      const s = pose[k];
      if (Array.isArray(s)) {
        for (let i = 0; i < s.length; i++) p[k][i] = spring(s[i], target[k][i], rate, dt);
      } else {
        p[k] = spring(s, target[k], rate, dt);
      }
    }
  }

  updateTrunk(dt) {
    const { cat, p, trot, gallop, time } = this;
    const cyc = this.phase * TAU;
    const g = this.moving && !this.leap ? clamp(this.speed / WALK, 0, 1) : 0;
    this.effort = (this.effort ?? 0) + (g - (this.effort ?? 0)) * ease(dt, 8);
    const go = this.effort;
    const walk = go * (1 - trot);
    const jog = go * trot * (1 - gallop);
    const race = go * gallop;

    this.breathing += dt * (this.sleeping ? 1.5 : 2.5 + 5 * race) * (this.purr > 0.1 ? 1.2 : 1);
    const tremble = this.purr * 0.0016 * Math.sin(time * 157); // a purr runs at about 25 Hz

    // The trunk dips twice a stride in a walk and trot, and once in a gallop, where the back does the work:
    // it folds as the hind feet reach past the fore, and opens out as they drive off.
    const fold = Math.cos(cyc - TAU * 0.93);
    cat.hips.position.set(
      cat.rest.hips.x + 0.008 * walk * Math.sin(cyc),
      cat.rest.hips.y + p.y - 0.012 * go - 0.012 * race + 0.007 * walk * Math.cos(2 * (cyc - 0.9)) + 0.014 * jog * Math.cos(2 * (cyc - 2.6)) + 0.03 * race * fold + tremble,
      cat.rest.hips.z + p.z,
    );
    const shuffle = this.wiggle * Math.sin(time * 21);
    cat.hips.position.x += 0.012 * shuffle;
    const lean = clamp(this.turnRate * this.speed * 0.035, -0.22, 0.22); // bank into fast turns
    cat.hips.rotation.set(
      p.pitch - clamp(this.accel * 0.012, -0.1, 0.1) + 0.085 * race * Math.cos(cyc - TAU * 0.62),
      p.yaw - 0.05 * walk * Math.sin(cyc) + 0.09 * shuffle,
      p.roll + 0.045 * walk * Math.sin(cyc + 0.5) - lean + 0.03 * shuffle,
    );
    const flex = 0.24 * race * fold;
    const curve = clamp(this.turnRate * 0.13, -0.42, 0.42); // the spine bends along the turn
    const snake = 0.05 * walk * Math.sin(cyc);
    cat.spine.rotation.set(p.spine + flex, p.bend + curve + snake - 0.05 * shuffle, -0.022 * walk * Math.sin(cyc + 0.5));
    cat.chest.rotation.set(p.spine + flex * 0.4, p.bend + curve + snake - 0.04 * shuffle, -0.022 * walk * Math.sin(cyc + 0.5));

    // Breath fills the flanks more than the chest, and a sleeping cat breathes slowly and deeply.
    const breath = 1 + (this.sleeping ? 0.026 : 0.014 + 0.01 * race) * Math.sin(this.breathing);
    cat.spine.scale.set(breath, breath, 1);
    cat.chest.scale.set(1 / breath, 1 / breath, 1);

    cat.root.rotation.y = this.heading;
    cat.legs.forEach((leg, i) => {
      (leg.blade ?? leg.upper).position.copy(leg.root);
      leg.upper.rotation.set(p.legs[i * 3], 0, leg.side * p.splay * (leg.front ? 0.3 : 1));
      leg.lower.rotation.x = p.legs[i * 3 + 1];
      leg.paw.rotation.set(p.legs[i * 3 + 2], 0, 0);
    });

    // Rest on the ground: if any part of the posed cat would sink into it, lift the cat.
    cat.root.updateMatrixWorld(true);
    let sunk = 0;
    if (!this.airborne) {
      for (const probe of cat.probes) {
        if (!probe.rests) continue; // the head may dip below its resting height
        const planted = probe.leg >= 0 ? Math.max(p.ik[probe.leg], this.reach[probe.leg].w) : 0; // these are placed by IK instead
        sunk = Math.min(sunk, probe.bone.localToWorld(v1.copy(probe.offset)).y - this.pos.y - probe.r + planted * 0.5);
      }
    }
    this.lift = -sunk;
    cat.hips.position.y += this.lift;
    cat.root.updateMatrixWorld(true);
  }

  updateHead(dt) {
    const { cat, p } = this;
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
      yaw = clamp(this.turnRate * 0.35, -0.6, 0.6); // look where it is going
    }
    yaw = clamp(yaw, -1.35, 1.35);
    pitch = clamp(pitch, -0.75, 0.85);
    const off = Math.hypot(yaw - this.glance.yaw, pitch - this.glance.pitch);
    if (this.pursuit || !this.gaze || off > 0.14) this.glance = { yaw, pitch };
    const w = this.pursuit ? 15 : 10;
    const hy = spring(this.headYaw, this.glance.yaw * 0.92, w, dt);
    const hx = spring(this.headPitch, this.glance.pitch * 0.85, w, dt);
    // The eyes get there first, and the head catches up.
    const eyeYaw = clamp((yaw - hy) * p.look, -0.32, 0.32);
    const eyePitch = clamp((pitch - hx) * p.look, -0.2, 0.2);
    for (const ball of cat.eyeballs) ball.rotation.set(eyePitch, eyeYaw, 0);

    const meow = Math.sin(Math.PI * clamp(this.meowT / 0.75, 0, 1));
    const bob = 0.03 * this.effort * (1 - this.trot) * Math.sin(this.phase * TAU * 2);

    // Aim the head in the world frame (or the chest's, when it is lying loose), then share the turn with the neck.
    e1.set(p.headPitch + hx * p.look - 0.35 * meow + bob, p.headYaw + hy * p.look, p.headTilt, 'YXZ');
    const aim = q1.setFromEuler(e1);
    const chest = cat.chest.getWorldQuaternion(q2).invert();
    const level = chest.multiply(new THREE.Quaternion().setFromAxisAngle(UP, this.heading)); // world frame, seen from the chest
    const frame = new THREE.Quaternion().slerp(level, clamp(p.lock, 0, 1));
    const total = frame.multiply(aim);
    const angle = 2 * Math.acos(clamp(Math.abs(total.w), 0, 1));
    if (angle > 2.1) total.slerp(IDENTITY, 1 - 2.1 / angle); // as far as a neck turns
    cat.neck.quaternion.copy(IDENTITY).slerp(total, 0.48);
    cat.neck.quaternion.multiply(q2.setFromAxisAngle(RIGHT, p.neck));
    cat.head.quaternion.copy(cat.neck.quaternion).invert().multiply(total);
    cat.head.updateWorldMatrix(true, true);
  }

  updateFace(dt) {
    const { cat, p, time } = this;
    this.meowT = Math.max(0, this.meowT - dt);
    const meow = Math.sin(Math.PI * clamp(this.meowT / 0.75, 0, 1));

    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blinkT = 0.17;
      this.nextBlink = 2.5 + Math.random() * 5 + this.arousal * 6; // a cat on the hunt hardly blinks
    }
    this.blinkT = Math.max(0, this.blinkT - dt);
    const blink = Math.sin(Math.PI * clamp(this.blinkT / 0.17, 0, 1));
    const closed = clamp(Math.max(p.eyes, blink, this.squint, 0.7 * this.purr), 0, 1);
    for (const lid of cat.lids) {
      lid.rotation.x = lerp(-1.0, 1.25, closed); // the lid tips forward over the eye…
      lid.parent.scale.y = 1 - 0.78 * closed; // …and the eye narrows to a slit
    }
    this.pupil += (lerp(0.2, 0.6, clamp(this.arousal, 0, 1)) - this.pupil) * ease(dt, 5);
    cat.eye.uPupil.value = this.pupil;

    // Each ear swivels on its own, toward whatever the cat is attending to or a sound only it can hear.
    const flat = clamp(-p.ears + 0.35 * this.gallop + this.puff, 0, 1);
    const alert = clamp(p.ears + this.arousal * 0.5, 0, 1);
    this.earTurn.forEach((ear, i) => {
      const side = i ? 1 : -1;
      ear.next -= dt;
      if (ear.next < 0) {
        ear.to = Math.random() < 0.55 ? 0 : side * (0.15 + Math.random() * 0.75);
        ear.next = (ear.to ? 0.3 : 1.2) + Math.random() * (this.sleeping ? 7 : 3);
      }
      const turn = spring(ear.s, ear.to * (1 - alert), 16, dt);
      cat.ears[i].rotation.set(0.12 * alert - 0.55 * flat, turn + side * 0.75 * flat - side * 0.1 * alert, -side * 0.55 * flat);
    });

    const open = Math.max(p.mouth, meow);
    cat.mouth.scale.set(1 + 0.3 * open, 0.12 + 1.1 * open, 1);
    cat.mouth.position.y = cat.rest.mouth.y - 0.012 * open + (p.mouth > 0.1 ? 0 : 0.0004 * Math.sin(time * 3));
  }

  /** Where a foot stands under the resting body, `ahead` metres further on. */
  footHome(leg, ahead, out, heading = this.heading) {
    // Cats place their feet almost in a single line, the more so the faster they go.
    const narrow = 1 - 0.38 * (this.effort ?? 0);
    out.set(leg.home.x * narrow, 0, leg.home.z + ahead).applyAxisAngle(UP, heading);
    out.x += this.pos.x;
    out.z += this.pos.z;
    if (this.perch) {
      const dx = out.x - this.perch.x;
      const dz = out.z - this.perch.z;
      const d = Math.hypot(dx, dz);
      const most = this.perch.r - 0.05;
      if (d > most) { out.x = this.perch.x + (dx / d) * most; out.z = this.perch.z + (dz / d) * most; }
      out.y = this.perch.y;
    } else {
      out.y = this.airborne ? this.pos.y : this.room.groundAt(out.x, out.z, this.pos.y);
    }
    return out;
  }

  updateLegs(dt) {
    const { cat, p, feet, leap } = this;
    const flying = this.airborne;
    const cadence = Math.max(this.cadence ?? 0, 0.01);
    const swingTime = this.moving ? clamp((1 - this.duty) / cadence, 0.09, 0.42) : 0.24;
    const cosH = Math.cos(this.heading);
    const sinH = Math.sin(this.heading);

    cat.legs.forEach((leg, i) => {
      const foot = feet[i];
      const reach = this.reach[i];
      reach.w += ((reach.on ? 1 : 0) - reach.w) * ease(dt, 13);
      // Hind feet stay on the ground for the first instant of a leap, driving the body off it.
      const pushing = flying && !leg.front && leap.t < 0.09;
      const weight = pushing ? 1 : p.ik[i];

      if (weight < 0.05 && reach.w < 0.02) {
        // Fully posed: forget the old footprint, so the foot lands under the body next time.
        this.footHome(leg, 0, foot.pos);
        foot.swing = false;
        foot.roll = 0;
        return;
      }

      const beat = frac(this.phase - this.beat[i]); // 0 at touchdown, `duty` at lift-off
      const due = this.moving && !leap && beat >= this.duty;
      if (!due) foot.armed = true;
      const home = this.footHome(leg, 0, v1);
      const off = Math.hypot(foot.pos.x - home.x, foot.pos.z - home.z);
      // Standing still, a foot that ended up out of place is moved, one at a time.
      const tidy = !this.moving && !flying && off > 0.045 && !feet.some((f) => f.swing);
      if (!foot.swing && !flying && ((due && foot.armed) || tidy || off > 0.42)) {
        foot.armed = false;
        foot.swing = true;
        foot.u = 0;
        foot.dur = swingTime;
        foot.from.copy(foot.pos);
        foot.roll0 = foot.roll;
      }

      if (foot.swing) {
        foot.u = Math.min(1, foot.u + dt / foot.dur);
        const u = foot.u;
        // Aim for where the body will be when the foot comes down, half a stance ahead of it.
        const left = (1 - u) * foot.dur;
        const to = this.footHome(leg, this.speed * left + (this.moving ? this.stride * 0.5 * clamp(this.speed / 0.3, 0, 1) : 0), v1, this.heading + this.turnRate * (left + 0.1));
        if (!leg.front && this.gait === 'walk' && this.effort > 0.6) {
          // The hind paw steps into the print the forepaw on its side has just left.
          const print = feet[i - 2].swing ? feet[i - 2].from : feet[i - 2].pos;
          if (Math.hypot(print.x - to.x, print.z - to.z) < 0.09) to.lerp(print, 0.8);
        }
        const s = smooth(u);
        const height = (this.moving ? this.step : 0.035) * (leg.front ? 1 : 0.75);
        foot.pos.x = lerp(foot.from.x, to.x, s);
        foot.pos.z = lerp(foot.from.z, to.z, s);
        foot.pos.y = Math.max(lerp(foot.from.y, to.y, s), lerp(foot.from.y, to.y, smooth(u * 2)) * +(to.y > foot.from.y)) + height * Math.sin(Math.PI * u ** 0.85);
        // The wrist flicks back as the paw leaves the ground and straightens to meet it again.
        const curl = (leg.front ? 1.15 : 0.7) * (this.moving ? 1 : 0.5) * (0.65 + 0.35 * this.trot);
        foot.roll = foot.roll0 * (1 - u) ** 2 + curl * Math.sin(Math.PI * u ** 0.75) - 0.1 * smooth(u * 3 - 2) * this.effort;
        if (u >= 1) { foot.swing = false; foot.pos.y = to.y; }
      } else {
        // On the ground: as the body passes over the foot, the heel comes up and it rolls onto the toes.
        const behind = -((foot.pos.x - this.pos.x) * sinH + (foot.pos.z - this.pos.z) * cosH - leg.home.z);
        const rollTo = smooth((behind - 0.02) / 0.2) * (leg.front ? 0.85 : 0.65);
        foot.roll += (rollTo - foot.roll) * ease(dt, 30);
      }

      const at = v2.copy(foot.pos);
      let roll = foot.roll;
      if (reach.w > 0.001) {
        at.lerp(reach.pos, reach.w);
        roll = lerp(roll, reach.pitch, reach.w);
      }
      this.placeFoot(leg, at, roll, Math.max(weight, reach.w));
    });
  }

  /** Two-bone IK: bend the leg so the paw stands at `at`, tipped forward onto its toes by `roll`. */
  placeFoot(leg, at, roll, weight) {
    // The wrist or hock sits above and behind the ball of the foot, which it pivots on.
    const PIVOT = 0.03;
    const goal = v1.copy(leg.ankle);
    goal.x = 0;
    goal.z -= PIVOT;
    goal.applyAxisAngle(RIGHT, roll);
    goal.z += PIVOT;
    goal.applyAxisAngle(UP, this.heading).add(at);
    leg.parent.worldToLocal(goal);

    const joint = leg.blade ?? leg.upper;
    if (leg.blade) {
      // The shoulder blade glides toward the reach and rides up over a loaded leg.
      const z = goal.z - leg.root.z;
      joint.position.z = leg.root.z + clamp(z * 0.4, -0.065, 0.065) * weight;
      const squash = (leg.len1 + leg.len2) * 0.93 - Math.hypot(goal.y - leg.root.y, z);
      joint.position.y = leg.root.y + clamp(squash * 0.35, -0.012, 0.035) * weight;
    }
    goal.sub(joint.position);

    const down = Math.hypot(goal.x, goal.y);
    const d = clamp(Math.hypot(down, goal.z), Math.abs(leg.len1 - leg.len2) + 0.03, leg.len1 + leg.len2 - 0.001);
    const aim = Math.atan2(goal.z, down); // direction to the paw, forward of straight-down
    const inner = Math.acos(clamp((leg.len1 ** 2 + d * d - leg.len2 ** 2) / (2 * leg.len1 * d), -1, 1));
    const a1 = leg.front ? Math.max(aim - inner, -1.2) : Math.min(aim + inner, 1.2); // or the elbow or knee would come out through the back
    const a2 = Math.atan2(d * Math.sin(aim) - leg.len1 * Math.sin(a1), d * Math.cos(aim) - leg.len1 * Math.cos(a1));
    const upper = leg.rest1 - a1;
    const lower = wrapAngle(leg.rest2 - a2 - upper);
    leg.upper.rotation.x = lerp(leg.upper.rotation.x, upper, weight);
    leg.upper.rotation.z = lerp(leg.upper.rotation.z, Math.atan2(goal.x, Math.max(0.12, -goal.y)), weight);
    leg.lower.rotation.x = lerp(leg.lower.rotation.x, lower, weight);

    // Keep the sole at the angle asked for, whatever the rest of the leg is doing.
    const inverse = leg.lower.getWorldQuaternion(q1).invert();
    const sole = q2.setFromAxisAngle(UP, this.heading).multiply(new THREE.Quaternion().setFromAxisAngle(RIGHT, roll));
    leg.paw.quaternion.slerp(inverse.multiply(sole), weight);
  }

  /** The tail is a damped whip: its base is aimed, and the rest follows late, hangs, and lies on what is below it. */
  updateTail(dt) {
    const { cat, p, time } = this;
    const go = this.effort;
    const n = cat.tail.length;
    const hips = cat.hips.getWorldQuaternion(new THREE.Quaternion());
    const back = v1.set(0, 0, 1).applyQuaternion(hips);
    // Hips pitched past upright would flip the heading, so take it from the root unless the cat is lying twisted.
    const base = this.heading + clamp(wrapAngle(Math.atan2(back.x, back.z) - this.heading), -0.6, 0.6) * +(Math.abs(p.pitch) < 0.9);

    const friendly = clamp(this.mood, 0, 1) * smooth((p.y + 0.12) / 0.1) * (1 - this.gallop);
    const travelling = go * (1 - friendly) * smooth((p.y + 0.12) / 0.1);
    let pitchTo = p.tailUp + travelling * (0.35 + 0.35 * this.gallop) + friendly * (1.35 - p.tailUp);
    let yawTo = base + p.tailYaw;
    const curl = lerp(p.tailCurl - 0.05 * travelling, 0.015, friendly);

    const at = cat.hips.localToWorld(v2.copy(cat.tail[0].position));
    const len = cat.tail[1].position.length();
    const parent = hips;
    const lashing = Math.sin(time * 5.2) * this.lash * 0.2;
    const flick = this.twitch * Math.max(0, Math.sin(time * 2.7) + Math.sin(time * 4.3) - 0.7);
    for (let i = 0; i < n; i++) {
      const s = this.tail[i];
      const k = i / (n - 1);
      const tip = smooth((k - 0.55) / 0.45);
      if (i > 0) {
        pitchTo += curl + (p.tailHook + 0.32 * friendly) * tip;
        yawTo += p.tailWrap + lashing;
      }
      const sway = p.tailSway * 0.1 * Math.sin(time * 1.7 - i * 0.55) * (0.3 + k) + 0.06 * go * Math.sin(this.phase * TAU - i * 0.5) + flick * tip * 0.45 * Math.sin(time * 13);
      // Unwrap so the spring never goes the long way round.
      s.yaw.v = yawTo + wrapAngle(s.yaw.v - yawTo);
      const w = 17 - 8 * k;
      for (const [part, to] of [[s.yaw, yawTo + sway], [s.pitch, pitchTo]]) {
        part.d += (w * w * (to - part.v) - 2 * 0.62 * w * part.d) * dt;
        part.v += part.d * dt;
      }
      // Lie along the ground instead of passing through it, and hang over the edge of a perch.
      const cos = Math.cos(s.pitch.v);
      const nx = at.x - Math.sin(s.yaw.v) * cos * len;
      const nz = at.z - Math.cos(s.yaw.v) * cos * len;
      const floor = this.room.groundAt(nx, nz, this.pos.y) + 0.032;
      if (at.y + Math.sin(s.pitch.v) * len < floor) {
        s.pitch.v = Math.asin(clamp((floor - at.y) / len, -1, 1));
        s.pitch.d = Math.max(0, s.pitch.d);
      }
      const world = new THREE.Quaternion().setFromEuler(e1.set(s.pitch.v, s.yaw.v, 0, 'YXZ'));
      cat.tail[i].quaternion.copy(parent).invert().multiply(world);
      parent.copy(world);
      const c = Math.cos(s.pitch.v) * len;
      at.x -= Math.sin(s.yaw.v) * c;
      at.z -= Math.cos(s.yaw.v) * c;
      at.y += Math.sin(s.pitch.v) * len;
    }
  }
}
