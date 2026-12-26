import { prim, primDistance, smin } from './sdf.js';

// A cat's frame and outline, worked out from its breed's proportions.
// Rest pose: standing, facing +Z, floor at y = 0. Lengths are in metres, at about twice life size.

export const TAIL_SEGMENTS = 8;
export const EYE_DEPTH = 0.72; // eyeballs are flattened, or they would bulge out of so small a face

/** An ordinary cat. Breeds are described by how they differ from it, so most numbers are ratios. */
const ORDINARY = {
  size: 1,
  trunk: 1, width: 1, depth: 1, // length of the back, then breadth and depth of the body
  belly: 0, // a paunch, or a tucked-up waist if negative
  foreleg: 1, hindleg: 1, bone: 1, // leg lengths, and how heavily built they are
  neck: 1, nape: 1, // length and thickness
  tail: 1, brush: 1, taper: 0.62, // tail length, thickness, and how much of that is left at its tip
  head: 1, skull: [1, 1], // overall size of the head, then breadth and height of the skull
  brow: 0, // a domed forehead
  cheek: 1, wedge: 0.25, // fullness, and how far the cheeks run on into the muzzle
  muzzle: 1, snout: 1, chin: 1, // length and breadth of the muzzle
  nose: 0, // how far up the face the nose sits: 1 is level with the eyes
  ear: 1, earWidth: 1, earSet: 1, earLean: 0, earTip: 0, // height, breadth, distance apart, outward tilt, roundness of the tip
  fold: false, // ears folded forward over the brow
  eye: 1, eyeSet: 1, eyeRound: 0.45, eyeSlant: 0.16, // size, distance apart, 0 almond to 1 circular, upward tilt in radians
};

const mirrorX = ([x, y, z]) => [-x, y, z];
const mix = (a, b, t) => a + (b - a) * t;

/** Distance from a point to the blended outline (negative inside). */
function distance(prims, x, y, z) {
  let d = 1e3;
  for (const p of prims) {
    const other = primDistance(p, x, y, z);
    d = p.carve ? -smin(-d, other, p.k) : smin(d, other, p.k);
  }
  return d;
}

