import { lerp } from './springs.js';

// Body postures: how the trunk, head and tail are held, and which feet are on the ground.
//
// Lengths are those of an ordinary cat, and are fitted to other bodies as they are used (see motion.js). Angles are bone
// rotations away from the standing rest pose, in radians. Feet marked in `ik` are planted, and the legs bend to suit; the
// others hang from the body, bent as `legs` says: [upper, lower, paw] for FL, FR, HL and HR, where a positive angle swings
// the far end of the bone backward.

const REST = [0, 0, 0];
const legs = (fl, hl = fl, fr = fl, hr = hl) => [...fl, ...fr, ...hl, ...hr];
const PLANTED = [1, 1, 1, 1];
const HANGING = [0, 0, 0, 0];

export const STAND = {
  x: 0, y: 0, z: 0, pitch: 0.01, roll: 0, yaw: 0, // hips, relative to how the body was modelled
  spine: 0, // arches the back (each of two joints)
  bend: 0, // curls the body sideways (each of two joints)
  down: 0, // 1 when the trunk rests on the ground instead of on the legs
  prop: 0, prone: 0, slide: 0, // 1 sitting up on straight forelegs, lying on the elbows, or with the forelegs slid out in front
  ik: PLANTED, legs: legs(REST),
  splay: [0, 0], // elbows and knees turned out
  fore: 0, hind: 0, // how far the feet stand ahead of their usual place
  heel: 0, // 1 with the hind feet flat on the floor from hock to toe
  tuck: 0, // 1 with the forepaws folded back under the chest
  // The head is held level with the world when `lock` is 1, and moves with the chest when it is 0.
  headPitch: 0, headYaw: 0, headTilt: 0, neck: 0, lock: 1,
  look: 1, // how much the eyes and head follow what the cat is looking at
  // The tail is aimed in world space: pitch of its base, then the change per segment.
  tailUp: -0.75, tailCurl: 0.13, tailHook: 0, tailYaw: 0, tailWrap: 0, tailSway: 1,
  eyes: 0, mouth: 0, ears: 0, // ears: 1 pricked forward, -1 flattened
};

const P = (o, base = STAND) => ({ ...base, ...o });

const FOLDED = legs([0.75, -2.35, 1.0], [-1.17, 1.67, -1.76]); // tucked under a lying body
const ON_FLOOR = { down: 1, pitch: 0, legs: FOLDED, tailUp: -0.7, tailCurl: 0 }; // the tail drapes: it is stopped by the ground

export const SIT = P({ ...ON_FLOOR, prop: 1, spine: 0.24, heel: 1, splay: [0.08, 0.34], tailUp: -0.5, tailWrap: 0.33, tailSway: 0.6 });
/** On its elbows with the forelegs stretched out, like a sphinx. */
export const LIE = P({ ...ON_FLOOR, prone: 1, heel: 1, splay: [0.1, 0.3], tailWrap: 0.22, tailSway: 0.6 });
export const LOAF = P({ ...LIE, tuck: 1, fore: -0.07, spine: 0.04, headPitch: 0.1, eyes: 0.5, tailWrap: 0.36, tailSway: 0.2 });

/** Asleep in a ball, nose to tail: half on its side with its back bent round, its legs folded inside and its chin on its paws. */
export const CURL = P({
  ...ON_FLOOR, ik: HANGING, x: -0.12, z: 0.16, roll: 0.9, bend: 0.62, spine: 0.75,
  splay: [-0.35, -0.6], legs: legs([0.3, -1.7, 1.1], [-0.4, 1.5, -1.2], [0.7, -2.2, 1.0], [-0.7, 1.6, -1.4]),
  lock: 0, neck: 0.7, headPitch: 1.2, headTilt: -0.4, look: 0, eyes: 1, tailYaw: -0.3, tailWrap: -0.42, tailSway: 0,
});
/** Flat out on one side. */
export const SIDE = P({
  ...ON_FLOOR, ik: HANGING, roll: 1.4, bend: 0.1, splay: [-0.16, -0.2], legs: legs([-0.78, -0.55, 0.5], [-0.67, 0.97, -0.76], [-0.48, -0.8, 0.7], [-0.42, 0.82, -0.66]),
  lock: 0, headPitch: 0.1, headTilt: 0, look: 0.15, eyes: 0.6, tailWrap: 0.1, tailSway: 0.8,
});
export const NAP = P({ ...LIE, headPitch: 0.62, neck: 0.5, look: 0, eyes: 1, tailWrap: 0.36, tailSway: 0 });
/** Back on its rump with its hind legs stuck out in front, like a small Buddha. */
export const BUDDHA = P({
  ...ON_FLOOR, ik: HANGING, pitch: -1.15, spine: 0.3, splay: [0.12, 0.42], legs: legs([0.85, -1.2, 0.7], [-0.75, 0.62, -0.2]),
  headPitch: 0.05, tailWrap: 0.2, tailSway: 0.5, eyes: 0.15,
});
/** Bolt upright on its haunches to see further, paws held against the chest. */
export const PERISCOPE = P({
  ...ON_FLOOR, ik: [0, 0, 1, 1], pitch: -1.28, spine: -0.02, hind: 0.09, heel: 1, splay: [0.1, 0.3], legs: legs([0.55, -1.5, 0.9], REST), ears: 1, tailWrap: 0.05,
});

