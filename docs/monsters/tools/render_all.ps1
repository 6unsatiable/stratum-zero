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
}
$ids = if ($args.Count) { $args } else { $poses.Keys }
foreach ($id in $ids) {
  $glb = Join-Path $root "out/models/monster_$id.glb"
  $cmd = @('-b', '--factory-startup', '-P', (Join-Path $root 'tools/turntable.py'), '--', $glb, (Join-Path $root 'out/turntables')) + $poses[$id]
  & $blender @cmd 2>&1 | Select-String -Pattern 'turntable\]|Error|Traceback' | ForEach-Object { $_.Line }
}
