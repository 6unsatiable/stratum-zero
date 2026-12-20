"""Monster definitions. Each builder returns a Model with geometry, bones and clips.

Blender coordinates: +Z up, monsters face +Y (exports as glTF -Z), right side (_R) at +X.
"""
import math
from mathutils import Vector
from sz_lib import (Model, Pose, mix, sm, hrand, step, lunge, decay_shake, cyc,
                    INK, CHAR, GREY, LGREY, CHALK, WHITE, BLACK, PALE, AMBER, AMBER2)

REGISTRY = {}


def monster(mid):
    def deco(fn):
        REGISTRY[mid] = fn
        return fn
    return deco


def hold(fn):
    """Wrap a pose function so u is eased into a held end pose."""
    return fn


# =================================================================== biped kit
def biped_bones(m, hip_z, chest_z, neck_z, head_z, shoulder, elbow, wrist, hip, knee, lean_y=0.0):
    m.bone('hips', (0, 0, hip_z))
    m.bone('spine', (0, lean_y * 0.3, (hip_z + chest_z) / 2), 'hips')
    m.bone('chest', (0, lean_y * 0.6, chest_z), 'spine')
    m.bone('neck', (0, lean_y * 0.9, neck_z), 'chest')
    m.bone('head', (0, lean_y, head_z), 'neck')
    m.bones_m('upperarm', shoulder, 'chest')
    m.bones_m('forearm', elbow, 'upperarm')
    m.bones_m('hand', wrist, 'forearm')
    m.bones_m('thigh', hip, 'hips')
    m.bones_m('shin', knee, 'thigh')


def flick(u, dur, fps=8, seed=1.0):
    """Stepped ink-frame noise source (returns an int key, 0 at both clip ends for loops)."""
    if u >= 1.0:
        return 0
    return step(u, dur, fps)


def biped_idle(u, breathe=2.0, sway=1.5, dur=1600, seed=1.0, head_jit=1.0):
    p = Pose()
    p.r('chest', x=breathe * cyc(u))
    p.r('spine', y=sway * cyc(u, 1, 0.25))
    p.rm('upperarm', x=1.5 * cyc(u, 1, 0.1))
    k = flick(u, dur, 8)
    p.r('head', y=3 * hrand(k, seed) * head_jit, z=4 * hrand(k, seed + 3) * head_jit, x=2 * hrand(k, seed + 7) * head_jit)
    return p


def biped_walk(u, stride=24, knee=40, arm=14, bob=0.028, roll=1.26, lean=-8, elbow=-10):
    p = Pose()
    s = cyc(u)
    p.r('thigh_R', x=stride * s)
    p.r('thigh_L', x=-stride * s)
    p.r('shin_R', x=-knee * max(0.0, cyc(u, 1, 0.25)))
    p.r('shin_L', x=-knee * max(0.0, cyc(u, 1, 0.75)))
    p.l('hips', z=bob * abs(math.cos(u * 2 * math.pi)) - bob * 0.5)
    p.r('hips', y=roll * s)
    p.r('spine', x=lean)
    p.r('upperarm_R', x=-arm * s)
    p.r('upperarm_L', x=arm * s)
    p.rm('forearm', x=-elbow)
    return p


def biped_stagger(u, amp=9.0):
    p = Pose()
    d = decay_shake(u, 3)
    e = (1 - u) ** 1.5 * sm(u / 0.15)
    p.r('hips', y=amp * d)
    p.r('chest', x=12 * e, y=-amp * 0.6 * d)
    p.r('head', x=10 * e, y=amp * d)
    p.rm('upperarm', y=-25 * e, x=10 * d)
    p.rm('forearm', x=-20 * e)
    p.r('thigh_R', x=-8 * e)
    p.r('shin_R', x=-12 * e)
    return p


def biped_death(u, depth=0.22, height=2.4):
    p = Pose()
    buck = sm(u / 0.35)
    fall = sm((u - 0.2) / 0.8)
    p.l('hips', z=-0.12 * height * buck)
    p.rm('thigh', x=30 * buck)
    p.rm('shin', x=-55 * buck)
    p.r('spine', x=-15 * buck + 10 * fall)
    p.r('head', x=-20 * buck + 30 * fall, y=12 * fall)
    p.rm('upperarm', x=40 * buck + 60 * fall, y=-35 * fall)
    p.rm('forearm', x=-30 * fall)
    p.r('root', x=88 * fall)
    p.l('root', z=depth * fall)
    return p


def biped_emerge(u, height=2.4):
    p = Pose()
    e = sm(u)
    p.l('root', z=-height * 1.05 * (1 - e))
    reach = 1 - sm((u - 0.35) / 0.6)
    p.rm('upperarm', x=150 * reach, y=-15 * reach)
    p.rm('forearm', x=20 * reach)
    p.r('head', x=-25 * reach)
    p.r('hips', y=5 * math.sin(u * 20) * (1 - e))
    return p


def biped_strike(u, reach=0.45, arm_x=95, lean=-22):
    e = lunge(u)
    p = Pose()
    p.l('hips', y=reach * e, z=0.08 * e)
    p.r('spine', x=lean * e)
    p.r('chest', x=-10 * e)
    p.r('head', x=10 * e)
    p.rm('upperarm', x=arm_x * e, y=-10 * e, z=20 * e)
    p.rm('forearm', x=-20 * e)
    p.r('thigh_R', x=30 * e)
    p.r('thigh_L', x=-20 * e)
    p.r('shin_L', x=-25 * e)
    return p


# =================================================================== HUSK / MATRON
def _husk_geo(m, matron=False):
    G, L, C = GREY, LGREY, CHALK
    biped_bones(m, 1.05, 1.62, 2.0, 2.1,
                shoulder=(0.27, 0.05, 1.86), elbow=(0.4, 0.08, 1.3), wrist=(0.5, 0.12, 0.74),
                hip=(0.13, 0.0, 1.04), knee=(0.15, 0.04, 0.56), lean_y=0.16)
    m.bone('jaw', (0, 0.2, 2.16), 'head')
    m.bone('eye_L', (-0.055, 0.29, 2.24), 'head')
    m.bone('eye_R', (0.055, 0.29, 2.24), 'head')
    m.bone('spikes_a', (0, 0.02, 1.5), 'chest')
    m.bone('spikes_b', (0, 0.02, 1.3), 'spine')

    def torso_bone(p):
        return 'hips' if p.z < 1.18 else ('spine' if p.z < 1.48 else 'chest')

    m.ell((0, 0.0, 1.5), (0.16, 0.1, 0.27), INK, torso_bone, seg=8, rings=5)
    m.ell((0, 0.01, 1.06), (0.17, 0.1, 0.09), G, 'hips', seg=8, rings=3)
    m.tube([(0, -0.06, 1.06), (0, -0.07, 1.35), (0, -0.03, 1.65), (0, 0.06, 1.95)], 0.04, G,
           ['hips', 'spine', 'chest', 'chest'], sides=4)
    for i in range(7):  # 7 rib arcs
        z = 1.78 - i * 0.075
        w = 0.21 - abs(i - 2.5) * 0.012
        yo = 0.05 * (1 - i / 7)
        pts = []
        for k in range(9):
            th = math.radians(-150 + 300 * k / 8)
            pts.append((w * math.sin(th), yo + 0.13 * math.cos(th) - 0.02, z - 0.03 * abs(math.sin(th))))
        m.tube(pts, 0.026, L, 'chest' if i < 4 else 'spine', sides=4)
    m.box((0, 0.17, 1.6), (0.05, 0.03, 0.3), L, 'chest')
    m.tube([(-0.27, 0.05, 1.86), (0, 0.1, 1.9), (0.27, 0.05, 1.86)], 0.035, G, 'chest', sides=4)
    m.tube([(0, 0.08, 1.88), (0, 0.15, 2.08)], 0.045, G, ['chest', 'neck'], sides=4)
    m.ell((0, 0.18, 2.24), (0.135, 0.15, 0.165), L, 'head', seg=10, rings=6)
    for s in (-1, 1):
        m.ell((s * 0.055, 0.285, 2.235), (0.042, 0.03, 0.045), BLACK, 'head', seg=6, rings=3)
        m.ell((s * 0.055, 0.305, 2.24), 0.018 * (1.15 if matron else 1), WHITE, 'eye_R' if s > 0 else 'eye_L',
              seg=5, rings=3, eye=1.0)
    m.box((0, 0.24, 2.1), (0.16, 0.1, 0.06), L, 'jaw')
    m.box((0, 0.285, 2.135), (0.12, 0.02, 0.03), INK, 'jaw')
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.tube([(s * 0.27, 0.05, 1.86), (s * 0.4, 0.08, 1.3)], [0.055, 0.042], G, 'upperarm' + sd, sides=5)
        m.ell((s * 0.4, 0.08, 1.3), 0.05, G, 'forearm' + sd, seg=5, rings=3)
        m.tube([(s * 0.4, 0.08, 1.3), (s * 0.5, 0.12, 0.74)], [0.042, 0.034], G, 'forearm' + sd, sides=5)
        m.box((s * 0.51, 0.13, 0.7), (0.08, 0.05, 0.1), G, 'hand' + sd)
        for f in range(4):  # 4 clawed fingers, reaching the knee
            fx = s * (0.47 + f * 0.025)
            fy = 0.1 + f * 0.022
            m.tube([(fx, fy, 0.66), (fx + s * 0.03, fy + 0.03, 0.55), (fx + s * 0.02, fy + 0.08, 0.44)],
                   [0.018, 0.015, 0.005], L, 'hand' + sd, sides=3)
        m.tube([(s * 0.13, 0.0, 1.04), (s * 0.15, 0.04, 0.56)], [0.06, 0.048], G, 'thigh' + sd, sides=5)
        m.ell((s * 0.15, 0.05, 0.56), 0.055, G, 'shin' + sd, seg=5, rings=3)
        m.tube([(s * 0.15, 0.04, 0.56), (s * 0.16, 0.0, 0.07)], [0.046, 0.036], G, 'shin' + sd, sides=5)
        m.box((s * 0.16, 0.08, 0.035), (0.1, 0.24, 0.07), G, 'shin' + sd)
    # barbed wire, 4 loops
    pts = []
    n = 40
    for k in range(n):
        t = k / (n - 1)
        th = t * 4 * 2 * math.pi + 0.6
        z = 0.98 + t * 0.92
        rx = 0.25 + 0.03 * hrand(k, 2) + (0.04 if z < 1.2 else 0)
        ry = 0.17 + 0.02 * hrand(k, 5)
        pts.append((rx * math.cos(th), 0.03 + ry * math.sin(th), z + 0.02 * hrand(k, 9)))
    m.tube(pts, 0.03, L, [torso_bone(Vector(p)) for p in pts], sides=4)
    for k in range(2, n - 1, 3):
        p0 = Vector(pts[k])
        out = Vector((p0.x, p0.y - 0.03, 0)).normalized()
        m.spike(p0, p0 + out * 0.09 + Vector((0, 0, 0.03 * hrand(k, 4))), 0.022, C, torso_bone(p0), sides=3)
    for k in range(12):  # jittering edge spikes
        z = 1.0 + (k % 6) * 0.17 + 0.05 * hrand(k, 11)
        s = 1 if k % 2 else -1
        base = Vector((s * 0.2, 0.02 * hrand(k, 3), z))
        tip = base + Vector((s * (0.3 + 0.12 * abs(hrand(k, 6))), 0.06 * hrand(k, 8), 0.1 * hrand(k, 12)))
        m.spike(base, tip, 0.03, G, 'spikes_a' if k < 6 else 'spikes_b', sides=3)


