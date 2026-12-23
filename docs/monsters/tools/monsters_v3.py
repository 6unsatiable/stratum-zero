"""Third pass (0.13.86 review): Hollow Miner, Scrivener and the two Spiral Hounds, rebuilt because their shapes failed in the live game.

Ids, clip names, wind-up lengths and hit sizes stay the same. The earlier versions are still in monsters_roster.py (Hollow Miner,
Scrivener) and monsters_v2.py (hounds). The client dims the Hollow Miner's and Scrivener's bodies to 40%, so faces and bone edges
carry a little _GLOW to stay lit. Blender coordinates: +Z up, monsters face +Y, right side (_R) at +X.
"""
import math
from mathutils import Vector, Quaternion
from sz_lib import (Model, Pose, sm, hrand, step, decay_shake, cyc,
                    INK, CHAR, GREY, LGREY, CHALK, WHITE, BLACK)
from monsters import flick
from monsters_roster import ground, plant, prism, tick
from monsters_v2 import lerp, tilt, sheet, foot2, swing, biped

REGISTRY = {}
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def monster(mid):
    def deco(fn):
        REGISTRY[mid] = fn
        return fn
    return deco


def shell(m, secs, a0, a1, n, th, col, cin, bone, **a):
    """Closed curved plate. secs: [(centre, X axis, Y axis, rx, ry)]; covers angles a0..a1 (deg, 90 = along Y)."""
    def grid(d, c):
        out = []
        for C, U, V, rx, ry in secs:
            row = []
            for j in range(n + 1):
                t = math.radians(a0 + (a1 - a0) * j / n)
                row.append(m._V(Vector(C) + Vector(U) * ((rx - d) * math.cos(t)) + Vector(V) * ((ry - d) * math.sin(t)), c, bone, a))
            out.append(row)
        return out
    o, i = grid(0.0, col), grid(th, cin)
    k = len(secs) - 1
    for r in range(k):
        for j in range(n):
            m._F([o[r][j], o[r][j + 1], o[r + 1][j + 1], o[r + 1][j]])
            m._F([i[r][j + 1], i[r][j], i[r + 1][j], i[r + 1][j + 1]])
        for j in (0, n):
            m._F([o[r][j], o[r + 1][j], i[r + 1][j], i[r][j]])
    for r in (0, k):
        for j in range(n):
            m._F([o[r][j], i[r][j], i[r][j + 1], o[r][j + 1]])


def jerk(u, *steps):
    """0..1 in sudden equal pulls that finish at the given times."""
    return sum(sm((u - (t - 0.05)) / 0.05) for t in steps) / len(steps)


