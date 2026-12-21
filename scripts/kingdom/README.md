# โมเดล Kingdom Dice

เกมโหลดไฟล์ GLB และ WebP ที่สร้างไว้แล้วจาก `client/public/assets/realm/` จึงเปิดเล่นด้วย `npm run dev` ได้เลย

เมื่อต้องการแก้ทรง สี หรือวัสดุ ให้แก้สคริปต์ในโฟลเดอร์นี้ แล้วรันจากโฟลเดอร์หลักของโปรเจกต์ โดยใช้ Node.js 22 ขึ้นไปและ dependencies ของเกม

```sh
node scripts/kingdom/realm.mjs
node scripts/kingdom/heroes.mjs
node scripts/kingdom/dice.mjs
```

- `sculpt.mjs` รวมรูปทรงตามวัสดุและส่งออกเป็น GLB แกน Y ชี้ขึ้น ด้านหน้าหันไปทาง +Z
- `realm.mjs` รวมสิ่งปลูกสร้างและของตกแต่งไว้ใน `kingdom.glb` เกมค้นหาตามชื่อกลุ่มและจัดวางใน `decor.ts` และ `scene.ts`
- `heroes.mjs` สร้างชิ้นส่วนตัวละครใหม่ โดยใช้โครงข้อต่อและตำแหน่งพักจาก `assets/chars/Knight.glb` ของ KayKit (CC0) เพื่อใช้คลิปเดิมใน `assets/anims/`
- `dice.mjs` สร้างลูกเต๋ามาตรฐานและลูกเต๋าพิเศษ 15 แบบ หน้า 1, 2, 3 อยู่ทาง +Y, +Z, +X ตามลำดับ หน้าตรงข้ามรวมกันได้ 7 ตรงกับการหมุนใน `GameScene.rollDice`

เมื่อตัวละครหรือลูกเต๋าเปลี่ยน ให้เรนเดอร์ภาพสำหรับ UI อีกครั้งด้วย Playwright และ Chromium

```sh
node --import tsx scripts/kingdom/portraits.mjs
```

หากใช้ Playwright ที่ติดตั้งแยก ให้ตั้ง `PLAYWRIGHT_PATH` เป็นพาธไปยังโมดูล playwright และ `CHROMIUM_PATH` เป็นพาธไปยังไฟล์เรียกใช้ Chromium ตามต้องการ
