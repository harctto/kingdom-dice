# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

เกม Kingdom Dice (เกมกระดานสไตล์ Monopoly) multiplayer (TypeScript strict, Three.js + Vite ไม่ใช้ React, Node ≥ 22 + `ws` + `tsx`) กฎการสร้างอยู่ใน `docs/game-kit/GAME-STARTER.md` (stack, netcode, ห้อง, Phase 1-4, Definition of Done) และสัญญาเชื่อมแพลตฟอร์ม NAKALITE อยู่ใน `docs/game-integration-guide.md` ไม่ใช่ git repo

## Commands

```bash
npm run dev          # server (tsx watch :2567, --dev) + Vite :5173 ; Vite proxy /ws → :2567
npm run typecheck    # tsc --noEmit
npm test             # tsx --test "shared/**/*.test.ts" "server/**/*.test.ts"
npx tsx --test server/room.test.ts                       # ไฟล์เดียว
npx tsx --test --test-name-pattern="auto start" server/room.test.ts   # เคสเดียว
npm run build && npm start    # server เดียวเสิร์ฟ dist/ + WS /ws
npm run bots -- <ROOMCODE> 2  # ผู้เล่นจริงผ่าน WebSocket เข้าห้องที่มีอยู่ (ไม่เล่น แค่ ready)
npm run e2e                   # ต้องเปิด npm run dev ก่อน: ผู้เล่นจริง 4 คนเล่นจนจบผ่าน `act`
node --experimental-strip-types --test docs/game-kit/naka-platform.test.ts   # test ของ kit
```

Windows: อย่าฆ่า `node.exe` ทั้งเครื่อง ปิด dev server ด้วย PID ที่ฟังพอร์ต 2567/5173 เท่านั้น

## สถาปัตยกรรม

สถานะ: **Phase 1-4 เสร็จ** (lobby/ห้อง/reconnect, rules engine, ต่อ server, ฉาก 3D + HUD, timer AFK, บอทเทรด, มือถือ) **เชื่อม NAKALITE แล้ว** (`PLATFORM=naka`, ดู "โหมด NAKALITE" ด้านล่าง). **เล่นได้เฉพาะ 4 คนพอดี** (`MIN_PLAYERS=MAX_PLAYERS=4` ใน `shared/constants.ts`; บอทเติมที่นั่งได้เฉพาะ `--dev`)

