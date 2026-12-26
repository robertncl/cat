// What makes each breed itself: its build, coat, way of moving, voice and temperament.
// Everything is given as a difference from an ordinary house cat, so a breed only lists what sets it apart.
//
// Builds follow the breed standards of the Cat Fanciers' Association, sizes follow the weights in Kienzle & Moik
// (2011), and temperaments follow Salonen et al. (2019) where they cover the breed.

/**
 * shape   proportions of the body and head (see anatomy.js)
 * fur     length in metres (at twice life size) and character of the hair (see fur.js), and how much longer it grows
 *         on the ruff, belly, breeches, tail, cheeks, ears and paws
 * gait    how the breed carries itself on the move, on top of what its build already does to its stride (see motion.js)
 * voice   pitch, length, loudness and roughness of the meow; `trill` chirrups it
 * temper  lively: how playful and tireless; social: how soon it wants company; talk: how often it comments;
 *         nerve: how hard it is to scare; climb: taste for heights; patience: strokes before it has had enough;
 *         flop: fondness for rolling over; groom: how much washing the coat needs
 * known   what the breed is known for: a behaviour in behavior.js, and what to call it
 */
const ORDINARY = {
  shape: {},
  fur: {
    length: 0.026, density: 400, lie: 1, wave: 0, sheen: 0.25, gloss: 0.1,
    ruff: 1.05, belly: 1, breeches: 0.95, tail: 1.2, cheeks: 0.8, ears: 0.2, paws: 0.3,
  },
  gait: { stride: 1, sway: 1, bob: 1, lift: 1, flex: 1, crouch: 0, hop: 0, tail: 0 },
  voice: { pitch: 1, length: 1, loud: 1, rasp: 0.1, trill: 0 },
  temper: { lively: 1, social: 1, talk: 0.35, nerve: 1, climb: 1, patience: 9, flop: 1, groom: 1 },
  habits: [], // things only some breeds do: 'buddha', 'periscope', 'water', 'warmth'
  leap: 1, // how high it can jump, next to an ordinary cat
};

const COPPER = '#c9741f';
const GOLD = '#cfa02c';
const GREEN = '#7fae4a';
const BLUE = '#4a8fe0';
const PINK = '#e2a0a0';

const breed = (id, name, about, o) => ({
  ...ORDINARY, ...o, id, name, about,
  ...Object.fromEntries(['shape', 'fur', 'gait', 'voice', 'temper'].map((k) => [k, { ...ORDINARY[k], ...o[k] }])),
  coats: o.coats.map((c) => ({ eyes: GOLD, nose: '#c98479', skin: PINK, ...c })),
});

/**
 * Coats. Only `body` is required.
 *   back, belly   shading along the spine and underneath
 *   marks, ink    markings (mackerel, classic, rosettes, ticked) and their colour; `core` fills a rosette
 *   points        the dark face, ears, legs and tail of a colourpoint
 *   patches       two colours of random patches
 *   white         how far white runs up the legs, over the chest and belly, and up the face, from 0 to 1; `tail` for the tip
 *   under, tips   colour of the hair at its root and at its tip, with how much of each; `bands` rings every hair
 *   eyes, nose, skin, rim    iris, nose leather, the inside of the ears, and the edge of the eyelids
 */
