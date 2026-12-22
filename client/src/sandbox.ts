/**
 * Dev sandbox (client/sandbox.html): exercises generateLevel + buildFloorMesh + Renderer + Input + Prediction + audio +
 * avatars/viewmodel/entities. NOT part of the production bundle.
 *
 * URL params: floor, seed, tp=cellX,cellY,yaw  cam=x,z,yaw  at=spawn|exit|mirror  luc=0..100  demo=1  item=<itemId>  blur=0..1  mobile=1
 * Controls: click to lock mouse; WASD/Shift/C/F/E, 1-4 select hotbar item, LMB swing/fire, RMB hold reality-check,
 * [ ] change floor, - = lucidity, B blur, G spawn demo entities, T toggle watch.
 */
import * as THREE from "three";
import { planFloorStory, biomeForFloor, generateLevel, isWalkable, CELL_SIZE, renderAscii, hasFreightElevator, EYE_HEIGHT, EYE_HEIGHT_CROUCH, spawnWorldPos, type CharacterConfig, type EnemyId, type ItemView, type Level } from "@stratum/shared";
import { Renderer } from "./engine/renderer";
import { Input } from "./engine/input";
import { Prediction } from "./engine/prediction";
import { Interpolator } from "./engine/interpolation";
import { AudioEngine } from "./engine/audio";
import { buildFloorMesh, type FloorMesh } from "./world/meshBuilder";
import { Avatar, MirrorRig, ViewModel } from "./world/characterMesh";
import { EntityRenderer, type EntityView } from "./world/entityVisuals";
import { FeatureVisuals } from "./world/featureVisuals";
import { FloorStory } from "./world/floorStoryVisuals";
import { buildMusterRoom } from "./world/musterBoard";
import { RigVisuals } from "./world/rigVisuals";
import { EventRoomVisual } from "./world/eventRoomVisual";

const q = new URLSearchParams(location.search);
const canvas = document.getElementById("game") as HTMLCanvasElement;
const dbg = document.getElementById("dbg") as HTMLDivElement;
const renderer = new Renderer(canvas, { shadows: q.get("shadows") !== "0" ? undefined : false });
const scene = new THREE.Scene();
const camera = renderer.createCamera();
scene.add(camera);
const input = new Input({ element: canvas });
const audio = new AudioEngine();
audio.attachUnlock();

const myCfg: CharacterConfig = { bodyBuild: 1, headStyle: 1, hairStyle: 2, skinTone: "#b07a52", helmet: 1, lampTint: "#fff2cc", outerwear: 2, coatColor: "#6a5a3c", gloveStyle: 0, charm: 2, trait: "hauler" };
const mate1: CharacterConfig = { bodyBuild: 2, headStyle: 3, hairStyle: 4, skinTone: "#e0b090", helmet: 3, lampTint: "#d8f0ff", outerwear: 1, coatColor: "#8a3a2a", gloveStyle: 2, charm: 1, trait: "skeptic" };
const mate2: CharacterConfig = { bodyBuild: 0, headStyle: 2, hairStyle: 3, skinTone: "#6b4a32", helmet: 2, lampTint: "#ffd6a5", outerwear: 3, coatColor: "#4a5f6a", gloveStyle: 1, charm: 3, trait: "quiet_step" };

const entities = new EntityRenderer();
scene.add(entities.group); entities.setCamera(camera);
entities.setPlayerConfigs({ mate1, mate2 });
const view = new ViewModel(myCfg);
renderer.attachViewmodel(view.group);
view.setAspect(window.innerWidth / Math.max(1, window.innerHeight));
const mirrors = new MirrorRig(scene);
const selfAvatar = new Avatar(myCfg, { beam: false });
scene.add(selfAvatar.group);
mirrors.track(selfAvatar.group, { hideSource: true });
let mates: Avatar[] = [];

const HOTBAR = ["pickaxe", "rusty_revolver", "road_flare", "pocket_watch"];
let sel = 0;
let curItem: string | null = q.get("item") ?? HOTBAR[0]!;
view.setItem(curItem);
selfAvatar.setHeld(curItem);
input.setHotbar(HOTBAR.map((id) => ({ itemId: id, count: 1 })), 0);

