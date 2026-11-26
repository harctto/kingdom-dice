"""สร้าง texture ของลูกเต๋า 15 แบบ (atlas 3x2: ช่องที่ v = แต้ม v, คอลัมน์ (v-1)%3 แถว (v-1)//3)

ใช้ Python ระบบ (numpy + Pillow + opencv). ผลลัพธ์ต่อ id: <id>_color.png (sRGB), _rough.png, _metal.png,
_normal.png (OpenGL), _emit.png แล้ว scripts/dice/blender_dice.py เอาไปประกอบโมเดล + เรนเดอร์

    python scripts/dice/gen_textures.py <out_dir> [face_px] [id,id,...]
"""
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw

OUT = sys.argv[1]
F = int(sys.argv[2]) if len(sys.argv) > 2 else 512  # ขนาดต่อหน้า
SS = 4  # supersample ตอนวาดไอคอน
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


# ---------- noise ----------
def value_noise(cells: int, seed: int) -> np.ndarray:
    r = np.random.default_rng(seed).random((cells + 1, cells + 1)).astype(np.float32)
    return cv2.resize(r, (F, F), interpolation=cv2.INTER_CUBIC)


def fbm(base: int, octaves: int, seed: int) -> np.ndarray:
    out = np.zeros((F, F), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += amp * value_noise(base * 2**o, seed + o * 31)
        tot += amp
        amp *= 0.5
    return np.clip(out / tot, 0, 1)


def hexc(s: str) -> np.ndarray:
    s = s.lstrip('#')
    return np.array([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


def lerp(a, b, t):
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    if isinstance(t, np.ndarray) and t.ndim == 2 and (a.ndim in (1, 3) or b.ndim in (1, 3)):
        t = t[..., None]  # ผสมสี RGB ด้วยแผนที่ 2 มิติ
    return a + (b - a) * t


def sparkles(count: int, seed: int, size: float = 1.6) -> np.ndarray:
    r = np.random.default_rng(seed)
    m = np.zeros((F, F), np.float32)
    for _ in range(count):
        x, y = r.integers(4, F - 4, 2)
        m[y, x] = r.uniform(0.5, 1.0)
    return np.clip(cv2.GaussianBlur(m, (0, 0), size) * size * 6, 0, 1)


# ---------- ไอคอน (วาดใน canvas ขนาด F*SS, พิกัด 0..1) ----------
def canvas():
    im = Image.new('L', (F * SS, F * SS), 0)
    return im, ImageDraw.Draw(im)


def P(x, y):
    return (x * F * SS, y * F * SS)


def finish(im: Image.Image) -> np.ndarray:
    return np.asarray(im.resize((F, F), Image.LANCZOS), np.float32) / 255


def rot(im: Image.Image, deg: float) -> Image.Image:
    return im.rotate(deg, resample=Image.BICUBIC, center=(F * SS / 2, F * SS / 2))


def icon_key():
    im, d = canvas()
    W = F * SS
    d.ellipse([*P(0.16, 0.36), *P(0.44, 0.64)], fill=255)
    d.ellipse([*P(0.23, 0.43), *P(0.37, 0.57)], fill=0)
    d.rounded_rectangle([*P(0.42, 0.465), *P(0.84, 0.535)], radius=0.02 * W, fill=255)
    d.rectangle([*P(0.70, 0.52), *P(0.75, 0.64)], fill=255)
    d.rectangle([*P(0.78, 0.52), *P(0.84, 0.60)], fill=255)
    return finish(rot(im, 0))


def icon_hammer():
    im, d = canvas()
    W = F * SS
    d.rounded_rectangle([*P(0.455, 0.40), *P(0.545, 0.80)], radius=0.03 * W, fill=255)  # ด้าม
    d.rounded_rectangle([*P(0.32, 0.27), *P(0.64, 0.41)], radius=0.02 * W, fill=255)  # หัว
    d.polygon([P(0.64, 0.29), P(0.73, 0.24), P(0.72, 0.33), P(0.64, 0.39)], fill=255)  # ปลายแยก
    return finish(rot(im, -25))


def shield_poly(s=1.0):
    pts = [(0.5, 0.20), (0.74, 0.28), (0.74, 0.50)]
    for k in range(1, 13):
        a = k / 12
        pts.append((0.74 - 0.24 * a**0.8, 0.50 + 0.30 * math.sin(a * math.pi / 2)))
    pts += [(0.5 - (x - 0.5), y) for x, y in reversed(pts[1:-1])]
    pts.append((0.26, 0.28))
    return [P(0.5 + (x - 0.5) * s, 0.49 + (y - 0.49) * s) for x, y in pts]


def icon_shield():
    """คืน (fill, line): ตัวโล่ + เส้นขอบด้านใน"""
    im, d = canvas()
    d.polygon(shield_poly(1.0), fill=255)
    fill = finish(im)
    im2, d2 = canvas()
    d2.polygon(shield_poly(1.0), fill=255)
    d2.polygon(shield_poly(0.78), fill=0)
    d2.polygon(shield_poly(0.70), fill=255)
    return fill, finish(im2)


def icon_mask():
    im, d = canvas()
    d.ellipse([*P(0.18, 0.36), *P(0.54, 0.64)], fill=255)
    d.ellipse([*P(0.46, 0.36), *P(0.82, 0.64)], fill=255)
    d.polygon([P(0.18, 0.46), P(0.08, 0.40), P(0.10, 0.50), P(0.18, 0.52)], fill=255)
    d.polygon([P(0.82, 0.46), P(0.92, 0.40), P(0.90, 0.50), P(0.82, 0.52)], fill=255)
    d.ellipse([*P(0.26, 0.44), *P(0.42, 0.54)], fill=0)  # ตา
    d.ellipse([*P(0.58, 0.44), *P(0.74, 0.54)], fill=0)
    d.polygon([P(0.46, 0.64), P(0.5, 0.57), P(0.54, 0.64)], fill=0)  # ร่องจมูก
    return finish(im)


def icon_pouch():
    im, d = canvas()
    d.ellipse([*P(0.25, 0.40), *P(0.75, 0.84)], fill=255)
    d.polygon([P(0.40, 0.44), P(0.44, 0.32), P(0.56, 0.32), P(0.60, 0.44)], fill=255)
    d.polygon([P(0.34, 0.20), P(0.46, 0.33), P(0.54, 0.33), P(0.66, 0.20), P(0.58, 0.26), P(0.5, 0.22), P(0.42, 0.26)], fill=255)
    d.rectangle([*P(0.38, 0.34), *P(0.62, 0.37)], fill=0)  # เชือกมัด
    # เหรียญ ($) บนตัวถุง
    d.ellipse([*P(0.40, 0.52), *P(0.60, 0.72)], fill=0)
    d.ellipse([*P(0.43, 0.55), *P(0.57, 0.69)], fill=255)
    return finish(im)


def icon_swap():
    im, d = canvas()
    W = F * SS
    box = [*P(0.22, 0.22), *P(0.78, 0.78)]
    w = int(0.085 * W)
    d.arc(box, 200, 330, fill=255, width=w)
    d.arc(box, 20, 150, fill=255, width=w)

    def head(deg, flip):
        a = math.radians(deg)
        cx, cy = 0.5 + 0.28 * math.cos(a) - 0.0, 0.5 + 0.28 * math.sin(a)
        t = (-math.sin(a), math.cos(a))  # ทิศสัมผัส (เพิ่มมุม)
        if flip:
            t = (-t[0], -t[1])
        n = (math.cos(a), math.sin(a))
        L, B = 0.13, 0.11
        tip = (cx + t[0] * L, cy + t[1] * L)
        b1 = (cx + n[0] * B, cy + n[1] * B)
        b2 = (cx - n[0] * B, cy - n[1] * B)
        d.polygon([P(*tip), P(*b1), P(*b2)], fill=255)

    head(330, False)
    head(150, False)
    return finish(im)


def icon_barrier():
    """blockade: ไม้กั้นบนเสาสองต้น (คืน (ตัวไม้กั้น, แถบดำบนคาน) ให้ทาสีลายทางได้)"""
    im, d = canvas()
    W = F * SS
    d.rounded_rectangle([*P(0.22, 0.30), *P(0.30, 0.80)], radius=0.015 * W, fill=255)  # เสาซ้าย
    d.rounded_rectangle([*P(0.70, 0.30), *P(0.78, 0.80)], radius=0.015 * W, fill=255)  # เสาขวา
    d.rounded_rectangle([*P(0.14, 0.38), *P(0.86, 0.54)], radius=0.02 * W, fill=255)  # คาน
    d.rectangle([*P(0.17, 0.78), *P(0.35, 0.82)], fill=255)  # ฐาน
    d.rectangle([*P(0.65, 0.78), *P(0.83, 0.82)], fill=255)
    bar = finish(im)
    im2, d2 = canvas()
    for k in range(5):  # แถบเฉียงบนคาน
        x0 = 0.16 + k * 0.15
        d2.polygon([P(x0, 0.54), P(x0 + 0.07, 0.38), P(x0 + 0.13, 0.38), P(x0 + 0.06, 0.54)], fill=255)
    im3, d3 = canvas()
    d3.rounded_rectangle([*P(0.14, 0.38), *P(0.86, 0.54)], radius=0.02 * W, fill=255)
    stripe = finish(im2) * finish(im3)
    return bar, stripe


def icon_trap():
    """trap: กับดักเหล็กแบบขากรรไกรอ้า (ครึ่งวงบน/ล่าง + ฟัน + บานพับกลาง)"""
    im, d = canvas()
    W = F * SS
    w = int(0.05 * W)
    d.arc([*P(0.16, 0.20), *P(0.84, 0.62)], 180, 360, fill=255, width=w)  # ขากรรไกรบน
    d.arc([*P(0.16, 0.38), *P(0.84, 0.80)], 0, 180, fill=255, width=w)  # ขากรรไกรล่าง
    for k in range(1, 6):
        x = 0.16 + 0.68 * k / 6
        d.polygon([P(x - 0.035, 0.27 + 0.0 * k), P(x + 0.035, 0.27), P(x, 0.40)], fill=255)  # ฟันบนชี้ลง
        d.polygon([P(x - 0.035, 0.73), P(x + 0.035, 0.73), P(x, 0.60)], fill=255)  # ฟันล่างชี้ขึ้น
    d.rounded_rectangle([*P(0.10, 0.47), *P(0.90, 0.53)], radius=0.02 * W, fill=255)  # แกนบานพับ
    d.ellipse([*P(0.43, 0.44), *P(0.57, 0.56)], fill=255)  # แป้นเหยียบ
    d.ellipse([*P(0.47, 0.48), *P(0.53, 0.52)], fill=0)
    return finish(im)


def icon_umbrella():
    """insurance: ร่มกาง (หลังคาโค้ง 4 ลอน + ด้ามงอ)"""
    im, d = canvas()
    W = F * SS
    d.pieslice([*P(0.17, 0.22), *P(0.83, 0.74)], 180, 360, fill=255)  # หลังคาครึ่งวง
    for k in range(4):  # ลอนใต้หลังคา
        x0 = 0.17 + k * 0.165
        d.ellipse([*P(x0, 0.43), *P(x0 + 0.165, 0.53)], fill=0)
    d.rectangle([*P(0.17, 0.48), *P(0.83, 0.53)], fill=0)
    d.rounded_rectangle([*P(0.478, 0.18), *P(0.522, 0.24)], radius=0.01 * W, fill=255)  # ยอด
    d.rectangle([*P(0.478, 0.45), *P(0.522, 0.74)], fill=255)  # ก้าน
    d.arc([*P(0.36, 0.66), *P(0.522, 0.82)], 0, 180, fill=255, width=int(0.044 * W))  # ด้ามงอ
    return finish(im)


def icon_eye():
    """oracle: ดวงตา คืน (ตา, ม่านตา) แยกกันให้ม่านตาเรืองแสงได้"""
    im, d = canvas()
    W = F * SS
    top = [P(0.12 + 0.76 * k / 24, 0.5 - 0.22 * math.sin(math.pi * k / 24)) for k in range(25)]
    bot = [P(0.88 - 0.76 * k / 24, 0.5 + 0.22 * math.sin(math.pi * k / 24)) for k in range(25)]
    d.polygon(top + bot, fill=255)
    d.ellipse([*P(0.33, 0.33), *P(0.67, 0.67)], fill=0)  # ช่องม่านตา
    d.ellipse([*P(0.36, 0.36), *P(0.64, 0.64)], fill=255)  # วงแหวนรอบม่านตา
    d.ellipse([*P(0.40, 0.40), *P(0.60, 0.60)], fill=0)
    for k in range(7):  # รัศมีเหนือดวงตา
        a = math.radians(200 + k * 23.3)
        d.line([P(0.5 + 0.31 * math.cos(a), 0.42 + 0.31 * math.sin(a)), P(0.5 + 0.41 * math.cos(a), 0.42 + 0.41 * math.sin(a))], fill=255, width=int(0.03 * W))
    eye = finish(im)
    im2, d2 = canvas()
    d2.ellipse([*P(0.40, 0.40), *P(0.60, 0.60)], fill=255)
    d2.ellipse([*P(0.465, 0.465), *P(0.535, 0.535)], fill=0)  # รูม่านตา
    return eye, finish(im2)


# ---------- ผิว + แต้ม ----------
SPOTS = {
    1: [(0.5, 0.5)],
    2: [(0.27, 0.27), (0.73, 0.73)],
    3: [(0.27, 0.27), (0.5, 0.5), (0.73, 0.73)],
    4: [(0.27, 0.27), (0.73, 0.27), (0.27, 0.73), (0.73, 0.73)],
    5: [(0.27, 0.27), (0.73, 0.27), (0.5, 0.5), (0.27, 0.73), (0.73, 0.73)],
    6: [(0.27, 0.24), (0.73, 0.24), (0.27, 0.5), (0.73, 0.5), (0.27, 0.76), (0.73, 0.76)],
}
yy, xx = np.mgrid[0:F, 0:F].astype(np.float32) / F


def pips(n: int, r: float, big: float):
    """คืน (mask 0..1 แบบ anti-alias, height <=0 รูปจาน)"""
    m = np.zeros((F, F), np.float32)
    h = np.zeros((F, F), np.float32)
    for x, y in SPOTS[n]:
        rr = big if n == 1 else r
        d = np.sqrt((xx - x) ** 2 + (yy - y) ** 2)
        m = np.maximum(m, np.clip((rr - d) * F + 0.5, 0, 1))
        inside = np.clip(1 - (d / rr) ** 2, 0, 1)
        h = np.minimum(h, -np.sqrt(inside))
    return m, h


def engrave(mask: np.ndarray, depth: float = 0.55, soft: float = 1.6) -> np.ndarray:
    return -depth * cv2.GaussianBlur(mask, (0, 0), soft)


def normal_from_height(h: np.ndarray, strength: float) -> np.ndarray:
    gx = cv2.Sobel(h, cv2.CV_32F, 1, 0, ksize=3) / 8 * F * 0.02 * strength
    gy = cv2.Sobel(h, cv2.CV_32F, 0, 1, ksize=3) / 8 * F * 0.02 * strength
    n = np.dstack([-gx, gy, np.ones_like(h)])  # OpenGL: +y ขึ้น (แกน y ของรูปชี้ลง)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (n + 1) / 2


ICON_CACHE: dict = {}


def icon(name):
    if name not in ICON_CACHE:
        ICON_CACHE[name] = {'umbrella': icon_umbrella, 'eye': icon_eye, 'key': icon_key, 'hammer': icon_hammer, 'shield': icon_shield, 'mask': icon_mask, 'pouch': icon_pouch, 'swap': icon_swap, 'barrier': icon_barrier, 'trap': icon_trap}[name]()
    return ICON_CACHE[name]


def ridged(base, seed):
    n = fbm(base, 4, seed)
    return 1 - np.abs(n - 0.5) * 2


def face(die: str, v: int):
    """คืน dict ของ color/rough/metal/height/emit สำหรับหน้าแต้ม v"""
    s = v * 101 + sum(map(ord, die)) * 7
    pm, ph = pips(v, 0.094, 0.14)
    icon_m = None
    ink = None
    rough = np.full((F, F), 0.4, np.float32)
    metal = np.zeros((F, F), np.float32)
    emit = np.zeros((F, F, 3), np.float32)
    height = np.zeros((F, F), np.float32)
    pip_depth = 0.9

    if die == 'golden':
        n = fbm(6, 5, s)
        col = lerp(hexc('#e2a51e'), hexc('#ffe88c'), np.clip(n * 1.3 - 0.1, 0, 1))
        glit = sparkles(1600, s, 0.9)
        col = np.clip(col + glit[..., None] * 0.6, 0, 1)
        rough[:] = 0.22 - glit * 0.15
        metal[:] = 1
        emit += glit[..., None] * hexc('#ffe9a0') * 0.6
        pipc = hexc('#5c3a08')
    elif die == 'insurance':
        # งาช้างเคลือบเงา ลายเยื่อกระดาษสัญญาจาง ๆ + เส้นกรอบทองรอบหน้า, แต้มแดงเข้มแบบตราประทับ, หน้า 1 = ร่ม
        n = fbm(4, 5, s)
        fib = cv2.GaussianBlur(np.random.default_rng(s).random((F, F)).astype(np.float32), (0, 0), sigmaX=0.6, sigmaY=6)
        col = lerp(hexc('#e9dcbc'), hexc('#fbf4e2'), np.clip(n * 1.2 - 0.1, 0, 1))
        col = col * (0.96 + fib[..., None] * 0.06)
        edge = np.maximum(np.abs(xx - 0.5), np.abs(yy - 0.5))
        line = np.clip(1 - np.abs(edge - 0.43) * F / 3.0, 0, 1)
        col = lerp(col, hexc('#b8862a'), line * 0.9)
        metal = np.maximum(metal, line)
        rough[:] = 0.32 - line * 0.1
        height += line * 0.15
        pipc = hexc('#8a1c1c')
        if v == 1:
            icon_m, ink = icon('umbrella'), hexc('#a32020')
    elif die == 'oracle':
        # ม่วงคราม ลายเนบิวลา + ดาวระยิบ, แต้มทองโลหะ, หน้า 1 = ดวงตาทองม่านตาเรืองฟ้า
        n = fbm(3, 5, s)
        neb = fbm(5, 5, s + 11)
        col = lerp(hexc('#1c1142'), hexc('#3d2580'), n)
        col = lerp(col, hexc('#7a3fb8'), np.clip((neb - 0.55) * 3, 0, 1) * 0.6)
        col = lerp(col, hexc('#2a6aa8'), np.clip((0.42 - neb) * 3, 0, 1) * 0.45)
        st = sparkles(420, s, 0.7)
        col = np.clip(col + st[..., None] * 0.8, 0, 1)
        emit += st[..., None] * hexc('#fff3c8') * 0.9
        rough[:] = 0.16
        pipc = hexc('#e8c25a')
        pip_depth = 0.35
        if v == 1:
            eye, iris = icon('eye')
            icon_m, ink = eye, hexc('#f0cd6a')
            col = lerp(col, hexc('#6fe6ff'), iris)
            emit += iris[..., None] * hexc('#5fdcff') * 1.2
    elif die == 'merchant':
        n = fbm(5, 6, s)
        speck = (np.random.default_rng(s).random((F, F)) > 0.985).astype(np.float32)
        speck = cv2.GaussianBlur(speck, (0, 0), 0.7)
        col = lerp(hexc('#b8875a'), hexc('#e6c08e'), n)
        col = col * (1 - speck[..., None] * 0.35)
        rough[:] = 0.85
        height += (n - 0.5) * 0.25
        pipc = hexc('#4a2e18')
        if v == 1:
            icon_m, ink = icon('pouch'), hexc('#6e4524')
    elif die == 'builder':
        n = fbm(4, 5, s)
        wear = np.clip((fbm(8, 4, s + 9) - 0.68) * 5, 0, 1)
        col = lerp(hexc('#e9a51c'), hexc('#ffc93e'), n)
        col = lerp(col, hexc('#c98a3c'), wear * 0.6)
        rough[:] = 0.5 + wear * 0.3
        pipc = hexc('#3b2a10')
        if v == 1:
            icon_m, ink = icon('hammer'), hexc('#5a3a0c')
    elif die == 'key':
        streak = cv2.resize(np.random.default_rng(s).random((F, 8)).astype(np.float32), (F, F), interpolation=cv2.INTER_LINEAR)
        streak = cv2.GaussianBlur(np.random.default_rng(s + 1).random((F, F)).astype(np.float32), (0, 0), sigmaX=40, sigmaY=0.6) * 0.6 + streak * 0.4
        col = lerp(hexc('#b9bec6'), hexc('#eef0f3'), np.clip(streak * 1.3 - 0.15, 0, 1))
        rough[:] = 0.3 + (streak - 0.5) * 0.1
        metal[:] = 1
        pipc = hexc('#444a53')
        if v == 1:
            icon_m, ink = icon('key'), hexc('#8a919b')
    elif die == 'tycoon':
        n = fbm(3, 4, s)
        col = lerp(hexc('#101014'), hexc('#26262d'), n)
        rough[:] = 0.14
        pipc = hexc('#d9a83e')
        pip_depth = 0.35
    elif die == 'twin':
        n = fbm(3, 5, s)
        n2 = fbm(5, 4, s + 3)
        col = lerp(hexc('#a78ae6'), hexc('#d8c6f8'), n)
        col = lerp(col, hexc('#f0a8e6'), np.clip((n2 - 0.55) * 3, 0, 1) * 0.5)
        col = lerp(col, hexc('#8fb8ff'), np.clip((0.45 - n2) * 3, 0, 1) * 0.4)
        st = sparkles(260, s, 0.8)
        col = np.clip(col + st[..., None] * 0.6, 0, 1)
        emit += st[..., None] * hexc('#ffffff') * 0.8
        rough[:] = 0.3
        pipc = hexc('#5a3a92')
    elif die == 'loaded':
        r1 = ridged(4, s)
        r2 = ridged(9, s + 5)
        glow = np.clip((r1 * 0.65 + r2 * 0.35 - 0.5) * 3.0, 0, 1)
        crust = lerp(hexc('#2a0702'), hexc('#6a1806'), fbm(6, 4, s + 2))
        hot = lerp(hexc('#c0300a'), hexc('#ff8a1e'), np.clip((glow - 0.3) * 1.6, 0, 1))
        col = lerp(crust, hot, np.clip(glow * 1.4, 0, 1))
        emit += lerp(hexc('#000000'), hexc('#ff4a0c'), glow) * 0.7 + (glow ** 4)[..., None] * hexc('#ffb040') * 0.8
        rough[:] = 0.75 - glow * 0.35
        height += (1 - glow) * 0.35
        pipc = hexc('#1c0501')
    elif die == 'shield':
        n = fbm(3, 4, s)
        col = lerp(hexc('#1f5fc8'), hexc('#4f97f6'), np.clip(n * 1.2 - 0.1, 0, 1))
        st = sparkles(140, s, 0.9)
        col = np.clip(col + st[..., None] * 0.5, 0, 1)
        emit += st[..., None] * hexc('#cfe6ff') * 0.5
        rough[:] = 0.2
        metal[:] = 0.25
        pipc = hexc('#0d2a62')
        if v == 1:
            fill, line = icon('shield')
            icon_m, ink = fill, hexc('#6fa6f2')
            col = lerp(col, hexc('#d6e9ff'), line)
            height += engrave(line, 0.3)
    elif die == 'thief':
        n = fbm(3, 5, s)
        col = lerp(hexc('#2c1a46'), hexc('#4c3176'), n)
        rough[:] = 0.35
        pipc = hexc('#c9a8f2')
        if v == 1:
            icon_m, ink = icon('mask'), hexc('#c4a2ef')
    elif die == 'frost':
        n = fbm(4, 5, s)
        cr = ridged(6, s + 7)
        crack = np.clip((cr - 0.9) * 10, 0, 1)
        col = lerp(hexc('#bfe4f7'), hexc('#f2fbff'), n)
        col = lerp(col, hexc('#ffffff'), crack * 0.8)
        st = sparkles(160, s, 0.8)
        emit += st[..., None] * hexc('#e8fbff') * 0.7
        rough[:] = 0.08 + crack * 0.3
        height += crack * 0.25
        pipc = hexc('#3f86c4')
    elif die == 'swap':
        n = fbm(3, 4, s)
        col = lerp(hexc('#11928a'), hexc('#2ec6b7'), n)
        rough[:] = 0.24
        pipc = hexc('#0b4f4a')
        if v == 1:
            icon_m, ink = icon('swap'), hexc('#b4f4ea')
    elif die == 'blockade':
        # ไม้ทาสีเหลืองถลอก ลายไม้จาง + แถบเฉียงดำ-เหลืองรอบขอบหน้า, แต้มดำ, หน้า 1 = ไม้กั้นลายทาง
        grain = cv2.GaussianBlur(np.random.default_rng(s).random((F, F)).astype(np.float32), (0, 0), sigmaX=24, sigmaY=0.8)
        n = fbm(5, 5, s)
        wear = np.clip((fbm(9, 4, s + 4) - 0.7) * 5, 0, 1)
        col = lerp(hexc('#e8b41c'), hexc('#ffd84a'), np.clip(n * 0.7 + grain * 0.6 - 0.15, 0, 1))
        col = lerp(col, hexc('#8a5a2a'), wear * 0.7)  # สีถลอกเห็นเนื้อไม้
        edge = np.maximum(np.abs(xx - 0.5), np.abs(yy - 0.5))
        band = np.clip((edge - 0.415) * F / 2, 0, 1)
        diag = (np.floor((xx + yy) * 14) % 2).astype(np.float32)
        col = lerp(col, hexc('#161616'), band * diag)
        rough[:] = 0.62 + wear * 0.2
        height += (grain - 0.5) * 0.2 - wear * 0.1
        pipc = hexc('#141414')
        if v == 1:
            bar, stripe = icon('barrier')
            icon_m, ink = bar, hexc('#5a3a1a')
            col = lerp(col, hexc('#1a1a1a'), stripe)
    elif die == 'trap':
        # เหล็กดำขึ้นสนิมเป็นหย่อม ๆ, แต้มเงินเหล็กขัด, หน้า 1 = กับดักขากรรไกรเหล็ก ขอบแดงเรือง
        n = fbm(4, 5, s)
        rust = np.clip((fbm(6, 5, s + 13) - 0.52) * 3.5, 0, 1)
        col = lerp(hexc('#2c3018'), hexc('#4d5530'), n)
        col = lerp(col, hexc('#8a4a1c'), rust * 0.8)
        rough[:] = 0.55 + rust * 0.35
        metal[:] = 0.6 * (1 - rust)
        height += rust * 0.18
        pipc = hexc('#d8d4c8')
        if v == 1:
            icon_m, ink = icon('trap'), hexc('#c9c6bc')
    else:
        raise ValueError(die)

    if icon_m is not None:
        # หน้า 1 ที่มีไอคอน: แทนแต้มด้วยไอคอนแกะสลัก
        col = lerp(col, ink, icon_m)
        height += engrave(icon_m, 0.5)
        rough = lerp(rough, np.full_like(rough, min(0.9, float(rough.mean()) + 0.15)), icon_m)
        if die == 'thief':
            emit += icon_m[..., None] * hexc('#5a2f9a') * 0.35
        if die == 'swap':
            emit += icon_m[..., None] * hexc('#3fe0cc') * 0.25
        if die == 'trap':
            metal = lerp(metal, np.ones_like(metal), icon_m)
            emit += icon_m[..., None] * hexc('#ff3a1e') * 0.18
        if die == 'oracle':
            metal = lerp(metal, np.ones_like(metal), icon_m)
            emit += icon_m[..., None] * hexc('#f5c860') * 0.25
    else:
        col = lerp(col, pipc, pm)
        height += ph * pip_depth
        if die in ('tycoon', 'oracle'):
            metal = lerp(metal, np.ones_like(metal), pm)
            rough = lerp(rough, np.full_like(rough, 0.28), pm)
        else:
            rough = lerp(rough, np.full_like(rough, 0.6), pm)
            emit = emit * (1 - pm[..., None])
        if die == 'thief':
            emit += pm[..., None] * hexc('#6a3fb0') * 0.25
    return {'color': col, 'rough': rough, 'metal': metal, 'height': height, 'emit': emit}


DICE = ['golden', 'insurance', 'merchant', 'builder', 'key', 'tycoon', 'oracle', 'twin', 'loaded', 'shield', 'thief', 'frost', 'swap', 'blockade', 'trap']
if len(sys.argv) > 3:
    DICE = sys.argv[3].split(',')  # สร้างเฉพาะบางแบบ


def save(arr, path, gray=False):
    a = np.clip(arr, 0, 1)
    img = (a * 255 + 0.5).astype(np.uint8)
    Image.fromarray(img, 'L' if gray else 'RGB').save(path, optimize=True)


for die in DICE:
    atlas = {k: np.zeros((2 * F, 3 * F, 3) if k in ('color', 'emit', 'normal') else (2 * F, 3 * F), np.float32) for k in ('color', 'rough', 'metal', 'normal', 'emit')}
    for v in range(1, 7):
        c, r = (v - 1) % 3, (v - 1) // 3
        f = face(die, v)
        sl = (slice(r * F, (r + 1) * F), slice(c * F, (c + 1) * F))
        atlas['color'][sl] = f['color']
        atlas['rough'][sl] = f['rough']
        atlas['metal'][sl] = f['metal']
        atlas['emit'][sl] = f['emit']
        atlas['normal'][sl] = normal_from_height(f['height'], 1.0)
    save(atlas['color'], os.path.join(OUT, f'{die}_color.png'))
    save(atlas['rough'], os.path.join(OUT, f'{die}_rough.png'), True)
    save(atlas['metal'], os.path.join(OUT, f'{die}_metal.png'), True)
    save(atlas['normal'], os.path.join(OUT, f'{die}_normal.png'))
    save(atlas['emit'], os.path.join(OUT, f'{die}_emit.png'))
    print('ok', die)
