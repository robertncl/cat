import * as THREE from 'three';
import { noise3, scatter } from './sdf.js';

// Paints a coat onto the resting body: the ground colour of every vertex, and where its markings go.
// Markings are stored as fields that are positive inside a mark, and the shader draws the edge where a field
// crosses zero. That keeps stripes and spots crisp however far apart the vertices are.

export const REGIONS = ['torso', 'chest', 'neck', 'head', 'cheek', 'muzzle', 'ear', 'foreUp', 'foreLow', 'hindUp', 'hindLow', 'paw', 'tail'];
const R = Object.fromEntries(REGIONS.map((name, i) => [name, i]));
const TRUNK = new Set([R.torso, R.chest, R.neck, R.foreUp, R.hindUp]);
const LEG = new Set([R.foreUp, R.foreLow, R.hindUp, R.hindLow, R.paw]);
const FACE = new Set([R.head, R.cheek, R.muzzle]);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Positive within `r` of the line from a to b, 1 on it. */
const line = (x, y, z, [ax, ay, az], [bx, by, bz], r) => {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return 1 - Math.hypot(x - ax - t * dx, y - ay - t * dy, z - az - t * dz) / (r * (1 - 0.5 * t));
};

/**
 * Where a point of the resting body is, in terms that mean the same for every breed: the matching point on an
 * ordinary cat's body, the point relative to the head, and how far along the tail it is.
 */
function locate(A, region, x, y, z, out) {
  const { J, size, shape } = A;
  const along = (z - J.hip[2]) / (J.shoulder[2] - J.hip[2]);
  const middle = mix(A.spans.hips.a[1], A.spans.chest.a[1], clamp(along, 0, 1));
  out.side = x < 0 ? 0 : 1;
  out.x = Math.abs(x) / (size * mix(1, shape.width, 0.7));
  out.y = 0.42 + (y - middle) / (size * shape.depth);
  out.z = -0.25 + 0.475 * along;
  if (LEG.has(region)) {
    const front = z > 0.5 * (J.shoulder[2] + J.hip[2]);
    const [top, foot, high, low] = front ? [J.shoulder[1], J.wrist[1], 0.39, 0.065] : [J.hip[1], J.hindToe[1], 0.43, 0.038];
    out.leg = y > foot ? low + ((high - low) * (y - foot)) / (top - foot) : (low * y) / foot; // height up an ordinary leg
  }
  out.over = out.y > 0.42 ? Math.atan2(out.x, out.y - 0.42) * 0.115 : 0.18 + (0.42 - out.y); // distance down the side from the spine
  out.hx = Math.abs(x) / A.headScale;
  out.hy = (y - J.head[1]) / A.headScale;
  out.hz = (z - J.head[2]) / A.headScale;
  out.tail = (J.tail[2] - z) / (J.tail[2] - J.tailEnd[2]);
  return out;
}

const spot = { side: 0, x: 0, y: 0, z: 0, leg: 0, over: 0, hx: 0, hy: 0, hz: 0, tail: 0 };

/** The lines every tabby wears on its face: an M on the brow, and a streak back from the corner of each eye. */
function faceMarks(p, eye) {
  const { hx, hy, hz } = p;
  const brow = (Math.cos((hx - 0.012) * 262) - 0.35) * 0.8 - 3 * (1 - ss(0.03, 0.045, hy) * ss(0.056, 0.044, hx));
  const streak = line(hx, hy, hz, [eye[0] + 0.014, eye[1] - 0.004, eye[2]], [0.1, eye[1] - 0.022, -0.02], 0.0085);
  const cheek = line(hx, hy, hz, [0.05, -0.036, 0.08], [0.1, -0.05, 0], 0.0075);
  return Math.max(brow, streak, cheek);
}