def _husk_clips(m, death_ms=900, H=2.4):
    def idle(u):
        p = biped_idle(u, breathe=2.4, dur=1600)
        p.l('chest', z=0.012 * cyc(u))
        k = flick(u, 1600, 8)
        p.r('spikes_a', y=3 * hrand(k, 21), z=3 * hrand(k, 22))
        p.r('spikes_b', y=3 * hrand(k, 23), z=3 * hrand(k, 24))
        p.r('chest', x=-6).r('neck', x=-8)
        return p

    def walk(u):
        p = biped_walk(u, stride=22, knee=38, arm=10, lean=-10)
        p.r('neck', x=-10)
        p.r('head', y=3 * hrand(flick(u, 1000, 8), 3))
        return p

    def tell(u):  # rear up: height x0.82, width x1.14, claws raised
        e = sm(u / 0.75)
        p = Pose()
        p.l('hips', z=-0.3 * e, y=-0.05 * e)
        p.rm('thigh', x=38 * e, y=-6 * e)
        p.rm('shin', x=-62 * e)
        p.r('spine', x=14 * e).r('chest', x=10 * e).r('neck', x=6 * e).r('head', x=-12 * e)
        p.rm('upperarm', y=-48 * e, x=30 * e)
        p.rm('forearm', y=-62 * e, x=10 * e)
        p.rm('hand', y=-20 * e)
        p.r('jaw', x=-18 * e)
        f = 1 if int(u * 20) % 2 else -1  # wire tightens and buzzes
        p.r('chest', y=1.8 * f * e).r('spikes_a', z=6 * f * e).r('spikes_b', z=-6 * f * e)
        return p

    def howl(u):
        e = sm(u / 0.3) * (1 - sm((u - 0.8) / 0.2))
        p = Pose()
        p.r('chest', x=16 * e).r('neck', x=30 * e).r('head', x=25 * e).r('jaw', x=-38 * e)
        p.l('hips', z=0.06 * e)
        p.rm('upperarm', y=-45 * e, x=15 * e)
        p.r('head', y=2 * (1 if int(u * 36) % 2 else -1) * e)
        return p

    m.clip('idle', 1600, idle)
    m.clip('walk', 1000, walk)
    m.clip('tell', 650, tell)
    m.clip('strike', 200, lambda u: biped_strike(u))
    m.clip('stagger', 450, lambda u: biped_stagger(u))
    m.clip('death', death_ms, lambda u: biped_death(u, depth=0.22, height=H))
    m.clip('emerge', 900, lambda u: biped_emerge(u, height=H))
    m.clip('howl', 1200, howl)


@monster('static_husk')
def static_husk():
    m = Model('static_husk')
    _husk_geo(m)
    _husk_clips(m)
    return m


@monster('matron_static')
def matron_static():
    m = Model('matron_static', S=1.4)
    _husk_geo(m, matron=True)
    # crown of wire around the skull
    m.ring((0, 0.17, 2.36), 0.17, 0.17, LGREY, 'head', r=0.026, n=12, sides=4, wob=0.12, seed=3)
    m.ring((0, 0.16, 2.43), 0.13, 0.14, LGREY, 'head', r=0.024, n=10, sides=4, wob=0.15, seed=7)
    for k in range(9):
        th = 2 * math.pi * k / 9
        b = Vector((0.16 * math.cos(th), 0.17 + 0.16 * math.sin(th), 2.37))
        m.spike(b, b + Vector((0.05 * math.cos(th), 0.05 * math.sin(th), 0.16 + 0.05 * hrand(k, 2))), 0.025,
                CHALK, 'head', sides=3)
    # ember seams: glowing cracks down the sternum, across the ribs and the thighs
    seam = [(0.0, 0.19, 1.82), (0.03, 0.2, 1.7), (-0.02, 0.2, 1.58), (0.02, 0.19, 1.46), (-0.01, 0.17, 1.32),
            (0.02, 0.13, 1.18), (0.0, 0.12, 1.08)]
    bones = ['chest', 'chest', 'chest', 'spine', 'spine', 'hips', 'hips']
    m.tube(seam, 0.022, AMBER2, bones, sides=4, ember=1.0, glow=1.0)
    for z, b in ((1.72, 'chest'), (1.55, 'chest'), (1.4, 'spine')):
        m.tube([(-0.16, 0.13, z - 0.02), (-0.07, 0.19, z + 0.02), (0.0, 0.2, z), (0.08, 0.19, z + 0.03),
                (0.17, 0.12, z - 0.01)], 0.016, AMBER2, b, sides=3, ember=1.0, glow=1.0)
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.tube([(s * 0.15, 0.06, 0.95), (s * 0.13, 0.07, 0.82), (s * 0.16, 0.08, 0.66)], 0.018, AMBER2,
               'thigh' + sd, sides=3, ember=1.0, glow=1.0)
    _husk_clips(m, death_ms=2000)
    return m


# =================================================================== MIMIC (spider form)
LEGS_MIMIC = [  # (attach_y, knee_y, foot_y)
    (0.24, 0.5, 0.74), (0.12, 0.2, 0.3), (0.0, -0.15, -0.22), (-0.12, -0.45, -0.68)]


