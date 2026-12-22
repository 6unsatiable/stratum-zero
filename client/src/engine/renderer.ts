import * as THREE from "three";
import { LAMP_MODEL, type Biome } from "@stratum/shared";
import { isMobileDevice } from "./device";
import { quality, AdaptiveScale } from "../fx/quality";
import { beamState } from "../fx/beamDust";
import { clampLampDistance, NEAR_FILL } from "../fx/closeLight";
import { fogCull, fogReach } from "../fx/fogCull";
import { getLightTuning, effectiveRange } from "../fx/lightTuning";
import { sightScale } from "../fx/enemyVisibility";
import { darkGrade, LAMP_ANGLE, LAMP_DECAY, LAMP_INTENSITY, LAMP_PENUMBRA } from "../fx/lightTuning";
import { rampFor, ditherConfigFor, PALETTE_MIX } from "../fx/biomePalettes";
import { VM_NEAR, VM_FAR, vmFovFor, fovKickAmount, VM_FOV } from "./vmMath";

/**
 * Renderer: offscreen RT + ONE fullscreen blit pass (Bayer dither, grit, CA, vignette, grain).
 * Usage:
 *   const r = new Renderer(canvas); const cam = r.createCamera(); r.applyBiome(scene, "seepage");
 *   r.lamp.setTint(cfg.lampTint); r.setLucidity(l); r.render(scene, cam, dt);
 * Camera is added to the scene automatically so that the headlamp (child of camera) and viewmodel work.
 * Lighting rule: keep the number of lights in the scene constant (lamp spot + ambient + 2 level + 2 flare) to avoid recompiles.
 */

clampLampDistance(isMobileDevice ? NEAR_FILL.phone : NEAR_FILL.desktop); // before any material compiles

/** Whisperer lock-on telegraph (set by EntityRenderer): 0..1 ink creeping in from the screen edges + extra wobble. */
export const inkState = { edge: 0 };

/** Uniforms shared by every material patched with applyPS1(). Updated by Renderer.render(). */
export const ps1Uniforms = {
  uTime: { value: 0 },
  uBreath: { value: 0 },
  uJitter: { value: 1 },
  uSnap: { value: new THREE.Vector2(256, 144) },
};

/** Patch a Lambert/Standard/Basic material with PS1 vertex snapping + wall breathing (lucidity loss). */
export function applyPS1<T extends THREE.Material>(material: T, opts: { breathe?: boolean; jitter?: boolean } = {}): T {
  const breathe = opts.breathe ?? true;
  const jitter = opts.jitter ?? true;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, ps1Uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float uTime; uniform float uBreath; uniform float uJitter; uniform vec2 uSnap;`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\n${breathe ? `
        {
          float bph = dot(position, vec3(1.7, 2.3, 1.3));
          transformed += normal * (sin(bph * 1.9 + uTime * 1.6) * 0.5 + sin(bph * 4.1 - uTime * 2.3) * 0.25) * uBreath * 0.035;
        }` : ""}`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>\n${jitter ? `
        if (uJitter > 0.5) {
          vec2 sn = gl_Position.xy / gl_Position.w;
          sn = floor(sn * uSnap + 0.5) / uSnap;
          gl_Position.xy = sn * gl_Position.w;
        }` : ""}`,
      );
    if (breathe) {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv += vec2(sin(uTime * 1.3 + position.y * 3.0 + position.x), cos(uTime * 1.1 + position.z * 2.7)) * uBreath * 0.015;\n#endif`,
      );
    }
  };
  material.customProgramCacheKey = () => `ps1${breathe ? "b" : ""}${jitter ? "j" : ""}`;
  return material;
}

// ───────────────────────── Headlamp ─────────────────────────