let floorNo = Number(q.get("floor") ?? 1);
const seed = Number(q.get("seed") ?? 1);
let fm: FloorMesh | null = null;
let level: Level;
let pred: Prediction;
let yaw = 0, pitch = 0;
let demoOn = false;
let demoItems: ItemView[] = [];
const demoEnts: EntityView[] = [];

function load(f: number) {
  fm?.dispose();
  entities.sync([], [], 0);
  level = generateLevel(seed, f);
  entities.world = { level };
  const b = biomeForFloor(f);
  renderer.applyBiome(scene, b);
  audio.setBiome(b);
  fm = buildFloorMesh(level, b);
  scene.add(fm.group);
  const hall = buildMusterRoom(level, [1, 2, 3]);
  if (hall) fm.group.add(hall);
  fm.group.add(new RigVisuals(level, false).group);
  const ev = q.get("event"); // ?event=radio_room&ex=&ez= stands an event-room set piece there
  if (ev) scene.add(new EventRoomVisual({ kind: ev as "radio_room", x: Number(q.get("ex")), z: Number(q.get("ez")), done: false }).group);
  fm.group.add(new FeatureVisuals(level, b).group, new FloorStory(planFloorStory(level, b)).group);
  mirrors.setPlanes(fm.mirrors);
  floorNo = f;
  const sp = spawnWorldPos(level);
  pred = pred ? (pred.setLevel(level, sp[0], sp[2]), pred) : new Prediction(level, sp[0], sp[2]);
  yaw = 0; pitch = 0;
  camera.position.set(sp[0], EYE_HEIGHT, sp[2]);
  if (demoOn) setupDemo();
}
function place(x: number, z: number, yawv: number, pitchv = 0) { pred.reset(x, z); yaw = yawv; pitch = pitchv; }

function setupDemo() {
  demoOn = true;
  const [cx, , cz] = fm!.spawnPos;
  const archs: EnemyId[] = ["shadow_tall", "eye_cluster", "static_husk", "mimic", "whisperer", "grinning_man", "spiral_hound", "foreman"];
  demoEnts.length = 0;
  const only = q.get("ent");
  (only ? [only as EnemyId] : archs).forEach((a, i) => {
    const ang = only ? 0 : (-0.9 + (i / (archs.length - 1)) * 1.8);
    const r = only ? 1.5 : 2.6 + (i % 2) * 0.9;
    demoEnts.push({ id: `e${i}`, archetype: a, scope: ["shadow_tall", "eye_cluster", "whisperer"].includes(a) ? "private" : "shared", pos: [cx + Math.sin(ang) * r * 1.2, 0, cz - Math.cos(ang) * r], yaw: 0, disguise: "mate1", anim: q.get("anim") ?? undefined, alert: i === 0 ? 0.7 : 0 });
  });
  demoItems = [
    { id: "i0", itemId: "quartz_cluster", pos: [cx - 1.5, 0, cz + 1.5], kind: "loot" }, { id: "i1", itemId: "obsidian_eye", pos: [cx - 0.5, 0, cz + 1.8], kind: "loot" },
    { id: "i2", itemId: "mine_log", pos: [cx + 0.5, 0, cz + 1.6], kind: "loot" }, { id: "i3", itemId: "scrap_copper", pos: [cx + 1.5, 0, cz + 1.9], kind: "loot" },
    { id: "i4", itemId: "crate", pos: [cx + 2.5, 0, cz + 1.0], kind: "crate" }, { id: "i5", itemId: "crate", pos: [cx - 2.5, 0, cz + 1.0], kind: "crate", fake: true },
    { id: "i6", itemId: "road_flare", pos: [cx, 0, cz + 0.8], kind: "flare" }, { id: "i7", itemId: "pickaxe", pos: [cx + 0.9, 0, cz + 0.4], kind: "tool" },
    { id: "i8", itemId: "rusty_revolver", pos: [cx - 0.9, 0, cz + 0.4], kind: "tool" },
  ];
  mates.forEach((m) => m.dispose());
  mates = [new Avatar(mate1), new Avatar(mate2)];
  mates[0]!.setHeld("pickaxe");
  mates[1]!.setHeld("rusty_revolver");
  mates.forEach((m) => { scene.add(m.group); mirrors.track(m.group); });
}

