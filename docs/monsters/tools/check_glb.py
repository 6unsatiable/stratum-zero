"""Check monster .glb files against MONSTER_BRIEF.md section 4 (stdlib only).

python tools/check_glb.py out/models
"""
import json, struct, sys, os, glob

SPEC = {  # id: (w, h, hit_radius, tri_min, tri_max, required clips {name: ms or None}, max_bones)
    'static_husk': (1.4, 2.4, 0.55, 800, 2500, dict(idle=None, walk=None, tell=650, strike=200, stagger=450, death=900, emerge=900, howl=1200), 30),
    'matron_static': (1.96, 3.36, 0.77, 800, 4000, dict(idle=None, walk=None, tell=650, strike=200, stagger=450, death=2000, emerge=900, howl=1200), 30),
    'mimic': (1.5, 1.1, 0.45, 800, 2500, dict(idle=None, walk=None, tell=450, strike=200, stagger=450, death=900, spider_idle=None, ceiling=None, drop=350), 30),
    'grinning_man': (1.4, 2.1, 0.5, 800, 2500, dict(idle=None, walk=None, run=None, tell=750, strike=200, stagger=450, death=900, freeze=0, peek=1800), 30),
    'spiral_hound': (1.8, 1.2, 0.4, 800, 1400, dict(idle=None, walk=None, run=None, tell=320, strike=200, stagger=450, death=900, emerge=900, howl=1200), 20),
    'alpha_spiral': (2.52, 1.68, 0.56, 800, 4000, dict(idle=None, walk=None, run=None, tell=320, strike=200, stagger=450, death=2000, emerge=900, howl=1200), 30),
    'shadow_tall': (1.1, 2.7, 0.45, 800, 2500, dict(idle=None, walk=None, tell=550, strike=200, stagger=450, death=900, emerge=900, peek=1800), 30),
    'eye_cluster': (2.0, 2.0, 1.5, 300, 800, dict(idle=None), 6),
    'whisperer': (0.5, 0.5, 0.3, 0, 800, dict(), 0),
    'foreman': (1.9, 3.4, 0.7, 800, 2500, dict(idle=None, walk=None, run=None, tell=700, strike=200, stagger=450, roar=1200, chain=1500), 30),
    'occupant': (1.5, 2.6, 0.5, 800, 2500, dict(folded=1000, jolt=350, retreat=1400, stagger=400, emerge=900), 30),
    # new roster (REFINEMENT_PLAN_v3, monster brief addendum)
    'lamp_eater': (1.2, 1.6, 0.5, 800, 2500, dict(idle=None, walk=None, strike=200, stagger=450, death=900, emerge=900, tell=1500, inhale=1500, snuff=400, recoil_light=600), 30),
    'hollow_miner': (0.8, 1.8, 0.4, 800, 2500, dict(idle=None, walk=None, strike=200, stagger=450, death=900, emerge=900, tell=1200, walk_with=None, unmask=1200), 30),
    'tessellate': (1.8, 2.2, 0.7, 800, 2500, dict(idle=None, walk=None, strike=200, stagger=450, death=900, emerge=900, tell=1200, folded=None, unfold=900, mirror_step_L=400, mirror_step_R=400), 30),
    'scrivener': (0.9, 1.5, 0.4, 800, 2500, dict(idle=None, walk=None, strike=200, stagger=450, death=900, emerge=900, tell=2000, write_wall=None, write_floor=2000, flinch_light=600), 30),
    'surveyor': (1.0, 2.6, 0.45, 800, 2500, dict(idle=None, walk=None, strike=200, stagger=450, death=900, emerge=900, tell=1200, align=1000, thrust=600, plumb_swing=None), 30),
    'tick_heap': (1.1, 0.7, 0.55, 800, 2500, dict(idle=None, walk=None, strike=200, stagger=450, death=900, emerge=900, tell=1200, seethe=None, rear=1200, leap=500, latched=None), 30),
    'weight': (1.8, 1.1, 0.8, 800, 2500, dict(idle=None, walk=None, strike=200, stagger=450, death=900, emerge=900, tell=2000, ceiling_sag=None, drop=350, pin=None, roll_off=900, crawl=None), 30),
    'shadowcaster': (1.0, 2.0, 0.45, 800, 2500, dict(idle=None, walk=None, strike=200, stagger=450, death=900, emerge=900, tell=2000, project=None, aim=2000, rush=None, lens_break=700), 30),
}
COMP = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load(path):
    b = open(path, 'rb').read()
    magic, ver, ln = struct.unpack_from('<III', b, 0)
    assert magic == 0x46546C67 and ver == 2
    jl, jt = struct.unpack_from('<II', b, 12)
    js = json.loads(b[20:20 + jl])
    bin_ = None
    o = 20 + jl
    if o < len(b):
        bl, bt = struct.unpack_from('<II', b, o)
        bin_ = b[o + 8:o + 8 + bl]
    return js, bin_


