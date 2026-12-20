# STRATUM ZERO - Monster 3D Modelling Brief

Self-contained brief for a Blender / 3D agent. You do not need our code. Reference images are in `ref/` (one contact sheet per monster, plus `ref/_overview_scale.jpg`). All numbers below were read from our source (v0.10.2); where a value is a design choice for the 3D pipeline it is marked **(spec)**.

## 1. Game context

- STRATUM ZERO is a browser co-op (1-4 players) horror roguelike: a mining crew descends a 12-floor shaft and extracts loot. Protagonist: Wren. Desktop and phone.
- Look: first person, rendered to a **640 px wide low-res target**, then one fullscreen **4x4 Bayer-style dither + posterise** pass with a **5-stop biome colour ramp** (luminance preserved). Today monsters are hand-drawn ink/charcoal billboards (cream-on-dark, hatching, jittery 4-8 fps stepped animation). The 3D versions must keep that grim, scratchy, high-contrast look: flat/low-poly, strong silhouette, no fine surface detail (it is dithered away).
- Biome ramps (dark to light): timber_shafts `#0a0604 #2e1c0e #6b4422 #b0793a #f0cf8c` (amber); seepage `#020a0b #0a2a2e #1c5e5a #4aa08c #b8f0d8` (teal); sub_basalt `#06070b #1a2030 #3a4a6a #7488ae #d0d8f0` (cold blue); scribble_core `#050505 #1c1c1c #4a4a4a #9a9a9a #f0efe8` (graphite); deep floors 7-12 shift to bone, plum `#231528..#e8d8f0`, rust, phosphor, amber void, and stark paper-and-ink. Monster sprite base ink colours: INK `#0b0b0d`, CHAR `#242427`, GREY `#58585e`, LGREY `#8d8d92`, CHALK `#ece9dd`. Because of the ramp, design in **value (light/dark), not hue**; our shader recolours.
- Mobile performance rules: draw calls < 400 total, one low-res target, no SSAO/bloom/SSR/normal maps, dispose on floor swap. Monsters must be cheap (section 4).
- Horror tone: unreliable perception. Some monsters are **hallucinations seen by only one player** (Shadow Person, Eye Cluster, Whisperer). Real ones are shared. Hallucinations must look slightly "off" (dry, a little desaturated, more flicker and thinness) but never so that players can read real vs fake at a glance; the in-game Reality Check is the skill.
- Tone bible (docs/SOUL_PLAN.md): doubt is about the WORLD not self-hatred; no stigma. **Monsters are never metaphors for mental illness or real conditions**: no "crazy/psycho/asylum patient" imagery, no straitjackets, no mocking of perception or disability, no disfigurement-as-villain tropes, no self-harm imagery. Threats are mine-and-industrial horror: wire, rust, chalk, timber, ash, ink, lamplight. Warmth means safety; cold means wrong. Fear is real but fair: every lethal attack has a readable tell.
- Orientation (engine fact): yaw 0 looks toward **-Z**; forward = (-sin yaw, -cos yaw). So models face **-Z**, +Y up, 1 unit = 1 m.

## 2. Monsters

Scale note: today's sprites are planes of size (w x h m) that stand on the floor. "Hit radius" is the server collision radius (m). Build the 3D model to roughly fill the sprite size, and keep the hit radius as the footprint (radius x 2 = body width at feet).

Timing reference (client, ms): tell wind-up per monster is server-driven: husk 650, grinner 750, mimic 450, hound 260 (shared `WINDUP_MS`); melee wind-ups in AI: husk 450, mimic 300 (disguise strike 350), grinner 500, hound 160, shadow lunge ~400, foreman burst 1500. Default phase lengths if none sent: tell 520 (hound 260, foreman 700), strike 200 (windows: 0-80 lunge, 80-200 recover), stagger 450, howl 1200, emerge 900, drop 350, retreat 1400, jolt 350, peek 1800. Hit flash 90 ms white, hit lean 180 ms. Death ghost: 900 ms (apex 2000 ms). Strike lands only within a 70 degree half-angle cone of the monster's facing. Flinch (stagger) 110-180 ms from heavy hits.

