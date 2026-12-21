# Render every turntable. Poses held after the 12-step yaw spin: clip:fraction (1 = last frame, 0.4 = strike peak)
$blender = "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe"
$root = Split-Path $PSScriptRoot -Parent
$poses = @{
  static_husk   = @('tell:1', 'strike:0.4')
  matron_static = @('tell:1', 'strike:0.4')
  mimic         = @('tell:1', 'strike:0.4')
  grinning_man  = @('tell:1', 'strike:0.4')
  spiral_hound  = @('tell:1', 'strike:0.4')
  alpha_spiral  = @('tell:1', 'strike:0.4')
  shadow_tall   = @('tell:1', 'strike:0.4')
  eye_cluster   = @('emerge:0.5', 'death:0.5')
  whisperer     = @()
  foreman       = @('tell:1', 'strike:0.4')
  occupant      = @('folded:0', 'jolt:1')
  lamp_eater    = @('tell:1', 'strike:0.4', 'recoil_light:0.5', 'death:1')
  hollow_miner  = @('unmask:0.6', 'tell:1', 'strike:0.4', 'death:1')
  tessellate    = @('folded:0', 'tell:1', 'strike:0.4', 'death:1')
  scrivener     = @('write_wall:0.3', 'tell:0.4', 'flinch_light:0.4', 'death:1')
  surveyor      = @('tell:1', 'strike:0.4', 'plumb_swing:0.25', 'death:1')
  tick_heap     = @('tell:1', 'strike:0.4', 'latched:0:1.2', 'death:1')
  weight        = @('ceiling_sag:0:2.7', 'tell:1:2.7', 'strike:0.22', 'death:1')  # third field lifts ceiling clips
  shadowcaster  = @('project:0.35', 'tell:1', 'strike:0.4', 'lens_break:1')
}
$ids = if ($args.Count) { $args } else { $poses.Keys }
foreach ($id in $ids) {
  $glb = Join-Path $root "out/models/monster_$id.glb"
  $cmd = @('-b', '--factory-startup', '-P', (Join-Path $root 'tools/turntable.py'), '--', $glb, (Join-Path $root 'out/turntables')) + $poses[$id]
  & $blender @cmd 2>&1 | Select-String -Pattern 'turntable\]|Error|Traceback' | ForEach-Object { $_.Line }
}