- `shared/` ใช้ร่วม server+client ห้าม import three/DOM/node: `constants.ts` (ตัวเลขปรับเกมที่เดียว), `protocol.ts` (`ClientMsg`/`ServerMsg` แบบ union ด้วย `t`)
- Rules engine (Phase 2): `types.ts` (state/action/event), `board.ts` (40 ช่อง, แก้ชื่อ/ราคาที่นี่), `cards.ts` (Chance/Chest 16+16), `rules.ts`. API: `createGame(ids, rng)`, `applyAction(state, action, rng)` → `{ok,state,events}|{ok:false,error}` (clone ก่อนแก้ ไม่ mutate state เดิม; invalid action = ไม่เปลี่ยนอะไร), `whoActs(s)` (ใครต้องเดินต่อ: ผู้เสนอเทรดตอบ/คนที่ถึงตาประมูล/ผู้เล่นปัจจุบัน), `publicState(s)` (ซ่อนลำดับสำรับไพ่ ก่อนส่ง client), `standings(s)` (rank ทุกคน ส่งแพลตฟอร์มได้: ผู้ชนะ 1, ที่เหลือตาม net worth เสมอ=rank เท่ากัน, คนล้มละลายเรียงกลับลำดับตกรอบ). `Rng` inject เข้ามา (`seededRng` สำหรับ test/บอท; server ต้องส่งตัวที่ใช้ `crypto.randomInt`)
- Phase ของ engine: `roll → buy → auction → rent → debt → end → over`; **rent** = ลงช่องคนอื่น: `payRent` หรือ `propose` เสนอซื้อช่องนั้น (เจ้าของตอบรับ = ไม่เสียค่าเช่า, ปฏิเสธ = ต้องจ่ายต่อ). สร้างบ้านได้เมื่อครบสี **หรือยืนอยู่บนช่องนั้น** (`buildBlocker()`; evenness/จำนองนับเฉพาะช่องของตัวเอง), บ้านย้ายตามช่องตอนเทรด, `buyoutPrice()` = ราคา + บ้านที่ต่อเติม ×2 ถ้าเจ้าของครบสี (ปุ่มเสนอซื้อ ×1/1.5/2 ของค่านี้).  เทรดเป็น `state.trade` แยก (ระหว่างมีเทรดค้าง action อื่นถูกบล็อก ยกเว้น forfeit). เหตุการณ์ทั้งหมดอยู่ใน `events` ให้ client ทำแอนิเมชัน
- กติกาอัพเกรด/จังหวะเกม: ไม่ครบสีอัพเกรดได้เฉพาะช่องที่ **เดินลงในตานี้** (`GameState.moved`; ต้นตายืนเฉย ๆ = blocker `land`) ครั้งเดียวต่อการลงช่อง ไม่บังคับสร้างเท่ากัน; ลง Go พอดี = อัพเกรดช่องไหนก็ได้ที่เป็นของตัวเอง; `payJail`/`useJailCard` ทอยให้อัตโนมัติ; ค่าเช่าถนนคูณ `RENT_BOOST` (1.5) ใน `board.ts` ให้เกมจบเร็วขึ้น; `Room` ตัดสินอันดับทันทีเมื่อไม่เหลือคนจริงที่ยังไม่ล้มละลาย (`noHumanAlive`); ข้อความ `room` มี `elapsedMs` สำหรับนาฬิกาเวลาเกม; platform รับผลได้ครั้งเดียวต่อ match ครบทุกคน จึงจ่ายรางวัลคนแพ้ก่อนเกมจบไม่ได้ (ต้องมี endpoint ใหม่จากทีม platform)
- กติกาที่ **ทำแบบย่อ**: ไม่มี Free Parking jackpot; ล้มละลายต่อธนาคาร = ทรัพย์สินกลับเป็นของว่าง (ไม่ประมูล); ล้มละลายต่อผู้เล่น = ไม่เสียค่าธรรมเนียม 10% ของที่จำนอง; ไพ่ birthday เก็บเท่าที่คนอื่นมี (ไม่เข้า debt); เทรดทำได้เฉพาะตาตัวเองใน phase roll/end
- `server/room.ts` — `Room` ถือ state ทั้งหมด (ที่นั่ง, host, ready, countdown, reconnect grace) **ไม่แตะ socket ตรง ๆ** ใช้ interface `Conn` และ clock ที่ inject ได้ → test ได้ด้วย fake conn/clock (`server/room.test.ts`). `rooms.ts` = `RoomManager` (โค้ดห้อง, quick match, จำกัดห้องต่อ IP). `index.ts` = http (dist/, กัน path traversal) + WebSocketServer + loop 10/s. `validate.ts` = parse/validate ทุกข้อความขาเข้า (ทิ้งถ้าผิด)
- Server↔เกม: `Room` ถือ `GameState`; client ส่ง `{t:'act', a}` (ไม่มี `by`: server ใส่จากที่นั่ง socket, `validate.ts` parse ทุก action) → `applyAction` → broadcast `{t:'game', state: publicState, events}`. ที่นั่งบอท/คนที่ออก/หลุดเกิน grace เล่นด้วย `server/bot.ts` (`chooseAction(s, by, mem)`, หน่วง `BOT_DELAY_MS`; action พลาด → forfeit กันค้าง; บอทเสนอเทรดซื้อช่องสุดท้ายของชุดสี (cooldown 8 ตา ผ่าน `BotMemory` ที่ Room ถือ) และตอบเทรดด้วย `tradeGain`). **Timer AFK**: `Room` ตั้ง `turnAt` = `TURN_SEC` (30 วิ) ทุก commit; ผู้ถึงตาไม่ action ทัน → `seat.afk++` + `seat.autoTurn=turn` บอทเล่นแทนจนจบตา; หมดเวลาติดกัน `AFK_STRIKES_MAX` (3) ครั้ง = กลายเป็นบอทถาวร; `act()` ใด ๆ รีเซ็ต `afk`. ข้อความ `game` มี `turnMs` (ไม่มี = บอทเล่นอยู่) client แสดง `.turn-timer`. เกมจบ → `finish()` → `standings()` ผ่าน `onResult` ครั้งเดียว (ตอนนี้ log ผ่าน `LocalAdapter.saveResult`; ที่ต่อ Naka คือจุดนี้). Rate limit 30 msg/วินาที/socket (เกินถูกตัดด้วยรหัส 1008)
- Client 3D (`client/src/game/`, โหลดแบบ lazy): `scene.ts` (Three.js: บอร์ด/ฉาก/ตัวหมาก/เต๋า/ธง/บ้าน, `frame()` จัดกล้องตามจอ), `view.ts` (คิว state+events → แอนิเมชันทีละ event → `sync` → HUD), `hud.ts` (DOM overlay ทั้งหมด), `layout.ts` (พิกัดช่อง, สี/ตัวละครตามที่นั่ง 0-3), `tileTexture.ts`, `assets.ts`. Assets KayKit CC0 ใน `client/public/assets/` (chars, anims, hex). `decor.ts` = ฉากนอกบอร์ด (พื้น hex หญ้า/แม่น้ำ/บ่อด้วย InstancedMesh, ท้องฟ้า shader, หอคอยมุม, รั้ว, ป่า/เขา/ค่าย, เมฆ). กล้อง: `framePose()` = ท่ามาตรฐานตามขนาดจอ, `resetCamera()` (ปุ่ม ↺ / กด R), `followWhile(id, action)` ซูมตามตัวละครระหว่างเดิน/กระโดดแล้วซูมออก (ปิด OrbitControls ชั่วคราว), `addMarker(me)` ลูกศร+วงแหวน+ป้าย YOU เหนือตัวละครเรา. ธีม UI ยุคกลางอยู่ `client/src/medieval.css` (override `style.css`; ใช้ Write ไม่ใช่ heredoc ตอนแก้ไฟล์ CSS/TS ยาว ๆ เพราะเชลล์ล้ม). Dev: `window.__scene` เข้าถึง GameScene ได้ใน console

