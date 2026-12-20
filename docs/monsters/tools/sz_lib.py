"""STRATUM ZERO monster pipeline: shared builder, rig, clip baking and export.

Runs inside Blender (5.x). Coordinates are Blender's: +Z up, monsters FACE +Y
(the glTF exporter turns Blender +Y into glTF -Z, which is the engine's forward).
Right-side parts (_R) sit at +X, left (_L) at -X.

Rotation cheat sheet for Pose.r(bone, x, y, z) (degrees, world axes):
  +X  : an upward chain leans BACK; a hanging limb swings FORWARD; a forward part lifts UP
  +Y  : top of an upward bone tilts to +X (monster's right)
  +Z  : yaw, front turns toward -X
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix, Euler

FPS = 30


def hexlin(h, a=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (a,)


INK = hexlin('#0b0b0d')
CHAR = hexlin('#242427')
GREY = hexlin('#58585e')
LGREY = hexlin('#8d8d92')
CHALK = hexlin('#ece9dd')
WHITE = hexlin('#ffffff')
BLACK = hexlin('#000000')
PALE = hexlin('#e8e6dd')
AMBER = hexlin('#fffbe8')
AMBER2 = hexlin('#ffd070')


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.render.fps_base = 1.0


# ----------------------------------------------------------------- helpers
def sm(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def hrand(i, seed=0.0):
    """Deterministic noise in [-1, 1]."""
    v = math.sin(i * 12.9898 + seed * 78.233) * 43758.5453
    return (v - math.floor(v)) * 2 - 1


def step(u, dur_ms, fps):
    """Index of the stepped 'ink' frame (fps) at clip time u."""
    return int(u * dur_ms / 1000.0 * fps)


def lunge(u, peak=0.4):
    """Strike envelope: 0 -> 1 at peak (80 of 200 ms) -> 0."""
    return sm(u / peak) if u < peak else 1 - sm((u - peak) / (1 - peak))


def decay_shake(u, cycles=3.0):
    return math.sin(u * math.pi * 2 * cycles) * (1 - u) ** 1.3


def cyc(u, k=1.0, ph=0.0):
    return math.sin((u * k + ph) * math.pi * 2)


class Pose(dict):
    """bone -> [rx, ry, rz (deg, world axes), lx, ly, lz (m, world axes, unscaled)]."""

    def _v(self, b):
        return self.setdefault(b, [0.0] * 6)

    def r(self, b, x=0.0, y=0.0, z=0.0):
        v = self._v(b); v[0] += x; v[1] += y; v[2] += z
        return self

    def l(self, b, x=0.0, y=0.0, z=0.0):
        v = self._v(b); v[3] += x; v[4] += y; v[5] += z
        return self

    def rm(self, base, x=0.0, y=0.0, z=0.0):
        """Mirrored rotation: given for the _R (+X) side."""
        self.r(base + '_R', x, y, z)
        self.r(base + '_L', x, -y, -z)
        return self

    def lm(self, base, x=0.0, y=0.0, z=0.0):
        self.l(base + '_R', x, y, z)
        self.l(base + '_L', -x, y, z)
        return self

    def add(self, other, w=1.0):
        for b, v in other.items():
            t = self._v(b)
            for i in range(6):
                t[i] += v[i] * w
        return self


def mix(a, b, t):
    out = Pose()
    out.add(a, 1 - t)
    out.add(b, t)
    return out


# ----------------------------------------------------------------- model
class Model:
    ATTRS = {'ember': '_EMBER', 'eye': '_EYE', 'glow': '_GLOW'}

    def __init__(self, mid, S=1.0):
        self.id = mid
        self.S = S
        self.bm = bmesh.new()
        L = self.bm.verts.layers
        self.lc = L.float_color.new('Col')
        self.ld = L.deform.verify()
        self.la = {k: L.float.new(v) for k, v in self.ATTRS.items()}
        self.bones = []
        self.bix = {}
        self.clips = []
        self.bone('root', (0, 0, 0))

    # skeleton
    def bone(self, name, head, parent='root'):
        if name == 'root':
            parent = None
        assert name not in self.bix, name
        self.bix[name] = len(self.bones)
        self.bones.append((name, Vector(head) * self.S, parent))

    def bones_m(self, base, head, parent='root'):
        """Mirrored pair: head given for _R (+X)."""
        x, y, z = head
        mirrored = parent + '_R' in self.bix
        pr = parent + '_R' if mirrored else parent
        pl = parent + '_L' if mirrored else parent
        self.bone(base + '_R', (x, y, z), pr)
        self.bone(base + '_L', (-x, y, z), pl)

    # vertices
    def _V(self, p, col, bone, a):
        p = Vector(p)
        b = bone(p) if callable(bone) else bone
        v = self.bm.verts.new(p * self.S)
        v[self.lc] = col
        v[self.ld][self.bix[b]] = 1.0
        for k, val in a.items():
            v[self.la[k]] = val
        return v

    def _F(self, vs):
        try:
            return self.bm.faces.new(vs)
        except ValueError:
            return None

    # primitives (all inputs unscaled metres)
    def ell(self, c, r, col, bone, seg=8, rings=4, rot=None, **a):
        c = Vector(c)
        R = Euler([math.radians(d) for d in rot]).to_matrix() if rot else Matrix.Identity(3)
        if not isinstance(r, (tuple, list)):
            r = (r, r, r)
        top = self._V(c + R @ Vector((0, 0, r[2])), col, bone, a)
        bot = self._V(c + R @ Vector((0, 0, -r[2])), col, bone, a)
        ringv = []
        for i in range(1, rings):
            ph = math.pi * i / rings
            row = []
            for j in range(seg):
                th = 2 * math.pi * j / seg
                o = Vector((r[0] * math.sin(ph) * math.cos(th), r[1] * math.sin(ph) * math.sin(th), r[2] * math.cos(ph)))
                row.append(self._V(c + R @ o, col, bone, a))
            ringv.append(row)
        for j in range(seg):
            k = (j + 1) % seg
            self._F([top, ringv[0][j], ringv[0][k]])
            self._F([bot, ringv[-1][k], ringv[-1][j]])
            for i in range(len(ringv) - 1):
                self._F([ringv[i][j], ringv[i + 1][j], ringv[i + 1][k], ringv[i][k]])

    def box(self, c, size, col, bone, rot=None, **a):
        c = Vector(c)
        R = Euler([math.radians(d) for d in rot]).to_matrix() if rot else Matrix.Identity(3)
        hx, hy, hz = (s / 2 for s in size)
        vs = [self._V(c + R @ Vector((sx * hx, sy * hy, sz * hz)), col, bone, a)
              for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            self._F([vs[i] for i in f])

    def tube(self, pts, r, col, bone, sides=5, caps=True, closed=False, **a):
        pts = [Vector(p) for p in pts]
        n = len(pts)
        rs = r if isinstance(r, (list, tuple)) else [r] * n
        bs = bone if isinstance(bone, (list, tuple)) else [bone] * n
        tans = []
        for i in range(n):
            if closed:
                t = pts[(i + 1) % n] - pts[i - 1]
            elif i == 0:
                t = pts[1] - pts[0]
            elif i == n - 1:
                t = pts[-1] - pts[-2]
            else:
                t = pts[i + 1] - pts[i - 1]
            tans.append(t.normalized())
        up = Vector((0, 0, 1)) if abs(tans[0].z) < 0.9 else Vector((1, 0, 0))
        nrm = (up - tans[0] * up.dot(tans[0])).normalized()
        rings = []
        for i in range(n):
            t = tans[i]
            nrm = (nrm - t * nrm.dot(t))
            if nrm.length < 1e-6:
                nrm = t.orthogonal()
            nrm.normalize()
            bn = t.cross(nrm)
            row = []
            for j in range(sides):
                th = 2 * math.pi * j / sides
                o = (nrm * math.cos(th) + bn * math.sin(th)) * rs[i]
                row.append(self._V(pts[i] + o, col, bs[i], a))
            rings.append(row)
        segs = n if closed else n - 1
        for i in range(segs):
            A, B = rings[i], rings[(i + 1) % n]
            for j in range(sides):
                k = (j + 1) % sides
                self._F([A[j], A[k], B[k], B[j]])
        if caps and not closed:
            self._F(list(reversed(rings[0])))
            self._F(rings[-1])

    def loft(self, sections, col, bone, sides=8, zfn=None, caps=True, phase=0.0, **a):
        """sections: [((cx,cy,cz), rx, ry)] ellipses in the XY plane, bottom to top."""
        rows = []
        for i, (c, rx, ry) in enumerate(sections):
            c = Vector(c)
            row = []
            for j in range(sides):
                th = 2 * math.pi * j / sides + phase
                p = c + Vector((rx * math.cos(th), ry * math.sin(th), zfn(i, j) if zfn else 0.0))
                row.append(self._V(p, col, bone, a))
            rows.append(row)
        for i in range(len(rows) - 1):
            A, B = rows[i], rows[i + 1]
            for j in range(sides):
                k = (j + 1) % sides
                self._F([A[j], A[k], B[k], B[j]])
        if caps:
            self._F(list(reversed(rows[0])))
            self._F(rows[-1])

    def link(self, c, tangent, roll, col, bone, size=(0.09, 0.05), r=0.03, n=6, sides=3, **a):
        """One chain link: a closed loop whose long axis follows `tangent`."""
        c, t = Vector(c), Vector(tangent).normalized()
        side = t.orthogonal().normalized()
        side = side * math.cos(roll) + t.cross(side) * math.sin(roll)
        pts = [c + t * (size[0] * math.cos(2 * math.pi * i / n)) + side * (size[1] * math.sin(2 * math.pi * i / n))
               for i in range(n)]
        self.tube(pts, r, col, bone, sides=sides, closed=True, **a)

    def spike(self, base, tip, r, col, bone, sides=3, **a):
        base, tip = Vector(base), Vector(tip)
        t = (tip - base).normalized()
        nrm = t.orthogonal().normalized()
        bn = t.cross(nrm)
        ring = [self._V(base + (nrm * math.cos(2 * math.pi * j / sides) + bn * math.sin(2 * math.pi * j / sides)) * r,
                        col, bone, a) for j in range(sides)]
        tv = self._V(tip, col, bone, a)
        for j in range(sides):
            self._F([ring[j], ring[(j + 1) % sides], tv])
        self._F(list(reversed(ring)))

    def ring(self, c, rx, ry, col, bone, r=0.03, n=10, sides=4, axis='z', wob=0.0, seed=0.0, **a):
        """Closed elliptical wire loop around axis through c."""
        c = Vector(c)
        pts = []
        for i in range(n):
            th = 2 * math.pi * i / n
            w = 1 + wob * hrand(i, seed)
            if axis == 'z':
                o = Vector((rx * math.cos(th) * w, ry * math.sin(th) * w, 0))
            elif axis == 'y':
                o = Vector((rx * math.cos(th) * w, 0, ry * math.sin(th) * w))
            else:
                o = Vector((0, rx * math.cos(th) * w, ry * math.sin(th) * w))
            pts.append(c + o)
        self.tube(pts, r, col, bone, sides=sides, closed=True, **a)

    def stroke(self, p0, p1, w, col, bone, normal=(0, 1, 0), **a):
        """Flat quad stroke facing `normal` (single sided)."""
        p0, p1, nv = Vector(p0), Vector(p1), Vector(normal).normalized()
        d = (p1 - p0).normalized()
        s = d.cross(nv).normalized() * (w / 2)
        vs = [self._V(p, col, bone, a) for p in (p0 - s, p1 - s, p1 + s, p0 + s)]
        f = self._F(vs)
        if f is not None:
            f.normal_update()
            if f.normal.dot(nv) < 0:
                f.normal_flip()

    def clip(self, name, ms, fn):
        self.clips.append((name, ms, fn))

    # ------------------------------------------------------------- build
    def build(self, recalc=True):
        bm = self.bm
        if recalc:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        me = bpy.data.meshes.new(self.id + '_mesh')
        bm.to_mesh(me)
        bm.free()
        ca = me.color_attributes['Col']
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        for p in me.polygons:
            p.use_smooth = False

        arm = bpy.data.armatures.new(self.id + '_skeleton')
        ao = bpy.data.objects.new('monster_' + self.id, arm)
        bpy.context.scene.collection.objects.link(ao)
        bpy.context.view_layer.objects.active = ao
        ao.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        eb = {}
        for name, head, parent in self.bones:
            b = arm.edit_bones.new(name)
            b.head = head
            b.tail = head + Vector((0, 0, 0.1 * self.S))
            b.roll = 0
            if parent:
                b.parent = eb[parent]
                b.use_connect = False
            eb[name] = b
        bpy.ops.object.mode_set(mode='OBJECT')

        mo = bpy.data.objects.new(self.id + '_mesh', me)
        bpy.context.scene.collection.objects.link(mo)
        # not parented to the armature: glTF wants skinned mesh nodes at the scene root
        for name, _, _ in self.bones:
            mo.vertex_groups.new(name=name)
        mod = mo.modifiers.new('Armature', 'ARMATURE')
        mod.object = ao
        me.materials.append(make_material('monster_' + self.id))
        self.ao, self.mo = ao, mo
        self.tris = len(me.polygons)

        rest = {b.name: b.matrix_local.to_3x3() for b in arm.bones}
        ao.animation_data_create()
        for pb in ao.pose.bones:
            pb.rotation_mode = 'QUATERNION'
        for name, ms, fn in self.clips:
            bake_clip(ao, name, ms, fn, rest, self.S)
        ao.animation_data.action = None
        for pb in ao.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        return ao


def build_static(name, parts):
    """Bone-less build (whisperer): parts = [(node_name, Model)], one shared material."""
    mat = make_material(name)
    tris = 0
    for node, m in parts:
        bm = m.bm
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        me = bpy.data.meshes.new(node)
        bm.to_mesh(me)
        bm.free()
        # drop deform weights: these meshes are not skinned
        me.color_attributes.active_color = me.color_attributes['Col']
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        me.materials.append(mat)
        o = bpy.data.objects.new(node, me)
        bpy.context.scene.collection.objects.link(o)
        tris += len(me.polygons)
    return tris


def make_material(name):
    mat = bpy.data.materials.new(name + '_mat')
    try:
        mat.use_nodes = True
    except Exception:
        pass
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 1.0
    bsdf.inputs['Metallic'].default_value = 0.0
    mat.use_backface_culling = True
    return mat


def bake_clip(ao, name, ms, fn, rest, S):
    N = max(0, int(ms * FPS / 1000.0 + 0.5))
    act = bpy.data.actions.new(name)
    act.use_fake_user = False
    ao.animation_data.action = act
    prev = {}
    for f in range(N + 1):
        u = f / N if N else 0.0
        P = fn(u)
        for pb in ao.pose.bones:
            v = P.get(pb.name, (0, 0, 0, 0, 0, 0))
            R = rest[pb.name]
            Ri = R.inverted()
            E = Euler([math.radians(x) for x in v[:3]], 'XYZ').to_matrix()
            q = (Ri @ E @ R).to_quaternion()
            if pb.name in prev and q.dot(prev[pb.name]) < 0:
                q.negate()
            prev[pb.name] = q
            pb.rotation_quaternion = q
            pb.location = Ri @ (Vector(v[3:]) * S)
            pb.keyframe_insert('rotation_quaternion', frame=f)
            pb.keyframe_insert('location', frame=f)
    act.use_frame_range = True
    act.frame_start = 0
    act.frame_end = max(N, 0)
    return act


def export_glb(path):
    kw = dict(filepath=path, export_format='GLB', export_yup=True, export_apply=False,
              export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
              export_frame_step=1, export_skins=True, export_all_influences=False, export_def_bones=False,
              export_vertex_color='ACTIVE', export_attributes=True, export_normals=True,
              export_texcoords=False, export_tangents=False, export_materials='EXPORT',
              export_cameras=False, export_lights=False, export_extras=False,
              export_draco_mesh_compression_enable=False, export_anim_single_armature=True,
              export_reset_pose_bones=True)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    bad = [k for k in kw if k not in props and k != 'filepath']
    for k in bad:
        print('[export] dropping unknown option', k)
        kw.pop(k)
    bpy.ops.export_scene.gltf(**kw)
