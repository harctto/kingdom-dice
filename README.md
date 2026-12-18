# Kingdom Dice (multiplayer, Three.js)

เกม Kingdom Dice (เกมกระดานซื้อขายอสังหา สไตล์ Monopoly) เล่นหลายคนบน browser (PC + มือถือ) ทำตามกฎใน `docs/game-kit/GAME-STARTER.md`
การเชื่อมแพลตฟอร์ม NAKALITE ดู `docs/game-kit/game-integration-guide.md` (ยังไม่ทำ: วาง `PlatformAdapter` ไว้แล้ว)

## รัน

```bash
npm install
npm run dev        # server :2567 + Vite :5173 (เปิด http://localhost:5173)
npm run typecheck
npm test
npm run build && npm start   # server เดียวเสิร์ฟ dist/ + WebSocket /ws
```

ทดสอบหลายคน: เปิด 2 แท็บ แท็บแรกกด Create Room แท็บสองเข้าด้วยโค้ด หรือใช้บอทผู้เล่นจริงผ่าน WebSocket:

```bash
npm run bots -- <ROOMCODE> 2
```

## สถานะ

- **Phase 1 เสร็จ**: โครง, เมนู (Quick Play / Create / Join ด้วยโค้ด / ลิงก์เชิญ `?room=ABCD`), ห้องรอ (ready, host, kick, bot, ตั้งที่นั่ง, public/private, host migration), reconnect (resume ด้วย token), rate limit, ปิดห้องว่าง/ค้างนาน
- หลัง Start ยังเป็นหน้า placeholder (ปุ่ม "End game (dev)" เห็นเฉพาะตอน dev) ไว้ทดสอบ playing → ended → rematch
- **Phase 2 เสร็จ**: rules engine ใน `shared/` (`board.ts`, `cards.ts`, `rules.ts`, `types.ts`) บอร์ดคลาสสิก 40 ช่อง, ทอยเต๋า/doubles/คุก, ซื้อ + ประมูล, ค่าเช่า (กลุ่มสีเท่าตัว, บ้าน/โรงแรม, รถไฟ, สาธารณูปโภค), สร้าง/ขายบ้านแบบสม่ำเสมอ, จำนอง, ไพ่ Chance/Community Chest, หนี้ + ล้มละลาย, เทรด, ยอมแพ้, อันดับท้ายเกม (`standings`) · มี test 82 เคส รวม fuzz 40 เกมสุ่ม
- **Phase 3 เสร็จ**: ต่อ rules เข้า server (server-authoritative, สุ่มด้วย crypto, ผู้เล่นส่งแค่ `act`) + ฉาก 3D ธีมยุคกลาง (Three.js) พร้อม HUD (ทอย/ซื้อ/ประมูล/สร้างบ้าน/จำนอง/เทรด/ยอมแพ้/สรุปผล), reconnect กลางเกม, บอทเล่นแทนที่นั่งที่ออก
- **เล่นได้เฉพาะ 4 คนพอดี** (`MIN_PLAYERS = MAX_PLAYERS = 4`): Quick Play เริ่มเองเมื่อครบ 4, ห้องส่วนตัว host กด Start เมื่อครบ 4 และพร้อมทุกคน, บอทเติมที่นั่งได้เฉพาะโหมด dev
- UI/เสียง: 5 ภาษา (en/zh/ja/ko/th, ไทยใช้ Kanit), ป้ายชื่อช่องบนบอร์ดขนาด/ความหนาเท่ากันทุกช่อง, ลำดับอันดับผู้เล่น + ธงเจ้าของแดน, เอฟเฟกต์เสียงสังเคราะห์ด้วย Web Audio + เพลงพื้นหลังสุ่มเล่นจากไฟล์ใน `client/public/assets/bgMusic/` (ปุ่มเปิด/ปิดเสียงและเพลง, กด M = เพลง)
- **Phase 4 เสร็จ**: timer ตัดสินใจ 60 วิ (หมดเวลา = บอทเล่นแทนจนจบตา, 3 ครั้งติด = บอทรับที่นั่ง) + นาฬิกานับถอยหลังบน HUD, บอทเสนอ/ตอบเทรด, หลอดปรับเสียงเพลง (เริ่ม 50%), เช็คมือถือแนวตั้ง · เชื่อม NAKALITE แล้ว (`PLATFORM=naka`: นั่งเฉพาะ roster, เติมบอทให้ครบ 4, ส่งผลครั้งเดียว) · ทดสอบ `npm run naka:smoke`

## ทดสอบครบวงจร

```bash
npm run dev        # เปิด server+client ไว้ก่อน
npm run e2e        # ผู้เล่นจริง 4 คนผ่าน WebSocket เล่นจนจบ + ตรวจอันดับ
```

## เครดิต

โมเดล/แอนิเมชัน: KayKit (Kay Lousberg) — Adventurers 2.0 FREE, Character Animations 1.1 FREE, Medieval Hexagon Pack 1.0 FREE สัญญาอนุญาต CC0 (ไม่ต้องให้เครดิต แต่ใส่ไว้) ไฟล์ License อยู่ใน `client/public/assets/`

## ค่าปรับเกม

`shared/constants.ts` (จำนวนผู้เล่น 2–6, timer, rate limit) · `.env.example` (`PLATFORM`, `PORT`)
