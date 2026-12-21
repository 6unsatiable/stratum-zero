"""Render the brief's acceptance view for one .glb (re-imported, so it also proves the file loads).

blender -b --factory-startup -P tools/turntable.py -- <glb> <out_dir> [pose_clip:frac[:lift_m] ...]

640x360, camera at 3 m (eye height 1.6 m, level), 74 deg vertical FOV, one warm spot at the camera,
then 5 luminance bands + 4x4 Bayer ordered dither + timber_shafts ramp. Writes:
  turntable_<id>.gif  (12 yaw steps, then each pose held)
  turntable_<id>.png  (sheet: 8 yaw steps + poses)

With --motion the arguments are clip:loops[:yaw[:lift_m]] segments, played in order at real speed from a closer camera:
  motion_<id>.gif, and motion_<id>.png (every 6th frame, for review)
"""
import sys, os, math, struct
import bpy
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
glb, out_dir = os.path.abspath(argv[0]), os.path.abspath(argv[1])
motion = '--motion' in argv
poses = [a.split(':') for a in argv[2:] if a != '--motion']
mid = os.path.basename(glb)[8:-4]
os.makedirs(out_dir, exist_ok=True)
W, H = 640, 360
RAMP = np.array([[0x0a, 0x06, 0x04], [0x2e, 0x1c, 0x0e], [0x6b, 0x44, 0x22], [0xb0, 0x79, 0x3a], [0xf0, 0xcf, 0x8c]], np.uint8)
BAYER = (np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) + 0.5) / 16.0

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=glb)
tops = [o for o in sc.objects if o.parent is None]
arm = next((o for o in sc.objects if o.type == 'ARMATURE'), None)
# whisperer: three marks share the origin; spread them out for the preview only
marks = [o for o in sc.objects if o.name.startswith('mark_')]
for i, o in enumerate(sorted(marks, key=lambda o: o.name)):
    o.location.x += (i - 1) * 0.6

# ---- stage: floor + back wall in timber values, camera, headlamp
def plane(name, loc, rot, size, val):
    bpy.ops.mesh.primitive_plane_add(size=size, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    m = bpy.data.materials.new(name)
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (val, val * 0.8, val * 0.6, 1)
    bsdf.inputs['Roughness'].default_value = 1.0
    o.data.materials.append(m)
    return o

plane('floor', (0, 0, 0), (0, 0, 0), 30, 0.10)
plane('wall', (0, -2.2, 3), (math.radians(90), 0, 0), 30, 0.07)
cam_d = bpy.data.cameras.new('cam')
cam_d.sensor_fit = 'VERTICAL'
cam_d.angle_y = math.radians(74)
cam = bpy.data.objects.new('cam', cam_d)
sc.collection.objects.link(cam)
cam.location = (0, 3.0, 1.6)
cam.rotation_euler = (math.radians(90), 0, math.radians(180))
sc.camera = cam
ld = bpy.data.lights.new('headlamp', 'SPOT')
ld.energy = 900
ld.color = (1.0, 0.82, 0.6)
ld.spot_size = math.radians(110)
ld.spot_blend = 0.6
ld.shadow_soft_size = 0.05
lamp = bpy.data.objects.new('headlamp', ld)
sc.collection.objects.link(lamp)
lamp.location = (0.15, 3.0, 1.75)
lamp.rotation_euler = cam.rotation_euler
w = bpy.data.worlds.new('w')
w.color = (0.004, 0.003, 0.002)
sc.world = w

r = sc.render
for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'CYCLES'):
    try:
        r.engine = eng
        break
    except TypeError:
        continue
if r.engine == 'CYCLES':
    sc.cycles.samples = 16
r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, 100
r.image_settings.file_format = 'PNG'
sc.view_settings.view_transform = 'Standard'
tmp = os.path.join(out_dir, '_tmp_%s.png' % mid)


def set_pose(clip, frac):
    if not arm:
        return
    ad = arm.animation_data or arm.animation_data_create()
    for t in list(ad.nla_tracks):
        ad.nla_tracks.remove(t)
    act = next((a for a in bpy.data.actions if a.name == clip or a.name.startswith(clip + '_')), None)
    if act is None:
        print('[turntable] no clip', clip, [a.name for a in bpy.data.actions])
        return
    ad.action = act
    try:
        if ad.action_slot is None and len(act.slots):
            ad.action_slot = act.slots[0]
    except AttributeError:
        pass
    f0, f1 = act.frame_range
    sc.frame_set(int(round(f0 + (f1 - f0) * frac)))


