# Blockade + Trap Dice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มลูกเต๋ากดใช้ 2 แบบ `blockade` (ปิดด่าน) และ `trap` (กับดักลับ) ให้ครบทั้ง engine, server (ส่ง state แยกที่นั่ง), บอท และ client

**Architecture:** engine เก็บ `GameState.blockade` / `GameState.trap` (อย่างละ ≤1) และขยาย `DiceArg` เป็น `'square'`. ความลับของกับดักทำที่ `publicState(s, viewer)` + `eventsFor(viewer, events)` ใน shared แล้ว `Room` ส่งข้อความ `game` แยกต่อที่นั่ง. Client เลือกช่องด้วยการคลิกกระดาน (`scene.onTileClick` เดิม)

**Tech Stack:** TypeScript strict, node:test ผ่าน `tsx --test`, Three.js, Vite

**Spec:** `docs/superpowers/specs/2026-11-26-blockade-trap-dice-design.md`

## Global Constraints

- blockade: active, cooldown 6, arg `square`, phases `['roll','end']`, เป้าหมาย = ช่องที่คู่แข่งที่ยังไม่ล้มละลายเป็นเจ้าของและไม่ได้จำนอง, ค่าเช่า 0 จนถึงต้นตาถัดไปของคนใช้
- trap: active, cooldown 5, arg `square`, phases `['roll','end']`, ห้ามช่อง 0 / 10 / 30, `TRAP_AMOUNT = 150`, จ่าย `min(cash, 150)` ไม่เข้า debt, มีได้ 1 อัน
- ข้อมูลลับส่งเฉพาะคนที่ควรเห็น: `trap` + event วางกับดัก + คูลดาวน์ของผู้ถือ trap ห้ามไปถึง client ของคนอื่น
- ข้อความใหม่ทุกจุดผ่าน `t()` และเติมครบ 5 locale (`en/zh/ja/ko/th`)
- import ใช้ relative path + `.ts`; ไฟล์ CSS/TS ยาวแก้ด้วย Edit/Write ไม่ใช่ heredoc
- ห้าม commit/push โดยไม่ได้รับอนุญาตจากผู้ใช้ (push `main` = deploy production) และอย่าปนกับงาน pickDice ที่ค้างใน working tree (`client/src/pick.ts`, locales, CLAUDE.md) — ขั้น "Commit" ทุกขั้นในแผนนี้ = แค่ `git add` ไฟล์ของ task (ไม่ commit) จนกว่าผู้ใช้สั่ง

## Review Focus

1. คนถือ trap ล้มละลาย/ยอมแพ้ขณะกับดักยังวางอยู่ → กับดักหาย ไม่มีใครจ่ายให้คนที่ล้มละลาย (Task 2 test `trap is removed when its owner goes bankrupt`)
2. reconnect กลางเกม (`welcome`) ต้องได้ state ที่ซ่อนแบบเดียวกับตอน broadcast (Task 3 test `resume hides a rival trap`)
3. คนที่โดนกับดักมีเงินไม่ถึง $150 → จ่ายเท่าที่มี เกมไม่ค้างใน debt และช่องยังทำงานต่อ (Task 2 test `trap takes only the cash the victim has`)
4. คนถือ blockade ล้มละลาย → ปิดด่านหายทันที ค่าเช่ากลับมา (Task 1 test `blockade ends when its owner goes out`)
5. ลงกับดักที่ช่องว่าง → จ่ายกับดักแล้วยังได้ phase `buy` (Task 2 test `trap then buy on an empty square`)

---

### Task 1: Engine — ชนิด, ตาราง dice, blockade

**Files:**
- Modify: `shared/types.ts` (DiceId, GameState, Action/GameEvent doc comments)
- Modify: `shared/dice.ts`
- Modify: `shared/rules.ts` (`createGame`, `rentFor`, `nextTurn`, `eliminate`, `skillTargets`, `skillBlocker`, `useSkill`)
- Modify: `server/validate.ts:61`
- Test: `shared/rules.test.ts`, `server/room.test.ts`

