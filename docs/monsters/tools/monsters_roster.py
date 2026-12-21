"""New enemy roster (REFINEMENT_PLAN_v3, monster brief addendum). Same conventions as monsters.py.

Blender coordinates: +Z up, monsters face +Y (exports as glTF -Z), right side (_R) at +X.
Existing monsters.py is untouched; this module has its own REGISTRY.
"""
import math
import numpy as np
from mathutils import Vector, Matrix, Euler, Quaternion
from sz_lib import (Model, Pose, mix, sm, hrand, step, lunge, decay_shake, cyc,
                    INK, CHAR, GREY, LGREY, CHALK, WHITE, BLACK)
from monsters import (biped_bones, biped_idle, biped_walk, biped_stagger, biped_death,
                      biped_emerge, biped_strike, flick)

REGISTRY = {}


def monster(mid):
    def deco(fn):
        REGISTRY[mid] = fn
        return fn
    return deco


# ------------------------------------------------------------------ helpers
def set_rot(p, bone, R):
    """Set a bone rotation from a world-axes 3x3 matrix (replaces any euler on that bone)."""
    e = R.to_euler('XYZ')
    v = p._v(bone)
    v[0], v[1], v[2] = math.degrees(e.x), math.degrees(e.y), math.degrees(e.z)
    return p


def axis_rot(p, bone, axis, deg):
    q = Quaternion(Vector(axis).normalized(), math.radians(deg))
    return set_rot(p, bone, q.to_matrix())


def fib(i, n):
    """Fibonacci sphere direction i of n."""
    y = 1 - 2 * (i + 0.5) / n
    r = math.sqrt(max(0.0, 1 - y * y))
    th = i * math.pi * (3 - math.sqrt(5))
    return Vector((r * math.cos(th), y, r * math.sin(th)))


def funnel(m, c, y0, y1, r0, r1, col_out, col_in, col_rim, bone, n=12, th=0.014):
    """Closed double-shell frustum around the Y axis (a lamp reflector). r0/r1 = (rx, rz)."""
    cx, cy, cz = c

    def ringv(y, r, col):
        return [m._V((cx + r[0] * math.cos(2 * math.pi * j / n), y, cz + r[1] * math.sin(2 * math.pi * j / n)),
                     col, bone, {}) for j in range(n)]
    o0, o1 = ringv(y0, r0, col_out), ringv(y1, r1, col_out)
    i0 = ringv(y0, (r0[0] - th, r0[1] - th), col_in)
    i1 = ringv(y1, (r1[0] - th, r1[1] - th), col_in)
    r1o = ringv(y1, r1, col_rim)
    r1i = ringv(y1, (r1[0] - th, r1[1] - th), col_rim)
    r0o = ringv(y0, r0, col_out)
    r0i = ringv(y0, (r0[0] - th, r0[1] - th), col_in)
    for j in range(n):
        k = (j + 1) % n
        m._F([o0[j], o0[k], o1[k], o1[j]])        # outer wall
        m._F([i0[j], i1[j], i1[k], i0[k]])        # inner wall
        m._F([r1o[j], r1o[k], r1i[k], r1i[j]])    # open rim
        m._F([r0o[j], r0i[j], r0i[k], r0o[k]])    # closed back


def ground(m, fn, bone='hips'):
    """Wrap a pose function so the lowest vertex sits exactly on the floor in every frame.

    Call it after all geometry exists: it snapshots the vertices (the bmesh is freed before clips bake).
    """
    vs = list(m.bm.verts)
    if getattr(m, '_nsk', -1) != len(vs):
        m._sk = (np.array([tuple(v.co) for v in vs]), np.array([next(iter(v[m.ld].keys())) for v in vs]))
        m._nsk = len(vs)

    def wrapped(u):
        p = fn(u)
        return p.l(bone, z=-lowest(m, p) / m.S)
    return wrapped


def highest(m, p):
    return lowest(m, p, -1.0)


def lowest(m, p, sg=1.0):
    """Lowest (sg=-1: highest) world z of the posed mesh (rigid skinning, same maths as sz_lib.bake_clip)."""
    co, ix = m._sk
    M, low = [], 1e9
    for i, (name, head, parent) in enumerate(m.bones):
        v = p.get(name, (0,) * 6)
        L = (Matrix.Translation(head + Vector(v[3:]) * m.S)
             @ Euler([math.radians(x) for x in v[:3]], 'XYZ').to_matrix().to_4x4() @ Matrix.Translation(-head))
        M.append(M[m.bix[parent]] @ L if parent else L)
        c = co[ix == i]
        if len(c):
            z = np.array(M[i])[2]
            low = min(low, float((sg * (c @ z[:3] + z[3])).min()))
    return sg * low


def frame(d, t):
    """Orthonormal 3x3 with columns (d, t made square to d, d x t)."""
    d = Vector(d).normalized()
    t = Vector(t)
    t = (t - d * t.dot(d)).normalized()
    return Matrix((d, t, d.cross(t))).transposed()


def ik2(p, m, b1, b2, c, target, pole):
    """Two-bone reach: b1 (at A) and b2 (at B) bring rest point c to target, elbow toward pole."""
    A, B, C = m.bones[m.bix[b1]][1], m.bones[m.bix[b2]][1], Vector(c)
    T, pole = Vector(target), Vector(pole)
    l1, l2 = (B - A).length, (C - B).length
    d = T - A
    D = max(abs(l1 - l2) + 1e-3, min(l1 + l2 - 1e-3, d.length))
    d = d.normalized()
    a = (l1 * l1 - l2 * l2 + D * D) / (2 * D)
    side = (pole - d * pole.dot(d)).normalized()
    E = A + d * a + side * math.sqrt(max(0.0, l1 * l1 - a * a))
    n0, n1 = (B - A).cross(C - B), (E - A).cross(A + d * D - E)
    R1 = frame(E - A, n1) @ frame(B - A, n0).transposed()
    R2 = frame(A + d * D - E, n1) @ frame(C - B, n0).transposed()
    set_rot(p, b1, R1)
    set_rot(p, b2, R1.transposed() @ R2)


def reach(p, m, b1, b2, b3, wrist, target, pole, H=None):
    """ik2, then turn the hand bone so it keeps world attitude H (default: its rest attitude)."""
    ik2(p, m, b1, b2, wrist, target, pole)
    E = [Euler([math.radians(x) for x in p[b][:3]], 'XYZ').to_matrix() for b in (b1, b2)]
    return set_rot(p, b3, (E[0] @ E[1]).transposed() @ (H or Matrix.Identity(3)))


def world(m, p, bone):
    """World matrix of a posed bone, relative to rest."""
    if bone is None:
        return Matrix.Identity(4)
    _, head, parent = m.bones[m.bix[bone]]
    v = p.get(bone, (0,) * 6)
    return (world(m, p, parent) @ Matrix.Translation(head + Vector(v[3:]) * m.S)
            @ Euler([math.radians(x) for x in v[:3]], 'XYZ').to_matrix().to_4x4() @ Matrix.Translation(-head))


def plant(p, m, b1, b2, b3, wrist, target, pole, H=None):
    """reach with target, pole and H in world space: set the trunk first, then the hand stays where it is put."""
    inv = world(m, p, m.bones[m.bix[b1]][2]).inverted()
    R = inv.to_3x3()
    return reach(p, m, b1, b2, b3, wrist, inv @ Vector(target), R @ Vector(pole), R @ (H or Matrix.Identity(3)))


def tick(m, c, along, nrm, ln, w, col, bone, h=0.01, **a):
    """Pen tick / flame mark: a flat closed 4-triangle wedge lying on a surface, pointing along `along`."""
    c, n = Vector(c), Vector(nrm).normalized()
    al = Vector(along)
    al = (al - n * al.dot(n)).normalized()
    sd = al.cross(n) * (w / 2)
    b = c - n * 0.004
    v = [m._V(q, col, bone, a) for q in (b - al * ln / 2 - sd, b - al * ln / 2 + sd, b + al * ln / 2, c + n * h - al * ln * 0.15)]
    for f in ((0, 1, 2), (0, 1, 3), (1, 2, 3), (2, 0, 3)):
        m._F([v[k] for k in f])


def prism(m, o, X, Y, pts, th, col, bone, **a):
    """Extrude a convex 2D outline (in axes X, Y at o) by th, centred."""
    o, X, Y = Vector(o), Vector(X).normalized(), Vector(Y).normalized()
    n = X.cross(Y) * (th / 2)
    A = [m._V(o + X * x + Y * y - n, col, bone, a) for x, y in pts]
    B = [m._V(o + X * x + Y * y + n, col, bone, a) for x, y in pts]
    m._F(list(reversed(A)))
    m._F(B)
    for i in range(len(pts)):
        k = (i + 1) % len(pts)
        m._F([A[i], A[k], B[k], B[i]])