if (q.get("bright")) scene.add(new THREE.AmbientLight(0xffffff, 2.5));
load(floorNo);
const tp = (q.get("tp") ?? "").split(",").map(Number);
if (tp.length >= 3 && !Number.isNaN(tp[0]!)) place((tp[0]! + 0.5) * 4, (tp[1]! + 0.5) * 4, tp[2]!);
const cam = (q.get("cam") ?? "").split(",").map(Number);
if (cam.length >= 3 && !Number.isNaN(cam[0]!)) place(cam[0]!, cam[1]!, cam[2]!);
if (q.get("at") === "exit") place(fm!.exitPos[0], fm!.exitPos[2] + 3, 0);
if (q.get("at") === "mirror") {
  const m = fm!.mirrors.find((p) => p.kind === "elevator");
  if (m) { const x = m.point[0] + m.normal[0] * 3.4, z = m.point[2] + m.normal[2] * 3.4; place(x, z, Math.atan2(m.normal[0], m.normal[2])); }
}
if (q.get("demo")) setupDemo();
renderer.setLucidity(Number(q.get("luc") ?? 100));
renderer.setBlur(Number(q.get("blur") ?? 0));
let luc = Number(q.get("luc") ?? 100);

function resize() { renderer.resize(window.innerWidth, window.innerHeight); camera.aspect = renderer.width / renderer.height; camera.updateProjectionMatrix(); view.setAspect(renderer.width / Math.max(1, renderer.height)); }
window.addEventListener("resize", resize); resize();
window.addEventListener("keydown", (e) => {
  if (e.code === "BracketRight") load(floorNo + 1);
  if (e.code === "BracketLeft") load(Math.max(1, floorNo - 1));
  if (e.code === "Minus") { luc = Math.max(0, luc - 10); renderer.setLucidity(luc); audio.setLucidity(luc); }
  if (e.code === "Equal") { luc = Math.min(100, luc + 10); renderer.setLucidity(luc); audio.setLucidity(luc); }
  if (e.code === "KeyB") renderer.setBlur(renderer.insanity > 5 ? 0 : 1);
  if (e.code === "KeyG") setupDemo();
  if (e.code === "KeyT") entities.setWatchActive(!(entities as unknown as { watch: boolean }).watch);
});

