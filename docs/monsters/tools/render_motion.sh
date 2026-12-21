#!/bin/bash
# Moving preview of every new enemy: each clip at real speed, one after the other. Usage: render_motion.sh [id ...]
self=$(realpath "$0"); cd "$(dirname "$self")/.."
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
declare -A S=(
 [lamp_eater]="emerge:1:15 idle:1:15 walk:3:35 tell:1:10 strike:1:10 snuff:1:35 recoil_light:1:20 stagger:1:20 death:1:30"
 [hollow_miner]="emerge:1:15 idle:1:20 walk_with:2:35 unmask:1:10 walk:3:30 strike:1:20 stagger:1:20 death:1:30"
 [tessellate]="folded:1:10 unfold:1:10 idle:1:20 walk:3:35 mirror_step_L:1:0 mirror_step_R:1:0 tell:1:15 strike:1:20 stagger:1:20 death:1:30"
 [scrivener]="emerge:1:15 idle:1:20 walk:2:35 write_wall:1:150 tell:1:20 strike:1:20 flinch_light:1:20 stagger:1:20 death:1:30"
 [surveyor]="emerge:1:15 idle:1:15 walk:3:35 align:1:20 tell:1:10 strike:1:10 thrust:1:35 plumb_swing:1:10 stagger:1:20 death:1:35"
 [tick_heap]="emerge:1:15 idle:1:20 walk:3:35 seethe:1:20 tell:1:20 strike:1:20 leap:1:40 latched:2:20:1.2 stagger:1:20 death:1:20"
 [weight]="ceiling_sag:1:20:2.5 tell:1:20:2.5 drop:1:20:2.5>0 pin:1:20 roll_off:1:20 idle:1:20 walk:2:35 strike:1:20 stagger:1:20 death:1:20"
 [shadowcaster]="emerge:1:15 idle:1:20 walk:2:35 project:1:20 tell:1:20 strike:1:20 rush:1:35 stagger:1:20 lens_break:1:20 death:1:30"
 [static_husk]="emerge:1:15 idle:1:15 walk:3:35 howl:1:15 tell:1:10 strike:1:10 stagger:1:20 death:1:30"
 [matron_static]="emerge:1:15 idle:1:15 walk:2:35 howl:1:15 tell:1:10 strike:1:10 stagger:1:20 death:1:30"
 [mimic]="ceiling:1:20:2.5 drop:1:20:2.5>0 spider_idle:1:20 idle:1:20 walk:3:35 tell:1:10 strike:1:10 stagger:1:20 death:1:30"
 [grinning_man]="peek:1:15 idle:1:15 walk:2:35 run:3:35 tell:1:10 strike:1:10 stagger:1:20 death:1:30"
 [spiral_hound]="emerge:1:15 idle:1:20 walk:2:50 run:4:50 howl:1:20 tell:2:20 strike:1:20 stagger:1:20 death:1:40"
 [shadow_tall]="emerge:1:15 idle:1:15 walk:2:35 peek:1:10 tell:1:10 strike:1:10 stagger:1:20 retreat:1:15 death:1:30"
 [eye_cluster]="emerge:1:0 idle:2:0 idle:1:30 death:1:0"
 [foreman]="idle:1:15 chain:1:20 walk:2:35 run:3:35 roar:1:10 tell:1:10 strike:1:10 stagger:1:20"
 [occupant]="folded:2:15 jolt:1:10 retreat:1:10 emerge:1:15 idle:1:15 stagger:1:20"
 [alpha_spiral]="emerge:1:15 idle:1:20 walk:2:50 run:4:50 howl:1:20 tell:2:20 strike:1:20 stagger:1:20 death:1:40"
)
if [ "$1" = --one ]; then
  "$B" -b --factory-startup -P tools/turntable.py -- ${MODELS:-out/models}/monster_$2.glb ${OUT:-out/motion} --motion ${S[$2]} 2>&1 | grep -E "turntable\]|Error|line "
  exit
fi
[ $# -gt 0 ] || set -- "${!S[@]}"
printf '%s\n' "$@" | xargs -P 2 -I{} bash "$self" --one {}