export function anatomy(breedShape) {
  const b = { ...ORDINARY, ...breedShape };

  // ---------- Joints ----------
  // Legs are built from the floor up. Short legs are short above the paws, not in them.
  const S = 0.088 * mix(1, b.width, 0.6); // legs sit this far either side of the centre line
  const F = b.foreleg;
  const H = b.hindleg;
  const zs = 0.225 + 0.235 * (b.trunk - 1); // shoulder and hip, fore and aft
  const zh = -0.25 - 0.235 * (b.trunk - 1);
  const along = (z) => zh + ((z + 0.25) / 0.475) * (zs - zh); // from an ordinary trunk to this one
  const J = {
    shoulder: [S, 0.065 + 0.325 * F, zs], elbow: [S, 0.065 + 0.185 * F, zs - 0.1 * F], wrist: [S, 0.065, zs - 0.088 * F],
    hip: [S, 0.038 + 0.392 * H, zh], knee: [S, 0.038 + 0.237 * H, zh + 0.082 * H], hock: [S, 0.038 + 0.096 * H, zh - 0.045 * H], hindToe: [S, 0.038, zh - 0.015 * H],
  };
  const foreHome = [S, 0, J.wrist[2] + 0.026]; // where a paw touches the floor
  const hindHome = [S, 0, J.hindToe[2] + 0.003];
  J.foreBall = [S, 0.02, foreHome[2] + 0.014]; // and the ball of the foot, where the toes bend
  J.hindBall = [S, 0.02, hindHome[2] + 0.012];

  // The trunk hangs between them. Extra depth goes mostly below the back.
  const sag = 0.045 * (b.depth - 1);
  const rear = J.hip[1] - 0.005 - sag;
  const front = J.shoulder[1] + 0.02 - sag;
  J.hips = [0, J.hip[1] + 0.025, zh - 0.02];
  J.chest = [0, J.shoulder[1] + 0.065, along(0.1)];
  J.spine = [0, mix(J.hips[1], J.chest[1], 0.5) + 0.01, along(-0.09)];
  J.tail = [0, J.hip[1] + 0.025, zh - 0.14];
  J.tailEnd = [0, J.tail[1] + 0.01, J.tail[2] - 0.64 * b.tail];

  const HS = 1.08 * b.head;
  const nape = [0, front + 0.04, along(0.19)];
  const big = 0.098 * HS - 0.106; // a large head sits further out from the shoulders
  const C = J.head = [0, nape[1] + 0.155 * b.neck + 0.4 * big, nape[2] + 0.19 * b.neck + 0.5 * big];
  J.neck = [0, nape[1] + 0.03 * b.neck, nape[2] + 0.075 * b.neck];
  const onHead = ([x, y, z]) => [C[0] + x * HS, C[1] + y * HS, C[2] + z * HS]; // the face is modelled about its own centre

  // ---------- Outline ----------
  const prims = [];
  const add = (o) => {
    prims.push(prim(o));
    if (o.a[0] !== 0) prims.push(prim({ ...o, a: mirrorX(o.a), b: mirrorX(o.b ?? o.a) }));
  };
  const addHead = (o) => add({ ...o, a: onHead(o.a), b: o.b && onHead(o.b), ra: o.ra * HS, rb: o.rb && o.rb * HS, k: o.k * HS });

  const w = b.width;
  const d = b.depth;
  const waist = 1 + 0.16 * Math.min(0, b.belly);
  add({ tag: 'torso', a: [0, rear + 0.01 * (1 - waist), zh - 0.02], b: [0, front, along(0.1)], ra: 0.118 * waist, rb: 0.125, k: 0.04, squash: [0.84 * w, d, 1] });
  add({ tag: 'torso', a: [0, rear - 0.005, zh - 0.06], ra: 0.112, k: 0.04, squash: [0.85 * w, d, 0.9] });
  add({ tag: 'chest', a: [0, front - 0.012, along(0.15)], ra: 0.136, k: 0.04, squash: [0.76 * w, d, 0.88] });
  add({ tag: 'torso', a: [0.05 * w, front + 0.042, along(0.14)], ra: 0.06, k: 0.04 });
  if (b.belly > 0) add({ tag: 'torso', a: [0, mix(rear, front, 0.4) - 0.045 - 0.03 * b.belly, along(-0.1)], ra: 0.095, k: 0.06, squash: [w, d, 1.35] });
  add({ tag: 'neck', a: nape, b: [0, C[1] - 0.03, C[2] - 0.03], ra: 0.09 * b.nape, rb: 0.068 * b.nape, k: 0.045 });

  const limb = mix(1, b.bone, 0.6); // muscle varies less than bone does
  const upper = mix(1, Math.min(1, F), 0.35); // short legs have less room for a shoulder
  const thigh = mix(1, Math.min(1, H), 0.35);
  add({ tag: 'foreUp', a: [S - 0.014, J.shoulder[1], J.shoulder[2] - 0.01], b: J.elbow, ra: 0.056 * limb * upper, rb: 0.045 * limb, k: 0.03, squash: [0.85, 1, 1] });
  add({ tag: 'foreLow', a: J.elbow, b: J.wrist, ra: 0.04 * b.bone, rb: 0.032 * b.bone, k: 0.02 });
  add({ tag: 'paw', a: [S, 0.032 * mix(1, b.bone, 0.5), foreHome[2] + 0.008], ra: 0.051 * b.bone, k: 0.015, squash: [0.72, 0.62, 1] });
  add({ tag: 'hindUp', a: [S - 0.006, J.hip[1], J.hip[2]], b: J.knee, ra: 0.094 * limb * thigh, rb: 0.056 * limb, k: 0.035, squash: [0.72, 1, 1] });
  add({ tag: 'hindLow', a: J.knee, b: J.hock, ra: 0.046 * limb, rb: 0.029 * b.bone, k: 0.02 });
  add({ tag: 'hindLow', a: J.hock, b: J.hindToe, ra: 0.028 * b.bone, rb: 0.029 * b.bone, k: 0.015 });
  add({ tag: 'paw', a: [S, 0.031 * mix(1, b.bone, 0.5), hindHome[2] + 0.014], ra: 0.049 * b.bone, k: 0.015, squash: [0.72, 0.6, 1] });
  add({ tag: 'tail', a: [0, J.tail[1], J.tail[2] + 0.03], b: J.tailEnd, ra: 0.036 * b.brush, rb: 0.036 * b.brush * b.taper, k: 0.03 });

  // ----- Head -----
  const [broad, high] = b.skull;
  const noseY = mix(-0.024, 0.002, b.nose);
  const noseZ = 0.09 + 0.056 * b.muzzle; // tip of the nose, out from the centre of the head
  addHead({ tag: 'head', a: [0, 0.004, 0.004], ra: 0.098, k: 0.03, squash: [broad, 0.9 * high, 0.97] });
  if (b.brow) addHead({ tag: 'head', a: [0, 0.032 * high, 0.03 + 0.012 * b.brow], ra: 0.06, k: 0.03, squash: [broad, 1, 1] });
  const pad = [0.019 * b.snout, noseY - 0.018, noseZ - 0.018 - 0.022 * b.muzzle];
  const cheek = [0.05 * broad, -0.028, 0.034];
  addHead({
    tag: 'cheek', a: cheek, b: cheek.map((v, i) => mix(v, pad[i], b.wedge)), k: 0.028,
    ra: 0.049 * b.cheek, rb: mix(0.049 * b.cheek, 0.03 * b.snout, b.wedge),
  });
  addHead({ tag: 'head', a: [0, 0.006, 0.055], b: [0, noseY + 0.006, noseZ - 0.02], ra: 0.036 * mix(1, b.snout, 0.6), rb: 0.0205 * b.snout, k: 0.022 });
  addHead({ tag: 'muzzle', a: pad, ra: 0.029 * b.snout, k: 0.014 });
  addHead({ tag: 'muzzle', a: [0, noseY - 0.037, noseZ - 0.026 - 0.026 * b.muzzle], ra: 0.024 * b.chin, k: 0.018 });

  // ----- Ears, planted on the skull -----
  const earX = 0.062 * broad * b.earSet;
  const earY = 0.004 + 0.088 * high * Math.sqrt(1 - Math.min(0.9, (earX / (0.098 * broad)) ** 2)) - 0.014;
  const base = [earX, earY, -0.008];
  const wide = 0.05 * b.earWidth;
  let tip;
  if (b.fold) {
    // A low ridge, with the flap turned forward and down over the brow like a cap.
    const ridge = [earX + 0.006, earY + 0.013, 0.004];
    tip = [earX + 0.004, earY + 0.001, 0.05];
    addHead({ tag: 'ear', a: base, b: ridge, ra: wide * 0.72, rb: wide * 0.55, k: 0.014, squash: [1, 1, 0.6] });
    addHead({ tag: 'ear', a: ridge, b: tip, ra: wide * 0.5, rb: wide * 0.2, k: 0.007, squash: [1, 0.62, 1] });
  } else {
    tip = [earX + 0.022 + 0.09 * b.earLean, earY + 0.098 * b.ear, -0.018];
    const up = (t, forward) => base.map((v, i) => mix(v, tip[i], t) + (i === 2 ? forward : 0));
    addHead({ tag: 'ear', a: base, b: tip, ra: wide, rb: mix(0.0115, 0.024, b.earTip), k: 0.012, squash: [1, 1, 0.42] });
    addHead({ tag: 'ear', a: up(0.12, 0.024), b: up(0.72, 0.0125), ra: wide * 0.72, rb: wide * 0.2, k: 0.006, squash: [1, 1, 0.42], carve: true }); // the hollow
  }
  J.ear = onHead(base);
  J.earTip = onHead(tip);

  // ----- Eyes and nose, set into whatever surface that made -----
  const solid = prims.slice();
  const surface = (x, y) => { // how far forward the face comes at a point seen from the front
    const [px, py] = onHead([x, y, 0]);
    let z = C[2] + 0.3 * HS;
    for (let i = 0; i < 60; i++) {
      const gap = distance(solid, px, py, z);
      if (gap < 0.0004) break;
      z -= gap * 0.8;
    }
    return [px, py, z];
  };
  const eyeR = 0.0275 * HS * b.eye;
  J.eye = surface(0.0435 * mix(1, broad, 0.6) * b.eyeSet, 0.007);
  J.eye[2] -= eyeR * 0.44;
  J.nose = surface(0, noseY);
  J.muzzle = onHead([0, noseY - 0.018, noseZ - 0.036]);
  J.mouth = surface(0, noseY - 0.028);
  J.whisker = surface(pad[0] * 1.55, pad[1] - 0.002);
  add({ tag: 'head', a: J.eye, ra: eyeR * 1.035, k: 0.004, squash: [1, 1, EYE_DEPTH], carve: true });

  // ---------- Which stretch of body each bone carries, and how thick it is there ----------
  const trunkR = 0.125 * mix(w, d, 0.5);
  const side = ([, y, z], x) => [x, y, z];
  const spans = {
    hips: { a: [0, rear, J.tail[2] - 0.01], b: [0, rear, J.spine[2]], r: trunkR },
    spine: { a: [0, mix(rear, front, 0.4), J.spine[2]], b: [0, front, J.chest[2]], r: trunkR },
    chest: { a: [0, front, J.chest[2]], b: [0, front, J.shoulder[2] + 0.02], r: trunkR * 1.04 },
    belly: { a: [0, mix(rear, front, 0.3) - 0.105 * d, along(-0.19)], b: [0, mix(rear, front, 0.7) - 0.105 * d, along(0)], r: 0.042 },
    neck: { a: [0, nape[1] + 0.02, nape[2] + 0.06], b: [0, C[1] - 0.02, C[2] - 0.015], r: 0.085 * b.nape },
    head: { a: C, b: onHead([0, -0.02, noseZ - 0.03]), r: 0.09 * HS },
    ear: { a: J.ear, b: J.earTip, r: 0.02 * HS },
    blade: { a: side([0, front + 0.065, along(0.14)], 0.5 * S), b: J.shoulder, r: 0.042 },
    foreUp: { a: J.shoulder, b: J.elbow, r: 0.05 * limb }, foreLow: { a: J.elbow, b: J.wrist, r: 0.035 * b.bone }, forePaw: { a: J.wrist, b: [S, 0.03, J.foreBall[2] - 0.012], r: 0.035 * b.bone },
    foreToes: { a: [S, 0.024, J.foreBall[2] + 0.016], b: [S, 0.02, J.foreBall[2] + 0.04], r: 0.028 * b.bone },
    hindUp: { a: J.hip, b: J.knee, r: 0.066 * limb }, hindLow: { a: J.knee, b: J.hock, r: 0.04 * limb }, hindPaw: { a: J.hock, b: [S, 0.03, J.hindBall[2] - 0.014], r: 0.035 * b.bone },
    hindToes: { a: [S, 0.024, J.hindBall[2] + 0.016], b: [S, 0.02, J.hindBall[2] + 0.04], r: 0.028 * b.bone },
    tail: { r: 0.04 * b.brush },
  };

  // Round shapes that stand in for the body when it rests on the ground or is touched
  const probes = {
    hips: [[0, rear - 0.004, zh - 0.05], 0.112 * d], spine: [[0, mix(rear, front, 0.4), J.spine[2]], 0.117 * d], chest: [[0, front - 0.008, along(0.13)], 0.13 * d],
    head: [onHead([0, 0, 0.035]), 0.1 * HS], elbow: 0.04 * limb, knee: 0.046 * limb, ankle: 0.028 * b.bone, paw: 0.03 * mix(1, b.bone, 0.5),
  };
  if (b.belly > 0) probes.spine[1] += 0.02 * b.belly;

  // ---------- Scale it all to size ----------
  const s = b.size;
  const scaled = (p) => p.map((v) => v * s);
  for (const k in J) J[k] = scaled(J[k]);
  for (const k in spans) spans[k] = { a: spans[k].a && scaled(spans[k].a), b: spans[k].b && scaled(spans[k].b), r: spans[k].r * s };
  for (const k in probes) probes[k] = Array.isArray(probes[k]) ? [scaled(probes[k][0]), probes[k][1] * s] : probes[k] * s;
  return {
    shape: b, J, spans, probes, size: s, headScale: HS * s, eyeR: eyeR * s, legX: S * s,
    foreHome: scaled(foreHome), hindHome: scaled(hindHome),
    noseY, noseZ,
    /** The point of the face at (x, y) seen from in front, `out` proud of the skin; all three in head sizes. */
    onFace: (x, y, out = 0) => { const p = surface(x, y); p[2] += out * HS; return scaled(p); },
    prims: prims.map((p) => prim({ ...p, a: scaled(p.a), b: scaled(p.b), ra: p.ra * s, rb: p.rb * s, k: p.k * s, squash: [p.sx, p.sy, p.sz] })),
  };
}