**Interfaces:**
- Produces:
  - `DiceId` เพิ่ม `'blockade' | 'trap'`; `DICE_IDS` ต่อท้ายสองตัวนี้ (รวม 15)
  - `DiceArg = 'none' | 'player' | 'value' | 'square'`
  - `dice.ts`: `TRAP_AMOUNT = 150`, `TRAP_FORBIDDEN: readonly number[] = [0, 10, 30]`, `HIDDEN_COOLDOWN = -1`
  - `GameState.blockade: { square: number; owner: number } | null`, `GameState.trap: { square: number; owner: number } | null` (createGame ตั้ง null)
  - `GameEvent` เพิ่ม `{ t: 'trap'; player: number; owner: number; square: number; amount: number }` (ใช้ใน Task 2)
  - `skillTargets(s, id)` คืน **id ช่อง** สำหรับ dice ที่ arg = `square`
  - `skillBlocker` = `'No valid target'` เมื่อ arg เป็น `player` หรือ `square` แล้ว targets ว่าง
  - event `skill {player, dice:'blockade', target: square}` (สาธารณะ)

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `describe` ใหม่ `blockade die` ของ `shared/rules.test.ts` (ใช้ helper `act`/`reject`/`player` ที่ไฟล์มีอยู่):
  - `blockade targets only unmortgaged squares owned by live rivals` — ตั้งให้ 1 เป็นเจ้าของ 1,3; 0 เป็นเจ้าของ 6; จำนอง 3 → `skillTargets(s,0)` = `[1]`
  - `blockade zeroes rent until the caster's next turn` — 0 ใช้ `{t:'useSkill',by:0,target:1}` ใน phase roll → `state.blockade` = `{square:1, owner:0}`, `player(..,0).cooldown` = 6, `rentFor(s,1,7)` = 0; คนอื่นลงช่อง 1 ไม่เข้า phase rent; เมื่อ `nextTurn` วนกลับถึง 0 → `blockade` = null และ `rentFor` > 0
  - `blockade is rejected in the rent phase and on own or empty squares` — `reject(.., /Not allowed now/)` ใน rent; target ช่องตัวเอง/ช่องว่าง → `/valid target/`
  - `blockade ends when its owner goes out` — 0 ปิดด่านแล้ว `forfeit` → `blockade` = null
  - ใน `server/room.test.ts`: `parseClientMsg('{"t":"act","a":{"t":"useSkill","target":39}}')` ได้ `{t:'act',a:{t:'useSkill',target:39}}` และ `target:40` = null
- [ ] **Step 2: รัน** `npx tsx --test shared/rules.test.ts server/room.test.ts` → FAIL (type/ค่าไม่มี)
- [ ] **Step 3: Implement**
  - `DICE.blockade = { kind:'active', cooldown:6, arg:'square', phases:['roll','end'] }`, `DICE.trap = { kind:'active', cooldown:5, arg:'square', phases:['roll','end'] }`; แก้คอมเมนต์ "13 แบบ" → 15 ใน `dice.ts`/`types.ts`
  - `rentFor`: ถ้า `s.blockade?.square === i` → return 0 (ก่อนคิด event)
  - `nextTurn`: หลังตั้ง `s.current` ถ้า `s.blockade?.owner === s.current` → `s.blockade = null`
  - `eliminate`: ล้าง `blockade`/`trap` ที่ `owner === id`
  - `skillTargets`: case `blockade` (ตาม Global Constraints), case `trap` = ทุก index 0..39 ที่ไม่อยู่ใน `TRAP_FORBIDDEN`
  - `useSkill`: เช็ก `info.arg === 'square'` ต้องมี target ใน `skillTargets`; case `blockade` ตั้ง state + push event `skill`
  - `validate.ts`: `a.target < BOARD_SIZE` (40)
  - fuzz helper `botAction` (`rules.test.ts:1215-1219`): arg `square` สุ่มจาก `targets` เหมือน `player`
- [ ] **Step 4: รัน** `npm test` และ `npm run typecheck` → ผ่านทั้งหมด (typecheck จะล้มใน client `DICE_EMOJI`/`LOOKS` ที่เป็น `Record<DiceId,…>` — เติมค่า placeholder ใน `client/src/game/diceUi.ts` (`blockade:'🚧'`, `trap:'🪤'`) และ `diceModels.ts` LOOKS ไว้ก่อน; Task 5 ปรับหน้าตาจริง)
- [ ] **Step 5: Stage** `git add shared/types.ts shared/dice.ts shared/rules.ts shared/rules.test.ts server/validate.ts server/room.test.ts client/src/game/diceUi.ts client/src/game/diceModels.ts`

