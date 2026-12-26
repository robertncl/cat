import * as THREE from 'three';
import { prim, primDistance, buildField, surfaceNets, noise3 } from './sdf.js';
import { TAIL_SEGMENTS, EYE_DEPTH, anatomy } from './anatomy.js';
import { REGIONS, mixPaints, paint, colorAt, hairAt } from './coat.js';
import { FUR_SHELLS, createCoatUniforms, createFurMaterial, createSkinMaterial, createEyeMaterial, createLidMaterial } from './fur.js';

// Builds the cat: one skeleton, whatever the breed, and a mesh, face and coat fitted to it for each.

const CELL = 0.009; // meshing resolution, for a cat of ordinary size
const MIN_SHELLS = 14; // fewest fur layers, for when the cat is small on screen
const HIND_STANCE = -0.02; // a relaxed cat stands with its hind paws a little behind where they were modelled

const REGION = Object.fromEntries(REGIONS.map((name, i) => [name, i]));
const LIMBS = new Set(['foreUp', 'foreLow', 'hindUp', 'hindLow', 'paw'].map((name) => REGION[name]));

const mix = (a, b, t) => a + (b - a) * t;
const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const side = (p, s) => [p[0] * s, p[1], p[2]];

// ---------- Mesh ----------

/** Average per-vertex values (`size` of them each) with those of the vertices they share an edge with. */
function smoothOverMesh(values, size, indices, count, rounds) {
  // The mesh is closed, so walking round every triangle visits each edge once in each direction.
  const start = new Uint32Array(count + 1);
  for (let i = 0; i < indices.length; i++) start[indices[i] + 1]++;
  for (let i = 0; i < count; i++) start[i + 1] += start[i];
  const neighbours = new Uint32Array(indices.length);
  const filled = start.slice();
  for (let i = 0; i < indices.length; i++) neighbours[filled[indices[i]]++] = indices[i % 3 === 2 ? i - 2 : i + 1];

  const before = new Float32Array(values.length);
  for (let r = 0; r < rounds; r++) {
    before.set(values);
    for (let i = 0; i < count; i++) {
      const share = 0.5 / (start[i + 1] - start[i]);
      const row = i * size;
      for (let b = 0; b < size; b++) values[row + b] = 0.5 * before[row + b];
      for (let k = start[i]; k < start[i + 1]; k++) {
        const other = neighbours[k] * size;
        for (let b = 0; b < size; b++) values[row + b] += share * before[other + b];
      }
    }
  }
}

/** Which way the hair is combed: toward the tail on the body, down the chest and legs, up the ears. */
function combing(region, nz) {
  if (LIMBS.has(region)) return [-1, region === REGION.hindUp ? -0.45 : -0.25];
  if (region === REGION.ear) return [0.8, -1];
  if (region === REGION.chest || region === REGION.neck) return [-0.3 - 0.9 * ss(-0.1, 0.6, nz), -1 + 0.7 * ss(-0.1, 0.6, nz)];
  return [-0.3, -1];
}

/** Wrinkles on bare skin: which of a family of parallel folds a point is on, and how deep they run there. */
function wrinkles(A, region, x, y, z) {
  const s = A.size;
  const wander = noise3((x / s) * 14, (y / s) * 14, (z / s) * 14) * 3.2;
  const depth = 0.4 + 0.9 * noise3((x / s) * 9 + 20, (y / s) * 9, (z / s) * 9);
  const patchy = 1.6 * Math.max(0, depth - 0.72); // on most of the body, only here and there
  const hx = x / A.headScale;
  const hy = (y - A.J.head[1]) / A.headScale;
  switch (REGIONS[region]) {
    case 'head': return [hx * 150 + wander * 0.7, depth * ss(0.018, 0.045, hy)];
    case 'cheek': return [(hy * 0.8 + hx) * 110 + wander, 0.4 * depth];
    case 'neck': return [((0.62 * y + 0.78 * z) / s) * 88 + wander, depth];
    case 'chest': return [((0.75 * z + 0.65 * y) / s) * 60 + 1.6 * wander, 0.7 * patchy];
    case 'foreUp': case 'hindUp': return [((0.8 * y + 0.6 * z) / s) * 55 + 1.7 * wander, 0.7 * patchy];
    case 'foreLow': case 'hindLow': return [(y / s) * 75 + 1.3 * wander, 0.35 * patchy];
    case 'torso': return [((z + 0.5 * y) / s) * 42 + 1.8 * wander, 0.6 * patchy];
    default: return [0, 0];
  }
}