function makeCookie(size = 256): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const h = size / 2;
  const grad = g.createRadialGradient(h, h, 0, h, h, h);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.35, "#e6e6e6");
  grad.addColorStop(0.7, "#8a8a8a");
  grad.addColorStop(0.92, "#2a2a2a");
  grad.addColorStop(1, "#000000");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  // deterministic dirty-glass smudges (no Math.random: tiny LCG)
  let s = 1337;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.globalCompositeOperation = "multiply";
  for (let i = 0; i < 26; i++) {
    const x = r() * size, y = r() * size, rad = 6 + r() * 26;
    const sg = g.createRadialGradient(x, y, 0, x, y, rad);
    const a = 0.08 + r() * 0.2;
    sg.addColorStop(0, `rgba(30,25,20,${a})`);
    sg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = sg;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // the faintest lens ridge; anything stronger reads as a target painted on a near wall
  g.strokeStyle = "rgba(60,55,50,0.05)";
  g.lineWidth = 4;
  for (const k of [0.34, 0.62]) { g.beginPath(); g.arc(h, h, h * k, 0, Math.PI * 2); g.stroke(); }
  g.globalCompositeOperation = "source-over";
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

const COLD_TINT = new THREE.Color("#7cffc0");
const RED = new THREE.Color("#ff2a14");
export class Headlamp {
  readonly light: THREE.SpotLight;
  private cookie: THREE.CanvasTexture;
  private on = true;
  private level = 0;
  private baseIntensity = LAMP_INTENSITY;
  private baseRange = 14;
  private flickerBurst = 0;
  private cold = 0;
  private tint = new THREE.Color("#fff2cc");
  private t = 0;
  private widthMul = 1;
  /** blackout: seconds of remaining total darkness; afterwards the lamp returns dimmer (recover ramps 0..1). */
  private black = 0; private recover = 1; private recoverFloor = 1;
  /** 0..1 emergency red tint (collapse strobe). */
  red = 0;
  /** 0..1 battery pip from self.lamp (<0.2 dims + flickers). Optional until protocol lands. */
  battery = 1;
  /** 0..1 how dim the battery is (cosmetic, e.g. when collapsing). */
  dim = 0;
  /** light model v1: LOW lamp (short sight, quiet) */
  low = false;
  /** 0..1 light being eaten by a Lamp Eater (server-driven) */
  eaten = 0;
  /** biome id for the tuning table (set by Renderer.applyBiome) */
  biome: string | undefined;
  /** 1 = full flicker, 0 = steady (reduced-flicker accessibility option) */
  flickerScale = 1;

  constructor(shadows: boolean) {
    this.cookie = makeCookie();
    this.light = new THREE.SpotLight(0xfff2cc, this.baseIntensity, 15, LAMP_ANGLE, LAMP_PENUMBRA, LAMP_DECAY);
    this.light.map = this.cookie;
    this.light.position.set(0, 0.1, 0.45); // set back from the eye so a wall at arm's length is not a clipped white disc
    this.light.target.position.set(0, 0, -5);
    if (shadows) {
      this.light.castShadow = true;
      this.light.shadow.mapSize.set(1024, 1024);
      // a helmet lamp sits above and beside the eyes, so pillars, props and monsters throw shadows the player can see
      this.light.position.set(0.2, 0.22, 0.4);
      this.light.shadow.camera.near = 0.2;
      this.light.shadow.camera.far = 18;
      this.light.shadow.bias = -0.002;
    }
  }
  attach(camera: THREE.Camera) {
    camera.add(this.light);
    camera.add(this.light.target);
  }
  setTint(hex: string) { this.tint.set(hex); }
  /** Headlamp upgrade level (0..4): extends range and brightness. */
  setUpgradeLevel(level: number) {
    this.level = THREE.MathUtils.clamp(level, 0, 4);
    this.baseRange = 14 + this.level * 3.2;
    this.baseIntensity = LAMP_INTENSITY + this.level * 75; // steep decay: a hot patch that dies into black
  }
  /** Trait hypervigilant: +25% cone. */
  setConeScale(m: number) { this.widthMul = m; }
  setOn(on: boolean) { this.on = on; }
  setLow(low: boolean) { this.low = low; }
  /** Enemy sight range scale: 1 = stock lamp, larger with upgrades, smaller when dim or off. */
  get sightScale() { return sightScale(this.on, this.light.distance * (this.light.intensity > 1 ? 1 : 0.6)); }
  /** Lamp dies for `seconds`, then returns dimmer (dimmerTo 0..1 of full) for ~6s. */
  blackout(seconds = 2, dimmerTo = 0.55) { this.black = Math.max(this.black, seconds); this.recover = 0; this.recoverFloor = dimmerTo; }
  get isBlackedOut() { return this.black > 0; }
  get isOn() { return this.on; }
  /** Force a flicker burst (seconds). */
  flicker(seconds = 0.6) { this.flickerBurst = Math.max(this.flickerBurst, seconds); }
  /** 0..1: lamp goes cold green (teammate distortion / psychosis). */
  setCold(v: number) { this.cold = v; }
  update(dt: number, lucidity01: number) {
    this.t += dt;
    this.flickerBurst = Math.max(0, this.flickerBurst - dt);
    let k = this.on ? 1 : 0;
    const k0 = k;
    // low lucidity -> subtle instability
    const unstable = Math.max(0, 0.5 - lucidity01) * 1.4;
    if (this.flickerBurst > 0) {
      k *= Math.sin(this.t * 90) > -0.2 + this.flickerBurst * 0.2 ? 0.2 + 0.8 * Math.abs(Math.sin(this.t * 37)) : 0.02;
    } else if (unstable > 0 && Math.sin(this.t * 7.3) * Math.sin(this.t * 2.9 + 1.2) > 0.93 - unstable * 0.1) {
      k *= 0.35;
    }
    if (this.flickerScale < 1) k = k0 + (k - k0) * this.flickerScale;
    k *= 1 - this.dim * 0.6;
    k *= (1 - this.eaten * 0.9) * (this.low ? LAMP_MODEL.lowIntensityMul : 1);
    if (this.black > 0) { this.black = Math.max(0, this.black - dt); k *= this.flickerScale < 1 ? 0.04 : (this.black < 0.25 && Math.sin(this.t * 60) > 0 ? 0.25 : 0); }
    else if (this.recover < 1) { this.recover = Math.min(1, this.recover + dt / 6); k *= this.recoverFloor + (1 - this.recoverFloor) * this.recover; }
    const lt = getLightTuning(this.biome, this.battery);
    k *= lt.intensityMul;
    if (lt.flicker > 0 && this.flickerScale > 0 && Math.sin(this.t * 11) * Math.sin(this.t * 3.1) > 0.97 - lt.flicker * 0.12) k *= 1 - 0.7 * this.flickerScale;
    this.light.distance = effectiveRange(this.baseRange, this.biome, this.battery) * (this.low ? LAMP_MODEL.lowSightMul : 1) * (1 - this.eaten * 0.6);
    // psychosis: cone narrows by up to 15% and goes cold below 35 lucidity
    const psy = Math.max(0, Math.min(1, (0.35 - lucidity01) / 0.35));
    this.light.angle = LAMP_ANGLE * this.widthMul * (1 - psy * 0.15) * lt.angleMul;
    this.light.intensity = this.baseIntensity * k; // close range is handled per surface (fx/closeLight)
    this.light.color.copy(this.tint).lerp(COLD_TINT, Math.max(this.cold, psy * 0.5));
    if (this.red > 0) this.light.color.lerp(RED, this.red * 0.7);
  }
}

// ───────────────────────── Renderer ─────────────────────────

const BLIT_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const BLIT_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform float uTime;
uniform float uIns;     // insanity 0..1 = (100-lucidity)/100
uniform float uBlur;    // 0..1
uniform float uBreath;
uniform float uLevels;
uniform float uDither;  // 0 = flat posterise, 1 = full Bayer
uniform float uDitherScale; // per-biome dither pixel scale
uniform float uWarmCool;    // warm-lamp / cool-world grade (Tone Bible #14)
uniform float uExtractBleed; // 0..1 gentle warm sunrise bleed on extraction
uniform float uFlash;   // 0..1 white/hurt flash
uniform vec3 uFlashColor;
uniform vec3 uRamp[5]; // biome colour ramp (dark->light)
uniform float uPalMix;  // 0 = off (phones, or debug compare)
uniform float uBlackPt;  // darkness grade: black point (0 outside a run)
uniform float uCurve;    // darkness grade: contrast s-curve amount
uniform float uExpo;     // player brightness
uniform float uRaw;     // ?gfx diagnostic: 1 = show the 3D picture without any filter
uniform float uInk;     // whisperer lock-on: ink creeping from the edges
uniform float uSharp;   // 0..1 edge sharpening (counters the upscale to the canvas)
uniform float uGlow;    // 0 = off (phones): soft halo around lanterns, tubes and eyes

float bayer4(vec2 p){
  int x = int(mod(p.x, 4.0)); int y = int(mod(p.y, 4.0));
  int i = y * 4 + x;
  float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[i] + 0.5) / 16.0;
}
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 tap(vec2 uv){ return texture2D(tDiffuse, clamp(uv, vec2(0.0), vec2(1.0))).rgb; }

