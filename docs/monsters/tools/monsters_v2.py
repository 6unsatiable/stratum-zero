"""Second versions of the first 11 monsters: same ids, clip names, wind-up lengths and hit sizes, redrawn to frighten.

monsters.py still holds the originals and is not used by anything here except for small helpers.
Blender coordinates: +Z up, monsters face +Y (exports as glTF -Z), right side (_R) at +X.
"""
import math
from mathutils import Vector, Matrix, Quaternion
from sz_lib import (Model, Pose, sm, hrand, step, lunge, decay_shake, cyc,
                    INK, CHAR, GREY, LGREY, CHALK, WHITE, BLACK, AMBER2)
from monsters import flick
from monsters_roster import ground, ik2, plant, prism, world

REGISTRY = {}


def monster(mid):
    def deco(fn):
        REGISTRY[mid] = fn
        return fn
    return deco


def lerp(a, b, w):
    return a + (b - a) * w


def tilt(deg):
    """World attitude for a planted hand or foot pitched by deg (+ = toes / fingers up)."""
    return Quaternion((1, 0, 0), math.radians(deg)).to_matrix()


def sheet(m, rows, th, col, bone, edge=None):
    """Closed cloth panel. rows: [(inner point, outer point)] top to bottom; thickness goes backwards."""
    b = Vector((0, -th, 0))
    f = [[m._V(p, col, bone, {}) for p in r] for r in rows]
    k = [[m._V(Vector(p) + b, INK, bone, {}) for p in r] for r in rows]
    for i in range(len(rows) - 1):
        m._F([f[i][0], f[i][1], f[i + 1][1], f[i + 1][0]])
        m._F([k[i][1], k[i][0], k[i + 1][0], k[i + 1][1]])
        for j in (0, 1):
            m._F([f[i][j], f[i + 1][j], k[i + 1][j], k[i][j]])
    m._F([f[0][0], k[0][0], k[0][1], f[0][1]])
    m._F([f[-1][0], f[-1][1], k[-1][1], k[-1][0]])
    if edge:
        m.tube([r[0] for r in rows], 0.011, edge, bone, sides=3)