# =================================================================== A. LAMP EATER
@monster('lamp_eater')
def lamp_eater():
    """Starved crawler: high arched spine, head hung low, elbows above its back. The skin is black; only the flame-shaped
    splits in the hanging throat sac are lit, so in the dark it is a cluster of small flames with teeth over it."""
    m = Model('lamp_eater')
    m.bone('hips', (0, -0.48, 0.58))
    m.bone('spine', (0, -0.44, 0.92), 'hips')
    m.bone('chest', (0, -0.16, 1.24), 'spine')
    m.bone('neck', (0, 0.2, 1.2), 'chest')
    m.bone('head', (0, 0.46, 1.1), 'neck')
    m.bone('jaw', (0, 0.5, 1.05), 'head')
    m.bone('sac', (0, 0.42, 0.98), 'neck')
    m.bone('eye_L', (-0.085, 0.63, 1.2), 'head')
    m.bone('eye_R', (0.085, 0.63, 1.2), 'head')
    m.bones_m('upperarm', (0.2, 0.04, 1.24), 'chest')
    m.bones_m('forearm', (0.53, -0.1, 1.3), 'upperarm')
    m.bones_m('hand', (0.47, 0.46, 0.12), 'forearm')
    m.bones_m('thigh', (0.14, -0.48, 0.56), 'hips')
    m.bones_m('shin', (0.4, -0.16, 0.74), 'thigh')
    m.bones_m('foot', (0.3, -0.5, 0.08), 'shin')

    # wasted trunk: pinched waist, narrow barrel chest
    path = [(0, -0.5, 0.5), (0, -0.52, 0.72), (0, -0.44, 0.95), (0, -0.24, 1.18), (0, 0.0, 1.24), (0, 0.18, 1.2)]
    m.tube(path, [0.12, 0.1, 0.13, 0.19, 0.2, 0.12], INK, ['hips', 'hips', 'spine', 'chest', 'chest', 'chest'], sides=8)
    m.tube([(0, 0.14, 1.21), (0, 0.32, 1.17), (0, 0.5, 1.12)], [0.09, 0.06, 0.06], INK, 'neck', sides=6)
    # spine: long uneven processes, tallest over the shoulders
    for i in range(12):
        t = i / 11 * (len(path) - 1)
        k = min(int(t), len(path) - 2)
        a, b = Vector(path[k]), Vector(path[k + 1])
        c, d = a.lerp(b, t - k), (b - a).normalized()
        o = Vector((0, -d.z, d.y))
        r = (0.12, 0.1, 0.13, 0.19, 0.2, 0.12)[k]
        ln = 0.09 + 0.13 * math.sin(math.pi * min(1.0, i / 9)) + 0.025 * hrand(i, 3)
        bn = 'hips' if k < 2 else ('spine' if k < 3 else 'chest')
        m.spike(c + o * (r * 0.8), c + o * (r + ln) - d * 0.06, 0.036, LGREY if i % 3 else GREY, bn, sides=4)
    # ribs standing clear of the skin, open at the front
    for i in range(5):
        c = Vector((0, -0.36 + 0.115 * i, 1.03 + 0.05 * i - 0.012 * i * i))
        w = 0.17 + 0.03 * math.sin(i * 0.8)
        for s in (-1, 1):
            pts = [c + Vector((s * w * math.sin(a), 0.07 * a, 0.16 * math.cos(a) - 0.05 * a)) for a in (0.35, 1.0, 1.7, 2.35)]
            m.tube(pts, [0.02, 0.022, 0.02, 0.008], GREY, 'spine' if i < 1 else 'chest', sides=3)
    # shoulder blades cutting up through the back
    for s in (-1, 1):
        prism(m, (s * 0.15, -0.08, 1.3), (0, 1, 0), (s * 0.35, -0.25, 1), [(-0.13, -0.04), (0.1, -0.03), (0.0, 0.2)], 0.03, CHAR, 'chest')

    # head: a long starved face, sockets empty but for a point of light, the jaw hanging off it
    m.loft([((0, 0.6, 0.985), 0.058, 0.05), ((0, 0.6, 1.05), 0.07, 0.065), ((0, 0.585, 1.13), 0.108, 0.085), ((0, 0.58, 1.17), 0.098, 0.082),
            ((0, 0.565, 1.27), 0.112, 0.105), ((0, 0.54, 1.35), 0.085, 0.09), ((0, 0.52, 1.385), 0.03, 0.035)], LGREY, 'head', sides=9, phase=math.pi / 2)
    for s, sd in ((-1, '_L'), (1, '_R')):
        m.ell((s * 0.05, 0.645, 1.2), (0.042, 0.036, 0.058), BLACK, 'head', seg=7, rings=4)
        m.ell((s * 0.044, 0.68, 1.185), (0.0055, 0.005, 0.0055), WHITE, 'eye' + sd, seg=4, rings=2, eye=1.0)
        m.tube([(s * 0.012, 0.668, 1.11), (s * 0.02, 0.664, 1.07)], 0.011, BLACK, 'head', sides=3)
        # jaw rails and torn cheek strings
        m.tube([(s * 0.082, 0.54, 1.06), (s * 0.07, 0.58, 0.9), (s * 0.03, 0.63, 0.815)], [0.02, 0.018, 0.018], GREY, 'jaw', sides=4)
        m.tube([(s * 0.078, 0.575, 1.09), (s * 0.07, 0.595, 0.9)], 0.007, CHAR, 'jaw', sides=3)
    m.tube([(-0.035, 0.63, 0.815), (0.035, 0.63, 0.815)], 0.02, GREY, 'jaw', sides=4)
    m.ell((0, 0.545, 0.95), (0.062, 0.035, 0.12), BLACK, 'jaw', seg=7, rings=4)
    for j in range(7):                  # few teeth, long, none alike
        x = (j - 3) / 3
        y = 0.655 - 0.05 * x * x
        m.spike((0.052 * x, y, 1.0), (0.05 * x + 0.01 * hrand(j, 5), y + 0.005, 0.925 - 0.035 * hrand(j, 8)), 0.0095, CHALK, 'head')
        if j % 3 != 1:
            m.spike((0.045 * x, 0.635 - 0.03 * x * x, 0.825 + 0.03 * x * x), (0.05 * x, 0.65 - 0.03 * x * x, 0.885 + 0.025 * hrand(j, 6)), 0.009, CHALK, 'jaw')

    # throat sac: black hide split by packed flame marks
    prof = [(1.02, 0.06), (0.9, 0.075), (0.76, 0.11), (0.6, 0.16), (0.46, 0.165), (0.35, 0.11), (0.28, 0.02)]
    n = 12
    rows = [[m._V((r * math.cos(2 * math.pi * j / n), 0.44 + r * 0.9 * math.sin(2 * math.pi * j / n), z), INK, 'sac', {})
             for j in range(n)] for z, r in prof]
    for A, B in zip(rows, rows[1:]):
        for j in range(n):
            k = (j + 1) % n
            m._F([A[j], A[k], B[k], B[j]])
    m._F(rows[0]); m._F(list(reversed(rows[-1])))
    for q in range(9):
        z = 0.95 - 0.07 * q
        k = next(i for i in range(len(prof) - 1) if prof[i][0] >= z >= prof[i + 1][0])
        (z0, r0), (z1, r1) = prof[k], prof[k + 1]
        r = r0 + (r1 - r0) * (z0 - z) / (z0 - z1)
        cnt = max(5, int(2 * math.pi * r / 0.085))
        for j in range(cnt):
            th = 2 * math.pi * (j + 0.5 * (q % 2)) / cnt
            if math.sin(th) < -0.35 or hrand(j * 7 + q, 11) < 0.75 - 0.12 * q:   # sparse at the throat, packed at the bottom
                continue
            o = Vector((math.cos(th), 0.9 * math.sin(th), 0))
            nn = Vector((math.cos(th), math.sin(th) / 0.9, (r0 - r1) / (z0 - z1) * -1.0))
            tick(m, Vector((0, 0.44, z)) + o * r * 0.985, (0.12 * hrand(j + q * 9, 4), 0, 1), nn,
                 0.085 + 0.04 * hrand(j * 3 + q, 2), 0.022, CHALK, 'sac', h=0.012, glow=1.0)
    for x in (-0.05, 0.05):             # skin strands from chin to sac
        m.tube([(x, 0.56, 0.97), (x * 0.9, 0.5, 0.78)], 0.012, CHAR, 'sac', sides=3)

    # limbs: far too long, elbows carried above the back
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.tube([(s * 0.16, 0.04, 1.23), (s * 0.53, -0.1, 1.3)], [0.065, 0.04], CHAR, 'upperarm' + sd, sides=5)
        m.tube([(s * 0.53, -0.1, 1.3), (s * 0.51, 0.13, 0.82), (s * 0.47, 0.46, 0.12)], [0.045, 0.05, 0.028], CHAR, 'forearm' + sd, sides=5)
        m.spike((s * 0.52, -0.08, 1.28), (s * 0.57, -0.24, 1.4), 0.032, LGREY, 'forearm' + sd, sides=4)
        W = Vector((s * 0.47, 0.46, 0.11))
        for f in range(5):              # knuckles up, tips down
            a = (f - 2) * 0.42 - s * 0.12
            o = Vector((math.sin(a), math.cos(a), 0))
            ln = (0.75, 1.0, 1.1, 1.0, 0.7)[f]
            m.tube([W, W + o * 0.13 * ln + Vector((0, 0, 0.035))], [0.021, 0.018], GREY, 'hand' + sd, sides=3)
            m.spike(W + o * 0.125 * ln + Vector((0, 0, 0.036)), W + o * 0.29 * ln - Vector((0, 0, 0.11)), 0.02, CHALK, 'hand' + sd)
        m.tube([(s * 0.12, -0.5, 0.56), (s * 0.4, -0.16, 0.74)], [0.085, 0.045], INK, 'thigh' + sd, sides=5)
        m.tube([(s * 0.4, -0.16, 0.74), (s * 0.3, -0.5, 0.08)], [0.045, 0.028], CHAR, 'shin' + sd, sides=5)
        for f in (-1, 0, 1):
            m.spike((s * 0.3 + f * 0.02, -0.52, 0.05), (s * 0.3 + f * 0.075, -0.24, 0.0), 0.028, GREY, 'foot' + sd)

    HAND, FOOT = Vector((0.47, 0.46, 0.12)), Vector((0.3, -0.5, 0.08))

    def limbs(p, hr=(0, 0, 0), hl=(0, 0, 0), fr=(0, 0, 0), fl=(0, 0, 0), Hh=None):
        """Plant hands and feet at rest + offset (x is outward), whatever the trunk is doing."""
        for sd, s, h, f in (('_R', 1, hr, fr), ('_L', -1, hl, fl)):
            w = Vector((s * HAND.x, HAND.y, HAND.z))
            plant(p, m, 'upperarm' + sd, 'forearm' + sd, 'hand' + sd, w, w + Vector((s * h[0], h[1], h[2])), (s * 0.9, -0.8, 1.2), Hh)
            w = Vector((s * FOOT.x, FOOT.y, FOOT.z))
            plant(p, m, 'thigh' + sd, 'shin' + sd, 'foot' + sd, w, w + Vector((s * f[0], f[1], f[2])), (s * 0.8, 1.2, 0.8))
        return p

    def idle(u):  # almost still; the head ticks from side to side and one finger-hand tests the floor
        k = flick(u, 1800, 5)
        p = Pose().r('chest', x=1.5 * cyc(u)).r('spine', x=-1.2 * cyc(u))
        p.r('head', y=(16 * hrand(k, 2) if k % 3 == 0 and k else 0), z=6 * hrand(k // 2, 5) if k else 0)
        p.r('jaw', x=-4 - 4 * cyc(u, 1, 0.25)).r('sac', x=2.5 * cyc(u, 1, 0.3), y=2 * cyc(u))
        tap = max(0.0, math.sin(math.pi * min(1.0, max(0.0, (u - 0.6) / 0.12))))
        return limbs(p, hr=(0, 0.03 * tap, 0.07 * tap))

    def walk(u):  # the trunk lurches and rolls between the arms; the face stays level and fixed on you
        s = cyc(u)
        p = Pose().l('hips', z=-0.05 + 0.03 * cyc(u, 2), y=0.03 * cyc(u, 2, 0.2))
        p.r('hips', z=-6 * s, y=5 * s).r('chest', z=11 * s, y=-9 * s).r('head', z=-5 * s, y=4 * s, x=-3)
        p.r('sac', y=9 * cyc(u, 1, 0.12), x=4 * cyc(u, 2)).r('jaw', x=-9)

        def leg(ph, st, up):
            t = (u + ph) % 1.0
            return (0, st * (1 - 2 * t / 0.62), 0) if t < 0.62 else (0.04 * math.sin(math.pi * (t - 0.62) / 0.38), st * (-1 + 2 * sm((t - 0.62) / 0.38)), up * math.sin(math.pi * (t - 0.62) / 0.38))
        return limbs(p, leg(0.0, 0.2, 0.2), leg(0.5, 0.2, 0.2), leg(0.55, 0.13, 0.1), leg(0.05, 0.13, 0.1))

    def reared(p, e, gape):
        """Up on its haunches with the arms hung wide: nearly two metres of it, mouth open to the sac."""
        p.l('hips', z=0.1 * e, y=0.05 * e)
        p.r('spine', x=17 * e).r('chest', x=17 * e).r('neck', x=-6 * e).r('head', x=-26 * e).r('jaw', x=-34 * gape)
        p.l('neck', y=0.1 * e, z=0.03 * e).r('sac', x=-26 * e)       # sac swings back so the gape is never hidden
        return p

    def inhale(u):
        dip, e = sm(u / 0.22) * (1 - sm((u - 0.22) / 0.2)), sm((u - 0.24) / 0.42)
        gape = sm((u - 0.3) / 0.5)
        p = reared(Pose().l('hips', z=-0.12 * dip), e, gape)
        j = step(u, 1500, 15)
        p.r('head', y=5 * hrand(j, 3) * gape, z=4 * hrand(j, 4) * gape)
        p.l('sac', y=-0.03 * gape + 0.012 * hrand(j, 6) * gape, z=0.03 * gape)
        H = Quaternion((1, 0, 0), math.radians(52 * e)).to_matrix()
        return limbs(p, (0.14 * e, 0.0 * e, 0.62 * e), (0.14 * e, 0.0, 0.62 * e), Hh=H)

    def lunge_(peak, reach_, gape):
        def f(u):
            e = lunge(u, peak)
            g = sm(u / (peak * 0.7)) * (1 - sm((u - peak) / 0.14))
            p = Pose().l('hips', y=reach_ * e, z=-0.08 * e)
            p.r('spine', x=-10 * e).r('chest', x=-6 * e).r('neck', x=8 * e).r('head', x=12 * e).r('jaw', x=-gape * g)
            h = (-0.1 * e, (reach_ + 0.32) * e, 0.55 * e)
            return limbs(p, h, h, (0, 0.1 * e, 0), (0, 0.0, 0), Quaternion((1, 0, 0), math.radians(45 * e)).to_matrix())
        return f

    def recoil_light(u):  # folds down behind its own forearms
        e = sm(u / 0.28)
        p = Pose().l('hips', y=-0.16 * e, z=-0.2 * e).r('spine', x=8 * e).r('chest', x=-14 * e, z=14 * e)
        p.r('neck', x=-10 * e).r('head', x=-18 * e, z=38 * e, y=14 * e).r('jaw', x=6 * e).r('hips', z=3 * math.sin(u * 40) * (1 - u))
        h = (-0.34 * e, 0.12 * e, 0.98 * e)
        return limbs(p, h, (-0.28 * e, 0.16 * e, 0.8 * e), Hh=Quaternion((1, 0, 0), math.radians(100 * e)).to_matrix())

    def stagger(u):
        e, d = (1 - u) ** 1.5 * sm(u / 0.15), decay_shake(u)
        p = Pose().l('hips', y=-0.12 * e).r('spine', x=9 * e, y=5 * d).r('chest', x=10 * e, y=6 * d)
        p.r('head', x=14 * e, y=16 * d, z=10 * d).r('jaw', x=-34 * e).r('sac', y=16 * d, x=10 * e)
        return limbs(p, (0.1 * e, 0.0, 0.34 * e), (0.05 * e, -0.06 * e, 0.06 * e))

    def death(u):  # the arms give way one after the other and it goes down on its own throat
        a, b = sm(u / 0.5), sm((u - 0.2) / 0.55)
        p = Pose().l('hips', z=-0.34 * b, y=0.1 * b).r('spine', x=-14 * a - 8 * b, y=10 * b).r('chest', x=-14 * a, y=16 * b)
        p.r('neck', x=-12 * b).r('head', x=26 * b, y=34 * b, z=-18 * b).r('jaw', x=-48 * b).r('sac', x=62 * a, y=-14 * b)
        return limbs(p, (0.3 * a, 0.12 * a, 0.0), (0.42 * b, -0.42 * b, 0.0), (0.22 * b, 0.05, 0), (0.2 * b, -0.06, 0))

    def emerge(u):  # hands first, then the spine, the face last
        e = sm((u - 0.25) / 0.75)
        p = Pose().l('hips', z=-1.45 * (1 - e)).r('chest', x=-16 * (1 - e)).r('head', x=-30 * (1 - sm((u - 0.6) / 0.4))).r('jaw', x=-26 * math.sin(math.pi * u))
        up = sm(u / 0.3)
        h = lambda k: (0.0, 0.0, -0.62 * (1 - up) + 0.16 * math.sin(math.pi * min(1.0, max(0.0, (u - k) / 0.2))))
        return limbs(p, h(0.3), h(0.45), (0, 0, -1.4 * (1 - e)), (0, 0, -1.4 * (1 - e)))

    m.clip('idle', 1800, ground(m, idle))
    m.clip('walk', 900, ground(m, walk))
    m.clip('tell', 1500, ground(m, inhale))       # the lamp gutters for 1.5 s
    m.clip('strike', 200, ground(m, lunge_(0.4, 0.42, 26)))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death))
    m.clip('emerge', 900, emerge)
    m.clip('inhale', 1500, ground(m, inhale))
    m.clip('snuff', 400, ground(m, lunge_(0.5, 0.5, 34)))
    m.clip('recoil_light', 600, ground(m, recoil_light))
    return m


