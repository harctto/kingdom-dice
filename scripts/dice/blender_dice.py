"""ประกอบลูกเต๋า 15 แบบใน Blender จาก texture ของ gen_textures.py แล้วเรนเดอร์รูป + export GLB

ใช้ผ่าน Blender MCP (exec ไฟล์นี้แล้วเรียกฟังก์ชัน) หรือ CLI:
    blender -b -P scripts/dice/blender_dice.py -- <tex_dir> <render_dir> <glb_dir> [id,id,...]

ทิศหน้าของลูกเต๋า (ต้องตรงกับ rollDice ใน client/src/game/scene.ts หลังแปลงแกน glTF: Blender +Z → three +Y, -Y → +Z):
    +Z = 1, -Y = 2, +X = 3, -X = 4, +Y = 5, -Z = 6
texture เป็น atlas 3x2: แต้ม v อยู่คอลัมน์ (v-1)%3 แถว (v-1)//3 (แถว 0 อยู่บน)
"""
import math
import os
import sys

import bpy
from mathutils import Vector

DICE = ['golden', 'insurance', 'merchant', 'builder', 'key', 'tycoon', 'oracle', 'twin', 'loaded', 'shield', 'thief', 'frost', 'swap', 'blockade', 'trap']

# วัสดุเพิ่มเติมต่อแบบ: emission = ความแรงแสงจาก _emit, coat = เคลือบเงา, trans = ความใส
MAT = {
    'golden': {'emission': 1.6, 'coat': 0.2},
    'insurance': {'emission': 0.0, 'coat': 0.7},
    'merchant': {'emission': 0.0, 'coat': 0.0},
    'builder': {'emission': 0.0, 'coat': 0.25},
    'key': {'emission': 0.0, 'coat': 0.1},
    'tycoon': {'emission': 0.0, 'coat': 1.0},
    'oracle': {'emission': 1.4, 'coat': 0.9},
    'twin': {'emission': 2.0, 'coat': 0.6},
    'loaded': {'emission': 1.0, 'coat': 0.0},
    'shield': {'emission': 1.5, 'coat': 0.7},
    'thief': {'emission': 1.6, 'coat': 0.5},
    'frost': {'emission': 1.2, 'coat': 0.8, 'trans': 0.45},
    'swap': {'emission': 1.4, 'coat': 0.7},
    'blockade': {'emission': 0.0, 'coat': 0.15},
    'trap': {'emission': 1.2, 'coat': 0.05},
}

# axis, sign → (แต้ม, ฟังก์ชันพิกัดบนหน้า u ขวา v ขึ้น เมื่อมองจากด้านนอก)
FACES = {
    (2, 1): (1, lambda p: (p.x, p.y)),
    (1, -1): (2, lambda p: (p.x, p.z)),
    (0, 1): (3, lambda p: (p.y, p.z)),
    (0, -1): (4, lambda p: (-p.y, p.z)),
    (1, 1): (5, lambda p: (-p.x, p.z)),
    (2, -1): (6, lambda p: (p.x, -p.y)),
}
SPACING = 1.7
BEVEL = 0.14


def reset_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.lights, bpy.data.cameras):
        for b in list(block):
            if b.users == 0:
                block.remove(b)


def setup_render():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'OPTIX'
        prefs.refresh_devices()
        for d in prefs.devices:
            d.use = d.type == 'OPTIX'
        sc.cycles.device = 'GPU'
    except Exception:
        sc.cycles.device = 'CPU'
    sc.cycles.samples = 160
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0.0
    w = bpy.data.worlds.get('DiceWorld') or bpy.data.worlds.new('DiceWorld')
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = (0.55, 0.5, 0.45, 1)
    bg.inputs['Strength'].default_value = 0.55
    sc.world = w


def make_rig():
    """กล้อง + ไฟ 3 ดวง ผูกกับ Empty 'DiceRig' (ย้าย rig ไปที่ลูกเต๋าที่จะเรนเดอร์)"""
    rig = bpy.data.objects.new('DiceRig', None)
    bpy.context.scene.collection.objects.link(rig)
    cam_data = bpy.data.cameras.new('DiceCam')
    cam_data.lens = 85
    cam = bpy.data.objects.new('DiceCam', cam_data)
    bpy.context.scene.collection.objects.link(cam)
    d = Vector((1.0, -1.0, 1.3)).normalized() * 5.0
    cam.location = d
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam.parent = rig
    bpy.context.scene.camera = cam

    def area(name, loc, power, size, color):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = power
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        lo.parent = rig

    area('Key', (-1.2, -3.2, 4.2), 300, 3.0, (1.0, 0.95, 0.88))
    area('Fill', (3.4, 0.8, 1.4), 120, 3.0, (0.85, 0.9, 1.0))
    area('Rim', (-0.6, 3.6, 0.9), 220, 2.0, (1.0, 0.92, 0.8))
    return rig