# =================================================================== HUSK / MATRON
def _husk(m, death_ms=900):
    """A starved figure held upright by the barbed wire through it. The ribs are two hands of hooks: they swing open
    in the wind-up, which is also what makes it suddenly wide and low."""
    m.bone('hips', (0, -0.02, 1.08))
    m.bone('spine', (0, -0.1, 1.32), 'hips')
    m.bone('chest', (0, -0.14, 1.62), 'spine')
    m.bone('neck', (0, 0.0, 1.95), 'chest')
    m.bone('head', (0, 0.2, 2.1), 'neck')
    m.bone('jaw', (0, 0.22, 2.08), 'head')
    m.bone('eye_L', (-0.05, 0.33, 2.2), 'head')
    m.bone('eye_R', (0.05, 0.33, 2.2), 'head')
    m.bones_m('ribs', (0.05, -0.17, 1.6), 'chest')
    m.bone('spikes_a', (0, -0.14, 1.7), 'chest')
    m.bone('spikes_b', (0, -0.12, 1.35), 'spine')
    m.bones_m('upperarm', (0.27, -0.05, 1.86), 'chest')
    m.bones_m('forearm', (0.42, -0.14, 1.3), 'upperarm')
    m.bones_m('hand', (0.46, 0.04, 0.74), 'forearm')
    m.bones_m('thigh', (0.12, -0.02, 1.06), 'hips')
    m.bones_m('shin', (0.18, 0.1, 0.58), 'thigh')
    m.bones_m('foot', (0.16, -0.06, 0.08), 'shin')

    # spine: a bent rod with thorns, nothing in front of it but dark
    sp = [(0, -0.04, 1.04), (0, -0.12, 1.3), (0, -0.19, 1.56), (0, -0.16, 1.8), (0, 0.0, 1.97), (0, 0.17, 2.08)]
    m.tube(sp, [0.06, 0.045, 0.05, 0.055, 0.045, 0.04], GREY, ['hips', 'spine', 'chest', 'chest', 'neck', 'neck'], sides=5)
    for i in range(9):
        t = 0.5 + i * 0.45
        k = min(int(t), 4)
        a, b = Vector(sp[k]), Vector(sp[k + 1])
        c, d = a.lerp(b, t - k), (b - a).normalized()
        m.spike(c, c + Vector((0, -d.z, d.y)) * (0.13 + 0.05 * hrand(i, 2)) - d * 0.05, 0.026, LGREY, ('hips', 'spine', 'chest', 'chest', 'neck')[k], sides=3)
    m.ell((0, -0.08, 1.62), (0.13, 0.08, 0.24), BLACK, 'chest', seg=7, rings=4)
    m.ell((0, -0.02, 1.06), (0.16, 0.09, 0.07), CHAR, 'hips', seg=7, rings=3)
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.spike((s * 0.12, 0.0, 1.05), (s * 0.23, 0.07, 1.2), 0.045, GREY, 'hips', sides=4)       # hip blades
        m.tube([(0, -0.1, 1.86), (s * 0.15, 0.04, 1.92), (s * 0.29, -0.05, 1.87)], [0.03, 0.03, 0.045], GREY, 'chest', sides=4)
        for i in range(7):                                # 7 ribs a side, each ending in a hook that nearly meets its twin
            z, w = 1.84 - 0.082 * i, (0.17, 0.215, 0.235, 0.24, 0.23, 0.205, 0.17)[i]
            pts = [(s * w * math.sin(a), -0.17 + 0.17 * (1 - math.cos(a)) * (1.0 if i < 5 else 0.85), z - 0.05 * math.sin(a) - 0.02 * a)
                   for a in (0.15, 0.8, 1.5, 2.15, 2.7)]
            m.tube(pts, [0.022, 0.024, 0.022, 0.018, 0.014], LGREY, 'ribs' + sd, sides=3)
            e = Vector(pts[-1])
            m.spike(e, e + Vector((-s * 0.015, 0.075, -0.045)), 0.017, CHALK, 'ribs' + sd)
        # arms: too long, elbows pushed back, wire biting into the forearm
        m.tube([(s * 0.28, -0.05, 1.86), (s * 0.42, -0.14, 1.3)], [0.05, 0.032], CHAR, 'upperarm' + sd, sides=5)
        m.spike((s * 0.42, -0.12, 1.31), (s * 0.45, -0.27, 1.36), 0.035, GREY, 'forearm' + sd, sides=4)
        m.tube([(s * 0.42, -0.14, 1.3), (s * 0.45, -0.07, 1.05), (s * 0.46, 0.04, 0.74)], [0.036, 0.04, 0.024], CHAR, 'forearm' + sd, sides=5)
        coil = [Vector((s * 0.44, -0.1, 1.2)).lerp(Vector((s * 0.46, 0.02, 0.8)), j / 9)
                + Vector((math.cos(j * 1.75) * 0.05, math.sin(j * 1.75) * 0.05, 0)) for j in range(10)]
        m.tube(coil, 0.012, LGREY, 'forearm' + sd, sides=3)
        for j in (1, 4, 7):
            o = Vector((math.cos(j * 1.75), math.sin(j * 1.75), 0.2))
            m.spike(coil[j], coil[j] + o * 0.06, 0.013, CHALK, 'forearm' + sd)
        W = Vector((s * 0.46, 0.04, 0.74))
        for f in range(4):                                # claws to the shins
            o = Vector((s * (f - 1.2) * 0.03, 0.03 + 0.012 * f, 0))
            k1, k2 = W + o * 1.0 + Vector((0, 0, -0.13)), W + o * 1.9 + Vector((s * 0.01, 0.035, -0.25))
            m.tube([W, k1, k2], [0.022, 0.018, 0.015], GREY, 'hand' + sd, sides=3)
            m.spike(k2, k2 + Vector((0, 0.035, -0.17 - 0.03 * hrand(f, 3))), 0.017, CHALK, 'hand' + sd)
        # legs: knees knocked out, feet all toe
        m.tube([(s * 0.11, -0.02, 1.06), (s * 0.18, 0.1, 0.58)], [0.055, 0.036], CHAR, 'thigh' + sd, sides=5)
        m.spike((s * 0.18, 0.09, 0.57), (s * 0.2, 0.2, 0.62), 0.035, LGREY, 'shin' + sd, sides=4)
        m.tube([(s * 0.18, 0.1, 0.58), (s * 0.16, -0.06, 0.08)], [0.038, 0.025], CHAR, 'shin' + sd, sides=5)
        for f in (-1, 0, 1):
            m.spike((s * 0.16 + 0.02 * f, -0.09, 0.045), (s * 0.16 + 0.06 * f, 0.17 - 0.02 * abs(f), 0.0), 0.034, GREY, 'foot' + sd, sides=3)

    # head: narrow, tipped to one side, the jaw dropped far too low on two strings
    H = Vector((0.0, 0.24, 2.2))
    m.loft([(H + Vector((0, 0.03, -0.09)), 0.062, 0.06), (H + Vector((0, 0.03, -0.03)), 0.09, 0.085), (H + Vector((0, 0.01, 0.03)), 0.1, 0.1),
            (H + Vector((0, -0.01, 0.1)), 0.11, 0.125), (H + Vector((0, -0.03, 0.17)), 0.085, 0.1), (H + Vector((0, -0.04, 0.2)), 0.03, 0.04)],
           LGREY, 'head', sides=9, phase=math.pi / 2)
    for s in (-1, 1):
        m.ell((s * 0.047, 0.33, 2.21), (0.036, 0.03, 0.044), BLACK, 'head', seg=7, rings=4)
        m.ell((s * 0.045, 0.358, 2.205), 0.0085, WHITE, 'eye_R' if s > 0 else 'eye_L', seg=4, rings=2, eye=1.0)
        m.tube([(s * 0.07, 0.22, 2.12), (s * 0.06, 0.25, 1.98), (s * 0.03, 0.3, 1.9)], [0.017, 0.015, 0.015], GREY, 'jaw', sides=3)
        m.tube([(s * 0.07, 0.27, 2.13), (s * 0.055, 0.29, 1.96)], 0.006, CHAR, 'jaw', sides=3)
    m.spike((0, 0.345, 2.17), (0, 0.33, 2.13), 0.014, BLACK, 'head')
    m.tube([(-0.032, 0.3, 1.9), (0.032, 0.3, 1.9)], 0.018, GREY, 'jaw', sides=3)
    m.ell((0, 0.23, 2.02), (0.055, 0.04, 0.11), BLACK, 'jaw', seg=6, rings=4)
    for j in range(6):
        x = (j - 2.5) / 2.5
        m.spike((0.045 * x, 0.32 - 0.03 * x * x, 2.115), (0.045 * x, 0.32 - 0.03 * x * x, 2.065 - 0.02 * hrand(j, 4)), 0.01, CHALK, 'head')
        if j % 2:
            m.spike((0.035 * x, 0.305, 1.905), (0.035 * x, 0.31, 1.955 + 0.01 * hrand(j, 6)), 0.009, CHALK, 'jaw')

    # barbed wire, 4 turns: hips, waist, across the shoulders, and pulled tight round the skull
    def coil(c, rx, ry, tip_, n, bone, seed, r=0.016, barb=0.075):
        pts = [Vector(c) + Vector((rx * math.cos(a), ry * math.sin(a), tip_ * math.cos(a + 0.7) + 0.015 * hrand(i, seed)))
               for i, a in ((i, 2 * math.pi * i / n) for i in range(n))]
        m.tube(pts, r, LGREY, bone, sides=3, closed=True)
        for i in range(0, n, 2):
            o = (pts[i] - Vector(c))
            o.z = 0.05 * hrand(i, seed + 1)
            m.spike(pts[i], pts[i] + o.normalized() * barb, 0.016 if barb > 0.05 else 0.009, CHALK, bone)
    coil((0, -0.03, 1.1), 0.2, 0.14, 0.05, 12, 'hips', 2)
    coil((0, -0.08, 1.3), 0.16, 0.13, -0.07, 12, 'spine', 5)
    coil((0, -0.06, 1.9), 0.32, 0.17, 0.09, 14, 'chest', 8)
    coil((0, 0.215, 2.235), 0.112, 0.142, 0.05, 12, 'head', 11, 0.008, 0.028)
    for k in range(12):                                   # 12 spikes that never hold still
        a = math.radians(150 + 240 * k / 11)
        z = 1.25 + 0.11 * (k % 6)
        o = Vector((math.cos(a) * (1 if k % 2 else -1), -0.55 - 0.3 * abs(hrand(k, 1)), 0.35 * hrand(k, 5))).normalized()
        m.spike(Vector((0, -0.14, z)) + o * 0.05, Vector((0, -0.14, z)) + o * (0.36 + 0.12 * abs(hrand(k, 7))), 0.02, GREY, 'spikes_a' if k % 6 > 2 else 'spikes_b')

    if hasattr(m, '_dress'):
        m._dress()
    FOOT = Vector((0.16, -0.06, 0.08))

    def feet(p, r=(0, 0, 0), l=(0, 0, 0), pr=0, pl=0):
        for sd, s, f, pt in (('_R', 1, r, pr), ('_L', -1, l, pl)):
            w = Vector((s * FOOT.x, FOOT.y, FOOT.z))
            plant(p, m, 'thigh' + sd, 'shin' + sd, 'foot' + sd, w * m.S, (w + Vector((s * f[0], f[1], f[2]))) * m.S, (s * 0.35, 1, 0.1), tilt(pt))
        return p

    def buzz(p, u, dur, amp):
        k = step(u, dur, 20) if u < 1 else 0
        if k:
            p.r('spikes_a', y=amp * hrand(k, 21), z=amp * hrand(k, 22)).r('spikes_b', y=amp * hrand(k, 23), z=amp * hrand(k, 24))
        return p

    def idle(u):
        """Hangs from its own wire. The head slips to one side and is suddenly straight again."""
        b = cyc(u)
        p = Pose().r('spine', x=-2 + 1.5 * b).r('chest', x=-3 - 2 * b, y=3).rm('ribs', z=-4 - 3 * b)
        e = sm((u - 0.15) / 0.45) if u < 0.72 else 0.0
        p.r('head', y=-5 + 26 * e, z=-7 * e).r('jaw', x=-3 - 9 * e)
        t = flick(u, 1600, 10)
        p.r('hand_R', x=14 * (t in (4, 5, 11))).rm('upperarm', x=1.5 * cyc(u, 1, 0.2))
        return feet(buzz(p, u, 1600, 5))

    def walk(u):
        """The right leg steps, the left is dragged; the body falls onto each step and the arms arrive late."""
        s = cyc(u)
        p = Pose().l('hips', z=-0.05 + 0.035 * cyc(u, 2, 0.1), x=0.05 * s)
        p.r('hips', y=6 * s, z=-7 * s).r('spine', x=-9, y=-3 * s).r('chest', x=-8 + 3 * cyc(u, 2), y=-7 * s, z=9 * s)
        p.r('head', x=9, y=10 * cyc(u, 1, -0.12), z=-3 * s).r('jaw', x=-7 + 6 * cyc(u, 2, 0.3))
        p.r('upperarm_R', x=14 - 13 * cyc(u, 1, -0.1)).r('upperarm_L', x=14 + 13 * cyc(u, 1, -0.1))
        p.r('forearm_R', x=8 - 9 * cyc(u, 1, -0.2)).r('forearm_L', x=8 + 9 * cyc(u, 1, -0.2)).rm('ribs', z=-5 - 4 * cyc(u, 2))

        def st(ph, lift):
            t = (u + ph) % 1.0
            if t < 0.6:
                return (0.0, 0.27 * (1 - 2 * t / 0.6), 0.0), 0
            q = (t - 0.6) / 0.4
            return (0.02, 0.27 * (-1 + 2 * sm(q)), lift * math.sin(math.pi * q)), -24 * math.sin(math.pi * q) if lift > 0.05 else -30 * math.sin(math.pi * q)
        (r, pr), (l, pl) = st(0.0, 0.17), st(0.5, 0.03)
        return feet(buzz(p, u, 1000, 5), r, l, pr, pl)

    def wound(e, u=1.0):
        """Wind-up pose: lower, much wider, ribs thrown open, claws up."""
        p = Pose().l('hips', z=-0.4 * e, y=-0.1 * e)
        p.r('spine', x=10 * e).r('chest', x=9 * e).r('neck', x=-9 * e).r('head', x=-6 * e, y=12 * e).r('jaw', x=-24 * e)
        p.rm('ribs', z=-78 * e)
        p.rm('upperarm', y=-66 * e, x=8 * e).rm('forearm', y=-74 * e, x=16 * e).rm('hand', y=-6 * e, x=24 * e)
        f = 1 if int(u * 13) % 2 else -1
        if u < 1:
            p.r('chest', y=2 * f * e).r('head', z=4 * f * e).rm('hand', x=8 * f * e)
        return p

    def tell(u):
        e = sm(u / 0.6)
        return feet(buzz(wound(e, u), u, 650, 13 * e), (0.12 * e, 0.05 * e, 0), (0.12 * e, -0.05 * e, 0))

    def strike(u):
        """From the wind-up: both claws come over and down, and the ribs shut."""
        hit, back = sm(u / 0.4), sm((u - 0.5) / 0.5)
        w = (1 - hit)
        p = wound(w)
        k = hit * (1 - back)
        p.l('hips', y=0.42 * k, z=-0.1 * k).r('spine', x=-24 * k).r('chest', x=-16 * k).r('neck', x=16 * k).r('head', x=16 * k).r('jaw', x=-26 * k)
        p.rm('upperarm', x=88 * k, z=16 * k).rm('forearm', x=16 * k).rm('hand', x=-18 * k)
        return feet(p, (0.02, 0.42 * k, 0.0), (0.06 * k, -0.12 * k, 0), 0, -20 * k)

    def stagger(u):
        d, e = decay_shake(u), (1 - u) ** 1.4 * sm(u / 0.12)
        p = Pose().l('hips', y=-0.16 * e, z=-0.12 * e).r('hips', y=8 * d).r('spine', x=16 * e).r('chest', x=12 * e, y=-10 * d, z=16 * d)
        p.r('head', x=22 * e, y=30 * d, z=22 * d).r('jaw', x=-26 * e).rm('ribs', z=-34 * e)
        p.r('upperarm_R', x=36 * e, y=-34 * e).r('upperarm_L', x=16 * e, y=14 * e).r('forearm_R', x=26 * e).r('forearm_L', x=44 * e)
        return feet(buzz(p, u, 450, 14 * e), (0.05 * e, -0.24 * e, 0.05 * e), (0.05 * e, 0.02, 0))

    def death(u):
        """The wire lets go: knees, then the chest, then the face, arms folded wrong underneath."""
        a, b, c = sm(u / 0.32), sm((u - 0.24) / 0.4), sm((u - 0.5) / 0.4)
        p = Pose().rm('thigh', x=34 * a - 28 * b, y=-10 * a).rm('shin', x=-104 * a + 84 * b).rm('foot', x=-40 * b)
        p.r('hips', x=-84 * b).r('spine', x=-14 * a + 12 * b).r('chest', x=-10 * a + 6 * b, z=10 * b).r('neck', x=-12 * a + 18 * c)
        p.r('head', x=-20 * a + 34 * c, y=58 * c, z=-20 * c).r('jaw', x=-20 * b).rm('ribs', z=-24 * a - 30 * c)
        p.r('upperarm_R', x=12 * a + 150 * b, y=-16 * b).r('forearm_R', x=14 * b).r('upperarm_L', x=-10 * b, y=34 * b).r('forearm_L', x=-6 * b, y=-50 * c)
        return buzz(p, u, 900, 8 * (1 - c))

    def emerge(u):
        """Claws, then the arms bent the wrong way over the edge, then the head already looking at you."""
        e = sm((u - 0.2) / 0.8)
        p = Pose().l('hips', z=-2.5 * (1 - e)).r('chest', x=-12 * (1 - e)).r('head', x=22 * (1 - e), y=-24 * math.sin(math.pi * e)).r('jaw', x=-22 * math.sin(math.pi * u))
        for sd, s, t0 in (('_R', 1, 0.0), ('_L', -1, 0.12)):
            up = sm((u - t0) / 0.22)
            rel = sm((u - 0.62) / 0.38)
            w = Vector((s * 0.46, 0.04, 0.74))
            T = Vector((s * 0.5, 0.3, lerp(-0.75, 0.42, up)))
            q = plant(Pose(p), m, 'upperarm' + sd, 'forearm' + sd, 'hand' + sd, w * m.S, T * m.S, (s * 0.8, -1, 0.7), tilt(35))
            for b in ('upperarm', 'forearm', 'hand'):
                p[b + sd] = [v * (1 - rel) for v in q[b + sd]]
        return buzz(p, u, 900, 9)

    def howl(u):
        e = sm(u / 0.25) * (1 - sm((u - 0.82) / 0.18))
        f = 1 if int(u * 36) % 2 else -1
        p = Pose().l('hips', z=0.02 * e).r('spine', x=10 * e).r('chest', x=16 * e, y=1.5 * f * e).r('neck', x=26 * e).r('head', x=30 * e, y=3 * f * e).r('jaw', x=-46 * e)
        p.rm('ribs', z=-58 * e + 5 * f * e).rm('upperarm', y=-30 * e, x=-20 * e).rm('forearm', x=-6 * e, y=-20 * e).rm('hand', x=30 * e)
        return feet(buzz(p, u, 1200, 13 * e))

    m.clip('idle', 1600, ground(m, idle))
    m.clip('walk', 1000, ground(m, walk))
    m.clip('tell', 650, ground(m, tell))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', death_ms, ground(m, death))
    m.clip('emerge', 900, emerge)
    m.clip('howl', 1200, ground(m, howl))