/** Belly to the ground, for stalking. The head stays low and dead level while the shoulder blades roll. */
export const STALK = P({ y: -0.13, pitch: 0.03, neck: 0.5, tailUp: -0.38, tailCurl: 0.05, tailSway: 0.25, ears: 1 });
/** Halfway to the ground, or up from it. */
export const LOWERING = P({ y: -0.17, z: -0.06, pitch: 0.06, heel: 0.45, splay: [0.04, 0.15], tailUp: -0.5, tailCurl: 0.06 });
/** Haunches loaded before a leap. */
export const GATHER = P({ y: -0.19, z: -0.05, pitch: -0.12, heel: 0.35, tailUp: -0.3, tailCurl: 0.05, tailSway: 0.2, ears: 1 });
/** Driving off the hind legs. */
export const LAUNCH = P({ pitch: -0.12, spine: -0.06, ik: [0, 0, 1, 1], legs: legs([-0.4, -1.1, 1.0], [0.5, 0.1, 0.3]), tailUp: -0.2, tailCurl: 0.03, ears: 0.6 });
/** Just touched down: the forelegs have taken the weight and the hindquarters are still coming in. */
export const LANDING = P({ y: -0.07, z: 0.01, pitch: 0.12, spine: 0.1, tailUp: 0.35, tailCurl: -0.02 });

export const SNIFF = P({ y: -0.07, pitch: 0.18, neck: 0.95, headPitch: 0.62, look: 0, tailUp: -0.45, ears: 0.6 });
/** Leaning over the water with a paw to spare. */
export const DABBLE = P({ y: -0.1, z: 0.03, pitch: 0.1, neck: 0.3, tailUp: -0.45, tailSway: 1.4, ears: 1 });
export const EAT = P({ y: -0.1, pitch: 0.2, neck: 0.85, headPitch: 0.72, look: 0, eyes: 0.35, tailUp: -0.45, tailCurl: 0.06, tailSway: 0.3, splay: [0.02, 0.05] });
export const PIN = P({ y: -0.05, pitch: 0.4, neck: 0.8, headPitch: 0.75, look: 0, tailUp: 0.2, tailCurl: 0.03, tailSway: 2, ears: 0.5 });

/** Play bow: rump up over the hind feet, chest down, forelegs slid out in front. */
export const BOW = P({
  y: 0.01, z: -0.1, pitch: 0.68, spine: -0.1, slide: 1, headPitch: -0.3, look: 0.2, eyes: 0.5, tailUp: 1.1, tailCurl: 0.08,
});
/** The other half of a good stretch: up on the toes with the back arched. Also what a frightened cat does. */
export const ARCH = P({ y: 0.035, pitch: -0.55, spine: 0.55, fore: -0.05, hind: 0.06, neck: 0.5, headPitch: 0.35, look: 0.2, eyes: 0.7, tailUp: 0.9, tailCurl: 0.07 });
export const SCARED = P({ y: 0.035, pitch: -0.55, spine: 0.55, fore: -0.05, hind: 0.06, bend: 0.16, tailUp: 1.25, tailCurl: 0.02, tailSway: 0.4, ears: -1 });

/** Reared against a post on the hind legs. The forepaws are placed by the scratching itself. */
export const REAR = P({
  y: -0.1, z: -0.03, pitch: -1.02, spine: -0.04, heel: 0.3, headPitch: -0.35, look: 0.25, tailUp: -0.3, tailCurl: 0.08, ears: -0.2, eyes: 0.25,
});

/** On its back. `w` rocks it from side to side and `kick` paddles the legs. */
export const rollPose = (w, kick) => P({
  ...ON_FLOOR, ik: HANGING, roll: Math.PI + 0.45 * w, bend: 0.22 * w,
  legs: legs([-0.53 + kick, -1.2, 0.9], [-0.62 - kick, 1.07, -0.76], [-0.53 - kick, -1.2, 0.9], [-0.62 + kick, 1.07, -0.76]),
  lock: 0, headPitch: 0.2, headTilt: -0.3, look: 0, eyes: 0.5, tailWrap: 0.2 * w,
});

/** Licking the raised right paw, which is brought up to the mouth. */
export const lickPaw = (base) => ({ ...base, headPitch: 0.6, headYaw: -0.12, headTilt: 0.15, neck: 0.2, look: 0, eyes: 0.7, mouth: 0.3 });
/** Rubbing the damp paw over the ear and down the cheek. */
export const wipeFace = (down) => P({
  ...SIT, neck: 0.2, headPitch: 0.5 + 0.25 * down, headYaw: -0.2, headTilt: 0.35 - 0.2 * down, look: 0, eyes: 0.95, ears: -0.2,
});
/** Twisted round to lick the flank. */
export const LICK_FLANK = P({ ...SIT, bend: 0.3, neck: 0.3, headYaw: 1.75, headPitch: 0.95, look: 0, eyes: 0.7, mouth: 0.3, tailSway: 0.3 });

const up = P({ ik: HANGING, legs: legs([-0.55, -1.15, 1.1], [0.73, -0.08, 0.14]), tailUp: -0.25, tailCurl: 0.03, ears: 0.6 });
const over = P({ spine: 0.12, ik: HANGING, legs: legs([-0.95, -0.5, 0.6], [-0.42, 1.0, -0.7]), tailUp: 0.5, tailCurl: 0, ears: 0.6 });
/** Mid-leap: forelegs tucked and hind legs trailing at first, then forelegs reaching and hind legs drawn up. */
export function airPose(u, pitch) {
  const out = {};
  for (const k in up) out[k] = Array.isArray(up[k]) ? up[k].map((v, i) => lerp(v, over[k][i], u)) : lerp(up[k], over[k], u);
  return { ...out, pitch };
}
