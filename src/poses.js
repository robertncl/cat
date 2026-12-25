// Body postures. Angles are bone rotations away from the standing rest pose, in radians.
//
// For legs, each chain is [upper, lower, paw] and a positive angle swings the far end of the bone
// backward. `legs` lists FL, FR, HL, HR. `ik` says, per leg, how much the foot is planted on the
// ground (solved by inverse kinematics) rather than posed by those angles.

const REST = [0, 0, 0];
const legs = (fl, hl = fl, fr = fl, hr = hl) => [...fl, ...fr, ...hl, ...hr];
const PLANTED = [1, 1, 1, 1];
const POSED = [0, 0, 0, 0];

export const STAND = {
  y: 0.018, z: 0, pitch: 0.045, roll: 0, yaw: 0, // hips, relative to how the body was modelled
  spine: 0, // arches the back (each of two joints)
  bend: 0, // curls the body sideways (each of two joints)
  legs: legs(REST), splay: 0, ik: PLANTED,
  // The head is held level with the world when `lock` is 1, and moves with the chest when it is 0.
  headPitch: 0, headYaw: 0, headTilt: 0, neck: 0, lock: 1,
  look: 1, // how much the eyes and head follow what the cat is looking at
  // The tail is aimed in world space: pitch of its base, then the change per segment.
  tailUp: -0.75, tailCurl: 0.13, tailHook: 0, tailYaw: 0, tailWrap: 0, tailSway: 1,
  eyes: 0, mouth: 0, ears: 0, // ears: 1 pricked forward, -1 flattened
};

export const P = (o, base = STAND) => ({ ...base, ...o });

const FOLDED_HIND = [-0.76, 1.09, -1.5]; // tucked under a lying body
const REACHING_FORE = [0.78, -2.29, 0.9]; // forearms flat on the floor, sphinx-style
const TUCKED_FORE = [0.95, -2.4, 2.5]; // paws folded back under the chest
const ON_FLOOR = { y: -0.34, ik: POSED, pitch: 0, splay: 0.28, tailUp: -0.7, tailCurl: 0 }; // the tail drapes: it is stopped by the ground

export const SIT = P({
  y: -0.34, z: 0.1, pitch: -1.0, spine: 0.27, splay: 0.28,
  legs: legs(REST, [-0.06, 1.07, -1.18]), ik: [1, 1, 0, 0], // hind legs folded, feet flat
  tailUp: -0.5, tailCurl: 0, tailWrap: 0.33, tailSway: 0.6,
});
export const LIE = P({ ...ON_FLOOR, legs: legs(REACHING_FORE, FOLDED_HIND), tailWrap: 0.22, tailSway: 0.6 });
export const LOAF = P({ ...ON_FLOOR, legs: legs(TUCKED_FORE, FOLDED_HIND), headPitch: 0.1, eyes: 0.5, tailWrap: 0.36, tailSway: 0.2 });

/** Asleep in a ball, nose to tail. */
export const CURL = P({
  ...ON_FLOOR, roll: 0.2, bend: 0.66, legs: legs([0.78, -2.35, 1.0], [-0.95, 1.2, -1.4]),
  lock: 0, neck: 0.7, headPitch: 0.85, headYaw: 0.6, headTilt: 0.3, look: 0,
  eyes: 1, tailYaw: -0.5, tailWrap: -0.36, tailSway: 0,
});
/** Flat out on one side. */
export const SIDE = P({
  ...ON_FLOOR, roll: 1.4, bend: 0.1, splay: 0, legs: legs([-0.75, -0.55, 0.5], [-0.45, 0.5, -0.4], [-0.45, -0.8, 0.7], [-0.2, 0.35, -0.3]),
  lock: 0, headPitch: 0.1, headTilt: 0, look: 0.15, eyes: 0.6, tailWrap: 0.1, tailSway: 0.8,
});
export const NAP = P({ ...LIE, headPitch: 0.62, neck: 0.5, look: 0, eyes: 1, tailWrap: 0.36, tailSway: 0 });

/** Belly to the ground, for stalking. The head stays low and dead level while the shoulder blades roll. */
export const STALK = P({ y: -0.13, pitch: 0.05, neck: 0.5, tailUp: -0.38, tailCurl: 0.05, tailSway: 0.25, ears: 1 });
export const LOWERING = P({ y: -0.2, pitch: 0.12, tailUp: -0.5, tailCurl: 0.06 });
/** Haunches loaded before a leap. */
export const GATHER = P({ y: -0.19, z: -0.05, pitch: -0.14, tailUp: -0.3, tailCurl: 0.05, tailSway: 0.2, ears: 1 });
/** Just touched down: the forelegs have taken the weight and the hindquarters are still coming in. */
export const LANDING = P({ y: -0.13, z: 0.02, pitch: 0.2, spine: 0.08, tailUp: 0.35, tailCurl: -0.02 });