/** The dark markings at a point, as [ink, core]. */
function markings(kind, p, region, ny, nz, tailLength, eye, out) {
  const { x, y, z, over } = p;
  const seed = 40 * p.side; // left and right differ, as they do on a real cat
  const wobble = noise3(x * 7 + seed, y * 7, z * 7) * 2.6;
  const trunk = TRUNK.has(region);
  const under = Math.max(ss(-0.25, -0.85, ny), 0.75 * ss(0.45, 0.85, nz) * ss(0.12, 0.2, z)); // the belly and breast are plainer
  let ink = -1;
  let core = -1;

  if (region === R.tail) {
    const tip = (p.tail - 0.87) / 0.04;
    ink = kind === 'ticked' ? tip : Math.max(tip, Math.sin(p.tail * tailLength * (kind === 'rosettes' ? 62 : 78)) - 0.1);
  } else if (FACE.has(region)) {
    ink = faceMarks(p, eye) - (kind === 'ticked' ? 0.35 : 0);
  } else if (region === R.foreLow || region === R.hindLow || region === R.paw) {
    if (kind === 'rosettes') {
      const [d] = scatter((p.leg + p.x * 0.4) / 0.04, (z + x) / 0.04, 5 + seed);
      ink = 0.34 - d;
    } else if (kind !== 'ticked') ink = Math.sin(p.leg * 88 + wobble * 0.8) - 0.45;
  } else if (trunk) {
    const spine = (0.013 - x) / 0.013 - 4 * (1 - ss(0.3, 0.6, ny));
    if (kind === 'mackerel') {
      const thigh = region === R.hindUp || region === R.foreUp ? 0.5 : 0; // the stripes swing round into bars on the legs
      const gaps = 1.1 * ss(0.56, 0.74, noise3(x * 12 + seed, y * 12 + 9, z * 12));
      ink = Math.sin(z * mix(82, 44, thigh) + (y * 82 + x * 12) * thigh + over * 9 + wobble) - 0.16 - gaps - 1.4 * under;
    } else if (kind === 'classic') {
      // A bull's-eye on each flank, and a stripe either side of the spine.
      const bend = 0.034 * (noise3(z * 9 + seed, over * 9, 3) - 0.5) + 0.016 * (noise3(z * 22, over * 22 + seed, 8) - 0.5);
      const angle = Math.atan2(over - 0.15, z + 0.05);
      const r = Math.hypot((z + 0.05 + bend) / 1.5, over - 0.15 + 2 * bend) + bend + 0.0085 * angle; // not quite closed, so it winds like a snail
      const shoulder = Math.hypot(z - 0.19, (over - 0.12) / 1.5) + 2 * bend;
      const swirl = r < shoulder + 0.015 ? Math.cos(r * 70 + 0.5) + 0.1 : Math.cos(shoulder * 80 + 0.9);
      const bars = Math.sin(y * 72 + wobble) - 0.25;
      ink = (region === R.hindUp && y < 0.36 ? bars : swirl - 0.02) - 1.5 * under;
      ink = Math.max(ink, 1 - Math.abs(over - 0.045) / 0.011 - 3 * ss(0.16, 0.22, z));
    } else if (kind === 'rosettes') {
      // Broken rings, drawn out along the body, shrinking to solid spots on the belly and limbs.
      const [d, own, u] = scatter(z / 0.078 + 0.5 * Math.floor(over / 0.062), over / 0.062, 11 + seed);
      const solid = Math.max(under, ss(0.32, 0.26, y), ss(0.24, 0.34, z), ss(0.045, 0.02, over));
      const size = mix(0.37, 0.27, solid) * (0.85 + 0.3 * own);
      const ring = 0.115 + 0.05 * noise3(z * 45, over * 45, seed) - (u > 0.12 && own > 0.35 ? 0.09 : 0); // open toward the tail
      ink = solid > 0.5 ? (size - d) * 5 : (ring - Math.abs(d - size)) * 8;
      core = (size - d) * 7 * (1 - solid) - solid;
    }
    if (kind === 'ticked') ink = spine - 0.6;
    else ink = Math.max(ink, spine);
  }
  out[0] = ink;
  out[1] = core;
}

