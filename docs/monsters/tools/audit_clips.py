"""Per-clip motion audit: lowest/highest point and forward reach over every frame, after re-import.

blender -b --factory-startup -P tools/audit_clips.py -- <glb> [glb ...]
"""
import sys, os
import bpy
import numpy as np

for glb in sys.argv[sys.argv.index('--') + 1:]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = 30  # the importer converts seconds to frames with this
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(glb))
    arm = next(o for o in sc.objects if o.type == 'ARMATURE')
    mesh = next(o for o in sc.objects if o.type == 'MESH' and o.find_armature())
    print('[audit] ' + os.path.basename(glb))
    for act in sorted(bpy.data.actions, key=lambda a: a.name):
        ad = arm.animation_data
        for t in list(ad.nla_tracks):
            ad.nla_tracks.remove(t)
        ad.action = act
        if ad.action_slot is None and len(act.slots):
            ad.action_slot = act.slots[0]
        f0, f1 = (int(round(v)) for v in act.frame_range)
        lo, hi, front, ends = [], [], [], []
        for f in range(f0, f1 + 1):
            sc.frame_set(f)
            ev = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
            co = np.empty(len(ev.data.vertices) * 3, np.float32)
            ev.data.vertices.foreach_get('co', co)
            w = co.reshape(-1, 3) @ np.array(ev.matrix_world.to_3x3()).T + np.array(ev.matrix_world.translation)
            lo.append(w[:, 2].min()); hi.append(w[:, 2].max()); front.append(w[:, 1].max())
            ends.append(w)
        gap = float(np.abs(ends[0] - ends[-1]).max())
        print('[audit]  %-16s frames %3d  minz %.2f..%.2f  top %.2f..%.2f  front %.2f  end-start gap %.3f'
              % (act.name, f1 - f0, min(lo), max(lo), min(hi), max(hi), max(front), gap))
