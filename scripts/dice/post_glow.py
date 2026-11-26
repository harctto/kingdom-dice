"""ใส่แสงเรืองรอบตัว + ละอองประกายให้รูปเรนเดอร์ลูกเต๋า แล้วย่อเป็นรูปสำหรับหน้าเลือกลูกเต๋า/แผงลูกเต๋า

    python scripts/dice/post_glow.py <render_dir> <out_dir> [size] [id,id,...]
"""
import os
import sys

import cv2
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
SIZE = int(sys.argv[3]) if len(sys.argv) > 3 else 256
os.makedirs(out, exist_ok=True)

# สีแสงเรือง, ความแรง (0 = ไม่มี), จำนวนละอองประกาย
GLOW = {
    'golden': ('#ffc93a', 1.0, 26),
    'insurance': ('#f3d48a', 0.3, 0),
    'merchant': ('#e8b070', 0.0, 0),
    'builder': ('#ffc040', 0.0, 0),
    'key': ('#dfe6f0', 0.0, 0),
    'tycoon': ('#ffd27a', 0.0, 0),
    'oracle': ('#8a6cff', 0.9, 18),
    'twin': ('#c48cff', 0.85, 14),
    'loaded': ('#ff4a10', 1.0, 0),
    'shield': ('#3f95ff', 0.9, 10),
    'thief': ('#9a5cff', 0.8, 0),
    'frost': ('#8fe4ff', 0.9, 16),
    'swap': ('#28e0c8', 0.75, 0),
    'blockade': ('#ffc83a', 0.35, 0),
    'trap': ('#ff4a2a', 0.6, 0),
}
PAD = 0.08  # เผื่อขอบให้แสงเรือง (สัดส่วนของรูป)


def hexc(s):
    s = s.lstrip('#')
    return np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


ONLY = sys.argv[4].split(',') if len(sys.argv) > 4 else None
for die, (color, power, nsparks) in GLOW.items():
    if ONLY and die not in ONLY:
        continue
    im = np.asarray(Image.open(os.path.join(src, f'{die}.png')).convert('RGBA'), np.float32) / 255
    H, W = im.shape[:2]
    a = im[..., 3]
    rgb = im[..., :3]
    out_rgb = np.zeros_like(rgb)
    out_a = np.zeros_like(a)
    if power > 0:
        c = hexc(color)
        halo = cv2.GaussianBlur(a, (0, 0), W * 0.045) * 1.25 + cv2.GaussianBlur(a, (0, 0), W * 0.1) * 0.8
        halo = np.clip(halo * power, 0, 1) * 0.85
        out_rgb = np.broadcast_to(c, rgb.shape).copy()
        out_a = halo
        if nsparks:
            r = np.random.default_rng(sum(map(ord, die)))
            sp = np.zeros((H, W), np.float32)
            ys, xs = np.nonzero(halo > 0.12)
            for k in r.choice(len(xs), nsparks, replace=False):
                x, y = xs[k], ys[k]
                if a[y, x] > 0.05:
                    continue
                s = r.uniform(0.004, 0.011) * W
                cv2.line(sp, (int(x - s * 2.2), int(y)), (int(x + s * 2.2), int(y)), 1.0, 1, cv2.LINE_AA)
                cv2.line(sp, (int(x), int(y - s * 2.2)), (int(x), int(y + s * 2.2)), 1.0, 1, cv2.LINE_AA)
                cv2.circle(sp, (int(x), int(y)), max(1, int(s * 0.6)), 1.0, -1, cv2.LINE_AA)
            sp = np.clip(cv2.GaussianBlur(sp, (0, 0), 0.8) * 1.8, 0, 1)
            spark_rgb = np.broadcast_to(np.clip(c * 0.4 + 0.7, 0, 1), rgb.shape)
            out_rgb = out_rgb * (1 - sp[..., None]) + spark_rgb * sp[..., None]
            out_a = np.maximum(out_a, sp)
    # วางลูกเต๋าทับแสงเรือง (alpha over)
    fa = a + out_a * (1 - a)
    frgb = (rgb * a[..., None] + out_rgb * out_a[..., None] * (1 - a[..., None])) / np.maximum(fa[..., None], 1e-5)
    img = Image.fromarray((np.dstack([frgb, fa]) * 255 + 0.5).astype(np.uint8), 'RGBA')
    # ครอปให้ลูกเต๋าอยู่กลาง เผื่อขอบเท่ากันทุกแบบ
    ys, xs = np.nonzero(a > 0.02)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    half = max(xs.max() - xs.min(), ys.max() - ys.min()) / 2 * (1 + PAD * 2) / (1 - 0.2)
    img = img.crop((int(cx - half), int(cy - half), int(cx + half), int(cy + half))).resize((SIZE, SIZE), Image.LANCZOS)
    img.save(os.path.join(out, f'{die}.png'), optimize=True)
    print(die, os.path.getsize(os.path.join(out, f'{die}.png')))
