import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCat } from './cat.js';
import { BREEDS } from './breeds.js';
import { CatController, ACTIONS, HABIT_KEY } from './behavior.js';
import { CatAudio } from './audio.js';
import { createRoom, ROAM_RADIUS } from './room.js';
import { ease, spring, still } from './springs.js';

const canvas = document.getElementById('scene');
const BG = '#f3e9dc';

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Keeps the brightest surfaces from clipping to white, so colours come out close to the ones chosen here.
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.8;

const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);
scene.fog = new THREE.Fog(BG, 16, 30);

const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
const focus = new THREE.Vector3(0, 0.3, 0); // the point the camera watches
const orbit = { yaw: 0, pitch: 0.4, distance: 5.4 }; // where it is asked to watch from…
const view = { ...orbit }; // …and where it does, as it gets there gently

// Soft room light for the fur and the reflections in the eyes, plus a sun for shadows.
const room = new RoomEnvironment();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(room, 0.04).texture;
pmrem.dispose();
room.dispose();
scene.environmentIntensity = 0.55;
scene.add(new THREE.HemisphereLight('#fff6ea', '#b9a58c', 0.7));
const sun = new THREE.DirectionalLight('#fff1dc', 2.2);
const SUN_OFFSET = new THREE.Vector3(5, 10, 6); // from the cat, which the sun follows
sun.castShadow = true;
// The shadow map covers just the cat, the only thing casting one. Floor outside it skips the
// soft-shadow lookups, which otherwise cost more than anything else drawn on the floor.
sun.shadow.mapSize.set(512, 512);
Object.assign(sun.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 1, far: 30 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const flat = (geo, color, y) => {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.receiveShadow = true;
  scene.add(m);
  return m;
};
flat(new THREE.RingGeometry(5, 40, 64), '#d8c4a4', 0.004); // a ring level with the rug, so the floor under it is not shaded twice
flat(new THREE.CircleGeometry(5, 64), '#8fb0aa', 0.004);
flat(new THREE.RingGeometry(4.3, 4.55, 64), '#f1e6d2', 0.008);

// Laser-pointer dot marking where the cat is being led
const dot = new THREE.Mesh(
  new THREE.CircleGeometry(0.07, 24),
  new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.9, toneMapped: false }),
);
dot.rotation.x = -Math.PI / 2;
dot.position.y = 0.015;
scene.add(dot);

// ---------- Cat ----------
// Coats have a name of their own in every breed, so the coat is all there is to remember.
let saved = null;
try { saved = localStorage.getItem('cat-fur'); } catch { /* storage unavailable */ }
const breedOf = (coat) => BREEDS.find((b) => b.coats.some((c) => c.id === coat)) ?? BREEDS[0];

const cat = createCat();
cat.setBreed(breedOf(saved));
scene.add(cat.root);
const indoors = createRoom(scene);

// The fur is lit by the same room, boiled down to spherical harmonics (see fur.js). The room is grey and never
// changes, so these are worked out ahead of time: LightProbeGenerator.fromCubeRenderTarget on a 64-pixel
// half-float CubeCamera render of RoomEnvironment (Three.js r170) gives them.
const ROOM_LIGHT = [3.4564, 1.41398, 1.17529, 0.16895, 0.18809, 1.22959, 0.36524, -0.15422, -1.131];
cat.fur.uRoomLight.value = ROOM_LIGHT.map((v) => new THREE.Vector3().setScalar(v * scene.environmentIntensity));

const audio = new CatAudio();
const controller = new CatController(cat, audio, indoors, camera.position);

// ---------- UI ----------
const statusEl = document.getElementById('status');
const actionButtons = {};
controller.onStatus = (text, name) => {
  statusEl.textContent = text;
  for (const [key, btn] of Object.entries(actionButtons)) btn.classList.toggle('active', key === name);
};

/** Label a button with what it does and the key that does the same. */
function label(btn, text, key) {
  const kbd = document.createElement('kbd');
  kbd.textContent = key.toUpperCase();
  btn.replaceChildren(text, kbd);
}