# =================================================================== B. HOLLOW MINER
@monster('hollow_miner')
def hollow_miner():
    """Same proportions as the box-built player rig (client avatarParts.ts), so it can replace it mid-stride."""
    m = Model('hollow_miner')
    biped_bones(m, 0.92, 1.2, 1.5, 1.52, shoulder=(0.29, 0, 1.46), elbow=(0.29, 0, 1.2),
                wrist=(0.29, 0, 0.92), hip=(0.12, 0, 0.92), knee=(0.12, 0, 0.5))
    m.bone('mask', (0, 0.12, 1.53), 'head')
    m.bones_m('door', (0.22, 0.13, 1.25), 'chest')
    # torso: a real box with an empty inside
    m.box((0, 0, 0.94), (0.46, 0.28, 0.1), INK, 'hips')
    m.box((0, 0.145, 0.94), (0.06, 0.012, 0.06), LGREY, 'hips')
    m.box((0, 0, 1.02), (0.44, 0.26, 0.08), CHAR, 'chest')
    m.box((0, 0, 1.47), (0.44, 0.26, 0.07), CHAR, 'chest')
    m.box((0, -0.115, 1.25), (0.44, 0.03, 0.4), CHAR, 'chest')
    m.box((0, -0.097, 1.25), (0.38, 0.01, 0.38), INK, 'chest')
    for s in (-1, 1):
        m.box((s * 0.205, 0, 1.25), (0.03, 0.26, 0.4), CHAR, 'chest')
        m.box((s * 0.186, 0, 1.25), (0.01, 0.22, 0.38), INK, 'chest')
    # inside: timber sets receding like a drift, and one far light
    for i, col in enumerate((CHALK, LGREY, GREY)):
        w, h, y, b = 0.165 - 0.045 * i, 0.17 - 0.045 * i, 0.09 - 0.065 * i, 0.03 - 0.005 * i
        for s in (-1, 1):
            m.box((s * w, y, 1.25), (b, 0.025, 2 * h), col, 'chest')
        m.box((0, y, 1.25 + h), (2 * w + 0.05, 0.03, b), col, 'chest')
    m.box((0, -0.085, 1.22), (0.022, 0.012, 0.03), WHITE, 'chest', glow=1.0)
    for s in (-1, 1):
        for z in (1.12, 1.2, 1.28, 1.36):   # side lagging boards
            m.box((s * 0.178, 0.02, z), (0.008, 0.15, 0.03), GREY, 'chest')
        m.box((s * 0.12, -0.135, 1.25), (0.05, 0.012, 0.48), GREY, 'chest')
        m.box((s * 0.12, 0.102, 0.52), (0.12, 0.012, 0.12), GREY, 'shin_R' if s > 0 else 'shin_L')
    m.box((0, -0.01, 1.83), (0.03, 0.26, 0.03), GREY, 'head')
    # head: hollow box under a hard hat; the face is only a plate
    m.box((0, -0.01, 1.63), (0.22, 0.22, 0.22), CHAR, 'head')
    m.box((0, 0.102, 1.63), (0.18, 0.01, 0.19), INK, 'head')
    m.box((0, 0.12, 1.63), (0.21, 0.022, 0.21), LGREY, 'mask')
    for s in (-1, 1):
        m.box((s * 0.05, 0.133, 1.65), (0.05, 0.008, 0.016), INK, 'mask', eye=1.0)
    m.box((0, 0, 1.51), (0.12, 0.12, 0.06), CHAR, 'neck')
    m.ell((0, -0.01, 1.735), (0.145, 0.155, 0.1), GREY, 'head', seg=10, rings=4)
    m.box((0, 0.03, 1.74), (0.28, 0.34, 0.02), GREY, 'head')
    m.box((0, 0.145, 1.785), (0.07, 0.05, 0.06), LGREY, 'head')
    m.box((0, 0.172, 1.785), (0.045, 0.01, 0.04), INK, 'head')      # a dead lamp
    for s, sd in ((-1, '_L'), (1, '_R')):
        m.box((s * 0.108, 0.14, 1.25), (0.214, 0.022, 0.4), CHAR, 'door' + sd)
        for z in (1.12, 1.25, 1.38):
            m.box((s * 0.03, 0.155, z), (0.022, 0.012, 0.022), LGREY, 'door' + sd)
        m.box((s * 0.13, 0.155, 1.34), (0.09, 0.01, 0.07), GREY, 'door' + sd)
        m.box((s * 0.29, 0, 1.34), (0.13, 0.15, 0.3), CHAR, 'upperarm' + sd)
        m.box((s * 0.29, 0, 1.06), (0.125, 0.145, 0.28), CHAR, 'forearm' + sd)
        m.box((s * 0.29, 0, 0.94), (0.14, 0.16, 0.07), GREY, 'forearm' + sd)
        m.box((s * 0.29, 0, 0.85), (0.11, 0.13, 0.13), LGREY, 'hand' + sd)
        m.box((s * 0.12, 0, 0.71), (0.17, 0.2, 0.43), CHAR, 'thigh' + sd)
        m.box((s * 0.12, 0, 0.32), (0.165, 0.19, 0.38), CHAR, 'shin' + sd)
        m.box((s * 0.12, 0.04, 0.08), (0.19, 0.3, 0.16), INK, 'shin' + sd)
        m.box((s * 0.12, 0.05, 0.015), (0.2, 0.31, 0.03), GREY, 'shin' + sd)

    def opened(p, e=1.0):
        p.r('door_R', z=-112 * e)
        p.r('door_L', z=112 * e)
        p.r('mask', x=-94 * e)
        return p

    def stride(u, a, k, arm):
        p, s = Pose(), cyc(u)
        p.r('thigh_R', x=a * s).r('thigh_L', x=-a * s)
        p.r('shin_R', x=-k * max(0.0, cyc(u, 1, 0.25))).r('shin_L', x=-k * max(0.0, cyc(u, 1, 0.75)))
        return p.r('upperarm_R', x=-arm * s).r('upperarm_L', x=arm * s)

    def unmask(u):  # slackens, then opens, then both arms go up for the blow
        a, b, c = sm(u / 0.4), sm((u - 0.3) / 0.4), sm((u - 0.65) / 0.35)
        p = opened(Pose(), b)
        p.r('spine', x=-7 * a * (1 - c) + 5 * c)
        p.r('neck', x=-9 * a * (1 - c))
        p.rm('upperarm', x=8 * a * (1 - c) + 158 * c, y=-9 * a)
        p.rm('forearm', x=12 * a + 20 * c)
        p.rm('hand', x=20 * a)
        return p

    def strike(u):  # starts where the tell ends; one heavy two-armed blow
        hit, back = sm(u / 0.4), sm((u - 0.5) / 0.5)
        e = hit * (1 - back)
        p = opened(Pose())
        p.l('hips', y=0.32 * e)
        p.r('spine', x=5 * (1 - hit) - 28 * e)
        p.rm('upperarm', x=158 * (1 - hit) + 62 * e, y=-9 * (1 - hit), z=10 * e)
        p.rm('forearm', x=32 * (1 - hit) + 10 * e)
        return p.r('thigh_R', x=26 * e).r('thigh_L', x=-22 * e)

    def death(u):  # tips over stiff as a cupboard
        p = opened(Pose())
        f = min(1.0, u / 0.75) ** 2.2
        b = math.sin(max(0.0, (u - 0.75) / 0.25) * math.pi) * 5
        return p.r('root', x=90 * f - b).rm('upperarm', y=-10 * f)

    m.clip('idle', 1600, ground(m, lambda u: Pose().r('spine', x=0.5 * cyc(u))))
    m.clip('walk', 900, ground(m, lambda u: opened(stride(u, 25, 24, 9))))
    m.clip('walk_with', 1000, ground(m, lambda u: stride(u, 20, 16, 0)))
    m.clip('tell', 1200, ground(m, unmask))
    m.clip('unmask', 1200, ground(m, unmask))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, lambda u: opened(biped_stagger(u, amp=7))))
    m.clip('death', 900, ground(m, death, 'root'))
    m.clip('emerge', 900, lambda u: biped_emerge(u, height=1.85))
    return m


