import * as THREE from 'three';

// Shell fur: the coat mesh is drawn many times, each copy pushed a little further
// out along the surface normal, keeping only the pixels that fall inside a strand.

export const FUR_SHELLS = 28; // the most layers drawn, when the cat fills the screen

const color = () => ({ value: new THREE.Color() });

/** The colours of the coat, shared by the fur and the skin beneath it. */
export const createCoatUniforms = () => ({
  uInk: color(), uCore: color(), uWhite: color(), // markings (see coat.js)
  uUnder: color(), uUndercoat: { value: 0 }, // a different colour at the root of the hair
  uTips: color(), uTipping: { value: 0 }, uBands: { value: 0 }, // and at its tip, or in rings all the way up
});

const MARKS_VERTEX = `#include <common>
  attribute vec3 marks;
  varying vec3 vMarks;`;
const MARKS_FRAGMENT = `#include <common>
  varying vec3 vMarks;
  uniform vec3 uInk;
  uniform vec3 uCore;
  uniform vec3 uWhite;
  /** Draw the markings over the ground colour. Each hair reaches a little past the edge of its mark, or falls short of it. */
  vec3 withMarks(vec3 ground, float stray) {
    vec3 soft = max(vec3(0.12), fwidth(vMarks));
    vec3 inside = smoothstep(-soft, soft, vMarks + stray);
    return mix(mix(mix(ground, uCore, inside.y), uInk, inside.x), uWhite, inside.z);
  }`;