def read_acc(js, bin_, i):
    a = js['accessors'][i]
    bv = js['bufferViews'][a['bufferView']]
    n = NC[a['type']]
    fmt = {5126: 'f', 5125: 'I', 5123: 'H', 5121: 'B', 5122: 'h', 5120: 'b'}[a['componentType']]
    size = COMP[a['componentType']] * n
    stride = bv.get('byteStride', size)
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return [struct.unpack_from('<%d%s' % (n, fmt), bin_, off + k * stride) for k in range(a['count'])]


def check(path):
    mid = os.path.basename(path)[8:-4]
    js, bin_ = load(path)
    errs, warns, info = [], [], {}
    spec = SPEC.get(mid)
    if js.get('extensionsUsed'):
        bad = [e for e in js['extensionsUsed'] if e != 'KHR_materials_unlit']
        if bad:
            errs.append('extensions used: %s' % bad)
    for k in ('cameras', 'lights'):
        if js.get(k):
            errs.append('has %s' % k)
    mats = js.get('materials', [])
    if len(mats) != 1:
        errs.append('%d materials (need 1)' % len(mats))
    tris = 0
    mn = [1e9] * 3
    mx = [-1e9] * 3
    attrs = set()
    for me in js.get('meshes', []):
        for pr in me['primitives']:
            if pr.get('mode', 4) != 4:
                errs.append('non-triangle primitive')
            tris += js['accessors'][pr['indices']]['count'] // 3
            attrs |= set(pr['attributes'])
            a = js['accessors'][pr['attributes']['POSITION']]
            for i in range(3):
                mn[i] = min(mn[i], a['min'][i]); mx[i] = max(mx[i], a['max'][i])
            if 'JOINTS_0' in pr['attributes'] and 'JOINTS_1' in pr['attributes']:
                errs.append('more than 4 influences')
    info['tris'] = tris
    info['attrs'] = sorted(attrs)
    info['bbox'] = dict(w=round(mx[0] - mn[0], 2), h=round(mx[1] - mn[1], 2), d=round(mx[2] - mn[2], 2),
                        ymin=round(mn[1], 3), zmin=round(mn[2], 2), zmax=round(mx[2], 2))
    if abs(mn[1]) > 0.02 and mid not in ('whisperer',):
        warns.append('lowest point y=%.3f (feet should be at 0)' % mn[1])
    if 'COLOR_0' not in attrs:
        errs.append('no COLOR_0 vertex colours')
    skins = js.get('skins', [])
    joints = []
    if skins:
        joints = [js['nodes'][j]['name'] for j in skins[0]['joints']]
    info['bones'] = len(joints)
    if spec and len(joints) > spec[6]:
        errs.append('%d bones > %d' % (len(joints), spec[6]))
    for need in ('root',):
        if joints and need not in joints:
            errs.append('missing bone %s' % need)
    anims = {}
    for an in js.get('animations', []):
        t = 0.0
        for s in an['samplers']:
            t = max(t, js['accessors'][s['input']]['max'][0])
        anims[an['name']] = round(t * 1000)
    info['clips'] = anims
    if spec:
        for c, ms in spec[5].items():
            if c not in anims:
                errs.append('missing clip %s' % c)
            elif ms is not None:
                # 30 fps grid: accept the nearest whole frame (650 ms -> 20 f = 667 ms, 350 -> 11 f = 367 ms)
                if abs(anims[c] - ms) > 1000 / 30 / 2 + 1:
                    errs.append('clip %s is %d ms, expected %d ms (+-half a frame)' % (c, anims[c], ms))
        if not (spec[3] <= tris <= spec[4]):
            warns.append('tris %d outside %d-%d' % (tris, spec[3], spec[4]))
        w, h = spec[0], spec[1]
        hb = info['bbox']['h']
        if abs(hb - h) / h > 0.10:
            warns.append('height %.2f vs spec %.2f (%+.0f%%)' % (hb, h, (hb / h - 1) * 100))
        # hound sprites are side views: their sprite width is body length (glTF Z)
        wb = info['bbox']['d'] if mid in ('spiral_hound', 'alpha_spiral') else info['bbox']['w']
        if abs(wb - w) / w > 0.10:
            warns.append('width %.2f vs sprite %.2f (%+.0f%%)' % (wb, w, (wb / w - 1) * 100))
    # facing: the front (eyes) should sit at negative Z
    eye_nodes = [n for n in js['nodes'] if n.get('name', '').startswith('eye')]
    info['nodes'] = len(js['nodes'])
    return mid, errs, warns, info


if __name__ == '__main__':
    d = sys.argv[1] if len(sys.argv) > 1 else 'out/models'
    bad = 0
    for p in sorted(glob.glob(os.path.join(d, 'monster_*.glb'))):
        mid, errs, warns, info = check(p)
        print('== %s  tris=%d bones=%d bbox=%s' % (mid, info['tris'], info['bones'], info['bbox']))
        print('   clips: ' + ', '.join('%s %dms' % kv for kv in info['clips'].items()))
        print('   attrs: ' + ', '.join(info['attrs']))
        for e in errs:
            print('   ERROR ' + e)
        for w in warns:
            print('   warn  ' + w)
        bad += len(errs)
    sys.exit(1 if bad else 0)