# =================================================================== C. TESSELLATE
@monster('tessellate')
def tessellate():
    """13 torn sheet-metal blades on a small black core: 6 are jointed legs, 7 close over the core like a claw.
    The same from every side, so it has no head and no front, until the claw tips over, opens, and there are teeth in it."""
    m = Model('tessellate')
    CZ, NL, NC = 1.2, 6, 7
    L1, L2, C1, C2 = 0.55, 1.42, 0.5, 0.76
    m.bone('hips', (0, 0, CZ))
    m.bone('crown', (0, 0, CZ), 'hips')

    def az(k, n, off=0.0):
        return 2 * math.pi * k / n + off

    def rad(a):
        return Vector((math.sin(a), math.cos(a), 0))

    def tan(a):
        return Vector((math.cos(a), -math.sin(a), 0))

    LA = [az(k, NL, math.pi / 6) for k in range(NL)]
    ATT = [rad(a) * 0.12 + Vector((0, 0, CZ - 0.05)) for a in LA]
    FOOT = [rad(a) * 0.8 for a in LA]

    def knee(A, T, pole):
        d = T - A
        D = max(abs(L1 - L2) + 1e-3, min(L1 + L2 - 1e-3, d.length))
        d.normalize()
        a = (L1 * L1 - L2 * L2 + D * D) / (2 * D)
        s = (pole - d * pole.dot(d)).normalized()
        return A + d * a + s * math.sqrt(max(0.0, L1 * L1 - a * a)), A + d * D

    def legF(k, T, pole=None):
        """Frames of both leg plates, in the space of the hips at rest."""
        E, T = knee(ATT[k], T, pole or rad(LA[k]) + Vector((0, 0, 1.2)))
        return frame(E - ATT[k], tan(LA[k])), frame(T - E, tan(LA[k])), E

    def crF(k, p1, p2, spin=0.0, tw=14.0):
        """Frames of both claw plates in the space of the crown; p1, p2 = degrees off its axis."""
        a = az(k, NC, math.radians(spin))
        out = []
        for q in (p1, p2):
            q = math.radians(q)
            d = rad(a) * math.sin(q) + Vector((0, 0, math.cos(q)))
            F = frame(d, tan(a))
            out.append((Quaternion(d, math.radians(tw)).to_matrix() @ F))
        return out

    SHUT = (50.0, -28.0)
    LR = [legF(k, FOOT[k]) for k in range(NL)]
    CR = [crF(k, *SHUT) for k in range(NC)]
    CA = [rad(az(k, NC)) * 0.1 + Vector((0, 0, CZ + 0.05)) for k in range(NC)]
    for k in range(NL):
        m.bone('leg_%d' % k, ATT[k], 'hips')
        m.bone('blade_%d' % k, LR[k][2], 'leg_%d' % k)
    for k in range(NC):
        m.bone('claw_%d' % k, CA[k], 'crown')
        m.bone('hook_%d' % k, CA[k] + CR[k][0].col[0] * C1, 'claw_%d' % k)

    def plate(o, F, secs, cols, bone, edge=1, th=0.016):
        """secs: (distance, left, right) along F's first axis. One edge is ground bright, the other is torn."""
        d, t, n = F.col[0], F.col[1], F.col[2]
        for i, ((r0, a0, b0), (r1, a1, b1)) in enumerate(zip(secs, secs[1:])):
            prism(m, o, d, t, [(r0, a0), (r1, a1), (r1, b1), (r0, b0)], th, cols[i % len(cols)], bone)
        m.tube([o + d * r + t * (b if edge > 0 else a) for r, a, b in secs], 0.011, LGREY, bone, sides=3, caps=False)

    def marks(o, F, rs, ln, bone):
        d, n = F.col[0], F.col[2]
        out = 1 if n.dot(o + d * 0.3 - Vector((0, 0, CZ))) > 0 else -1
        for r in rs:
            for f in (out,):
                tick(m, o + d * r + n * (0.008 * f), d, n * f, ln, 0.02, CHALK, bone, h=0.008)

    for k in range(NL):
        F1, F2, E = LR[k]
        plate(ATT[k], F1, [(0.0, -0.03, 0.03), (0.3, -0.07, 0.07), (L1 + 0.1, -0.035, 0.05)], (INK, CHAR), 'leg_%d' % k)
        # shin: a long knife, torn along the back, needle at the floor
        plate(E, F2, [(-0.16, -0.012, 0.012), (0.06, -0.1, 0.075), (0.42, -0.05, 0.085), (0.46, -0.085, 0.08), (0.92, -0.03, 0.05), (L2, -0.002, 0.004)],
              (CHAR, GREY, INK, CHAR, GREY), 'blade_%d' % k)
        marks(E, F2, (0.16, 0.28, 0.58, 0.7), 0.07, 'blade_%d' % k)
    for k in range(NC):
        (F1, F2), b = CR[k], 'claw_%d' % k
        E = CA[k] + F1.col[0] * C1
        plate(CA[k], F1, [(0.0, -0.035, 0.035), (0.28, -0.11, 0.1), (C1 + 0.08, -0.09, 0.1)], (INK, CHAR), b)
        plate(E, F2, [(-0.1, -0.05, 0.05), (0.1, -0.11, 0.115), (0.34, -0.055, 0.1), (0.37, -0.09, 0.095), (C2, 0.03, 0.04)],
              (CHAR, GREY, INK, CHAR), 'hook_%d' % k)
        marks(E, F2, (0.12, 0.22, 0.46), 0.06, 'hook_%d' % k)

    # core: black, a pinprick between every pair of blades, and a throat of teeth where the claw meets
    c = Vector((0, 0, CZ))
    m.ell(c + Vector((0, 0, 0.02)), (0.17, 0.17, 0.2), BLACK, 'crown', seg=9, rings=5)
    for k in range(NC):
        a = az(k + 0.5, NC)
        m.ell(c + rad(a) * 0.165 + Vector((0, 0, 0.06)), 0.013, WHITE, 'crown', seg=4, rings=2, eye=1.0)
    m.ring(c + Vector((0, 0, 0.17)), 0.17, 0.17, CHAR, 'crown', r=0.022, n=12, sides=3)
    for n, r, z, ln in ((14, 0.165, 0.18, 0.15), (9, 0.1, 0.19, 0.1)):
        for j in range(n):
            o = rad(az(j, n))
            m.spike(c + o * r + Vector((0, 0, z)), c + o * (r - 0.06) + Vector((0, 0, z + ln * (1 + 0.3 * hrand(j, n)))), 0.013, CHALK, 'crown')

    def claw(p, k, p1, p2, spin=0.0, tw=14.0):
        A, B = crF(k, p1, p2, spin, tw)
        W1 = A @ CR[k][0].transposed()
        set_rot(p, 'claw_%d' % k, W1)
        return set_rot(p, 'hook_%d' % k, W1.transposed() @ B @ CR[k][1].transposed())

    def legR(p, k, F1, F2):
        W1 = F1 @ LR[k][0].transposed()
        set_rot(p, 'leg_%d' % k, W1)
        return set_rot(p, 'blade_%d' % k, W1.transposed() @ F2 @ LR[k][1].transposed())

    def foot(p, k, T, pole=None):
        """World-space foot target: call after the hips are posed."""
        inv = world(m, p, 'hips').inverted()
        F1, F2, _ = legF(k, inv @ Vector(T), pole)
        return legR(p, k, F1, F2)

    def stand(p, off=None):
        for k in range(NL):
            foot(p, k, FOOT[k] + (off[k] if off else Vector()))
        return p

    def snap(u, t0, d=0.05):
        x = (u - t0) / d
        return 0.0 if x <= 0 else x if x < 1 else 1.0 + 0.12 * math.exp(-2.5 * (x - 1)) * math.sin(6 * (x - 1))

    def idle(u):
        """Nearly still. The claw clicks round one notch, waits, and clicks back; one leg feels the floor."""
        p = Pose().l('hips', z=0.012 * cyc(u))
        spin = 360 / NC * (snap(u, 0.3) - snap(u, 0.74)) if u < 1 else 0.0
        for k in range(NC):
            b = 5 * cyc(u, 1, k / NC)
            claw(p, k, 50 + b, -28 + 1.5 * b, spin)
        off = [Vector() for _ in range(NL)]
        t = max(0.0, math.sin(math.pi * min(1.0, max(0.0, (u - 0.5) / 0.16))))
        off[0] = Vector((0.04 * t, 0.1 * t, 0.16 * t))
        return stand(p, off)

    def gait(u, dx, dy, st=0.27, up=0.3):
        """Two sets of three legs stab in turn; the core does not bob at all, which is the wrong part."""
        p = Pose()
        off = []
        for k in range(NL):
            t = (u + 0.5 * (k % 2)) % 1.0
            if t < 0.6:
                s, z = 1 - 2 * t / 0.6, 0.0
            else:
                q = (t - 0.6) / 0.4
                s, z = -1 + 2 * sm(q), up * math.sin(math.pi * q ** 1.5)
            off.append(Vector((dx * st * s, dy * st * s, z)))
        for k in range(NC):
            b = 9 * cyc(u, 2, k / NC * 2)
            claw(p, k, 50 + b, -28 - b)
        p.r('crown', x=-13 * dy, y=13 * dx)
        return stand(p, off)

    def side(sgn):
        def f(u):
            e = math.sin(math.pi * u)
            p = gait(u, sgn, 0, 0.27 * min(1.0, 4 * u, 4 * (1 - u)), 0.3 * min(1.0, 6 * u, 6 * (1 - u)))
            for k in range(NC):
                claw(p, k, 50 + 14 * e, -28 + 10 * e)
            v = p._v('crown')
            v[1] = 16 * sgn * e
            return p
        return f

    OPEN = (74.0, 38.0)

    def opened(p, e, blades, spin, up):
        """The claw tips over to face you with every blade out; the two front legs come up beside it."""
        p.l('hips', z=0.16 * e, y=-0.12 * e).r('crown', x=-82 * e)
        for k in range(NC):
            w = blades[k]
            claw(p, k, mix1(50, OPEN[0], w), mix1(-28, OPEN[1], w), spin, 14 + 20 * w)
        for k in range(NL):
            f = FOOT[k]
            if k in (0, NL - 1):
                s = 1 if f.x > 0 else -1
                f = f.lerp(Vector((s * 0.72, 0.85, 2.35)), up)
            foot(p, k, f)
        return p

    def mix1(a, b, w):
        return a + (b - a) * w

    def tell(u):
        """Tips over, then the blades crack open one after another and the ring turns like a saw."""
        e = sm(u / 0.3)
        bl = [snap(u, 0.2 + 0.075 * ((k * 3) % NC), 0.05) if u < 1 else 1.0 for k in range(NC)]
        p = opened(Pose(), e, bl, 154 * sm((u - 0.25) / 0.75), sm((u - 0.3) / 0.35))
        if u < 1:
            j = step(u, 1200, 15)
            p.r('crown', y=2.5 * hrand(j, 3) * e, z=2.5 * hrand(j, 5) * e)
        return p

    def strike(u):
        """Every blade shuts at once on whatever is in front."""
        shut, back = sm(u / 0.38), sm((u - 0.5) / 0.5)
        k1 = 1 - back
        p = Pose().l('hips', y=(0.55 * shut - 0.12) * k1, z=0.16 * k1 - 0.12 * shut * k1).r('crown', x=-82 * k1)
        for k in range(NC):
            a, b = mix1(OPEN[0], 26, shut), mix1(OPEN[1], -16, shut)
            claw(p, k, mix1(a, 50, back), mix1(b, -28, back), mix1(154, 360 / NC * 3, back), mix1(34, 14, back))
        for k in range(NL):
            f = FOOT[k]
            if k in (0, NL - 1):
                s = 1 if f.x > 0 else -1
                f = f.lerp(Vector((s * 0.72, 0.85, 2.35)).lerp(Vector((s * 0.12, 1.6, 0.75)), shut), k1)
            foot(p, k, f)
        return p

    def stagger(u):
        e, d = (1 - u) ** 1.4 * sm(u / 0.15), decay_shake(u)
        p = Pose().l('hips', z=-0.26 * e, y=-0.14 * e).r('hips', y=9 * d, x=9 * e).r('crown', x=22 * e, y=18 * d)
        for k in range(NC):
            claw(p, k, 50 + 32 * e * abs(hrand(k, 3)) + 10 * d, -28 + 60 * e * abs(hrand(k, 4)))
        off = [Vector((0.16 * hrand(k, 5), 0.16 * hrand(k, 6), 0.3 * max(0.0, hrand(k, 7)))) * e for k in range(NL)]
        return stand(p, off)

    def death(u):
        """Drops, rolls, and the legs curl in over it one by one, the way a spider's do."""
        a = sm(u / 0.45)
        p = Pose().l('hips', z=-0.95 * a).r('hips', x=24 * a, y=16 * a).r('crown', x=-30 * a, y=-20 * a)
        for k in range(NC):
            w = sm((u - 0.06 * k) / 0.4)
            claw(p, k, mix1(50, 96 + 12 * hrand(k, 2), w), mix1(-28, 112 + 16 * hrand(k, 5), w), 0, mix1(14, 40 * hrand(k, 8), w))
        for k in range(NL):
            w = sm((u - 0.25 - 0.07 * ((k * 5) % NL)) / 0.36)
            F1, F2, _ = legF(k, world(m, p, 'hips').inverted() @ (FOOT[k] + rad(LA[k]) * 0.35 * a))
            G1, G2, _ = legF(k, Vector((0, 0, CZ + 0.85)) + rad(LA[k]) * (0.08 + 0.12 * hrand(k, 9)), rad(LA[k]) - Vector((0, 0, 0.1)))
            legR(p, k, slerp(F1, G1, w), slerp(F2, G2, w))
        return p

    def slerp(A, B, w):
        a, b = A.to_quaternion(), B.to_quaternion()
        if a.dot(b) < 0:
            b.negate()
        return a.slerp(b, max(0.0, min(1.0, w))).to_matrix()

    def wall(a, y=0.0):
        d = Vector((math.sin(a), y, math.cos(a)))
        return frame(d, (math.cos(a), 0.12, -math.sin(a)))  # a little pitch, so the plates shingle

    def flatten(p, w, wl, twitch=0.0):
        """w[k]: 1 = pressed flat against the wall. Claw blades make the star, legs fold across it as chords."""
        p.r('crown', x=-90 * wl)
        for k in range(NC):
            q = w[k]
            claw(p, k, mix1(50, 90 - (twitch if k == 2 else 0), q), mix1(-28, 90 - (3 * twitch if k == 2 else 0), q), 0, mix1(14, 7, q))
        for k in range(NL):
            q = w[NC + k]
            F1, F2, _ = legF(k, world(m, p, 'hips').inverted() @ FOOT[k])
            a = LA[k]
            legR(p, k, slerp(F1, wall(a, -0.02 * (k % 3)), q), slerp(F2, wall(a + math.radians(128), -0.03 + 0.015 * (k % 2)), q))
        return p

    def folded(u):
        s = flick(u, 1600, 8)
        return flatten(Pose(), [1.0] * (NC + NL), 1.0, 5.0 if s in (6, 7, 9) else 0.0)

    def unfold(u):
        """Legs peel off the wall first and take the weight, then the claw comes up and shuts."""
        w = [1 - sm((u - 0.4 - 0.05 * k) / 0.28) for k in range(NC)] + [1 - sm((u - 0.055 * ((k * 5) % NL)) / 0.4) for k in range(NL)]
        if u >= 1:
            w = [0.0] * (NC + NL)
        return flatten(Pose(), w, 1 - sm((u - 0.35) / 0.55))

    def emerge(u):
        """Shut claw first, straight up through the floor; then the legs hook out and slam down in pairs."""
        up = sm(u / 0.7)
        p = Pose().l('hips', z=-2.5 * (1 - up))
        for k in range(NC):
            b = math.sin(math.pi * sm((u - 0.6) / 0.4))
            claw(p, k, mix1(24, 50, sm((u - 0.45) / 0.4)) + 22 * b, mix1(-12, -28, sm((u - 0.45) / 0.4)) + 26 * b)
        for k in range(NL):
            w = sm((u - 0.3 - 0.09 * (k % 3)) / 0.36)
            G1, G2, _ = legF(k, Vector((0, 0, CZ - 1.6)) + rad(LA[k]) * 0.18)
            T = FOOT[k] + Vector((0, 0, 0.75 * math.sin(math.pi * w)))
            F1, F2, _ = legF(k, world(m, p, 'hips').inverted() @ T)
            legR(p, k, slerp(G1, F1, w), slerp(G2, F2, w))
        return p

    m.clip('idle', 1800, ground(m, idle))
    m.clip('walk', 800, ground(m, lambda u: gait(u, 0, 1)))
    m.clip('tell', 1200, ground(m, tell))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death))
    m.clip('emerge', 900, emerge)
    m.clip('folded', 1600, ground(m, folded))
    m.clip('unfold', 900, ground(m, unfold))
    m.clip('mirror_step_L', 400, ground(m, side(-1)))
    m.clip('mirror_step_R', 400, ground(m, side(1)))
    return m


