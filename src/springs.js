// The arithmetic of smooth movement. Each function advances a state object by `dt` seconds using the exact solution
// of its equation, so motion looks the same at any frame rate and cannot blow up on a slow one.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
/** Like `smooth`, but starting and stopping more gently still: the path a limb takes from rest to rest. */
export const reachOut = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
/** Follows v, but bends over so as never to pass `most`. */
export const soften = (v, most) => most * Math.tanh(v / most);
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const ease = (dt, rate) => 1 - Math.exp(-dt * rate);

export const still = (v = 0) => ({ v, d: 0, a: 0 }); // position, speed, acceleration

/** Critically damped spring: heads straight for `to` and stops there without overshooting. */
export function spring(s, to, w, dt) {
  const e = Math.exp(-w * dt);
  const d = s.v - to;
  const c = (s.d + w * d) * dt;
  s.d = (s.d - w * c) * e;
  s.v = to + (d + c) * e;
  return s.v;
}

/**
 * Moves toward `to` the way muscles do: easing in as well as out. Position, speed and acceleration are all
 * continuous even when `to` jumps, so one movement flows into the next without a jolt.
 */
export function glide(s, to, w, dt) {
  const e = Math.exp(-w * dt);
  const c0 = s.v - to;
  const c1 = s.d + w * c0;
  const c2 = 0.5 * (s.a + w * (2 * c1 - w * c0));
  const p = c0 + dt * (c1 + dt * c2);
  const q = c1 + 2 * dt * c2;
  s.v = to + p * e;
  s.d = (q - w * p) * e;
  s.a = (2 * c2 - w * (2 * q - w * p)) * e;
  return s.v;
}

/** Underdamped spring, for whatever swings: `loose` runs from 1 (dead) toward 0 (rings for ever). */
export function swing(s, to, w, loose, dt) {
  const e = Math.exp(-loose * w * dt);
  const f = w * Math.sqrt(1 - loose * loose);
  const cos = Math.cos(f * dt);
  const sin = Math.sin(f * dt);
  const d = s.v - to;
  const b = (s.d + loose * w * d) / f;
  s.v = to + e * (d * cos + b * sin);
  s.d = e * (s.d * cos - ((w * w * d + loose * w * s.d) / f) * sin);
  return s.v;
}

/** The gentlest way from one state of motion to another in `T` seconds: a function of time giving position, speed and acceleration. */
export function bridge(from, to, T) {
  const h = to.v - from.v - T * (from.d + 0.5 * T * from.a);
  const hd = (to.d - from.d - T * from.a) * T;
  const ha = (to.a - from.a) * T * T;
  const c3 = (20 * h - 8 * hd + ha) / (2 * T ** 3);
  const c4 = (-30 * h + 14 * hd - 2 * ha) / (2 * T ** 4);
  const c5 = (12 * h - 6 * hd + ha) / (2 * T ** 5);
  return (t) => ({
    v: from.v + t * (from.d + t * (from.a / 2 + t * (c3 + t * (c4 + t * c5)))),
    d: from.d + t * (from.a + t * (3 * c3 + t * (4 * c4 + t * 5 * c5))),
    a: from.a + t * (6 * c3 + t * (12 * c4 + t * 20 * c5)),
  });
}
