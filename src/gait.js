import { TAU, clamp, lerp, ease, glide, still } from './springs.js';

// The order in which a cat's legs take their turns, and how the trunk rides on them.
//
// Every foot keeps its own place in the stride, and is nudged toward its proper place among the others. That way a walk
// loosens into a trot, and a trot into a gallop, without any foot skipping or doubling a step.

// Speeds of an ordinary cat in metres a second. Other breeds go at the same paces for the length of their legs.
export const STALK_SPEED = 0.38;
export const WALK = 1.0;
export const TROT = 2.1;
export const RUN = 4.4;

// `beat` is when each foot (FL, FR, HL, HR) touches down, as a fraction of the stride. `duty` is the fraction of the
// stride a foot spends on the ground, `travel` how far the body moves over it in that time, and `lift` how high it is raised.
// The rest is the trunk: `vault` lifts each end over its standing leg (or, if negative, lets it sink into the leg and bounce
// back), `bound` does that once a stride for both legs together, and it sways over the loaded leg, tilts and twists.
const GAITS = {
  // Four-beat: hind, then fore, on each side
  walk: { beat: [0.25, 0.75, 0, 0.5], duty: 0.64, travel: 0.46, lift: 0.055, vault: 0.007, bound: 0, sway: 0.011, tilt: 0.05, twist: 0.075 },
  // Diagonal pairs
  trot: { beat: [0.5, 1, 0, 0.5], duty: 0.46, travel: 0.46, lift: 0.075, vault: -0.014, bound: 0, sway: 0.004, tilt: 0.025, twist: 0.05 },
  // Hind pair, then fore pair
  gallop: { beat: [0.6, 0.47, 0, 0.11], duty: 0.28, travel: 0.47, lift: 0.14, vault: 0, bound: 0.03, sway: 0, tilt: 0.02, twist: 0.02 },
};
const TRUNK = Object.keys(GAITS.walk).filter((k) => k !== 'beat');

/** The way round a circle of length 1 from b to a, from -0.5 to 0.5. */
const around = (a, b) => a - b - Math.round(a - b);

export class Gait {
  constructor() {
    this.name = 'walk';
    this.moving = false;
    this.going = still(); // 0 standing, 1 at a full walk or faster
    this.trot = still(); // how far the walk has given way to a trot…
    this.gallop = still(); // …and the trot to a gallop
    this.phase = 0;
    this.cadence = 0; // strides a second
    this.beat = GAITS.walk.beat.slice();
    // `u` runs from 0 to 1 while the foot is on the ground, and again while it is in the air. `at` is its place in the
    // whole stride as the trunk feels it, which runs on evenly even if a step is cut short: then it catches up at `rush`.
    this.feet = [0, 1, 2, 3].map(() => ({ u: 0.5, swing: false, pull: 0, at: 0.3, rush: 0, behind: 0 }));
    this.mix();
  }

  /** Blend the gaits by how far the cat is into each. */
  mix() {
    const { walk, trot, gallop } = GAITS;
    const t = this.trot.v;
    const g = this.gallop.v;
    for (const k of TRUNK) this[k] = lerp(lerp(walk[k], trot[k], t), gallop[k], g);
    for (let i = 0; i < 4; i++) this.beat[i] = lerp(lerp(walk.beat[i], trot.beat[i], t), gallop.beat[i], g);
  }