# =================================================================== D. SCRIVENER
@monster('scrivener')
def scrivener():
    m = Model('scrivener')
    m.bone('hips', (0, -0.08, 0.58))
    m.bone('spine', (0, -0.08, 0.75), 'hips')
    m.bone('chest', (0, -0.04, 0.98), 'spine')
    m.bone('neck', (0, 0.12, 1.2), 'chest')
    m.bone('head', (0, 0.2, 1.26), 'neck')
    m.bone('upperarm_R', (0.24, 0.02, 1.12), 'chest')
    m.bone('forearm_R', (0.47, -0.16, 1.36), 'upperarm_R')
    m.bone('hand_R', (0.42, 0.42, 0.66), 'forearm_R')
    m.bone('upperarm_L', (-0.24, 0.04, 1.08), 'chest')
    m.bone('forearm_L', (-0.36, 0.06, 0.82), 'upperarm_L')
    m.bone('hand_L', (-0.2, 0.32, 0.8), 'forearm_L')
    m.bones_m('thigh', (0.13, -0.06, 0.56), 'hips')
    m.bones_m('shin', (0.14, 0.0, 0.3), 'thigh')
    m.bone('scroll', (0.05, -0.2, 0.72), 'hips')
    NIB = Vector((0.4, 0.66, 0.0))

    def tb(p):
        return 'hips' if p.z < 0.66 else ('spine' if p.z < 0.9 else 'chest')

    m.loft([((0, -0.08, 0.5), 0.17, 0.14), ((0, -0.1, 0.8), 0.2, 0.17), ((0, -0.03, 1.1), 0.21, 0.17),
            ((0, 0.06, 1.24), 0.12, 0.1)], INK, tb, sides=8)

    def roll(a, b, r, col, bone, rows, seed):  # a rolled map with rows of writing and a dark hollow end
        a, b = Vector(a), Vector(b)
        ax = (b - a).normalized()
        m.tube([a, b], r, col, bone, sides=7)
        for e, s in ((a, -1), (b, 1)):
            m.tube([e - ax * s * 0.01, e + ax * s * 0.006], r * 0.62, INK, bone, sides=5)
        out = Vector(((a + b).x, (a + b).y + 0.16, 0))
        out = (out - ax * out.dot(ax)).normalized()
        sd = ax.cross(out)
        for i in range(rows):
            for j in range(3):
                th = (j - 1) * 0.75 + 0.12 * hrand(i * 3 + j, seed)
                n = out * math.cos(th) + sd * math.sin(th)
                c = a + ax * ((b - a).length * (i + 0.8) / (rows + 0.6)) + n * r * 0.95
                tick(m, c, ax.cross(n), n, r * (0.6 + 0.2 * hrand(i + j, seed + 1)), 0.026, INK if (i + j) % 3 else GREY, bone, h=0.012)

    roll((0.02, 0.1, 0.5), (0.04, 0.17, 1.12), 0.085, CHALK, 'chest', 6, 1)
    roll((-0.15, 0.06, 0.46), (-0.17, 0.12, 1.2), 0.08, LGREY, 'chest', 6, 2)
    roll((0.18, 0.04, 0.52), (0.2, 0.1, 1.26), 0.075, LGREY, 'chest', 6, 3)
    roll((-0.24, -0.1, 0.5), (-0.27, -0.14, 1.3), 0.085, CHALK, 'chest', 6, 4)
    roll((0.25, -0.14, 0.44), (0.24, -0.16, 1.18), 0.085, CHALK, 'chest', 6, 5)
    roll((-0.1, -0.25, 0.48), (-0.12, -0.32, 1.42), 0.09, LGREY, 'chest', 6, 6)
    roll((0.1, -0.26, 0.5), (0.13, -0.3, 1.32), 0.08, CHALK, 'chest', 6, 7)
    for z, y, rx, ry in ((0.7, -0.07, 0.33, 0.3), (1.04, -0.07, 0.34, 0.33)):
        m.ring((0, y, z), rx, ry, CHAR, 'chest', r=0.028, n=12, sides=4)
    # shift ledgers strapped on the hump
    for i, (z, a) in enumerate(((1.3, 8), (1.38, -7))):
        m.box((0, -0.08, z), (0.32, 0.26, 0.075), CHAR, 'chest', rot=(-14, 0, a))
        m.box((0, -0.065, z), (0.29, 0.27, 0.045), CHALK, 'chest', rot=(-14, 0, a))
    # trailing scroll
    m.tube([(0.05, -0.22, 0.6), (0.02, -0.34, 0.3), (0.05, -0.42, 0.03)], [0.07, 0.06, 0.05], LGREY, 'scroll', sides=5)
    # paper-cone head, point bent to the page
    A, B = Vector((0, 0.1, 1.33)), Vector((0, 0.52, 1.0))
    m.tube([(0, 0.06, 1.18), (0, 0.16, 1.27)], 0.06, INK, 'neck', sides=5)
    m.tube([A, A.lerp(B, 0.5), B], [0.17, 0.095, 0.014], CHALK, 'head', sides=9)
    ax = (B - A).normalized()
    m.tube([A - ax * 0.012, A + ax * 0.01], 0.14, INK, 'head', sides=7)
    up = Vector((0, 0, 1)); up = (up - ax * up.dot(ax)).normalized(); sd = ax.cross(up)
    for i in range(5):
        for j in range(5):
            th, f = (j - 2) * 0.62, 0.1 + 0.15 * i
            n = up * math.cos(th) + sd * math.sin(th)
            tick(m, A.lerp(B, f) + n * (0.168 - 0.15 * f), ax.cross(n), n + ax * 0.35, 0.07 - 0.008 * i, 0.024, INK, 'head', h=0.012)
    # the writing arm
    m.tube([(0.22, 0.02, 1.1), (0.47, -0.16, 1.36)], [0.055, 0.045], GREY, 'upperarm_R', sides=5)
    m.tube([(0.47, -0.16, 1.36), (0.42, 0.42, 0.66)], [0.045, 0.036], GREY, 'forearm_R', sides=5)
    m.ell((0.47, -0.16, 1.36), 0.06, CHAR, 'forearm_R', seg=6, rings=4)
    m.ell((0.42, 0.42, 0.66), 0.06, CHAR, 'hand_R', seg=6, rings=4)
    m.tube([(0.42, 0.42, 0.66), (0.41, 0.56, 0.27)], [0.04, 0.05], LGREY, 'hand_R', sides=5)
    m.spike((0.41, 0.555, 0.28), NIB, 0.055, INK, 'hand_R', sides=4)
    # the short arm holds the open ledger
    m.tube([(-0.22, 0.04, 1.08), (-0.36, 0.06, 0.82)], [0.05, 0.042], GREY, 'upperarm_L', sides=5)
    m.tube([(-0.36, 0.06, 0.82), (-0.2, 0.32, 0.8)], [0.042, 0.036], GREY, 'forearm_L', sides=5)
    for s in (-1, 1):
        m.box((-0.12 + s * 0.095, 0.4, 0.82), (0.19, 0.25, 0.025), CHAR, 'hand_L', rot=(-12, -s * 12, 0))
        m.box((-0.12 + s * 0.092, 0.4, 0.84), (0.17, 0.23, 0.02), CHALK, 'hand_L', rot=(-12, -s * 12, 0))
        for i in range(5):
            tick(m, (-0.12 + s * 0.092, 0.31 + 0.045 * i, 0.872 - 0.0095 * i), (1, 0, 0), (0, 0.2, 1), 0.13, 0.024, INK, 'hand_L', h=0.012)
        sdn = '_R' if s > 0 else '_L'
        m.tube([(s * 0.13, -0.06, 0.58), (s * 0.14, 0.0, 0.3)], [0.075, 0.06], CHAR, 'thigh' + sdn, sides=5)
        m.tube([(s * 0.14, 0.0, 0.3), (s * 0.14, -0.04, 0.05)], [0.06, 0.05], CHAR, 'shin' + sdn, sides=5)
        m.box((s * 0.14, 0.03, 0.03), (0.13, 0.25, 0.06), INK, 'shin' + sdn)

    WR = Vector((0.42, 0.42, 0.66))

    def nib(p, target, down=1.0):
        """Put the nib on `target`. The hand keeps its rest attitude (down=1) or points forward (down=0)."""
        H = Quaternion((1, 0, 0), math.radians(100 * (1 - down)))
        t = Vector(target) - (H.to_matrix() @ (NIB - WR))
        return reach(p, m, 'upperarm_R', 'forearm_R', 'hand_R', WR, t, (0.6, -0.5, 1), H.to_matrix())

    def scrib(u, dur, seed, fps=12):
        s = flick(u, dur, fps)
        return (hrand(s, seed), hrand(s, seed + 2)) if s else (0.0, 0.0)

    def idle(u):  # keeps notes in the ledger's direction, head nodding along the line
        a, b = scrib(u, 1600, 1)
        p = nib(Pose(), NIB + Vector((0.06 * a, 0.04 * b, 0.0)))
        return p.r('head', z=7 * cyc(u), x=1.5 * a).r('hand_L', x=2 * cyc(u, 1, 0.2)).r('scroll', y=4 * cyc(u))

    def walk(u):  # shuffle; the nib never leaves the floor
        s = cyc(u)
        p = nib(Pose(), NIB + Vector((0.03 * cyc(u, 4), 0.1 * s, 0.0)))
        p.r('thigh_R', x=15 * s).r('thigh_L', x=-15 * s)
        p.r('shin_R', x=-14 * max(0.0, cyc(u, 1, 0.25))).r('shin_L', x=-14 * max(0.0, cyc(u, 1, 0.75)))
        return p.r('hips', y=3 * s).r('head', y=-4 * s).r('scroll', x=8 * cyc(u, 1, 0.3), y=5 * s)

    def write_floor(u):  # circles that tighten: the ring closing
        e = sm(u / 0.12)
        r_ = 0.3 * (1 - 0.85 * sm(u))
        th = 2 * math.pi * (1.2 * u + 3.8 * u * u)
        c = Vector((0.18, 0.78, 0.0))
        p = nib(Pose(), NIB.lerp(c + Vector((r_ * math.cos(th), r_ * 0.8 * math.sin(th), 0.0)), e))
        p.r('spine', x=-5 * e).r('head', x=-12 * e, z=-10 * e + 6 * math.cos(th) * e)
        return p.r('hand_L', x=10 * e)

    def write_wall(u):
        a, b = scrib(u, 1200, 5, 14)
        line = (u * 3) % 1.0
        x = 0.42 - 0.34 * line if u < 1 else 0.42
        p = nib(Pose(), (x + 0.02 * a, 0.86, 1.32 - 0.07 * int(min(u, 0.999) * 3) * (1 if u < 1 else 0) + 0.04 * b), 0.0)
        return p.r('head', x=22 + 2 * a, z=-6 + 8 * line * (u < 1))

    def strike(u):  # the full stop: nib stabbed into the page
        up = sm(u / 0.2) * (1 - sm((u - 0.2) / 0.2))
        e = lunge(u)
        p = nib(Pose(), NIB + Vector((-0.2 * e, 0.2 * e, 0.5 * up)))
        return p.r('spine', x=-10 * e).r('head', x=-14 * e)

    def flinch(u):  # folds itself over the page
        e = sm(u / 0.25) * (1 - sm((u - 0.65) / 0.35))
        p = nib(Pose(), NIB + Vector((0.05 * e, -0.3 * e, 0.12 * e)))
        p.r('head', x=-20 * e, z=35 * e).r('spine', x=8 * e, z=10 * e)
        p.r('upperarm_L', x=70 * e).r('forearm_L', x=30 * e).r('hand_L', x=60 * e)
        return p.l('hips', y=-0.12 * e)

    def stagger(u):
        e, d = (1 - u) ** 1.5 * sm(u / 0.15), decay_shake(u)
        p = nib(Pose(), NIB + Vector((0.1 * d, 0.0, 0.25 * e)))
        p.r('spine', x=12 * e, y=6 * d).r('head', x=16 * e, z=10 * d)
        return p.r('upperarm_L', x=20 * e, y=15 * e).r('thigh_R', x=-8 * e)

    def death(u):  # the bundle sags, then spills on its side
        a, f = sm(u / 0.4), sm((u - 0.25) / 0.7)
        p = Pose().rm('thigh', x=50 * a).rm('shin', x=-90 * a)
        p.r('head', x=-25 * a, z=30 * f).r('spine', x=-12 * a)
        p.r('upperarm_R', x=30 * f, y=30 * f).r('forearm_R', x=40 * f).r('upperarm_L', x=-30 * f).r('hand_L', x=-60 * f)
        return p.r('root', y=-84 * f)

    def emerge(u):
        e = sm(u / 0.8)
        p = nib(Pose(), NIB + Vector((0, -0.05 * (1 - e), 0.9 * (1 - e))))
        return p.l('root', z=-1.6 * (1 - e)).r('head', z=20 * math.sin(u * 16) * (1 - e))

    m.clip('idle', 1600, ground(m, idle))
    m.clip('walk', 1200, ground(m, walk))
    m.clip('tell', 2000, ground(m, write_floor))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death, 'root'))
    m.clip('emerge', 900, emerge)
    m.clip('write_wall', 1200, ground(m, write_wall))
    m.clip('write_floor', 2000, ground(m, write_floor))
    m.clip('flinch_light', 600, ground(m, flinch))
    return m


