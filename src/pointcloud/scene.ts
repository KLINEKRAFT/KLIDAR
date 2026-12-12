// The three.js scene for the 3D view. Loaded only when the 3D page opens.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { classGroup, LAYER_ORDER } from './colors';
import type { SceneApi, Slice } from './page';
import type { PointSet } from './types';
import { emptyGroup, fitDistance, viewOffset } from './framing';

const VERT = /* glsl */ `
attribute vec3 color;
attribute float layer;
uniform float uExag, uGap, uExplode, uSize, uSliceOn, uSliceAt, uSliceHalf;
varying vec3 vColor;
void main() {
  vec3 p = position;
  if (uSliceOn > 0.5 && abs(-p.z - uSliceAt) > uSliceHalf) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  p.y = p.y * uExag + layer * uGap * uExplode;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * 220.0 / -mv.z, 1.0, 6.0);
  vColor = color;
}`;
const FRAG = /* glsl */ `
varying vec3 vColor;
void main() { gl_FragColor = vec4(vColor, 1.0); }`;

/** A WebGL point-cloud view inside `host`, driven by the 3D page's controls. */
export async function createScene(host: HTMLElement): Promise<SceneApi> {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#0B0F14'));
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 5000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;

  const uniforms = {
    uExag: { value: 2 }, uGap: { value: 30 }, uExplode: { value: 0 }, uSize: { value: 1.6 },
    uSliceOn: { value: 0 }, uSliceAt: { value: 0 }, uSliceHalf: { value: 3 },
  };
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms });
  const geometry = new THREE.BufferGeometry();
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  const frames = new THREE.Group();
  scene.add(frames);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xd9e8ff, transparent: true, opacity: 0.35 });
  const markMat = new THREE.LineBasicMaterial({ color: 0xd9e8ff });
  let layerFloor: number[] = [];
  let zBase = 0, half = 75, relief = 10, explodeTarget = 0, inset = 0;
  // Exploded layers sit one data-height apart, plus a margin, whatever the exaggeration.
  const gapFor = () => relief * uniforms.uExag.value + Math.max(8, half * 0.15);
  const stackTop = () => relief * uniforms.uExag.value + gapFor() * Math.max(0, layerFloor.length - 1) * explodeTarget;

  /** Point the camera at the whole stack, keeping its direction unless a side view is asked for. */
  const frameView = (side = false) => {
    const top = stackTop();
    const target = new THREE.Vector3(0, top / 2, side ? -sliceAt : 0);
    // Fit the whole box (corners included) and the stack height into what the screen shows above the controls.
    const radius = Math.hypot(half * Math.SQRT2, top / 2);
    const dist = fitDistance(radius, camera.fov, host.clientWidth || 1, host.clientHeight || 1, inset);
    const dir = side ? new THREE.Vector3(0, 0.08, 1).normalize() : camera.position.clone().sub(controls.target).normalize();
    controls.target.copy(target);
    camera.position.copy(target.clone().add(dir.multiplyScalar(dist)));
  };
  let sliceAt = 0;

  const placeFrames = () => {
    emptyGroup(frames);
    const show = uniforms.uExplode.value > 0.01 ? layerFloor.map((f, i) => [f, i] as const).filter(([f]) => Number.isFinite(f)) : [[layerFloor[0] ?? 0, 0] as const];
    for (const [floor, i] of show) {
      const y = floor * uniforms.uExag.value + i * gapFor() * uniforms.uExplode.value;
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-half, y, -half), new THREE.Vector3(half, y, -half), new THREE.Vector3(half, y, half), new THREE.Vector3(-half, y, half),
      ]);
      frames.add(new THREE.LineLoop(g, lineMat));
    }
    // The spot the view was opened on (the map centre or the candidate): a post and a small ring on the ground.
    const floor = (layerFloor[0] ?? 0) * uniforms.uExag.value;
    const r = Math.max(2, half * 0.03);
    frames.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, floor, 0), new THREE.Vector3(0, stackTop() + r * 2, 0)]), markMat));
    const ring = Array.from({ length: 33 }, (_, k) => new THREE.Vector3(r * Math.cos((k / 32) * Math.PI * 2), floor + 0.2, r * Math.sin((k / 32) * Math.PI * 2)));
    frames.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), markMat));
  };

  const resize = () => {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / h;
    const o = viewOffset(w, h, inset);
    if (o) camera.setViewOffset(o.fullW, o.fullH, o.x, o.y, o.w, o.h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  let raf = 0;
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const e = uniforms.uExplode.value;
    if (Math.abs(e - explodeTarget) > 0.002) {
      uniforms.uExplode.value = e + (explodeTarget - e) * 0.15;
      uniforms.uGap.value = gapFor();
      placeFrames();
    }
    controls.update();
    renderer.render(scene, camera);
  };
  tick();

  return {
    setPoints(p: PointSet) {
      zBase = p.zMin;
      half = 0;
      const pos = new Float32Array(p.n * 3), layer = new Float32Array(p.n);
      const groupOf = new Uint8Array(p.n);
      const present = new Set<number>();
      for (let i = 0; i < p.n; i++) { groupOf[i] = LAYER_ORDER.indexOf(classGroup(p.cls[i])); present.add(groupOf[i]); }
      // Only the classes that are here get a layer, stacked without gaps.
      const slot = new Map([...present].sort((a, b) => a - b).map((g, k) => [g, k]));
      const floor = [...slot.keys()].map(() => Infinity);
      for (let i = 0; i < p.n; i++) {
        const up = p.z[i] - zBase;
        pos[i * 3] = p.x[i]; pos[i * 3 + 1] = up; pos[i * 3 + 2] = -p.y[i];
        const l = slot.get(groupOf[i])!;
        layer[i] = l;
        if (up < floor[l] && up > -50) floor[l] = up;
        half = Math.max(half, Math.abs(p.x[i]), Math.abs(p.y[i]));
      }
      layerFloor = floor.map((f) => (Number.isFinite(f) ? f : 0));
      geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geometry.setAttribute('layer', new THREE.BufferAttribute(layer, 1));
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.n * 3), 3));
      relief = Math.max(2, p.zMax - p.zMin);
      uniforms.uGap.value = gapFor();
      camera.position.set(half * 1.1, relief + half * 0.9, half * 1.6);
      controls.target.set(0, relief * 0.5, 0);
      frameView();
      placeFrames();
    },
    setColors(c: Float32Array) {
      const a = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (!a) return;
      a.copyArray(c);
      a.needsUpdate = true;
    },
    setExaggeration(v: number) { uniforms.uExag.value = v; uniforms.uGap.value = gapFor(); placeFrames(); },
    setSlice(s: Slice) {
      const turnedOn = s.on && uniforms.uSliceOn.value < 0.5;
      uniforms.uSliceOn.value = s.on ? 1 : 0; uniforms.uSliceAt.value = s.at; uniforms.uSliceHalf.value = s.width / 2;
      sliceAt = s.at;
      // A slice reads as a profile: turn side-on to it when it is switched on.
      if (turnedOn) frameView(true);
    },
    setInset(px: number) {
      if (Math.abs(px - inset) < 1) return;
      inset = px;
      resize();
      if (half) frameView();
    },
    setExploded(on: boolean) {
      if ((on ? 1 : 0) === explodeTarget) return;
      explodeTarget = on ? 1 : 0;
      frameView();
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      geometry.dispose();
      material.dispose();
      emptyGroup(frames);
      lineMat.dispose();
      markMat.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