void main(){
  vec2 uv = vUv;
  vec2 px = 1.0 / uRes;
  // breathing screen wobble
  uv += uBreath * 0.0018 * vec2(sin(uv.y * 22.0 + uTime * 1.7), cos(uv.x * 17.0 + uTime * 1.3));
  // chromatic aberration scales with insanity, radial
  vec2 d = uv - 0.5;
  float ca = (0.0004 + 0.0018 * uIns * uIns + 0.0005 * uIns) * (0.4 + dot(d, d) * 4.0);
  vec3 col;
  if (uBlur > 0.01) {
    float r = uBlur * 3.2;
    vec3 acc = vec3(0.0);
    acc += tap(uv) * 0.26;
    acc += tap(uv + px * vec2( r, 0.0)) * 0.1; acc += tap(uv + px * vec2(-r, 0.0)) * 0.1;
    acc += tap(uv + px * vec2(0.0,  r)) * 0.1; acc += tap(uv + px * vec2(0.0, -r)) * 0.1;
    acc += tap(uv + px * vec2( r,  r) * 0.7) * 0.085; acc += tap(uv + px * vec2(-r,  r) * 0.7) * 0.085;
    acc += tap(uv + px * vec2( r, -r) * 0.7) * 0.085; acc += tap(uv + px * vec2(-r, -r) * 0.7) * 0.085;
    col = acc;
  } else {
    col = vec3(tap(uv + d * ca * 2.0).r, tap(uv).g, tap(uv - d * ca * 2.0).b);
    if (uSharp > 0.001) {
    // contrast-limited unsharp mask: crisper edges without halos (the result stays inside the neighbourhood's range)
    vec3 n = tap(uv + vec2(0.0, px.y)), s = tap(uv - vec2(0.0, px.y)), e = tap(uv + vec2(px.x, 0.0)), w = tap(uv - vec2(px.x, 0.0));
    vec3 lo = min(col, min(min(n, s), min(e, w))), hi = max(col, max(max(n, s), max(e, w)));
    col = clamp(col + (col * 4.0 - n - s - e - w) * uSharp * 0.25, lo, hi);
    }
  }
  if (uGlow > 0.001) {
    vec3 halo = vec3(0.0);
    float gr0 = uRes.x / 180.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      halo += max(tap(uv + px * vec2(cos(a), sin(a)) * gr0 * (i % 2 == 0 ? 1.0 : 2.0)) - 0.55, 0.0);
    }
    col += halo * uGlow * 0.125;
  }
  // sickly desaturation / tint with insanity
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(lum) * vec3(0.92, 1.0, 0.9), 0.18 + 0.45 * uIns);
  // soft shoulder: a lamp-lit wall at arm's length rolls off to white instead of clipping flat; shadows get a small lift
  col = vec3(1.0) - exp(-col * 1.35 * uExpo);
  // linear -> display gamma
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  // darkness: the faint fill falls to true black, lamp-lit surfaces keep their punch
  col = max(col - uBlackPt, 0.0) / (1.0 - uBlackPt);
  col = mix(col, col * col * (3.0 - 2.0 * col), uCurve);
  // film grain
  vec2 gp = floor(uv * uRes);
  float gr = hash(gp + floor(uTime * 24.0) * 17.3) - 0.5;
  col += gr * (0.02 + 0.035 * uIns);
  // rare scanline crawl at low lucidity
  col *= 1.0 - uIns * 0.08 * step(0.5, fract(uv.y * uRes.y * 0.5 + uTime * 3.0));
  // vignette
  float v = smoothstep(0.95, 0.25, length(d * vec2(1.05, 1.0)));
  col *= mix(0.55, 1.0, v) * (1.0 - uIns * 0.25 * (1.0 - v));
  // whisperer ink creep: tendrils crawl in from the screen edge as the lock-on tightens
  if (uInk > 0.01) {
    float ang = atan(d.y, d.x), rr = length(d * vec2(1.1, 1.0)) * 1.55;
    float tend = 0.5 + 0.5 * sin(ang * 7.0 + uTime * 0.9) * sin(ang * 3.0 - uTime * 0.6 + 1.7);
    float edge = smoothstep(1.05 - uInk * 0.7 - tend * 0.18 * uInk, 1.15, rr + (hash(floor(uv * uRes * 0.5)) - 0.5) * 0.07);
    col = mix(col, vec3(0.012, 0.012, 0.016), clamp(edge * (0.55 + 0.45 * uInk), 0.0, 0.95));
  }
  // hurt / flash overlay. A coloured wash stays round the edges so what is hitting you can still be seen; a pale scare flash covers everything.
  float pale = step(0.6, min(uFlashColor.r, min(uFlashColor.g, uFlashColor.b)));
  col = mix(col, uFlashColor, uFlash * 0.55 * mix(mix(0.12, 1.25, smoothstep(0.14, 0.55, length(d))), 1.0, pale));
  // ballpoint/charcoal cross-hatching in the shadows: diagonal pen strokes darken the dim areas, a 2nd direction in the deepest
  float lm = dot(col, vec3(0.333));
  // pen strokes keep the same on-screen width however sharp the picture is
  vec2 hp = floor(uv * uRes / max(1.0, uRes.x / 640.0));
  float h1 = step(0.5, fract((hp.x + hp.y) * 0.25 + floor(uTime * 6.0) * 0.17));
  float h2 = step(0.5, fract((hp.x - hp.y) * 0.25 + 0.31));
  col *= 1.0 - (smoothstep(0.34, 0.08, lm) * (0.1 + 0.04 * uIns) * h1 + smoothstep(0.14, 0.02, lm) * (0.08 + 0.03 * uIns) * h2);
  // biome palette: remap hue through a 5-stop ramp, keeping luminance
  if (uPalMix > 0.001) {
    float pl = clamp(dot(col, vec3(0.333)) * 2.4, 0.0, 1.0) * 4.0;
    int pi = int(min(floor(pl), 3.0));
    vec3 pa = uRamp[0], pb = uRamp[1];
    if (pi == 1) { pa = uRamp[1]; pb = uRamp[2]; } else if (pi == 2) { pa = uRamp[2]; pb = uRamp[3]; } else if (pi == 3) { pa = uRamp[3]; pb = uRamp[4]; }
    vec3 pc = mix(pa, pb, pl - float(pi));
    col = mix(col, pc / max(dot(pc, vec3(0.333)), 0.02) * dot(col, vec3(0.333)), uPalMix);
  }
  // SOUL A6: warm-lamp / cool-world grade (lamp stays warm amber, dark shadow cools teal-violet)
  float lumWC = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 coolTint = vec3(0.84, 0.96, 1.12);
  vec3 warmTint = vec3(1.08, 1.01, 0.90);
  col *= mix(vec3(1.0), mix(coolTint, warmTint, smoothstep(0.12, 0.52, lumWC)), uWarmCool);
  // Extract daylight bleed (soft warm wash, no flash)
  if (uExtractBleed > 0.001) col = mix(col, vec3(0.95, 0.88, 0.68), clamp(uExtractBleed, 0.0, 0.45));
  // 4x4 Bayer ordered dither, quantised to a gritty palette
  float b = bayer4(floor(uv * uRes / max(uDitherScale, 0.5)));
  col = floor(col * uLevels + mix(0.5, b, uDither)) / uLevels;
  if (uRaw > 0.5) col = pow(max(tap(vUv), vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, 1.0);
}
`;

export interface RendererOptions {
  /** Headlamp shadow map (desktop 512x512). Default: !mobile. */
  shadows?: boolean;
  /** PS1 vertex snapping. Default true. */
  ps1?: boolean;
}

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly lamp: Headlamp;
  readonly ambient: THREE.AmbientLight;
  readonly isMobile = isMobileDevice;
  private rt: THREE.WebGLRenderTarget;
  private blitScene = new THREE.Scene();
  private blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private blitMat: THREE.ShaderMaterial;
  private time = 0;
  private lucidity = 100;
  private blur = 0;
  private blurTarget = 0;
  private breathOverride = 0;
  private flash = 0;
  private flashColor = new THREE.Color("#ff2a1a");
  private fogBase = 0.09;
  private fog?: THREE.FogExp2;
  private culled: THREE.Object3D[] = [];
  private gradeLevels = 72;
  private ambBase = 5.4; private ambColor = new THREE.Color(); private ambRed = new THREE.Color("#5a0c08");
  private fogColor = new THREE.Color(); private floorN = 1;
  /** 0 cozy / 1 standard / 2 grim (C owns prefs.darkness and sets this). */
  darkness = 1;
  /** 0..1 red strobing emergency lighting during collapse (B6). */
  lampRed = 0;
  /** camera roll in radians from psychosis; C reads and adds to camera.rotation.z. */
  lucidityRoll = 0;
  private theme: { fogMul?: number; fogColor?: string; amb?: string; ambMul?: number } | null = null;
  width = 1; height = 1;
  rtWidth = 1; rtHeight = 1;
  /** Internal render-target width as a fraction of the viewport (settings: render scale). */
  resScale = 1;
  /** hub creator preview renders sharper (1 = normal) */
  detailBoost = 1;
  /** accessibility / settings hooks: Bayer strength 0..1 and a multiplier for full-screen flashes */
  ditherStrength = 1;
  /** Settings > Brightness, 0..1. 0.5 is the intended look. */
  brightness = 0.5;
  flashScale = 1;
  /** reducedShake accessibility: 0 disables roll */
  rollScale = 1;
  private get flickerOK() { return this.lamp.flickerScale > 0; }
  /** adaptive frame-time governor (multiplies resScale) */
  readonly adapt = new AdaptiveScale(quality.budgetMs, quality.minScale);
  private sized = false;
  private lastFrameAt = 0;
  /**
   * Viewmodel (hands + held item) pass: its own scene/camera drawn into the SAME low-res RT after the world, with only depth cleared,
   * so world geometry/fx can never paint over the hands and hands occlude themselves properly. NOT a post pass; no lights, no fog.
   */
  readonly vmScene = new THREE.Scene();
  readonly vmCamera = new THREE.PerspectiveCamera(VM_FOV, 1, VM_NEAR, VM_FAR);
  private vmCount = 0;
  private kickDeg = 0; private kickMs = 0; private kickLeft = 0;
  private beamDir = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, opts: RendererOptions = {}) {
    this.canvas = canvas;
    canvas.style.touchAction = "none";
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", alpha: false, stencil: false });
    const shadows = opts.shadows ?? quality.shadows;
    if (shadows) { this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap; }
    this.gl.setClearColor(0x000000, 1);
    this.gl.info.autoReset = false;
    // asking for the link status stalls the main thread on every new shader; only automated test browsers need the error text
    this.gl.debug.checkShaderErrors = typeof navigator !== "undefined" && !!navigator.webdriver;
    ps1Uniforms.uJitter.value = (opts.ps1 ?? true) ? 1 : 0;
    this.rt = new THREE.WebGLRenderTarget(2, 2, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, generateMipmaps: false, samples: quality.msaa });
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.lamp = new Headlamp(shadows);
    this.ambient = new THREE.AmbientLight(0x1b1c24, 4);
    this.blitMat = new THREE.ShaderMaterial({
      vertexShader: BLIT_VERT,
      fragmentShader: BLIT_FRAG,
      depthTest: false, depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        uRes: { value: new THREE.Vector2(2, 2) },
        uTime: { value: 0 }, uIns: { value: 0 }, uBlur: { value: 0 }, uBreath: { value: 0 },
        uLevels: { value: this.gradeLevels }, uDither: { value: 1 }, uDitherScale: { value: 1 }, uBlackPt: { value: 0 }, uCurve: { value: 0 }, uExpo: { value: 1 }, uWarmCool: { value: 0.18 }, uExtractBleed: { value: 0 }, uFlash: { value: 0 }, uInk: { value: 0 }, uSharp: { value: 0 }, uGlow: { value: 0 }, uFlashColor: { value: this.flashColor },
        uRamp: { value: rampFor(undefined).map((h) => new THREE.Color(h)) }, uPalMix: { value: this.tintOn ? PALETTE_MIX : 0 }, uRaw: { value: 0 },
      },
    });
    this.blitScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blitMat));
    this.resize();
  }

  /** Create a camera configured for this renderer (rotation order YXZ for yaw/pitch). */
  createCamera(fov = 74): THREE.PerspectiveCamera {
    const cam = new THREE.PerspectiveCamera(fov, this.width / this.height, 0.05, 70);
    cam.rotation.order = "YXZ";
    this.lamp.attach(cam);
    return cam;
  }

  /** Call on window resize (auto-called from constructor; hook into window 'resize' yourself). */
  resize(cssW = this.canvas.clientWidth || window.innerWidth, cssH = this.canvas.clientHeight || window.innerHeight) {
    // a device that is struggling also gives up the extras whose cost does not shrink with the scene target:
    // canvas pixels, the sharpen and glow taps, and MSAA
    const struggling = this.adapt.factor < 0.7;
    const dpr = Math.min(window.devicePixelRatio || 1, struggling ? 1 : quality.maxDpr);
    this.blitMat.uniforms.uSharp!.value = struggling || quality.level === "low" ? 0 : 0.6;
    this.blitMat.uniforms.uGlow!.value = struggling || this.isMobile || quality.level !== "high" ? 0 : 0.5;
    const samples = struggling ? 0 : quality.msaa;
    if (this.rt.samples !== samples) { this.rt.samples = samples; this.rt.dispose(); }
    const shadow = this.lamp.light.shadow, mapSize = struggling ? 512 : 1024;
    if (shadow.mapSize.x !== mapSize) { shadow.mapSize.set(mapSize, mapSize); shadow.map?.dispose(); shadow.map = null; }
    if (this.gl.getPixelRatio() !== dpr) this.gl.setPixelRatio(dpr);
    if (cssW !== this.width || cssH !== this.height || !this.sized) { this.gl.setSize(cssW, cssH, false); this.sized = true; }
    this.width = cssW; this.height = cssH;
    const eff = this.resScale * quality.resMul * this.adapt.factor * this.detailBoost;
    const rtW = Math.min((this.isMobile ? 960 : 1600) * this.detailBoost, Math.max(Math.round(cssW * eff), Math.min(cssW, 240)));
    const rtH = Math.max(2, Math.round(rtW * (cssH / cssW)));
    this.rtWidth = rtW; this.rtHeight = rtH;
    this.rt.setSize(rtW, rtH);
    this.syncVmCamera();
    this.blitMat.uniforms.uRes!.value.set(rtW, rtH);
    ps1Uniforms.uSnap.value.set(rtW * 0.5, rtH * 0.5);
  }

  private syncVmCamera() {
    const aspect = this.width / Math.max(1, this.height);
    const fov = vmFovFor(aspect);
    if (this.vmCamera.aspect !== aspect || this.vmCamera.fov !== fov) { this.vmCamera.aspect = aspect; this.vmCamera.fov = fov; this.vmCamera.updateProjectionMatrix(); }
  }

  /** Add the first-person viewmodel group (hands + item) to the dedicated viewmodel scene. Replaces `camera.add(group)`. */
  attachViewmodel(group: THREE.Object3D) {
    if (group.parent === this.vmScene) return;
    group.parent?.remove(group);
    this.vmScene.add(group);
    this.vmCount = this.vmScene.children.length;
    if (import.meta.env?.DEV) this.checkViewmodelMaterials(group);
  }
  detachViewmodel(group: THREE.Object3D) {
    if (group.parent === this.vmScene) this.vmScene.remove(group);
    this.vmCount = this.vmScene.children.length;
  }
  /** Dev-only: viewmodel meshes must be unlit and depth-tested, and transparent ones must not write depth. */
  private checkViewmodelMaterials(root: THREE.Object3D) {
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (!mat.depthTest || (mat.transparent && mat.depthWrite)) console.warn("[viewmodel] material must have depthTest and not (transparent && depthWrite)", o.name || o.type);
        if ((mat as THREE.Material & { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial) console.warn("[viewmodel] lit material in unlit vmScene", o.name || o.type);
      }
    });
  }

  /** Camera punch: widens the WORLD camera fov by `deg` (decaying quadratically over `ms`) at render time. Never affects vmCamera. Additive and self-restoring. */
  fovKick(deg = 8, ms = 180) {
    if (!(ms > 0) || !(deg !== 0)) return;
    const cur = fovKickAmount(this.kickDeg, this.kickLeft, this.kickMs);
    if (Math.abs(deg) < cur) return; // do not let a weaker kick cut a stronger one short
    this.kickDeg = Math.max(-20, Math.min(20, deg)); this.kickMs = Math.min(1000, ms); this.kickLeft = this.kickMs;
  }

  setDetailBoost(b: number) { if (b !== this.detailBoost) { this.detailBoost = b; this.resize(this.width, this.height); } }
  /** Change the render scale (0.35..1) and re-fit the render target. */
  setResolutionScale(s: number) { this.resScale = THREE.MathUtils.clamp(s, 0.35, 1); this.resize(this.width, this.height); }

  /** Lucidity 0..100. Drives chromatic aberration, vignette, grain, fog tightening and breathing walls. */
  setLucidity(l: number) { this.lucidity = THREE.MathUtils.clamp(l, 0, 100); }
  /** Pill blur 0..1 (smoothly eased). */
  setBlur(b: number) { this.blurTarget = THREE.MathUtils.clamp(b, 0, 1); }
  /** hudOverride.breathingWallIntensity 0..1 */
  setBreathing(v: number) { this.breathOverride = v; }
  /** Flash overlay (hurt = red, shatter = white). */
  flashScreen(strength = 1, color = "#ff2a1a") { this.flash = Math.max(this.flash, strength * this.flashScale); this.flashColor.set(color); }
  /** Floor depth drives ambient darkness (-40% at floor 3+ in Standard, readability floor kept). Call from floor_init. */
  setFloor(n: number) { this.floorN = Math.max(1, n); this.palette = rampFor(this.lamp.biome, this.floorN); this.syncPalette(); this.applyAmbient(); }
  /** Floor theme from floor_init.theme: fog density / colour / ambient tint multipliers. */
  setTheme(t: { fogMul?: number; fogColor?: string; amb?: string; ambMul?: number } | null) {
    this.theme = t;
    this.fogBase = this.fogBase0 * (t?.fogMul ?? 1);
    if (this.fog) { this.fog.color.set(t?.fogColor ?? this.fogColor); if (this.sceneRef) (this.sceneRef.background as THREE.Color).copy(this.fog.color); }
    this.ambColor.set(t?.amb ?? this.ambient0);
    this.applyAmbient();
  }
  private sceneRef?: THREE.Scene; private ambient0 = new THREE.Color();
  private fogBase0 = 0.09;
  private palette = rampFor(undefined);
  /** Debug: compare biome palettes. `globalThis.__stratumPalette(false)` in the console turns the ramp off. */
  paletteOn = true;
  setPalette(on: boolean) { this.paletteOn = on; this.syncPalette(); }
  /** Biome hue remap. Off on phones: a Nothing Phone 3 rendered it as solid red. `?gfx` can switch it back on to check a device. */
  tintOn = !isMobileDevice;
  setTint(on: boolean) { this.tintOn = on; this.syncPalette(); }
  setRaw(on: boolean) { this.blitMat.uniforms.uRaw!.value = on ? 1 : 0; }
  setExtractBleed(amount: number) { this.blitMat.uniforms.uExtractBleed!.value = THREE.MathUtils.clamp(amount, 0, 0.45); }
  private syncPalette() {
    const u = this.blitMat.uniforms;
    const dc = ditherConfigFor(this.lamp.biome);
    (u.uRamp!.value as THREE.Color[]).forEach((c, i) => c.set(this.palette[i]!));
    u.uPalMix!.value = this.paletteOn && this.tintOn ? PALETTE_MIX : 0;
    u.uDitherScale!.value = dc.scale;
    u.uWarmCool!.value = this.paletteOn ? dc.warmCool : 0;
  }
  private applyAmbient() {
    // Cozy: untouched. Standard: -38% from floor 3. Grim: -45% from floor 3 and -60% by floor 5. Readability floor 0.4.
    const deep = this.floorN >= 3, d5 = THREE.MathUtils.clamp((this.floorN - 3) / 2, 0, 1);
    const f = this.darkness === 0 || !deep ? 1 : this.darkness === 2 ? 0.55 - 0.15 * d5 : 0.62;
    this.ambient.intensity = this.ambBase * Math.max(0.4, f) * (this.theme?.ambMul ?? 1);
  }
  get insanity() { return (100 - this.lucidity) / 100; }

  /** Configure scene fog/ambient for a biome. Call after creating the scene. */
  applyBiome(scene: THREE.Scene, biome: Biome | string) {
    const cfg: Record<string, { fog: number; color: number; amb: number; ambI: number }> = {
      // fog and fill carry each biome's mood (phones have the palette tint off, so this is all they get)
      timber_shafts: { fog: 0.085, color: 0x120c07, amb: 0x30221a, ambI: 5.4 }, // warm umber dust
      seepage: { fog: 0.1, color: 0x050f0e, amb: 0x23454a, ambI: 6.4 },          // drowned teal
      sub_basalt: { fog: 0.078, color: 0x0b0913, amb: 0x2e2e4a, ambI: 5.8 },     // cold violet stone
      scribble_core: { fog: 0.108, color: 0x100708, amb: 0x3c2e31, ambI: 5.0 },  // bruised red-black
    };
    const c = cfg[biome] ?? cfg.timber_shafts!;
    this.lamp.biome = biome; this.palette = rampFor(biome, this.floorN); this.syncPalette();
    this.fogBase = c.fog; this.fogBase0 = c.fog; this.ambBase = getLightTuning(biome, 1).ambBase; this.theme = null;
    this.fog = new THREE.FogExp2(c.color, c.fog);
    scene.fog = this.fog;
    scene.background = new THREE.Color(c.color);
    this.ambient.color.set(c.amb); this.ambient0.set(c.amb); this.sceneRef = scene;
    this.ambient.intensity = this.ambBase; this.ambColor.copy(this.ambient.color); this.fogColor.set(c.color); this.applyAmbient();
    if (!this.ambient.parent) scene.add(this.ambient);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number) {
    this.time += dt;
    const ins = this.insanity;
    this.blur += (this.blurTarget - this.blur) * Math.min(1, dt * 4);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    const auto = Math.max(0, (30 - this.lucidity) / 30) * 0.75;
    const fract = this.lucidity < 60 ? 0.15 * Math.min(1, (60 - this.lucidity) / 20) : 0; // fractured band: walls breathe at 0.15
    const breath = Math.max(auto, this.breathOverride, fract, inkState.edge * 0.4);
    ps1Uniforms.uTime.value = this.time;
    ps1Uniforms.uBreath.value = breath;
    const u = this.blitMat.uniforms;
    u.uTime!.value = this.time; u.uIns!.value = ins; u.uBlur!.value = this.blur; u.uBreath!.value = breath;
    u.uFlash!.value = this.flash; u.uInk!.value = inkState.edge;
    u.uLevels!.value = this.gradeLevels - ins * 24; // fine steps when calm, gritty as the mind goes u.uDither!.value = this.ditherStrength;
    const grade = darkGrade(this.brightness, this.isMobile, !!this.fog && scene === this.sceneRef);
    u.uBlackPt!.value = grade.black; u.uCurve!.value = grade.curve; u.uExpo!.value = grade.expo;
    if (this.fog) this.fog.density = this.fogBase * (1 + ins * 0.22);
    if (!camera.parent) scene.add(camera);
    if (this.canvas.clientWidth && (this.canvas.clientWidth !== this.width || this.canvas.clientHeight !== this.height)) {
      this.resize();
      camera.aspect = this.width / this.height; camera.updateProjectionMatrix();
    }
    this.lamp.red = this.lampRed;
    this.lamp.update(dt, this.lucidity / 100);
    // emergency strobe: ambient pulses red while collapsing
    if (this.lampRed > 0 && this.flickerOK) {
      const pulse = Math.max(0, Math.sin(this.time * 5.5)) ** 3;
      this.ambient.color.copy(this.ambColor).lerp(this.ambRed, this.lampRed * (0.35 + 0.65 * pulse));
    } else if (this.ambient.color.getHex() !== this.ambColor.getHex()) this.ambient.color.copy(this.ambColor);
    // psychosis slow camera roll
    const psy = Math.max(0, (35 - this.lucidity) / 35);
    this.lucidityRoll = psy * 0.05 * Math.sin(this.time * 0.35) * this.rollScale;
    camera.getWorldDirection(this.beamDir); beamState.dir.copy(this.beamDir); beamState.on = this.lamp.isOn; beamState.viewH = this.rtHeight;
    // real frame time, not `dt`: the game's dt is capped and slowed by hitstop, which would make a slow device look fast
    const now = performance.now(), frameSec = this.lastFrameAt ? (now - this.lastFrameAt) / 1000 : 0;
    this.lastFrameAt = now;
    if (frameSec > 0 && frameSec < 2 && this.adapt.tick(frameSec)) this.resize(this.width, this.height); // longer gaps are a hidden tab or a load, not a slow frame
    this.gl.info.reset();
    // fovKick: temporary additive widening of the world camera only (restored right after the world draw)
    let kicked = 0;
    if (this.kickLeft > 0) {
      this.kickLeft = Math.max(0, this.kickLeft - dt * 1000);
      kicked = fovKickAmount(this.kickDeg, this.kickLeft, this.kickMs);
      if (kicked !== 0) { camera.fov += kicked; camera.updateProjectionMatrix(); }
    }
    this.gl.setRenderTarget(this.rt);
    if (this.fog) fogCull(scene, camera.position, fogReach(this.fog.density), this.culled);
    this.gl.render(scene, camera);
    for (const o of this.culled) o.visible = true;
    this.culled.length = 0;
    if (kicked !== 0) { camera.fov -= kicked; camera.updateProjectionMatrix(); }
    if (this.vmCount > 0 && this.vmHasVisible()) {
      this.syncVmCamera();
      const gl = this.gl;
      gl.autoClear = false; gl.clearDepth(); // depth only, color keeps the world
      gl.render(this.vmScene, this.vmCamera);
      gl.autoClear = true;
    }
    this.gl.setRenderTarget(null);
    this.gl.render(this.blitScene, this.blitCam);
    this.keepPrograms();
  }

  private vmHasVisible() { const c = this.vmScene.children; for (let i = 0; i < c.length; i++) if (c[i]!.visible) return true; return false; }

  /** Compile all shader programs for the scene up front (call during the loading cover) to avoid first-sight hitches. */
  prewarm(object: THREE.Object3D, camera: THREE.Camera, scene?: THREE.Scene) {
    // compile against the scene target: the output colour space is part of the program key, so compiling for the canvas would be wasted
    const prev = this.gl.getRenderTarget();
    try { this.gl.setRenderTarget(this.rt); this.gl.compile(object, camera, scene ?? null); this.keepPrograms(); } catch { /* ignore */ }
    this.gl.setRenderTarget(prev);
  }
  private kept = new WeakSet<object>();
  /**
   * Floor swaps dispose every material, and three.js deletes a shader once nothing uses it: the next floor then links the same shaders
   * again, a visible hitch on phones. Hold one extra reference on each program (a small, fixed set of variants) so each links once.
   */
  private keepPrograms() {
    // Not ShaderMaterials (their key starts with a shader id): three forgets the id with the last material, so a pinned one is never
    // reused and each floor would add another.
    for (const p of this.gl.info.programs ?? []) if (!this.kept.has(p) && !/^\d/.test(p.cacheKey)) { this.kept.add(p); p.usedTimes++; }
  }

  /** Renderer memory/draw info for leak checks. */
  info() { return { geometries: this.gl.info.memory.geometries, textures: this.gl.info.memory.textures, programs: this.gl.info.programs?.length ?? 0, calls: this.gl.info.render.calls, triangles: this.gl.info.render.triangles }; }

  dispose() {
    for (const g of [...this.vmScene.children]) {
      this.vmScene.remove(g);
      g.traverse((o) => {
        const me = o as THREE.Mesh; me.geometry?.dispose();
        const m = me.material as THREE.Material | THREE.Material[] | undefined;
        if (m) for (const mat of Array.isArray(m) ? m : [m]) { for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose(); mat.dispose(); }
      });
    }
    this.vmCount = 0;
    this.rt.dispose(); this.blitMat.dispose(); this.gl.dispose();
  }
}