# =================================================================== E. SURVEYOR
@monster('surveyor')
def surveyor():
    """A hooded thing on three stilts, built only from straight rods at right angles and hung with rotten survey canvas.
    Rods slide and snap in quarter turns. Only the cloth and the pale plumb bob in the hood ever swing."""
    m = Model('surveyor')
    HZ = 1.3
    m.bone('hips', (0, -0.04, HZ))
    m.bone('mast', (0, -0.06, 1.34), 'hips')
    m.bone('crossarm', (0, -0.06, 2.12), 'mast')
    m.bone('hood', (0, 0.0, 2.2), 'mast')
    m.bone('head', (0, 0.2, 2.52), 'hood')           # the plumb line pivots here
    m.bones_m('upperarm', (0.41, -0.06, 2.12), 'crossarm')
    m.bones_m('forearm', (0.41, -0.06, 1.62), 'upperarm')
    m.bones_m('hand', (0.41, 0.3, 1.62), 'forearm')
    m.bones_m('cloth', (0.3, -0.12, 2.1), 'crossarm')
    m.bone('cloth_B', (0, -0.16, 2.1), 'crossarm')
    LEG = {'R': (0.19, 0.07), 'L': (-0.19, 0.07), 'B': (0.0, -0.36)}
    for k, (x, y) in LEG.items():
        m.bone('thigh_' + k, (x, y, HZ), 'hips')
        m.bone('shin_' + k, (x, y, 0.66), 'thigh_' + k)
    for i in range(5):
        m.bone('rod_%d' % (i + 1), (0, -0.2, 1.58), 'rod_%d' % i if i else 'mast')

    def rod(a, b, w, col, bone, faces, hcol=GREY, gap=0.09):
        """Square rod a-b with slanted hatch strokes along the given faces."""
        a, b = Vector(a), Vector(b)
        c, d = (a + b) / 2, b - a
        ax = max(range(3), key=lambda i: abs(d[i]))
        size = [w, w, w]
        size[ax] = abs(d[ax])
        m.box(c, size, col, bone)
        n = max(1, int(d.length / gap))
        u = d.normalized()
        for f in faces:
            f = Vector(f)
            s = u.cross(f)
            for i in range(n):
                tick(m, a + u * ((i + 0.5) * d.length / n) + f * w / 2, s + u * 0.9, f, w * 1.25, 0.022, hcol, bone, h=0.012)

    F, B = (0, 1, 0), (0, -1, 0)
    # stilts: no feet, just driven points
    for k, (x, y) in LEG.items():
        o = (1 if x > 0 else -1, 0, 0)
        fs = [B, o] if k == 'B' else [F, o]
        rod((x, y, 0.6), (x, y, HZ + 0.05), 0.075, CHAR, 'thigh_' + k, fs)
        rod((x, y, 0.16), (x, y, 0.72), 0.06, CHAR, 'shin_' + k, fs, LGREY, 0.12)
        m.spike((x, y, 0.17), (x, y, 0.0), 0.05, LGREY, 'shin_' + k, sides=4)
        m.box((x, y, 0.66), (0.1, 0.1, 0.07), INK, 'thigh_' + k)
    m.box((0, 0.07, HZ), (0.46, 0.07, 0.08), CHAR, 'hips')
    m.box((0, -0.15, HZ), (0.07, 0.48, 0.08), CHAR, 'hips')
    # mast with a few thin rungs, half lost under the canvas
    m.box((0, -0.06, 1.72), (0.08, 0.08, 0.84), INK, 'mast')
    for i in range(5):
        z, w = 1.46 + 0.1 * i, 0.06 + 0.018 * i
        m.box((0, 0.06, z), (2 * w, 0.02, 0.018), GREY, 'mast')
        for s in (-1, 1):
            m.box((s * w, 0.0, z), (0.018, 0.14, 0.018), CHAR, 'mast')
    # shoulders, and arms that hang then turn a hard corner toward you
    rod((-0.45, -0.06, 2.12), (0.45, -0.06, 2.12), 0.075, CHAR, 'crossarm', [F])
    for s, sd in ((-1, '_L'), (1, '_R')):
        x = s * 0.41
        rod((x, -0.06, 1.6), (x, -0.06, 2.12), 0.065, CHAR, 'upperarm' + sd, [F, (s, 0, 0)])
        rod((x, -0.09, 1.62), (x, 0.32, 1.62), 0.06, CHAR, 'forearm' + sd, [(s, 0, 0)])
        m.box((x, 0.3, 1.6), (0.15, 0.06, 0.06), INK, 'hand' + sd)
        for f in range(4):              # surveying pins for fingers, splayed, nearly to the knee joints
            fx = x + (f - 1.5) * 0.042
            m.spike((fx, 0.3, 1.6), (fx + (f - 1.5) * 0.055, 0.3 + 0.05 * hrand(f, s + 5), (0.98, 0.78, 0.86, 1.12)[f if s > 0 else 3 - f]), 0.0145, GREY, 'hand' + sd, sides=4)
    # hood: a peaked cowl stooping forward over nothing; black inside
    arch = [(-0.17, 2.12), (-0.165, 2.36), (-0.1, 2.52), (0.0, 2.6), (0.1, 2.52), (0.165, 2.36), (0.17, 2.12)]
    for k, col, flip in ((1.0, CHAR, False), (0.93, BLACK, True)):
        rings = []
        for y, w, h, d in ((-0.13, 0.72, 0.93, 0.0), (0.05, 1.0, 1.0, 0.0), (0.24, 0.96, 0.99, 0.16)):
            rings.append([m._V((x * w * k, (y + d * max(0.0, z - 2.3) / 0.3) * k, 2.12 + (z - 2.12) * h * k), col, 'hood', {}) for x, z in arch])
        for A, B2 in zip(rings, rings[1:]):
            for j in range(len(arch) - 1):
                q = [A[j], A[j + 1], B2[j + 1], B2[j]]
                m._F(q[::-1] if flip else q)
        m._F(rings[0] if flip else rings[0][::-1])
    rim = [(x * 0.96, 0.245 + 0.16 * max(0.0, z - 2.3) / 0.3, 2.12 + (z - 2.12) * 0.99) for x, z in arch]
    m.tube(rim, 0.013, LGREY, 'hood', sides=3)          # worn edge: the opening has to read in the dark
    for s in (-1, 1):
        for x0, x1 in ((0.12, 0.2), (0.2, 0.33)):
            m.tube([(s * x0, 0.12 - 0.1 * x0, 2.23 - 0.3 * x0), (s * x1, 0.135 - 0.2 * x1, 1.9)], 0.008, GREY, 'crossarm', sides=3)
    # mantle: canvas dragged down over the shoulders
    m.loft([((0, -0.05, 1.9), 0.4, 0.17), ((0, -0.05, 2.1), 0.36, 0.18), ((0, -0.03, 2.2), 0.22, 0.17), ((0, -0.02, 2.27), 0.13, 0.13)], INK, 'crossarm', sides=9)
    # the bob: a narrow pale blade of a face, split by one sight slot
    m.box((0, 0.17, 2.5), (0.012, 0.012, 0.09), GREY, 'head')
    secs = [(2.47, 0.018), (2.43, 0.058), (2.35, 0.074), (2.24, 0.052), (1.92, 0.004)]
    m.loft([((0, 0.17, z), r, r) for z, r in reversed(secs)], LGREY, 'head', sides=5, phase=math.pi / 2 + math.pi / 5)
    m.box((0, 0.224, 2.33), (0.024, 0.03, 0.17), BLACK, 'head')
    m.ell((0, 0.242, 2.37), (0.008, 0.005, 0.012), WHITE, 'head', seg=4, rings=2, eye=1.0, glow=1.0)

    # canvas: long straight strips, split and uneven at the hem
    def strip(x, y, w, top, bot, col, bone, side=False):
        X = (0, 1, 0) if side else (1, 0, 0)
        L = top - bot
        prism(m, (x, y, top), X, (0, 0, -1), [(-w / 2, 0), (w / 2, 0), (w * 0.44, L * 0.82), (w * 0.12 * hrand(int(x * 97) + int(y * 31), 2), L), (-w * 0.46, L * 0.74)], 0.014, col, bone)
    for i in range(7):
        x = -0.36 + 0.12 * i
        strip(x, -0.13 - 0.02 * (i % 2), 0.135, 2.15, 0.72 + 0.26 * abs(hrand(i, 7)) + 0.3 * abs(x), INK if i % 2 else CHAR, 'cloth_B')
    for s, sd in ((-1, '_L'), (1, '_R')):
        for i, (y, bot) in enumerate(((-0.08, 1.12), (0.02, 0.98))):
            strip(s * (0.35 - 0.012 * i), y, 0.12, 2.15, bot, (CHAR, INK)[i], 'cloth' + sd, side=True)
        strip(s * 0.29, 0.05, 0.13, 2.15, 1.16 + 0.1 * (s > 0), INK, 'cloth' + sd)
        strip(s * 0.19, 0.035, 0.1, 2.15, 1.5, CHAR, 'cloth' + sd)
    for s, sd in ((-1, '_L'), (1, '_R')):
        for i, (x, y, w, bot) in enumerate(((0.2, 0.125, 0.15, 1.28), (0.3, 0.11, 0.13, 1.08), (0.105, 0.115, 0.08, 1.5))):
            strip(s * x, y, w, 2.02, bot + 0.07 * hrand(i, s + 3), (INK, CHAR, INK)[i], 'cloth' + sd)
        for i in range(3):              # rags off the forearm
            strip(s * 0.41, 0.0 + 0.1 * i, 0.11, 1.64, 1.3 - 0.12 * i + 0.08 * hrand(i, s + 7), (CHAR, INK, CHAR)[i], 'forearm' + sd, side=True)
    # five nested tubes, 1.25 m each, stowed through the chest
    for i in range(5):
        w = 0.1 - 0.01 * i
        m.box((0, -0.24 + 0.004 * i, 1.58), (w, 1.25, w), (CHAR, INK, GREY, CHAR, LGREY)[i], 'rod_%d' % (i + 1))
    m.spike((0, 0.38, 1.58), (0, 0.62, 1.58), 0.036, CHALK, 'rod_5', sides=4)

    def swing(p, a, b=0.0):
        return p.r('head', x=a, y=b)

    def drift(p, u, k=1.0):
        return p.r('cloth_B', x=-2.5 * k + 2 * k * cyc(u, 1, 0.2)).r('cloth_R', x=1.5 * k * cyc(u, 1, 0.4)).r('cloth_L', x=1.5 * k * cyc(u, 1, 0.7))

    def extend(p, e):  # 0..1 = 0..6 m in front of the origin
        for i in range(5):
            p.l('rod_%d' % (i + 1), y=1.08 * e)
        return p

    def clack(u, t0, d=0.06):  # hard mechanical move, small ring at the end
        x = (u - t0) / d
        return 0.0 if x <= 0 else x if x < 1 else 1.0 + 0.05 * math.exp(-3 * (x - 1)) * math.sin(7 * (x - 1))

    def idle(u):  # dead still except the face; now and then the pins of one hand click shut
        k = flick(u, 2000, 8)
        p = drift(swing(Pose(), 4 * cyc(u), 7 * cyc(u, 1, 0.25)), u)
        return p.r('hand_R', x=9 * (k in (5, 7))).r('hand_L', x=9 * (k == 12))

    def walk(u):  # stilts slide on straight tracks, one lands every third of the cycle; it jerks forward on each
        p = Pose()
        for i, k in enumerate(('R', 'B', 'L')):
            t = (u + i / 3) % 1.0
            p.l('thigh_' + k, y=0.21 * (1 - 2 * t / 0.68) if t < 0.68 else 0.21 * (-1 + 2 * sm((t - 0.68) / 0.24)))
            p.l('shin_' + k, z=0.2 * math.sin(math.pi * min(1.0, (t - 0.68) / 0.3)) if t > 0.68 else 0.0)
        t = (u * 3) % 1.0 if u < 1 else 0.0
        jolt = math.exp(-5 * t) * math.sin(math.pi * min(1.0, t * 3))
        p.l('mast', z=-0.05 * jolt).l('upperarm_R', z=0.05 * jolt).l('upperarm_L', z=0.05 * jolt)
        p.r('hand_R', x=6 * jolt).r('hand_L', x=6 * jolt)
        return drift(swing(p, 9 * cyc(u, 3, 0.1), 12 * cyc(u)), u, 2.6)

    def cocked(p, a, b, c):
        """a: pins snap up to point at you. b: it stoops to eye height. c: the rod draws back."""
        p.r('hand_R', x=90 * a).r('hand_L', x=90 * a)
        p.l('upperarm_R', x=-0.17 * a, z=0.22 * b).l('upperarm_L', x=0.17 * a, z=0.22 * b)
        p.l('mast', z=-0.42 * b, y=0.1 * b)
        return p.l('rod_1', y=-0.32 * c)

    def tell(u):  # clack, clack, clack; then the face swings up level and stops, looking down the axis
        p = cocked(Pose(), clack(u, 0.06), clack(u, 0.3, 0.09), clack(u, 0.56))
        e = sm((u - 0.6) / 0.16)
        return drift(swing(p, 26 * e + 20 * math.sin(u * 20) * (1 - e) * sm(u / 0.1)), u, 1.5 if u < 1 else 0)

    def thrust(hold):
        def f(u):
            out = sm(u / 0.4) * (1 - sm((u - hold) / (1 - hold)))
            rel = sm((u - hold) / (1 - hold))
            p = cocked(Pose(), 1 - rel, 1 - rel, 1 - sm(u / 0.1))
            p.r('cloth_B', x=-26 * out).r('cloth_R', x=-16 * out).r('cloth_L', x=-16 * out)
            return swing(extend(p, out), 26 * (1 - rel) - 45 * out)
        return f

    def align(u):  # stops dead; the body turns a hard quarter ahead of the legs, which re-plant one by one
        p = Pose()
        for i, k in enumerate(('R', 'B', 'L')):
            t = (u - 0.2 - 0.18 * i) / 0.16
            if 0 < t < 1:
                p.l('shin_' + k, z=0.22 * math.sin(math.pi * t))
        a = clack(u, 0.06) - clack(u, 0.8)
        p.r('mast', z=90 * a)
        return drift(swing(p, 0, 24 * math.sin(u * 12.566) * (1 - u)), u, 1.5 * (1 - u))

    def stagger(u):
        d, e = decay_shake(u), (1 - u) * sm(u / 0.15)
        p = Pose().r('hips', y=4 * d, x=5 * e).l('mast', z=-0.16 * abs(d)).r('crossarm', z=26 * d)
        p.r('hand_R', x=40 * e).r('hand_L', x=25 * e).r('cloth_B', x=-14 * e)
        return swing(p, 45 * d, 30 * d)

    def death(u):  # the stilts run up inside themselves, then the whole frame pitches onto its face
        a, b = sm(u / 0.4), min(1.0, max(0.0, (u - 0.3) / 0.5)) ** 2
        p = Pose()
        for i, k in enumerate(LEG):
            p.l('shin_' + k, z=0.52 * sm((u - 0.06 * i) / 0.35))
            p.r('thigh_' + k, y=(-1 if k == 'R' else 1) * 86 * b if k != 'B' else 0, x=-86 * b if k == 'B' else 0)
        p.l('mast', z=-0.1 * a).r('mast', x=-86 * b)
        p.r('upperarm_R', y=-28 * b).r('upperarm_L', y=16 * b).r('forearm_R', x=80 * b).r('hand_L', x=70 * b)
        p.r('cloth_B', x=4 * b).l('rod_1', y=-0.05 * a)
        return swing(p, 60 * b, 20 * b)

    def emerge(u):  # hood first, straight up, like a stake pushed from below
        e = clack(u, 0.0, 0.28) * 0.36 + clack(u, 0.34, 0.2) * 0.34 + clack(u, 0.62, 0.2) * 0.3
        if u >= 1:
            e = 1.0
        p = Pose().l('root', z=-2.65 * (1 - e))
        p.r('hand_R', x=150 * (1 - sm((u - 0.5) / 0.4))).r('hand_L', x=150 * (1 - sm((u - 0.5) / 0.4)))
        return swing(p, 15 * math.sin(u * 15) * (1 - u))

    m.clip('idle', 2000, ground(m, idle))
    m.clip('walk', 900, ground(m, walk))
    m.clip('tell', 1200, ground(m, tell))
    m.clip('strike', 200, ground(m, thrust(0.5)))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death))
    m.clip('emerge', 900, emerge)
    m.clip('align', 1000, ground(m, align))
    m.clip('thrust', 600, ground(m, thrust(0.6)))
    m.clip('plumb_swing', 1600, ground(m, lambda u: drift(swing(Pose(), 30 * cyc(u), 14 * cyc(u, 1, 0.25)), u)))
    return m


