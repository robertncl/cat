import * as THREE from 'three';
import { TAU, clamp, lerp, smooth, swing, still, wrapAngle } from './springs.js';

const at = new THREE.Vector3();
const back = new THREE.Vector3();
const euler = new THREE.Euler();
const parent = new THREE.Quaternion();
const world = new THREE.Quaternion();
const inverse = new THREE.Quaternion();

/** The tail is a damped whip: its base is aimed, and the rest follows late, hangs, and lies on what is below it. */
export class Tail {
  constructor(body) {
    this.body = body;
    this.joints = body.cat.tail.map(() => ({ pitch: still(), yaw: still() })); // in world space
  }

  update(dt) {
    const { cat, p, time, gait, heading, room, pos } = this.body;
    const go = gait.going.v;
    const gallop = gait.gallop.v;
    const n = cat.tail.length;
    cat.hips.getWorldQuaternion(parent);
    back.set(0, 0, 1).applyQuaternion(parent);
    // Hips pitched past upright would flip the heading, so take it from the cat as a whole unless it is lying twisted.
    const base = heading + clamp(wrapAngle(Math.atan2(back.x, back.z) - heading), -0.6, 0.6) * +(this.body.pitch > -0.9);

    const upright = smooth((p.y + 0.12) / 0.1) * (1 - p.down);
    const friendly = clamp(this.body.mood, 0, 1) * upright * (1 - gallop);
    const travelling = go * (1 - friendly) * upright;
    // It streams out behind a cat on the move, and trails after the hips when they rise or fall.
    const trail = clamp(-0.22 * this.body.climb, -0.7, 0.7);
    let pitchTo = p.tailUp + travelling * (0.35 + 0.35 * gallop) + cat.breed.gait.tail * upright + friendly * (1.35 - p.tailUp) + trail;
    let yawTo = base + p.tailYaw;
    const curl = lerp(p.tailCurl - 0.05 * travelling, 0.015, friendly);

    cat.hips.localToWorld(at.copy(cat.tail[0].position));
    const len = cat.tail[1].position.length();
    const lashing = Math.sin(time * 5.2) * this.body.lash * 0.2;
    const flick = this.body.twitch * Math.max(0, Math.sin(time * 2.7) + Math.sin(time * 4.3) - 0.7);
    const stiff = 1 / Math.sqrt(cat.size * cat.anatomy.shape.tail + 0.05); // a longer tail swings more slowly
    this.joints.forEach((s, i) => {
      const k = i / (n - 1);
      const tip = smooth((k - 0.55) / 0.45);
      if (i > 0) {
        pitchTo += curl + (p.tailHook + 0.32 * friendly) * tip;
        yawTo += p.tailWrap + lashing;
      }
      const idle = p.tailSway * 0.1 * Math.sin(time * 1.7 - i * 0.55) * (0.3 + k);
      const stride = 0.07 * go * Math.sin(gait.phase * TAU - i * 0.5) * (1 - 0.6 * gallop);
      const wave = 0.09 * gallop * go * Math.sin(gait.phase * TAU - 1 - i * 0.7); // up and down, along its length
      const flicked = flick * tip * 0.45 * Math.sin(time * 13);

      // Rather than pass through the ground it lies along it, or hangs over the edge of a perch.
      const cos = Math.cos(s.pitch.v);
      const floor = room.groundAt(at.x - Math.sin(s.yaw.v) * cos * len, at.z - Math.cos(s.yaw.v) * cos * len, pos.y) + 0.032 * cat.size;
      const lowest = Math.asin(clamp((floor - at.y) / len, -1, 1));
      const w = (17 - 8 * k) * stiff;
      s.yaw.v = yawTo + wrapAngle(s.yaw.v - yawTo); // never the long way round
      swing(s.yaw, yawTo + idle + stride + flicked, w, 0.62, dt);
      swing(s.pitch, Math.max(pitchTo + wave, lowest), w, 0.62, dt);
      if (s.pitch.v < lowest) { s.pitch.v = lowest; s.pitch.d = Math.max(0, s.pitch.d); }

      world.setFromEuler(euler.set(s.pitch.v, s.yaw.v, 0, 'YXZ'));
      cat.tail[i].quaternion.copy(inverse.copy(parent).invert()).multiply(world);
      parent.copy(world);
      const c = Math.cos(s.pitch.v) * len;
      at.x -= Math.sin(s.yaw.v) * c;
      at.z -= Math.cos(s.yaw.v) * c;
      at.y += Math.sin(s.pitch.v) * len;
    });
  }
}