@monster('mimic')
def mimic():
    m = Model('mimic')
    m.bone('hips', (0, 0.1, 0.45))
    m.bone('abdomen', (0, -0.12, 0.47), 'hips')
    m.bone('head', (0, 0.3, 0.45), 'hips')
    m.bone('eyes', (0, 0.44, 0.46), 'head')
    for i, (ay, ky, fy) in enumerate(LEGS_MIMIC):
        long = 1.0
        kz = 1.0 + (0.05 if i in (1, 2) else 0)
        m.bones_m('leg_%d_upper' % (i + 1), (0.14, ay, 0.44), 'hips')
        m.bones_m('leg_%d_lower' % (i + 1), (0.5, ky, kz), 'leg_%d_upper' % (i + 1))
    # body
    m.ell((0, 0.12, 0.45), (0.2, 0.22, 0.15), CHAR, 'hips', seg=10, rings=5)
    m.ell((0, -0.32, 0.5), (0.29, 0.36, 0.24), INK, 'abdomen', seg=10, rings=6)
    m.ell((0, 0.36, 0.44), (0.12, 0.1, 0.1), INK, 'head', seg=8, rings=4)
    for k in range(4):  # hatched abdomen chevrons
        y = -0.12 - k * 0.12
        pts = []
        for j in range(5):
            x = -0.22 + j * 0.11
            # sit on the abdomen's top surface
            yy = (y + 0.32) / 0.36
            zz = 1 - (x / 0.29) ** 2 - yy ** 2
            pts.append((x, y - 0.04 * (1 - abs(x) / 0.22), 0.5 + 0.24 * math.sqrt(max(zz, 0.02)) + 0.01))
        m.tube(pts, 0.022, LGREY, 'abdomen', sides=3)
    for r_, z in ((0, 0.48), (1, 0.42)):  # 6 eyes, 3x2 grid
        for c in (-1, 0, 1):
            m.ell((c * 0.055, 0.455 - abs(c) * 0.02, z), 0.024, WHITE, 'eyes', seg=4, rings=2, eye=1.0)
    for s in (-1, 1):  # chalk fangs
        m.spike((s * 0.04, 0.43, 0.39), (s * 0.03, 0.5, 0.25), 0.025, CHALK, 'head', sides=3)
    # 8 long jointed legs: knee high, foot wide; leg 4 right is a little too long
    for i, (ay, ky, fy) in enumerate(LEGS_MIMIC):
        for s in (-1, 1):
            sd = '_R' if s > 0 else '_L'
            long = 1.15 if (i == 3 and s > 0) else 1.0
            kz = (1.0 + (0.05 if i in (1, 2) else 0)) * long
            a = (s * 0.14, ay, 0.44)
            k = (s * 0.5 * long, ky, kz)
            f = (s * 0.78 * long, fy * long, 0.0)
            mid = (s * 0.3, (ay + ky) / 2, 0.8 * long)
            m.tube([a, mid, k], [0.045, 0.04, 0.035], GREY, 'leg_%d_upper%s' % (i + 1, sd), sides=5)
            m.ell(k, 0.042, CHAR, 'leg_%d_lower%s' % (i + 1, sd), seg=4, rings=2)
            m.tube([k, (s * 0.68 * long, (ky + fy) / 2 * long, 0.45), f], [0.035, 0.025, 0.012], INK,
                   'leg_%d_lower%s' % (i + 1, sd), sides=5)

    A = {('1', 'L'), ('2', 'R'), ('3', 'L'), ('4', 'R')}

    def gait(u, swing=14, lift=18, reverse=False):
        p = Pose()
        for i in range(1, 5):
            for sd in ('R', 'L'):
                ph = u + (0.0 if (str(i), sd) in A else 0.5)
                sw = swing * cyc(ph) * (-1 if reverse else 1)
                lf = lift * max(0.0, cyc(ph, 1, 0.25))
                sg = 1 if sd == 'R' else -1
                p.r('leg_%d_upper_%s' % (i, sd), y=-lf * sg, z=sw * sg)
                p.r('leg_%d_lower_%s' % (i, sd), y=lf * 0.6 * sg)
        p.l('hips', z=0.02 * cyc(u, 2))
        p.r('abdomen', z=3 * cyc(u))
        return p

    def idle(u):
        p = Pose()
        p.l('hips', z=0.012 * cyc(u))
        p.r('abdomen', x=2 * cyc(u, 1, 0.2))
        k = flick(u, 1200, 6)
        for i in range(1, 5):
            p.rm('leg_%d_upper' % i, y=-2.5 * max(0, hrand(k * 4 + i, 5)))
        p.r('head', z=3 * hrand(k, 9))
        return p

    def tell(u):  # flatten (height x0.7, width x1.28), legs splay
        e = sm(u / 0.8)
        p = Pose()
        p.l('hips', z=-0.2 * e)
        for i in range(1, 5):
            p.rm('leg_%d_upper' % i, y=16 * e)
            p.rm('leg_%d_lower' % i, y=-14 * e)
        p.rm('leg_1_upper', y=-46 * e, z=18 * e)  # front pair rises in threat
        p.r('abdomen', x=-10 * e)
        p.r('head', x=12 * e)
        f = 1 if int(u * 14) % 2 else -1
        p.r('hips', y=1.5 * f * e)
        return p

    def strike(u):
        e = lunge(u)
        p = Pose()
        p.l('hips', y=0.45 * e, z=0.05 * e)
        p.r('hips', x=-14 * e)
        p.rm('leg_1_upper', y=-40 * e, z=25 * e)
        p.rm('leg_2_upper', y=-15 * e, z=15 * e)
        p.r('head', x=-10 * e)
        return p

    def stagger(u):
        p = Pose()
        d = decay_shake(u, 3)
        e = (1 - u) ** 1.5 * sm(u / 0.15)
        p.r('hips', y=10 * d, x=8 * e)
        p.l('hips', y=-0.1 * e)
        for i in range(1, 5):
            p.rm('leg_%d_upper' % i, y=-10 * e)
        return p

    def death(u):  # belly drops, legs splay flat then curl
        e = sm(u / 0.5)
        c = sm((u - 0.4) / 0.6)
        p = Pose()
        p.l('hips', z=-0.3 * e)
        for i in range(1, 5):
            p.rm('leg_%d_upper' % i, y=24 * e - 10 * c)
            p.rm('leg_%d_lower' % i, y=-60 * c, z=10 * c)
        p.r('abdomen', x=-8 * e)
        p.r('head', x=-12 * e)
        return p

    def ceiling(u):  # upside down; origin = ceiling attach point
        p = gait(u, swing=8, lift=10)
        p.r('root', y=180)
        p.l('hips', z=0.05 * cyc(u))
        return p

    def drop(u):  # 350 ms: flips from the ceiling pose to upright, legs stretched (sy 1.3)
        e = sm(u)
        p = Pose()
        p.r('root', y=180 * (1 - e))
        st = math.sin(u * math.pi)
        for i in range(1, 5):
            p.rm('leg_%d_upper' % i, y=12 * st)
        return p

    def break_out(u):  # 300 ms: legs unfold from a tight bundle (the disguise break)
        e = 1 - sm(u)
        p = Pose()
        for i in range(1, 5):
            p.rm('leg_%d_upper' % i, y=-80 * e, z=(25 - i * 12) * e)
            p.rm('leg_%d_lower' % i, y=-60 * e)
        p.l('hips', z=0.25 * e)
        return p

    m.clip('idle', 1200, idle)
    m.clip('spider_idle', 1200, idle)
    m.clip('walk', 800, lambda u: gait(u))
    m.clip('tell', 450, tell)
    m.clip('strike', 200, strike)
    m.clip('stagger', 450, stagger)
    m.clip('death', 900, death)
    m.clip('ceiling', 1000, ceiling)
    m.clip('drop', 350, drop)
    m.clip('retreat', 800, lambda u: gait(u, reverse=True).l('hips', z=-0.06))
    m.clip('break', 300, break_out)
    return m