### Task 2: Engine — กับดัก

**Files:**
- Modify: `shared/rules.ts` (`skillBlocker`, `useSkill`, `land`)
- Test: `shared/rules.test.ts`

**Interfaces:**
- Consumes: Task 1 (`GameState.trap`, `TRAP_AMOUNT`, `TRAP_FORBIDDEN`, event `trap`)
- Produces: event ตอนวาง `skill {player, dice:'trap', target: square}` (ลับ — Task 3 กรอง); ตอนโดน `trap {player: victim, owner, square, amount}` ตามด้วย `pay {from: victim, to: owner, amount, reason:'skill'}` (ข้าม `pay` ถ้า amount = 0)

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** `describe('trap die')`:
  - `trap can be set anywhere except Go, Jail and Go To Jail` — `skillTargets` ไม่มี 0/10/30 และมี 37 ช่อง
  - `only one trap at a time even after the cooldown` — วางแล้วตั้ง `cooldown = 0` → `skillBlocker(s,id)` = `'Your trap is still set'`
  - `a rival landing on the trap pays 150 to the owner and the trap is gone` — เงิน victim −150, owner +150, `state.trap` = null, events มี `trap` ตามด้วย `pay`
  - `passing over or the owner landing does not trigger it` — owner ลงเอง: trap ยังอยู่; rival เดินผ่าน (ช่องอยู่ระหว่างทาง): trap ยังอยู่
  - `trap takes only the cash the victim has` — victim cash 40 → จ่าย 40, phase ไม่ใช่ `debt`
  - `trap then buy on an empty square` — กับดักบนช่องว่าง → หลังโดน phase = `buy`
  - `trap is removed when its owner goes bankrupt` — owner `forfeit` → `trap` = null
- [ ] **Step 2: รัน** `npx tsx --test shared/rules.test.ts` → FAIL
- [ ] **Step 3: Implement**
  - `skillBlocker`: หลังเช็กคูลดาวน์ ถ้า `p.dice === 'trap' && s.trap?.owner === id` → `'Your trap is still set'`
  - `useSkill` case `trap`: `s.trap = {square, owner}` + event `skill`
  - `land()`: ก่อน `switch` ถ้า `s.trap && s.trap.square === p.pos && s.trap.owner !== p.id` → จ่าย `min(p.cash, TRAP_AMOUNT)` ให้เจ้าของ, push events, `s.trap = null` แล้วทำ switch ต่อตามปกติ
- [ ] **Step 4: รัน** `npm test` → PASS (รวม fuzz 40 เกม)
- [ ] **Step 5: Stage** `git add shared/rules.ts shared/rules.test.ts`

### Task 3: ซ่อนกับดักต่อผู้ดู + Room ส่งแยกที่นั่ง

**Files:**
- Modify: `shared/rules.ts` (`publicState`, ฟังก์ชันใหม่ `eventsFor`)
- Modify: `server/room.ts:557-562` (`sendGameToAll`), `server/room.ts:687-694` (`welcome`)
- Test: `shared/rules.test.ts`, `server/room.test.ts`

**Interfaces:**
- Consumes: Task 2 events
- Produces:
  - `publicState(s: GameState, viewer: number | null = null): GameState` — ซ่อนสำรับเหมือนเดิม; ถ้า `s.trap` และ `viewer !== s.trap.owner` → `trap: null`; ผู้เล่นที่ `dice === 'trap'` และ `id !== viewer` → `cooldown: HIDDEN_COOLDOWN` (ไม่ mutate `s`)
  - `eventsFor(viewer: number | null, events: GameEvent[]): GameEvent[]` — ทิ้ง `skill` ที่ `dice === 'trap' && player !== viewer`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**
  - rules: `publicState hides a rival's trap and its cooldown` — owner เห็น `trap` + cooldown จริง; viewer อื่น/`null` เห็น `trap: null`, cooldown = −1; state ต้นฉบับไม่เปลี่ยน
  - rules: `eventsFor drops the trap placement for everyone but its owner` — event `trap` (ตอนโดน) ยังอยู่สำหรับทุกคน
  - room: `each seat gets its own game view` — ใช้ fake conn ของ room.test ให้ที่นั่งที่ถือ trap ใช้สกิล → ข้อความ `game` ของที่นั่งอื่นไม่มี `trap` และไม่มี event `skill` ของ trap; ของเจ้าของมี
  - room: `resume hides a rival trap` — reconnect ที่นั่งอื่นด้วย token → ข้อความ `game` แรกไม่มี `trap`