const actionsEl = document.getElementById('actions');
for (const [name, def] of Object.entries(ACTIONS)) {
  const btn = document.createElement('button');
  btn.type = 'button';
  label(btn, def.label, def.key);
  btn.addEventListener('click', () => trigger(name));
  actionsEl.append(btn);
  actionButtons[name] = btn;
}

function trigger(name) {
  audio.unlock();
  if (name === 'habit') controller.showOff();
  else controller.do(name);
}
actionButtons.habit = document.getElementById('habit');
actionButtons.habit.addEventListener('click', () => trigger('habit'));

// ---------- Breed and coat ----------
const breedEl = document.getElementById('breed');
const aboutEl = document.getElementById('breed-about');
const coatsEl = document.getElementById('coats');
const coatNameEl = document.getElementById('coat-name');
for (const breed of BREEDS) breedEl.append(new Option(breed.name, breed.id));

let shown = null; // the breed that the panel describes

/** Show a coat, and with it the breed that wears it. */
function selectCoat(id) {
  const breed = breedOf(id);
  const coat = breed.coats.find((c) => c.id === id) ?? breed.coats[0];
  if (cat.breed !== breed) controller.setBreed(breed);
  if (shown !== breed) {
    shown = breed;
    breedEl.value = breed.id;
    aboutEl.textContent = breed.about;
    label(actionButtons.habit, breed.known.label, HABIT_KEY);
    coatsEl.replaceChildren(...breed.coats.map(swatch));
  }
  cat.setCoat(coat);
  coatNameEl.textContent = coat.name;
  coatsEl.querySelector(`[value="${coat.id}"]`).checked = true;
  try { localStorage.setItem('cat-fur', coat.id); } catch { /* storage unavailable */ }
}

function swatch(coat) {
  const input = document.createElement('input');
  Object.assign(input, { type: 'radio', name: 'coat', value: coat.id, className: 'swatch', title: coat.name });
  input.setAttribute('aria-label', coat.name);
  const second = coat.patches?.[0] ?? coat.points ?? coat.ink ?? coat.tips ?? coat.under ?? coat.body;
  const third = coat.patches?.[1] ?? (coat.white ? '#f7f3eb' : coat.body);
  input.style.background = `conic-gradient(${coat.body} 0 50%, ${second} 50% 75%, ${third} 75%)`;
  return input;
}
selectCoat(saved);
coatsEl.addEventListener('change', (e) => selectCoat(e.target.value));
breedEl.addEventListener('change', () => selectCoat(BREEDS.find((b) => b.id === breedEl.value).coats[0].id));

const toggle = (id, onChange) => {
  const btn = document.getElementById(id);
  btn.addEventListener('click', () => {
    const on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(on));
    onChange(on);
  });
};
toggle('follow', (on) => { controller.follow = on; });
for (const [id, act] of Object.entries({ feed: () => controller.feed(), ball: () => controller.throwBall(), scare: () => controller.scare() })) {
  document.getElementById(id).addEventListener('click', () => { audio.unlock(); act(); });
}
toggle('sound', (on) => { audio.muted = !on; audio.unlock(); });

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target === breedEl) return; // typing in the list of breeds picks one
  if (e.key === ' ' && e.target === document.body) {
    e.preventDefault();
    controller.call();
    return;
  }
  const key = e.key.toLowerCase();
  const hit = key === HABIT_KEY ? 'habit' : Object.keys(ACTIONS).find((name) => ACTIONS[name].key === key);
  if (hit) trigger(hit);
});

// ---------- Pointer ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();

function aim(e) {
  ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
}

// The dot only moves when the pointer does. If it also slid along with the camera, the cat would chase it for ever.
function updateTarget(e) {
  aim(e);
  if (!raycaster.ray.intersectPlane(floor, hitPoint)) return;
  const d = Math.hypot(hitPoint.x, hitPoint.z);
  if (d > ROAM_RADIUS) hitPoint.multiplyScalar(ROAM_RADIUS / d);
  controller.target.copy(hitPoint);
  dot.position.set(hitPoint.x, 0.015, hitPoint.z);
}