# =================================================================== GRINNING MAN
@monster('grinning_man')
def grinning_man():
    m = Model('grinning_man')
    m.bone('hips', (0, 0, 0.5))
    m.bone('spine', (0, 0.05, 0.95), 'hips')
    m.bone('chest', (0, 0.1, 1.4), 'spine')
    m.bone('neck', (0, 0.16, 1.68), 'chest')
    m.bone('head', (0, 0.2, 1.8), 'neck')
    m.bones_m('coat', (0.08, 0.05, 0.95), 'hips')
    m.bone('face', (0, 0.4, 0.95), 'spine')
    m.bone('eye_L', (-0.07, 0.45, 1.02), 'face')
    m.bone('eye_R', (0.07, 0.45, 1.02), 'face')
    m.bones_m('grin', (0.07, 0.45, 0.9), 'face')
    m.bones_m('upperarm', (0.24, 0.14, 1.52), 'chest')
    m.bones_m('hand', (0.3, 0.2, 1.0), 'upperarm')

    def coat_bone(p):
        if p.z > 1.3:
            return 'chest'
        if p.z > 1.0:
            return 'spine'
        if abs(p.x) < 0.01:
            return 'hips'
        return 'coat_R' if p.x > 0 else 'coat_L'

    secs = [((0, 0.02, 0.0), 0.7, 0.48), ((0, 0.02, 0.4), 0.64, 0.44), ((0, 0.04, 0.8), 0.55, 0.38),
            ((0, 0.08, 1.2), 0.42, 0.3), ((0, 0.12, 1.5), 0.29, 0.22), ((0, 0.14, 1.7), 0.16, 0.14)]

    def hem(i, j):  # ragged zig-zag hem
        return (0.16 + 0.04 * hrand(j, 4)) if (i == 0 and j % 2) else 0.0

    m.loft(secs, INK, coat_bone, sides=14, zfn=hem, phase=math.pi / 2)
    # hatch + rips
    for k in range(7):
        th = math.radians(-70 + k * 23 + 6 * hrand(k, 3))
        pts = []
        for z in (1.25, 0.8, 0.35):
            rx, ry = coat_r(secs, z)
            pts.append((rx * 1.02 * math.sin(th) + 0.02 * hrand(k * 3 + int(z * 10), 7),
                        0.06 + ry * 1.02 * math.cos(th), z))
        if abs(math.degrees(th)) > 22:
            m.tube(pts, 0.018, GREY if k % 3 else LGREY, coat_bone, sides=3)
    # head under the hat
    m.ell((0, 0.2, 1.8), (0.1, 0.1, 0.11), INK, 'head', seg=8, rings=4)
    m.ell((0, 0.2, 1.91), (0.25, 0.23, 0.022), CHAR, 'head', seg=12, rings=2)
    m.ring((0, 0.2, 1.91), 0.25, 0.23, GREY, 'head', r=0.02, n=12, sides=3)
    m.tube([(0, 0.2, 1.91), (0, 0.2, 2.07)], 0.12, CHAR, 'head', sides=8)
    # the belly face (the signature)
    m.ell((0, 0.41, 0.95), (0.2, 0.06, 0.17), CHALK, 'face', seg=12, rings=4)
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.ell((s * 0.07, 0.465, 1.02), (0.036, 0.016, 0.03), INK, 'eye' + sd, seg=6, rings=2, eye=1.0)
        m.box((s * 0.08, 0.468, 1.075), (0.09, 0.016, 0.02), INK, 'face', rot=(0, -s * 24, 0))
    mouth = []
    for k in range(9):
        x = -0.15 + k * 0.0375
        mouth.append((x, 0.462 - 0.02 * (x / 0.15) ** 2, 0.885 + 0.045 * (x / 0.15) ** 2))
    mb = ['grin_L' if p[0] < -0.03 else ('grin_R' if p[0] > 0.03 else 'face') for p in mouth]
    m.tube(mouth, 0.03, INK, mb, sides=4)
    for t in range(11):  # 11 teeth, never 12
        x = -0.125 + t * 0.025
        z = 0.885 + 0.045 * (x / 0.15) ** 2
        b = 'grin_L' if x < -0.03 else ('grin_R' if x > 0.03 else 'face')
        m.box((x, 0.488 - 0.02 * (x / 0.15) ** 2, z), (0.014, 0.012, 0.042), CHALK, b)
    # long arms hidden in the coat (revealed when it splits)
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.tube([(s * 0.24, 0.14, 1.52), (s * 0.3, 0.2, 1.0)], [0.05, 0.04], CHAR, 'upperarm' + sd, sides=4)
        for f in range(3):
            m.tube([(s * 0.3, 0.2, 1.0), (s * (0.31 + f * 0.02), 0.22 + f * 0.02, 0.82),
                    (s * (0.3 + f * 0.03), 0.28 + f * 0.02, 0.66)], [0.02, 0.016, 0.005], LGREY, 'hand' + sd, sides=3)

    def idle(u):
        p = Pose()
        p.r('hips', y=2.5 * cyc(u))
        p.rm('coat', x=1.5 * cyc(u, 1, -0.1))
        k = flick(u, 1400, 6)
        p.r('face', y=3 * hrand(k, 2))  # the face drifts a little: smile track
        p.r('chest', x=-4 + 1.5 * cyc(u))
        p.r('head', z=4 * hrand(k, 8))
        return p

    def walk(u, lean=-4, swing=6, bob=0.02):
        p = Pose()
        p.l('hips', z=bob * cyc(u, 2))
        p.r('hips', y=2.6 * cyc(u))
        p.r('spine', x=lean)
        p.r('coat_R', x=swing * cyc(u))
        p.r('coat_L', x=-swing * cyc(u))
        p.r('face', y=-2 * cyc(u))
        return p

    def tell(u):  # the coat splits wide, the grin widens, arms come out
        e = sm(u / 0.8)
        p = Pose()
        p.rm('coat', z=-30 * e, y=-8 * e)
        p.l('face', y=0.06 * e, z=0.03 * e)
        p.lm('grin', x=0.035 * e, z=0.03 * e)
        p.rm('upperarm', y=-55 * e, x=20 * e)
        p.rm('hand', y=-30 * e)
        p.r('spine', x=-6 * e)
        p.r('head', x=-10 * e, y=8 * e)
        p.l('hips', z=-0.06 * e)
        return p

    def strike(u):
        e = lunge(u)
        p = Pose()
        p.l('hips', y=0.45 * e)
        p.r('spine', x=-16 * e)
        p.rm('coat', z=-22 * e)
        p.rm('upperarm', x=80 * e, y=-30 * e)
        p.lm('grin', x=0.03 * e, z=0.025 * e)
        return p

    def stagger(u):
        p = Pose()
        d = decay_shake(u, 3)
        e = (1 - u) ** 1.5 * sm(u / 0.15)
        p.r('hips', y=8 * d, x=6 * e)
        p.r('chest', y=-6 * d)
        p.rm('coat', x=8 * d)
        p.r('face', y=10 * d)
        return p

    def death(u):
        f = sm((u - 0.15) / 0.85)
        p = Pose()
        p.l('hips', z=-0.15 * sm(u / 0.4))
        p.r('chest', x=-20 * sm(u / 0.4))
        p.rm('coat', z=-15 * f)
        p.r('root', x=86 * f)
        p.l('root', z=0.48 * f)
        return p

    def freeze(u):  # single held mid-step frame (hollow mutation)
        p = walk(0.3)
        p.r('face', z=6)
        p.rm('coat', x=4)
        return p

    def peek(u):  # half-body leaning out from behind a wall
        e = sm(u / 0.3) * (1 - sm((u - 0.72) / 0.28))
        p = Pose()
        p.l('hips', x=-0.35 * e)
        p.r('hips', y=-18 * e)
        p.r('chest', y=-10 * e)
        p.r('face', y=12 * e)
        return p

    m.clip('idle', 1400, idle)
    m.clip('walk', 1000, lambda u: walk(u))
    m.clip('run', 600, lambda u: walk(u, lean=-16, swing=12, bob=0.04).r('chest', x=-8))
    m.clip('tell', 750, tell)
    m.clip('strike', 200, strike)
    m.clip('stagger', 450, stagger)
    m.clip('death', 900, death)
    m.clip('freeze', 0, freeze)
    m.clip('peek', 1800, peek)
    m.clip('retreat', 1000, lambda u: walk(1 - u, lean=6))
    return m