Pose language already used by the 2D layer (keep it in 3D): TELL = silhouette change (husk rears: height x0.82 width x1.14, lean back; hound coils: height x0.66 width x1.22; grinner splits wide: x0.9 / x1.2; mimic flattens: x0.7 / x1.28; shadow stretches taller: x1.1 / x0.86; foreman x0.92 / x1.1) + red wash + glow + 40 Hz tremble. STRIKE = 80 ms lunge (taller x1.28, narrower, toward camera 0.45 m) then 120 ms recover. STAGGER = rapid roll shake decaying over the phase. DEATH = collapse to 15% height, roll 0.5 rad, fade (stipple dissolve).

### 2.1 Husk (`static_husk`, "Static Husk")
- Role: the standard shared hunter; shuffles toward the last known player, winds up, swipes. 90 hp, 22 dmg, speed 2.6 m/s (walk), melee reach radius+0.9. Strike takes 3 lucidity.
- Behaviour: patrol/investigate noise, chase (hunch-walk), melee with 450 ms wind-up, 1800 ms cooldown. Slag/howler/lampwise mutations modify it.
- Scale: sprite 1.4 w x 2.4 h m; hit radius 0.55. Height 2.4 m, thin (human-ish, gaunt).
- Silhouette: tall emaciated humanoid, bare ribcage with 7 rib arcs, long arms hanging to the knees with 4 clawed fingers, skull head with two black sockets, wrapped in 4 loops of **barbed wire** with chalk-white barbs; 12 short jittering spikes sprout around the body (they make the edge "buzz").
- Palette: ink `#0b0b0d` body, ribs `#8d8d92`, wire `#8d8d92`, barbs `#ece9dd`, sockets `#000`; eyes are two white glints at ~83% height (lit by lamp).
- Key features: ribs, barbed wire spiral, jittering spikes, hollow sockets, hunched lean (sway +-4 px of 128).
- Animations (2D today): idle (breathe 1.2% sy), walk (hop bob 0.028 m, roll 0.022 rad at 5.2 Hz), stalk (sy 0.86, slow), tell, strike, stagger, howl (head thrown back sy 1.15, 1200 ms, howler), death, emerge.
- Sound: gated crushed static, square sub 52-62 Hz; 0.8 s idle, 1.2 s alert.
- Tells (3 / 12 / 20 m): at 3 m ribs and wire detail readable; at 12 m must still read as "tall thin barbed figure"; at 20 m just a tall black stick-man with two glints. The rear-up wind-up (height drop, width rise) is THE attack cue; it must be visible at 12 m.
- Variants: slag (floor 4+) = ember seams (orange glow cracks, tint x(1,0.75,0.6), glow+0.4), slightly squatter and heavier; howler = head thrown back, mouth open, 1.05x taller during howl; lampwise = eyes never blink, 1.15x eyes. Elite (el 1): x1.15 size, red eyes `#ff3a2a`, floor chalk mark. **Apex "Matron Static"** (el 2): x1.4 size (3.4 m tall, hit radius 0.77), red eyes `#ff2010`, glow+0.6, muts slag+howler+lampwise, 4x hp. Matron gets a separate model (budget 4000 tris), same wire-skeleton language but crowned with extra wire and a visible ember seam.
- Must NOT change: tall bipedal silhouette with long dangling arms, rear-up wind-up, barbed wire, skeleton chest. Players identify a husk by this.
- Design opportunities: (1) wire that visibly tightens/vibrates in the tell; (2) static-flicker: head slightly out-of-phase with torso at idle (1-frame offset); (3) rib cage glows from inside at low light for 20 m readability.
- Ref: `ref/static_husk.jpg` (idle/tell/strike/stagger/elite/apex).