@monster('static_husk')
def static_husk():
    m = Model('static_husk')
    _husk(m)
    return m


@monster('matron_static')
def matron_static():
    """The Husk at 1.4 times the size, crowned, with fire showing through the split in it."""
    m = Model('matron_static', S=1.4)

    def dress():                                          # called by _husk once the bones exist
        for j in range(11):                               # crown: thorns driven in round the skull, no two alike
            a = 2 * math.pi * j / 11
            b = Vector((0.1 * math.cos(a), 0.2 + 0.115 * math.sin(a), 2.32))
            t = b + Vector((0.09 * math.cos(a), 0.05 * math.sin(a) - 0.03, 0.13 + 0.09 * abs(hrand(j, 3))))
            m.spike(b, t, 0.016, CHALK if j % 2 else LGREY, 'head', sides=3)
        m.ring((0, 0.2, 2.325), 0.115, 0.13, GREY, 'head', r=0.013, n=11, sides=3, wob=0.1, seed=3)
        seam = [(0.0, -0.02, 1.84), (0.03, 0.0, 1.72), (-0.03, 0.0, 1.6), (0.02, -0.01, 1.46), (-0.01, -0.03, 1.32), (0.02, 0.05, 1.16), (0.0, 0.07, 1.06)]
        m.tube(seam, [0.008, 0.02, 0.03, 0.02, 0.014, 0.012, 0.005], AMBER2, ['chest', 'chest', 'chest', 'spine', 'spine', 'hips', 'hips'], sides=4, ember=1.0, glow=1.0)
        for i, z in enumerate((1.76, 1.64, 1.52)):
            for s in (-1, 1):
                m.tube([(0, 0.0, z), (s * 0.08, -0.01, z + 0.03 * hrand(i, s + 2)), (s * 0.13, -0.05, z - 0.03)], [0.018, 0.014, 0.004], AMBER2, 'chest', sides=3, ember=1.0, glow=1.0)
        for s in (-1, 1):
            sd = '_R' if s > 0 else '_L'
            m.tube([(s * 0.13, 0.055, 0.95), (s * 0.15, 0.085, 0.8), (s * 0.17, 0.13, 0.66)], [0.006, 0.015, 0.006], AMBER2, 'thigh' + sd, sides=3, ember=1.0, glow=1.0)
        m.ell((0, 0.262, 2.0), (0.03, 0.02, 0.06), AMBER2, 'jaw', seg=5, rings=3, ember=1.0, glow=1.0)
    m._dress = dress
    _husk(m, death_ms=2000)
    return m