- เสียง: `client/src/audio.ts` (`sfx`) เอฟเฟกต์สังเคราะห์ด้วย Web Audio (ไม่มีไฟล์) ; เพลงพื้นหลังเป็นไฟล์ wav ใน `client/public/assets/bgMusic/` (10 ไฟล์ ~290MB) สุ่มเล่นต่อเนื่องไม่ซ้ำเพลงเดิมติดกัน (`BG_TRACKS` ใน audio.ts ต้องแก้เองเมื่อเพิ่ม/ลบไฟล์) ผ่าน `<audio>` สตรีม → MediaElementSource → `mus`. ไม่มี ambient. `server/index.ts` เสิร์ฟ dist แบบสตรีม + Range (ไฟล์ใหญ่). กราฟ master → `fx` / `mus`. `unlock()` ต้องเรียกจาก gesture (`main.ts` ทำที่ pointerdown/keydown + `startMusic()`). ปุ่มเสียง (`t-sound`) ปิดทั้งหมด, ปุ่มเพลง (`t-music`) ปิดแค่เพลง, กด M = เพลง; ค่าเก็บใน localStorage `monopoly.mute` / `monopoly.music`. cue ผูกกับ events ใน `game/view.ts`; dev: `window.__sfx`
- ฉาก/ฟอนต์: ขนาดบอร์ดทั้งหมดคูณผ่าน `SC` ใน `layout.ts` (ช่องมุม 3.0 / ด้าน 2.0×3.0). ข้อความบนช่อง (`tileTexture.ts`) ใช้ขนาดตัวอักษรเดียวกันทุกช่อง (`computeSizes()` แคชต่อภาษา, bold 800, wrap ตามภาษา: en/ko ตัดคำด้วยขีดแบบสมดุล, th/zh/ja แบ่งตาม grapheme, คำบนช่องมุมไม่ตัด); ไทยใช้ Kanit (`canvasFontSans()` + @fontsource/kanit)
- i18n (5 ภาษา en/zh/ja/ko/th): `client/src/i18n.ts` (`t(key,params)`, `sqName(i)`, `cardText(deck,id)`, `tr(serverError)`, `setLang/onLang`, `canvasFont`) + `client/src/locales/*.ts` (en เป็นหลัก: ภาษาอื่นขาด key จะ fallback en; มีชื่อ 40 ช่อง + ไพ่ 32 ใบ). ข้อความใหม่ทุกจุดต้องผ่าน `t()` และเติมครบ 5 ไฟล์. เปลี่ยนภาษา → HUD วาดใหม่ + `scene.relabel()` วาดป้ายบนกระดานใหม่
- รูปใน HUD ตัดจาก `client/public/assets/UI.jpg` จริง: ลายตารางหมากรุกในรูปเป็นสีเทา 2 โทน (~25 กับ ~46) ลบเป็นโปร่งใสด้วยการ key สี + ตัดขอบเข้มเทา + เก็บเฉพาะก้อนใหญ่ ได้ PNG 35 ชิ้นใน `client/public/assets/ui/` (bar_*, scroll_*, btn_*, ib_*, frame_*, plaque ฯลฯ) สคริปต์ตัดไม่ได้เก็บใน repo (พิกัดตัดอ้างอิงรูป 2400x1792). CSS: `hud-img.css` (จอ >1000px: แบนเนอร์ผู้เล่นเรียงตั้งซ้ายเป็นรูปแท่งไม้ ตัวเลขวางลงช่องในรูป, Chronicles ขวา; จอเล็ก: แถบ CSS กะทัดรัด); ปุ่มแผงล่างมี variant seal/scroll/shield/swords/iron (`plank()` ใน hud.ts); กรอบทอง/ไม้ใช้ `border-image`
- HUD ใหม่ตาม reference `client/public/assets/UI.jpg` (ส่วนที่ไม่ใช่รูปคือ SVG วาดเอง) (sprite sheet ตัดใช้ตรง ๆ ไม่ได้ เพราะลายตารางฝังในรูป จึงวาดเอง): `game/hud.ts` + `game/icons.ts` (SVG วาดเอง) + `hud.css`; ฟอนต์ฝังด้วย `@fontsource/cinzel` (หัวข้อ/ป้ายกระดาน) + `@fontsource/sarabun` (UI + ไทย), CJK ใช้ฟอนต์ระบบ. ลำดับแอนิเมชันตอนทอย (`view.ts`): `diceCam` ซูมเข้าเต๋า → `rollDice` (2.2 วิ) → `showDice` เลขเด้ง → `followWhile` ตามตัวละครเดิน → `showPlace` ชื่อช่องกลางจอ → ซูมออก (`endDiceCam`/ท่ามาตรฐาน)
- ฉากนอกบอร์ด (`decor.ts`) เปลี่ยนเป็น: ทุ่งหญ้าเรียบมีลาย canvas (`grassMaterial`) + ลานหินปูพื้นใต้บอร์ด + ถนนดิน + แม่น้ำ/บ่อแบบแถบน้ำ (ไม่ใช้กระเบื้อง hex หญ้าแล้ว เพราะไม่เข้ากับบอร์ดสี่เหลี่ยม)
- ที่นั่ง: id คงที่ตลอดห้อง; หลุด → รอ `RECONNECT_GRACE_SEC` แล้ว lobby = ลบที่นั่ง / playing = กลายเป็นบอทถาวร. `resume` ด้วย token (เก็บใน `sessionStorage`) แท็บเก่าถูกปิด; `disconnect(seat, conn)` เมินถ้า conn ไม่ใช่ตัวปัจจุบัน
- Quick-play room = `auto` (host = -1, ไม่มี host action): เริ่มเองเมื่อเต็มหรือนับถอยหลังหลังมี ≥2 คน แล้วเติมบอท. Room ปกติ host กด Start เมื่อทุกคน ready
- `server/platform/` — `adapter.ts` (interface `PlatformAdapter` + `LocalAdapter`), `create.ts` (`createAdapter(PLATFORM)`), `naka.ts` (`NakaAdapter`: identify/roster/`reportMatch`, flush ผลค้างทุกนาที), `naka-platform.ts` (kit คัดลอกจาก `docs/game-kit/`, แก้เฉพาะ type 1 จุด). ห้ามเขียนชื่อแพลตฟอร์มใน game logic
- **โหมด NAKALITE** (`PLATFORM=naka` + env `NAKA_API_URL`, `NAKA_SERVER_KEY` ฝั่ง server เท่านั้น, `NAKA_PENDING_FILE`): client อ่าน `#token` (ลบจาก address bar ทันที) แล้วส่ง `{t:'join', mode:'naka', token}` → `adapter.identify` → `RoomManager.joinMatch` (ห้องเดียวต่อ session, `Room.initMatch` จองที่นั่งตาม roster, ไม่มีรหัสห้อง/ready/host/rematch). เริ่มเองเมื่อ roster มาครบ หรือรอครบ `MATCH_WAIT_SEC` (30 วิ) แล้วคนที่ไม่มาให้บอทเล่นแทน; **ที่นั่งว่างเติมบอทให้ครบ 4 เสมอ** (ไม่ผูกกับ `allowBots`). จบเกม → `reportMatch` ครั้งเดียว: เฉพาะผู้เล่นใน roster (บอทไม่ถูกส่ง) อันดับนับใหม่เฉพาะคนใน roster (เสมอ = เลขเท่ากัน) คนที่ออกกลางเกมอยู่ในผลด้วยอันดับจริง. เปิดลิงก์ซ้ำ = ที่นั่งเดิม แท็บเก่าถูกปิด (ที่นั่งที่บอทรับไปแล้วขอคืนได้). Client ส่ง `postMessage` `ready`/`ended`/`leave` ผ่าน `client/src/naka-platform.client.ts`. ทดสอบ: `npm run naka:smoke` (platform ปลอม + server จริง + ผู้เล่น 2 คน), `npx tsx scripts/naka-smoke.ts --serve` เปิดไว้ลองด้วยเบราว์เซอร์ (พอร์ต 3902). ยังต้องทำกับ platform จริง: ขอ server key, ตั้ง Game address/players max=4, deploy เป็นโปรเซสยาวบน https
- `client/src/` — `net.ts` (WS + backoff reconnect + ping), `main.ts` (state + resume), `lobby.ts` (เมนู/ห้องรอ/placeholder), `dom.ts` (`h()` สร้าง DOM ด้วย textContent ไม่ใช้ innerHTML กับชื่อผู้เล่น). Client แสดงผล+ส่ง input เท่านั้น server ตัดสินทุกอย่าง
- ไฟล์ import กันด้วย `.ts` extension และ relative path (ไม่มี alias)