# =================================================================== HOLLOW MINER
@monster('hollow_miner')
def hollow_miner():
    """A miner's coat with nobody in it. The front is a mouth: the ribs are laced shut until it stops pretending."""
    m = Model('hollow_miner')
    m.bone('hips', (0, 0, 0.96))
    m.bone('spine', (0, 0, 1.02), 'hips')
    m.bone('chest', (0, 0, 1.08), 'spine')
    m.bone('neck', (0, -0.01, 1.48), 'chest')
    m.bone('head', (0, 0.0, 1.56), 'neck')
    m.bone('jaw', (0, 0.05, 1.575), 'head')
    m.bones_m('mask', (0.05, 0.075, 1.535), 'head')
    m.bones_m('door', (0.2, 0.03, 1.25), 'chest')
    m.bones_m('upperarm', (0.22, -0.01, 1.45), 'chest')
    m.bones_m('forearm', (0.275, -0.04, 1.17), 'upperarm')
    m.bones_m('hand', (0.29, 0.01, 0.87), 'forearm')
    m.bones_m('fingers', (0.292, 0.03, 0.78), 'hand')
    m.bones_m('thigh', (0.09, 0, 0.95), 'hips')
    m.bones_m('shin', (0.11, 0.03, 0.52), 'thigh')
    m.bones_m('foot', (0.115, -0.02, 0.08), 'shin')
    m.bones_m('tail', (0.12, -0.07, 1.0), 'hips')

    # the coat: a hollow back, and two front leaves
    B = [((0, 0, 1.0), X, Y, 0.15, 0.1), ((0, 0, 1.1), X, Y, 0.158, 0.118), ((0, 0, 1.25), X, Y, 0.196, 0.142), ((0, -0.005, 1.4), X, Y, 0.218, 0.138), ((0, -0.01, 1.485), X, Y, 0.185, 0.105)]
    shell(m, B, 172, 368, 8, 0.02, INK, BLACK, 'chest')
    shell(m, B, 8, 52, 3, 0.018, INK, BLACK, 'door_R')
    shell(m, B, 128, 172, 3, 0.018, INK, BLACK, 'door_L')
    m.loft([((0, 0, 0.88), 0.12, 0.085), ((0, 0, 1.01), 0.145, 0.095)], INK, 'hips', sides=8)
    m.loft([((0, -0.01, 1.47), 0.19, 0.1), ((0, -0.01, 1.52), 0.075, 0.06)], INK, 'chest', sides=8)
    for s, sd in ((1, '_R'), (-1, '_L')):
        for k in range(6):                                # ribs laced over the front, tips crossing the middle
            z = 1.06 + 0.073 * k + (0.02 if s > 0 else -0.012)
            w = (0.155, 0.168, 0.186, 0.202, 0.214, 0.21)[k]
            y = (0.118, 0.132, 0.146, 0.15, 0.148, 0.14)[k]
            q = 0.125 + 0.035 * hrand(k, s)
            m.tube([(s * w, 0.035, z + 0.02), (s * w * 0.8, y * 0.72, z + 0.02), (s * w * 0.3, y + 0.008, z), (-s * q, y + 0.016, z - 0.015 + 0.024 * (k - 2.5))],
                   [0.008, 0.0145, 0.0125, 0.0015], CHALK, 'door' + sd, sides=4, glow=0.16)
        # long coat tails, torn, open at the front
        for x0, x1, y0, z1, w in ((0.13, 0.17, 0.02, 0.44, 0.05), (0.1, 0.13, -0.085, 0.34, 0.06), (0.03, 0.045, -0.1, 0.4, 0.045)):
            sheet(m, [((s * (x0 - w), y0, 0.99), (s * (x0 + w), y0, 1.0)), ((s * (x1 - w), y0 - 0.03, 0.7), (s * (x1 + w), y0 - 0.02, 0.69)), ((s * (x1 - 0.012), y0 - 0.06, z1), (s * (x1 + 0.02), y0 - 0.05, z1 + 0.05))], 0.014, CHAR, 'tail' + sd)
    # inside: coffin-shaped sets shrinking away down a drift, and one light a long way off
    for i, (w, h, y, r, c, g) in enumerate(((0.135, 0.225, 0.045, 0.013, LGREY, 0.14), (0.09, 0.16, -0.015, 0.0095, GREY, 0.22), (0.05, 0.1, -0.065, 0.0065, GREY, 0.32))):
        k = 0.01 * hrand(i, 4)
        m.tube([(k, y, 1.255 - h), (w * 0.62, y, 1.255 - h * 0.45), (w, y, 1.255 + h * 0.3), (w * 0.45, y, 1.255 + h * 0.92), (-w * 0.45, y, 1.255 + h * 0.86), (-w, y, 1.255 + h * 0.26), (-w * 0.66, y, 1.255 - h * 0.45)],
               r, c, 'chest', sides=4, closed=True, glow=g)
    m.ell((0.004, -0.092, 1.235), (0.017, 0.009, 0.024), WHITE, 'chest', seg=5, rings=3, glow=1.0)

    # neck: bone, far longer than the collar shows until it is let out
    m.tube([(0, -0.02, 1.2), (0, -0.015, 1.42), (0, 0.0, 1.58)], [0.026, 0.028, 0.03], GREY, 'head', sides=5)
    for k in range(6):
        m.box((0, -0.018, 1.25 + 0.052 * k), (0.066, 0.05, 0.017), LGREY, 'head', rot=(8, 0, 7 * hrand(k, 2)))
    # the skull behind the face
    m.loft([((0, 0.06, 1.535), 0.026, 0.034), ((0, 0.055, 1.58), 0.04, 0.05), ((0, 0.035, 1.635), 0.068, 0.07), ((0, 0.01, 1.7), 0.08, 0.09), ((0, 0.0, 1.78), 0.07, 0.08)], CHALK, 'head', sides=9, phase=math.pi / 2, glow=0.2)
    m.loft([((0, 0.055, 1.375), 0.012, 0.018), ((0, 0.055, 1.42), 0.027, 0.034), ((0, 0.035, 1.53), 0.044, 0.045)], LGREY, 'jaw', sides=7, phase=math.pi / 2, glow=0.14)
    m.ell((0, 0.062, 1.485), (0.029, 0.034, 0.062), BLACK, 'jaw', seg=6, rings=4)
    for s, sd in ((1, '_R'), (-1, '_L')):
        # long sockets, dragged down and outwards
        prism(m, (s * 0.036, 0.092, 1.662), (s * 0.62, -0.2, -0.8), (s * 0.8, -0.34, 0.6), [(-0.032, 0.0), (-0.012, 0.018), (0.028, 0.016), (0.05, 0.0), (0.024, -0.02), (-0.014, -0.018)], 0.03, BLACK, 'head')
        m.ell((s * 0.03, 0.112, 1.668), (0.0048, 0.004, 0.0048), WHITE, 'head', seg=4, rings=2, eye=1.0, glow=1.0)
        m.tube([(s * 0.008, 0.106, 1.632), (s * 0.006, 0.106, 1.6)], [0.004, 0.0075], BLACK, 'head', sides=3)
        m.tube([(s * 0.062, 0.05, 1.6), (s * 0.052, 0.062, 1.5), (s * 0.026, 0.078, 1.42)], [0.006, 0.0045, 0.005], GREY, 'jaw', sides=3)
        for j in range(3):
            x = 0.006 + 0.0115 * j
            m.spike((s * x, 0.092 - 0.007 * j, 1.55), (s * x * 1.1, 0.094 - 0.007 * j, 1.495 - 0.018 * abs(hrand(j, s))), 0.0066, CHALK, 'head', glow=0.3)
            m.spike((s * (x - 0.002), 0.086 - 0.008 * j, 1.42 + 0.006 * j), (s * (x - 0.001), 0.092 - 0.007 * j, 1.468 + 0.012 * hrand(j, s + 2)), 0.0058, CHALK, 'jaw', glow=0.3)
        # half of somebody's face: calm, eyes shut, split down the middle
        F = [((0, 0.02, 1.525), X, Y, 0.05, 0.105), ((0, 0.02, 1.565), X, Y, 0.08, 0.122), ((0, 0.02, 1.63), X, Y, 0.1, 0.13), ((0, 0.015, 1.7), X, Y, 0.102, 0.128), ((0, 0.01, 1.75), X, Y, 0.098, 0.122)]
        shell(m, F, *((14, 89) if s > 0 else (91, 166)), 3, 0.012, GREY, GREY, 'mask' + sd, glow=0.05)
        m.tube([(s * 0.018, 0.153, 1.672), (s * 0.042, 0.146, 1.664), (s * 0.066, 0.124, 1.674)], [0.003, 0.0075, 0.003], BLACK, 'mask' + sd, sides=3)
        m.tube([(s * 0.004, 0.15, 1.575), (s * 0.036, 0.138, 1.572)], [0.006, 0.003], BLACK, 'mask' + sd, sides=3)
        m.tube([(s * 0.006, 0.157, 1.7), (s * 0.007, 0.166, 1.625), (s * 0.016, 0.152, 1.617)], [0.005, 0.01, 0.005], GREY, 'mask' + sd, sides=3, glow=0.05)
    # hard hat, split; its lamp is dead
    m.loft([((0, 0.0, 1.722), 0.165, 0.2), ((0, -0.005, 1.742), 0.12, 0.145), ((0, -0.01, 1.79), 0.114, 0.138), ((0, -0.015, 1.845), 0.092, 0.11), ((0, -0.02, 1.875), 0.035, 0.05)], CHAR, 'head', sides=10)
    m.tube([(-0.165, 0.0, 1.728), (-0.125, 0.15, 1.722), (0, 0.215, 1.712), (0.125, 0.15, 1.722), (0.165, 0.0, 1.728)], [0.006, 0.013, 0.016, 0.013, 0.006], GREY, 'head', sides=3)
    m.tube([(0.01, 0.13, 1.79), (0.01, 0.168, 1.792)], [0.03, 0.034], GREY, 'head', sides=7)
    m.tube([(0.01, 0.165, 1.792), (0.01, 0.172, 1.792)], 0.025, BLACK, 'head', sides=7)
    m.tube([(-0.03, 0.12, 1.795), (-0.055, 0.03, 1.835), (-0.04, -0.07, 1.835)], [0.003, 0.008, 0.003], BLACK, 'head', sides=3)

    for s, sd in ((1, '_R'), (-1, '_L')):
        m.tube([(s * 0.16, -0.01, 1.475), (s * 0.225, -0.012, 1.44), (s * 0.25, -0.03, 1.3), (s * 0.27, -0.04, 1.15)], [0.045, 0.06, 0.048, 0.047], INK, 'upperarm' + sd, sides=6)
        m.spike((s * 0.2, -0.03, 1.48), (s * 0.27, -0.05, 1.54), 0.035, CHAR, 'upperarm' + sd, sides=4)
        # the arm inside the sleeve slides out: this bone hides in the upper arm until then
        m.tube([(s * 0.235, -0.02, 1.4), (s * 0.275, -0.04, 1.17), (s * 0.287, 0.005, 0.9)], [0.014, 0.019, 0.017], LGREY, 'forearm' + sd, sides=4, glow=0.08)
        m.tube([(s * 0.275, -0.04, 1.15), (s * 0.284, -0.01, 0.98)], [0.043, 0.04], CHAR, 'forearm' + sd, sides=6)
        m.spike((s * 0.275, -0.06, 1.16), (s * 0.29, -0.14, 1.2), 0.022, LGREY, 'forearm' + sd, sides=4)
        m.ell((s * 0.291, 0.018, 0.835), (0.021, 0.038, 0.062), GREY, 'hand' + sd, seg=6, rings=3)
        for f in range(4):
            o = (f - 1.5) * 0.023
            a = Vector((s * 0.291, 0.02 + o, 0.8))
            b = a + Vector((s * 0.008, o * 0.5, -0.09))
            m.tube([a, b], [0.0095, 0.009], LGREY, 'hand' + sd, sides=3)
            m.tube([b, b + Vector((-s * 0.006, 0.02 + o * 0.3, -0.07)), b + Vector((-s * 0.028, 0.05 + o * 0.3, -0.15 - 0.015 * hrand(f, s)))], [0.0095, 0.008, 0.0015], CHALK, 'fingers' + sd, sides=3, glow=0.12)
        m.tube([(s * 0.075, 0, 0.96), (s * 0.095, 0.02, 0.74), (s * 0.11, 0.03, 0.52)], [0.066, 0.05, 0.042], CHAR, 'thigh' + sd, sides=6)
        m.spike((s * 0.11, 0.05, 0.54), (s * 0.112, 0.095, 0.5), 0.035, GREY, 'shin' + sd, sides=4)
        m.tube([(s * 0.11, 0.03, 0.52), (s * 0.113, 0.0, 0.3), (s * 0.115, -0.02, 0.1)], [0.042, 0.045, 0.034], INK, 'shin' + sd, sides=6)
        m.tube([(s * 0.115, -0.07, 0.055), (s * 0.115, 0.04, 0.055), (s * 0.12, 0.15, 0.032)], [0.045, 0.052, 0.034], CHAR, 'foot' + sd, sides=5)
    feet = biped(m, (0.115, -0.02, 0.08))

    def opened(p, e=1.0, out=1.0):
        """The coat gapes, the face comes apart, the neck and arms are let out."""
        p.r('door_R', z=-128 * e, y=6 * e).r('door_L', z=112 * e, y=-4 * e)
        p.r('mask_R', y=163 * e, x=-10 * e).r('mask_L', y=-171 * e, x=-4 * e).lm('mask', x=0.022 * e, z=-0.015 * e)
        p.l('neck', z=0.07 * out, y=0.02 * out).l('head', z=0.13 * out, y=0.05 * out).lm('upperarm', z=0.03 * out).r('jaw', x=-22 * e).l('jaw', z=-0.035 * e)
        return p.l('forearm_R', z=-0.2 * out).l('forearm_L', z=-0.2 * out).rm('fingers', x=-14 * out, y=0)

    def idle(u):
        """Open, and nothing moves but the light far inside and the leaves of the coat, breathing."""
        b = cyc(u)
        k = flick(u, 1600, 10)
        p = opened(Pose()).r('door_R', z=-5 * b).r('door_L', z=5 * b).r('jaw', x=-3 * b)
        p.r('upperarm_R', x=-3).r('upperarm_L', x=-3).rm('fingers', x=-12 * (k in (9, 10)))
        return feet(p)

    def stride(u, p, st, lift):
        """Legs only. Nothing above the hips moves: the head stays exactly where it is."""
        def one(ph):
            y, z = swing(u, ph, 0.56, st, lift)
            return (-0.015, y, z), 20 * (z / lift) * (1 if y > 0 else -1)
        (r, pr), (l, pl) = one(0.0), one(0.5)
        p.l('hips', z=-0.07).rm('tail', x=-7 - 4 * cyc(u, 2))
        return feet(p, r, l, pr, pl)

    def walk(u):
        s = cyc(u, 2, 0.1)
        p = opened(Pose()).r('door_R', z=9 * s).r('door_L', z=-9 * s).r('jaw', x=-5 * s)
        return stride(u, p.rm('upperarm', x=-9, y=-3).rm('forearm', x=5), 0.94, 0.11)

    def unmask(u, was=0.0):
        """Goes slack. Then it comes apart in three pulls, gets longer, and both arms go up."""
        a = sm(u / 0.22)
        b, c = jerk(u, 0.36, 0.47, 0.58), sm((u - 0.64) / 0.26)
        shut = was * (1 - sm(u / 0.2))
        q = (1 if int(u * 36) % 2 else -1) * c * (u < 1)
        p = opened(Pose(), max(b, shut), max(jerk(u, 0.47, 0.58), shut))
        p.r('spine', x=-9 * a * (1 - b) + 7 * c).r('neck', x=-16 * a * (1 - b)).r('head', x=-10 * a * (1 - b))
        p.rm('upperarm', x=7 * a * (1 - c) + 150 * c, y=-4 * a * (1 - b) + 13 * c + 0.8 * q).rm('forearm', x=8 * a * (1 - b) + 24 * c).rm('hand', x=-16 * c).rm('fingers', x=-26 * c)
        return feet(p.l('hips', z=-0.05 * a * (1 - b)), (0.05 * c, 0.05 * c, 0), (0.05 * c, -0.05 * c, 0))

    def tell(u):
        """Already open when it attacks again: it claps shut first, then the same."""
        return unmask(u, 1.0)

    def strike(u):
        """One heavy blow with both arms, and the open coat comes down with it."""
        hit, back = sm(u / 0.4), sm((u - 0.5) / 0.5)
        w, k = 1 - hit, hit * (1 - back)
        p = opened(Pose()).r('spine', x=7 * w - 30 * k).r('chest', x=-14 * k).r('neck', x=16 * k).r('head', x=52 * k).l('head', y=0.05 * k).r('jaw', x=-26 * k).l('hips', y=0.3 * k, z=-0.1 * k)
        p.rm('upperarm', x=150 * w + 74 * k, y=13 * w - 3 * k).rm('forearm', x=24 * w + 6 * k).rm('hand', x=-16 * w).rm('fingers', x=-26 * w + 20 * k)
        p.r('door_R', z=26 * k).r('door_L', z=-26 * k)
        return feet(p, (0.05 * w, 0.05 * w + 0.42 * k, 0), (0.05 * w, -0.05 * w - 0.05 * k, 0), 0, -20 * k)

    def stagger(u):
        d, e = decay_shake(u), (1 - u) ** 1.4 * sm(u / 0.12)
        p = opened(Pose()).l('hips', y=-0.1 * e, z=-0.04 * e).r('spine', x=16 * e, y=-9 * d).r('chest', x=10 * e, z=-12 * d).r('head', x=-20 * e, y=9 * d, z=12 * d)
        p.r('door_R', z=34 * d).r('door_L', z=30 * d).r('mask_R', z=30 * d).r('mask_L', z=26 * d).r('jaw', x=-16 * e).rm('upperarm', x=30 * e, y=-24 * e).rm('forearm', x=26 * e)
        return feet(p, (0, -0.2 * e, 0.05 * e))

    def death(u):
        """Falls straight back without bending, and the coat shuts itself."""
        f = min(1.0, u / 0.6) ** 2.2
        b = math.sin(max(0.0, min(1.0, (u - 0.6) / 0.2)) * math.pi) * 5
        c = sm((u - 0.74) / 0.12)
        p = opened(Pose(), 1 - c, 1.0).r('jaw', x=-30 * c)
        return p.r('root', x=90 * f - b).rm('upperarm', x=-5 * f, y=9 * f).rm('forearm', x=4 * f)

    def emerge(u):
        """Comes up out of the floor standing to attention, then opens."""
        e, o = sm(u / 0.7), jerk(u, 0.8, 0.95)
        return opened(Pose(), o, o).l('root', z=-1.95 * (1 - e))

    m.clip('idle', 1600, ground(m, idle))
    m.clip('walk', 900, ground(m, walk))
    m.clip('walk_with', 1000, ground(m, lambda u: stride(u, Pose(), 0.86, 0.08)))
    m.clip('tell', 1200, ground(m, tell))
    m.clip('unmask', 1200, ground(m, unmask))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death, 'root'))
    m.clip('emerge', 900, emerge)
    return m