export const SNIFF = P({ y: -0.07, pitch: 0.2, neck: 0.95, headPitch: 0.62, look: 0, tailUp: -0.45, ears: 0.6 });
export const EAT = P({ y: -0.17, pitch: 0.22, neck: 1.0, headPitch: 0.72, look: 0, eyes: 0.35, tailUp: -0.45, tailCurl: 0.06, tailSway: 0.3, splay: 0.05 });
export const PIN = P({ y: -0.05, pitch: 0.42, neck: 0.8, headPitch: 0.75, look: 0, tailUp: 0.2, tailCurl: 0.03, tailSway: 2, ears: 0.5 });

/** Play bow: rump up on planted hind feet, chest down, forelegs slid out in front. */
export const BOW = P({
  y: -0.03, z: -0.07, pitch: 0.75, spine: -0.1, legs: legs([-2.32, 0.26, 0.9], REST), ik: [0, 0, 1, 1],
  headPitch: -0.3, look: 0.2, eyes: 0.5, tailUp: 1.1, tailCurl: 0.08,
});
/** The other half of a good stretch: up on the toes with the back arched. Also what a frightened cat does. */
export const ARCH = P({ y: 0.02, pitch: -0.6, spine: 0.58, neck: 0.5, headPitch: 0.35, look: 0.2, eyes: 0.7, tailUp: 0.9, tailCurl: 0.07 });
export const SCARED = P({ y: 0.02, pitch: -0.6, spine: 0.58, bend: 0.16, tailUp: 1.25, tailCurl: 0.02, tailSway: 0.4, ears: -1 });

/** Reared against a post on the hind legs. The forepaws are placed by the scratching itself. */
export const REAR = P({
  y: -0.12, z: -0.02, pitch: -1.02, spine: -0.04, headPitch: -0.35, look: 0.25, tailUp: -0.3, tailCurl: 0.08, ears: -0.2, eyes: 0.25,
});

/** On its back. `w` rocks it from side to side and `kick` paddles the legs. */
export const rollPose = (w, kick) => P({
  ...ON_FLOOR, roll: Math.PI + 0.45 * w, bend: 0.22 * w,
  legs: legs([-0.5 + kick, -1.2, 0.9], [-0.4 - kick, 0.6, -0.4], [-0.5 - kick, -1.2, 0.9], [-0.4 + kick, 0.6, -0.4]),
  lock: 0, headPitch: 0.2, headTilt: -0.3, look: 0, eyes: 0.5, tailWrap: 0.2 * w,
});

/** Licking the raised right paw; `lick` runs from -1 to 1. */
export const lickPaw = (lick) => P({
  ...SIT, legs: legs(REST, SIT.legs.slice(6, 9), [-0.72, -1.37 + 0.1 * lick, 0.84]), ik: [1, 0, 0, 0],
  neck: 0.25, headPitch: 0.7 + 0.1 * lick, headYaw: -0.12, headTilt: 0.15, look: 0, eyes: 0.7, mouth: 0.3,
});
/** Rubbing the damp paw over the ear. The paw is placed by IK against the head. */
export const wipeFace = (down) => P({
  ...SIT, neck: 0.2, headPitch: 0.55 + 0.25 * down, headYaw: -0.2, headTilt: 0.35 - 0.2 * down, look: 0, eyes: 0.95, ears: -0.2,
});
/** Twisted round to lick the flank. */
export const lickFlank = (lick) => P({
  ...SIT, bend: 0.3, neck: 0.3, headYaw: 1.75, headPitch: 0.95 + 0.13 * lick, look: 0, eyes: 0.7, mouth: 0.3, tailSway: 0.3,
});

const lerp = (a, b, t) => a + (b - a) * t;
const up = P({
  legs: legs([-0.55, -1.15, 1.1], [0.95, -0.55, 0.5]), ik: POSED, tailUp: -0.25, tailCurl: 0.03, ears: 0.6,
});
const over = P({
  spine: 0.12, legs: legs([-0.95, -0.5, 0.6], [-0.1, 0.45, -0.3]), ik: POSED, tailUp: 0.5, tailCurl: 0, ears: 0.6,
});
/** Mid-leap: forelegs tucked and hind legs trailing at first, then forelegs reaching and hind legs drawn up. */
export function airPose(u, pitch) {
  const out = { ...up, pitch };
  for (const k in up) {
    if (k === 'pitch') continue;
    out[k] = Array.isArray(up[k]) ? up[k].map((v, i) => lerp(v, over[k][i], u)) : lerp(up[k], over[k], u);
  }
  return out;
}