# =================================================================== SPIRAL HOUND / ALPHA
def _hound_geo(m, alpha=False):
    m.bone('hips', (0, -0.3, 0.6))
    m.bone('chest', (0, 0.15, 0.62), 'hips')
    m.bone('neck', (0, 0.38, 0.66), 'chest')
    m.bone('head', (0, 0.52, 0.72), 'neck')
    m.bone('jaw', (0, 0.56, 0.68), 'head')
    m.bone('eye_R', (0.07, 0.7, 0.78), 'head')
    m.bone('hackles', (0, 0.38, 0.8), 'neck')
    m.bone('tail_1', (0, -0.6, 0.6), 'hips')
    m.bone('tail_2', (0, -0.78, 0.52), 'tail_1')
    for end, y, par in (('front', 0.22, 'chest'), ('back', -0.38, 'hips')):
        m.bones_m('leg_%s_upper' % end, (0.17, y, 0.58), par)
        m.bones_m('leg_%s_lower' % end, (0.36, y + (0.1 if end == 'front' else -0.12), 0.88), 'leg_%s_upper' % end)

    def body_bone(p):
        return 'chest' if p.y > -0.05 else 'hips'

    m.ell((0, -0.27, 0.6), (0.16, 0.32, 0.16), INK, 'hips', seg=8, rings=4)
    m.ell((0, 0.17, 0.63), (0.18, 0.24, 0.18), INK, 'chest', seg=8, rings=4)
    # coiled wire spiral body
    n = 44 if not alpha else 56
    turns = 4.5 if not alpha else 6
    for wv in ((0.0,) if not alpha else (0.0, math.pi)):
        pts = []
        for k in range(n):
            t = k / (n - 1)
            th = t * turns * 2 * math.pi + wv
            y = -0.56 + t * 0.98
            bul = 1 + 0.18 * math.sin(t * math.pi)
            rr = (0.205 + 0.02 * hrand(k, 3 + wv)) * bul
            pts.append((rr * math.cos(th), y + 0.02 * hrand(k, 6), 0.61 + rr * math.sin(th)))
        m.tube(pts, 0.032, GREY, [body_bone(Vector(p)) for p in pts], sides=4)
    # concentric rings, alternating ink / grey
    for y, col in ((-0.42, INK), (-0.12, GREY), (0.2, INK)) + (((-0.27, GREY), (0.05, INK)) if alpha else ()):
        bul = 1 + 0.18 * math.sin((y + 0.56) / 0.98 * math.pi)
        m.ring((0, y, 0.61), 0.25 * bul, 0.24 * bul, col, body_bone(Vector((0, y, 0))), r=0.036, n=10, sides=4,
               axis='y', wob=0.08, seed=y)
    # neck, head, jaw line, eye, whiskers, hackles
    m.tube([(0, 0.34, 0.68), (0, 0.48, 0.72)], 0.065, INK, 'neck', sides=5)
    m.ell((0, 0.62, 0.74), (0.1, 0.16, 0.09), INK, 'head', seg=8, rings=4)
    m.box((0, 0.66, 0.665), (0.12, 0.22, 0.04), CHAR, 'jaw')
    m.tube([(-0.065, 0.55, 0.65), (-0.03, 0.7, 0.645), (0.03, 0.7, 0.645), (0.065, 0.55, 0.65)], 0.018,
           CHALK, 'jaw', sides=3)
    m.ell((0.075, 0.7, 0.78), 0.026 * (1.15 if alpha else 1), WHITE, 'eye_R', seg=5, rings=3, eye=1.0)
    for k in range(5):
        s = 1 if k % 2 else -1
        b = Vector((s * 0.05, 0.74, 0.73 - k * 0.012))
        m.tube([b, b + Vector((s * 0.12, 0.05 + 0.03 * hrand(k, 2), 0.05 * hrand(k, 5))),
                b + Vector((s * 0.22, 0.04 + 0.06 * hrand(k, 8), 0.06 * hrand(k, 9)))], [0.014, 0.012, 0.006],
               GREY, 'head', sides=3)
    for k in range(3):
        b = Vector((0, 0.32 + k * 0.07, 0.8))
        m.spike(b, b + Vector((0.02 * hrand(k, 1), -0.08, 0.14)), 0.03, GREY, 'hackles', sides=3)
    if alpha:  # ridge of wire spikes down the spine
        for k in range(8):
            y = -0.5 + k * 0.12
            b = Vector((0, y, 0.82))
            m.spike(b, b + Vector((0.04 * hrand(k, 3), -0.06, 0.15 + 0.06 * abs(hrand(k, 4)))), 0.035, LGREY,
                    body_bone(b), sides=3)
    m.tube([(0, -0.56, 0.6), (0, -0.72, 0.56), (0, -0.88, 0.47), (0, -0.98, 0.4)], [0.026, 0.024, 0.02, 0.008],
           GREY, ['hips', 'tail_1', 'tail_2', 'tail_2'], sides=3)
    # 4 spidery legs, knee up
    for end, y, ky, fy in (('front', 0.22, 0.32, 0.44), ('back', -0.38, -0.5, -0.36)):
        for s in (-1, 1):
            sd = '_R' if s > 0 else '_L'
            m.tube([(s * 0.17, y, 0.58), (s * 0.36, ky, 0.88)], [0.04, 0.035], GREY, 'leg_%s_upper%s' % (end, sd),
                   sides=4)
            m.tube([(s * 0.36, ky, 0.88), (s * 0.4, (ky + fy) / 2, 0.42), (s * 0.42, fy, 0.0)],
                   [0.034, 0.026, 0.012], LGREY, 'leg_%s_lower%s' % (end, sd), sides=4)


def _hound_clips(m, death_ms=900):
    LEGS = ('front_R', 'back_L', 'front_L', 'back_R')

    def legs(p, u, swing, lift, pair_phase=(0, 0, 0.5, 0.5)):
        for name, ph in zip(LEGS, pair_phase):
            sg = 1 if name.endswith('R') else -1
            p.r('leg_%s_upper%s' % (name[:-2], name[-2:]), x=swing * cyc(u + ph),
                y=-lift * max(0.0, cyc(u + ph, 1, 0.25)) * sg)

    def idle(u):
        p = Pose()
        p.l('chest', z=0.01 * cyc(u))
        k = flick(u, 1400, 6)
        p.r('head', x=4 * hrand(k, 3), z=6 * hrand(k, 4))
        p.r('tail_1', z=8 * cyc(u)).r('tail_2', z=10 * cyc(u, 1, -0.15))
        return p

    def walk(u):
        p = Pose()
        legs(p, u, 22, 18)
        p.l('hips', z=0.018 * cyc(u, 2))
        p.r('chest', z=3 * cyc(u))
        p.r('head', x=-3 * cyc(u, 2))
        p.r('tail_1', z=10 * cyc(u)).r('tail_2', z=14 * cyc(u, 1, -0.2))
        return p

    def run(u):
        p = Pose()
        legs(p, u, 34, 22, pair_phase=(0, 0.5, 0.1, 0.6))
        p.r('hips', x=6 * cyc(u))
        p.l('hips', z=0.04 * cyc(u, 1, 0.25))
        p.r('neck', x=-8)
        p.r('tail_1', x=-15).r('tail_2', x=-15 + 10 * cyc(u))
        return p

    def tell(u):  # coil: height x0.66, width x1.22, hackles up, neck stretches
        e = sm(u / 0.7)
        p = Pose()
        p.l('hips', z=-0.14 * e)
        p.r('chest', x=-6 * e)
        for name in ('front', 'back'):
            p.rm('leg_%s_upper' % name, y=-24 * e)
            p.rm('leg_%s_lower' % name, y=10 * e)
        p.l('neck', y=0.08 * e)
        p.r('neck', x=-12 * e)
        p.r('head', x=6 * e)
        p.r('hackles', x=-30 * e)
        p.r('jaw', x=-14 * e)
        p.r('tail_1', x=-20 * e)
        return p

    def strike(u):
        e = lunge(u)
        p = Pose()
        p.l('hips', y=0.45 * e, z=0.06 * e)
        p.r('chest', x=10 * e)
        p.rm('leg_front_upper', x=40 * e, y=-10 * e)
        p.rm('leg_back_upper', x=-25 * e)
        p.r('jaw', x=-32 * e)
        p.r('head', x=6 * e)
        return p

    def stagger(u):
        p = Pose()
        d = decay_shake(u, 3)
        e = (1 - u) ** 1.5 * sm(u / 0.15)
        p.r('hips', y=12 * d)
        p.l('hips', y=-0.12 * e)
        p.r('neck', x=14 * e, z=8 * d)
        return p

    def death(u):  # rolls onto its side, legs curl
        f = sm((u - 0.1) / 0.9)
        p = Pose()
        p.r('root', y=90 * f)
        p.l('root', z=0.18 * f)
        for name in ('front', 'back'):
            p.rm('leg_%s_upper' % name, x=-20 * f, y=-30 * f)
            p.rm('leg_%s_lower' % name, y=-40 * f)
        p.r('neck', x=-20 * f)
        p.r('jaw', x=-20 * f)
        return p

    def emerge(u):
        p = Pose()
        e = sm(u)
        p.l('root', z=-1.0 * (1 - e))
        r = 1 - sm((u - 0.3) / 0.6)
        p.r('neck', x=30 * r)
        p.rm('leg_front_upper', x=40 * r)
        return p

    def howl(u):
        e = sm(u / 0.3) * (1 - sm((u - 0.8) / 0.2))
        p = Pose()
        p.l('hips', z=-0.08 * e)
        p.r('hips', x=12 * e)
        p.r('neck', x=34 * e)
        p.r('head', x=18 * e)
        p.r('jaw', x=-36 * e)
        p.r('hackles', x=-25 * e)
        p.r('head', y=2 * (1 if int(u * 36) % 2 else -1) * e)
        return p

    m.clip('idle', 1400, idle)
    m.clip('walk', 800, walk)
    m.clip('run', 500, run)
    m.clip('tell', 320, tell)  # shared/horror.ts WINDUP_MS.spiral_hound (brief said 260)
    m.clip('strike', 200, strike)
    m.clip('stagger', 450, stagger)
    m.clip('death', death_ms, death)
    m.clip('emerge', 900, emerge)
    m.clip('howl', 1200, howl)


@monster('spiral_hound')
def spiral_hound():
    m = Model('spiral_hound')
    _hound_geo(m)
    _hound_clips(m)
    return m