- [ ] **Step 2: รัน** `npx tsx --test shared/rules.test.ts server/room.test.ts` → FAIL
- [ ] **Step 3: Implement** ตาม Interfaces; `sendGameToAll` วนต่อที่นั่งสร้าง msg ด้วย `publicState(this.game, seat.id)` + `eventsFor(seat.id, events)`; `welcome` ใช้ `publicState(this.game, seat.id)`
- [ ] **Step 4: รัน** `npm test` → PASS
- [ ] **Step 5: Stage** `git add shared/rules.ts shared/rules.test.ts server/room.ts server/room.test.ts`

### Task 4: บอท

**Files:**
- Modify: `server/bot.ts` (`useSkillIfWorth` + ค่าคงที่)
- Test: `server/bot.test.ts`

**Interfaces:**
- Consumes: `skillTargets`/`skillBlocker` (Task 1-2)
- Produces: `BLOCKADE_MIN_RENT = 100`, `TRAP_AHEAD = 7`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**
  - `blockade shuts the costliest rival square within reach` — phase roll, คู่แข่งมีช่องค่าเช่าสูง (≥100 ที่ `rentFor(s,i,7)`) ห่าง 2-12 ช่องข้างหน้าบอท → `{t:'useSkill',by,target:i}`; ไม่มีช่อง ≥100 → ไม่ใช้
  - `trap goes ahead of the next rival` — phase end → target = `(pos ของคู่แข่งที่จะเล่นถัดไป + 7) % 40` ถ้าอยู่ใน `skillTargets` ไม่งั้นช่องถัดไปที่ใช้ได้
  - chaos test เดิม (60 เกม ทั้ง `useSkills` true/false) ต้องผ่านโดยไม่มี action ผิดกติกา
- [ ] **Step 2: รัน** `npx tsx --test server/bot.test.ts` → FAIL
- [ ] **Step 3: Implement** case `blockade` (phase roll เท่านั้น) และ `trap` (phase end เท่านั้น) ใน `useSkillIfWorth`; คะแนนอื่นของบอท (`landScore`) ห้ามอ่าน `s.trap` ของคนอื่น
- [ ] **Step 4: รัน** `npm test` → PASS
- [ ] **Step 5: Stage** `git add server/bot.ts server/bot.test.ts`

### Task 5: Client — เลือกช่อง, เครื่องหมาย, แอนิเมชัน, ข้อความ

**Files:**
- Modify: `client/src/game/hud.ts` (skillPick `'square'`, `skillBtn`, rack/banner คูลดาวน์ −1, `DICE_ICON`)
- Modify: `client/src/game/view.ts` (route `onTileClick`, `lineOf` cases, `play` case `trap`, sync เครื่องหมาย)
- Modify: `client/src/game/scene.ts` (เครื่องหมายช่อง + แอนิเมชัน)
- Modify: `client/src/game/diceUi.ts`, `client/src/game/diceModels.ts` (LOOKS/ornaments จริง)
- Modify: `client/src/locales/{en,zh,ja,ko,th}.ts`
- Modify: `client/src/game/hud.css` หรือ `banner.css` ตามที่ใช้อยู่