# =================================================================== GRINNING MAN
@monster('grinning_man')
def grinning_man():
    """A coat with nobody in it, held open from the inside by long fingers, so that the face in there can look out."""
    m = Model('grinning_man')
    m.bone('hips', (0, 0, 0.5))
    m.bone('spine', (0, 0.0, 0.95), 'hips')
    m.bone('chest', (0, -0.02, 1.35), 'spine')
    m.bone('neck', (0, 0.06, 1.7), 'chest')
    m.bone('head', (0, 0.16, 1.8), 'neck')
    m.bones_m('coat', (0.44, 0.16, 1.0), 'spine')
    m.bones_m('hem', (0.2, 0.0, 0.62), 'hips')
    m.bone('face', (0, 0.22, 1.02), 'spine')
    m.bone('jaw', (0, 0.34, 0.98), 'face')
    m.bone('eye_L', (-0.06, 0.52, 1.12), 'face')
    m.bone('eye_R', (0.06, 0.52, 1.12), 'face')
    m.bones_m('grin', (0.1, 0.46, 0.98), 'face')
    m.bones_m('upperarm', (0.24, 0.0, 1.5), 'chest')
    m.bones_m('forearm', (0.36, -0.04, 1.06), 'upperarm')
    m.bones_m('hand', (0.22, 0.4, 1.06), 'forearm')

    def cb(p):
        if p.z > 1.3:
            return 'chest'
        if p.z > 0.7:
            return 'spine'
        return 'hips' if abs(p.x) < 0.08 else ('hem_R' if p.x > 0 else 'hem_L')

    # the coat: round-shouldered, stooped, hem torn to ribbons
    secs = [((0, 0.0, 0.0), 0.64, 0.46), ((0, 0.0, 0.3), 0.58, 0.42), ((0, 0.0, 0.7), 0.5, 0.36), ((0, -0.01, 1.05), 0.44, 0.32),
            ((0, -0.04, 1.35), 0.38, 0.28), ((0, -0.04, 1.56), 0.32, 0.25), ((0, 0.0, 1.7), 0.18, 0.18), ((0, 0.07, 1.78), 0.08, 0.09)]
    m.loft(secs, INK, cb, sides=16, zfn=lambda i, j: (0.2 + 0.08 * hrand(j, 4)) if (i == 0 and j % 2) else 0.0, phase=math.pi / 2)
    for k in range(9):                                    # folds down the back and sides
        a = math.radians(70 + 27.5 * k)
        pts = []
        for i in (1, 2, 3, 4, 5):
            (cx, cy, z), rx, ry = secs[i]
            w = a + 0.06 * hrand(k * 5 + i, 7)
            pts.append((rx * 1.01 * math.sin(w), cy + ry * 1.01 * math.cos(w), z))
        m.tube(pts, [0.02, 0.014, 0.01, 0.012, 0.004], CHAR if k % 3 else GREY, cb, sides=3)
    # head: small, dropped forward, no face at all under the brim
    m.ell((0, 0.17, 1.82), (0.085, 0.095, 0.11), BLACK, 'head', seg=8, rings=4)
    m.loft([((0, 0.18, 1.885), 0.29, 0.27), ((0, 0.18, 1.9), 0.3, 0.28), ((0, 0.17, 1.925), 0.14, 0.14), ((0.01, 0.14, 2.03), 0.115, 0.115), ((0.02, 0.13, 2.1), 0.125, 0.12), ((0.02, 0.13, 2.085), 0.06, 0.06)],
           CHAR, 'head', sides=11)
    m.ring((0, 0.18, 1.892), 0.3, 0.28, GREY, 'head', r=0.011, n=11, sides=3, wob=0.03, seed=2)

    # front panels, parted round the face and hinged at the sides
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        rows = []
        for z, xi, yi, xo, yo in ((1.6, 0.03, 0.24, 0.25, 0.14), (1.36, 0.11, 0.33, 0.36, 0.15), (1.12, 0.19, 0.42, 0.43, 0.18), (0.94, 0.19, 0.44, 0.46, 0.18),
                                  (0.7, 0.1, 0.44, 0.5, 0.2), (0.35, 0.03, 0.47, 0.55, 0.22), (0.08 + 0.05 * s, 0.05, 0.52, 0.52, 0.26)):
            rows.append(((s * xi, yi, z), (s * xo, yo, z + (0.1 if z < 0.2 else 0))))
        sheet(m, rows, 0.02, CHAR, 'coat' + sd, edge=LGREY)
        for i in (1, 3):                                  # torn slits
            a, b = Vector(rows[i][0]).lerp(Vector(rows[i][1]), 0.55), Vector(rows[i + 2][0]).lerp(Vector(rows[i + 2][1]), 0.5)
            m.tube([a + Vector((0, 0.03, 0)), a.lerp(b, 0.5) + Vector((s * 0.02, 0.045, 0)), b + Vector((0, 0.03, 0))], [0.003, 0.01, 0.003], GREY, 'coat' + sd, sides=3)
        # arms folded inside; only the fingers show, hooked round the cloth
        m.tube([(s * 0.24, 0.0, 1.5), (s * 0.36, -0.04, 1.06)], [0.045, 0.032], CHAR, 'upperarm' + sd, sides=4)
        m.tube([(s * 0.36, -0.04, 1.06), (s * 0.22, 0.4, 1.06)], [0.034, 0.026], CHAR, 'forearm' + sd, sides=4)
        for f in range(4):
            z = 1.13 - 0.05 * f
            q = [(s * 0.215, 0.4, 1.08 - 0.015 * f), (s * 0.175, 0.465, z), (s * 0.235, 0.485, z - 0.005), (s * 0.3, 0.455, z - 0.02)]
            m.tube(q[:3], [0.017, 0.019, 0.016], LGREY, 'hand' + sd, sides=4)
            m.spike(q[2], Vector(q[3]) + Vector((s * 0.05 * (1 if f in (1, 2) else 0), 0, -0.02)), 0.017, CHALK, 'hand' + sd, sides=4)

    # the face: a long pale mask with the skin pulled back to the ears
    Y = 0.38
    m.ell((0, 0.27, 1.03), (0.2, 0.14, 0.26), BLACK, 'spine', seg=9, rings=5)
    m.loft([((0, Y, 0.985), 0.15, 0.1), ((0, Y + 0.005, 1.045), 0.152, 0.118), ((0, Y, 1.12), 0.126, 0.115), ((0, Y - 0.005, 1.2), 0.128, 0.118),
            ((0, Y - 0.02, 1.29), 0.1, 0.1), ((0, Y - 0.04, 1.345), 0.04, 0.05)], CHALK, 'face', sides=11, phase=math.pi / 2)
    m.loft([((0, Y + 0.0, 0.75), 0.03, 0.035), ((0, Y + 0.01, 0.78), 0.075, 0.075), ((0, Y, 0.85), 0.115, 0.095), ((0, Y - 0.01, 0.9), 0.125, 0.09)], CHALK, 'jaw', sides=11, phase=math.pi / 2)
    m.ell((0, Y + 0.005, 0.94), (0.135, 0.085, 0.075), BLACK, 'face', seg=10, rings=4)
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.ell((s * 0.062, 0.482, 1.13), (0.046, 0.03, 0.044), BLACK, 'face', seg=8, rings=4)
        m.ell((s * 0.056, 0.51, 1.125), 0.008, WHITE, 'eye' + sd, seg=4, rings=2, eye=1.0)
        m.tube([(s * 0.02, 0.502, 1.168), (s * 0.065, 0.489, 1.186), (s * 0.125, 0.445, 1.2)], [0.004, 0.011, 0.002], INK, 'face', sides=3)   # slashed brow
        m.tube([(s * 0.012, 0.503, 1.06), (s * 0.02, 0.5, 1.035)], 0.007, BLACK, 'face', sides=3)
        # the smile carries on up the cheek as a split
        m.tube([(s * 0.1, 0.462, 0.965), (s * 0.145, 0.415, 1.01), (s * 0.158, 0.375, 1.075)], [0.02, 0.013, 0.003], BLACK, 'grin' + sd, sides=4)
        for k in range(3):                                # creases round it
            m.tube([(s * (0.085 + 0.022 * k), 0.482 - 0.018 * k, 1.05 + 0.01 * k), (s * (0.112 + 0.016 * k), 0.462 - 0.025 * k, 1.01 + 0.01 * k)], 0.0045, GREY, 'grin' + sd, sides=3)

    def arc(x):
        return 0.95 + 0.06 * (x / 0.13) ** 2, 0.492 - 0.075 * (x / 0.13) ** 2
    m.tube([(x, arc(x)[1] - 0.05, arc(x)[0] - 0.004) for x in (-0.142, -0.11, -0.07, -0.03, 0.03, 0.07, 0.11, 0.142)],
           [0.012, 0.036, 0.047, 0.05, 0.05, 0.047, 0.036, 0.012], BLACK, 'face', sides=6)
    for t in range(11):                                   # 11 teeth, never 12, all too long
        x = -0.12 + 0.024 * t
        z, y = arc(x)
        m.box((x, y + 0.004, z - 0.004), (0.017, 0.02, (0.086 + 0.01 * hrand(t, 3)) * (1 - 0.45 * (x / 0.13) ** 2)), CHALK, 'face', rot=(0, 0, -x * 260))
    for t in range(9):
        x = -0.092 + 0.023 * t
        m.box((x, 0.481 - 0.06 * (x / 0.12) ** 2, 0.892 + 0.025 * (x / 0.12) ** 2), (0.016, 0.014, 0.05 + 0.01 * hrand(t, 5)), CHALK, 'jaw', rot=(0, 0, -x * 240))

    HAND = Vector((0.22, 0.4, 1.06))

    def hands(p, r=(0, 0, 0), l=(0, 0, 0), hold=1.0, Hr=0, Hl=0):
        """Offsets from the rest grip (x outward). hold = how far each hand rides along with its panel."""
        for sd, s, o, hd in (('_R', 1, r, Hr), ('_L', -1, l, Hl)):
            w = Vector((s * HAND.x, HAND.y, HAND.z))
            M = world(m, p, 'coat' + sd)
            B = world(m, p, 'spine')
            t = (M @ w) * hold + (B @ w) * (1 - hold) + Vector((s * o[0], o[1], o[2]))
            R = Quaternion((0, 0, 1), math.radians(-s * hd)).to_matrix()
            plant(p, m, 'upperarm' + sd, 'forearm' + sd, 'hand' + sd, w, t, (s, -0.6, -0.3), (M.to_3x3() if hold > 0.5 else B.to_3x3()) @ R)
        return p

    def idle(u):
        """The coat hangs dead still. The face turns until it is looking straight at you, and a finger lifts and settles."""
        p = Pose().r('hips', y=1.2 * cyc(u)).rm('hem', x=2 * cyc(u, 1, -0.15)).r('chest', x=-2 + cyc(u))
        e = sm((u - 0.1) / 0.3) * (1 - sm((u - 0.86) / 0.12))
        k = flick(u, 1400, 8)
        p.r('face', y=8 * e + 2 * (k in (6, 7)), z=-4 * e).l('face', y=0.02 * e).lm('grin', z=0.012 * e, x=0.006 * e).r('jaw', x=-4 * e)
        p.r('head', x=-10, y=-9 * e).rm('coat', z=-3 * e)
        return hands(p, (0, 0, 0.012 * (k in (3, 4))))

    def glide(u, lean, sway, out):
        """No legs, no bob: the cloth moves and the face stays level in the air."""
        s = cyc(u)
        p = Pose().r('hips', y=2.2 * s).r('spine', x=lean, y=-1.2 * s).r('chest', x=lean * 0.8)
        p.r('hem_R', x=-lean * 1.2 + sway * cyc(u, 1, -0.15), y=2 * s).r('hem_L', x=-lean * 1.2 - sway * cyc(u, 1, -0.15), y=2 * s)
        p.r('head', x=-lean * 0.6 - 8 + 3 * cyc(u, 2), y=5 * cyc(u, 1, -0.2))
        p.r('face', x=-lean, y=-1 * s).l('face', y=0.05 * out).r('jaw', x=-14 * out).lm('grin', z=0.012 * out).rm('coat', z=-16 * out)
        return p

    def walk(u):
        return hands(glide(u, -5, 7, 0.0))

    def run(u):
        """Tipped right over, face out in front with its mouth open, one hand already reaching."""
        p = glide(u, -17, 12, 1.0)
        return hands(p, (0.2, 0.3 + 0.06 * cyc(u), -0.2), (0.2, 0.2 - 0.06 * cyc(u), -0.26), 0.0, -65, -65)

    def opened(p, e, g):
        """The fingers haul the coat wide; the head on top goes limp, because it was never the head."""
        p.l('hips', z=-0.05 * e).r('spine', x=5 * e).r('chest', x=6 * e).rm('coat', z=-74 * e).rm('hem', y=-7 * e)
        p.r('neck', x=-26 * e).r('head', x=-34 * e, y=24 * e)
        p.l('face', y=0.2 * e, z=0.05 * e).r('face', x=-8 * e).r('jaw', x=-30 * g).l('jaw', z=-0.07 * g).lm('grin', x=0.022 * g, z=0.035 * g)
        return p

    def tell(u):
        e, g = sm(u / 0.5), sm((u - 0.25) / 0.6)
        p = opened(Pose(), e, g)
        if u < 1:
            j = step(u, 750, 15)
            p.r('face', y=3.5 * hrand(j, 2) * g, z=3 * hrand(j, 4) * g)
        return hands(p, (0.05 * e, 0.0, 0.16 * e), (0.05 * e, 0.0, 0.16 * e))

    def strike(u):
        """The face comes out of the coat at you, and the hands close behind it."""
        hit, back = sm(u / 0.4), sm((u - 0.5) / 0.5)
        k, w = hit * (1 - back), 1 - back
        p = opened(Pose(), w, w * (1 - 0.8 * sm((u - 0.3) / 0.12)))
        p.l('hips', y=0.4 * k).r('spine', x=-20 * k).l('face', y=0.36 * k, z=0.05 * k).r('face', x=16 * k)
        return hands(p, (lerp(0.05 * w, 0.06, k), 0.55 * k, 0.16 * w - 0.14 * k), (lerp(0.05 * w, 0.06, k), 0.55 * k, 0.16 * w - 0.14 * k), 1.0 if k < 0.05 else 1 - k, 0, 0)

    def stagger(u):
        d, e = decay_shake(u), (1 - u) ** 1.4 * sm(u / 0.12)
        p = Pose().r('hips', y=9 * d, x=7 * e).r('chest', y=-9 * d, x=8 * e).r('head', y=26 * d, x=14 * e).rm('coat', z=-20 * e).rm('hem', x=9 * d)
        p.r('face', y=26 * d, z=10 * d).l('face', y=-0.05 * e).r('jaw', x=-22 * e)
        return hands(p, (0.02, 0, 0.05 * e), (0.02, 0, -0.05 * e))

    def death(u):
        """The coat empties downward. The hat lands beside it, and the face lies on the cloth, still smiling."""
        a, b = sm(u / 0.75), sm((u - 0.3) / 0.6)
        p = Pose().l('hips', z=-1.22 * a).rm('coat', z=-70 * b).r('chest', x=-14 * a).r('neck', x=-20 * a)
        p.l('head', z=-0.3 * b, y=0.3 * b, x=0.42 * b).r('head', x=24 * b, y=20 * b)
        p.l('face', z=0.46 * a, y=0.2 * b).r('face', x=74 * b, y=14 * b).r('jaw', x=-12 * b).lm('grin', z=0.02 * b)
        return hands(p, (0.12 * b, 0.1 * b, 0.42 * a), (0.02 * b, 0.02 * b, 0.32 * a))

    def freeze(u):
        """Caught mid-reach."""
        p = glide(0.3, -9, 9, 0.5).r('face', z=6, y=5)
        return hands(p, (0.18, 0.32, -0.16), (0.08, 0.02, -0.03), 0.0, -65, 0)

    def peek(u):
        """Fingers round the corner, then the hat, then the face, upside of level."""
        e = sm(u / 0.35) * (1 - sm((u - 0.76) / 0.24))
        g = sm((u - 0.35) / 0.25) * (1 - sm((u - 0.72) / 0.1))
        p = Pose().l('hips', x=-0.3 * e).r('hips', y=-15 * e).r('chest', y=-10 * e).r('head', y=-10 * e)
        p.r('face', y=22 * e + 16 * g).l('face', y=0.05 * e, x=-0.05 * e).lm('grin', z=0.025 * g, x=0.012 * g).r('jaw', x=-10 * g)
        return hands(p, (0, 0, 0), (0.14 * e, 0.06 * e, 0.2 * e))

    m.clip('idle', 1400, ground(m, idle))
    m.clip('walk', 1000, ground(m, walk))
    m.clip('run', 600, ground(m, run))
    m.clip('tell', 750, ground(m, tell))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, death)
    m.clip('freeze', 0, ground(m, freeze))
    m.clip('peek', 1800, ground(m, peek))
    m.clip('retreat', 1000, ground(m, lambda u: hands(glide(1 - u, 7, 9, 0.0).r('face', x=-4))))
    return m


