import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { clampLampDistance, FIXTURE_MIN_M, LAMP_KNEE, LAMP_MIN_M } from "./closeLight";

test("the lamp clamp applies to this three.js version, once", () => {
  assert.equal(clampLampDistance(), true);
  assert.equal(clampLampDistance(), true);
  assert.equal(THREE.ShaderChunk.lights_pars_begin.split(`max( lightDistance, ${LAMP_MIN_M.toFixed(1)} )`).length, 2);
  assert.equal(THREE.ShaderChunk.lights_pars_begin.split(`lampPeak - ${LAMP_KNEE.toFixed(1)}`).length, 2);
  assert.equal(THREE.ShaderChunk.lights_pars_begin.split(`max( lightDistance, ${FIXTURE_MIN_M.toFixed(1)} )`).length, 2);
  assert.equal(THREE.ShaderChunk.lights_fragment_begin.split("pow( saturate( dot( geometryNormal").length, 2);
  assert.equal(THREE.ShaderChunk.lights_fragment_begin.split("smoothstep( 2.0, ").length, 2, "the near fill is added once");
});