### 2.2 Mimic (`mimic`)
- Role: ambush predator. Disguised as a teammate (wears a player's avatar, "disguise" = player id) it walks with the squad until someone checks or it strikes; then it breaks disguise into a **spider** form. 75 hp, 28 dmg, speed 4.0 (x0.75 when within 8 m), melee reach radius+1.0, windups 300-450 ms. Hits cost 4-5 lucidity.
- Scale: sprite 1.5 w x 1.1 h m (spider form); hit radius 0.45. Disguise form uses the human avatar (~1.7 m, see `occupantVisual`/avatar parts; **not part of this deliverable**, reuse our player rig). Deliver the spider as `monster_mimic.glb`; deliver a small "wrongness" kit for the disguise (see opportunities).
- Silhouette (spider): low body ellipse 36x26 px, smaller head, **8 long jointed legs** each knee up high then foot spread wide; 6 white eyes in a 3x2 grid; 2 chalk fang strokes; hatched abdomen.
- Palette: ink `#0b0b0d` body, leg highlight `#58585e`, hatching `#8d8d92`, eyes `#ffffff`, fangs `#ece9dd`.
- Animations: spider (skitter: legs bob 1.4 rad/f), walk, stalk (sy 0.8), tell (flatten, sy 0.7 sx 1.28, 450 ms), strike (lunge), ceiling (flipped vertical, hanging, bob 0.05 m), drop (350 ms fall, sy 1.3), stagger, death, retreat.
- Sound: reverse-reverb fake speech, 3-5 syllables at pitch 105-160 Hz swelling into a hard cut. Fluent mutation speaks in squad voices.
- Tells: at 20 m the disguise should be indistinguishable from a teammate (this is the point); the break-out is a 450 ms flatten + legs splaying. Spider must read at 12 m as "wide low scuttler with 8 legs".
- Variants: patient (floor 4+) = silent, almost no sway, greenish haze, strikes only isolated targets; ceilingborn (6+) crawls on ceiling and drops 350 ms before strike (needs ceiling pose + drop pose); fluent (7+) faint green tint. Elite/apex: x1.15 size, red eyes.
- Must NOT change: 8-leg low wide spider silhouette; that it can mimic a player; ceiling hang pose.
- Design opportunities: (1) disguise has one human tell, e.g. joints bending a few degrees wrong, head tilt that lags; (2) legs fold out of the avatar's back/sides on break (emerge-like 300 ms); (3) one slightly too-long leg.
- Ref: `ref/mimic.jpg` shows idle (the disguise avatar, which is a generic player figure), spider, ceiling, tell, strike, stagger. In the current renderer the disguised form has NO tell/strike/stagger art (tiles 3-6 are just the avatar), so use the spider tile and the pose numbers above.

### 2.3 Grinner (`grinning_man`, "Grinning Man")
- Role: stalker that walks up to you; strongest melee. 110 hp, 30 dmg, speed 3.4 (x1.5 rush), reach radius+1.0, 500 ms wind-up, 2000 ms cooldown, 8 lucidity. Retreats (x1.35 speed) from a lamp scare.
- Scale: sprite 1.4 w x 2.1 h m; hit radius 0.5.
- Silhouette: a hunched tall tapering black **coat** (fall from 52 to 248 px, ragged zig-zag hem), small head under a flat **brimmed hat**, and a big **chalk-white face at waist height** (35x30 px) with two black eyes, slashed angry brows, and a huge curved grin with 11 vertical teeth. The face is the signature: it floats at belly level while the real head is small and dark above.
- Palette: coat `#0b0b0d` with hatch `#58585e` rips `#8d8d92`; face `#ece9dd`; features `#0b0b0d`.
- Animations: idle (sway 3 px), walk (stalk rz 0.045, glow), stare, grin (face glow pulse), rush, tell (splits wide), strike, stagger, retreat, peek (half-body from behind walls, alpha 0.6), death.
- Sound: two-tone hum (165 Hz + 233 Hz) with 5.2 Hz vibrato; six-chuckle burst on attack.
- Tells: the belly-face must be visible at 12 m as a pale disc; its grin widening is the wind-up cue (750 ms server windup). At 20 m only the white disc under a dark hat.
- Variants: hollow (floor 4+) = **frozen while any player looks at it, x1.35 speed when unwatched** (needs a hard-freeze mid-step pose; eyes dim x0.25); lampwise (6+) = no flinch, eyes never blink. Elite/apex colour as above.
- Must NOT change: coat + hat + belly face silhouette, no visible legs below the hem (it glides).
- Design opportunities: (1) face slightly rotates between frames when unobserved (a 'smile track'); (2) hem slows to a stop one beat after the body when frozen (hollow); (3) teeth count wrong (always 11 or 13, never 12).
- Ref: `ref/grinning_man.jpg`.

### 2.4 Crawler / Spiral Hound (`spiral_hound`)
- Role: fast pack hunter; pounces. 45 hp, 14 dmg, speed 5.4 m/s (fastest; skitters away at low state), reach radius+0.8, windup **160-260 ms** (very short), 1100 ms cooldown, 2 lucidity. Flanker = pair splits; sniffer = nose-down; ashen = grey/fast, 2 s growl.
- Scale: sprite 1.8 w x 1.2 h m; hit radius 0.4. Four-legged, shoulder height ~0.7 m.
- Silhouette: a **coiled knotted wire spiral** body (concentric elliptical rings alternating ink and grey), 4 spidery legs (two per side, bent knee up), small head with a chalk jaw line and one white eye on the right (faces +x in the 2D art; the 3D model faces -Z), plus 5 stray wire whiskers.
- Palette: ink `#0b0b0d`, wire `#58585e`, leg highlights `#8d8d92`, jaw `#ece9dd`, eye `#ffffff`.
- Animations: walk/skitter (hop 0.018 m at 9 Hz), stalk (sy 0.72), sniff (nose down, rz 0.06-0.1), tell (coil, sy 0.66), strike (lunge toward camera), stagger, howl (howler), flee, death.
- Sound: accelerating claw skitter (12 or 22 ticks, 3-6.5 kHz clicks) plus a 28 Hz amplitude-modulated growl when alert.
- Tells: the 2 s growl is the main audio tell for ashen/sniffer; visual coil (height x0.66) must be readable even though it lasts only 260 ms. Ear/hackle spike up is a useful extra.
- Variants: flanker: blue-ish tint, x1.05 speed; sniffer: nose-down gait; ashen: grey `x0.55`, smoke trail, thinner (x0.96 width), hp x0.8; Elite x1.15. **Apex "Alpha Spiral"** x1.4 (1.7 m long, hit radius 0.56), red eyes, 3x hp, with **2 pups** (ordinary hounds that follow it; reuse `monster_spiral_hound.glb` at normal scale).
- Must NOT change: low, long, many-legged wire-coil shape; short ground profile (< 1 m tall).
- Design opportunities: (1) wire body slightly unspools behind it at speed (trailing strand); (2) head on a too-long neck for the tell; (3) pack-sync: pups mirror the Alpha's idle with 150 ms delay.
- Ref: `ref/spiral_hound.jpg` (includes elite and apex).

### 2.5 Shadow Person (`shadow_tall`) - HALLUCINATION
- Role: private (one player only) or, rarely, shared and real (60 hp, 20 dmg, speed 1.8, lunge speed up to ~5). Stares from a distance; if the player stares back with the lamp on, "anger" builds; then it lunges. Gaunt mutation (floor 5+): hp x0.7, dmg x1.3, speed x1.25, hunts lamp-lit/standing players. Strike reach radius+0.9, lunge dmg 20, lucidity drain.
- Scale: sprite 1.1 w x 2.7 h m; hit radius 0.45. The tallest thin figure.
- Silhouette: a column of pure black, wider at shoulders tapering to two thin legs, oval head (no features) with **two small white eyes**, very long arms reaching almost to the floor ending in 5 long finger strokes; slow swaying (sway 5 px).
- Palette: `#0b0b0d` solid, hatch `#58585e` at 45% alpha, outline `#242427`, left edge highlight `#8d8d92`, eyes `#ffffff` (with a 22% soft halo).
- Animations: idle (sway 5 fps, slow), walk (stalk), stare, peek (alpha 0.6), tell (stretch taller x1.1, narrower x0.86), strike (lunge), retreat (fade alpha, sy 0.6), stagger, death.
- Sound: low groan 48-58 Hz sawtooth through a sliding formant, 1.8 s (2.2 alert).
- Tells: the eyes are the key; they must read at 20 m as two white dots. Taller stretch is the wind-up.
- Variants: gaunt = x0.8 width x1.08 height (thinner, even taller). Hallucination material rule applies (section 5).
- Must NOT change: featureless black body, two eyes, absurdly long arms, 2.7 m height.
- Design opportunities: (1) edge "static" - 1-2 vertices jitter per frame; (2) arms 10% longer in the tell; (3) head tilts to follow the player a beat late.
- Ref: `ref/shadow_tall.jpg`.

### 2.6 Eye Cluster / Wall Watcher (`eye_cluster`) - HALLUCINATION
- Role: stationary private mass on a wall; drains lucidity while it has line of sight (no damage, hp 0, speed 0). Lives 26-42 s. Anim "stare" only.
- Scale: sprite 2.0 x 2.0 m, check radius 1.5 m. It is a wall decal-like volume, 0.4 m deep.
- Silhouette: a 9-blob dark mass (ink at 92% alpha) filled with **15 white almond eyes** of 6-16 px (sized randomly), some blinking (12% per frame, a chalk line), each with an ink iris and highlight, brow strokes, plus 8 grey wire strands across.
- Palette: blob `#0a0a0c`, hatch `#58585e`, eye white `#ece9dc`, pupil `#08080a`, brow `#8d8d92`.
- Animations: stare (idle drift), blink (random eye), peek none. No locomotion. Death/dissolve = chalk dust.
- Sound: wire scrape with 7-13 Hz wobble at 900-1300 Hz rising, plus wet blinks.
- Tells: eyes should track the player slightly (we cannot; use a few eyes whose pupils offset). Readable as "a wall full of eyes" at 20 m.
- Design opportunities: (1) pupils follow camera in shader (one uniform); (2) eyes open one by one (emerge 900 ms); (3) one eye is human-sized and lashless.
- Ref: `ref/eye_cluster.jpg`.

### 2.7 Whisperer (`whisperer`) - HALLUCINATION
- Role: invisible except chalk scratches on walls/floors; keep moving or it locks on and ambushes. hp 0, speed 0. Lock-on telegraph also creeps ink in from screen edges.
- Scale: sprite 0.5 x 0.5 m, check radius 2.2, hit radius 0.3. It is a **mark**, not a body.
- Silhouette: three variants cycled per frame: four tally strokes with a strike-through, an X, or a scatter of 7 random chalk lines. White chalk on whatever surface.
- Palette: `#ece9dd` strokes 1.6-3 px on transparent.
- Animations: frame cycle only; fades in when the player stands still. There is no body to rig: deliver **three small chalk decal meshes** (quads or thin boxes with a chalk-line texture), named `mark_tally`, `mark_x`, `mark_scatter`, in `monster_whisperer.glb`, ~12 tris each. Optional: a very faint tall wisp silhouette (optional, 500 tris, off by default) that appears only on lock-on.
- Sound: 6-10 chalk scratch bursts 3.5-6.5 kHz plus hissed syllables.
- Ref: `ref/whisperer.jpg` - the sprite is tiny; the 3 m capture shows only a faint mark. Treat the numbers above as the reference.

### 2.8 Foreman (`foreman`)
- Role: the persistent predator (roar starts a ramp). hp invulnerable (Infinity; can be staggered up to 1200 ms), dmg 45, base speed 3.4 ramping to 5.0 over 90 s (always below sprint minus 0.3), LOS burst 6.2 m/s for 1.5 s (range 10, cooldown 6 s). Sniffs 12 s then tracks by flood distance; loses target after 7 s. Roar causes a 1500 ms blackout.
- Scale: sprite 1.9 w x 3.4 h m; hit radius 0.7. Heaviest and tallest.
- Silhouette: massive hunched trapezoid torso, small helmeted head with a **blinding amber searchlight face** (radial glow `#fffbe8` to `#ffd070` to transparent orange, with 10 radiating light strokes), thick 12 px arms, and a **chain dragged from the right hand** along the floor (9 links, `#8d8d92`).
- Palette: body `#0b0b0d`, hatch `#58585e`, helmet rim line `#8d8d92`, light `#fffbe8 #ffd070 #ffe9b0`, chain `#8d8d92`.
- Animations: roar (howl pose), walk (hunch bob), tell (x0.92 / x1.1, 700 ms), strike, burst-run, stagger (cap 1200 ms), sniff.
- Sound: chain drag (11 links, 300-900 Hz scrape and 1.8-4.2 kHz clinks) and a roar.
- Tells: the amber face is visible through fog at 20+ m and is also the safety read (a warm light that is NOT safe). Chain clank is the audio cue. The 3D model must keep a **self-lit amber head**; do not bake shadow on it.
- Must NOT change: 3.4 m scale, amber face, dragged chain.
- Design opportunities: (1) light beam cone from the face (a flat additive quad, not a real light); (2) chain with 12 physically-slack links animated by 2 bones; (3) helmet cracked so light leaks in a pattern.
- Ref: `ref/foreman.jpg`.

### 2.9 Occupant (`occupant`)
- Role: shared one-shot **jump scare** folded inside a den (locker/vent). Real but cannot reduce HP: it drains lucidity 8 (Soft: 4), slows 35% for 0.9 s, then retreats. Always preceded by a 3-6 s audible tell. hp 1e9 (invulnerable), speed 6.5. Never appears floor 12 or with apex floors; Scares=Off disables it entirely.
- Scale: sprite 1.5 x 2.6 m (unfolded), folded pose is a narrow bowed 1.6 m bundle inside the den; hit radius 0.5; jolt range 3.2 m.
- Silhouette: **folded**: long narrow pale body bowed, head tipped, arms crossed with fingers too long, long legs folded with knees at chest. **Unfolded (jolt)**: a very tall thin figure reaching 1.6x scale toward the camera, pale mask-like head `#e8e6dd`-ish (PALE2 in code), oversized gloves/hands (30 px), 5 frames total: 2 folded (breathing, hold 2 per sec), 2 lunge, 1 reach.
- Palette: pale body + ink outlines, hatch shade; high contrast vs den darkness.
- Animations (exact): folded idle toggles between two frames at 2 Hz (hidden server-side until fired); `jolt` = hit-stop on lunge frame 80-200 ms, then the long reach frame, scale 1 to 1.6 in 120 ms, 0.7 m toward camera, 350 ms lunge, 300 ms linger, then `retreat` 1400 ms (alpha fade, sink 0.5 m, hold frames 2, 1, 0 every 300 ms); max total resolve 2500 ms. Stagger 400 ms.
- Sound: scratching/lamp tick tell (24 m range), no body sound.
- Must NOT change: fairness. It must look **scary but not damaging-looking**: pale, folded, patient; never gore. The silhouette of the "folded person in the locker" is the whole pre-scare language.
- Design opportunities: (1) one folded frame where the head is a beat late; (2) too many joints in the fingers; (3) the unfold uses a clean three-key anticipation (fold, snap, reach) at the exact ms above.
- Ref: `ref/occupant.jpg` (the sprite shows the unfolded standing form).

### 2.10 Elite / mutation summary (shared/evolution.ts)
Mutation wire ids (append-only): 1 slag (husk, floor 4+), 2 howler (husk/hound, 5+), 3 lampwise (husk/grinner, 6+), 4 flanker (hound, 4+), 5 sniffer (hound, 5+), 6 ashen (hound, 8+), 7 patient (mimic, 4+), 8 ceilingborn (mimic, 6+), 9 hollow (grinner, 4+), 10 gaunt (shadow, 5+), 11 fluent (mimic, 7+). Elite (`el=1`): hp x1.6, dmg x1.2, radius x1.15, red eyes `#ff3a2a`, floor chalk mark. Apex (`el=2`): hp x3-4, dmg x1.3, radius x1.4, eyes `#ff2010`, chalk mark, +glow. Only two apexes exist (Matron Static, Alpha Spiral). Evolution tiers: floors 1-3 base; 4-5 tier 1; 6-8 tier 2; 9-12 tier 3; 13+ tier 4. **Do not model variants as separate meshes** (except the two apexes): variants are produced in code by tint, scale (x0.8 to x1.4 on width/height), eye colour/scale, ember/ash decals. Provide named eye bones/meshes (`eye_L`, `eye_R`, or `eyes`) and an `ember` vertex-colour channel so we can drive them. Mutation tell lengths are at least 1.2 s for anything lethal.

## 3. Reference images
- `ref/<id>.jpg` - 900 px wide contact sheet per monster at 3 m: idle, tell, strike, stagger (+ elite/apex for husk and hound; mimic has idle=disguise, spider, ceiling). Rendered from our sandbox with the biome ramp and dither on, headlamp lit (so everything is amber).
- `ref/_overview_scale.jpg` - all monsters at 3 m, shot at the same scale, with a 1.7 m human silhouette and metre rules.
- Limits: the Whisperer reference is almost empty (chalk marks only, tiny). Mimic disguise form has no tell/strike art. The 2D art only has front views (billboards); sides/back are up to you but must keep the front silhouette. Occupant sheet shows the unfolded form only.

## 4. Technical requirements for the 3D deliverables
- Format **glTF 2.0 binary (.glb)**, file name `monster_<id>.glb` (`monster_static_husk`, `monster_mimic`, `monster_grinning_man`, `monster_spiral_hound`, `monster_shadow_tall`, `monster_eye_cluster`, `monster_whisperer`, `monster_foreman`, `monster_occupant`, plus `monster_matron_static.glb`, `monster_alpha_spiral.glb`).
- Units 1 unit = 1 m; **origin at the centre of the feet** (on the floor plane); faces **-Z**; +Y up; right-handed (glTF default). Apply all transforms (scale 1, rotation 0) before export. Root motion OFF (animations stay in place; the server moves entities).
- Triangle budget **(spec)**: 800-2500 per monster; apex (Matron, Alpha) up to 4000; hound 800-1400; eye cluster and whisperer 300-800. Optional LOD1 at 50% (`_LOD1` suffix mesh node; we show it past 12 m).
- Materials: **one material per model**, vertex colours (preferred) or one atlas <= 256x256 (128 if possible, nearest filtering, no mipmaps needed), no normal/roughness/metal maps, no transparency except `alphaTest` cutouts (wire/hair strands) - we render alpha-tested, never blended. Unlit-looking is fine; our Lambert material will receive the headlamp light. Colour range: draw in 5-6 flat values; we remap through the biome ramp so hue is irrelevant; keep the faces readable in greyscale.
- Silhouette first: the renderer is 640 px wide and dithered; a monster 20 m away is ~12-30 px tall. Chunky shapes, high value contrast between body and the dark background; avoid thin sub-4 cm features except where the design needs them (wire, fingers, legs) and exaggerate them (>= 6 cm).
- Skeleton: <= 30 bones (hound 20, eye cluster 6, whisperer none), <= 4 influences per vertex. Bone names in English snake_case with `_L`/`_R` suffixes; include `root`, `hips`, `head`, plus `eye_L`/`eye_R` (or `eyes`) if present.
- Animation clips, **named exactly** (lower-case), baked at 30 fps, no scale animation except where listed: `idle` (loop, 1.0-2.0 s), `walk` (loop, 0.8-1.2 s stride cycle), `run` (loop, 0.5-0.8 s; hound, grinner rush, foreman burst; skip if irrelevant), `tell` (NO loop, duration = the monster's wind-up: husk 650 ms, grinner 750 ms, mimic 450 ms, hound 260 ms, foreman 700 ms, shadow ~400-500 ms (spec); holds the last pose), `strike` (no loop, 200 ms: 80 ms lunge + 120 ms recover), `stagger` (no loop, 450 ms, the Occupant 400 ms), `death` (no loop, 900 ms; Matron/Alpha 2000 ms; ends collapsed on the floor), `emerge` (no loop, 900 ms: rise from below the floor; used by husk, shadow, hound, occupant), plus per monster extras: mimic `spider_idle`, `ceiling` (loop, upside-down crawl, origin at the ceiling attach point baked as the feet), `drop` (350 ms); grinner `freeze` (single frame mid-step, 1 frame) and `peek` (1.8 s); husk/hound `howl` (1200 ms, no loop); occupant `folded` (loop 1 s, two-frame breathe), `jolt` (350 ms), `retreat` (1400 ms); foreman `roar` (1.2 s), `chain` (loop, 1.5 s additive-free). All clips start and end in a neutral stance for blending (except tell/death which hold). Frame count must match the stated duration at 30 fps.
- No shape keys, no hidden objects, no cameras/lights, no empty nodes except documented sockets (`socket_eyes` optional), triangulated, merged by material, normals smooth only where intended (flat shading preferred), no duplicated vertices on seams beyond what the format needs.
- **Export checklist**: apply transforms; triangulate; delete unused materials/textures/actions (keep only required clips, with fake-user cleared); check facing -Z (front toward -Z when `rotation_euler` = 0); feet at Y=0; bounding box matches section 2 sizes (+-10%); hit radius footprint (x/z extents at feet) close to radius x 2; export with "+Y up", skinning on, animation "NLA strips" or "actions" with exact names, vertex colours exported, no Draco/meshopt (our loader has no decoder), no KHR extensions other than `KHR_materials_unlit` optional.
- Validation: `npx gltf-validator monster_x.glb` (zero errors, warnings reviewed) and a quick import check in the three.js editor (editor.three.js.org), confirming scale (human-ish ~1.7 m grid), facing, animation names and a single draw call per mesh.
- **Render check deliverable**: for each monster supply `turntable_<id>.mp4/.gif` (or 8-frame sheet) at **640 x 360**, camera at 3 m, 74 degree vertical FOV, lit by one warm spot at the camera (headlamp), with a **4x4 Bayer dither and the timber_shafts ramp** `#0a0604 #2e1c0e #6b4422 #b0793a #f0cf8c` applied after posterising to 5 luminance bands (any script is fine, e.g. Pillow ordered dither). Include the tell and strike poses too. This is the view players get; it is the acceptance test.

## 5. Integration notes (for us)
- Loader: `GLTFLoader` from `client/public/models/monsters/monster_<id>.glb`, loaded lazily per floor's spawn table; cache and dispose geometry/material/skin on floor swap. Keep the current sprite as the fallback: low-end phones (`quality.level === "low"`), `Scares: Off/Reduced` if the setting asks for gentler monsters, and during load failure. Reduced settings may use sprites for the Occupant jolt (jolt is the most intense effect).
- Server unchanged: the same snapshot fields (`archetype`, `anim`, `tl`, `mu`, `el`, `staggered`, `boss`, `alert`) drive both sprite and mesh; the 3D layer maps `anim` to a clip name (aliases already exist: attack->strike, recoil->stagger, roar->howl, lunge->strike, skitter/spider->walk).
- Hallucinations (shadow, eye cluster, whisperer; scope "private"): same mesh but material tint dry and slightly desaturated (vertex colour x0.9, +flicker), vertex jitter 1-2 verts, stipple fade. This is our "fingerprint" so players can learn it without a HUD; real monsters never use it.
- Mutations/elite/apex: via material uniforms (tint, glow, eye colour, scale) and extra decal quads (ember, ash, floor mark); no extra meshes.
- Budget: instance monsters of the same archetype (`InstancedMesh` when >= 3 visible; skinned meshes cannot be instanced cheaply, so shared enemies are capped at 20 (`MAX_SHARED_ENEMIES`) plus one boss slot, so use meshes only for the nearest ~6 and sprites beyond ~25 m); total draw calls < 400 (a monster = 1 draw call). Triangles in scene ~2000-8000 per frame for monsters.
- Hit flash (90 ms white emissive pulse) and the soft shadow blob (96 shadow quads, plane under the feet) stay unchanged: the mesh needs a **single material with an `emissive` we can set**, and the feet origin so the blob aligns.
- Billboard behaviour currently turns the sprite toward the camera; the mesh will use real yaw from the server (`e.yaw`, 0 = -Z). Keep silhouettes readable from the front 120 degrees since most encounters are frontal.
- Files go in `client/public/models/monsters/`; keep the brief and sources in `docs/monsters/`.
