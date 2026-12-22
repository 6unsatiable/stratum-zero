import * as THREE from "three";

/** Written by Renderer.render() each frame, read by dust in FloorMesh.update(). */
export const beamState = { dir: new THREE.Vector3(0, 0, -1), on: true, viewH: 720 };

/**
 * One material for the life of the page, never disposed. A fresh ShaderMaterial per floor got a new shader id from three.js, so the
 * renderer (which holds on to every program, Renderer.keepPrograms) linked and kept one more shader on every floor, without limit.
 * Only one BeamDust is alive at a time, so sharing its uniforms is safe.
 */
let shared: THREE.ShaderMaterial | null = null;
function material(): THREE.ShaderMaterial {
  return (shared ??= new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uCam: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(0, 0, -1) }, uCol: { value: new THREE.Color() }, uOn: { value: 1 }, uScale: { value: 300 } },
    vertexShader: /* glsl */ `
      uniform vec3 uCam; uniform vec3 uDir; uniform float uScale; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 d = position - uCam; float dist = length(d);
        float cone = smoothstep(0.80, 0.97, dot(d / max(dist, 0.001), uDir));
        vA = cone * smoothstep(12.0, 2.0, dist) * smoothstep(0.3, 1.0, dist);
        gl_PointSize = clamp(uScale * 0.035 / max(-mv.z, 0.3), 1.5, 5.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol; uniform float uOn; varying float vA;
      void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; gl_FragColor = vec4(uCol * (1.0 - r * 0.5), vA * uOn * 0.8); }`,
  }));
}

/**
 * Dust motes that only glow inside the headlamp cone (cheap faux god-rays: one Points draw, no extra passes).
 * update() recycles motes in a box around the camera; zero per-frame allocation.
 */
export class BeamDust {
  readonly points: THREE.Points;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  private seed: Float32Array;
  private pos: Float32Array;
  private n: number;
  private tint: THREE.Color;
  constructor(n: number, seed: () => number, tint = 0xc8b898) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.seed = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) this.seed[i] = seed();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.tint = new THREE.Color(tint);
    this.mat = material();
    this.mat.uniforms.uCol!.value = this.tint;
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  update(time: number, cam: THREE.Vector3, dir: THREE.Vector3, lampOn: boolean, viewportH: number) {
    const R = 7, n = this.n, p = this.pos, s = this.seed;
    for (let i = 0; i < n; i++) {
      const sx = s[i * 3]!, sy = s[i * 3 + 1]!, sz = s[i * 3 + 2]!;
      const wx = ((((sx * 2 * R + time * (0.04 + sy * 0.07) - cam.x) % (2 * R)) + 2 * R) % (2 * R)) - R;
      const wz = ((((sz * 2 * R + Math.sin(time * 0.3 + i) * 0.4 - cam.z) % (2 * R)) + 2 * R) % (2 * R)) - R;
      const wy = (((sy * 3.2 - time * 0.05 * (1 + sx)) % 3.2) + 3.2) % 3.2;
      p[i * 3] = cam.x + wx; p[i * 3 + 1] = wy; p[i * 3 + 2] = cam.z + wz;
    }
    this.geo.attributes.position!.needsUpdate = true;
    const u = this.mat.uniforms;
    (u.uCam!.value as THREE.Vector3).copy(cam);
    (u.uDir!.value as THREE.Vector3).copy(dir);
    u.uOn!.value = lampOn ? 1 : 0;
    u.uScale!.value = viewportH;
  }
  dispose() { this.geo.dispose(); this.points.removeFromParent(); }
}
