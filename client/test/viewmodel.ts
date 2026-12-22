import * as THREE from "three";
import { Avatar, MirrorRig, ViewModel, viewmodelAspect, buildItemModel } from "../src/world/characterMesh";
import { ITEMS } from "@stratum/shared";

let fails = 0;
const check = (c: boolean, m: string) => { if (!c) { fails++; console.error("FAIL", m); } };

const a = viewmodelAspect(0.46), b = viewmodelAspect(1.78), c = viewmodelAspect(2.3), d = viewmodelAspect(NaN);
check(Math.abs(a.xK - 0.5) < 1e-9 && Math.abs(a.scaleK - 1.1) < 1e-9, "portrait 390x844: xK 0.5, scale 1.1");
check(b.xK === 1 && b.scaleK === 1 && b.lift === 0, "16:9 neutral");
check(Math.abs(c.lift - 0.075) < 1e-9 && Math.abs(c.xK - 1.4) < 1e-9, "landscape phone: hands lifted and spread clear of the hotbar");
check(Number.isFinite(d.xK), "NaN aspect safe");

const cfg = {} as never;
for (const id of [null, ...Object.keys(ITEMS)]) {
  const vm = new ViewModel(cfg);
  vm.setItem(id);
  for (const asp of [0.46, 1.78, 2.16]) {
    vm.setAspect(asp);
    for (const k of ["idle", "swing", "fire", "use", "charge", "check", "equip", "hurt", "dry"] as const) {
      if (k !== "idle") vm.trigger(k);
      for (let i = 0; i < 30; i++) vm.update(1 / 60, { lampOn: i % 2 === 0, speed: 3, sprint: i > 20 });
    }
  }
  vm.group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (!m) return;
    check(m.depthTest === true, `${id}: depthTest on`);
    if (!m.transparent) check(m.depthWrite === true, `${id}: opaque writes depth`);
    else { check(m.depthWrite === false, `${id}: transparent no depth write`); check(o.renderOrder >= 200, `${id}: transparent ordered after opaque`); }
    if (!m.transparent) check(o.renderOrder === 0, `${id}: opaque has no manual renderOrder`);
  });
  vm.dispose();
}
const m = buildItemModel("rivet_gun_plus", { overlay: true });
check(m.group.children.length > 4 && !!m.muzzle, "rivet_gun_plus has its own model");
m.dispose();
// overlay materials are unlit + vertexColors: a mesh without a baked colour attribute renders pure black (scrap_copper regression)
for (const id of Object.keys(ITEMS)) {
  const im = buildItemModel(id, { overlay: true });
  im.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mt = mesh.material as THREE.MeshBasicMaterial;
    if (mt.vertexColors) check(!!mesh.geometry.getAttribute("color"), `${id}: overlay mesh has baked vertex colours`);
  });
  im.dispose();
}
// Avatar.setHeld deduplicates, updates mirrorVer, and MirrorRig rebuilds reflected proxies on held-item switch
{
  const scene = new THREE.Scene();
  const av = new Avatar(cfg, { beam: false });
  scene.add(av.group);
  const rig = new MirrorRig(scene);
  rig.setPlanes([{ kind: "elevator", point: [0, 0, -2], normal: [0, 0, 1], region: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 } }]);
  rig.track(av.group, { hideSource: true });
  const countMeshes = (o: THREE.Object3D) => { let n = 0; o.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; }); return n; };
  rig.update();
  const baseMeshes = countMeshes(rig.root);
  av.setHeld("pickaxe");
  const ver1 = av.group.userData.mirrorVer as number;
  av.setHeld("pickaxe"); // no-op
  check(av.group.userData.mirrorVer === ver1 && av.heldId === "pickaxe", "Avatar.setHeld deduplicates identical id");
  rig.update();
  const pickMeshes = countMeshes(rig.root);
  check(pickMeshes > baseMeshes, "MirrorRig proxy gains held pickaxe meshes");
  av.setHeld("med_kit");
  rig.update();
  check(av.heldId === "med_kit" && av.group.userData.mirrorVer === ver1 + 1, "Avatar.setHeld switches item and bumps mirrorVer");
  av.setHeld(null);
  rig.update();
  check(countMeshes(rig.root) === baseMeshes && av.heldId === null, "MirrorRig proxy drops held item meshes on clear");
  rig.dispose(); av.dispose();
}
if (fails) { console.error(fails, "failures"); process.exit(1); }
console.log("viewmodel tests ok");