def build_mesh(name):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    ob = bpy.context.active_object
    ob.name = name
    mod = ob.modifiers.new('Bevel', 'BEVEL')
    mod.width = BEVEL
    mod.segments = 8
    mod.limit_method = 'NONE'
    mod.harden_normals = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.shade_smooth()
    me = ob.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])  # cube มี UV เดิมติดมา
    uv = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        n = poly.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        sign = 1 if n[axis] > 0 else -1
        value, fn = FACES[(axis, sign)]
        col, row = (value - 1) % 3, (value - 1) // 3
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co
            u, v = fn(p)
            uv.data[li].uv = ((col + 0.5 + u) / 3, 1 - (row + 0.5 - v) / 2)
    return ob


def load(path, color):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
    return img


def build_material(die, tex_dir):
    cfg = MAT[die]
    m = bpy.data.materials.new(f'Dice_{die}')
    m.use_nodes = True
    nt = m.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = nodes.get('Principled BSDF')

    def tex(kind, color, x, y):
        n = nodes.new('ShaderNodeTexImage')
        n.image = load(os.path.join(tex_dir, f'{die}_{kind}.png'), color)
        n.location = (x, y)
        n.interpolation = 'Linear'
        return n

    col = tex('color', True, -700, 400)
    rough = tex('rough', False, -700, 100)
    metal = tex('metal', False, -700, -150)
    nrm = tex('normal', False, -900, -400)
    emit = tex('emit', True, -700, -700)
    nmap = nodes.new('ShaderNodeNormalMap')
    nmap.location = (-450, -400)
    links.new(col.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(rough.outputs['Color'], bsdf.inputs['Roughness'])
    links.new(metal.outputs['Color'], bsdf.inputs['Metallic'])
    links.new(nrm.outputs['Color'], nmap.inputs['Color'])
    links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    if cfg['emission'] > 0:
        links.new(emit.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = cfg['emission']
    else:
        nodes.remove(emit)
    bsdf.inputs['Coat Weight'].default_value = cfg['coat']
    bsdf.inputs['Coat Roughness'].default_value = 0.06
    if cfg.get('trans'):
        bsdf.inputs['Transmission Weight'].default_value = cfg['trans']
        bsdf.inputs['IOR'].default_value = 1.31
    return m


def build_all(tex_dir, only=None):
    reset_scene()
    setup_render()
    rig = make_rig()
    for i, die in enumerate(only or DICE):
        ob = build_mesh(f'Die_{die}')
        ob.data.materials.append(build_material(die, tex_dir))
        ob.location = ((i % 5) * SPACING, -(i // 5) * SPACING, 0)
    return rig


def render_one(die, path):
    rig = bpy.data.objects['DiceRig']
    target = bpy.data.objects[f'Die_{die}']
    for o in bpy.data.objects:
        if o.name.startswith('Die_'):
            o.hide_render = o is not target
    rig.location = target.location
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def render_all(out_dir, only=None):
    os.makedirs(out_dir, exist_ok=True)
    for die in only or DICE:
        render_one(die, os.path.join(out_dir, f'{die}.png'))
    for o in bpy.data.objects:
        if o.name.startswith('Die_'):
            o.hide_render = False


def export_all(out_dir, face_px=320, only=None):
    """GLB ต่อแบบ (วางที่จุดกำเนิด) + ย่อ texture เหลือ face_px ต่อหน้า + บีบเป็น WEBP"""
    os.makedirs(out_dir, exist_ok=True)
    for die in only or DICE:
        ob = bpy.data.objects[f'Die_{die}']
        keep = ob.location.copy()
        ob.location = (0, 0, 0)
        mat = ob.data.materials[0]
        scaled = []
        for n in mat.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image:
                cp = n.image.copy()
                cp.scale(face_px * 3, face_px * 2)
                scaled.append((n, n.image, cp))
                n.image = cp
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.export_scene.gltf(
            filepath=os.path.join(out_dir, f'{die}.glb'),
            export_format='GLB',
            use_selection=True,
            export_apply=True,
            export_image_format='WEBP',
            export_image_quality=82,
            export_cameras=False,
            export_lights=False,
            export_extras=False,
        )
        for n, orig, cp in scaled:
            n.image = orig
            bpy.data.images.remove(cp)
        ob.location = keep


if __name__ == '__main__' and '--' in sys.argv:
    args = sys.argv[sys.argv.index('--') + 1:]
    tex_dir, render_dir, glb_dir = args[:3]
    only = args[3].split(',') if len(args) > 3 else None  # สร้างเฉพาะบางแบบ
    build_all(tex_dir, only)
    render_all(render_dir, only)
    export_all(glb_dir, only=only)