def foot2(p, m, b1, b2, rest, target, pole):
    """Two-bone leg to a world target (unscaled units); set the trunk first."""
    M = world(m, p, m.bones[m.bix[b1]][2]).inverted()
    ik2(p, m, b1, b2, Vector(rest) * m.S, M @ (Vector(target) * m.S), M.to_3x3() @ Vector(pole))
    return p


def swing(u, ph, duty, stride, lift):
    """Foot offset (forward, up) for one leg: on the floor for `duty` of the cycle, then a quick step."""
    t = (u + ph) % 1.0
    if t < duty:
        return stride * (0.5 - t / duty), 0.0
    q = (t - duty) / (1 - duty)
    return stride * (sm(q) - 0.5), lift * math.sin(math.pi * q)


# =================================================================== MIMIC
@monster('mimic')
def mimic():
    """Eight legs like the bones of two hands, and a small body slung between them that never moves while they do."""
    m = Model('mimic')
    m.bone('hips', (0, 0.05, 0.42))
    m.bone('abdomen', (0, -0.12, 0.45), 'hips')
    m.bone('head', (0, 0.22, 0.44), 'hips')
    m.bone('eyes', (0, 0.42, 0.52), 'head')
    m.bones_m('fang', (0.05, 0.4, 0.42), 'head')
    LEG = [(0.18, 0.46, 0.76), (0.09, 0.2, 0.32), (0.0, -0.16, -0.26), (-0.08, -0.44, -0.7)]     # attach y, knee y, foot y
    KN, FT = {}, {}
    for i, (ay, ky, fy) in enumerate(LEG, 1):
        for s, sd in ((1, '_R'), (-1, '_L')):
            g = 1.16 if (i == 4 and s > 0) else 1.0       # one leg is a little too long
            a = Vector((s * 0.09, ay, 0.43))
            k = Vector((s * 0.4 * g, ky * g, (0.88 if i in (1, 4) else 0.95) * g))
            f = Vector((s * (0.62 if i in (1, 4) else 0.74) * g, fy * g, 0.0))
            KN[i, sd], FT[i, sd] = k, f
            U, L = 'leg_%d_upper%s' % (i, sd), 'leg_%d_lower%s' % (i, sd)
            m.bone(U, a, 'hips')
            m.bone(L, k, U)
            m.tube([a, a.lerp(k, 0.45) + Vector((0, 0, 0.09)), k], [0.024, 0.018, 0.03], GREY, U, sides=4)
            m.ell(k, 0.033, GREY, L, seg=5, rings=3)
            j = k.lerp(f, 0.42) + Vector((s * 0.07, 0, 0.05))     # second knuckle
            m.tube([k, k.lerp(j, 0.5), j], [0.028, 0.016, 0.026], CHAR, L, sides=4)
            m.tube([j, j.lerp(f, 0.6) + Vector((s * 0.03, 0, 0)), f], [0.026, 0.017, 0.004], LGREY, L, sides=4)
            m.spike(j, j + Vector((s * 0.09, 0, 0.07)), 0.013, GREY, L)
            m.spike(k, k + Vector((s * 0.04, 0, 0.09)), 0.014, GREY, L)
    # body: little of it, and most of that is throat
    m.ell((0, 0.06, 0.43), (0.12, 0.19, 0.09), INK, 'hips', seg=8, rings=4)
    m.tube([(0, -0.08, 0.45), (0, -0.2, 0.5), (0, -0.4, 0.56), (0, -0.62, 0.5), (0, -0.76, 0.36)], [0.03, 0.14, 0.18, 0.12, 0.012], INK, 'abdomen', sides=9)
    for k in range(6):                                    # hatched like ribs through skin
        y, r = -0.2 - 0.085 * k, (0.142, 0.165, 0.181, 0.172, 0.145, 0.115)[k]
        zc = (0.5, 0.526, 0.55, 0.553, 0.53, 0.505)[k]
        m.tube([(r * math.sin(a), y - 0.03 * math.cos(a), zc + r * math.cos(a)) for a in (-2.0, -1.2, -0.45, 0.45, 1.2, 2.0)],
               [0.004, 0.013, 0.016, 0.016, 0.013, 0.004], LGREY if k % 2 else GREY, 'abdomen', sides=3)
    for k in range(5):
        m.spike((0, -0.24 - 0.1 * k, 0.66), (0.03 * hrand(k, 3), -0.33 - 0.1 * k, 0.8 + 0.03 * hrand(k, 5)), 0.012, GREY, 'abdomen')
    # face: a bone plate with six pits in it, a point of light at the bottom of each
    m.tube([(0, 0.2, 0.47), (0, 0.32, 0.5), (0, 0.42, 0.5)], [0.05, 0.1, 0.08], CHAR, 'head', sides=7)
    prism(m, (0, 0.44, 0.5), (1, 0, 0), (0, -0.12, 1), [(-0.15, 0.1), (-0.115, -0.03), (-0.045, -0.15), (0.035, -0.15), (0.105, -0.04), (0.155, 0.11), (0.14, 0.185), (0.0, 0.15), (-0.13, 0.19)],
          0.035, LGREY, 'head')
    for r_, z in ((0, 0.565), (1, 0.462)):                # 3 by 2: slanted slits, the outer pair much the biggest
        for c in (-1, 0, 1):
            x, zz = c * (0.088 if r_ == 0 else 0.058), z + 0.028 * abs(c)
            w, h = ((0.021, 0.034) if c == 0 else (0.024, 0.046)) if r_ == 0 else ((0.014, 0.026) if c == 0 else (0.017, 0.03))
            y = 0.458 - 0.12 * (zz - 0.5)
            m.ell((x, y, zz), (w, 0.014, h), BLACK, 'head', seg=6, rings=4, rot=(0, 38 * c, 0))
            m.ell((x * 0.93, y + 0.015, zz - 0.008), 0.0085, WHITE, 'eyes', seg=4, rings=2, eye=1.0)
    m.tube([(0.03, 0.441, 0.655), (0.05, 0.449, 0.615), (0.032, 0.458, 0.54), (0.042, 0.464, 0.49)], [0.006, 0.005, 0.005, 0.001], BLACK, 'head', sides=3)   # crack
    m.ell((0, 0.35, 0.39), (0.075, 0.09, 0.06), BLACK, 'head', seg=7, rings=4)
    for j in range(7):                                    # ring of needles inside, hidden until the fangs part
        a = math.pi * (j + 0.5) / 7 + math.pi
        o = Vector((0.062 * math.cos(a), 0.41, 0.395 + 0.05 * math.sin(a)))
        m.spike(o, o + Vector((-0.03 * math.cos(a), 0.03, -0.025 * math.sin(a))), 0.007, CHALK, 'head')
    for s, sd in ((1, '_R'), (-1, '_L')):                 # fangs as long as the head
        m.tube([(s * 0.055, 0.38, 0.43), (s * 0.075, 0.46, 0.4), (s * 0.06, 0.5, 0.31)], [0.03, 0.036, 0.024], CHAR, 'fang' + sd, sides=5)
        m.tube([(s * 0.06, 0.5, 0.31), (s * 0.045, 0.505, 0.23), (s * 0.015, 0.47, 0.14)], [0.024, 0.016, 0.002], CHALK, 'fang' + sd, sides=4)

    PH = {}
    for i in range(1, 5):                                 # the steps ripple down each side instead of marching
        PH[i, '_R'], PH[i, '_L'] = 0.22 * i, 0.22 * i + 0.5

    def feet(p, off=None, z0=None):
        """off(i, side) -> (outward, forward, up) from each foot's rest place."""
        for (i, sd), f in FT.items():
            s = 1 if sd == '_R' else -1
            o = off(i, sd) if off else (0, 0, 0)
            t = f + Vector((s * o[0], o[1], o[2]))
            foot2(p, m, 'leg_%d_upper%s' % (i, sd), 'leg_%d_lower%s' % (i, sd), f, t, (s * 0.35, 0.25 * f.y, 1.0))
        return p

    def idle(u):
        """Nothing moves but one leg, which feels the floor in front of it. The fangs work."""
        k = flick(u, 1200, 10)
        p = Pose().r('abdomen', x=3 * cyc(u)).rm('fang', y=5 * (k in (2, 3, 8)), x=6 * (k in (3, 8))).r('head', y=9 * (k in (5, 6, 7)))
        e = sm((u - 0.3) / 0.2) * (1 - sm((u - 0.72) / 0.12))
        tap = 0.05 * abs(math.sin(u * math.pi * 14)) * e
        return feet(p, lambda i, sd: (-0.1 * e, 0.1 * e, 0.14 * e - tap) if (i, sd) == (1, '_L') else (0, 0, 0))

    def gait(u, stride=0.34, lift=0.17, low=0.0, back=False):
        p = Pose().l('hips', z=-0.05 - low).r('abdomen', z=4 * cyc(u), x=4).r('head', x=4)
        d = -1 if back else 1

        def off(i, sd):
            y, z = swing(d * u, PH[i, sd], 0.62, stride, lift)
            return 0.03, y, z
        return feet(p, off)

    def spread(p, e, u=1.0):
        """Wind-up pose: belly on the floor, twice as wide, front legs up, fangs open."""
        f = (1 if int(u * 14) % 2 else -1) * (u < 1)
        p.l('hips', z=-0.24 * e, y=-0.1 * e).r('hips', x=8 * e, y=1.6 * f * e).r('abdomen', x=-34 * e).r('head', x=10 * e)
        p.r('fang_R', y=-58 * e, x=34 * e).r('fang_L', y=58 * e, x=34 * e)

        def off(i, sd):
            if i == 1:
                return 0.02 * e, 0.0, (1.28 + 0.03 * f) * e
            return 0.2 * e, (0.06 if i == 2 else -0.04) * e, 0.0
        return p, off

    def tell(u):
        p, off = spread(Pose(), sm(u / 0.6), u)
        return feet(p, off)

    def strike(u):
        """It jumps the gap flat, front legs stabbing past you, and the fangs shut."""
        hit, back = sm(u / 0.4), sm((u - 0.5) / 0.5)
        k = hit * (1 - back)
        p, o0 = spread(Pose(), 1 - hit)
        p.l('hips', y=0.42 * k, z=0.06 * k).r('hips', x=-8 * k).r('head', x=8 * k).r('fang_R', x=22 * k, y=8 * k).r('fang_L', x=22 * k, y=-8 * k)

        def off(i, sd):
            a = o0(i, sd)
            b = {1: (-0.24, 0.5, 0.05), 2: (-0.1, 0.42, 0.0), 3: (0.02, 0.2, 0.0), 4: (0.0, 0.1, 0.0)}[i]
            return tuple(a[j] + b[j] * k for j in range(3))
        return feet(p, off)

    def stagger(u):
        d, e = decay_shake(u), (1 - u) ** 1.4 * sm(u / 0.12)
        p = Pose().l('hips', y=-0.2 * e, z=-0.08 * e).r('hips', y=20 * d, x=14 * e, z=12 * d).r('abdomen', z=22 * d).r('head', y=20 * d)
        p.r('fang_R', y=-30 * e).r('fang_L', y=30 * e)
        return feet(p, lambda i, sd: (-0.16 * e, -0.1 * e, (0.4 if i == 1 else 0.14 if i == 3 else 0.0) * e))

    def death(u):
        """Tips over and closes, like a hand."""
        a, c = sm(u / 0.45), sm((u - 0.3) / 0.6)
        p = Pose().r('hips', y=168 * a).r('abdomen', x=-26 * c).r('head', x=-18 * c).r('fang_R', y=-30 * a + 20 * c).r('fang_L', y=30 * a - 20 * c)
        for i in range(1, 5):
            k = sm((u - 0.3 - 0.05 * i) / 0.5)
            t = 1 if (u < 1 and int(u * 27) % 5 == i % 5) else 0        # each leg twitches in turn
            p.rm('leg_%d_upper' % i, y=34 * k + 7 * t).rm('leg_%d_lower' % i, y=(66 + 7 * i) * k - 12 * t)
        return p

    def ceiling(u):
        """Origin is the point it hangs from. The head has turned right round to look down."""
        p = gait(u, 0.2, 0.13)
        p.l('hips', z=0.14 + 0.02 * cyc(u)).r('head', x=34, y=8 * cyc(u))
        feet(p, lambda i, sd: (0.03,) + swing(u, PH[i, sd], 0.62, 0.2, 0.13))
        return p.r('root', y=180)

    def drop(u):
        """Falls with every leg open, rights itself, lands."""
        a, st = sm(u / 0.75), math.sin(min(1.0, u / 0.85) * math.pi)
        w = 1 - sm(u / 0.4)
        p = Pose().l('hips', z=(0.14 - 0.05) * w - 0.16 * math.exp(-((u - 0.88) / 0.07) ** 2)).r('head', x=34 * w).r('abdomen', x=4 * w - 20 * st)
        p.r('fang_R', y=-46 * st).r('fang_L', y=46 * st)
        feet(p, lambda i, sd: ((0.03 * w + 0.16 * st,) + tuple(v * w for v in swing(0, PH[i, sd], 0.62, 0.2, 0.13))) if not st > 0.02 else
             (0.03 * w + 0.16 * st, swing(0, PH[i, sd], 0.62, 0.2, 0.13)[0] * w, swing(0, PH[i, sd], 0.62, 0.2, 0.13)[1] * w + 0.3 * st))
        return p.r('root', y=180 * (1 - a))

    def break_out(u):
        """The disguise break: a tight knot of legs that opens a finger at a time."""
        w = 1 - sm(u / 0.9)
        p = Pose().l('hips', z=-0.2 * w).r('abdomen', x=58 * w).r('head', x=-30 * w).r('fang_R', y=-50 * math.sin(math.pi * u)).r('fang_L', y=50 * math.sin(math.pi * u))

        def off(i, sd):
            k = 1 - sm((u - 0.07 * i - (0.06 if sd == '_L' else 0)) / 0.6)
            f = FT[i, sd]
            return -(abs(f.x) - 0.1) * k, -f.y * 0.78 * k, 0.0
        return feet(p, off)

    m.clip('idle', 1200, ground(m, idle))
    m.clip('spider_idle', 1200, ground(m, idle))
    m.clip('walk', 800, ground(m, gait))
    m.clip('tell', 450, ground(m, tell))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death))
    m.clip('ceiling', 1000, ceiling)
    m.clip('drop', 350, drop)
    m.clip('retreat', 800, ground(m, lambda u: gait(u, 0.36, 0.15, 0.08, True).r('head', x=8)))
    m.clip('break', 300, ground(m, break_out))
    return m