export function createFurMaterial(coat) {
  const uniforms = {
    uShells: { value: FUR_SHELLS },
    uPuff: { value: 0 }, // hair on end
    uDensity: { value: 400 }, // strands per metre
    uLie: { value: 1 }, // 1 lies along the body, 0 stands straight up from it
    uWave: { value: 0 },
    uShag: { value: 0 }, // 1 for long hair, which stays thick almost to its end and gathers into locks
    uWind: { value: new THREE.Vector3() }, // extra bend from the cat's own motion
    uRoomLight: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) }, // the room's light, as spherical harmonics
  };
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.78,
    sheen: 0.25,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#fff1df'),
    // Partly covered pixels fill some of their antialiasing samples. The blending overwrites the colour as
    // usual but leaves the canvas's alpha alone, or the page would show through the fur.
    alphaToCoverage: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  material.onBeforeCompile = (shader, renderer) => {
    Object.assign(shader.uniforms, uniforms, coat);
    // Without antialiasing there are no samples to fill, so each pixel is either strand or gap.
    const cutoff = renderer.getContext().getContextAttributes().antialias ? '0.1' : '0.5';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${MARKS_VERTEX}
        attribute float furLen;
        attribute vec3 furDir;
        uniform float uShells;
        uniform float uPuff;
        uniform float uLie;
        uniform vec3 uWind;
        varying float vShell;
        varying vec3 vFurP;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        float shell = (float(gl_InstanceID) + 1.0) / uShells;
        vShell = shell;
        vFurP = position;
        vMarks = marks;
        vec3 comb = furDir;
        #ifdef USE_SKINNING
          comb = (skinMatrix * vec4(comb, 0.0)).xyz;
        #endif
        // Hairs leave the skin along the normal, then lie over in the combing direction and droop. The longer
        // the hair, the more it hangs, and the more it trails behind when the cat moves.
        float lie = uLie * (1.0 - 0.8 * uPuff);
        float hair = furLen * (1.0 + 0.6 * uPuff);
        vec3 bend = comb * 1.15 * lie - vec3(0.0, min(0.9, 10.5 * furLen) * min(1.0, lie + 0.2), 0.0) + uWind * min(2.0, furLen * 45.0);
        float skinY = transformed.y;
        transformed += (normalize(objectNormal) * shell * (1.0 - 0.5 * min(1.2, lie) * shell) + bend * shell * shell) * hair;
        // Long hair spreads out on the ground, which is at 0 here, except where the cat hangs over the edge of something.
        if (skinY > -0.01) transformed.y = max(transformed.y, 0.012 * shell * min(1.0, 30.0 * furLen));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${MARKS_FRAGMENT}
        #define FUR_CUTOFF ${cutoff}
        uniform float uDensity;
        uniform float uWave;
        uniform float uShag;
        uniform vec3 uUnder;
        uniform vec3 uTips;
        uniform float uUndercoat;
        uniform float uTipping;
        uniform float uBands;
        uniform vec3 uRoomLight[9];
        varying float vShell;
        varying vec3 vFurP;
        float furHash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 furQ = vFurP * uDensity;
        float furPixel = max(length(dFdx(furQ)), length(dFdy(furQ))); // size of a screen pixel, in strands
        furQ += uWave * vShell * vec3(sin(vFurP.z * 70.0 + vShell * 7.0), sin(vFurP.x * 60.0 + vShell * 5.0), sin(vFurP.y * 65.0 + vShell * 8.0));
        float furLock = 1.0; // how much of its hair a lock still has here, thinning toward the tip
        if (uShag > 0.0) {
          vec3 lockQ = vFurP * uDensity * 0.13 + 0.35 * sin(vFurP.yzx * 31.0);
          vec3 lockCell = floor(lockQ);
          vec3 fromLock = fract(lockQ) - 0.5 - 0.3 * (vec3(furHash(lockCell + 3.1), furHash(lockCell + 5.7), furHash(lockCell + 9.2)) - 0.5);
          float gather = uShag * vShell * vShell;
          furQ += fromLock * gather * 5.0; // hairs lean in toward the middle of their lock
          furLock = 1.0 - smoothstep(0.75, 0.95, length(fromLock) * (0.55 + gather * (0.75 + 0.5 * furHash(lockCell))));
        }
        vec3 furCell = floor(furQ);
        float furRnd = furHash(furCell);
        vec3 furJitter = vec3(furHash(furCell + 7.3), furHash(furCell + 13.7), furHash(furCell + 29.1)) - 0.5;
        float furH = vShell / mix(mix(0.5, 0.75, uShag), 1.0, furRnd); // 0 at the root of this strand, 1 at its tip
        // Soften each strand's edge over one pixel. Where strands are finer than the pixels, fade to the
        // average cover at this height instead, which would otherwise show up as dark speckles.
        float furGap = length(fract(furQ) - 0.5 - furJitter * 0.4) - 0.78 * (1.0 - 0.85 * pow(furH, 1.0 + 1.6 * uShag)); // distance outside the strand
        float furStrand = furH > 1.0 ? 0.0 : clamp(0.5 - furGap / furPixel, 0.0, 1.0);
        float furFar = smoothstep(0.6, 2.0, furPixel);
        diffuseColor.a = mix(furStrand, 1.0 - smoothstep(-0.1 + 0.45 * uShag, 0.72 + 0.28 * uShag, vShell), furFar) * furLock;
        if (diffuseColor.a < FUR_CUTOFF) discard;
        furRnd = mix(furRnd, 0.5, furFar);
        furH = mix(furH, vShell, furFar);
        vec3 furColor = withMarks(diffuseColor.rgb, (furRnd - 0.5) * 0.5);
        furColor = mix(furColor, uUnder, uUndercoat * (1.0 - smoothstep(0.25, 0.65, furH)));
        furColor = mix(furColor, uTips, uTipping * smoothstep(0.5, 0.95, furH));
        furColor = mix(furColor, uTips, uBands * mix(smoothstep(-0.1, 0.6, sin(furH * 10.0 + furRnd * 5.0)), 0.42, furFar));
        // Roots sit in shadow, though light finds its way deeper into pale fur; each strand is a slightly different shade.
        float furPale = smoothstep(0.25, 0.85, furColor.g);
        diffuseColor.rgb = furColor * mix(mix(0.38, 0.66, furPale), 1.0, vShell) * mix(mix(0.8, 0.92, furPale), mix(1.14, 1.05, furPale), furRnd);`)
      // The room's light comes from nine colours rather than environment-map lookups. The fur is too
      // rough to show the difference, and the lookups were a large part of the cost of shading every shell.
      .replace('#include <lights_fragment_maps>', `
        vec3 furUp = inverseTransformDirection(geometryNormal, viewMatrix);
        vec3 furMirror = reflect(-geometryViewDir, geometryNormal);
        furMirror = inverseTransformDirection(normalize(mix(furMirror, geometryNormal, material.roughness * material.roughness)), viewMatrix);
        iblIrradiance += shGetIrradianceAt(furUp, uRoomLight);
        radiance += shGetIrradianceAt(furMirror, uRoomLight) * RECIPROCAL_PI;`);
  };
  material.userData.uniforms = uniforms;
  return material;
}

/** Skin: under fur, the same colours darkened so gaps between strands read as depth. On a bare cat, wrinkled and warm. */
export function createSkinMaterial(coat) {
  const uniforms = { uBare: { value: 0 } };
  const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 0.4, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffd9c4') });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, coat);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${MARKS_VERTEX}
        attribute vec2 folds;
        varying vec2 vFolds;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMarks = marks;\nvFolds = folds;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${MARKS_FRAGMENT}
        varying vec2 vFolds; // which wrinkle this is part of, and how deep they are here
        uniform float uBare;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float crease = pow(abs(cos(vFolds.x)), 9.0) * clamp(vFolds.y, 0.0, 1.0);
        diffuseColor.rgb = withMarks(diffuseColor.rgb, 0.0) * mix(0.16, 1.0 - 0.3 * crease, uBare);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(1.0, roughness, uBare);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uBare > 0.5) {
          // Tilt the surface into the creases
          vec3 along = dFdx(-vViewPosition);
          vec3 across = dFdy(-vViewPosition);
          vec3 r1 = cross(across, normal);
          vec3 r2 = cross(normal, along);
          float area = dot(along, r1);
          vec2 slope = -0.0042 * vec2(dFdx(crease), dFdy(crease));
          normal = normalize(abs(area) * normal - sign(area) * (slope.x * r1 + slope.y * r2));
        }`);
  };
  material.userData.uniforms = uniforms;
  return material;
}