/** Colours of a coat, ready to paint with. */
export function mixPaints(coat) {
  const col = (v, fallback = coat.body) => new THREE.Color(v ?? fallback);
  const [one, two] = coat.patches ?? [coat.ink, coat.core];
  return {
    coat, body: col(coat.body), back: col(coat.back), belly: col(coat.belly), points: col(coat.points), skin: col(coat.skin),
    ink: col(one), core: col(two), white: col('#f7f3eb'), tips: col(coat.tips), under: col(coat.under), rim: col(coat.rim, '#3a2f2c'), nose: col(coat.nose), eyes: col(coat.eyes),
  };
}

const marks = [0, 0];

/**
 * Paint one point of the resting body. `ground` gets its colour before markings, and `fields` how far inside each
 * mark it is: ink, core (or the second patch colour) and white.
 */
export function paint(A, paints, region, x, y, z, nx, ny, nz, ground, fields) {
  const { coat } = paints;
  const p = locate(A, region, x, y, z, spot);
  const { size } = A;
  const trunk = TRUNK.has(region);
  const face = FACE.has(region);
  const eye = [A.J.eye[0] / A.headScale, (A.J.eye[1] - A.J.head[1]) / A.headScale, (A.J.eye[2] - A.J.head[2]) / A.headScale];
  const grain = noise3(x * 26 / size + 7, y * 26 / size, z * 26 / size) - 0.5;

  // ----- Ground colour -----
  ground.copy(paints.body);
  if (trunk || region === R.tail) ground.lerp(paints.back, 0.8 * ss(0.25, 0.95, ny));
  // Pale underneath, which on the thighs means the inside: a knee that faces the floor now will not when the cat sits.
  if (trunk) ground.lerp(paints.belly, ss(-0.1, -0.75, ny + 0.3 * grain) * (region === R.hindUp ? ss(0.1, -0.5, nx * Math.sign(x)) : 1));
  if (region === R.foreLow || region === R.hindLow || region === R.paw) ground.lerp(paints.belly, 0.35 * ss(0.12, 0.04, p.leg));
  if (coat.marks && (face || region === R.neck)) {
    // Pale chin and throat, and pale spectacles
    ground.lerp(paints.belly, 0.9 * ss(-0.03, -0.055, p.hy) * ss(-0.02, 0.05, p.hz));
    if (face) ground.lerp(paints.belly, 0.75 * ss(0.042, 0.026, Math.hypot(p.hx - eye[0], (p.hy - eye[1]) * 1.1, 0.6 * (p.hz - eye[2]))));
  }
  if (coat.points) {
    // Colour develops where the skin is coolest: at the extremities.
    const mask = ss(0.135, 0.075, Math.hypot(p.hx, 0.9 * (p.hy + 0.018), 0.75 * (p.hz - 0.1)) + 0.02 * grain);
    const cool = region === R.ear ? 1 : region === R.tail ? ss(-0.04, 0.14, p.tail) : face ? mask : LEG.has(region) ? ss(0.29, 0.13, p.leg + 0.05 * grain) : 0;
    ground.lerp(paints.points, cool);
  }
  if (region === R.ear) {
    // Bare skin lines the hollow of the ear.
    const up = clamp((y - A.J.ear[1]) / (A.J.earTip[1] - A.J.ear[1]), -1, 1);
    const axis = mix(A.J.ear[0], A.J.earTip[0], up);
    const inside = ss(0.1, 0.5, nz) * ss(0.034, 0.014, Math.abs(Math.abs(x) - axis) / A.headScale + 0.016 * up);
    ground.lerp(paints.skin, (A.shape.fold ? 0.3 : 0.85 * ss(1, 0.8, up)) * inside);
    if (coat.marks && !A.shape.fold) ground.lerp(paints.ink, 0.8 * ss(0.68, 1, up)); // tabbies have dark tips to their ears
  }

  // ----- Markings -----
  let ink = -1;
  let core = -1;
  if (coat.patches) {
    const at = (k, o) => noise3((x / size) * k + o, (y / size) * k + o * 0.7, (z / size) * k + o * 1.3);
    const thin = coat.white || paints.body.getHSL({}).l > 0.6 ? 0.06 * ss(0.1, -0.7, ny) + 0.08 * ss(0.26, 0.12, LEG.has(region) ? p.leg : 1) : 0; // on a white cat they stay on top
    core = (at(6.3, 31) + 0.12 * grain - 0.55 - thin) * 14;
    ink = (at(5.2, 11) + 0.12 * grain - 0.52 - thin) * 14;
  } else if (coat.marks) {
    markings(coat.marks, p, region, ny, nz, 0.64 * A.shape.tail, eye, marks);
    [ink, core] = marks;
  }

  let white = -1;
  if (coat.white) {
    const { paws = 0, chest = 0, face: blaze = 0, tail = 0 } = coat.white;
    const up = (v, soft) => (v + 0.35 * soft * grain) / soft;
    if (LEG.has(region)) white = up(paws * 0.42 - p.leg, 0.03);
    if (trunk) {
      const front = nz * 0.9 - ny * 0.42 - 1.25 + 1.05 * chest; // the bib, seen from in front
      const below = -ny - 1.35 + 0.85 * chest;
      white = Math.max(white, up(Math.max(p.z > 0.12 ? front : -1, below), 0.12));
    }
    if (face) {
      // An upside-down V, widening from the brow to the jaw, and on underneath to meet the bib
      const apex = -0.03 + 0.12 * blaze;
      const front = p.hz - 0.03 + 3 * Math.max(0, -0.045 - p.hy);
      white = Math.max(white, up(Math.min((apex - p.hy) * mix(0.55, 1, blaze) + 0.004 - p.hx, front), 0.008));
    }
    if (region === R.tail && tail) white = up(p.tail - 0.88, 0.03);
  }
  fields[0] = clamp(ink, -1, 1);
  fields[1] = clamp(core, -1, 1);
  fields[2] = clamp(white, -1, 1);
}

