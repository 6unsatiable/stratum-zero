/**
 * NEXT_WORK H.1: 10-floor-swap resource leak soak test.
 * Verifies that floor-scoped visual layers (EventRoomVisual, RigVisuals, TwoRoomsVisual, GuideCrumbs)
 * leave zero scene children and dispose every owned BufferGeometry and Material across 10 consecutive floor swaps.
 */
import assert from "node:assert/strict";
import * as THREE from "three";
import { generateLevel } from "@stratum/shared";

// Minimal headless canvas + ImageData stub so procedural prop textures can be constructed in Node
if (typeof globalThis.ImageData === "undefined") {
  (globalThis as unknown as { ImageData: unknown }).ImageData = class {
    readonly data: Uint8ClampedArray;
    constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); }
  };
}
if (typeof globalThis.document === "undefined") {
  const noop = () => {};
  const ctx2d = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "", textBaseline: "", globalAlpha: 1,
    imageSmoothingEnabled: false,
    fillRect: noop, clearRect: noop, strokeRect: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    arc: noop, fill: noop, stroke: noop, save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
    fillText: noop, strokeText: noop, drawImage: noop, setLineDash: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: noop,
  };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => {
      if (tag === "canvas") return { width: 64, height: 64, getContext: () => ctx2d };
      return { style: {}, classList: { add: noop, remove: noop, toggle: noop }, remove: noop, replaceChildren: noop };
    },
    body: { appendChild: noop },
    querySelector: () => null,
  };
}

import { EventRoomVisual } from "../src/world/eventRoomVisual";
import { RigVisuals } from "../src/world/rigVisuals";
import { TwoRoomsVisual } from "../src/world/twoRoomsVisual";
import { GuideCrumbs } from "../src/world/guideCrumbs";
import { installAtmosphere, isLastLampActive, resetAtmosphere } from "../src/fx/atmosphere";
import { getLastStandScars, installFeedback, resetLastStandScars } from "../src/fx/feedback";
import { dispatchFx } from "../src/fx/registry";

// Spy on BufferGeometry.prototype.dispose and Material.prototype.dispose
let geoDisposes = 0;
let matDisposes = 0;
const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
const origMatDispose = THREE.Material.prototype.dispose;
THREE.BufferGeometry.prototype.dispose = function () { geoDisposes++; return origGeoDispose.call(this); };
THREE.Material.prototype.dispose = function () { matDisposes++; return origMatDispose.call(this); };

const scene = new THREE.Scene();
const KINDS = ["collapsed_cart", "sealed_vault", "radio_room"] as const;

try {
  for (let floor = 1; floor <= 10; floor++) {
    const level = generateLevel(424242 + floor * 17, floor);
    const ev = new EventRoomVisual({ kind: KINDS[floor % 3]!, x: 12, z: 16, done: false });
    const rigs = new RigVisuals(level, floor >= 9);
    const tr = new TwoRoomsVisual();
    const crumbs = new GuideCrumbs(scene);

    scene.add(ev.group, rigs.group, tr.group);
    tr.sync([{ id: `tr_${floor}`, pos: [20, 0, 20], facade: "collapsed_tunnel" }], 0);
    for (let k = 0; k < 5; k++) { ev.update(0.05); tr.update(0.05); }
    crumbs.set([[1, 1], [2, 2], [3, 3]]);

    assert.ok(scene.children.length >= 4, `floor ${floor} mounted visual groups`);

    // Simulate floor swap disposal
    ev.dispose();
    rigs.dispose();
    tr.dispose();
    crumbs.dispose();

    assert.equal(scene.children.length, 0, `floor ${floor} left zero scene children after dispose`);
    assert.equal(tr.group.children.length, 0, `floor ${floor} TwoRoomsVisual cleared`);
  }

  assert.ok(geoDisposes >= 10 * 10, `expected >= 100 geometry disposes over 10 floor swaps, got ${geoDisposes}`);
  assert.ok(matDisposes >= 10 * 10, `expected >= 100 material disposes over 10 floor swaps, got ${matDisposes}`);

  // Regression: resetAtmosphere clears last_lamp state and resetLastStandScars clears HUD scar count
  installAtmosphere();
  installFeedback();
  const noop = () => {};
  const env: any = {
    renderer: { lamp: { blackout: noop, flicker: noop }, flashScreen: noop },
    audio: { setMusicState: noop, setMuffle: noop, heartbeat: noop, playFx: noop },
    hud: { flash: noop, notice: noop },
    trauma: noop,
  };
  dispatchFx({ t: "fx", kind: "last_lamp", value: 15_000 } as any, env, 0);
  assert.equal(isLastLampActive(), true, "last_lamp sets active state");
  resetAtmosphere();
  assert.equal(isLastLampActive(), false, "resetAtmosphere clears active last_lamp state");

  dispatchFx({ t: "fx", kind: "revive", text: "last_stand", pos: [0, 1, 0] } as any, env, 0);
  assert.equal(getLastStandScars(), 1, "last_stand increments scar count");
  resetLastStandScars();
  assert.equal(getLastStandScars(), 0, "resetLastStandScars clears scar count");

  console.log(`floorSwapSoak ok (10 swaps: ${geoDisposes} geos, ${matDisposes} mats disposed, 0 scene nodes leaked)`);
} finally {
  THREE.BufferGeometry.prototype.dispose = origGeoDispose;
  THREE.Material.prototype.dispose = origMatDispose;
}