def rest_pose():
    if arm and arm.animation_data:
        arm.animation_data.action = None
        for t in list(arm.animation_data.nla_tracks):
            arm.animation_data.nla_tracks.remove(t)
        for pb in arm.pose.bones:
            pb.location = (0, 0, 0)
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.rotation_euler = (0, 0, 0)
            pb.scale = (1, 1, 1)
    sc.frame_set(0)


def shoot(yaw_deg):
    for o in tops:
        o.rotation_mode = 'QUATERNION'
        base = o.get('_q0')
        if base is None:
            o['_q0'] = list(o.rotation_quaternion)
            base = o['_q0']
        from mathutils import Quaternion
        o.rotation_quaternion = Quaternion((0, 0, 1), math.radians(yaw_deg)) @ Quaternion(base)
    r.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp, check_existing=False)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)[::-1, :, :3]
    bpy.data.images.remove(img)
    lum = 0.2126 * px[..., 0] + 0.7152 * px[..., 1] + 0.0722 * px[..., 2]
    th = np.tile(BAYER, (H // 4 + 1, W // 4 + 1))[:H, :W]
    idx = np.clip(np.floor(lum * 4 + th), 0, 4).astype(np.uint8)
    return idx


def label(idx, text):
    return idx  # labels go in the sheet filename order; keep pixels clean


def lzw(idx):
    """Standard GIF LZW, 4-bit symbols."""
    out, acc, nb = bytearray(), 0, 0
    tab, nxt, size = {}, 10, 4
    acc, nb = 8, size
    it = iter(idx.reshape(-1).tolist())
    cur = next(it)
    for c in it:
        k = (cur << 4) | c
        v = tab.get(k)
        if v is not None:
            cur = v
            continue
        acc |= cur << nb
        nb += size
        while nb >= 8:
            out.append(acc & 255)
            acc >>= 8
            nb -= 8
        tab[k] = nxt
        if nxt == (1 << size) and size < 12:
            size += 1
        nxt += 1
        if nxt > 4095:
            acc |= 8 << nb
            nb += size
            tab, nxt, size = {}, 10, 4
        cur = c
    acc |= cur << nb
    nb += size
    nxt += 1
    if nxt > (1 << size) and size < 12:
        size += 1
    acc |= 9 << nb
    nb += size
    while nb > 0:
        out.append(acc & 255)
        acc >>= 8
        nb -= 8
    b = bytearray([3])
    for i in range(0, len(out), 255):
        b.append(len(out[i:i + 255]))
        b += out[i:i + 255]
    b.append(0)
    return bytes(b)


def play():
    global W, H
    W, H = 480, 360
    r.resolution_x, r.resolution_y = W, H
    sc.render.fps = 30
    cam_d.angle_y = math.radians(50)
    rest_pose()
    bpy.context.view_layer.update()
    top = max((o.matrix_world @ v.co).z for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() for v in o.data.vertices)
    k = max(1.0, top / 2.65)  # stand further back from the big ones
    cam.location = (0, 3.4 * k, 1.3 * k)
    lamp.location = (0.15, 3.4 * k, 1.3 * k + 0.45)
    ld.energy = 1500 * k * k
    out = []
    for clip, loops, *more in poses:
        yaw = float(more[0]) if more else 25.0
        lift = [float(v) for v in more[1].split('>')] if len(more) > 1 else [0.0]  # a>b = the entity falls from a to b
        rest_pose()
        set_pose(clip, 0.0)
        f0, f1 = arm.animation_data.action.frame_range
        n = int(round(f1 - f0))
        st = 1 if n < 20 else 2
        fr = []
        for f in range(0, n + 1, st):
            sc.frame_set(int(round(f0)) + f)
            dz = lift[0] + (lift[-1] - lift[0]) * (f / n) ** 2
            for o in tops:
                o.location.z += dz
            fr.append((shoot(yaw), 3 if st == 1 else 7))
            for o in tops:
                o.location.z -= dz
        for q in range(int(loops)):
            out += fr[:-1] if q < int(loops) - 1 else fr
        if clip in ('death', 'lens_break'):
            out[-1] = (out[-1][0], 90)
    pal = np.zeros((8, 3), np.uint8)
    pal[:5] = RAMP
    g = bytearray(b'GIF89a' + struct.pack('<HHBBB', W, H, 0xF2, 0, 0) + pal.tobytes())
    g += b'\x21\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00'
    prev = None
    for idx, delay in out:
        px = idx if prev is None else np.where(idx == prev, 7, idx).astype(np.uint8)  # 7 = unchanged
        prev = idx
        g += b'\x21\xf9\x04\x05' + struct.pack('<H', delay) + b'\x07\x00'
        g += b'\x2c' + struct.pack('<HHHHB', 0, 0, W, H, 0) + lzw(px)
    g += b'\x3b'
    open(os.path.join(out_dir, 'motion_%s.gif' % mid), 'wb').write(g)
    t = [f[0][::2, ::2] for f in out[::6]]
    cols = 8
    rows = -(-len(t) // cols)
    sh = np.zeros((rows * H // 2, cols * W // 2, 4), np.float32)
    for i, a in enumerate(t):
        y, x = divmod(i, cols)
        sh[y * H // 2:(y + 1) * H // 2, x * W // 2:(x + 1) * W // 2, :3] = RAMP[a] / 255.0
    sh[..., 3] = 1
    img = bpy.data.images.new('sheet', sh.shape[1], sh.shape[0], alpha=False)
    img.pixels[:] = sh[::-1].reshape(-1)
    img.filepath_raw = os.path.join(out_dir, 'motion_%s.png' % mid)
    img.file_format = 'PNG'
    img.save()
    os.remove(tmp)
    print('[turntable] motion %s frames=%d kb=%d' % (mid, len(out), len(g) // 1024))


if motion:
    play()
    sys.exit(0)

frames = []  # (idx, delay_cs)
for k in range(12):
    rest_pose()
    frames.append((shoot(k * 30), 25))
pose_frames = []
for clip, frac, *lift in poses:
    rest_pose()
    set_pose(clip, float(frac))
    dz = float(lift[0]) if lift else 0.0  # ceiling clips hang below the origin
    for o in tops:
        o.location.z += dz
    f = shoot(0)
    for o in tops:
        o.location.z -= dz
    pose_frames.append(f)
    frames.append((f, 100))
if os.path.exists(tmp):
    os.remove(tmp)


# ---- GIF (palette of 8, fixed 4-bit LZW codes with a clear every 6 literals)
def gif_frame_data(idx):
    flat = idx.reshape(-1).astype(np.uint8)
    n = flat.size
    per = 6
    groups = -(-n // per)
    pad = groups * per - n
    lit = np.concatenate([flat, np.zeros(0, np.uint8)])
    codes = []
    body = lit[: (n // per) * per].reshape(-1, per)
    seq = np.empty((body.shape[0], per + 1), np.uint8)
    seq[:, 0] = 8
    seq[:, 1:] = body
    codes = seq.reshape(-1)
    rest = lit[(n // per) * per:]
    tail = np.concatenate([[8], rest, [9]]).astype(np.uint8) if rest.size else np.array([8, 9], np.uint8)
    codes = np.concatenate([codes, tail])
    if codes.size % 2:
        codes = np.concatenate([codes, [0]]).astype(np.uint8)
    data = (codes[0::2] | (codes[1::2] << 4)).astype(np.uint8).tobytes()
    out = bytearray([3])
    for i in range(0, len(data), 255):
        ch = data[i:i + 255]
        out.append(len(ch))
        out += ch
    out.append(0)
    return bytes(out)


pal = np.zeros((8, 3), np.uint8)
pal[:5] = RAMP
g = bytearray(b'GIF89a' + struct.pack('<HHBBB', W, H, 0xF2, 0, 0) + pal.tobytes())
g += b'\x21\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00'
for idx, delay in frames:
    g += b'\x21\xf9\x04\x00' + struct.pack('<H', delay) + b'\x00\x00'
    g += b'\x2c' + struct.pack('<HHHHB', 0, 0, W, H, 0)
    g += gif_frame_data(idx)
g += b'\x3b'
open(os.path.join(out_dir, 'turntable_%s.gif' % mid), 'wb').write(g)

# ---- PNG sheet: 8 yaw steps (every 45 deg) + poses, 4 per row
tiles = [frames[i][0] for i in (0, 1, 2, 3, 6, 9, 10, 11)]  # 0,30,60,90,180,270,300,330 deg (front-weighted)
tiles += pose_frames
cols = 4
rows = -(-len(tiles) // cols)
sheet = np.zeros((rows * H, cols * W, 3), np.uint8)
for i, t in enumerate(tiles):
    rr, cc = divmod(i, cols)
    sheet[rr * H:(rr + 1) * H, cc * W:(cc + 1) * W] = RAMP[t]
img = bpy.data.images.new('sheet', cols * W, rows * H, alpha=False)
rgba = np.concatenate([sheet[::-1].astype(np.float32) / 255, np.ones((rows * H, cols * W, 1), np.float32)], axis=2)
img.pixels[:] = rgba.reshape(-1)
img.filepath_raw = os.path.join(out_dir, 'turntable_%s.png' % mid)
img.file_format = 'PNG'
img.save()
print('[turntable] %s engine=%s frames=%d poses=%s actions=%s' % (mid, r.engine, len(frames), poses,
      [a.name for a in bpy.data.actions]))
