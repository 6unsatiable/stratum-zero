"""blender -b --factory-startup -P tools/build_roster.py -- <out_dir> [ids...]   (new roster, then the redrawn versions, newest wins)"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import sz_lib
import monsters_roster
import monsters_v2
import monsters_v3

REGISTRY = {**monsters_roster.REGISTRY, **monsters_v2.REGISTRY, **monsters_v3.REGISTRY}

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
out = os.path.abspath(argv[0] if argv else 'out/models')
ids = argv[1:] or list(REGISTRY)
os.makedirs(out, exist_ok=True)
report = {}
for mid in ids:
    sz_lib.reset_scene()
    m = REGISTRY[mid]()
    if hasattr(m, 'build'):
        m.build()
    path = os.path.join(out, 'monster_%s.glb' % mid)
    sz_lib.export_glb(path)
    report[mid] = dict(tris=getattr(m, 'tris', None), bones=len(getattr(m, 'bones', [])),
                       clips=[c[0] for c in getattr(m, 'clips', [])])
    print('[build] %s tris=%s bones=%s' % (mid, report[mid]['tris'], report[mid]['bones']))
print('[build] REPORT ' + json.dumps(report))
