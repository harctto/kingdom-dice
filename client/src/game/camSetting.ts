/** ตั้งค่า "กล้องซูมตามอัตโนมัติ" (ซูมเข้าเต๋า / ตามตัวหมากตอนเดิน / ช่องที่กำลังประมูล) — ค่าเริ่มต้นเปิด จำค่าไว้ใน localStorage */
const KEY = 'kingdom.camFollow';

let on = true;
try {
  on = localStorage.getItem(KEY) !== '0';
} catch {
  /* ไม่มี storage ก็ใช้ได้ ใช้ค่าเริ่มต้น (เปิด) */
}

export const camFollow = {
  get: (): boolean => on,
  set(v: boolean): void {
    on = v;
    try {
      localStorage.setItem(KEY, v ? '1' : '0');
    } catch {
      /* จำค่าไม่ได้ แต่ยังมีผลในเซสชันนี้ */
    }
  },
};