**Interfaces:**
- Consumes: state/events จาก Task 1-3 (`blockade`, `trap` ของเราเท่านั้น, cooldown −1)
- Produces:
  - `Hud.pickSquare(i: number): boolean` — ถ้าอยู่ในโหมด `skillPick === 'square'` และ `i` อยู่ใน `skillTargets(s, me)` → `act({t:'useSkill', target:i})` คืน true; ไม่งั้น false (view ใช้ false = เปิด `showSquare(i)` ตามเดิม)
  - `GameScene.setMarks(m: { blockade: number | null; trap: number | null; pickable: number[] }): void` — วาดเครื่องหมายปิดด่าน (ทุกคนเห็น), กับดักของเรา, ไฮไลต์ช่องที่เลือกได้ตอนอยู่ในโหมดเลือก
  - `GameScene.springTrap(square: number, victim: number): Promise<void>` — แอนิเมชันกับดักดีด (~1 วิ) + ตัวละครเหยื่อ react
  - locale keys: `dice.blockade.name/desc`, `dice.trap.name/desc`, `hud.squarePick` ("Tap a square on the board for {skill}"), `log.skill.blockade` ("{name} blockaded {place}"), `log.skill.trap` ("You set a trap on {place}"), `log.trap` ("{name} hit {owner}'s trap and paid {amt}"), `log.trapYou` ("You hit a trap! Paid {amt} to {owner}"), `rack.hidden` ("Hidden")

- [ ] **Step 1: Implement HUD** — `skillBtn` arg `square` → `skillPick='square'`; dock แสดง `hud.squarePick` + ปุ่มปิด; rack/banner: `cooldown < 0` → แสดง `rack.hidden` ไม่มีตัวเลข/จุดพร้อมใช้
- [ ] **Step 2: Implement view/scene** — `onTileClick` เรียก `hud.pickSquare` ก่อน; sync เรียก `scene.setMarks`; `lineOf`: `skill` ที่ dice เป็น `blockade`/`trap` ใช้ `sqName(target)` เป็น `{place}`, case `trap` = `log.trapYou` (bad) ถ้า victim เป็นเรา, ไม่งั้น `log.trap` (good ถ้าเราเป็นเจ้าของ); `play` case `trap`: `springTrap` + `floatText −$N` + `hud.showTurn` ข้อความ `log.trapYou` สำหรับเหยื่อ
- [ ] **Step 3: เติม locale ครบ 5 ไฟล์** และ `DICE_EMOJI`/LOOKS ให้หน้าตาต่างจาก 13 แบบเดิม
- [ ] **Step 4: รัน** `npm run typecheck` และ `npm test` → ผ่าน
- [ ] **Step 5: Stage** ไฟล์ของ task นี้

### Task 6: รูปลูกเต๋า + เอกสาร + เล่นจริง

**Files:**
- Modify: `scripts/dice/gen_textures.py`, `scripts/dice/blender_dice.py`, `scripts/dice/post_glow.py` (เพิ่ม `blockade`, `trap` ในรายการ + ไอคอน/สี)
- Create: `client/public/assets/dice/{blockade,trap}.{glb,png}` (ผลจากสคริปต์)
- Modify: `CLAUDE.md` (13 → 15 แบบ, ย่อหน้าความสามารถ + การส่ง state แยกที่นั่ง)

- [ ] **Step 1: สร้างรูป** รัน pipeline ตาม CLAUDE.md เฉพาะ id ใหม่ (`gen_textures` → `E:/Blender/blender.exe -b` + `blender_dice.py` → `post_glow`) ส่ง `blockade trap`; ไม่มี Blender = ข้าม (หน้าเลือกใช้อีโมจิสำรอง) และแจ้งผู้ใช้
- [ ] **Step 2: อัปเดต CLAUDE.md**
- [ ] **Step 3: เล่นจริง** `npm run dev` + Playwright (Chrome): 2 แท็บ, หน้าเลือกเต๋า 15 ใบที่ 1600×900 และ 375×812 ไม่มี overflow; ใช้ปิดด่าน (เห็นเครื่องหมายทั้งสองแท็บ), วางกับดัก (แท็บอื่นไม่เห็นเครื่องหมาย/ตัวเลขคูลดาวน์, devtools ไม่มี `trap` ใน state), ให้อีกแท็บลงกับดัก (แอนิเมชัน + ข้อความ), reload กลางเกม
- [ ] **Step 4: รัน** `npm run typecheck`, `npm test`, `npm run build` → ผ่าน
- [ ] **Step 5: Stage** แล้วถามผู้ใช้ก่อน commit (แยกจากงาน pickDice ที่ค้าง)