# =================================================================== SCRIVENER
@monster('scrivener')
def scrivener():
    """Folded over its page under a back full of rolled maps. When it writes you in, it stands up and they open like quills."""
    m = Model('scrivener')
    m.bone('hips', (0, -0.2, 0.74))
    m.bone('spine', (0, -0.2, 0.84), 'hips')
    m.bone('chest', (0, -0.1, 1.02), 'spine')
    m.bone('neck', (0, 0.08, 1.2), 'chest')
    m.bone('head', (0, 0.2, 1.2), 'neck')
    m.bone('jaw', (0, 0.22, 1.17), 'head')
    m.bone('upperarm_R', (0.15, 0.0, 1.16), 'chest')
    m.bone('forearm_R', (0.4, -0.26, 1.45), 'upperarm_R')
    m.bone('hand_R', (0.38, 0.4, 0.66), 'forearm_R')
    m.bone('upperarm_L', (-0.15, 0.02, 1.14), 'chest')
    m.bone('forearm_L', (-0.3, -0.05, 0.9), 'upperarm_L')
    m.bone('hand_L', (-0.17, 0.24, 0.82), 'forearm_L')
    m.bones_m('thigh', (0.08, -0.2, 0.74), 'hips')
    m.bones_m('shin', (0.17, 0.08, 0.46), 'thigh')
    m.bones_m('foot', (0.15, -0.14, 0.07), 'shin')
    m.bone('quill', (0, -0.16, 1.02), 'chest')
    m.bones_m('quill_in', (0.045, -0.16, 1.02), 'chest')
    m.bones_m('quill_out', (0.085, -0.15, 1.0), 'chest')
    m.bone('scroll', (0.0, -0.27, 0.78), 'hips')
    NIB, WR = Vector((0.36, 0.62, 0.0)), Vector((0.38, 0.4, 0.66))

    # a starved trunk bent double
    m.tube([(0, -0.21, 0.68), (0, -0.22, 0.82), (0, -0.14, 1.0), (0, 0.0, 1.14), (0, 0.1, 1.2)], [0.085, 0.06, 0.11, 0.125, 0.06], INK, ['hips', 'spine', 'chest', 'chest', 'chest'], sides=8)
    m.tube([(0, 0.06, 1.19), (0, 0.15, 1.21), (0, 0.23, 1.2)], [0.045, 0.036, 0.04], INK, 'neck', sides=6)
    for i in range(5):
        c = Vector((0, -0.15 + 0.05 * i, 0.93 + 0.052 * i))
        w = 0.1 + 0.012 * i
        for s in (-1, 1):
            m.tube([c + Vector((s * w * 0.75, -0.055, 0.05)), c + Vector((s * w * 1.12, 0.03, -0.01)), c + Vector((s * w * 0.35, 0.12, -0.065))], [0.009, 0.0115, 0.003], GREY, 'chest', sides=3)

    def roll(b, d, ln, r, col, bone, seed):
        """One rolled map: dark, a torn bright rim, and a black hole looking out of the end."""
        b, d = Vector(b), Vector(d).normalized()
        e = b + d * ln
        m.tube([b, b + d * ln * 0.5, e], [r * 0.55, r * 0.95, r], col, bone, sides=6)
        m.tube([e - d * 0.03, e + d * 0.012], [r * 1.12, r * 1.2], CHALK, bone, sides=6, glow=0.1)
        m.tube([e, e + d * 0.018], r * 0.82, BLACK, bone, sides=6)
        o = d.cross(X if abs(d.x) < 0.8 else Y).normalized()
        for q in range(3):
            n = (o * math.cos(q * 2.1 + seed) + d.cross(o) * math.sin(q * 2.1 + seed)).normalized()
            tick(m, b + d * ln * (0.45 + 0.17 * q) + n * r * 0.93, d.cross(n), n, r * 1.3, 0.018, LGREY, bone, h=0.008)
    roll((0, -0.17, 0.98), (0.03, -0.62, 1), 0.68, 0.05, CHAR, 'quill', 0)
    for s, sd in ((1, '_R'), (-1, '_L')):
        roll((s * 0.045, -0.16, 0.98), (s * 0.16, -0.75, 1), 0.72 + 0.05 * s, 0.043, GREY if s > 0 else CHAR, 'quill_in' + sd, 1 + s)
        roll((s * 0.06, -0.19, 0.94), (s * 0.3, -1.1, 0.8), 0.52 - 0.05 * s, 0.038, CHAR, 'quill_in' + sd, 2 + s)
        roll((s * 0.085, -0.15, 0.97), (s * 0.34, -0.5, 1), 0.68 - 0.06 * s, 0.045, CHAR if s > 0 else GREY, 'quill_out' + sd, 4 + s)
        roll((s * 0.09, -0.17, 0.9), (s * 0.62, -0.95, 0.62), 0.58 + 0.04 * s, 0.036, CHAR, 'quill_out' + sd, 6 + s)
        # torn pages standing round the neck
        for k in range(4):
            a = math.radians(-22 + 38 * k)
            o = Vector((s * math.cos(a), -0.25, math.sin(a)))
            ln = 0.15 + 0.04 * hrand(k, s + 3)
            c = Vector((s * 0.035 * math.cos(a), 0.09, 1.19 + 0.035 * math.sin(a)))
            prism(m, c, o, o.cross(Y), [(0, -0.03), (ln * 0.7, -0.036), (ln, 0.004 * hrand(k, 9)), (ln * 0.75, 0.03), (0, 0.03)], 0.007, LGREY if k % 2 else CHALK, 'neck', glow=0.06)
    m.ring((0, -0.1, 1.04), 0.16, 0.13, GREY, 'chest', r=0.011, n=9, sides=3, wob=0.08, seed=2)
    m.tube([(0.03, -0.26, 0.8), (0.02, -0.34, 0.45), (0.05, -0.42, 0.1), (0.03, -0.52, 0.02)], [0.03, 0.036, 0.034, 0.012], GREY, 'scroll', sides=3)
    m.tube([(-0.05, -0.25, 0.8), (-0.09, -0.32, 0.5), (-0.08, -0.36, 0.22)], [0.022, 0.03, 0.006], CHAR, 'scroll', sides=3)

    # head: a cone of folded paper that turns out to be a beak
    A0, TIP = Vector((0, 0.13, 1.265)), Vector((0, 0.63, 0.985))
    ax = (TIP - A0).normalized()
    up = (Z - ax * Z.dot(ax)).normalized()
    C = [(A0 + ax * ((TIP - A0).length * t), X, up, r, r * 1.05) for t, r in ((0.0, 0.112), (0.14, 0.12), (0.42, 0.082), (0.72, 0.042), (1.0, 0.007))]
    shell(m, C, -14, 194, 7, 0.009, CHALK, BLACK, 'head', glow=0.2)
    shell(m, [(c - up * 0.004, u, v, r * 0.93, s * 0.95) for c, u, v, r, s in C[1:]], 200, 340, 4, 0.009, LGREY, BLACK, 'jaw', glow=0.14)
    m.ell(A0 + ax * 0.045, (0.1, 0.085, 0.1), BLACK, 'head', seg=7, rings=4)
    m.tube([A0 + ax * 0.06, A0 + ax * 0.34], [0.066, 0.02], BLACK, 'head', sides=5)
    for s in (-1, 1):
        c = A0 + ax * 0.115
        n = (up * 0.8 + X * (s * 0.62)).normalized()
        side = ax.cross(n).normalized()
        prism(m, c + n * 0.114 + ax * 0.02, ax, side, [(-0.06, s * 0.012), (-0.02, 0.03), (0.05, 0.02), (0.115, -s * 0.006), (0.045, -0.024), (-0.02, -0.026)], 0.026, BLACK, 'head')
        m.ell(c + n * 0.13 + ax * 0.012, 0.0062, WHITE, 'head', seg=4, rings=2, eye=1.0, glow=1.0)
        for j in range(6):                                # torn edge: needles above and below
            t = 0.3 + 0.115 * j
            r = 0.1 * (1 - t) + 0.006
            q = A0 + ax * ((TIP - A0).length * t) + X * (s * r)
            m.spike(q - up * 0.012, q - up * (0.052 + 0.02 * hrand(j, s)) + ax * 0.012, 0.0075, CHALK, 'head', glow=0.25)
        m.tube([c + n * 0.112 - ax * 0.09, c + n * 0.1 + ax * 0.12, c + n * 0.04 + ax * 0.33], [0.002, 0.0085, 0.002], INK, 'head', sides=3)      # fold lines
        m.tube([A0 + ax * 0.24 + up * 0.09 + X * (s * 0.012), A0 + ax * 0.36 + up * 0.06 + X * (s * 0.03), A0 + ax * 0.5 + up * 0.022 + X * (s * 0.018)], [0.002, 0.007, 0.002], INK, 'head', sides=3)

    # the writing arm: elbow above everything, a blade of a nib
    m.tube([(0.12, 0.0, 1.15), (0.26, -0.12, 1.32), (0.4, -0.26, 1.45)], [0.05, 0.034, 0.028], INK, 'upperarm_R', sides=6)
    m.spike((0.39, -0.24, 1.44), (0.47, -0.4, 1.53), 0.03, LGREY, 'forearm_R', sides=4)
    m.tube([(0.4, -0.26, 1.45), (0.42, 0.05, 1.11), WR], [0.03, 0.033, 0.021], CHAR, 'forearm_R', sides=6)
    m.tube([(0.425, -0.22, 1.42), (0.452, 0.05, 1.12), (0.398, 0.38, 0.69)], [0.002, 0.0075, 0.002], CHALK, 'forearm_R', sides=3, glow=0.12)
    m.ell(WR, (0.03, 0.036, 0.045), GREY, 'hand_R', seg=6, rings=3)
    m.tube([WR, WR.lerp(NIB, 0.5)], [0.02, 0.026], CHAR, 'hand_R', sides=5)
    d = (NIB - WR).normalized()
    prism(m, WR.lerp(NIB, 0.5), d, X, [(-0.05, -0.02), (0.05, -0.043), (0.345, 0.0), (0.05, 0.043), (-0.05, 0.02)], 0.014, LGREY, 'hand_R', glow=0.22)
    prism(m, WR.lerp(NIB, 0.5) + Vector((0, 0.009, 0.003)), d, X, [(0.05, -0.006), (0.3, 0.0), (0.05, 0.006)], 0.008, BLACK, 'hand_R')
    for k in range(4):                                    # fingers wound round the shaft
        c = WR.lerp(NIB, 0.1 + 0.085 * k)
        s = 1 if k % 2 else -1
        m.tube([WR + Vector((s * 0.02, -0.015, -0.01)), c + Vector((s * 0.052, 0.01, 0)), c + Vector((s * 0.01, 0.04, -0.035)), c + Vector((-s * 0.035, 0.01, -0.07))], [0.012, 0.0115, 0.01, 0.002], LGREY, 'hand_R', sides=3)
    # the short arm keeps the ledger against its chest
    m.tube([(-0.12, 0.02, 1.13), (-0.3, -0.05, 0.9)], [0.042, 0.024], INK, 'upperarm_L', sides=5)
    m.spike((-0.29, -0.05, 0.92), (-0.37, -0.13, 0.95), 0.022, GREY, 'forearm_L', sides=3)
    m.tube([(-0.3, -0.05, 0.9), (-0.17, 0.24, 0.82)], [0.026, 0.018], CHAR, 'forearm_L', sides=5)
    for s in (-1, 1):
        m.box((-0.06 + s * 0.07, 0.3, 0.8), (0.145, 0.19, 0.016), CHAR, 'hand_L', rot=(-14, -s * 16, 0))
        m.box((-0.06 + s * 0.068, 0.303, 0.813), (0.125, 0.17, 0.012), LGREY, 'hand_L', rot=(-14, -s * 16, 0), glow=0.06)
        for i in range(4):
            tick(m, (-0.06 + s * 0.068, 0.25 + 0.036 * i, 0.834 - 0.009 * i), X, (0, 0.24, 1), 0.09, 0.014, INK, 'hand_L', h=0.008)
    for k in range(4):
        b = Vector((-0.17 + 0.02 * k, 0.24 + 0.018 * k, 0.81))
        m.tube([b, b + Vector((-0.015, 0.055, -0.03)), b + Vector((0.05, 0.09, 0.01))], [0.011, 0.009, 0.002], LGREY, 'hand_L', sides=3)
    for s, sd in ((1, '_R'), (-1, '_L')):
        m.tube([(s * 0.06, -0.2, 0.75), (s * 0.13, -0.05, 0.6), (s * 0.17, 0.08, 0.46)], [0.06, 0.042, 0.026], INK, 'thigh' + sd, sides=6)
        m.spike((s * 0.17, 0.07, 0.47), (s * 0.19, 0.17, 0.5), 0.025, LGREY, 'shin' + sd, sides=4)
        m.tube([(s * 0.17, 0.08, 0.46), (s * 0.165, -0.04, 0.26), (s * 0.15, -0.14, 0.07)], [0.028, 0.026, 0.018], CHAR, 'shin' + sd, sides=5)
        for f in (-1, 0, 1):
            m.tube([(s * 0.15, -0.15, 0.05), (s * 0.15 + 0.03 * f, -0.03, 0.045), (s * 0.15 + 0.065 * f, 0.09 - 0.02 * abs(f), 0.0)], [0.02, 0.015, 0.002], GREY, 'foot' + sd, sides=3)
    feet = biped(m, (0.15, -0.14, 0.07))

    def nib(p, target, ang=0.0):
        """Put the nib's point on a world target; ang pitches the pen forward (90 = straight at a wall)."""
        H = tilt(ang)
        t = Vector(target) - (H @ (NIB - WR))
        return plant(p, m, 'upperarm_R', 'forearm_R', 'hand_R', WR, t, (0.55, -0.7, 1), H)

    def flare(p, e, f=0.0):
        """The maps open out behind it like quills."""
        p.r('quill', x=-56 * e + f).r('quill_in_R', x=-60 * e, y=20 * e + f).r('quill_in_L', x=-58 * e, y=-23 * e + f)
        return p.r('quill_out_R', x=-62 * e, y=42 * e - f).r('quill_out_L', x=-58 * e, y=-38 * e - f)

    def tower(p, e, gape=None):
        """Unfolds from a stoop to its full height, and the paper opens."""
        p.l('hips', z=0.11 * e, y=0.12 * e).r('spine', x=26 * e).r('chest', x=24 * e).r('neck', x=8 * e).l('neck', z=0.07 * e).l('head', z=0.08 * e, y=0.02 * e)
        g = e if gape is None else gape
        return p.r('head', x=-62 * e).r('jaw', x=-34 * g).r('hand_L', x=16 * e).r('upperarm_L', y=26 * e, x=-10 * e)

    def scrib(u, dur, seed, fps=12):
        s = flick(u, dur, fps)
        return (hrand(s, seed), hrand(s, seed + 2)) if s else (0.0, 0.0)

    def idle(u):
        """Writes. Once, the head comes up and looks, and goes down again."""
        a, b = scrib(u, 1600, 1)
        e = sm((u - 0.52) / 0.06) * (1 - sm((u - 0.8) / 0.1))
        p = Pose().r('chest', x=1.5 * cyc(u)).r('head', x=2 * a * (1 - e) + 30 * e, y=22 * e, z=6 * cyc(u) * (1 - e)).r('jaw', x=-5 * e).r('scroll', y=4 * cyc(u))
        flare(p, 0.1 * e, 0)
        return nib(feet(p), NIB + Vector((0.06 * a, 0.04 * b, 0.0)) * (1 - e))

    def walk(u):
        """Picks its way on bird legs with the pen as a third."""
        s = cyc(u)
        p = Pose().l('hips', z=-0.05 + 0.015 * cyc(u, 2)).r('hips', y=5 * s, z=-4 * s).r('chest', y=-7 * s, z=7 * s).r('head', y=3 * s, x=5).r('scroll', x=8 * cyc(u, 1, 0.3), y=5 * s)
        flare(p, 0.05 + 0.05 * cyc(u, 2, 0.2))

        def one(ph):
            y, z = swing(u, ph, 0.6, 0.44, 0.12)
            return (-0.03, y + 0.05, z), -34 * z / 0.12
        (r, pr), (l, pl) = one(0.0), one(0.5)
        y, z = swing(u, 0.55, 0.7, 0.44, 0.09)
        return nib(feet(p, r, l, pr, pl), NIB + Vector((0.0, y, z)))

    RAISED = Vector((0.36, 0.6, 1.62))

    def write_floor(u):
        """Stands up over you in two pulls, quills open, while the pen closes the ring; then the pen goes up."""
        e, up_ = jerk(u, 0.07, 0.17), sm((u - 0.8) / 0.14)
        f = (1.6 if int(u * 60) % 2 else -1.6) * e * (u < 1)
        r_ = 0.36 * (1 - 0.8 * sm(u / 0.8))
        th = 2 * math.pi * (1.2 * u + 4.2 * u * u)
        c = Vector((0.16, 0.86, 0.0))
        p = flare(tower(Pose(), e), e * (0.8 + 0.2 * sm(u)), f).r('head', z=5 * math.cos(th) * e * (1 - up_), y=(14 * math.sin(th) * (1 - up_)) * e)
        w = c + Vector((r_ * math.cos(th), r_ * 0.8 * math.sin(th), 0.0))
        t = NIB.lerp(w, sm(u / 0.12)).lerp(RAISED, up_)
        return nib(feet(p, (0.07 * e, 0.05 * e, 0), (0.07 * e, -0.05 * e, 0)), t, 30 * up_)

    def write_wall(u):
        a, b = scrib(u, 1200, 5, 14)
        line = (u * 3) % 1.0 if u < 1 else 0.0
        p = Pose().l('hips', z=0.05, y=0.05).r('spine', x=10).r('chest', x=12).r('head', x=26 + 2 * a, z=-6 + 8 * line, y=9)
        flare(p, 0.25)
        z = 1.34 - 0.07 * int(min(u, 0.999) * 3) * (u < 1)
        return nib(feet(p), (0.42 - 0.34 * line + 0.02 * a, 0.92, z + 0.04 * b), 86)

    def strike(u):
        """The full stop."""
        hit, back = sm(u / 0.4), sm((u - 0.5) / 0.5)
        w, k = 1 - hit, hit * (1 - back)
        p = flare(tower(Pose(), w, max(w, k)), max(w, 0.7 * k)).l('hips', y=0.26 * k, z=-0.08 * k).r('spine', x=-12 * k).r('head', x=26 * k)
        t = (NIB.lerp(Vector((0.08, 1.08, 0.0)), k)).lerp(RAISED, w)
        return nib(feet(p, (0.07 * w, 0.05 * w + 0.3 * k, 0), (0.07 * w, -0.05 * w, 0), 0, -20 * k), t, 30 * w + 18 * k)

    def flinch(u):
        """Folds itself over the page, maps clamped shut."""
        e = sm(u / 0.2) * (1 - sm((u - 0.65) / 0.35))
        p = Pose().l('hips', y=-0.12 * e, z=-0.14 * e).r('spine', x=-12 * e, z=12 * e).r('chest', x=-16 * e).r('head', x=-22 * e, z=34 * e)
        flare(p, -0.25 * e, 2 * (1 if int(u * 24) % 2 else -1) * e).r('upperarm_L', x=30 * e, y=-10 * e)
        return nib(feet(p), NIB + Vector((-0.1 * e, -0.16 * e, 0.42 * e)), 40 * e)

    def stagger(u):
        e, d = (1 - u) ** 1.5 * sm(u / 0.12), decay_shake(u)
        p = Pose().l('hips', y=-0.12 * e, z=-0.05 * e).r('spine', x=18 * e, y=8 * d).r('chest', x=14 * e, y=8 * d).r('head', x=26 * e, z=22 * d, y=18 * d).r('jaw', x=-40 * e)
        flare(p, 0.6 * e, 9 * d).r('upperarm_L', x=20 * e, y=30 * e)
        return nib(feet(p, (0, -0.16 * e, 0.05 * e)), NIB + Vector((0.18 * e, -0.1 * e, 0.4 * e)), -20 * e)

    def death(u):
        """The legs go, the maps burst open and it settles on its own page."""
        a, b = sm(u / 0.45), sm((u - 0.3) / 0.6)
        p = Pose().l('hips', z=-0.5 * a, y=-0.06 * a).r('hips', y=16 * b).r('spine', x=-20 * a, y=14 * b).r('chest', x=-26 * a - 10 * b, y=10 * b)
        p.r('neck', x=-12 * b).r('head', x=22 * a - 8 * b, z=-30 * b, y=24 * b).r('jaw', x=-44 * a + 10 * b)
        flare(p, 0.9 * sm((u - 0.2) / 0.25) - 0.15 * b)
        p.r('upperarm_L', y=40 * b, x=20 * b).r('hand_L', x=-50 * b)
        return nib(feet(p, (0.1 * a, 0.05 * a, 0), (0.14 * a, 0.1 * a, 0)), NIB + Vector((0.16 * b, 0.1 * b, 0.1 * a)), 58 * b)

    def emerge(u):
        """The nib comes up first and hooks the floor."""
        e = sm((u - 0.25) / 0.65)
        p = Pose().l('hips', z=-1.75 * (1 - e)).r('chest', x=-10 * (1 - e)).r('head', x=34 * math.sin(math.pi * e)).r('jaw', x=-22 * math.sin(math.pi * e))
        flare(p, 0.5 * math.sin(math.pi * e) - 0.15 * (1 - e))
        q = sm(u / 0.2)
        up_ = math.sin(math.pi * min(1.0, u / 0.3))
        return nib(feet(p, (0, 0, -1.75 * (1 - e)), (0, 0, -1.75 * (1 - e))), NIB + Vector((0, -0.1 * (1 - e), 0.3 * up_ - 1.1 * (1 - q))), 0)

    m.clip('idle', 1600, ground(m, idle))
    m.clip('walk', 1200, ground(m, walk))
    m.clip('tell', 2000, ground(m, write_floor))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death))
    m.clip('emerge', 900, emerge)
    m.clip('write_wall', 1200, ground(m, write_wall))
    m.clip('write_floor', 2000, ground(m, write_floor))
    m.clip('flinch_light', 600, ground(m, flinch))
    return m


