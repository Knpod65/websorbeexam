/**
 * Live.js — ตารางสอบรวมที่ทุกคนเห็น และการอัพเดทแบบใกล้เรียลไทม์
 * ────────────────────────────────────────────────────────────────────────
 * ⚠️ ข้อจำกัดของ Google Apps Script ที่ต้องยอมรับตั้งแต่ต้น
 *   Apps Script ส่งข้อมูลมาหาเบราว์เซอร์เองไม่ได้ (ไม่มี websocket / server push)
 *   "เรียลไทม์" ที่ทำได้จริงคือ "ฝั่งเบราว์เซอร์ถามซ้ำเป็นระยะ"
 *   ถ้าให้ทุกคนดึงตารางเต็มทุกครั้ง 81 คน × ทุกนาที = อ่านชีตวันละหลายหมื่นครั้ง
 *   ระบบจะช้าและชนโควต้าเวลาทำงานของ Apps Script
 *
 * วิธีที่ใช้จึงเป็นสองจังหวะ
 *   1. ถามแค่ "เลขรุ่น" (apiGetLiveStamp) — อ่าน Script Property ใบเดียว เร็วมาก
 *      ทุกจุดที่แก้เวรจะ bumpLiveStamp_() ให้เลขนี้เปลี่ยน
 *   2. เลขเปลี่ยนเมื่อไหร่ ค่อยดึงตารางเต็ม (apiGetExamBoard) ซึ่งมี cache 30 วิ
 *      ร่วมกันทั้งระบบ — 81 คนเปิดพร้อมกันก็อ่านชีตจริงแค่ครั้งเดียวต่อ 30 วินาที
 *
 * กติกาของตารางนี้ (เจ้าของระบบกำหนด)
 *   • ทุกคนเห็นได้ ไม่ใช่เฉพาะผู้ดูแล
 *   • เอาเวรที่อยู่ในมือแต่ละคน "แม้ยังไม่ได้ยืนยัน" ก็ขึ้น
 *   • เวรที่กำลังขอเปลี่ยนมือ ⭐ ยังขึ้นชื่อ "เจ้าของเดิม" อยู่
 *     เพราะเวรยังเป็นของเขาจริงๆ จนกว่าเขาจะเลือกว่าจะยกให้ใคร
 *     (ผู้อาสามีได้หลายคน เจ้าของเวรเป็นคนตัดสิน ไม่ใช่ใครกดก่อนได้ก่อน)
 *     ติดป้ายไว้เฉยๆ ว่ากำลังหาคนรับ เพื่อให้คนอื่นรู้ว่าช่องนี้อาจเปลี่ยน
 */

/** ชุดสถานะที่แปลว่า "เจ้าของกำลังหาคนรับแทน" — ยังขึ้นชื่อเขาอยู่ แต่ติดป้ายบอกไว้ */
const IN_FLIGHT_STATUS = ['ประกาศแลก', 'รอคู่แลกตอบ', 'มีคำขอเข้ามา', 'รอAdminอนุมัติ'];

/** สถานะที่ไม่ควรขึ้นตารางเลย */
const DEAD_STATUS = ['ยกเลิก', 'ปฏิเสธ'];

const LIVE_STAMP_KEY = 'exchangeExam.liveStamp';
const BOARD_CACHE_SEC = 30;

/**
 * เลื่อนเลขรุ่นของข้อมูล — เรียกทุกครั้งที่เวรเปลี่ยนมือ เปลี่ยนสถานะ หรือถูกจัดใหม่
 * ห้ามให้ฟังก์ชันนี้ทำให้งานหลักพัง จึงกลืน error ทิ้งแล้ว log ไว้
 */
function bumpLiveStamp_(reason) {
  try {
    PropertiesService.getScriptProperties()
      .setProperty(LIVE_STAMP_KEY, String(Date.now()));
    CacheService.getScriptCache().remove('board');
  } catch (e) {
    Logger.log('bumpLiveStamp_ failed: ' + e.message + ' (' + (reason || '') + ')');
  }
}

function liveStamp_() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty(LIVE_STAMP_KEY) || '0');
  } catch (e) {
    return '0';
  }
}

/**
 * ถามอย่างเดียวว่า "มีอะไรเปลี่ยนไหม" — ตัวนี้ถูกเรียกบ่อยที่สุดในระบบ
 * จึงต้องไม่แตะ Spreadsheet เลย
 */
function apiGetLiveStamp() {
  return guard_(function () {
    return { stamp: liveStamp_(), at: now_() };
  });
}

/** ตัวช่วยจัดข้อความบทบาทให้สั้นพอใส่ช่องตาราง */
const ROLE_SHORT = {
  'คุมสอบ': 'คุม', 'จ่ายข้อสอบ': 'จ่ายข้อสอบ',
  'เปิดห้อง': 'เปิดห้อง', 'อาจารย์คุมวิชาตนเอง': 'อาจารย์'
};

/**
 * ตารางสอบรวมทั้งรอบ — ใครคุมอะไร ที่ไหน เมื่อไหร่
 * ทุกคนที่ล็อกอินเข้ามาดูได้ เพราะต้องใช้ประสานงานกันเองหน้างาน
 */