@monster('alpha_spiral')
def alpha_spiral():
    m = Model('alpha_spiral', S=1.4)
    _hound_geo(m, alpha=True)
    _hound_clips(m, death_ms=2000)
    return m


# =================================================================== SHADOW PERSON
@monster('shadow_tall')
def shadow_tall():
    m = Model('shadow_tall')
    biped_bones(m, 1.25, 1.95, 2.3, 2.42, shoulder=(0.25, 0, 2.16), elbow=(0.36, 0.0, 1.4),
                wrist=(0.44, 0.03, 0.64), hip=(0.1, 0, 1.22), knee=(0.1, 0.02, 0.62))
    m.bone('eye_L', (-0.045, 0.13, 2.52), 'head')
    m.bone('eye_R', (0.045, 0.13, 2.52), 'head')

    def tb(p):
        return 'hips' if p.z < 1.35 else ('spine' if p.z < 1.75 else 'chest')

    m.loft([((0, 0, 1.12), 0.15, 0.1), ((0, 0, 1.35), 0.17, 0.11), ((0, 0, 1.7), 0.2, 0.12),
            ((0, 0, 2.05), 0.27, 0.13), ((0, 0, 2.2), 0.24, 0.12), ((0, 0.01, 2.27), 0.1, 0.08)],
           INK, tb, sides=12)
    m.tube([(0, 0.0, 2.24), (0, 0.02, 2.38)], 0.05, INK, ['neck', 'neck'], sides=5)
    m.ell((0, 0.02, 2.5), (0.12, 0.13, 0.19), INK, 'head', seg=12, rings=7)
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.ell((s * 0.045, 0.14, 2.53), (0.03, 0.02, 0.026), WHITE, 'eye' + sd, seg=5, rings=3, eye=1.0)
        m.tube([(s * 0.23, 0, 2.16), (s * 0.3, 0.0, 1.8), (s * 0.36, 0.0, 1.4)], [0.055, 0.048, 0.042], INK, 'upperarm' + sd, sides=6)
        m.tube([(s * 0.36, 0.0, 1.4), (s * 0.4, 0.015, 1.0), (s * 0.44, 0.03, 0.64)], [0.042, 0.037, 0.032], INK, 'forearm' + sd, sides=6)
        m.ell((s * 0.45, 0.035, 0.6), (0.045, 0.03, 0.07), INK, 'hand' + sd, seg=5, rings=3)
        for f in range(5):  # 5 long finger strokes, nearly to the floor
            a = (f - 2) * 0.35
            b = Vector((s * 0.45, 0.035, 0.56))
            m.tube([b, b + Vector((s * (0.03 + 0.05 * math.sin(a)), 0.05 * math.cos(a), -0.16)),
                    b + Vector((s * (0.04 + 0.09 * math.sin(a)), 0.08 * math.cos(a), -0.34))],
                   [0.016, 0.013, 0.004], INK, 'hand' + sd, sides=3)
        m.tube([(s * 0.1, 0, 1.2), (s * 0.1, 0.02, 0.62)], [0.06, 0.045], INK, 'thigh' + sd, sides=6)
        m.tube([(s * 0.1, 0.02, 0.62), (s * 0.11, 0.0, 0.06)], [0.045, 0.032], INK, 'shin' + sd, sides=6)
        m.box((s * 0.11, 0.06, 0.03), (0.08, 0.2, 0.06), INK, 'shin' + sd)

    def idle(u):  # slow sway, stepped at 5 fps
        k = flick(u, 1800, 5)
        uu = k / 9.0
        p = Pose()
        p.r('hips', y=2.2 * math.sin(uu * 2 * math.pi))
        p.r('chest', y=-1.2 * math.sin(uu * 2 * math.pi), x=1.5 * cyc(u))
        p.r('head', z=3 * hrand(k, 5), y=2 * hrand(k, 6))
        p.rm('upperarm', x=2 * math.sin(uu * 2 * math.pi + 1))
        return p

    def tell(u):  # stretch taller (x1.1), narrower (x0.86), arms 10% longer
        e = sm(u / 0.8)
        p = Pose()
        p.l('hips', z=0.14 * e)
        p.rm('shin', x=-4 * e)
        p.l('neck', z=0.08 * e)
        p.r('head', x=-14 * e)
        p.rm('upperarm', y=5 * e, x=8 * e)
        p.lm('hand', z=-0.14 * e)
        p.lm('forearm', z=-0.06 * e)
        f = 1 if int(u * 14) % 2 else -1
        p.r('chest', y=1.2 * f * e)
        return p

    def peek(u):
        e = sm(u / 0.3) * (1 - sm((u - 0.72) / 0.28))
        p = Pose()
        p.l('hips', x=-0.32 * e)
        p.r('hips', y=-16 * e)
        p.r('head', y=14 * e, z=-10 * e)
        return p

    def retreat(u):  # backs off, sinks (sy 0.6)
        e = sm(u)
        p = Pose()
        p.l('hips', y=-0.3 * e, z=-0.55 * e)
        p.rm('thigh', x=45 * e)
        p.rm('shin', x=-80 * e)
        p.r('spine', x=-10 * e)
        p.rm('upperarm', x=-10 * e)
        return p

    m.clip('idle', 1800, idle)
    m.clip('walk', 1200, lambda u: biped_walk(u, stride=20, knee=30, arm=5, bob=0.02, roll=1.0, lean=-3))
    m.clip('tell', 550, tell)  # shared/horror.ts WINDUP_MS.shadow_tall
    m.clip('strike', 200, lambda u: biped_strike(u, arm_x=85, lean=-20))
    m.clip('stagger', 450, lambda u: biped_stagger(u, amp=7))
    m.clip('death', 900, lambda u: biped_death(u, depth=0.14, height=2.7))
    m.clip('emerge', 900, lambda u: biped_emerge(u, height=2.7))
    m.clip('peek', 1800, peek)
    m.clip('retreat', 1400, retreat)
    return m


# =================================================================== EYE CLUSTER (wall mass)
@monster('eye_cluster')
def eye_cluster():
    m = Model('eye_cluster')
    m.bone('mass', (0, 0.15, 1.0))
    m.bone('eyes', (0, 0.35, 1.0), 'mass')
    m.bone('blink_a', (0, 0.35, 1.0), 'eyes')
    m.bone('blink_b', (0, 0.35, 1.0), 'eyes')
    m.bone('pupils', (0, 0.4, 1.0), 'eyes')
    blobs = [(0, 1.0, 0.5, 0.2), (-0.5, 1.25, 0.4, 0.16), (0.5, 1.3, 0.42, 0.17), (-0.45, 0.62, 0.36, 0.15),
             (0.48, 0.64, 0.38, 0.16), (0, 1.55, 0.34, 0.14), (0, 0.42, 0.34, 0.14), (-0.72, 0.95, 0.28, 0.12),
             (0.74, 0.98, 0.26, 0.12)]
    for k, (x, z, r, d) in enumerate(blobs):
        m.ell((x, d, z), (r * (1 + 0.1 * hrand(k, 1)), d, r * (1 + 0.1 * hrand(k, 2))), hexlin_blob(), 'mass',
              seg=6, rings=3, rot=(0, 12 * hrand(k, 3), 0))
    for k in range(8):  # grey wire strands across
        a = hrand(k, 4) * math.pi
        c = Vector((0.3 * hrand(k, 5), 0, 1.0 + 0.3 * hrand(k, 6)))
        d = Vector((math.cos(a), 0, math.sin(a)))
        pts = []
        for j in range(4):
            t = -1 + j * 2 / 3
            p = c + d * t * 0.6
            pts.append((p.x, 0.36 + 0.06 * hrand(k * 4 + j, 7), p.z))
        m.tube(pts, 0.018, GREY, 'mass', sides=3)
    eyes = []
    for k in range(15):  # 15 almond eyes of mixed sizes, one large
        ang = k * 2.39996
        rad = 0.72 * math.sqrt((k + 0.5) / 15)
        x, z = rad * math.cos(ang), 1.0 + rad * math.sin(ang) * 0.95
        w = 0.07 + 0.06 * abs(hrand(k, 9))
        if k == 4:
            w = 0.16
        eyes.append((x, z, w))
    for k, (x, z, w) in enumerate(eyes):
        y = 0.38 if k != 4 else 0.42
        watcher = k % 4 == 1
        grp = 'eyes' if watcher else ('blink_a' if k % 2 else 'blink_b')
        m.ell((x, y, z), (w, 0.03, w * 0.45), CHALK, grp, seg=6, rings=2, rot=(0, 15 * hrand(k, 3), 0), eye=1.0)
        m.ell((x + 0.01 * hrand(k, 2), y + 0.025, z), (w * 0.32, 0.015, w * 0.32), INK,
              'pupils' if watcher else grp, seg=4, rings=2, eye=1.0)
        if k % 3 == 0 and k != 4:
            m.tube([(x - w, y, z + w * 0.55), (x, y + 0.01, z + w * 0.75), (x + w, y, z + w * 0.5)], 0.012, LGREY,
                   grp, sides=3)

    def idle(u):
        p = Pose()
        p.l('mass', x=0.015 * cyc(u), z=0.01 * cyc(u, 1, 0.3))
        k = flick(u, 2000, 6)
        p.l('pupils', x=0.02 * hrand(k, 3), z=0.012 * hrand(k, 4))
        for name, t0 in (('blink_a', 0.3), ('blink_b', 0.72)):
            if t0 <= u < t0 + 0.05:
                p.l(name, y=-0.12)
        return p

    def emerge(u):  # eyes open one group at a time
        p = Pose()
        p.l('eyes', y=-0.25 * (1 - sm(u / 0.3)))
        p.l('blink_a', y=-0.25 * (1 - sm((u - 0.25) / 0.3)))
        p.l('blink_b', y=-0.25 * (1 - sm((u - 0.55) / 0.3)))
        p.l('mass', y=-0.15 * (1 - sm(u / 0.4)))
        return p

    def death(u):  # sinks back into the wall (code adds the chalk-dust dissolve)
        p = Pose()
        p.l('mass', y=-0.5 * sm(u))
        p.l('eyes', y=-0.1 * sm(u / 0.4))
        return p

    m.clip('idle', 2000, idle)
    m.clip('stare', 2000, idle)
    m.clip('emerge', 900, emerge)
    m.clip('death', 900, death)
    return m