let dragging = false; // turning the camera
let stroking = false; // petting the cat
let lastStroke = 0;

function stroke(e) {
  lastStroke = e.timeStamp;
  controller.pet();
  heart(e.clientX + (Math.random() - 0.5) * 50, e.clientY);
}

canvas.addEventListener('pointermove', (e) => {
  if (dragging) {
    orbit.yaw -= e.movementX * 0.006;
    orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + e.movementY * 0.004, 0.08, 1.2);
    return;
  }
  if (stroking) {
    aim(e);
    if (e.timeStamp - lastStroke > 450 && cat.hit(raycaster.ray)) stroke(e);
    return; // the dot stays put under a petting hand
  }
  updateTarget(e);
});
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  canvas.setPointerCapture(e.pointerId);
  if (e.button !== 0) {
    dragging = true;
    return;
  }
  aim(e);
  if (cat.hit(raycaster.ray)) {
    stroking = true;
    stroke(e);
    return;
  }
  const perch = indoors.perchHit(raycaster.ray);
  updateTarget(e);
  controller.call(perch ?? controller.target);
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { dragging = stroking = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  orbit.distance = THREE.MathUtils.clamp(orbit.distance * Math.exp(e.deltaY * 0.001), 1.8, 9);
}, { passive: false });

function heart(x, y) {
  const el = document.createElement('span');
  el.className = 'heart';
  el.textContent = '💗';
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.addEventListener('animationend', () => el.remove());
  document.body.append(el);
}

// ---------- Loop ----------
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // changes with browser zoom and between monitors
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 52 : 34; // widen the view on portrait screens
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// What the cat feels, as bars that are full when it is content
const meters = Object.entries({ energy: 'Energy', hunger: 'Fed', thirst: 'Watered', play: 'Played', affection: 'Loved', hygiene: 'Clean' }).map(([need, label]) => {
  const row = document.createElement('label');
  const bar = document.createElement('meter');
  bar.min = 0;
  bar.max = 1;
  row.append(label, bar);
  document.getElementById('needs').append(row);
  return { need, bar };
});
let nextMeters = 0;
function showNeeds() {
  for (const { need, bar } of meters) {
    const v = controller.needs[need];
    bar.value = need === 'energy' ? v : 1 - v;
  }
}

const drift = { x: still(focus.x), y: still(focus.y), z: still(focus.z) };
const STEP = 1 / 45;
let last = 0;
renderer.setAnimationLoop((now) => {
  // `now` is when the frame began, which is steadier than the time at which this happens to run. A slow computer
  // takes several smaller steps for each frame, so that the cat moves in the same way.
  const dt = THREE.MathUtils.clamp((now - last) / 1000, 0, 0.1);
  last = now;
  const steps = Math.ceil(dt / STEP);
  for (let i = 0; i < steps; i++) controller.update(dt / steps);

  // The camera drifts after the cat so it stays close enough to see.
  const { x, y, z } = cat.root.position;
  focus.set(spring(drift.x, 0.85 * x, 2.8, dt), spring(drift.y, 0.3 + 0.7 * y, 2.8, dt), spring(drift.z, 0.85 * z, 2.8, dt));
  for (const k in view) view[k] += (orbit[k] - view[k]) * ease(dt, 16);
  camera.position.setFromSphericalCoords(view.distance, Math.PI / 2 - view.pitch, view.yaw).add(focus);
  camera.lookAt(focus);
  dot.visible = controller.follow;
  if (now > nextMeters) {
    nextMeters = now + 500;
    showNeeds();
  }

  // The sun's shadow map and the fur's level of detail both follow the cat.
  sun.target.position.setFromMatrixPosition(cat.spine.matrixWorld);
  sun.position.copy(sun.target.position).add(SUN_OFFSET);
  const pixelsPerMetre = canvas.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(sun.target.position));
  cat.setFurDetail(pixelsPerMetre);
  renderer.render(scene, camera);
});

// Handy for poking at the cat from the browser console.
window.cat = controller;