/** One seamless skin for the whole cat, with everything the shaders need to know at each vertex. */
function buildMesh(A, breed, spans) {
  const cell = CELL * A.size;
  const solid = A.prims.filter((p) => !p.carve);
  const lo = [0, 0, 0];
  const hi = [0, 0, 0];
  for (const p of solid) {
    const r = Math.max(p.ra, p.rb) * Math.max(1, p.sx, p.sy, p.sz);
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], Math.min(p.a[i], p.b[i]) - r);
      hi[i] = Math.max(hi[i], Math.max(p.a[i], p.b[i]) + r);
    }
  }
  const bounds = [lo.map((v) => (Math.floor(v / cell) - 2) * cell), hi.map((v) => (Math.ceil(v / cell) + 2) * cell)];
  const { positions, indices } = surfaceNets(buildField(A.prims, ...bounds, cell));
  const count = positions.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal.array;

  const regions = new Uint8Array(count);
  const furLen = new Float32Array(count);
  const furDir = new Float32Array(count * 3);
  const folds = new Float32Array(count * 2);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const nBones = spans.length;
  const weights = new Float32Array(count * nBones); // every bone's pull on every vertex
  const reach = spans.map((s) => prim({ a: s.a, b: s.b, ra: 0 }));

  for (let i = 0; i < count; i++) {
    const [x, y, z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const [nx, ny, nz] = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]];

    // Which body part is this?
    let best = Infinity;
    for (const p of solid) {
      const d = primDistance(p, x, y, z);
      if (d < best) { best = d; regions[i] = REGION[p.tag]; }
    }
    const region = regions[i];
    if (breed.fur.bare) [folds[i * 2], folds[i * 2 + 1]] = wrinkles(A, region, x, y, z);
    else furLen[i] = hairAt(A, breed.fur, region, x, y, z, nx, ny, nz);

    // Flatten the combing direction onto the skin.
    const [gy, gz] = combing(region, nz);
    const dot = gy * ny + gz * nz;
    furDir[i * 3] = -nx * dot;
    furDir[i * 3 + 1] = gy - ny * dot;
    furDir[i * 3 + 2] = gz - nz * dot;
    if (region === REGION.ear && breed.fur.tufts) {
      // The long hairs on the tip of the ear run together into a point.
      const [tx, ty, tz] = A.J.earTip;
      const gather = ss(0.7, 0.95, (y - A.J.ear[1]) / (ty - A.J.ear[1]));
      const to = [Math.sign(x) * tx - x, ty + 1.4 * furLen[i] - y, tz - z];
      const n = [nx, ny - 0.8, nz];
      for (let k = 0; k < 3; k++) furDir[i * 3 + k] = mix(furDir[i * 3 + k], 0.85 * to[k] / furLen[i] - 0.45 * n[k], gather);
    }

    // Skin weights: each bone pulls in proportion to how close its stretch of body is.
    const row = i * nBones;
    let sum = 0;
    for (let b = 0; b < nBones; b++) {
      const d = Math.max(primDistance(reach[b], x, y, z), 1e-3) / spans[b].r;
      sum += weights[row + b] = 1 / (d * d * d * d * d * d);
    }
    for (let b = 0; b < nBones; b++) weights[row + b] /= sum;
  }

  // Let the weights bleed into their neighbours, so skin stretches over a joint instead of tearing at it.
  smoothOverMesh(weights, nBones, indices, count, 10);
  for (let i = 0; i < count; i++) {
    const row = weights.subarray(i * nBones, (i + 1) * nBones);
    let total = 0;
    for (let k = 0; k < 4; k++) {
      let top = 0;
      for (let b = 1; b < nBones; b++) if (row[b] > row[top]) top = b;
      skinIndex[i * 4 + k] = top;
      skinWeight[i * 4 + k] = row[top];
      total += row[top];
      row[top] = 0;
    }
    for (let k = 0; k < 4; k++) skinWeight[i * 4 + k] /= total;
  }

  if (breed.fur.bare) {
    // Wrinkles of one body part do not line up with the next one's, so they fade out where the two meet.
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i];
      const b = indices[i % 3 === 2 ? i - 2 : i + 1];
      if (regions[a] !== regions[b]) folds[a * 2 + 1] = folds[b * 2 + 1] = 0;
    }
  } else {
    // Fur changes length gradually, and vanishes around the eyes and nose.
    smoothOverMesh(furLen, 1, indices, count, 10);
    const { J, eyeR, headScale } = A;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
      const eye = Math.hypot(Math.abs(x) - J.eye[0], y - J.eye[1], z - J.eye[2]);
      const nose = Math.hypot(x, y - J.nose[1], z - J.nose[2]);
      furLen[i] *= ss(eyeR * 0.92, eyeR * 1.9, eye) * ss(0.01 * headScale, 0.032 * headScale, nose);
    }
  }

  const add = (name, array, size) => geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  add('color', new Float32Array(count * 3), 3);
  add('marks', new Float32Array(count * 3), 3);
  add('folds', folds, 2);
  add('furLen', furLen, 1);
  add('furDir', furDir, 3);
  add('skinIndex', skinIndex, 4);
  add('skinWeight', skinWeight, 4);

  // The fur shells reuse the skin's buffers; instancing draws all the layers in one call.
  const shells = new THREE.InstancedBufferGeometry();
  shells.setIndex(geometry.index);
  for (const [name, attribute] of Object.entries(geometry.attributes)) if (name !== 'folds') shells.setAttribute(name, attribute);
  return { geometry, shells, regions };
}