## กฎจาก docs ที่ต้องไม่ลืม

- แต่ละ Phase จบต้อง typecheck + test + เล่นจริงใน browser (2 แท็บ, reload กลางเกม, มือถือ)
- สุ่มด้วย `crypto.randomInt` ที่ server เท่านั้น; ข้อมูลลับส่งเฉพาะคนที่ควรเห็น
- Naka: ห้ามมี secret ใน client bundle (`VITE_*` = public); game server ต้อง host แบบโปรเซสยาว ไม่ใช่ serverless

## Deploy (Render)

- Service: `kingdom-dice` (https://kingdom-dice.onrender.com, Render workspace "Thanawut's workspace", region singapore, auto-deploy จาก `main` ของ GitHub private repo `harctto/kingdom-dice`). Build: `npm install --include=dev && npm run build` · Start: `npm start`
- **กฎ: ทุกครั้งที่ deploy ขึ้น production เพื่อใช้กับ NAKALITE ต้องตั้ง env ให้ครบ 3 ตัวบน Render ก่อน (ถ้าขาด server จะไม่เข้าโหมด platform หรือ throw ตอนสตาร์ต):**
  - `PLATFORM=naka`
  - `NAKA_API_URL` (dev/staging: `https://naka-lite-api.naka.bot/api`, production: ยังไม่มี ถามทีม platform)
  - `NAKA_SERVER_KEY` (`gsk_...` จาก Admin → Games → Game server key; ใส่เป็น env บน Render เท่านั้น ห้ามใส่ใน repo/`.env.example`/client/log/แชท)
- env อื่นที่ต้องมีเสมอ: `TRUST_PROXY=1`, `NODE_VERSION=22`; ผลที่ส่งไม่สำเร็จเก็บที่ `NAKA_PENDING_FILE` (ค่าเริ่มต้น `.naka-pending.json`) ซึ่งหายเมื่อ deploy/รีสตาร์ตถ้าไม่มี Persistent Disk → ตั้งให้ชี้ไปที่ดิสก์ถาวรเมื่อใช้จริง
- `PLATFORM=local` (ค่าที่ตั้งไว้ตอนนี้) = โหมดเล่นเอง มีเมนู/ห้อง ผู้เล่นต้องครบ 4 คนจริง ไม่มีบอทเติม ใช้ทดสอบเท่านั้น ไม่ใช่โหมด NAKALITE
- แผน Free หลับเมื่อไม่มีผู้ใช้ ไม่เหมาะกับ NAKALITE จริง ให้ใช้ Starter ขึ้นไป
- หลังตั้ง env/deploy: เช็ก log ว่าขึ้น `platform=naka` และไม่มี `[naka] SERVER KEY REJECTED`, ลองเปิดลิงก์ launch จาก platform แล้วดู `npm run naka:smoke` เป็นแบบอ้างอิงพฤติกรรม
