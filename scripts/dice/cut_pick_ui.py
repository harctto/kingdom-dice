"""ตัดชิ้น UI ของหน้าเลือกลูกเต๋าจากรูปอ้างอิง (พื้นขาว 1024x765) เป็น PNG พื้นโปร่งใส + ลบข้อความที่ฝังในรูป

    python scripts/dice/cut_pick_ui.py <sheet.webp> <out_dir>

พื้นขาวที่ต่อกับขอบกรอบตัด → ทำโปร่งใสแบบ color-to-alpha (เก็บเงา/แสงเรืองไว้เป็นความโปร่งแสง)
ส่วนที่ล้อมอยู่ข้างใน (กระดาษในกรอบการ์ด) ทึบเหมือนเดิม; ข้อความในปุ่ม/ป้าย/นาฬิกา ลบด้วย cv2.inpaint
"""
import os
import sys

import cv2
import numpy as np

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
sheet = cv2.imread(src, cv2.IMREAD_COLOR)

# ชื่อ: (x0, y0, x1, y1), [พื้นที่ข้อความที่ต้องลบ (x0, y0, x1, y1)]
ITEMS = {
    'timer': ((24, 36, 232, 154), [(92, 66, 164, 124)]),
    'header': ((250, 40, 998, 145), []),
    'frame': ((24, 182, 276, 388), []),
    'frame_gold': ((278, 163, 567, 407), []),
    'badge_passive': ((60, 408, 240, 464), [(108, 418, 233, 456)]),
    'badge_active': ((298, 408, 527, 464), [(348, 418, 520, 456)]),
    'btn_choose': ((272, 632, 740, 738), [(372, 672, 622, 714)]),
    'btn_leave': ((750, 655, 952, 734), [(805, 676, 895, 714)]),
}


def color_to_alpha_white(bgr: np.ndarray):
    c = bgr.astype(np.float32) / 255
    a = np.clip(np.max(1 - c, axis=2), 0, 1)
    rgb = (c - (1 - a[..., None])) / np.maximum(a[..., None], 1e-4)
    return np.clip(rgb, 0, 1), a


for name, ((x0, y0, x1, y1), texts) in ITEMS.items():
    crop = sheet[y0:y1, x0:x1].copy()
    h, w = crop.shape[:2]
    # ลบข้อความ: พิกเซลสว่าง (ตัวหนังสือครีม/ทอง) ในกรอบข้อความ
    for tx0, ty0, tx1, ty1 in texts:
        lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB)[..., 0].astype(np.float32)
        m = np.zeros((h, w), np.uint8)
        sub = lab[ty0 - y0:ty1 - y0, tx0 - x0:tx1 - x0]
        thr = np.percentile(sub, 45) + 18
        m[ty0 - y0:ty1 - y0, tx0 - x0:tx1 - x0] = (sub > thr).astype(np.uint8) * 255
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
        crop = cv2.inpaint(crop, m, 7, cv2.INPAINT_TELEA)
        crop = np.where(m[..., None] > 0, cv2.GaussianBlur(crop, (0, 0), 2.2), crop)
    # พื้นหลัง = บริเวณสว่างที่ต่อกับขอบภาพ
    light = (crop.min(axis=2) >= 150).astype(np.uint8)
    ff = light.copy() * 255
    mask = np.zeros((h + 2, w + 2), np.uint8)
    for sx, sy in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)] + [(x, 0) for x in range(0, w, 7)] + [(x, h - 1) for x in range(0, w, 7)] + [(0, y) for y in range(0, h, 7)] + [(w - 1, y) for y in range(0, h, 7)]:
        if ff[sy, sx] == 255:
            cv2.floodFill(ff, mask, (sx, sy), 128)
    bg = ff == 128
    rgb_c2a, a_c2a = color_to_alpha_white(crop[..., ::-1])  # BGR → RGB
    rgb = crop[..., ::-1].astype(np.float32) / 255
    rgb = np.where(bg[..., None], rgb_c2a, rgb)
    alpha = np.where(bg, a_c2a, 1.0)
    rgba = np.dstack([rgb, alpha])
    img = (rgba * 255 + 0.5).astype(np.uint8)
    cv2.imwrite(os.path.join(out, f'{name}.png'), cv2.cvtColor(img, cv2.COLOR_RGBA2BGRA))
    print(name, (w, h))