// ---------- Face parts ----------

/** Nose leather: broad and flat along the top, narrowing to the lip. */
function noseGeometry() {
  const g = new THREE.SphereGeometry(1, 20, 14);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (y < 0 ? 1 + 0.72 * y : 1));
    p.setY(i, y > 0 ? y * 0.7 : y);
  }
  g.computeVertexNormals();
  return g;
}

/** A tapering hair that bows back under its own weight. */
function whiskerGeometry() {
  const g = new THREE.CylinderGeometry(0.0003, 0.0012, 1, 4, 7).translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - 0.16 * p.getY(i) ** 2);
  return g;
}

// ---------- Model ----------

export function createCat() {
  const root = new THREE.Group();

  // --- Skeleton. Every bone is unrotated at rest, so a bone's local axes match the cat's. ---
  const bones = [];
  const rig = []; // for each bone, how to find its joint and the stretch of body it carries in a given anatomy
  const bone = (parent, joint, span) => {
    const b = new THREE.Bone();
    parent.add(b);
    bones.push(b);
    rig.push({ joint, span, parent: bones.indexOf(parent) });
    return b;
  };
  const named = (parent, joint, span = joint) => bone(parent, (A) => A.J[joint], (A) => A.spans[span]);

  const hips = named(root, 'hips');
  const spine = named(hips, 'spine');
  const chest = named(spine, 'chest');
  const belly = bone(spine, (A) => A.J.spine, (A) => A.spans.belly); // the loose skin underneath, which swings
  const neck = named(chest, 'neck');
  const head = named(neck, 'head');
  neck.rotation.order = head.rotation.order = 'YXZ';

  const mirrored = (span, s) => ({ a: side(span.a, s), b: side(span.b, s), r: span.r });
  const ears = [-1, 1].map((s) => bone(head, (A) => side(A.J.ear, s), (A) => mirrored(A.spans.ear, s)));

  const tail = [];
  for (let i = 0; i < TAIL_SEGMENTS; i++) {
    const at = (A, k) => A.J.tail.map((v, n) => mix(v, A.J.tailEnd[n], k / TAIL_SEGMENTS));
    tail.push(bone(tail[i - 1] ?? hips, (A) => at(A, i), (A) => ({ a: at(A, i), b: at(A, i + 1), r: A.spans.tail.r })));
  }

  // Legs: FL, FR, HL, HR. Each is a chain of upper, lower, paw and toes.
  const legs = [];
  for (const front of [true, false]) {
    for (const s of [-1, 1]) {
      const names = front ? ['shoulder', 'elbow', 'wrist', 'foreBall'] : ['hip', 'knee', 'hock', 'hindBall'];
      const spans = front ? ['foreUp', 'foreLow', 'forePaw', 'foreToes'] : ['hindUp', 'hindLow', 'hindPaw', 'hindToes'];
      const part = (parent, k) => bone(parent, (A) => side(A.J[names[k]], s), (A) => mirrored(A.spans[spans[k]], s));
      const trunk = front ? chest : hips;
      // Forelegs hang from shoulder blades that slide under the skin; a cat has no collarbone to hold them still.
      const blade = front ? bone(trunk, (A) => side(A.J.shoulder, s), (A) => mirrored(A.spans.blade, s)) : null;
      const upper = part(blade ?? trunk, 0);
      const lower = part(upper, 1);
      const paw = part(lower, 2);
      const toes = part(paw, 3);
      upper.rotation.order = 'ZYX'; // swing in the leg's plane first, then splay sideways
      legs.push({
        parent: trunk, blade, upper, lower, paw, toes, front, side: s, names,
        home: new THREE.Vector3(), // where the paw stands
        ankle: new THREE.Vector3(), // from there up to the wrist or hock…
        ball: new THREE.Vector3(), // …and to the ball of the foot, on which it rolls
        root: new THREE.Vector3(), // shoulder or hip joint, relative to the trunk
      });
    }
  }
  const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));

  // --- Skin and fur ---
  const coatUniforms = createCoatUniforms();
  const furMaterial = createFurMaterial(coatUniforms);
  const skinMaterial = createSkinMaterial(coatUniforms);
  const skinMesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), skinMaterial);
  const furMesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), furMaterial);
  skinMesh.castShadow = true;
  for (const m of [skinMesh, furMesh]) {
    m.receiveShadow = true;
    m.frustumCulled = false; // the rest-pose bounds mean nothing once the cat moves
    root.add(m);
    m.bind(skeleton, m.matrixWorld);
  }

  // --- Face ---
  const mats = {
    eye: createEyeMaterial(),
    lid: createLidMaterial(),
    nose: new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.5 }),
    nostril: new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    mouth: new THREE.MeshStandardMaterial({ color: '#5a2630', roughness: 0.8 }),
    lip: new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    whisker: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }),
  };
  const onHead = (obj) => { head.add(obj); return obj; };

  const eyes = [-1, 1].map((s) => {
    const eye = onHead(new THREE.Group());
    eye.scale.x = s; // so that x runs outward in both, and the eyelids mirror each other
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), mats.eye);
    eye.add(ball, new THREE.Mesh(new THREE.SphereGeometry(1.035, 40, 28), mats.lid));
    return { group: eye, ball, side: s };
  });
  const nose = onHead(new THREE.Mesh(noseGeometry(), mats.nose));
  for (const s of [-1, 1]) {
    const hole = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mats.nostril);
    hole.position.set(0.5 * s, -0.12, 0.74);
    hole.scale.set(0.24, 0.17, 0.3);
    hole.rotation.z = 0.5 * s;
    nose.add(hole);
  }
  const mouth = onHead(new THREE.Mesh(new THREE.SphereGeometry(0.021, 16, 12), mats.mouth));
  const lip = onHead(new THREE.Mesh(new THREE.BufferGeometry(), mats.lip));

  // Whiskers fan out from each side of the muzzle, with a few more over the eyes. Each side swings as one.
  const whiskers = [-1, 1].map((s) => {
    const pad = onHead(new THREE.Group());
    const hairs = new THREE.InstancedMesh(whiskerGeometry(), mats.whisker, 6);
    const one = new THREE.Object3D();
    for (let k = 0; k < 6; k++) {
      const brow = k >= 4;
      one.position.set(0, 0.006 * k - 0.008, brow ? 0 : -0.003 * k);
      one.rotation.set(0, s * (0.1 + (k % 4) * 0.12), -s * (Math.PI / 2 + 0.28 - (k % 4) * 0.19));
      one.scale.set(1, brow ? 0 : 0.17 - 0.008 * k, 1);
      one.updateMatrix();
      hairs.setMatrixAt(k, one.matrix);
    }
    hairs.count = 4;
    hairs.frustumCulled = false;
    pad.add(hairs);
    return pad;
  });

  // --- Spheres used to rest the cat on the floor and to tell when it is being petted ---
  const probes = [];
  const probe = (owner, at, leg = -1, rests = true) => probes.push({ bone: owner, at, leg, rests, offset: new THREE.Vector3(), r: 0 });
  probe(hips, (A) => A.probes.hips);
  probe(spine, (A) => A.probes.spine);
  probe(chest, (A) => A.probes.chest);
  probe(head, (A) => A.probes.head, -1, false);
  legs.forEach((leg, i) => {
    const [, mid, low] = leg.names;
    probe(leg.lower, (A) => [side(A.J[mid], leg.side), A.probes[mid]], i);
    probe(leg.paw, (A) => [side(A.J[low], leg.side), A.probes.ankle], i);
    probe(leg.paw, (A) => { const [x, , z] = leg.front ? A.foreHome : A.hindHome; return [[x * leg.side, A.probes.paw, z], A.probes.paw]; }, i);
  });

  const sphere = new THREE.Sphere();
  /** Does this world-space ray touch the cat? */
  function hit(ray) {
    root.updateMatrixWorld(true);
    return probes.some((p) => {
      if (p.leg >= 0) return false;
      p.bone.localToWorld(sphere.center.copy(p.offset));
      sphere.radius = p.r * 1.25;
      return ray.intersectsSphere(sphere);
    });
  }

  const cat = {
    root, hips, spine, chest, belly, neck, head, ears, tail, legs, eyes, mouth, whiskers, probes, hit, setBreed, setCoat, setFurDetail,
    breed: null, anatomy: null, size: 1,
    rest: { hips: new THREE.Vector3(), mouth: new THREE.Vector3() },
    eye: mats.eye.userData.uniforms,
    lid: mats.lid.userData.uniforms,
    fur: furMaterial.userData.uniforms,
  };

  // --- Fitting a breed ---
  const built = new Map(); // meshes already made, by breed
  let body = null;

  /** Become another breed. Nothing the cat is doing is disturbed: only its proportions change under it. */
  function setBreed(breed) {
    if (!built.has(breed.id)) {
      const A = anatomy(breed.shape);
      built.set(breed.id, { A, ...buildMesh(A, breed, rig.map((r) => r.span(A))) });
    }
    body = built.get(breed.id);
    const { A } = body;
    Object.assign(cat, { breed, anatomy: A, size: A.size });
    skinMesh.geometry = body.geometry;
    furMesh.geometry = body.shells;
    furMesh.visible = !breed.fur.bare;

    const joints = rig.map((r) => r.joint(A));
    rig.forEach((r, i) => {
      const from = r.parent < 0 ? [0, 0, 0] : joints[r.parent];
      bones[i].position.set(...joints[i].map((v, n) => v - from[n]));
      skeleton.boneInverses[i].makeTranslation(...joints[i].map((v) => -v));
    });
    const relative = (target, p, owner) => target.set(...p.map((v, n) => v - joints[bones.indexOf(owner)][n]));
    cat.rest.hips.copy(hips.position);
    belly.userData.rest = belly.position.clone();

    for (const leg of legs) {
      const [top, mid, low, ball] = leg.names.map((n) => side(A.J[n], leg.side));
      const home = side(leg.front ? A.foreHome : A.hindHome, leg.side);
      leg.home.set(home[0], home[1], home[2] + (leg.front ? 0 : HIND_STANCE * A.size));
      leg.ankle.set(low[0] - home[0], low[1] - home[1], low[2] - home[2]);
      leg.ball.set(ball[0] - home[0], ball[1] - home[1], ball[2] - home[2]);
      const shank = leg.ankle.clone().sub(leg.ball);
      leg.heelDown = Math.asin(Math.min(1, (A.probes.ankle - leg.ball.y) / shank.length())) - Math.atan2(shank.y, -shank.z); // the roll that lays the heel on the floor
      leg.root.copy((leg.blade ?? leg.upper).position);
      leg.len1 = Math.hypot(mid[1] - top[1], mid[2] - top[2]);
      leg.len2 = Math.hypot(low[1] - mid[1], low[2] - mid[2]);
      leg.rest1 = Math.atan2(mid[2] - top[2], top[1] - mid[1]); // angles forward of straight down
      leg.rest2 = Math.atan2(low[2] - mid[2], mid[1] - low[1]);
      leg.straight = Math.abs(leg.rest1 - leg.rest2) + 0.03; // how far the elbow or knee can open from there
      leg.height = top[1];
    }
    for (const p of probes) {
      const [at, r] = p.at(A);
      relative(p.offset, at, p.bone);
      p.r = r;
    }

    // Face
    const h = A.headScale;
    for (const { group, side: s } of eyes) {
      relative(group.position, side(A.J.eye, s), head);
      group.scale.set(s * A.eyeR, A.eyeR, EYE_DEPTH * A.eyeR);
      group.rotation.set(-0.06, s * mix(0.34, 0.2, A.shape.eyeRound), 0);
    }
    cat.lid.uRound.value = A.shape.eyeRound;
    cat.lid.uSlant.value = A.shape.eyeSlant;
    relative(nose.position, A.J.nose, head);
    nose.scale.set(0.0145, 0.0115, 0.0085).multiplyScalar(h * mix(1, A.shape.snout, 0.5));
    relative(mouth.position, A.J.mouth, head);
    mouth.position.z -= 0.012 * h;
    mouth.scale.setScalar(h);
    cat.rest.mouth.copy(mouth.position);
    const smile = [[-0.03, -0.024], [-0.021, -0.0315], [-0.01, -0.031], [0, -0.024], [0.01, -0.031], [0.021, -0.0315], [0.03, -0.024]]
      .map(([x, y]) => relative(new THREE.Vector3(), A.onFace(x * A.shape.snout, A.noseY + y, breed.fur.bare ? 0 : 0.0035), head));
    const philtrum = [-0.008, -0.016, -0.0245].map((y) => relative(new THREE.Vector3(), A.onFace(0, A.noseY + y, breed.fur.bare ? 0 : 0.0035), head));
    lip.geometry.dispose();
    lip.geometry = joined([smile, philtrum].map((points) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 18, 0.0011 * h, 5)));
    whiskers.forEach((pad, i) => {
      relative(pad.position, side(A.J.whisker, i ? 1 : -1), head);
      pad.scale.setScalar(h);
      pad.visible = !breed.fur.bare; // a sphynx has few whiskers or none
    });

    // Hair
    const { fur } = breed;
    cat.fur.uDensity.value = fur.density / A.size;
    cat.fur.uLie.value = fur.lie;
    cat.fur.uWave.value = fur.wave * 2.2;
    cat.fur.uShag.value = ss(0.035, 0.065, fur.length);
    furMaterial.roughness = mix(0.82, 0.5, fur.gloss);
    furMaterial.sheen = fur.sheen;
    skinMaterial.userData.uniforms.uBare.value = +!!fur.bare;
    root.updateMatrixWorld(true);
  }

  function setCoat(coat) {
    const { A, geometry, regions } = body;
    const paints = mixPaints(coat);
    const { position, normal, color, marks } = geometry.attributes;
    const ground = new THREE.Color();
    const fields = [0, 0, 0];
    for (let i = 0; i < position.count; i++) {
      paint(A, paints, regions[i], position.getX(i), position.getY(i), position.getZ(i), normal.getX(i), normal.getY(i), normal.getZ(i), ground, fields);
      color.setXYZ(i, ground.r, ground.g, ground.b);
      marks.setXYZ(i, ...fields);
    }
    color.needsUpdate = marks.needsUpdate = true;

    const u = coatUniforms;
    u.uInk.value.copy(paints.ink);
    u.uCore.value.copy(paints.core);
    u.uWhite.value.copy(paints.white);
    u.uTips.value.copy(paints.tips);
    u.uUnder.value.copy(paints.under);
    u.uTipping.value = coat.tipping ?? 0;
    u.uBands.value = coat.bands ?? 0;
    u.uUndercoat.value = coat.undercoat ?? 0;

    const [ex, ey, ez] = A.J.eye;
    cat.lid.uLid.value.copy(colorAt(A, paints, REGION.head, ex, ey + 1.3 * A.eyeR, ez + 0.4 * A.eyeR, 0, 0.5, 0.8)).multiplyScalar(0.8);
    cat.lid.uRim.value.copy(paints.rim);
    mats.eye.userData.uniforms.uIris.value.copy(paints.eyes);
    mats.nose.color.copy(paints.nose);
    mats.nostril.color.copy(paints.nose).multiplyScalar(0.18);
    mats.lip.color.copy(colorAt(A, paints, REGION.muzzle, 0.01 * A.headScale, A.J.muzzle[1] - 0.01, A.J.muzzle[2] + 0.03, 0, 0, 1)).multiplyScalar(0.3);
  }

  /**
   * Draw only as many fur shells as the screen can tell apart: about three for every two pixels
   * of fur length. `pixelsPerMetre` is the cat's scale on screen.
   */
  function setFurDetail(pixelsPerMetre) {
    const { uShells } = cat.fur;
    const hair = Math.max(0.021, cat.breed.fur.length * 1.2) * cat.size;
    const wanted = Math.min(FUR_SHELLS, Math.max(MIN_SHELLS, hair * pixelsPerMetre * 1.6));
    const { shells } = body;
    if (shells.instanceCount !== uShells.value || Math.abs(wanted - uShells.value) >= 2) { // ignore small changes, so the count does not flicker
      shells.instanceCount = uShells.value = Math.round(wanted);
    }
  }

  return cat;
}

/** Several tube geometries as one. */
function joined(parts) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    out.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap((g) => [...g.attributes[name].array]), 3));
  }
  let from = 0;
  out.setIndex(parts.flatMap((g) => { const at = from; from += g.attributes.position.count; return [...g.index.array].map((i) => i + at); }));
  for (const g of parts) g.dispose();
  return out;
}