# =================================================================== F. TICK HEAP
@monster('tick_heap')
def tick_heap():
    """One riveted shell, repeated 43 times, on 20 cluster bones that can restack into any heap."""
    m = Model('tick_heap')
    NS, NG = 43, 20

    def mound(i, n):
        """Sunflower spread over a low cone-shaped heap: (centre, outward normal)."""
        q, th = math.sqrt((i + 0.5) / n), i * math.pi * (3 - math.sqrt(5))
        o = Vector((math.cos(th), math.sin(th), 0))
        c = o * (0.45 * q) + Vector((0, 0, 0.17 + 0.51 * (1 - q ** 1.5) + 0.025 * hrand(i, 2)))
        return c, (o * (0.25 + 1.25 * q) + Vector((0, 0, 1.0)))

    m.bone('hips', (0, 0, 0.3))
    G = [mound(i, NG)[0] for i in range(NG)]
    for g, c in enumerate(G):
        m.bone('shell_%02d' % g, c, 'hips')

    def shell(c, n, r, col, bone, roll):
        n = n.normalized()
        X = n.orthogonal().normalized()
        Y = n.cross(X)
        X, Y = X * math.cos(roll) + Y * math.sin(roll), Y * math.cos(roll) - X * math.sin(roll)

        def rg(rad, h, cl):
            return [m._V(c + (X * math.cos(math.pi * j / 3) * 1.12 + Y * math.sin(math.pi * j / 3)) * rad + n * h, cl, bone, {})
                    for j in range(6)]
        a, e = rg(r, 0.0, LGREY), rg(r * 0.93, r * 0.2, LGREY)      # bright flange
        b, d = rg(r * 0.93, r * 0.2, col), rg(r * 0.62, r * 0.52, col)
        t = m._V(c + n * r * 0.64, col, bone, {})
        m._F(list(reversed(a)))
        for j in range(6):
            k = (j + 1) % 6
            m._F([a[j], a[k], e[k], e[j]])
            m._F([b[j], b[k], d[k], d[j]])
            m._F([d[j], d[k], t])
        m.spike(c + n * r * 0.58, c + n * r * 0.86, 0.034, CHALK, bone, sides=4)   # rivet
        for s in (-1, 1):                               # legs
            o = X * s + Y * 0.5
            m.spike(c + o * r * 0.8 + n * 0.01, c + o * r * 1.3 - n * 0.05, 0.016, LGREY, bone)

    for i in range(NS):
        c, n = mound(i, NS)
        g = min(range(NG), key=lambda q: (G[q] - c).length)
        shell(c, n, 0.118, INK if hrand(i, 9) > 0.2 else CHAR, 'shell_%02d' % g, i * 1.7)

    order = sorted(range(NG), key=lambda g: G[g].z)
    rank = {g: i for i, g in enumerate(order)}

    def col_pos(g, H=1.3, r=0.17):
        i = rank[g]
        th = i * 2.4
        return Vector((r * math.cos(th), r * math.sin(th), 0.1 + H * i / (NG - 1)))

    def move(p, g, target, w=1.0):
        d = (target - G[g]) * w
        return p.l('shell_%02d' % g, d.x, d.y, d.z)

    def noise(p, u, dur, amp, rot, fps):
        s = flick(u, dur, fps)
        if s:
            for g in range(NG):
                b = 'shell_%02d' % g
                p.l(b, amp * hrand(s * 31 + g, 1), amp * hrand(s * 31 + g, 2), amp * abs(hrand(s * 31 + g, 3)))
                p.r(b, x=rot * hrand(s * 31 + g, 4), y=rot * hrand(s * 31 + g, 5))
        return p

    def idle(u):
        p = Pose()
        for g in range(NG):
            p.l('shell_%02d' % g, z=0.02 * cyc(u, 1, g / NG))
        return noise(p, u, 1600, 0.008, 5, 6)

    def flow(u, a, h):  # shells climb the back and pour down the front
        p = Pose()
        for g in range(NG):
            ph = cyc(u, 1, -G[g].y * 0.9 + 0.13 * (g % 3))
            q = cyc(u, 1, -G[g].y * 0.9 + 0.13 * (g % 3) + 0.25)
            p.l('shell_%02d' % g, y=a * ph, z=h * max(0.0, q)).r('shell_%02d' % g, x=-14 * ph)
        return p

    def seethe(u):  # the heap turns over on itself
        p = Pose()
        for g in range(NG):
            a = 0.5 * math.sin(2 * math.pi * u) * (1 if rank[g] % 2 else -1)
            q = Matrix.Rotation(a, 3, 'Z') @ G[g]
            move(p, g, q * (1 + 0.1 * cyc(u, 1, g / 7)))
        return noise(p, u, 1200, 0.018, 12, 12)

    def rear(u):
        p = Pose()
        for g in range(NG):
            e = sm((u - 0.25 * rank[g] / NG) / 0.65)
            move(p, g, col_pos(g), e)
        p.r('hips', x=6 * sm(u))
        return noise(p, u, 1200, 0.006 + 0.012 * u, 8, 8 + int(10 * u)) if u < 1 else p

    def strike(u):  # the column comes down forward like a whip
        f, back = sm(u / 0.4), sm((u - 0.45) / 0.55)
        p = Pose()
        for g in range(NG):
            c = col_pos(g)
            a = math.radians(-80 * f * (0.5 + 0.5 * c.z / 1.4))
            q = Matrix.Rotation(a, 3, 'X') @ c
            q.z = max(q.z, 0.1)
            move(p, g, q, 1 - back)
        return p.r('hips', x=6 * (1 - f))

    def leap(u):  # bunches, goes over as a stretched clot, lands as a heap
        b, air = sm(u / 0.25), math.sin(math.pi * max(0.0, min(1.0, (u - 0.2) / 0.65)))
        rel = sm((u - 0.8) / 0.2)
        p = Pose()
        for g in range(NG):
            q = Vector((G[g].x * 0.6, G[g].y * (0.7 + 0.7 * air), 0.12 + G[g].z * 0.6))
            move(p, g, q, b * (1 - rel))
        return noise(p, u, 500, 0.01, 14, 15)

    leap0 = ground(m, leap)

    def leap_g(u):
        p = leap0(u)
        return p.l('hips', z=0.6 * math.sin(math.pi * max(0.0, min(1.0, (u - 0.2) / 0.65))))

    def latched(u):  # small clot centred on the origin: parent it to a back socket
        p = Pose()
        for g in range(NG):
            d = fib(g, NG)
            q = Vector((d.x * 0.1, d.z * 0.05, d.y * 0.13)) * (1 + 0.12 * cyc(u, 2, g / 5))
            move(p, g, q)
        return noise(p, u, 1000, 0.006, 10, 10)

    def stagger(u):
        e = math.sin(math.pi * u) * (1 - u) * 2
        p = Pose()
        for g in range(NG):
            move(p, g, Vector((G[g].x * 1.3, G[g].y * 1.3, G[g].z * 0.8)), e)
        return noise(p, u, 450, 0.02 * (1 - u), 25 * (1 - u), 15)

    def death(u):  # spills flat; half the shells land on their backs
        p = Pose()
        for g in range(NG):
            t = max(0.0, min(1.0, (u - 0.02 * (NG - rank[g])) / 0.6))
            th, r = g * 2.4, 0.18 + 0.62 * math.sqrt((g + 0.5) / NG)
            q = Vector((r * math.cos(th), r * math.sin(th), 0.12))
            move(p, g, q, sm(t))
            p.l('shell_%02d' % g, z=0.18 * math.sin(math.pi * t))
            p.r('shell_%02d' % g, x=(170 if g % 2 else 25) * sm(t), y=30 * hrand(g, 3) * sm(t))
        return p.l('hips', z=-0.2 * sm(u / 0.5))

    def emerge(u):  # boils up shell by shell
        p = Pose()
        for g in range(NG):
            e = sm((u - 0.45 * (1 - rank[g] / NG)) / 0.5)
            q = Vector((G[g].x * 0.4, G[g].y * 0.4, -0.35))
            move(p, g, q, 1 - e)
        return noise(p, u, 900, 0.015 * (1 - u), 15 * (1 - u), 15).l('hips', z=-0.5 * (1 - sm(u / 0.6)))

    m.clip('idle', 1600, ground(m, idle))
    m.clip('walk', 800, ground(m, lambda u: flow(u, 0.07, 0.07)))
    m.clip('tell', 1200, ground(m, rear))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death, 'root'))
    m.clip('emerge', 900, emerge)
    m.clip('seethe', 1200, ground(m, seethe))
    m.clip('rear', 1200, ground(m, rear))
    m.clip('leap', 500, leap_g)
    m.clip('latched', 1000, latched)
    return m


# =================================================================== G. THE WEIGHT
@monster('weight')
def weight():
    m = Model('weight')
    NA = 11
    m.bone('hips', (0, 0, 0.35))
    m.bone('hump', (0, 0, 0.55), 'hips')
    m.bone('belly', (0, 0, 0.3), 'hips')
    ARM = []
    for i in range(NA):
        a = 2 * math.pi * (i + 0.5) / NA + 0.1 * hrand(i, 2)
        o = Vector((math.sin(a), math.cos(a) * 0.92, 0))
        A, E, W = o * 0.62 + Vector((0, 0, 0.3)), o * 0.8 + Vector((0, 0, 0.4)), o * 0.84 + Vector((0, 0, 0.06))
        m.bone('arm_%02d' % i, A, 'hips')
        m.bone('fore_%02d' % i, E, 'arm_%02d' % i)
        ARM.append((o.normalized(), Vector((o.y, -o.x, 0)).normalized(), A, E, W))

    def sheet(rows, bone, seed):
        """Closed tarpaulin ring stack: rows of ((cx, cy, cz), rx, ry, fold depth); folds run down the cloth."""
        n, rs = 20, []
        for q, (c, rx, ry, fo) in enumerate(rows):
            row = []
            for j in range(n):
                th = 2 * math.pi * j / n
                k = 1 + fo * ((1 if j % 2 else -1) + 0.8 * hrand(j, seed))
                row.append(m._V((c[0] + rx * k * math.cos(th), c[1] + ry * k * math.sin(th),
                                 c[2] + (0.05 + fo) * hrand(j + 40 * q, seed + 1) * (q < len(rows) - 1)), CHAR, bone, {}))
            rs.append(row)
        for A, B in zip(rs, rs[1:]):
            for j in range(n):
                k = (j + 1) % n
                m._F([A[j], A[k], B[k], B[j]])
        m._F(list(reversed(rs[0])))
        m._F(rs[-1])

    # tarpaulin: the hem stays put, the slumped crown rides on `hump`
    sheet([((0, 0, 0.13), 0.78, 0.72, 0.07), ((0, 0, 0.36), 0.7, 0.64, 0.05), ((0, 0, 0.55), 0.58, 0.54, 0.03)], 'hips', 3)
    sheet([((0, 0, 0.4), 0.66, 0.6, 0.04), ((-0.04, -0.03, 0.62), 0.58, 0.53, 0.04), ((-0.1, -0.08, 0.8), 0.42, 0.38, 0.03),
           ((-0.14, -0.1, 0.88), 0.2, 0.18, 0.0)], 'hump', 8)
    # sandbags: slumped courses that make the outline lumpy
    for i, (x, y, z, yaw, tx) in enumerate((
            (-0.1, 0.02, 0.93, 20, 4), (-0.24, -0.22, 0.86, -50, -10), (0.16, 0.1, 0.83, 70, 18), (0.02, -0.34, 0.76, 5, -24),
            (-0.36, 0.14, 0.76, 80, -20), (-0.08, 0.36, 0.73, -8, 26), (0.36, -0.16, 0.66, 95, 24), (0.36, 0.3, 0.56, 40, 30),
            (-0.46, -0.24, 0.6, 60, -26), (-0.4, 0.42, 0.5, -45, 34), (0.14, 0.55, 0.45, 8, 42), (0.2, -0.5, 0.52, -12, -38))):
        m.ell((x, y, z), (0.225, 0.135, 0.1), (LGREY, GREY)[i % 2], 'hump', seg=7, rings=4, rot=(tx, 0, yaw))
        t = Vector((math.cos(math.radians(yaw)), math.sin(math.radians(yaw)), 0))
        m.spike(Vector((x, y, z)) + t * 0.2, Vector((x, y, z)) + t * 0.29, 0.045, LGREY, 'hump', sides=3)     # tied neck
    # lashings thrown over the load
    for a in (25, 100, 150):
        o = Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0))
        m.tube([o * (0.72 * c) + Vector((-0.08 * (1 - abs(c)), -0.06 * (1 - abs(c)), 0.44 + 0.55 * math.sqrt(1 - c * c)))
                for c in (-0.98, -0.8, -0.45, 0.0, 0.45, 0.8, 0.98)], 0.022, LGREY, 'hump', sides=3)
    # underside: belly stitched in dense rows
    br = Vector((0.64, 0.58, 0.28))
    m.ell((0, 0, 0.3), tuple(br), GREY, 'belly', seg=12, rings=6)
    for iy in range(-4, 5):
        for ix in range(-5, 6):
            x, y = ix * 0.115 + (0.05 if iy % 2 else 0), iy * 0.115
            k = 1 - (x / br.x) ** 2 - (y / br.y) ** 2
            if k < 0.08:
                continue
            z = 0.3 - br.z * math.sqrt(k)
            n = Vector((x / br.x ** 2, y / br.y ** 2, (z - 0.3) / br.z ** 2))
            tick(m, (x, y, z), (0.3, 1, 0), n, 0.085, 0.028, CHALK, 'belly', h=0.012)
    # too many short arms
    for i, (o, t, A, E, W) in enumerate(ARM):
        m.tube([A, E], [0.075, 0.06], GREY, 'arm_%02d' % i, sides=5)
        m.tube([E, W], [0.06, 0.045], GREY, 'fore_%02d' % i, sides=5)
        m.ell(W, (0.07, 0.07, 0.045), LGREY, 'fore_%02d' % i, seg=5, rings=3)
        for f in (-1, 0, 1):
            m.spike(W, W + o * 0.08 + t * 0.055 * f - Vector((0, 0, 0.055)), 0.02, LGREY, 'fore_%02d' % i)

    def arm(p, i, lift=0.0, swing=0.0, fore=0.0):
        """lift raises the arm outward, swing turns it about the vertical, fore opens the elbow outward."""
        t = ARM[i][1]
        q = Quaternion((0, 0, 1), math.radians(swing)) @ Quaternion(t, math.radians(lift))
        set_rot(p, 'arm_%02d' % i, q.to_matrix())
        return axis_rot(p, 'fore_%02d' % i, t, fore)

    def hang(fn):  # ceiling clips: the highest point touches y = 0 and the body hangs below the origin
        def f(u):
            p = fn(u)
            return p.l('hips', z=-highest(m, p) / m.S)
        return f

    def idle(u):
        p = Pose().l('hump', z=0.03 * cyc(u))
        for i in range(NA):
            arm(p, i, 3 * cyc(u, 1, i / NA), 4 * cyc(u, 1, i * 0.37))
        return p

    def crawl(u):
        p = Pose().l('hump', z=0.035 * cyc(u, 2), y=0.03 * cyc(u))
        for i in range(NA):
            o = ARM[i][0]
            ph = u + (i % 3) / 3
            s = cyc(ph)
            lift = 26 * max(0.0, cyc(ph, 1, 0.25))
            side = 1 if o.x > 0 else -1
            arm(p, i, lift - 6 * o.y * s, 20 * s * side * abs(o.x), 8 * max(0.0, s))
        return p.r('hips', y=2.5 * cyc(u))

    def ceil_pose(sag, u, dur, amp):  # arms up and gripping, belly bowing down
        p = Pose().l('belly', z=-0.3 * sag).l('hump', z=-0.1)
        s = flick(u, dur, 8)
        for i in range(NA):
            arm(p, i, 62 + (amp * hrand(s * 13 + i, 2) if s else 0), 0, 62)
        return p

    def ceiling_sag(u):
        return ceil_pose(0.55 + 0.25 * cyc(u), u, 2000, 1.5)

    def tell(u):
        p = ceil_pose(0.55 + 0.75 * sm(u), u if u < 1 else 0, 2000, 2 + 6 * u)
        return p.r('hips', y=1.6 * math.sin(u * 50) * u * (1 - sm((u - 0.95) / 0.05)))

    def drop(u):  # lets go all at once; offset runs from hanging to standing while the entity falls
        e = sm(u / 0.5)
        a, b = hang(tell)(1.0), Pose()
        p = Pose().l('belly', z=-0.39 * (1 - sm(u / 0.7)) + 0.05 * math.sin(math.pi * u)).l('hump', z=-0.1 * (1 - e) - 0.16 * math.sin(math.pi * sm((u - 0.6) / 0.4)))
        for i in range(NA):
            arm(p, i, 62 * (1 - e) + 50 * math.sin(math.pi * u), 0, 62 * (1 - e) + 25 * math.sin(math.pi * u))
        return p.l('hips', z=a['hips'][5] * (1 - u * u))  # keeps pace with the fall, so it never rises first

    def pin(u):  # kneading down onto the player; 0.12 m of room underneath
        p = Pose().l('belly', z=-0.04 - 0.04 * cyc(u)).l('hump', z=-0.1 - 0.06 * cyc(u))
        for i in range(NA):
            arm(p, i, -14 + 7 * cyc(u, 2, i / NA), 6 * cyc(u, 1, i * 0.3), -22)
        return p.l('hips', z=0.14)

    def roll_off(u):  # one full turn on its side, then settles
        e = sm(u)
        p = Pose().r('hips', y=360 * e)
        k = math.sin(math.pi * u)
        p.l('hump', z=-0.12 * k)
        for i in range(NA):
            arm(p, i, 30 * k * hrand(i, 5), 0, -35 * k)
        return p

    def strike(u):  # heaves up on its arms and slams
        upx, dn = sm(u / 0.22), sm((u - 0.22) / 0.2)
        h = upx * (1 - dn)
        q = dn * (1 - sm((u - 0.5) / 0.5))
        p = Pose().l('hump', z=0.05 * h - 0.24 * q).l('belly', z=-0.05 * h)
        for i in range(NA):
            arm(p, i, -38 * h + 30 * q, 0, 38 * h + 12 * q)
        return p.r('hips', x=-8 * h)

    def stagger(u):
        d, e = decay_shake(u), (1 - u) * sm(u / 0.15)
        p = Pose().l('hump', x=0.09 * d, z=-0.1 * e).r('hips', y=5 * d)
        for i in range(NA):
            arm(p, i, 28 * e * abs(hrand(i, 3)), 14 * d)
        return p

    def death(u):  # the air goes out of it
        e, a = sm(u / 0.85), sm((u - 0.15) / 0.7)
        p = Pose().l('hump', z=-0.36 * e, x=0.05 * e).r('hump', y=9 * e, x=6 * e).l('belly', z=0.06 * e)
        for i in range(NA):
            arm(p, i, -12 * a, 25 * hrand(i, 6) * a, 72 * a)
        return p

    def emerge(u):
        p = Pose().l('root', z=-1.15 * (1 - sm(u))).l('hump', z=0.05 * cyc(u, 2) * (1 - u))
        for i in range(NA):
            arm(p, i, 55 * (1 - sm((u - 0.4) / 0.6)), 0, 30 * (1 - sm((u - 0.4) / 0.6)))
        return p

    m.clip('idle', 2000, ground(m, idle))
    m.clip('walk', 1200, ground(m, crawl))
    m.clip('tell', 2000, hang(tell))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death))
    m.clip('emerge', 900, emerge)
    m.clip('ceiling_sag', 2000, hang(ceiling_sag))
    m.clip('drop', 350, drop)
    m.clip('pin', 2000, pin)
    m.clip('roll_off', 900, ground(m, roll_off))
    m.clip('crawl', 1200, ground(m, crawl))
    return m