  /** `v` and `spin` are the speeds, forward and turning, of a cat with ordinary legs moving in the same way. */
  update(v, spin, style, dt) {
    // A pace is chosen by speed, with some reluctance to change back and forth.
    const early = 0.5 * style.hop; // a cat that hops would sooner do that than trot
    if (this.name === 'walk' && v > 1.4) this.name = 'trot';
    else if (this.name === 'trot' && v > 2.8 - early) this.name = 'gallop';
    else if (this.name === 'gallop' && v < 2.3 - early) this.name = 'trot';
    else if (this.name === 'trot' && v < 1.15) this.name = 'walk';
    glide(this.trot, +(this.name !== 'walk'), 11, dt);
    glide(this.gallop, +(this.name === 'gallop'), 11, dt);
    this.mix();
    this.beat[3] *= 1 - 0.8 * style.hop * this.gallop.v; // the hind feet together, as a rabbit has them

    // Slow steps are shorter, and keep more feet on the ground. In turning, feet are carried round the body.
    const round = 0.26 * Math.abs(spin);
    const slow = clamp(1 - Math.hypot(v, round) / WALK, 0, 1) * (1 - clamp(this.trot.v, 0, 1));
    this.duty += 0.1 * slow;
    this.travel *= style.stride * (1 - 0.42 * slow);

    // Strides a second: whatever keeps the planted feet still on the ground.
    const was = this.moving;
    this.moving = v > (was ? 0.04 : 0.07) || Math.abs(spin) > (was ? 0.2 : 0.35);
    const need = Math.hypot(v / this.travel, round / (0.19 + 0.06 * clamp(round / WALK, 0, 1))) * this.duty;
    this.cadence = this.moving ? Math.max(need, 0.75) : 0;
    if (this.moving && !was) this.begin();
    this.phase += this.cadence * dt;
    glide(this.going, clamp(Math.hypot(v, 0.15 * spin) / WALK, 0, 1), 10, dt);

    this.feet.forEach((foot, i) => {
      const late = around(this.phase - this.beat[i], this.place(foot));
      foot.pull += (clamp(2 * late, -0.3, 0.45) - foot.pull) * ease(dt, 12);
      foot.rush += (9 * around(this.place(foot), foot.at) - foot.rush) * ease(dt, 36);
      foot.at += (this.cadence + foot.rush) * dt;
    });
  }

  /** Where a foot is in its own stride: 0 at touchdown, `duty` at lift-off. */
  place(foot) { return foot.swing ? this.duty + foot.u * (1 - this.duty) : foot.u * this.duty; }

  /** Go from the ground into the air or back, carrying over whatever is left of the time step. */
  turn(foot, swing) {
    const over = Math.max(0, foot.u - 1);
    foot.u = swing ? (over * this.duty) / (1 - this.duty) : (over * (1 - this.duty)) / this.duty;
    foot.swing = swing;
  }

  /** Set off from a standstill: one forepaw is ready to go, and the others fall in behind it. */
  begin() {
    const [fl, fr] = this.feet;
    this.phase = fr.behind >= fl.behind ? 0.37 : 0.87;
    this.feet.forEach((foot, i) => {
      if (foot.swing) return;
      const at = around(this.phase - this.beat[i], this.duty / 2) + this.duty / 2; // centred on the time it stands
      foot.u = clamp(at / this.duty, 0, 1);
    });
  }

  /** How fast a foot is going through its stride. */
  rate(foot) { return (this.cadence * (1 + foot.pull)) / (foot.swing ? 1 - this.duty : this.duty); }

  /**
   * How one end of the trunk rides on its pair of feet: how far it is raised, moved to the side, tilted and twisted.
   * All of these are smooth waves, so the trunk flows from step to step however irregular the steps are.
   */
  ride(pair) {
    const [l, r] = pair === 'fore' ? [this.feet[0], this.feet[1]] : [this.feet[2], this.feet[3]];
    const wave = (foot, at, n = 1) => Math.cos(TAU * n * (foot.at - at));
    const mid = this.duty / 2; // the leg is upright and carries the most
    const reach = (this.duty - 0.5) / 2; // the leg is stretched furthest forward
    const go = this.going.v;
    const load = 0.5 * (wave(r, mid) - wave(l, mid)); // from -1, all on the left foot, to 1
    return {
      rise: go * 0.5 * (this.vault * (wave(l, mid, 2) + wave(r, mid, 2)) - this.bound * (wave(l, mid) + wave(r, mid))),
      side: go * this.sway * load,
      tilt: go * this.tilt * load,
      twist: go * this.twist * 0.5 * (wave(l, reach) - wave(r, reach)),
    };
  }

  /** In a gallop the back does much of the work: it folds as the hind feet reach past the fore, and opens out as they drive off. */
  get fold() {
    const [, , l, r] = this.feet;
    return this.going.v * this.gallop.v * 0.5 * (Math.cos(TAU * (l.at + 0.07)) + Math.cos(TAU * (r.at + 0.07)));
  }
}
