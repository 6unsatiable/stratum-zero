"""blender -b --factory-startup -P tools/build_roster.py -- <out_dir> [ids...]   (new enemy roster only)"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import sz_lib
import monsters_roster as roster

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
out = os.path.abspath(argv[0] if argv else 'out/models')
ids = argv[1:] or list(roster.REGISTRY)
os.makedirs(out, exist_ok=True)
report = {}
for mid in ids:
    sz_lib.reset_scene()
    m = roster.REGISTRY[mid]()
    if hasattr(m, 'build'):
        m.build()
    path = os.path.join(out, 'monster_%s.glb' % mid)
    sz_lib.export_glb(path)
    report[mid] = dict(tris=getattr(m, 'tris', None), bones=len(getattr(m, 'bones', [])),
                       clips=[c[0] for c in getattr(m, 'clips', [])])
    print('[build] %s tris=%s bones=%s' % (mid, report[mid]['tris'], report[mid]['bones']))
print('[build] REPORT ' + json.dumps(report))