/** The finished colour at a point, markings and all: what the shader works out for the fur. */
export function colorAt(A, paints, region, x, y, z, nx, ny, nz) {
  const color = new THREE.Color();
  const f = [0, 0, 0];
  paint(A, paints, region, x, y, z, nx, ny, nz, color, f);
  return color.lerp(paints.core, ss(-0.12, 0.12, f[1])).lerp(paints.ink, ss(-0.12, 0.12, f[0])).lerp(paints.white, ss(-0.12, 0.12, f[2]));
}

/** Length of the hair at a point, in metres. Long coats are long on the body, but every cat has a short-haired face. */
export function hairAt(A, fur, region, x, y, z, nx, ny, nz) {
  const long = fur.length;
  const short = Math.min(long, 0.021);
  const back = ss(0.1, -0.7, nz);
  const down = ss(0.1, -0.7, ny);
  let hair;
  switch (region) {
    case R.torso: hair = long * mix(1, fur.belly, down); break;
    case R.chest: hair = long * mix(1, fur.ruff, ss(-0.1, 0.7, nz - 0.3 * ny)); break;
    case R.neck: hair = long * mix(1.05, fur.ruff, ss(0.75, 0, ny)); break;
    case R.head: hair = short * 0.55; break;
    case R.cheek: hair = short * fur.cheeks; break;
    case R.muzzle: hair = short * 0.28; break;
    case R.ear: {
      const up = (y - A.J.ear[1]) / (A.J.earTip[1] - A.J.ear[1]);
      hair = short * fur.ears + 0.02 * (fur.tufts ?? 0) * ss(0.82, 1.08, up);
      break;
    }
    case R.foreUp: hair = mix(short, long, 0.45) * 0.75; break;
    case R.hindUp: hair = long * mix(0.85, fur.breeches, back); break;
    case R.paw: hair = short * fur.paws; break;
    case R.tail: hair = long * fur.tail; break;
    default: hair = short * mix(0.42, 0.8, back * ss(0.021, 0.04, long)); // a little feathering behind the legs of a long-haired cat
  }
  return hair * A.size;
}
