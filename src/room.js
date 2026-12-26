import * as THREE from 'three';

// The cat's room: things to climb, scratch, sleep in, eat from and chase.
// `surfaces` are what paws can stand on, and `obstacles` are what the cat walks around.

export const ROAM_RADIUS = 4.4; // how far from the centre the cat may wander
export const BALL_R = 0.075;
export const GRAVITY = 2 * 9.8; // everything is about twice life size, and so has to fall twice as fast to look its size

const LOW = { x: 1.75, z: -1.75, y: 0.62, r: 0.47 };
const HIGH = { x: 2.72, z: -2.1, y: 1.3, r: 0.46 };
const BED = { x: -2.5, z: -1.3, y: 0.06, r: 0.5 };
const FOOD = { x: -0.75, z: -2.5 };
const WATER = { x: -0.2, z: -2.6 };

function softShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(60,40,25,0.5)');
  fade.addColorStop(0.55, 'rgba(60,40,25,0.3)');
  fade.addColorStop(1, 'rgba(60,40,25,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
}

export function createRoom(scene) {
  const mat = (color, roughness = 0.95) => new THREE.MeshStandardMaterial({ color, roughness });
  const mesh = (geo, material, x, y, z) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const cylinder = (r, h, material, x, y, z, r2 = r) => mesh(new THREE.CylinderGeometry(r, r2, h, 40), material, x, y, z);

  // The sun's shadow map only covers the cat, so furniture gets a painted contact shadow instead.
  const shadowMat = softShadow();
  const shadow = (x, z, size, y = 0.011) => {
    const m = mesh(new THREE.PlaneGeometry(size, size), shadowMat, x, y, z);
    m.rotation.x = -Math.PI / 2;
    m.receiveShadow = false;
    return m;
  };

  // ----- Cat tree -----
  const wood = mat('#c9a57a');
  const plush = mat('#8d7f92', 1);
  const sisal = mat('#cdb287', 1);
  for (const s of [LOW, HIGH]) {
    shadow(s.x - s.y * 0.35, s.z - s.y * 0.42, s.r * 2.9); // cast away from the sun
    shadow(s.x, s.z, 0.95, 0.012);
    cylinder(0.3, 0.03, wood, s.x, 0.015, s.z);
    cylinder(0.075, s.y - 0.05, sisal, s.x, (s.y - 0.05) / 2, s.z);
    cylinder(s.r - 0.01, 0.03, wood, s.x, s.y - 0.055, s.z);
    cylinder(s.r, 0.04, plush, s.x, s.y - 0.02, s.z);
    // Rope wound round the post
    const turns = Math.floor((s.y - 0.12) / 0.03);
    const ring = new THREE.TorusGeometry(0.075, 0.0135, 6, 24).rotateX(Math.PI / 2);
    const rope = new THREE.InstancedMesh(ring, sisal, turns);
    const m = new THREE.Matrix4();
    for (let i = 0; i < turns; i++) rope.setMatrixAt(i, m.makeTranslation(s.x, 0.05 + i * 0.03, s.z));
    rope.receiveShadow = true;
    scene.add(rope);
  }

  // ----- Bed -----
  shadow(BED.x, BED.z, 1.75);
  cylinder(BED.r + 0.06, BED.y, mat('#efe3d3', 1), BED.x, BED.y / 2, BED.z);
  const rim = mesh(new THREE.TorusGeometry(BED.r + 0.1, 0.09, 16, 56), mat('#b9826b', 1), BED.x, 0.08, BED.z);
  rim.rotation.x = Math.PI / 2;

  // ----- Bowls -----
  const bowl = (at, color) => {
    shadow(at.x, at.z, 0.5);
    const profile = [[0, 0.012], [0.1, 0.012], [0.128, 0.065], [0.137, 0.065], [0.15, 0.0]].map(([x, y]) => new THREE.Vector2(x, y));
    const m = mesh(new THREE.LatheGeometry(profile, 40), mat(color, 0.35), at.x, 0.004, at.z);
    m.material.side = THREE.DoubleSide;
  };
  bowl(FOOD, '#d9783d');
  bowl(WATER, '#5b8fa8');
  const water = cylinder(0.118, 0.002, new THREE.MeshStandardMaterial({ color: '#a9d3e2', roughness: 0.05 }), WATER.x, 0.052, WATER.z);
  water.receiveShadow = false;
  const KIBBLES = 90;
  const kibble = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0125, 8, 6), mat('#8a5530'), KIBBLES);
  {
    const m = new THREE.Matrix4();
    for (let i = 0; i < KIBBLES; i++) {
      const r = 0.105 * Math.sqrt(((i * 0.618) % 1)); // piled from the bottom up, so it runs down as it is eaten
      const a = i * 2.4;
      m.makeTranslation(Math.cos(a) * r, 0.022 + 0.034 * (i / KIBBLES) * (1.2 - r * 4), Math.sin(a) * r);
      kibble.setMatrixAt(i, m);
    }
  }
  kibble.position.set(FOOD.x, 0.004, FOOD.z);
  scene.add(kibble);

  // ----- Ball -----
  const ballMesh = mesh(new THREE.SphereGeometry(BALL_R, 32, 24), mat('#e2574c', 0.6), 0.9, BALL_R, 1.1);
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(BALL_R * 0.985, 0.008, 8, 40), mat('#fff4e0', 0.6));
  ballMesh.add(stripe);
  ballMesh.castShadow = true;
  const ballShadow = shadow(0.9, 1.1, BALL_R * 4, 0.013);

  const obstacles = [
    { x: LOW.x, z: LOW.z, r: LOW.r + 0.22 },
    { x: HIGH.x, z: HIGH.z, r: 0.42 }, // tall enough to walk under, so only the post is in the way
    { x: FOOD.x, z: FOOD.z, r: 0.3 },
    { x: WATER.x, z: WATER.z, r: 0.3 },
  ];
  const surfaces = [LOW, HIGH, BED, { x: LOW.x, z: LOW.z, y: 0.03, r: 0.3 }, { x: HIGH.x, z: HIGH.z, y: 0.03, r: 0.3 }];

  const axis = new THREE.Vector3();
  const ball = {
    pos: ballMesh.position,
    vel: new THREE.Vector3(),
    get speed() { return Math.hypot(this.vel.x, this.vel.z); },
    hit(angle, speed, up = 0) {
      this.vel.set(Math.sin(angle) * speed, up, Math.cos(angle) * speed);
    },
    /** Something of radius `r` at (x, z), moving at `speed`, shoves the ball aside. */
    shove(x, z, r, speed) {
      const dx = this.pos.x - x;
      const dz = this.pos.z - z;
      const d = Math.hypot(dx, dz) || 1e-3;
      if (d > r + BALL_R || this.pos.y > 0.35) return;
      this.pos.x = x + (dx / d) * (r + BALL_R);
      this.pos.z = z + (dz / d) * (r + BALL_R);
      const push = 0.25 + speed * 0.7;
      this.vel.x = (dx / d) * push;
      this.vel.z = (dz / d) * push;
    },
    /** Toss it in from the viewer's side. */
    toss() {
      this.pos.set((Math.random() - 0.5) * 2, 1.1, 3.6);
      const to = { x: (Math.random() - 0.5) * 4, z: -0.5 - Math.random() * 1.2 };
      this.vel.set((to.x - this.pos.x) * 0.75, 1.5, (to.z - this.pos.z) * 0.75);
    },
    update(dt) {
      const { pos, vel } = this;
      vel.y -= GRAVITY * dt;
      pos.addScaledVector(vel, dt);
      if (pos.y < BALL_R) {
        pos.y = BALL_R;
        vel.y = vel.y < -0.6 ? -vel.y * 0.55 : 0;
        const drag = Math.max(0, 1 - dt * 0.55 - (dt * 0.12) / Math.max(this.speed, 1e-3)); // rolling resistance
        vel.x *= drag;
        vel.z *= drag;
      }
      const bounce = (nx, nz) => {
        const into = vel.x * nx + vel.z * nz;
        if (into < 0) { vel.x -= 1.6 * into * nx; vel.z -= 1.6 * into * nz; }
      };
      for (const o of obstacles) {
        const dx = pos.x - o.x;
        const dz = pos.z - o.z;
        const d = Math.hypot(dx, dz) || 1e-3;
        const min = o.r + BALL_R; // kept out of corners the cat cannot reach
        if (d < min && pos.y < 0.6) {
          pos.x = o.x + (dx / d) * min;
          pos.z = o.z + (dz / d) * min;
          bounce(dx / d, dz / d);
        }
      }
      const d = Math.hypot(pos.x, pos.z);
      if (d > ROAM_RADIUS - 0.4) {
        pos.x *= (ROAM_RADIUS - 0.4) / d;
        pos.z *= (ROAM_RADIUS - 0.4) / d;
        bounce(-pos.x / d, -pos.z / d);
      }
      if (this.speed > 1e-3) ballMesh.rotateOnWorldAxis(axis.set(vel.z, 0, -vel.x).normalize(), (this.speed * dt) / BALL_R);
      ballShadow.position.set(pos.x, 0.013, pos.z);
      ballShadow.visible = pos.y < 0.5;
    },
  };

  let food = 1;
  return {
    low: LOW, high: HIGH, bed: BED, foodAt: FOOD, waterAt: WATER, obstacles, ball,
    get food() { return food; },
    set food(v) {
      food = Math.min(1, Math.max(0, v));
      kibble.count = Math.round(KIBBLES * food);
    },
    /** Height of whatever a paw at (x, z) would stand on, for a cat whose own feet are at height `from`. */
    groundAt(x, z, from) {
      let y = 0;
      for (const s of surfaces) {
        if (s.y > y && s.y < from + 0.2 && (x - s.x) ** 2 + (z - s.z) ** 2 < s.r * s.r) y = s.y;
      }
      return y;
    },
    /** The perch, if any, that a ray points at. */
    perchHit(ray) {
      const p = new THREE.Vector3();
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      let best = null;
      let near = Infinity;
      for (const s of [LOW, HIGH]) {
        plane.constant = -s.y;
        if (!ray.intersectPlane(plane, p) || Math.hypot(p.x - s.x, p.z - s.z) > s.r) continue;
        const d = p.distanceTo(ray.origin);
        if (d < near) { near = d; best = s; }
      }
      return best;
    },
    update(dt) { ball.update(dt); },
  };
}