# =================================================================== SPIRAL HOUND / ALPHA
def _hound(m, alpha=False, death_ms=900):
    """A starved dog wound out of one wire: hollow, higher at the elbows than the back, with too much jaw."""
    m.bone('hips', (0, -0.42, 0.74))
    m.bone('chest', (0, 0.0, 0.76), 'hips')
    m.bone('neck', (0, 0.3, 0.84), 'chest')
    m.bone('neck_2', (0, 0.44, 0.84), 'neck')
    m.bone('head', (0, 0.58, 0.8), 'neck_2')
    m.bone('jaw', (0, 0.62, 0.76), 'head')
    m.bone('eye_R', (0.06, 0.74, 0.84), 'head')
    m.bone('hackles', (0, 0.16, 0.96), 'chest')
    m.bone('tail_1', (0, -0.6, 0.76), 'hips')
    m.bone('tail_2', (0, -0.76, 0.62), 'tail_1')
    LEG = {'front': ((0.12, 0.2, 0.8), (0.27, 0.02, 1.1), (0.25, 0.3, 0.0), 'chest'), 'back': ((0.09, -0.46, 0.76), (0.25, -0.34, 1.02), (0.24, -0.6, 0.0), 'hips')}
    for e, (a, k, f, par) in LEG.items():
        m.bones_m('leg_%s_upper' % e, a, par)
        m.bones_m('leg_%s_lower' % e, k, 'leg_%s_upper' % e)

    def bb(p):
        return 'chest' if p[1] > -0.2 else 'hips'
    # the coil: deep at the ribs, almost nothing at the waist, and you can see through it
    n, turns = (46, 7.5) if not alpha else (60, 9.5)

    def girth(t):
        return (0.075 + 0.02 * math.cos(t * 9)) * (1 - sm((t - 0.3) / 0.35)) + (0.17 + 0.03 * math.sin((t - 0.4) * 5)) * sm((t - 0.3) / 0.35)
    for w in ((0.0, math.pi) if alpha else (0.0,)):
        pts, bn = [], []
        for i in range(n):
            t = i / (n - 1)
            th, r = t * turns * 2 * math.pi + w, girth(t) * (0.55 if t > 0.96 else 1) + 0.008 * hrand(i, 3)
            q = (0.82 * r * math.cos(th), -0.6 + 0.92 * t, 0.8 - 0.4 * r + 1.15 * r * math.sin(th))
            pts.append(q)
            bn.append(bb(q))
        m.tube(pts, 0.015, LGREY if w == 0 else GREY, bn, sides=3)
    m.tube([(0, -0.62, 0.78), (0, -0.4, 0.84), (0, -0.18, 0.85), (0, 0.05, 0.93), (0, 0.24, 0.94), (0, 0.34, 0.88)], [0.02, 0.034, 0.028, 0.034, 0.034, 0.03],
           CHAR, ['hips', 'hips', 'hips', 'chest', 'chest', 'chest'], sides=4)
    m.ell((0, 0.08, 0.76), (0.08, 0.2, 0.11), BLACK, 'chest', seg=6, rings=4)
    m.tube([(0, 0.26, 0.86), (0, 0.44, 0.84)], [0.05, 0.04], INK, 'neck', sides=5)
    m.tube([(0, 0.42, 0.84), (0, 0.6, 0.82)], [0.042, 0.05], INK, 'neck_2', sides=5)
    for i in range(4 if not alpha else 6):                # wire wound tight round the neck
        y = 0.3 + (0.26 * i / (3 if not alpha else 5))
        m.ring((0, y, 0.855 - 0.03 * i / 3), 0.055, 0.058, GREY, 'neck' if y < 0.43 else 'neck_2', r=0.009, n=6, sides=3, axis='y', wob=0.08, seed=i)
    # head: a long dry skull split to the ears
    m.tube([(0, 0.56, 0.83), (0, 0.66, 0.855), (0, 0.76, 0.835), (0, 0.88, 0.8), (0, 1.02, 0.785)], [0.045, 0.082, 0.066, 0.046, 0.026], LGREY, 'head', sides=6)
    m.tube([(0, 0.6, 0.765), (0, 0.78, 0.735), (0, 0.98, 0.735)], [0.045, 0.034, 0.016], GREY, 'jaw', sides=5)
    m.tube([(0, 0.6, 0.79), (0, 0.78, 0.775), (0, 0.92, 0.765)], [0.045, 0.034, 0.014], BLACK, 'head', sides=5)
    for s, sd in ((1, '_R'), (-1, '_L')):
        m.ell((s * 0.052, 0.735, 0.858), (0.026, 0.034, 0.026), BLACK, 'head', seg=6, rings=4)
        m.tube([(s * 0.07, 0.62, 0.86), (s * 0.075, 0.7, 0.885), (s * 0.045, 0.79, 0.868)], [0.012, 0.016, 0.004], LGREY, 'head', sides=3)   # brow ridge
        m.spike((s * 0.06, 0.62, 0.89), (s * 0.12, 0.44, 0.98), 0.026, GREY, 'head', sides=3)      # ears laid back
        for j in range(6):                                # the chalk line of the jaw: needles, all different
            y = 0.68 + 0.058 * j
            w = 0.05 - 0.006 * j
            m.spike((s * w, y, 0.79 - 0.004 * j), (s * w * 1.05, y + 0.012, 0.735 - 0.02 * abs(hrand(j, s + 4)) - (0.03 if j == 4 else 0)), 0.0085, CHALK, 'head')
            m.spike((s * (w - 0.014), y + 0.02, 0.745), (s * (w - 0.01), y + 0.02, 0.795 + 0.015 * hrand(j, s + 7)), 0.0075, CHALK, 'jaw')
    m.ell((0.068, 0.752, 0.86), 0.0115 if alpha else 0.0105, WHITE, 'eye_R', seg=5, rings=3, eye=1.0)
    m.tube([(-0.02, 0.7, 0.915), (-0.085, 0.735, 0.87), (-0.07, 0.78, 0.82)], 0.008, GREY, 'head', sides=3)     # the other socket is wired shut
    m.tube([(-0.075, 0.69, 0.84), (-0.082, 0.735, 0.862), (-0.04, 0.79, 0.88)], 0.008, GREY, 'head', sides=3)
    for k in range(5):                                    # 5 whiskers of wire pushed through the snout
        s = 1 if k % 2 else -1
        b = Vector((s * 0.03, 0.96 - 0.03 * k, 0.79))
        m.tube([b, b + Vector((s * 0.07, -0.05, 0.03 * hrand(k, 5) - 0.03)), b + Vector((s * (0.1 + 0.03 * hrand(k, 8)), -0.17, 0.08 * hrand(k, 9) - 0.05))],
               [0.006, 0.005, 0.002], GREY, 'head', sides=3)
    for k in range(7 if not alpha else 9):                # hackles
        y = 0.3 - 0.07 * k
        b = Vector((0.02 * hrand(k, 2), y, 0.95 - 0.02 * max(0, k - 3)))
        m.spike(b, b + Vector((0.05 * hrand(k, 1), -0.13, 0.09 + 0.03 * hrand(k, 4))), 0.014, GREY, 'hackles')
    if alpha:
        for k in range(10):                               # a ridge of loose wire ends the pack does not have
            y = 0.26 - 0.085 * k
            s = 1 if k % 2 else -1
            b = Vector((s * 0.03, y, 0.93 if y > -0.1 else 0.85))
            m.tube([b, b + Vector((s * 0.06, -0.06, 0.13)), b + Vector((s * (0.12 + 0.04 * hrand(k, 3)), -0.17, 0.2 + 0.08 * abs(hrand(k, 6))))], [0.014, 0.011, 0.002], LGREY, bb(b), sides=3)
        for k in range(5):                                # and a ruff of it under the throat
            a = math.radians(200 + 35 * k)
            b = Vector((0.05 * math.cos(a), 0.36, 0.85 + 0.05 * math.sin(a)))
            m.spike(b, b + Vector((0.13 * math.cos(a), 0.05, 0.15 * math.sin(a))), 0.014, CHALK, 'neck')
    m.tube([(0, -0.58, 0.78), (0, -0.76, 0.62), (0, -0.86, 0.42), (0, -0.82, 0.28)], [0.018, 0.013, 0.01, 0.003], GREY, ['hips', 'tail_1', 'tail_2', 'tail_2'], sides=3)
    FT = {}
    for e, (a, k, f, par) in LEG.items():
        for s, sd in ((1, '_R'), (-1, '_L')):
            A, K, F = (Vector((s * v[0], v[1], v[2])) for v in (a, k, f))
            FT[e, sd] = F
            m.tube([A, K], [0.034, 0.022], CHAR, 'leg_%s_upper%s' % (e, sd), sides=4)
            m.spike(K, K + (K - A) * 0.28, 0.022, LGREY, 'leg_%s_lower%s' % (e, sd))
            h = Vector((s * (abs(F.x) + 0.02), F.y - (0.1 if e == 'front' else 0.13), 0.24))      # hock
            m.tube([K, h, F + Vector((0, 0, 0.03))], [0.024, 0.018, 0.016], GREY, 'leg_%s_lower%s' % (e, sd), sides=4)
            for t in (-1, 0, 1):
                m.spike(F + Vector((0.012 * t, -0.01, 0.028)), F + Vector((0.045 * t, 0.12 - 0.02 * abs(t), 0.0)), 0.013, CHALK, 'leg_%s_lower%s' % (e, sd))

    def feet(p, off=None):
        for (e, sd), f in FT.items():
            s = 1 if sd == '_R' else -1
            o = off(e, sd) if off else (0, 0, 0)
            foot2(p, m, 'leg_%s_upper%s' % (e, sd), 'leg_%s_lower%s' % (e, sd), f, f + Vector((s * o[0], o[1], o[2])), (s * 0.45, -0.5 if e == 'front' else 0.3, 1.0))
        return p

    def stalk(p, w=1.0):
        """Head carried low, under the shoulders, nose level."""
        return p.r('neck', x=-20 * w).r('neck_2', x=-6 * w).r('head', x=29 * w)

    def idle(u):
        """Head low and still. It cocks over, too far, and snaps back."""
        k = flick(u, 1400, 12)
        e = sm((u - 0.2) / 0.3) if u < 0.7 else 0.0
        p = stalk(Pose().l('hips', z=-0.03 + 0.012 * cyc(u)).r('chest', x=1.5 * cyc(u, 1, 0.2)))
        p.r('head', y=48 * e, z=-6 * e).r('jaw', x=-4 - 9 * e - 5 * (k in (11, 12, 14)))
        p.r('hackles', x=-6 * e).r('tail_1', z=5 * cyc(u)).r('tail_2', z=9 * cyc(u, 1, -0.15))
        return feet(p)

    def walk(u):
        """A stalk: the shoulders roll, the head does not move at all."""
        s = cyc(u)
        p = Pose().l('hips', z=-0.1 + 0.012 * cyc(u, 2)).r('hips', z=4 * s, y=3 * s).r('chest', z=-7 * s, y=-5 * s)
        stalk(p).r('neck', z=3 * s, y=2 * s).r('jaw', x=-6).r('tail_1', z=8 * cyc(u, 1, 0.1)).r('tail_2', z=12 * cyc(u, 1, -0.1))
        ph = {('front', '_R'): 0.0, ('back', '_L'): 0.12, ('front', '_L'): 0.5, ('back', '_R'): 0.62}

        def off(e, sd):
            y, z = swing(u, ph[e, sd], 0.62, 0.42, 0.13)
            return -0.06, y + 0.04, z
        return feet(p, off)

    def run(u):
        """Bounds: folds in half and opens out flat, jaw hanging."""
        s = cyc(u)
        p = Pose().l('hips', z=-0.05 + 0.08 * cyc(u, 1, 0.2)).r('hips', x=-13 * s).r('chest', x=24 * s)
        p.r('neck', x=-22 - 8 * s).r('neck_2', x=-4).r('head', x=22 - 4 * s).r('jaw', x=-24 - 6 * cyc(u, 1, 0.3)).r('hackles', x=10)
        p.r('tail_1', x=-46 + 14 * s).r('tail_2', x=-20 + 22 * cyc(u, 1, -0.15))
        ph = {('front', '_R'): 0.5, ('front', '_L'): 0.6, ('back', '_R'): 0.0, ('back', '_L'): 0.07}

        def off(e, sd):
            y, z = swing(u, ph[e, sd], 0.42, 0.8, 0.26)
            return -0.07, y + (0.1 if e == 'front' else 0.12), z
        return feet(p, off)

    def coiled(p, e, u=1.0):
        """Wind-up pose: belly down, elbows up like a spider, neck pulled out far too long, mouth open."""
        f = (1 if int(u * 11) % 2 else -1) * (u < 1)
        p.l('hips', z=-0.4 * e, y=-0.14 * e).r('hips', x=-8 * e).r('chest', x=14 * e, y=2 * f * e)
        p.r('neck', x=34 * e).l('neck_2', y=0.13 * e).r('neck_2', x=8 * e).l('head', y=0.12 * e).r('head', x=-44 * e, z=4 * f * e).r('jaw', x=-52 * e)
        p.r('hackles', x=-46 * e).r('tail_1', x=-60 * e).r('tail_2', x=-30 * e, z=12 * f * e)
        return p, (lambda a, sd: (0.2 * e, (0.08 if a == 'front' else -0.06) * e, 0.0))

    def tell(u):
        p, off = coiled(Pose(), sm(u / 0.65), u)
        return feet(p, off)

    def strike(u):
        """The spring lets go: jaws first."""
        hit, back = sm(u / 0.4), sm((u - 0.5) / 0.5)
        k = hit * (1 - back)
        p, o0 = coiled(Pose(), 1 - hit)
        p.l('hips', y=0.46 * k, z=0.02 * k).r('chest', x=-6 * k).r('neck', x=-8 * k).l('neck_2', y=0.1 * k).l('head', y=0.08 * k).r('head', x=10 * k)
        p.r('jaw', x=-50 * k * (1 - sm((u - 0.36) / 0.1)))

        def off(e, sd):
            a = o0(e, sd)
            return (a[0], a[1] + (0.5 if e == 'front' else 0.06) * k, (0.22 if sd == '_R' else 0.1) * k if e == 'front' else 0.0)
        return feet(p, off)

    def stagger(u):
        d, e = decay_shake(u), (1 - u) ** 1.4 * sm(u / 0.12)
        p = stalk(Pose()).l('hips', y=-0.16 * e, z=-0.1 * e).r('hips', y=14 * d, z=16 * e).r('chest', z=-26 * e, y=10 * d)
        p.r('neck', z=-34 * e, x=16 * e).r('head', y=50 * d).r('jaw', x=-38 * e).r('tail_1', x=30 * e)
        return feet(p, lambda a, sd: (0.08 * e, 0.0, 0.2 * e if (a, sd) == ('front', '_R') else 0.0))

    def death(u):
        """Goes over on its side and winds itself tight."""
        a, c = sm(u / 0.4), sm((u - 0.3) / 0.6)
        t = (1 if int(u * death_ms / 60) % 3 == 0 else 0) * (u < 0.95)
        p = Pose().r('hips', y=86 * a, x=-16 * c).r('chest', x=-34 * c, y=6 * a)
        p.r('neck', x=-20 * a - 44 * c).r('neck_2', x=-40 * c).r('head', x=20 * a - 26 * c, y=8 * t).r('jaw', x=-44 * a + 16 * c)
        p.r('tail_1', x=-20 * a + 60 * c).r('tail_2', x=40 * c)
        p.rm('leg_front_upper', x=26 * c, y=10 * c).rm('leg_front_lower', x=-(74 + 9 * t) * c).rm('leg_back_upper', x=-10 * c, y=10 * c).rm('leg_back_lower', x=(58 + 9 * t) * c)
        return p

    def emerge(u):
        """Two paws hook over the edge, the jaw comes up between them, and the rest is pulled after."""
        e = sm((u - 0.22) / 0.78)
        w = 1 - e
        p = Pose().l('hips', z=-1.45 * w).r('hips', x=34 * math.sin(math.pi * e)).r('neck', x=-10 * w).r('head', x=-16 * w, y=26 * math.sin(math.pi * e)).r('jaw', x=-40 * math.sin(math.pi * u))

        def off(a, sd):
            if a == 'back':
                return 0.0, 0.0, -1.45 * w
            t = sm((u - (0.0 if sd == '_R' else 0.1)) / 0.2)
            return 0.05 * w, 0.1 * w, lerp(-1.3, 0.0, t)
        return feet(p, off)

    def howl(u):
        e = sm(u / 0.25) * (1 - sm((u - 0.82) / 0.18))
        f = 1 if int(u * 36) % 2 else -1
        p = Pose().l('hips', z=-0.24 * e).r('hips', x=16 * e).r('chest', x=12 * e, y=1.5 * f * e).r('neck', x=44 * e).l('neck_2', y=0.08 * e).r('neck_2', x=16 * e)
        p.r('head', x=-6 * e, y=3 * f * e).r('jaw', x=-56 * e).r('hackles', x=(-40 + 4 * f) * e).r('tail_1', x=30 * e)
        return feet(p, lambda a, sd: (0.08 * e, 0.0, 0.0))

    m.clip('idle', 1400, ground(m, idle))
    m.clip('walk', 800, ground(m, walk))
    m.clip('run', 500, ground(m, run))
    m.clip('tell', 320, ground(m, tell))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', death_ms, ground(m, death))
    m.clip('emerge', 900, emerge)
    m.clip('howl', 1200, ground(m, howl))
    return m


@monster('spiral_hound')
def spiral_hound():
    return _hound(Model('spiral_hound'))


@monster('alpha_spiral')
def alpha_spiral():
    return _hound(Model('alpha_spiral', S=1.4), True, 2000)