let last = performance.now();
let t = 0;
let speed = 0;
const lastPos = new THREE.Vector3();
let charge = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
  const s = input.poll();
  yaw += s.yawDelta; pitch = Math.max(-1.45, Math.min(1.45, pitch + s.pitchDelta));
  if (s.hotbar !== undefined) { sel = s.hotbar; curItem = HOTBAR[sel] ?? null; view.setItem(curItem); selfAvatar.setHeld(curItem); input.setHotbar(HOTBAR.map((id) => ({ itemId: id, count: 1 })), sel); }
  if (s.headlampToggled) audio.headlampClick(s.headlamp);
  renderer.lamp.setOn(s.headlamp);
  pred.apply({ move: s.move, yaw, pitch, headlamp: s.headlamp, crouch: s.crouch, sprint: s.sprint }, dt);
  const [px, pz] = pred.renderPos(dt);
  const eye = s.crouch ? EYE_HEIGHT_CROUCH : EYE_HEIGHT;
  camera.position.y += (eye - camera.position.y) * Math.min(1, dt * 12);
  camera.position.x = px; camera.position.z = pz;
  camera.rotation.set(pitch, yaw, 0);
  speed = Math.hypot(px - lastPos.x, pz - lastPos.z) / Math.max(dt, 1e-3); lastPos.set(px, 0, pz);
  const item = HOTBAR[sel]!;
  if (s.primary) {
    if (item === "pickaxe") { view.trigger("swing"); audio.weapon(item, "swing"); setTimeout(() => audio.weapon(item, "hit"), 180); }
    else if (item === "rusty_revolver") { view.trigger("fire"); audio.weapon(item, "fire"); renderer.flashScreen(0.25, "#ffd890"); }
    else { view.trigger("use"); audio.weapon(item, "use"); }
  }
  if (s.realityCheckPressed) { view.trigger("check"); audio.playFx("dust_pop"); }
  if (s.secondary) { view.trigger("use"); audio.weapon(item, "use"); }
  void charge;
  view.update(dt, { speed, sprint: s.sprint, crouch: s.crouch, yawDelta: s.yawDelta, pitchDelta: s.pitchDelta });
  input.setInteractPrompt(demoOn ? "Loot Quartz" : null);
  audio.setListener(camera.position, yaw); audio.update(dt); audio.moveUpdate(dt, speed, s.crouch, s.sprint);
  selfAvatar.update(dt, { pos: [px, 0, pz], yaw, pitch, headlamp: s.headlamp, crouch: s.crouch, state: "alive", hold: !!curItem });
  mates.forEach((m, i) => { const sp = fm!.spawnPos; m.update(dt, { pos: [sp[0] + (i ? 2.2 : -2.2), 0, sp[2] + 0.5 - (i ? 0.3 : 0)], yaw: i ? 0.8 : -0.8 + Math.PI, pitch: 0, headlamp: true, crouch: i === 1, state: "alive", distortion: i === 0 ? 0.7 : 0, hold: !!m.heldId }); });
  mirrors.update();
  fm!.update(dt, t, camera.position);
  entities.sync(demoOn ? demoEnts : [], demoOn ? demoItems : [], dt);
  renderer.render(scene, camera, dt);
  dbg.textContent = `floor ${floorNo} ${fm!.biome}  luc ${luc}  pos ${px.toFixed(1)},${pz.toFixed(1)}  ${JSON.stringify(renderer.info())} ${JSON.stringify(fm!.stats())}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// memory leak harness: swap floors 5x and compare renderer.info.memory
(window as any).__s = {
  ascii: () => renderAscii(level),
  load, camera, renderer, scene, entities, view, audio, input, interp: new Interpolator(),
  place,
  level: () => level,
  pick(px: number, py: number) { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1), camera); return rc.intersectObjects(scene.children, true).slice(0, 4).map((h) => { const chain: string[] = []; for (let o: THREE.Object3D | null = h.object; o; o = o.parent) chain.push(o.name || o.type); return { d: h.distance.toFixed(2), p: h.point.toArray().map((v) => v.toFixed(2)), chain: chain.join("<") }; }); },
  /** Test helper: stand at the start of the first straight open run of `cells` cells (4 m each) and face along it. Returns the unit view direction. */
  placeOnRun(cells: number) {
    const dirs: Array<[number, number, number]> = [[0, -1, 0], [-1, 0, Math.PI / 2], [0, 1, Math.PI], [1, 0, -Math.PI / 2]];
    for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) for (const [dx, dy, yw] of dirs) {
      let ok = true; for (let i = 0; i < cells && ok; i++) ok = isWalkable(level, cx + dx * i, cy + dy * i);
      if (ok) { place((cx + 0.5) * CELL_SIZE, (cy + 0.5) * CELL_SIZE, yw); camera.position.x = (cx + 0.5) * CELL_SIZE; camera.position.z = (cy + 0.5) * CELL_SIZE; return [dx, dy]; }
    }
    return null;
  },
  setDemoEnts: (e: EntityView[]) => { demoOn = true; demoEnts.length = 0; demoEnts.push(...e); },
  setDemoItems: (items: ItemView[]) => { demoOn = true; demoItems = items; },
  memory: () => ({ geometries: renderer.gl.info.memory.geometries, textures: renderer.gl.info.memory.textures }),
  async swapTest() {
    const base = [];
    for (let i = 0; i < 6; i++) { load(1 + (i % 4) * 2 - (i % 4 ? 1 : 0)); await new Promise((r) => setTimeout(r, 300)); base.push((window as any).__s.memory()); }
    return base;
  },
  hasFreight: hasFreightElevator,
  info: () => renderer.info(),
};
void Interpolator;