export const BREEDS = [
  breed('domestic', 'Domestic Shorthair', 'The ordinary house cat, and so the measure of all the others: middling in everything, and good at all of it.', {
    known: { act: 'visit', label: 'Come and say hello' },
    coats: [
      { id: 'ginger', name: 'Ginger tabby', body: '#dc8e42', belly: '#f3d9b4', marks: 'mackerel', ink: '#a9561c', white: { paws: 0.22, chest: 0.3, face: 0.3, tail: 1 }, eyes: '#a3a93c' },
      { id: 'brown', name: 'Brown tabby', body: '#94775a', back: '#7a6047', belly: '#c9b08e', marks: 'mackerel', ink: '#33261a', eyes: '#9ab83c', nose: '#b06a5a' },
      { id: 'silver', name: 'Silver tabby', body: '#b7b6b3', belly: '#dddbd6', marks: 'mackerel', ink: '#37373a', eyes: GREEN, nose: '#b9695c' },
      { id: 'black', name: 'Black', body: '#232327', eyes: '#d8b02a', nose: '#2e282c', skin: '#5a4a50' },
      { id: 'tuxedo', name: 'Tuxedo', body: '#232327', white: { paws: 0.3, chest: 0.75, face: 0.38, tail: 1 }, eyes: '#c9b23a', nose: '#3a3034' },
      { id: 'white', name: 'White', body: '#f5f2ec', eyes: BLUE, nose: '#eaa0a8' },
      { id: 'calico', name: 'Calico', body: '#f4efe6', patches: ['#d6873a', '#28252a'], eyes: '#b9a23a', nose: '#e0a0a0' },
      { id: 'tortie', name: 'Tortoiseshell', body: '#2a2426', patches: ['#b8692e', '#7a4526'], eyes: GOLD, nose: '#4a3634', skin: '#7a5a58' },
    ],
  }),

  breed('abyssinian', 'Abyssinian', 'Lithe and never still. Every hair is ringed with darker bands, and it stands so tall it seems to be on tiptoe.', {
    known: { act: 'summit', label: 'Leap to the top' },
    shape: {
      size: 0.96, width: 0.88, depth: 0.93, belly: -0.6, foreleg: 1.07, hindleg: 1.08, bone: 0.84, neck: 1.14, nape: 0.84, tail: 1.08, brush: 0.95, taper: 0.42,
      head: 0.96, skull: [0.94, 0.98], cheek: 0.92, wedge: 0.45, muzzle: 1.02, snout: 0.94, ear: 1.2, earWidth: 1.18, earSet: 1.02, earLean: 0.18, earTip: 0.15, eye: 1.04, eyeRound: 0.3, eyeSlant: 0.24,
    },
    fur: { length: 0.022, sheen: 0.35, gloss: 0.25, ruff: 1, tail: 1.1 },
    gait: { stride: 1.04, lift: 1.12, bob: 0.9, crouch: -0.012, flex: 1.12, tail: 0.25 },
    voice: { pitch: 1.12, length: 0.75, loud: 0.6, rasp: 0.02, trill: 0.35 },
    temper: { lively: 1.55, social: 1.1, talk: 0.25, climb: 1.7, patience: 7, flop: 0.6 },
    leap: 1.2,
    coats: [
      { id: 'aby-ruddy', name: 'Ruddy', body: '#b56f3c', back: '#8a4f28', belly: '#cf8e58', marks: 'ticked', ink: '#2a1a12', bands: 0.75, tips: '#2a1a12', eyes: '#b99a34', nose: '#b4654c', rim: '#1f1512' },
      { id: 'aby-red', name: 'Cinnamon', body: '#c67a4a', back: '#a35a30', belly: '#dca27a', marks: 'ticked', ink: '#7a3c20', bands: 0.7, tips: '#7a3c20', eyes: '#c0a03a', nose: '#d08a78', rim: '#5a2f20' },
      { id: 'aby-blue', name: 'Blue', body: '#a89a92', back: '#7b8088', belly: '#cbb8a8', marks: 'ticked', ink: '#4f5966', bands: 0.7, tips: '#4f5966', eyes: '#9aa83c', nose: '#a87c74', rim: '#3a414a' },
      { id: 'aby-fawn', name: 'Fawn', body: '#d9b896', back: '#bd9672', belly: '#ead2b8', marks: 'ticked', ink: '#a07c5e', bands: 0.6, tips: '#a07c5e', eyes: '#b3a13e', nose: '#dca08e', rim: '#80604a' },
    ],
  }),

  breed('bengal', 'Bengal', 'A small athlete in a leopard’s coat. Among the most active of all breeds, and one of the few that likes water.', {
    known: { act: 'dabble', label: 'Dabble in the water' },
    shape: {
      size: 1.08, trunk: 1.1, width: 0.98, depth: 0.96, belly: -0.3, foreleg: 1.02, hindleg: 1.09, bone: 1.12, neck: 1.1, nape: 1.1, tail: 0.92, brush: 1.2, taper: 0.72,
      head: 0.92, skull: [1, 0.94], cheek: 1, wedge: 0.35, muzzle: 1.14, snout: 1.2, chin: 1.12, ear: 0.82, earWidth: 1, earSet: 1.1, earLean: 0.12, earTip: 0.55, eye: 1.06, eyeRound: 0.7, eyeSlant: 0.18,
    },
    fur: { length: 0.018, density: 430, sheen: 0.45, gloss: 0.5, ruff: 1, tail: 1.05, cheeks: 0.75 },
    gait: { stride: 1.05, sway: 1.1, bob: 0.8, lift: 0.95, flex: 1.15, crouch: 0.012, tail: -0.25 },
    voice: { pitch: 0.86, length: 1.15, loud: 1.2, rasp: 0.4, trill: 0.1 },
    temper: { lively: 1.6, social: 0.95, talk: 0.55, climb: 1.6, patience: 7, flop: 0.7 },
    habits: ['water'],
    leap: 1.25,
    coats: [
      { id: 'bengal-brown', name: 'Brown rosetted', body: '#d49a58', back: '#b97b3c', belly: '#f0dcbc', marks: 'rosettes', ink: '#22150e', core: '#9a5c2c', eyes: '#9db03c', nose: '#b8604c', rim: '#1c1310' },
      { id: 'bengal-silver', name: 'Silver rosetted', body: '#d2d1ce', back: '#b4b3b1', belly: '#ecebe8', marks: 'rosettes', ink: '#222226', core: '#8b8a8c', eyes: GREEN, nose: '#a8625a', rim: '#1c1c20' },
      { id: 'bengal-snow', name: 'Snow lynx', body: '#efe5d4', back: '#e0d0b8', belly: '#f8f2e8', marks: 'rosettes', ink: '#8c6c52', core: '#cfb090', eyes: '#62a6ea', nose: '#cf8f84', rim: '#6a5040' },
    ],
  }),

  breed('british', 'British Shorthair', 'Round, dense and dignified. The least active breed measured, and in no hurry to be picked up.', {
    known: { act: 'loaf', label: 'Loaf with dignity' },
    shape: {
      size: 1.06, trunk: 0.95, width: 1.24, depth: 1.14, belly: 0.25, foreleg: 0.86, hindleg: 0.86, bone: 1.26, neck: 0.72, nape: 1.32, tail: 0.86, brush: 1.35, taper: 0.8,
      head: 1.14, skull: [1.1, 1.02], brow: 0.35, cheek: 1.24, wedge: 0.05, muzzle: 0.7, snout: 1.16, chin: 1.1, nose: 0.2, ear: 0.5, earWidth: 1, earSet: 1.2, earLean: 0.14, earTip: 0.8, eye: 1.08, eyeSet: 1.06, eyeRound: 0.95, eyeSlant: 0.05,
    },
    fur: { length: 0.03, density: 430, lie: 0.45, sheen: 0.3, gloss: 0, ruff: 1.15, belly: 1.1, breeches: 1.05, tail: 1.25, cheeks: 1.15, paws: 0.4 },
    gait: { stride: 0.94, sway: 1.25, bob: 0.85, lift: 0.85, flex: 0.75 },
    voice: { pitch: 1.02, length: 0.6, loud: 0.55, rasp: 0.25 },
    temper: { lively: 0.5, social: 0.5, talk: 0.18, climb: 0.45, patience: 5, flop: 0.6 },
    leap: 0.95,
    coats: [
      { id: 'british-blue', name: 'Blue', body: '#838c9a', belly: '#929aa6', eyes: COPPER, nose: '#5c6470', skin: '#a9999e', rim: '#4a515c' },
      { id: 'british-lilac', name: 'Lilac', body: '#c6b5af', belly: '#d2c4be', eyes: '#cc8427', nose: '#b59a98', skin: '#d4b0ac', rim: '#9a8480' },
      { id: 'british-golden', name: 'Golden', body: '#d2a566', belly: '#eed7ae', tips: '#33241a', tipping: 0.5, eyes: '#6fa552', nose: '#b0604c', rim: '#2a1c14' },
      { id: 'british-silver', name: 'Silver tabby', body: '#c3c3c1', belly: '#dedddb', marks: 'classic', ink: '#2c2c30', eyes: '#8fae4a', nose: '#a8605a', rim: '#28282c' },
      { id: 'british-cream', name: 'Cream', body: '#eccfa8', belly: '#f5e3c8', eyes: COPPER, nose: '#e6a898' },
      { id: 'british-black', name: 'Black', body: '#232327', eyes: COPPER, nose: '#242226', skin: '#5a4a50' },
    ],
  }),

  breed('mainecoon', 'Maine Coon', 'The giant of the house: long, rugged and shaggy, with lynx tips to its ears. It chirps more than it meows.', {
    known: { act: 'chat', label: 'Chirrup' },
    shape: {
      size: 1.26, trunk: 1.14, width: 1.06, depth: 1.02, foreleg: 1, hindleg: 1.01, bone: 1.2, neck: 1.08, nape: 1.12, tail: 1.2, brush: 1.05, taper: 0.7,
      head: 1, skull: [0.98, 1], cheek: 1.02, wedge: 0.2, muzzle: 1.2, snout: 1.24, chin: 1.35, ear: 1.08, earWidth: 1.26, earSet: 0.98, earLean: 0.12, earTip: 0, eye: 1.02, eyeRound: 0.55, eyeSlant: 0.2,
    },
    fur: { length: 0.07, density: 270, lie: 1.05, wave: 0.6, sheen: 0.3, gloss: 0.15, ruff: 1.7, belly: 1.45, breeches: 1.6, tail: 1.9, cheeks: 1.5, ears: 0.35, paws: 0.5, tufts: 1.6 },
    gait: { stride: 1.04, sway: 1.05, bob: 1.05, lift: 0.95, flex: 0.95, tail: 0.15 },
    voice: { pitch: 1.22, length: 0.7, loud: 0.8, rasp: 0.05, trill: 0.9 },
    temper: { lively: 0.95, social: 1.2, talk: 0.6, climb: 0.75, patience: 11, groom: 1.3 },
    habits: ['water'],
    coats: [
      { id: 'coon-brown', name: 'Brown tabby', body: '#8d6e4c', back: '#5e4630', belly: '#c4a67e', marks: 'classic', ink: '#241a13', eyes: '#a5a83c', nose: '#a8604e', rim: '#1e1612' },
      { id: 'coon-red', name: 'Red tabby and white', body: '#d08a4c', belly: '#efd2a8', marks: 'classic', ink: '#9c4e1e', white: { paws: 0.3, chest: 0.6, face: 0.35 }, eyes: '#bfa034', nose: '#dc9a8c' },
      { id: 'coon-smoke', name: 'Black smoke', body: '#2a2a2e', belly: '#4a4a4e', under: '#cfccc6', undercoat: 0.8, eyes: '#a8a43a', nose: '#2c282c', skin: '#6a5a60' },
      { id: 'coon-silver', name: 'Silver tabby', body: '#aeb0b2', belly: '#dcdcda', marks: 'mackerel', ink: '#2f3034', eyes: GREEN, nose: '#a8655c', rim: '#26262a' },
    ],
  }),

  breed('manx', 'Manx', 'No tail, a round rump, and hind legs longer than the front, which at speed give it something of a rabbit’s hop.', {
    known: { act: 'zoomies', label: 'Run like a rabbit' },
    shape: {
      size: 0.99, trunk: 0.84, width: 1.18, depth: 1.12, belly: 0.1, foreleg: 0.91, hindleg: 1.08, bone: 1.16, neck: 0.78, nape: 1.18, tail: 0.02, brush: 0.9, taper: 1,
      head: 1.06, skull: [1.06, 1], brow: 0.15, cheek: 1.16, wedge: 0.12, muzzle: 0.88, snout: 1.1, chin: 1.1, ear: 0.92, earWidth: 1.06, earSet: 1.12, earLean: 0.3, earTip: 0.4, eye: 1.08, eyeRound: 0.85, eyeSlant: 0.14,
    },
    fur: { length: 0.03, density: 410, lie: 0.7, ruff: 1.1, breeches: 1.15, tail: 1, cheeks: 1 },
    gait: { stride: 0.95, sway: 1.1, bob: 1.35, lift: 1.05, flex: 1, hop: 1 },
    voice: { pitch: 1.08, length: 0.7, loud: 0.75, rasp: 0.05, trill: 0.6 },
    temper: { lively: 1, social: 1.1, talk: 0.4, climb: 1.05, patience: 9 },
    leap: 1.1,
    coats: [
      { id: 'manx-brown', name: 'Brown tabby and white', body: '#8f7152', back: '#6f563e', belly: '#c9b08e', marks: 'classic', ink: '#2c2018', white: { paws: 0.35, chest: 0.6, face: 0.4 }, eyes: '#c0932c', nose: '#c07a6c' },
      { id: 'manx-red', name: 'Red tabby', body: '#d58c46', belly: '#efcfa2', marks: 'mackerel', ink: '#a4531c', eyes: COPPER, nose: '#d08c7c' },
      { id: 'manx-black', name: 'Black', body: '#26262a', eyes: COPPER, nose: '#28242a', skin: '#5a4a50' },
      { id: 'manx-calico', name: 'Calico', body: '#f3eee6', patches: ['#d6873a', '#2a272c'], eyes: '#c08a2c', nose: '#e0a0a0' },
    ],
  }),

  breed('munchkin', 'Munchkin', 'Full-sized body, very short legs, from a gene that stunts the long bones. It scurries where others stride, cannot jump high, and sits up to see further.', {
    known: { act: 'periscope', label: 'Sit up for a view' },
    shape: {
      size: 0.9, trunk: 1.04, width: 1.02, depth: 0.98, foreleg: 0.5, hindleg: 0.53, bone: 1.05, neck: 0.95, tail: 0.98,
      head: 1.02, skull: [1.02, 1], cheek: 1.02, wedge: 0.2, muzzle: 0.92, ear: 1.02, earWidth: 1.05, earSet: 1.02, earLean: 0.12, eye: 1.08, eyeRound: 0.65, eyeSlant: 0.16,
    },
    fur: { length: 0.028, tail: 1.3, cheeks: 0.9 },
    gait: { stride: 1.05, sway: 1.35, bob: 1.15, lift: 0.9, flex: 1.1 },
    voice: { pitch: 1.12, length: 0.9 },
    temper: { lively: 1.25, social: 1.3, talk: 0.4, climb: 0.5, patience: 11 },
    habits: ['periscope'],
    leap: 0.55,
    coats: [
      { id: 'munchkin-ginger', name: 'Ginger and white', body: '#dc9148', belly: '#f3d9b4', marks: 'mackerel', ink: '#b0601f', white: { paws: 0.6, chest: 0.8, face: 0.5 }, eyes: '#b9a03a', nose: '#e2a09c' },
      { id: 'munchkin-grey', name: 'Grey tabby and white', body: '#a5a29d', belly: '#d8d4cc', marks: 'mackerel', ink: '#4a4744', white: { paws: 0.5, chest: 0.7, face: 0.4 }, eyes: '#9aae44', nose: '#cc8c84' },
      { id: 'munchkin-black', name: 'Black and white', body: '#252529', white: { paws: 0.6, chest: 0.85, face: 0.45, tail: 1 }, eyes: GOLD, nose: '#d89c9c' },
      { id: 'munchkin-cream', name: 'Cream', body: '#ecd0a8', belly: '#f8ead2', eyes: '#c88a2a', nose: '#e6a898' },
    ],
  }),

  breed('persian', 'Persian', 'Low, broad and quiet, with a flat face and the longest coat of all. It prefers cushions to climbing.', {
    known: { act: 'lounge', label: 'Find a cushion' },
    shape: {
      size: 1, trunk: 0.9, width: 1.24, depth: 1.12, belly: 0.3, foreleg: 0.74, hindleg: 0.74, bone: 1.24, neck: 0.62, nape: 1.3, tail: 0.68, brush: 1.05, taper: 0.85,
      head: 1.2, skull: [1.1, 1.02], brow: 0.8, cheek: 1.2, wedge: 0, muzzle: 0.2, snout: 1.1, chin: 1.15, nose: 0.85, ear: 0.32, earWidth: 0.78, earSet: 1.2, earLean: 0.24, earTip: 0.8, eye: 1.16, eyeSet: 1.12, eyeRound: 1, eyeSlant: -0.02,
    },
    fur: { length: 0.1, density: 240, lie: 0.85, wave: 0.7, sheen: 0.35, gloss: 0.05, ruff: 1.35, belly: 1.15, breeches: 1.2, tail: 1.3, cheeks: 1.3, ears: 0.6, paws: 0.7 },
    gait: { stride: 0.88, sway: 1.5, bob: 0.8, lift: 0.75, flex: 0.65, crouch: 0.005 },
    voice: { pitch: 1.14, length: 0.8, loud: 0.45, rasp: 0 },
    temper: { lively: 0.4, social: 0.85, talk: 0.12, climb: 0.12, patience: 10, groom: 1.8 },
    leap: 0.75,
    coats: [
      { id: 'persian-white', name: 'White', body: '#f7f4ee', eyes: COPPER, nose: '#eaa8a4' },
      { id: 'persian-cream', name: 'Cream', body: '#efd6b2', belly: '#f9ecd6', eyes: COPPER, nose: '#e6a898' },
      { id: 'persian-silver', name: 'Chinchilla silver', body: '#f1f0ed', belly: '#faf9f6', tips: '#37373b', tipping: 0.4, eyes: '#4fa070', nose: '#b8635a', rim: '#242428' },
      { id: 'persian-blue', name: 'Blue', body: '#8d95a3', belly: '#a2a9b4', eyes: COPPER, nose: '#5e6570', skin: '#a9999e', rim: '#4a515c' },
      { id: 'persian-red', name: 'Red', body: '#c97a40', belly: '#e0a56c', eyes: COPPER, nose: '#cc8070' },
      { id: 'persian-black', name: 'Black', body: '#222226', eyes: COPPER, nose: '#242226', skin: '#5a4a50' },
    ],
  }),

  breed('ragdoll', 'Ragdoll', 'Big, soft and blue-eyed. Named for going limp when it is held, and it flops over at the first kind word.', {
    known: { act: 'flop', label: 'Flop' },
    shape: {
      size: 1.2, trunk: 1.1, width: 1.12, depth: 1.05, belly: 0.3, foreleg: 0.97, hindleg: 1.04, bone: 1.18, neck: 0.92, nape: 1.15, tail: 1.1, brush: 1.05, taper: 0.75,
      head: 1.04, skull: [1.05, 0.97], cheek: 1.08, wedge: 0.3, muzzle: 0.95, snout: 1.1, chin: 1.12, ear: 0.95, earWidth: 1.06, earSet: 1.08, earLean: 0.24, earTip: 0.4, eye: 1.1, eyeRound: 0.6, eyeSlant: 0.2,
    },
    fur: { length: 0.068, density: 280, lie: 1.05, wave: 0.4, sheen: 0.4, gloss: 0.15, ruff: 1.55, belly: 1.35, breeches: 1.5, tail: 1.75, cheeks: 1.3, ears: 0.3, paws: 0.5 },
    gait: { stride: 0.98, sway: 1.35, bob: 0.95, lift: 0.85, flex: 0.85 },
    voice: { pitch: 1.05, length: 0.85, loud: 0.5, rasp: 0 },
    temper: { lively: 0.6, social: 1.5, talk: 0.25, climb: 0.35, patience: 17, flop: 3, groom: 1.2 },
    leap: 0.9,
    coats: [
      { id: 'ragdoll-seal', name: 'Seal bicolour', body: '#e6d3ba', back: '#cdb296', belly: '#f8f3ea', points: '#4a342a', white: { paws: 1, chest: 1, face: 0.75 }, eyes: BLUE, nose: '#e2a4a4' },
      { id: 'ragdoll-point', name: 'Seal point', body: '#e9d8c0', back: '#cfb698', belly: '#f3e8d8', points: '#43302a', eyes: BLUE, nose: '#3a2a26', skin: '#8a6a5e', rim: '#2c201c' },
      { id: 'ragdoll-blue', name: 'Blue mitted', body: '#e2e1df', back: '#c5c7ca', belly: '#f4f3f0', points: '#727c8a', white: { paws: 0.24, chest: 0.6, face: 0.12 }, eyes: '#5a9ce6', nose: '#6e7682', skin: '#b09aa0', rim: '#555c68' },
      { id: 'ragdoll-lilac', name: 'Lilac point', body: '#f4ece4', back: '#e6d9cf', belly: '#faf5ef', points: '#b8a29a', eyes: '#74aeea', nose: '#c49e98', rim: '#9a847e' },
    ],
  }),

  breed('russian', 'Russian Blue', 'Fine-boned, graceful and quiet. Each blue hair is tipped with silver. The shyest breed with strangers, so go gently.', {
    known: { act: 'keepAway', label: 'Keep its distance' },
    shape: {
      size: 0.98, trunk: 1.05, width: 0.92, depth: 0.93, belly: -0.35, foreleg: 1.05, hindleg: 1.07, bone: 0.86, neck: 1.08, nape: 0.98, tail: 1.08, brush: 1, taper: 0.5,
      head: 0.98, skull: [0.98, 0.95], cheek: 0.98, wedge: 0.35, muzzle: 1, snout: 1.02, chin: 1, ear: 1.12, earWidth: 1.14, earSet: 1.14, earLean: 0.3, earTip: 0.15, eye: 1.08, eyeSet: 1.08, eyeRound: 0.72, eyeSlant: 0.18,
    },
    fur: { length: 0.025, density: 440, lie: 0.55, sheen: 0.7, gloss: 0.35, ears: 0.14 },
    gait: { stride: 1.03, sway: 0.85, bob: 0.85, lift: 1.05, flex: 1.05, tail: 0.1 },
    voice: { pitch: 1.12, length: 0.75, loud: 0.4, rasp: 0 },
    temper: { lively: 0.95, social: 0.75, talk: 0.15, nerve: 0.45, climb: 1.15, patience: 8, flop: 0.7 },
    leap: 1.1,
    coats: [
      { id: 'grey', name: 'Blue', body: '#7f8a9a', belly: '#8d97a6', tips: '#dfe5ec', tipping: 0.38, eyes: '#5fae62', nose: '#5c6370', skin: '#b09aa2', rim: '#474e58' },
    ],
  }),

  breed('fold', 'Scottish Fold', 'Round head, round eyes, and ears folded flat by a gene that softens cartilage. Fond of sitting up on its rump with its hind legs stuck out.', {
    known: { act: 'buddha', label: 'Sit like a Buddha' },
    shape: {
      size: 0.99, trunk: 0.95, width: 1.12, depth: 1.06, belly: 0.2, foreleg: 0.9, hindleg: 0.9, bone: 1.08, neck: 0.74, nape: 1.16, tail: 0.94, brush: 1.12, taper: 0.6,
      head: 1.13, skull: [1.08, 1.02], brow: 0.35, cheek: 1.2, wedge: 0.05, muzzle: 0.62, snout: 1.1, chin: 1.05, nose: 0.25, fold: true, earWidth: 0.95, earSet: 1.08, eye: 1.2, eyeSet: 1.08, eyeRound: 1, eyeSlant: 0.02,
    },
    fur: { length: 0.03, density: 410, lie: 0.5, ruff: 1.1, tail: 1.25, cheeks: 1.1, ears: 0.4 },
    gait: { stride: 0.94, sway: 1.15, bob: 0.9, lift: 0.85, flex: 0.75 },
    voice: { pitch: 1.05, length: 0.7, loud: 0.5, rasp: 0.05 },
    temper: { lively: 0.7, social: 1.1, talk: 0.22, climb: 0.4, patience: 11, flop: 1.2 },
    habits: ['buddha'],
    leap: 0.85,
    coats: [
      { id: 'fold-silver', name: 'Silver tabby', body: '#c5c4c1', belly: '#e2e1de', marks: 'classic', ink: '#3a3a3e', eyes: '#c08a2a', nose: '#b56a60', rim: '#2c2c30' },
      { id: 'fold-blue', name: 'Blue', body: '#868f9c', belly: '#98a0ac', eyes: COPPER, nose: '#5c6470', skin: '#a9999e', rim: '#4a515c' },
      { id: 'fold-lilac', name: 'Lilac', body: '#c8b8b2', belly: '#d6c9c3', eyes: '#cc8427', nose: '#b59a98', rim: '#9a8480' },
      { id: 'fold-white', name: 'White', body: '#f5f2ec', eyes: GOLD, nose: '#eaa0a8' },
    ],
  }),

  breed('siamese', 'Siamese', 'Long, slender and loud. The body is pale and the points dark because the pigment only forms where the skin is cool.', {
    known: { act: 'chat', label: 'Hold a conversation' },
    shape: {
      size: 0.97, trunk: 1.1, width: 0.76, depth: 0.82, belly: -0.9, foreleg: 1.1, hindleg: 1.17, bone: 0.72, neck: 1.32, nape: 0.72, tail: 1.18, brush: 0.68, taper: 0.38,
      head: 0.94, skull: [0.84, 0.9], cheek: 0.8, wedge: 0.8, muzzle: 1.34, snout: 0.78, chin: 0.92, ear: 1.38, earWidth: 1.36, earSet: 1.12, earLean: 0.55, earTip: 0, eye: 0.98, eyeSet: 1, eyeRound: 0.05, eyeSlant: 0.4,
    },
    fur: { length: 0.0115, density: 460, lie: 1.1, sheen: 0.5, gloss: 0.6, ruff: 1, belly: 0.95, tail: 1, cheeks: 0.65, ears: 0.25 },
    gait: { stride: 1.05, sway: 0.75, bob: 0.85, lift: 1.15, flex: 1.2, tail: 0.2 },
    voice: { pitch: 0.8, length: 1.6, loud: 1.5, rasp: 0.7 },
    temper: { lively: 1.3, social: 1.7, talk: 0.95, climb: 1.35, patience: 13, flop: 0.9 },
    leap: 1.15,
    coats: [
      { id: 'siamese', name: 'Seal point', body: '#ecdcc4', back: '#d9c2a2', belly: '#f6eddf', points: '#3d2a22', eyes: '#3d86e8', nose: '#2c201c', skin: '#7a5a4c', rim: '#241a17' },
      { id: 'siamese-chocolate', name: 'Chocolate point', body: '#f3e9d9', back: '#e8d8c0', belly: '#faf4ea', points: '#7c5443', eyes: '#4a8fe0', nose: '#8a6456', skin: '#a87c6c', rim: '#5e3f33' },
      { id: 'siamese-blue', name: 'Blue point', body: '#e4e5e8', back: '#cfd3d9', belly: '#f3f4f5', points: '#68727f', eyes: '#4a90e4', nose: '#5e6772', skin: '#98888e', rim: '#474f5a' },
      { id: 'siamese-lilac', name: 'Lilac point', body: '#f5f0ea', back: '#eae1d9', belly: '#fbf8f4', points: '#b7a099', eyes: '#5c9cea', nose: '#c09c98', skin: '#d4b0ac', rim: '#937d78' },
    ],
  }),

  breed('sphynx', 'Sphynx', 'All but hairless, with warm, wrinkled skin, a round belly and enormous ears. It feels the cold, so it looks for warm beds and warm people.', {
    known: { act: 'lounge', label: 'Find a warm bed' },
    shape: {
      size: 0.97, trunk: 0.99, width: 0.96, depth: 0.98, belly: 0.75, foreleg: 1, hindleg: 1.05, bone: 0.92, neck: 1.08, nape: 0.86, tail: 1.02, brush: 0.55, taper: 0.4,
      head: 0.97, skull: [0.92, 0.95], cheek: 1, wedge: 0.4, muzzle: 0.95, snout: 1.14, chin: 1.08, ear: 1.42, earWidth: 1.46, earSet: 1.08, earLean: 0.28, earTip: 0.2, eye: 1.16, eyeRound: 0.4, eyeSlant: 0.26,
    },
    fur: { length: 0, sheen: 0.6, bare: true, ears: 0, tail: 0 },
    gait: { stride: 1, sway: 1.1, bob: 1, lift: 1.15, tail: 0.45 },
    voice: { pitch: 0.95, length: 1.1, loud: 0.95, rasp: 0.25, trill: 0.15 },
    temper: { lively: 1.25, social: 1.75, talk: 0.6, climb: 1.1, patience: 15, groom: 0.9 },
    habits: ['warmth'],
    coats: [
      { id: 'sphynx-pink', name: 'Pink', body: '#e6b8a2', back: '#dba68f', belly: '#efcab8', eyes: '#6fb0c8', nose: '#d98c84', skin: '#eab0a4' },
      { id: 'sphynx-blue', name: 'Blue', body: '#8b8890', back: '#7a7780', belly: '#a39da2', eyes: '#b4a83c', nose: '#6a656c', skin: '#a4929a', rim: '#4a464e' },
      { id: 'sphynx-black', name: 'Black', body: '#4a4246', back: '#3c3539', belly: '#6a5c60', eyes: '#c0a430', nose: '#2e282c', skin: '#74626a', rim: '#241f22' },
      { id: 'sphynx-odd', name: 'Pink and grey', body: '#e8bda9', belly: '#f0cebd', patches: ['#8a8088', '#6e646c'], eyes: '#8fb454', nose: '#d98c84', skin: '#eab0a4' },
    ],
  }),
];