def coat_r(secs, z):
    for (c0, rx0, ry0), (c1, rx1, ry1) in zip(secs[:-1], secs[1:]):
        if c0[2] <= z <= c1[2]:
            t = (z - c0[2]) / (c1[2] - c0[2])
            return rx0 + (rx1 - rx0) * t, ry0 + (ry1 - ry0) * t
    return secs[-1][1], secs[-1][2]


def hexlin_blob():
    from sz_lib import hexlin
    return hexlin('#0a0a0c')


# =================================================================== WHISPERER (three chalk marks)
@monster('whisperer')
def whisperer():
    import sz_lib
    parts = []

    def mark(name, strokes):
        m = Model(name)
        for (x0, z0), (x1, z1) in strokes:
            m.stroke((x0, 0.004, z0), (x1, 0.004, z1), 0.032, CHALK, 'root', normal=(0, 1, 0))
        parts.append((name, m))

    tally = [((-0.15 + i * 0.1 + 0.01 * hrand(i, 1), 0.08), (-0.14 + i * 0.1 + 0.02 * hrand(i, 2), 0.42)) for i in range(4)]
    tally.append(((-0.23, 0.14), (0.23, 0.38)))
    mark('mark_tally', tally)
    mark('mark_x', [((-0.2, 0.06), (0.02, 0.26)), ((0.02, 0.26), (0.21, 0.45)),
                    ((-0.19, 0.44), (0.01, 0.24)), ((0.01, 0.24), (0.2, 0.05))])
    sc = []
    for k in range(7):
        cx, cz = 0.18 * hrand(k, 3), 0.25 + 0.08 * hrand(k, 4)
        a = hrand(k, 5) * math.pi
        L = 0.07 + 0.06 * abs(hrand(k, 6))
        sc.append(((cx - L * math.cos(a), cz - L * math.sin(a)), (cx + L * math.cos(a), cz + L * math.sin(a))))
    mark('mark_scatter', sc)
    tris = sz_lib.build_static('monster_whisperer', parts)

    class R:
        pass
    r = R()
    r.tris, r.bones, r.clips = tris, [], []
    return r


# =================================================================== FOREMAN
@monster('foreman')
def foreman():
    m = Model('foreman')
    biped_bones(m, 1.42, 2.55, 2.85, 2.98, shoulder=(0.68, 0.2, 2.6), elbow=(0.8, 0.28, 1.75),
                wrist=(0.84, 0.38, 1.02), hip=(0.3, 0, 1.4), knee=(0.32, 0.06, 0.74), lean_y=0.42)
    m.bone('eyes', (0, 0.62, 3.0), 'head')
    m.bone('chain_a', (0.86, 0.42, 0.85), 'hand_R')
    m.bone('chain_b', (0.89, 0.4, 0.08), 'chain_a')

    def tb(p):
        return 'hips' if p.z < 1.65 else ('spine' if p.z < 2.15 else 'chest')

    m.loft([((0, 0, 1.3), 0.36, 0.26), ((0, 0.04, 1.75), 0.5, 0.36), ((0, 0.14, 2.25), 0.78, 0.46),
            ((0, 0.22, 2.68), 0.84, 0.42), ((0, 0.3, 2.86), 0.52, 0.3)], INK, tb, sides=8, phase=math.pi / 8)
    for k in range(6):  # hatch strokes
        x0 = -0.55 + k * 0.22
        m.tube([(x0, 0.3 + 0.08 * (k % 2), 2.5), (x0 + 0.14, 0.46, 2.1), (x0 + 0.1, 0.38, 1.7)], 0.02, GREY, tb,
               sides=3)
    # helmet + searchlight face
    m.ell((0, 0.42, 3.08), (0.26, 0.26, 0.22), CHAR, 'head', seg=8, rings=4)
    m.ring((0, 0.42, 2.98), 0.29, 0.29, LGREY, 'head', r=0.03, n=10, sides=4)
    m.ell((0, 0.65, 3.0), (0.18, 0.06, 0.15), AMBER, 'eyes', seg=12, rings=3, glow=1.0, eye=1.0)
    for k in range(10):
        a = 2 * math.pi * k / 10 + 0.2
        b = Vector((0.17 * math.cos(a), 0.69, 3.0 + 0.14 * math.sin(a)))
        L = 0.1 + 0.08 * abs(hrand(k, 2))
        m.spike(b, b + Vector((L * math.cos(a), 0.02, L * math.sin(a))), 0.024, AMBER2, 'eyes', sides=3, glow=1.0)
    for k in range(3):  # cracked helmet leaking light
        a = -0.6 + k * 0.6
        m.tube([(0.1 * math.sin(a), 0.5, 3.27), (0.18 * math.sin(a), 0.58, 3.18), (0.2 * math.sin(a) + 0.03, 0.62, 3.12)],
               0.016, AMBER2, 'head', sides=3, glow=1.0)
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.ell((s * 0.66, 0.2, 2.62), 0.18, CHAR, 'upperarm' + sd, seg=6, rings=4)
        m.tube([(s * 0.68, 0.2, 2.6), (s * 0.8, 0.28, 1.75)], [0.16, 0.13], INK, 'upperarm' + sd, sides=6)
        m.tube([(s * 0.8, 0.28, 1.75), (s * 0.84, 0.38, 1.02)], [0.13, 0.11], INK, 'forearm' + sd, sides=6)
        m.ell((s * 0.86, 0.4, 0.9), (0.15, 0.14, 0.16), CHAR, 'hand' + sd, seg=6, rings=4)
        m.tube([(s * 0.3, 0, 1.4), (s * 0.32, 0.06, 0.74)], [0.17, 0.14], INK, 'thigh' + sd, sides=6)
        m.tube([(s * 0.32, 0.06, 0.74), (s * 0.33, 0.02, 0.14)], [0.14, 0.12], INK, 'shin' + sd, sides=6)
        m.box((s * 0.33, 0.1, 0.07), (0.26, 0.44, 0.14), CHAR, 'shin' + sd)
    # chain: hangs from the right fist, then drags behind along the floor (12 links)
    path = [Vector((0.87, 0.44, 0.78)), Vector((0.91, 0.46, 0.08)), Vector((0.84, -0.2, 0.05)),
            Vector((0.66, -1.2, 0.05))]
    pts = []
    for a, b in zip(path[:-1], path[1:]):
        n = max(1, int((b - a).length / 0.15))
        for i in range(n):
            pts.append(a.lerp(b, i / n))
    pts = pts[:12]
    for i, p in enumerate(pts):
        nxt = pts[i + 1] if i + 1 < len(pts) else p + (p - pts[i - 1])
        m.link(p, nxt - p, (math.pi / 2) * (i % 2), LGREY, 'chain_a' if p.z > 0.15 else 'chain_b',
               size=(0.085, 0.05), r=0.026, n=6, sides=3)

    def idle(u):
        p = biped_idle(u, breathe=2.5, sway=1.0, dur=1600, head_jit=0.5)
        p.l('chest', z=0.02 * cyc(u))
        p.rm('upperarm', y=-3 * cyc(u))
        p.r('chain_a', x=4 * cyc(u, 1, 0.1))
        return p

    def walk(u, stride=18, lean=-6, bob=0.05, k=30):
        p = biped_walk(u, stride=stride, knee=k, arm=10, bob=bob, roll=1.6, lean=lean)
        p.r('chain_a', x=-6 + 6 * cyc(u, 1, 0.2))
        p.r('chain_b', z=4 * cyc(u, 1, 0.35))
        return p

    def tell(u):  # x0.92 height, x1.1 width, light turned on you
        e = sm(u / 0.8)
        p = Pose()
        p.l('hips', z=-0.24 * e)
        p.rm('thigh', x=26 * e, y=-6 * e)
        p.rm('shin', x=-45 * e)
        p.r('spine', x=-6 * e)
        p.r('chest', x=-6 * e)
        p.r('head', x=10 * e)
        p.rm('upperarm', y=-26 * e, x=14 * e)
        p.rm('forearm', x=-18 * e)
        p.r('chain_a', x=-20 * e)
        return p

    def strike(u):  # right haymaker with the chain fist
        e = lunge(u)
        p = Pose()
        p.l('hips', y=0.45 * e)
        p.r('spine', x=-18 * e, z=12 * e)
        p.r('upperarm_R', x=105 * e, z=25 * e)
        p.r('forearm_R', x=-10 * e)
        p.r('upperarm_L', x=-20 * e, y=15 * e)
        p.r('thigh_R', x=20 * e)
        p.r('chain_a', x=-60 * e)
        return p

    def roar(u):
        e = sm(u / 0.25) * (1 - sm((u - 0.8) / 0.2))
        p = Pose()
        p.r('chest', x=18 * e).r('neck', x=14 * e).r('head', x=18 * e)
        p.rm('upperarm', y=-48 * e, x=-14 * e)
        p.rm('forearm', y=-20 * e)
        f = 1 if int(u * 36) % 2 else -1
        p.r('chest', y=1.5 * f * e)
        p.r('chain_a', x=10 * e)
        return p

    def chain(u):
        p = Pose()
        p.r('chain_a', x=10 * cyc(u), y=6 * cyc(u, 1, 0.25))
        p.r('chain_b', z=8 * cyc(u, 1, 0.1), x=-3 * cyc(u, 2))
        return p

    m.clip('idle', 1600, idle)
    m.clip('walk', 1200, lambda u: walk(u))
    m.clip('run', 700, lambda u: walk(u, stride=30, lean=-18, bob=0.07, k=55))
    m.clip('tell', 700, tell)
    m.clip('strike', 200, strike)
    m.clip('stagger', 450, lambda u: biped_stagger(u, amp=6))
    m.clip('roar', 1200, roar)
    m.clip('chain', 1500, chain)
    return m