/** Glossy eye with a procedural iris and a slit pupil that can widen. */
export function createEyeMaterial() {
  const uniforms = {
    uIris: color(),
    uPupil: { value: 0.3 }, // pupil width: about 0.12 (slit) to 0.6 (round)
  };
  const material = new THREE.MeshPhysicalMaterial({ roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEyeP = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uIris;
        uniform float uPupil;
        varying vec3 vEyeP;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 eyeP = normalize(vEyeP);
        float eyeR = length(eyeP.xy);
        float eyeFront = step(0.0, eyeP.z);
        float eyeA = atan(eyeP.y, eyeP.x);
        float streak = 0.88 + 0.12 * sin(eyeA * 38.0) * sin(eyeA * 17.0 + 1.3);
        vec3 irisCol = mix(uIris * 1.35 + 0.06, uIris * 0.55, smoothstep(0.15, 0.8, eyeR)) * streak;
        irisCol *= 1.0 - 0.45 * smoothstep(0.1, 0.8, eyeP.y); // in the shade of the upper lid
        vec3 eyeCol = mix(vec3(0.03, 0.025, 0.02), irisCol, smoothstep(0.9, 0.82, eyeR) * eyeFront);
        float pupil = length(vec2(eyeP.x / uPupil, eyeP.y / 0.64));
        eyeCol = mix(eyeCol, vec3(0.004), smoothstep(1.0, 0.88, pupil) * eyeFront);
        diffuseColor.rgb = eyeCol;`);
  };
  material.userData.uniforms = uniforms;
  return material;
}

/**
 * Eyelids: a shell over the eyeball with an opening cut in it, whose shape is the breed's and which closes in a blink.
 * The shell's own x runs outward, away from the nose.
 */
export function createLidMaterial() {
  const uniforms = {
    uOpen: { value: 1 },
    uRound: { value: 0.5 }, // 0 almond, 1 circular
    uSlant: { value: 0.15 }, // how far the outer corner is raised, in radians
    uLid: color(),
    uRim: color(),
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85, alphaToCoverage: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLidP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLidP = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uOpen;
        uniform float uRound;
        uniform float uSlant;
        uniform vec3 uLid;
        uniform vec3 uRim;
        varying vec3 vLidP;`)
      .replace('#include <color_fragment>', `
        vec3 lidP = normalize(vLidP);
        vec2 q = mat2(cos(uSlant), -sin(uSlant), sin(uSlant), cos(uSlant)) * lidP.xy;
        float reach = q.x / mix(0.93, 0.87, uRound);
        float arch = max(0.0, 1.0 - reach * reach);
        arch = mix(arch, sqrt(arch), uRound);
        float below = -mix(0.5, 0.8, uRound) * arch;
        float above = mix(below * 0.35, mix(0.56, 0.84, uRound) * arch, uOpen); // the upper lid does most of the moving
        below *= mix(0.35, 1.0, sqrt(uOpen));
        float gap = lidP.z > 0.0 ? min(above - q.y, q.y - below) : -1.0; // how far inside the opening
        float edge = fwidth(gap) + 1e-4;
        diffuseColor.a = clamp(0.5 - gap / edge, 0.0, 1.0);
        if (diffuseColor.a < 0.1) discard;
        diffuseColor.rgb = mix(uRim, uLid, smoothstep(0.05, 0.16, -gap));`);
  };
  material.userData.uniforms = uniforms;
  return material;
}
