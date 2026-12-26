// Small synthesised cat sounds (no audio files needed).
export class CatAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Must be called from a user gesture at least once for browsers to allow audio.
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  get ready() {
    return this.ctx && !this.muted;
  }

  /** An oscillator that runs until `end`. */
  tone(type, frequency, end) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    osc.start();
    osc.stop(end);
    return osc;
  }

  /** A volume control that an oscillator turns up and down, by `depth` out of 1. */
  tremolo(osc, depth) {
    const gain = this.ctx.createGain();
    gain.gain.value = 1 - depth / 2;
    const swing = this.ctx.createGain();
    swing.gain.value = depth / 2;
    osc.connect(swing).connect(gain.gain);
    return gain;
  }

  /**
   * A meow in the voice of a breed (see breeds.js), or one of the chirrups that some breeds prefer. Returns how many
   * seconds it lasts and how wide it opens the mouth, for the cat to move along with it even when the sound is off.
   */
  meow({ pitch = 1, length = 1, loud = 1, rasp = 0.1, trill = 0 } = {}) {
    const chirrup = Math.random() < trill;
    const seconds = (chirrup ? 0.42 : 0.75) * (0.9 + Math.random() * 0.25) * length;
    const call = { seconds, wide: chirrup ? 0.2 : Math.min(1, 0.65 + 0.35 * loud) };
    if (!this.ready) return call;
    const { ctx } = this;
    const t = ctx.currentTime;
    const end = t + seconds;
    const along = (param, scale, points) => points.forEach(([u, v], i) => param[i ? 'linearRampToValueAtTime' : 'setValueAtTime'](v * scale, t + u * seconds));

    // A chirrup rises, as if asking something. A meow rises and falls.
    const tune = chirrup ? [[0, 380], [0.4, 480], [1, 830]] : [[0, 520], [0.19, 860], [0.5, 760], [1, 430]];
    const voice = this.tone('sawtooth', 520, end);
    const key = pitch * (0.92 + Math.random() * 0.16);
    along(voice.frequency, key, tune);

    // A moving band-pass gives the "ee-ow" vowel shape.
    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.Q.value = 3;
    along(formant.frequency, Math.sqrt(pitch), chirrup ? [[0, 750], [1, 1400]] : [[0, 1100], [0.24, 2300], [1, 800]]);

    // A hoarse voice beats at half its own pitch, and a chirrup is rolled like an R.
    const half = this.tone('sine', 260, end);
    along(half.frequency, key / 2, tune);
    const hoarse = this.tremolo(half, 0.9 * rasp);
    const rolled = this.tremolo(this.tone('sine', 24, end), chirrup ? 0.8 : 0);

    const gain = ctx.createGain();
    const volume = Math.min(0.8, 0.5 * loud ** 0.7);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.12 * seconds);
    gain.gain.setValueAtTime(volume, t + 0.5 * seconds);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    voice.connect(formant).connect(hoarse).connect(rolled).connect(gain).connect(ctx.destination);
    return call;
  }

  /** The bigger the cat, the deeper the purr. */
  purr(seconds = 3, size = 1) {
    if (!this.ready) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const end = t + seconds;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 280 / size ** 0.5;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.4, t + 0.3);
    gain.gain.setValueAtTime(0.4, end - 0.5);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    // Slow "breathing" swell on top of the rumble.
    const breath = this.tremolo(this.tone('sine', 0.8, end), 0.5);
    this.tone('sawtooth', 26 / size ** 0.25, end).connect(lowpass).connect(breath).connect(gain).connect(ctx.destination);
  }
}