# =================================================================== OCCUPANT
@monster('occupant')
def occupant():
    m = Model('occupant')
    biped_bones(m, 1.28, 1.95, 2.25, 2.35, shoulder=(0.2, 0, 2.12), elbow=(0.36, 0.02, 1.55),
                wrist=(0.52, 0.05, 1.0), hip=(0.1, 0, 1.26), knee=(0.11, 0.03, 0.64))
    m.bone('eye_L', (-0.04, 0.12, 2.48), 'head')
    m.bone('eye_R', (0.04, 0.12, 2.48), 'head')
    m.bones_m('fingers', (0.56, 0.08, 0.84), 'hand')

    def tb(p):
        return 'hips' if p.z < 1.45 else ('spine' if p.z < 1.8 else 'chest')

    m.loft([((0, 0, 1.18), 0.14, 0.1), ((0, 0, 1.5), 0.13, 0.09), ((0, 0, 1.85), 0.17, 0.1),
            ((0, 0, 2.1), 0.2, 0.1), ((0, 0.01, 2.22), 0.08, 0.07)], PALE, tb, sides=12)
    m.tube([(0, 0.01, 2.2), (0, 0.03, 2.33)], 0.04, PALE, 'neck', sides=5)
    m.ell((0, 0.03, 2.45), (0.11, 0.11, 0.17), PALE, 'head', seg=12, rings=7)
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.ell((s * 0.04, 0.125, 2.48), (0.024, 0.015, 0.032), INK, 'eye' + sd, seg=5, rings=2, eye=1.0)
    m.box((0, 0.135, 2.37), (0.05, 0.012, 0.012), INK, 'head')
    for s in (-1, 1):
        sd = '_R' if s > 0 else '_L'
        m.tube([(s * 0.19, 0, 2.12), (s * 0.28, 0.01, 1.84), (s * 0.36, 0.02, 1.55)], [0.042, 0.04, 0.035], PALE, 'upperarm' + sd, sides=6)
        m.ell((s * 0.36, 0.02, 1.55), 0.045, CHAR, 'forearm' + sd, seg=5, rings=3)
        m.tube([(s * 0.36, 0.02, 1.55), (s * 0.44, 0.035, 1.28), (s * 0.52, 0.05, 1.0)], [0.035, 0.033, 0.03], PALE, 'forearm' + sd, sides=6)
        m.ell((s * 0.54, 0.06, 0.9), (0.08, 0.05, 0.12), CHAR, 'hand' + sd, seg=6, rings=4)  # oversized glove
        for f in range(4):  # too many joints in the fingers
            x0 = s * (0.51 + f * 0.022)
            y0 = 0.03 + f * 0.022
            pts = [(x0, y0, 0.8)]
            for j in range(1, 5):
                pts.append((x0 + s * 0.012 * (j % 2), y0 + 0.018 * ((j + 1) % 2), 0.8 - j * 0.075))
            m.tube(pts, [0.02, 0.018, 0.016, 0.013, 0.006], CHAR, 'fingers' + sd, sides=3)
        m.tube([(s * 0.1, 0, 1.24), (s * 0.11, 0.03, 0.64)], [0.055, 0.045], PALE, 'thigh' + sd, sides=6)
        m.ell((s * 0.11, 0.03, 0.64), 0.05, CHAR, 'shin' + sd, seg=5, rings=3)
        m.tube([(s * 0.11, 0.03, 0.64), (s * 0.12, 0.0, 0.06)], [0.045, 0.034], PALE, 'shin' + sd, sides=6)
        m.box((s * 0.12, 0.06, 0.03), (0.08, 0.2, 0.06), CHAR, 'shin' + sd)

    def folded(b=0.0):
        """Bowed 1.6 m bundle: knees at the chest, arms crossed, head tipped. b = breathe frame."""
        p = Pose()
        p.l('hips', z=-0.72 + 0.015 * b, y=-0.14)
        p.rm('thigh', x=92, y=4)
        p.rm('shin', x=-112)
        p.r('spine', x=-34 - 3 * b)
        p.r('chest', x=-16)
        p.r('neck', x=-16)
        p.r('head', x=-18, y=26 + 8 * b, z=6)
        p.rm('upperarm', x=55, y=38)
        p.rm('forearm', y=70, x=20)
        p.rm('fingers', x=-40)
        return p

    def reach():
        p = Pose()
        p.l('hips', y=0.7, z=0.12)
        p.r('spine', x=-26)
        p.r('chest', x=-8)
        p.r('head', x=10)
        p.rm('upperarm', x=92, y=-8)
        p.rm('forearm', x=6)
        p.rm('fingers', x=20, y=-10)
        p.rm('thigh', x=-10)
        p.r('thigh_R', x=30)
        p.r('shin_R', x=-20)
        return p

    def fold_clip(u):  # two-frame breathe at 2 Hz
        return folded(1.0 if 0.25 <= u < 0.75 else 0.0)

    def jolt(u):  # fold -> snap (0-80 ms) -> hit-stop (80-200 ms) -> reach (200-350 ms)
        t = u * 350
        F, R = folded(), reach()
        L = mix(F, R, 0.55)
        L.l('hips', z=0.05)
        if t < 80:
            return mix(F, L, sm(t / 80))
        if t < 200:
            return L
        return mix(L, R, sm((t - 200) / 120))

    def retreat(u):  # holds frames 2, 1, 0 every 300 ms while sinking 0.5 m
        t = u * 1400
        F = folded()
        L = mix(F, reach(), 0.55)
        p = L if t < 300 else (folded(1.0) if t < 600 else F)
        p = Pose(p) if not isinstance(p, Pose) else p
        q = Pose()
        q.add(p)
        q.l('root', z=-0.5 * sm(u))
        return q

    def idle(u):
        return biped_idle(u, breathe=1.5, sway=1.0, dur=1600, head_jit=0.6)

    m.clip('idle', 1600, idle)
    m.clip('folded', 1000, fold_clip)
    m.clip('jolt', 350, jolt)
    m.clip('retreat', 1400, retreat)
    m.clip('stagger', 400, lambda u: biped_stagger(u, amp=7))
    m.clip('emerge', 900, lambda u: biped_emerge(u, height=2.6))
    return m