function apiGetExamBoard(viewAs, sessionId) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    const session = sessionId || DEFAULT_SESSION;
    const stamp = liveStamp_();
    const cacheKey = 'board|' + session + '|' + stamp;

    const cache = CacheService.getScriptCache();
    let cached = null;
    try { cached = cache.get(cacheKey); } catch (e) { cached = null; }
    if (cached) {
      const hit = JSON.parse(cached);
      hit.fromCache = true;
      hit.me = v.subject.email;
      return hit;
    }

    const ctx = swapContext_(session);
    const live = ctx.duties.filter(function (d) {
      return DEAD_STATUS.indexOf(String(d.Status)) < 0;
    });

    // นับผู้อาสารับต่อเวร ครั้งเดียวจบ — ห้ามอ่านชีตซ้ำในลูป เพราะช้ามากบน Apps Script
    const offerCount = {};
    try {
      readSheet_(ctx.db, 'Swap_Offers').forEach(function (r) {
        if (String(r.Session_ID).trim() !== session) return;
        if (String(r.Status) !== 'รอเจ้าของเลือก') return;
        const k = String(r.Duty_ID);
        offerCount[k] = (offerCount[k] || 0) + 1;
      });
    } catch (e) { Logger.log('offer count skipped: ' + e.message); }

    // จัดกลุ่มตาม "วันสอบ + เวลาจริง" ไม่ใช่ตามตัวช่วง
    // เพราะสองวิชาที่อยู่ช่วงเดียวกันอาจเริ่มคนละเวลา
    const slots = {};
    live.forEach(function (d) {
      const w = dutyWindow_(d);
      const key = ymd_(d.Exam_Date) + '|' + w.start + '|' + w.end;
      if (!slots[key]) {
        slots[key] = {
          key: key, date: ymd_(d.Exam_Date), start: w.start, end: w.end,
          period: String(d.Period), weekday: Number(d.Weekday || 0),
          periodText: periodText_(d.Period, w.start, w.end),
          sections: {}, rooms: {}, people: []
        };
      }
      const s = slots[key];
      if (d.Section_Key && String(d.Section_Key) !== '—') s.sections[String(d.Section_Key)] = 1;
      if (d.Room_Code) s.rooms[String(d.Room_Code)] = 1;

      const status = String(d.Status);
      const flying = IN_FLIGHT_STATUS.indexOf(status) >= 0;

      const email = String(d.Email || '').toLowerCase();
      s.people.push({
        dutyId: String(d.Duty_ID),
        role: String(d.Role), roleShort: ROLE_SHORT[String(d.Role)] || String(d.Role),
        section: String(d.Section_Key || ''), room: String(d.Room_Code || ''),
        // ⭐ ขึ้นชื่อเจ้าของเดิมเสมอ แม้กำลังขอเปลี่ยนมือ
        //    เพราะจนกว่าเจ้าตัวจะเลือกผู้รับ เวรนี้ยังเป็นของเขาทุกประการ
        //    ถ้าซ่อนชื่อไว้ คนอื่นจะไม่รู้ว่าวันนั้นต้องประสานงานกับใคร
        email: email,
        name: personName_(ctx, email),
        settled: !flying,
        handingOver: flying,
        handoverNote: flying ? 'กำลังหาคนรับแทน — ยังเป็นเวรของเขาจนกว่าจะเลือกผู้รับ' : '',
        volunteers: flying ? (offerCount[String(d.Duty_ID)] || 0) : 0,
        status: status,
        // ยังไม่ยืนยัน = ยังนับเป็นของเขาอยู่ แค่เจ้าตัวยังไม่ได้กดรับทราบ
        confirmed: status === 'ยืนยันแล้ว',
        mine: email === v.subject.email
      });
    });

    const list = Object.keys(slots).map(function (k) {
      const s = slots[k];
      s.sections = Object.keys(s.sections).sort();
      s.rooms = Object.keys(s.rooms).sort();
      s.people.sort(function (a, b) {
        if (a.settled !== b.settled) return a.settled ? -1 : 1;
        return String(a.room).localeCompare(String(b.room)) ||
               String(a.name).localeCompare(String(b.name), 'th');
      });
      s.settledCount = s.people.filter(function (p) { return p.settled; }).length;
      s.confirmedCount = s.people.filter(function (p) { return p.confirmed; }).length;
      s.handingOverCount = s.people.filter(function (p) { return p.handingOver; }).length;
      return s;
    }).sort(function (a, b) {
      return a.date.localeCompare(b.date) || a.start.localeCompare(b.start);
    });

    const out = {
      session: session,
      sessionStatus: ctx.sess ? String(ctx.sess.Status) : '',
      stamp: stamp, builtAt: now_(),
      slots: list,
      totals: {
        slots: list.length,
        duties: live.length,
        settled: list.reduce(function (a, s) { return a + s.settledCount; }, 0),
        confirmed: list.reduce(function (a, s) { return a + s.confirmedCount; }, 0),
        handingOver: list.reduce(function (a, s) { return a + s.handingOverCount; }, 0)
      },
      fromCache: false,
      me: v.subject.email
    };

    // cache ใส่ได้สูงสุด 100KB ต่อ key — ตารางใหญ่กว่านั้นก็ไม่ต้อง cache
    try {
      const json = JSON.stringify(out);
      if (json.length < 95000) cache.put(cacheKey, json, BOARD_CACHE_SEC);
    } catch (e) {
      Logger.log('board cache skipped: ' + e.message);
    }
    return out;
  });
}