# =================================================================== SPIRAL HOUND / ALPHA
def _hound(m, alpha=False, death_ms=900):
    """Wire wound round something heavy. Head-on it is all shoulders, ruff and jaw."""
    m.bone('hips', (0, -0.42, 0.74))
    m.bone('chest', (0, 0.0, 0.78), 'hips')
    m.bone('neck', (0, 0.26, 0.86), 'chest')
    m.bone('neck_2', (0, 0.42, 0.85), 'neck')
    m.bone('head', (0, 0.54, 0.82), 'neck_2')
    m.bone('jaw', (0, 0.58, 0.77), 'head')
    m.bone('hackles', (0, 0.16, 1.02), 'chest')
    m.bones_m('ruff', (0.09, 0.3, 0.87), 'neck')
    m.bone('tail_1', (0, -0.6, 0.76), 'hips')
    m.bone('tail_2', (0, -0.76, 0.62), 'tail_1')
    LEG = {'front': ((0.17, 0.16, 0.84), (0.41, 0.0, 1.04), (0.27, 0.3, 0.0), 'chest'), 'back': ((0.12, -0.46, 0.78), (0.32, -0.32, 1.0), (0.24, -0.6, 0.0), 'hips')}
    for e, (a, k, f, par) in LEG.items():
        m.bones_m('leg_%s_upper' % e, a, par)
        m.bones_m('leg_%s_lower' % e, k, 'leg_%s_upper' % e)

    def bb(p):
        return 'chest' if p[1] > -0.2 else 'hips'

    # the mass inside: deep chest, nothing at the waist, bunched haunches
    m.tube([(0, 0.32, 0.84), (0, 0.2, 0.8), (0, 0.02, 0.76), (0, -0.18, 0.82)], [0.1, 0.19, 0.2, 0.09], INK, 'chest', sides=8)
    m.tube([(0, -0.16, 0.82), (0, -0.32, 0.84), (0, -0.5, 0.8), (0, -0.62, 0.77)], [0.075, 0.09, 0.115, 0.05], INK, 'hips', sides=7)
    # wire wound round it, sunk in at the waist
    n, turns = (40, 6.5) if not alpha else (54, 8.5)

    def core(y):
        """(centre z, radius) of the wire at y."""
        K = ((-0.64, 0.77, 0.06), (-0.5, 0.8, 0.13), (-0.32, 0.84, 0.105), (-0.17, 0.82, 0.095), (0.02, 0.77, 0.212), (0.2, 0.81, 0.205), (0.34, 0.84, 0.12))
        for (y0, z0, r0), (y1, z1, r1) in zip(K, K[1:]):
            if y <= y1:
                w = sm((y - y0) / (y1 - y0))
                return lerp(z0, z1, w), lerp(r0, r1, w)
        return K[-1][1:]
    for w in ((0.0, math.pi) if alpha else (0.0,)):
        pts, bn = [], []
        for i in range(n):
            t = i / (n - 1)
            y = -0.62 + 0.95 * t
            z, r = core(y)
            th = t * turns * 2 * math.pi + w
            r += 0.012 * hrand(i, 3)
            q = (r * math.cos(th), y, z + r * 1.04 * math.sin(th))
            pts.append(q)
            bn.append(bb(q))
        m.tube(pts, 0.0145, LGREY if w == 0 else GREY, bn, sides=3)
    m.tube([(0, 0.24, 0.85), (0, 0.44, 0.85)], [0.1, 0.075], INK, 'neck', sides=7)
    m.tube([(0, 0.4, 0.85), (0, 0.58, 0.83)], [0.078, 0.07], INK, 'neck_2', sides=7)
    for i in range(3 if not alpha else 5):
        y = 0.32 + (0.2 * i / (2 if not alpha else 4))
        m.ring((0, y, 0.852), 0.094, 0.094, GREY, 'neck' if y < 0.41 else 'neck_2', r=0.0095, n=7, sides=3, axis='y', wob=0.1, seed=i)
    # the ruff: wire ends standing out all round the neck, so from the front it is a black burst with teeth in it
    N = 13 if not alpha else 19
    for k in range(N):
        a = math.radians(-58 + 296 * k / (N - 1))
        ln = (0.33 + 0.09 * hrand(k, 5)) * (1.0 if not alpha else 1.12)
        o = Vector((math.cos(a), 0, math.sin(a)))
        b = Vector((0, 0.27 + 0.05 * (k % 2), 0.86)) + o * 0.085
        bone = 'hackles' if o.z > 0.72 else ('ruff_R' if o.x > 0 else 'ruff_L')
        m.tube([b, b + o * ln * 0.55 + Vector((0, 0.02, 0)), b + o * ln + Vector((0.03 * hrand(k, 8), -0.12, 0.03 * hrand(k, 9)))], [0.034, 0.022, 0.002], INK if k % 3 else GREY, bone, sides=3)
        m.tube([b + o * ln * 0.5 + Vector((0, 0.03, 0)), b + o * ln * 0.99 + Vector((0.03 * hrand(k, 8), -0.1, 0.03 * hrand(k, 9)))], [0.0095, 0.003], CHALK, bone, sides=3, glow=0.1)
    # head: a heavy dry skull, wide at the hinge, split past the ears
    m.tube([(0, 0.5, 0.855), (0, 0.61, 0.885), (0, 0.71, 0.868), (0, 0.83, 0.828), (0, 0.99, 0.805)], [0.06, 0.112, 0.094, 0.062, 0.036], CHALK, 'head', sides=7, glow=0.16)
    m.tube([(0, 0.53, 0.775), (0, 0.72, 0.735), (0, 0.95, 0.735)], [0.066, 0.05, 0.022], LGREY, 'jaw', sides=6, glow=0.1)
    m.tube([(0, 0.55, 0.806), (0, 0.7, 0.766), (0, 0.9, 0.75)], [0.045, 0.036, 0.014], BLACK, 'jaw', sides=6)
    m.tube([(0, 0.54, 0.812), (0, 0.72, 0.792), (0, 0.93, 0.78)], [0.07, 0.05, 0.02], BLACK, 'head', sides=6)
    m.ell((0, 0.975, 0.825), (0.022, 0.028, 0.017), BLACK, 'head', seg=5, rings=3)
    for s, sd in ((1, '_R'), (-1, '_L')):
        m.ell((s * 0.058, 0.712, 0.908), (0.038, 0.058, 0.042), BLACK, 'head', seg=6, rings=4, rot=(0, s * 24, 0))
        m.tube([(s * 0.012, 0.8, 0.899), (s * 0.02, 0.87, 0.872), (s * 0.008, 0.945, 0.846)], [0.003, 0.0125, 0.004], BLACK, 'head', sides=3)   # long nose slits, seen when the head is down
        m.tube([(s * 0.1, 0.58, 0.9), (s * 0.09, 0.67, 0.94), (s * 0.03, 0.775, 0.895)], [0.012, 0.021, 0.004], CHALK, 'head', sides=3, glow=0.16)   # brow
        m.tube([(s * 0.105, 0.56, 0.86), (s * 0.108, 0.65, 0.83), (s * 0.06, 0.78, 0.822)], [0.012, 0.017, 0.005], LGREY, 'head', sides=3)   # cheek
        m.spike((s * 0.08, 0.56, 0.935), (s * 0.19, 0.38, 1.06), 0.034, CHAR, 'head', sides=3)
        for j in range(6):
            y = 0.655 + 0.058 * j
            w = 0.068 - 0.0075 * j
            m.spike((s * w, y, 0.808 - 0.003 * j), (s * w * 1.08, y + 0.014, 0.742 - 0.024 * abs(hrand(j, s + 4)) - (0.045 if j == 4 else 0)), 0.0115, CHALK, 'head', glow=0.3)
            m.spike((s * (w - 0.016), y + 0.022, 0.752), (s * (w - 0.01), y + 0.022, 0.812 + 0.018 * hrand(j, s + 7)), 0.0095, CHALK, 'jaw', glow=0.3)
        m.ell((s * 0.2, 0.12, 0.93), (0.095, 0.15, 0.17), INK, 'chest', seg=7, rings=4, rot=(18, s * 20, 0))     # shoulders
        for q in range(3):                                # wire pulled tight over them
            z = 0.84 + 0.085 * q
            w = 0.1 * math.sqrt(max(0.1, 1 - ((z - 0.93) / 0.19) ** 2))
            c = Vector((s * (0.2 + 0.32 * (z - 0.93)), 0.12, z))
            m.tube([c + Vector((-s * w * 0.3, 0.155 * w / 0.1, 0.02)), c + Vector((s * w * 0.75, 0.115 * w / 0.1, 0.0)), c + Vector((s * w * 1.12, 0.0, -0.01)), c + Vector((s * w * 0.6, -0.13 * w / 0.1, 0.01))],
                   [0.004, 0.0105, 0.0105, 0.004], LGREY, 'chest', sides=3)
        m.ell((s * 0.14, -0.46, 0.8), (0.075, 0.13, 0.13), INK, 'hips', seg=6, rings=4)
    m.ell((0.068, 0.756, 0.926), 0.012, WHITE, 'head', seg=5, rings=3, eye=1.0)
    m.tube([(-0.02, 0.665, 0.95), (-0.095, 0.71, 0.9), (-0.08, 0.765, 0.85)], 0.009, GREY, 'head', sides=3)     # the other socket is wired shut
    m.tube([(-0.09, 0.65, 0.88), (-0.092, 0.71, 0.905), (-0.04, 0.775, 0.91)], 0.009, GREY, 'head', sides=3)
    for k in range(6 if not alpha else 8):                # spine
        y = 0.08 - 0.115 * k * (1 if not alpha else 0.75)
        z, r = core(y)
        b = Vector((0.015 * hrand(k, 2), y, z + r))
        m.spike(b, b + Vector((0.04 * hrand(k, 1), -0.12, 0.11 + 0.03 * hrand(k, 4))), 0.022, GREY if k % 2 else LGREY, bb(b))
    if alpha:
        for k in range(10):                               # a ridge of loose wire ends the pack does not have
            y = 0.2 - 0.08 * k
            s = 1 if k % 2 else -1
            z, r = core(y)
            b = Vector((s * 0.05, y, z + r * 0.9))
            m.tube([b, b + Vector((s * 0.07, -0.06, 0.13)), b + Vector((s * (0.13 + 0.04 * hrand(k, 3)), -0.17, 0.22 + 0.08 * abs(hrand(k, 6))))], [0.016, 0.012, 0.002], LGREY, bb(b), sides=3)
    m.tube([(0, -0.58, 0.78), (0, -0.76, 0.62), (0, -0.86, 0.42), (0, -0.82, 0.28)], [0.024, 0.016, 0.012, 0.003], GREY, ['hips', 'tail_1', 'tail_2', 'tail_2'], sides=3)
    FT = {}
    for e, (a, k, f, par) in LEG.items():
        for s, sd in ((1, '_R'), (-1, '_L')):
            A, K, F = (Vector((s * v[0], v[1], v[2])) for v in (a, k, f))
            FT[e, sd] = F
            fr = e == 'front'
            m.tube([A, A.lerp(K, 0.5) + Vector((0, 0.02, 0)), K], [0.11 if fr else 0.09, 0.09, 0.05], INK, 'leg_%s_upper%s' % (e, sd), sides=5)
            m.spike(K, K + (K - A).normalized() * 0.11, 0.034, LGREY, 'leg_%s_lower%s' % (e, sd), sides=4)
            h = Vector((s * (abs(F.x) + 0.035), F.y - (0.1 if fr else 0.13), 0.24))      # hock
            m.tube([K, K.lerp(h, 0.45), h, F + Vector((0, 0, 0.035))], [0.048, 0.062, 0.032, 0.034], CHAR, 'leg_%s_lower%s' % (e, sd), sides=5)
            m.tube([K + Vector((s * 0.03, 0.02, 0)), K.lerp(h, 0.45) + Vector((s * 0.05, 0.035, 0)), h + Vector((s * 0.022, 0.01, 0))], [0.003, 0.0085, 0.003], LGREY, 'leg_%s_lower%s' % (e, sd), sides=3)
            for t in (-1, 0, 1):
                m.spike(F + Vector((0.02 * t, -0.01, 0.036)), F + Vector((0.062 * t, 0.14 - 0.02 * abs(t), 0.0)), 0.019, CHALK, 'leg_%s_lower%s' % (e, sd))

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
        p.r('hackles', x=-6 * e).rm('ruff', z=8 * e).r('tail_1', z=5 * cyc(u)).r('tail_2', z=9 * cyc(u, 1, -0.15))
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
        """Wind-up pose: belly down, elbows up, the ruff thrown wide open round a gaping mouth."""
        f = (1 if int(u * 11) % 2 else -1) * (u < 1)
        p.l('hips', z=-0.3 * e, y=-0.14 * e).r('hips', x=-4 * e).r('chest', x=4 * e, y=2 * f * e)
        p.r('neck', x=2 * e).l('neck_2', y=0.04 * e).r('neck_2', x=4 * e).l('head', y=0.05 * e).r('head', x=19 * e, z=3 * f * e).r('jaw', x=-54 * e)
        p.r('hackles', x=-34 * e).rm('ruff', z=26 * e, y=-10 * e).r('tail_1', x=-60 * e).r('tail_2', x=-30 * e, z=12 * f * e)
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
        p.r('head', x=-6 * e, y=3 * f * e).r('jaw', x=-56 * e).r('hackles', x=(-30 + 4 * f) * e).rm('ruff', z=(24 + 3 * f) * e).r('tail_1', x=30 * e)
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
