/**
 * Keeps things dark and detailed at arm's length under the headlamp.
 *  - the lamp (the only spot light) stops getting brighter inside LAMP_MIN_M, and very strong light rolls off above LAMP_KNEE,
 *    so walls, props and teammates keep their texture up close instead of clipping to a flat disc;
 *  - monsters take a capped amount of light and darken as their faces turn away, so they keep their own tones
 *    while its eyes and self-lit parts keep their full punch.
 */
import * as THREE from "three";

export const LAMP_MIN_M = 3;
/** Irradiance where the lamp starts to roll off (about 7 m away); it approaches twice this and never passes it. */
export const LAMP_KNEE = 13;
/** Fixtures (lanterns, tubes) stop getting brighter inside this, so rock and pipes beside one do not burn out to flat blobs. */
export const FIXTURE_MIN_M = 1.6;
const AMBIENT = "vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );";
/** Averages about 1 over a scene, so the darkness level stays where it was tuned. */
const FILL_SHADE = "irradiance *= 0.3 + 1.1 * pow( saturate( dot( geometryNormal, geometryViewDir ) ), 1.5 );";
/**
 * A short-range fill that travels with the eye, so the walls, doors, loot and teammates beside the beam keep a shape instead of
 * going flat black. It dies out by NEAR_FILL_FAR_M, so the far dark is untouched; monsters are capped by DIM_ENEMY_GLSL.
 */
export const NEAR_FILL = { phone: 2.6, desktop: 0.7 };
export const NEAR_FILL_FAR_M = 11;
const nearFillGlsl = (k: number) => `irradiance += mix( vec3( 1.0 ), min( ambientLightColor / max( dot( ambientLightColor, vec3( 0.333 ) ), 0.0001 ), vec3( 1.3 ) ), 0.6 ) * ${k.toFixed(3)} * ( 1.0 - smoothstep( 2.0, ${NEAR_FILL_FAR_M.toFixed(1)}, length( vViewPosition ) ) ) * ( 0.25 + 0.75 * pow( saturate( dot( geometryViewDir, geometryNormal ) ), 1.5 ) );`;
const POINT = "getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay )";

const KNEE_GLSL = `
		{
			float lampPeak = max( max( light.color.r, light.color.g ), light.color.b );
			float lampOver = max( lampPeak - ${LAMP_KNEE.toFixed(1)}, 0.0 );
			if ( lampOver > 0.0 ) light.color *= ( ${LAMP_KNEE.toFixed(1)} + lampOver / ( 1.0 + lampOver / ${LAMP_KNEE.toFixed(1)} ) ) / lampPeak;
		}`;

const SPOT = "getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay )";

/** Call once, before the first shader compiles. Returns false if three.js changed the chunk (covered by a test). */
export function clampLampDistance(nearFill = NEAR_FILL.desktop): boolean {
  // flat fill light leaves rock outside the beam as grey cut-outs: shade it by how squarely each face meets the eye
  if (!THREE.ShaderChunk.lights_fragment_begin.includes(FILL_SHADE))
    THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(AMBIENT, `${AMBIENT}\n\t${FILL_SHADE}\n\t${nearFillGlsl(nearFill)}`);
  if (THREE.ShaderChunk.lights_pars_begin.includes(POINT))
    THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(POINT, POINT.replace("lightDistance,", `max( lightDistance, ${FIXTURE_MIN_M.toFixed(1)} ),`));
  const chunk = THREE.ShaderChunk.lights_pars_begin;
  if (!chunk.includes(SPOT)) return chunk.includes("max( lightDistance");
  const clamped = chunk.replace(SPOT, SPOT.replace("lightDistance,", `max( lightDistance, ${LAMP_MIN_M.toFixed(1)} ),`));
  // the roll-off goes right after the spot light's attenuation statement
  const at = clamped.indexOf(";", clamped.indexOf(`max( lightDistance, ${LAMP_MIN_M.toFixed(1)} )`));
  THREE.ShaderChunk.lights_pars_begin = clamped.slice(0, at + 1) + KNEE_GLSL + clamped.slice(at + 1);
  return true;
}

/**
 * GLSL: cap how much light an enemy takes (not how bright the pixel ends up), so the model's own value steps survive at any
 * range: black stays black, pale stops at a dim tone, and faces that turn away fall off. Insert before <opaque_fragment>.
 */
export const DIM_ENEMY_GLSL = `{
  vec3 refl = max(outgoingLight - totalEmissiveRadiance, vec3(0.0));
  float taken = dot(refl, vec3(0.333)) / max(dot(diffuseColor.rgb, vec3(0.333)), 0.004);
  float facing = abs(dot(normalize(vViewPosition), normal));
  refl *= (0.2 + 0.8 * facing * facing) / (1.0 + taken / 0.36);
  // the cap alone levels every surface to one value: a fixed key from over the shoulder gives the body volume again
  refl *= 0.5 + 0.85 * max(dot(normal, normalize(vec3(-0.45, 0.65, 0.6))), 0.0);
  // within a few metres of a lit lamp the outline catches the light, so a black body still reads against a black wall
  float nearLit = (1.0 - smoothstep(4.0, 9.0, length(vViewPosition))) * smoothstep(0.0, 0.08, taken);
  refl += nearLit * (vec3(0.16, 0.17, 0.20) * pow(1.0 - facing, 2.0) * (1.0 - smoothstep(0.04, 0.22, dot(diffuseColor.rgb, vec3(0.333)))) + diffuseColor.rgb * 0.07);
  outgoingLight = refl + totalEmissiveRadiance;
}`;

/**
 * Flat-coloured props (breaker panel, stalls, doors) have no dark texture to absorb the lamp and saturate to a blank white
 * slab: cap the light they take, so their own colour and parts still read.
 */
export function capPropLight<T extends THREE.Material>(material: T, cap = 2.5): T {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `{
  vec3 refl = max(outgoingLight - totalEmissiveRadiance, vec3(0.0));
  float taken = dot(refl, vec3(0.333)) / max(dot(diffuseColor.rgb, vec3(0.333)), 0.004);
  outgoingLight = refl / (1.0 + taken / ${cap.toFixed(1)}) + totalEmissiveRadiance;
}
#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `propcap${cap}`;
  return material;
}