# =================================================================== H. SHADOWCASTER
@monster('shadowcaster')
def shadowcaster():
    m = Model('shadowcaster')
    m.bone('hips', (0, -0.08, 0.92))
    m.bone('spine', (0, -0.12, 1.1), 'hips')
    m.bone('chest', (0, -0.12, 1.32), 'spine')
    m.bone('neck', (0, -0.02, 1.52), 'chest')
    m.bone('head', (0, 0.1, 1.64), 'neck')
    m.bone('lens', (0, 0.36, 1.7), 'head')
    m.bone('fan', (0, 0.6, 1.38), 'head')
    m.bones_m('upperarm', (0.2, -0.08, 1.45), 'chest')
    m.bones_m('forearm', (0.33, -0.2, 1.16), 'upperarm')
    m.bones_m('hand', (0.24, 0.2, 1.12), 'forearm')
    m.bones_m('thigh', (0.1, -0.08, 0.92), 'hips')
    m.bones_m('shin', (0.12, 0.04, 0.48), 'thigh')

    def tb(p):
        return 'hips' if p.z < 1.02 else ('spine' if p.z < 1.22 else 'chest')

    # thin hunched body with a carbide drum on its back
    m.loft([((0, -0.08, 0.84), 0.13, 0.09), ((0, -0.12, 1.02), 0.11, 0.08), ((0, -0.15, 1.25), 0.16, 0.11),
            ((0, -0.12, 1.44), 0.2, 0.12), ((0, -0.04, 1.54), 0.09, 0.08)], INK, tb, sides=8)
    for i in range(4):
        z = 1.14 + 0.085 * i
        m.ring((0, -0.145 + 0.02 * (i > 2), z), 0.15 + 0.018 * i, 0.105 + 0.006 * i, GREY, 'spine' if z < 1.22 else 'chest', r=0.018, n=8, sides=3)
    m.tube([(0, -0.34, 1.06), (0, -0.31, 1.46)], 0.115, CHAR, 'chest', sides=8)
    for z in (1.12, 1.26, 1.4):
        m.ring((0, -0.335 + 0.075 * (z - 1.06), z), 0.12, 0.12, LGREY, 'chest', r=0.018, n=8, sides=3)
    m.tube([(0.05, -0.31, 1.47), (0.14, -0.2, 1.72), (0.08, 0.06, 1.8)], 0.026, GREY, ['chest', 'neck', 'head'], sides=4)
    for i, x in enumerate((-0.12, 0.0, 0.12)):          # coat tails
        prism(m, (x, -0.17, 0.95), (1, 0, 0), (0, -0.12, -1), [(-0.07, 0), (0.07, 0), (0.05, 0.42 + 0.06 * (i % 2)), (-0.04, 0.36)], 0.02, CHAR, 'hips')
    m.tube([(0, -0.06, 1.5), (0, 0.1, 1.64)], 0.055, INK, 'neck', sides=5)
    # lamp housing for a head
    m.tube([(0, 0.0, 1.7), (0, 0.06, 1.7), (0, 0.34, 1.7)], [0.1, 0.17, 0.17], CHAR, 'head', sides=10)
    m.box((0, 0.17, 1.875), (0.1, 0.12, 0.05), GREY, 'head')
    m.tube([(0, 0.17, 1.88), (0, 0.17, 1.95)], 0.045, GREY, 'head', sides=6)
    m.tube([(0, 0.17, 1.95), (0, 0.17, 2.0)], [0.08, 0.03], CHAR, 'head', sides=6)
    funnel(m, (0, 0, 1.7), 0.33, 0.47, (0.13, 0.13), (0.225, 0.225), CHAR, LGREY, LGREY, 'lens', n=12)
    m.ell((0, 0.36, 1.7), (0.135, 0.05, 0.135), WHITE, 'lens', seg=8, rings=5, glow=1.0, eye=1.0)
    # wheel of cut-tin shapes in front of the lens
    H = Vector((0, 0.6, 1.38))
    m.box((0, 0.42, 1.44), (0.035, 0.36, 0.035), GREY, 'head', rot=(-18, 0, 0))
    m.tube([H + Vector((0, -0.04, 0)), H + Vector((0, 0.03, 0))], 0.05, LGREY, 'fan', sides=6)
    SHAPES = [
        [[(-0.04, -0.1), (0.04, -0.1), (0.06, 0.06), (-0.06, 0.06)], [(-0.035, 0.07), (0.035, 0.07), (0.03, 0.15), (-0.03, 0.15)],
         [(-0.06, 0.05), (-0.13, -0.1), (-0.1, -0.11), (-0.03, 0.02)], [(0.03, 0.02), (0.1, -0.11), (0.13, -0.1), (0.06, 0.05)]],   # tall figure
        [[(-0.12, 0.0), (0.08, -0.01), (0.09, 0.07), (-0.11, 0.06)], [(0.07, 0.03), (0.16, 0.05), (0.13, 0.11), (0.07, 0.1)],
         [(-0.11, 0.02), (-0.13, -0.1), (-0.09, -0.1), (-0.07, 0.02)], [(0.04, 0.02), (0.06, -0.1), (0.1, -0.1), (0.08, 0.02)]],      # hound
        [[(-0.07, -0.1), (0.07, -0.1), (0.08, 0.0), (-0.08, 0.0)], [(-0.09, -0.01), (-0.05, -0.01), (-0.1, 0.14)],
         [(-0.025, -0.01), (0.025, -0.01), (0.0, 0.17)], [(0.05, -0.01), (0.09, -0.01), (0.1, 0.14)]],                                 # claw
        [[(-0.15, 0.02), (0.0, -0.06), (0.15, 0.02), (0.0, 0.1)], [(-0.02, 0.09), (0.02, 0.09), (0.0, 0.16)],
         [(-0.1, 0.07), (-0.06, 0.08), (-0.11, 0.14)], [(0.06, 0.08), (0.1, 0.07), (0.11, 0.14)]],                                     # eye
        [[(-0.08, -0.03), (0.08, -0.03), (0.05, 0.09), (-0.05, 0.09)], [(-0.07, 0.0), (-0.16, 0.08), (-0.15, -0.1), (-0.12, 0.03)],
         [(0.07, 0.0), (0.12, 0.03), (0.15, -0.1), (0.16, 0.08)], [(-0.03, -0.02), (0.03, -0.02), (0.05, -0.12), (-0.05, -0.12)]],     # crawler
    ]
    for i, parts in enumerate(SHAPES):
        a = 2 * math.pi * i / 5
        out, sd = Vector((math.sin(a), 0, math.cos(a))), Vector((math.cos(a), 0, -math.sin(a)))
        m.tube([H + out * 0.03, H + out * 0.27], 0.014, LGREY, 'fan', sides=3)
        for pts in parts:
            prism(m, H + out * 0.33 + Vector((0, 0.004 * i, 0)), sd, out, pts, 0.016, (GREY, LGREY)[i % 2], 'fan')
    for s, sd in ((-1, '_L'), (1, '_R')):
        m.tube([(s * 0.18, -0.08, 1.46), (s * 0.33, -0.2, 1.16)], [0.045, 0.036], INK, 'upperarm' + sd, sides=5)
        m.tube([(s * 0.33, -0.2, 1.16), (s * 0.24, 0.2, 1.12)], [0.036, 0.03], CHAR, 'forearm' + sd, sides=5)
        for f in range(4):
            b = Vector((s * 0.24, 0.2, 1.12))
            m.spike(b, b + Vector((s * 0.035 * (f - 1.5), 0.17, -0.06 + 0.02 * f)), 0.02, GREY, 'hand' + sd)
        m.tube([(s * 0.1, -0.08, 0.94), (s * 0.12, 0.04, 0.48)], [0.065, 0.048], INK, 'thigh' + sd, sides=5)
        m.tube([(s * 0.12, 0.04, 0.48), (s * 0.12, -0.06, 0.06)], [0.048, 0.036], INK, 'shin' + sd, sides=5)
        m.box((s * 0.12, 0.0, 0.03), (0.09, 0.24, 0.06), CHAR, 'shin' + sd)

    def ratchet(x, n):  # projector pull-down: jump, rest, jump
        k = math.floor(x * n)
        return (k + sm((x * n - k) / 0.35)) / n

    def body(u, a=1.0):
        return Pose().r('chest', x=1.6 * a * cyc(u)).r('head', z=3 * a * cyc(u, 1, 0.3)).rm('forearm', x=4 * a * cyc(u, 2))

    def idle(u):
        return body(u).r('fan', y=18 * cyc(u))

    def walk(u):
        p = biped_walk(u, stride=20, knee=30, arm=5, lean=-4, elbow=0)
        return p.r('head', x=4).r('fan', y=18 * cyc(u))

    def project(u):  # exactly one turn: ten clicks
        return body(u, 1.4).r('fan', y=360 * (ratchet(u, 10) if u < 1 else 1.0)).r('chest', x=5 * math.sin(math.pi * u) ** 2)

    def aim(u):  # wheel runs down and stops with a gap in front of the lens; the beam is bare
        e = sm(u / 0.6)
        p = Pose().r('fan', y=396 * ratchet(1 - (1 - u) ** 2, 11) if u < 1 else 396)
        p.r('spine', x=-9 * e).r('chest', x=-10 * e).r('neck', x=6 * e).r('head', x=13 * e)
        p.rm('upperarm', x=-22 * e, y=-16 * e).rm('forearm', x=20 * e)
        return p.r('thigh_R', x=16 * e).r('thigh_L', x=-14 * e).r('shin_L', x=-10 * e)

    def rush(u):
        p = biped_walk(u, stride=38, knee=60, arm=0, lean=-24, elbow=0)
        return p.r('neck', x=8).r('head', x=16).rm('upperarm', x=38, y=-8).rm('forearm', x=20).r('fan', y=36)

    def strike(u):
        e = lunge(u)
        p = Pose().l('hips', y=0.4 * e).r('spine', x=-24 * e).r('head', x=18 * e)
        p.rm('upperarm', x=70 * e, z=14 * e).rm('forearm', x=-10 * e)
        return p.r('thigh_R', x=30 * e).r('thigh_L', x=-24 * e).r('shin_L', x=-20 * e).r('fan', y=36 * e)

    def stagger(u):
        return biped_stagger(u, amp=8).r('fan', y=50 * decay_shake(u))

    def lens_break(u):  # head snaps back, the lens drops out on its wire, the wheel hangs crooked
        h, f = sm(u / 0.15), sm((u - 0.15) / 0.5)
        b = math.sin(max(0.0, u - 0.15) * 22) * math.exp(-5 * u)
        p = Pose().r('spine', x=10 * h).r('chest', x=8 * h).r('head', x=26 * h - 34 * f, y=12 * f)
        p.r('lens', x=-70 * f + 25 * b, z=14 * f).l('lens', z=-0.2 * f, y=0.02 * f)
        p.r('fan', y=100 * f + 30 * b).l('fan', z=-0.1 * f)
        set_rot(p, 'fan', (Quaternion((1, 0, 0), math.radians(-24 * f)) @ Quaternion((0, 1, 0), math.radians(100 * f + 30 * b))).to_matrix())
        return p.rm('upperarm', x=95 * h - 25 * f, y=-10 * h).rm('forearm', x=30 * h).r('thigh_L', x=-14 * h)

    def death(u):
        p = biped_death(u, depth=0.0, height=1.9)
        f = sm((u - 0.2) / 0.8)
        p.rm('upperarm', x=-95 * f, y=-20 * f)
        p.r('lens', x=-40 * f).r('fan', y=130 * f)
        return p

    m.clip('idle', 1800, ground(m, idle))
    m.clip('walk', 1100, ground(m, walk))
    m.clip('tell', 2000, ground(m, aim))
    m.clip('strike', 200, ground(m, strike))
    m.clip('stagger', 450, ground(m, stagger))
    m.clip('death', 900, ground(m, death, 'root'))
    m.clip('emerge', 900, lambda u: biped_emerge(u, height=2.0))
    m.clip('project', 2000, ground(m, project))
    m.clip('aim', 2000, ground(m, aim))
    m.clip('rush', 500, ground(m, rush))
    m.clip('lens_break', 700, ground(m, lens_break))
    return m
