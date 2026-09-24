/**
 * Swap.js — เครื่องยนต์ "ยกเวรให้"
 * ────────────────────────────────────────────────────────────────────────
 * โมเดลเดียวของระบบ: ยกเวรให้ทางเดียว ไม่มีการแลก 1:1
 *   "แลก = ยกเวรให้คนที่ว่างไปทำแทน ไม่ได้เอาเวรของเขากลับมา"
 *
 * กติกาที่เจ้าของระบบยืนยันแล้ว (23 ก.ย. 2569)
 *  1. ยืนยันแล้ว = ยอมรับสิ่งที่มอบหมาย → ยกให้ไม่ได้
 *     ต้องกด "ยกเลิกยืนยัน" ก่อน เวรถึงจะกลับมายกให้ได้
 *  2. พนักงานยกเวรให้อาจารย์ได้ ตอนสับเปลี่ยนเวร (หลัง optimize)
 *     — optimize ไม่เคยจ่ายเวรเพิ่มให้อาจารย์ อาจารย์มีแต่เวรวิชาตัวเอง
 *  3. เวรอาจารย์คุมวิชาตนเอง ยกให้อาจารย์ "คนไหนก็ได้"
 *  4. เปิดห้อง — ยกทั้งวัน ให้ได้เฉพาะผู้เปิดห้องหมุนเวียนด้วยกัน
 *     จ่ายข้อสอบ — ให้ได้เฉพาะคนใน pool จ่ายข้อสอบ
 *  5. stack มี 2 ชั้น แยกกันเด็ดขาด
 *       stack ร่าง (Locked_Snapshot)  → ตรึงตอนล็อก ใช้ optimize รอบหน้า · การยกเวรไม่แตะ
 *       stack จริง (Final_Snapshot)   → งานที่ทำจริงหลังแลก ใช้เป็น log ให้ดูเฉยๆ
 *  6. คู่รับกดรับ = มีผลทันที  Admin เห็นเป็นรายการแจ้งให้ทราบว่ามีอะไรเปลี่ยน
 *  7. หลังปิดการแลก Admin ปรับตารางเองได้ แต่ต้องออกมาเป็นคำขอ a→b
 *     ขึ้นสถานะเหมือนคำขอปกติ ติดป้าย "โดยแอดมิน" — ไม่มีการแก้เงียบ
 */

// ── ช่วงเวลา ────────────────────────────────────────────────────────────
/**
 * เวลาสอบ "เริ่ม" ตกอยู่ในช่วงไหน — นี่คือกฎเดียวที่ใช้นับ stack
 * ขอบเขตต่อกันสนิท ไม่มีรู: เวลาเริ่มทุกค่าจะได้ช่วงเสมอ
 *   ก่อน 12:00 = เช้า · ก่อน 15:30 = บ่าย · ตั้งแต่ 15:30 = เย็น
 * เวลาตามระเบียบคือ 08:00 / 12:00 / 15:30 ซึ่งตกช่วงถูกต้องอยู่แล้ว
 * ⚠️ ใช้กับ "เวลาเริ่ม" เท่านั้น — การเช็คว่าใครว่างต้องใช้เวลาจริงทับกัน
 */
function periodOfStart_(hhmm) {
  const t = String(hhmm || '').slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(t)) return '';
  if (t < '12:00') return 'P1';
  if (t < '15:30') return 'P2';
  return 'P3';
}

/** เวลาเริ่มนี้ตรงตามระเบียบไหม — ไม่ตรงไม่ได้ผิด แต่ควรให้ Admin เห็น */
function isStandardStart_(hhmm) {
  return ['08:00', '12:00', '15:30'].indexOf(String(hhmm || '').slice(0, 5)) >= 0;
}

/** ป้ายที่คนอ่านเข้าใจ — ห้ามโชว์คำว่า P1/P2/P3 ลอยๆ บนหน้าจอ */
const PERIOD_LABEL = {
  P1: { short: 'เช้า',  time: '08:00–11:00', full: 'เช้า 08:00–11:00' },
  P2: { short: 'บ่าย',  time: '12:00–15:00', full: 'บ่าย 12:00–15:00' },
  P3: { short: 'เย็น',  time: '15:30–18:30', full: 'เย็น 15:30–18:30' }
};

/** ข้อความช่วงเวลาสำหรับแสดงผล — ใช้เวลาสอบจริงถ้ามี ไม่งั้นใช้เวลาช่วงตามระเบียบ */
function periodText_(period, startTime, endTime) {
  const lab = PERIOD_LABEL[String(period)] || { short: '', time: '' };
  const s = String(startTime || '').slice(0, 5);
  const e = String(endTime || '').slice(0, 5);
  if (s && e) return lab.short + ' ' + s + '–' + e;
  return lab.full || '';
}

/** นาทีจากเที่ยงคืน — ใช้เทียบเวลาจริง */
function mins_(hhmm) {
  const t = String(hhmm || '').slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(t)) return -1;
  return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
}

/** ช่วงเวลาจริงของเวรหนึ่งใบ — ถ้าไม่มีเวลาจริง ถอยไปใช้เวลาช่วงตามระเบียบ */
function dutyWindow_(d) {
  let s = String(d.Start_Time || '').slice(0, 5);
  let e = String(d.End_Time || '').slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(s) || !/^\d{2}:\d{2}$/.test(e)) {
    const fallback = PERIOD_TIME[String(d.Period)] || '';
    const parts = fallback.split('-');
    s = parts[0] || ''; e = parts[1] || '';
  }
  return { start: s, end: e, from: mins_(s), to: mins_(e) };
}

/** เวลาจริงสองช่วงทับกันไหม — แตะปลายชนปลายไม่นับว่าทับ */
function timeOverlap_(aFrom, aTo, bFrom, bTo) {
  if (aFrom < 0 || bFrom < 0) return false;
  return aFrom < bTo && bFrom < aTo;
}

// ── บริบทที่ใช้ตัดสิน ───────────────────────────────────────────────────
/** อ่านทุกอย่างที่ต้องใช้ตัดสินการยกเวรในรอบนี้ ครั้งเดียว */
function swapContext_(session) {
  const db = getDb_();
  const duties = readSheet_(db, 'Duties').filter(function (r) {
    return String(r.Session_ID).trim() === session && String(r.Status) !== 'ยกเลิก';
  });
  const contacts = {};
  readSheet_(db, 'Contacts').forEach(function (r) {
    contacts[String(r.Email).toLowerCase()] = r;
  });
  const settings = {};
  readSheet_(db, 'People_Settings').forEach(function (r) {
    settings[String(r.Email).toLowerCase()] = r;
  });
  const unavail = {};
  readSheet_(db, 'Unavailability').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    const k = String(r.Email).toLowerCase() + '|' + ymd_(r.Exam_Date);
    (unavail[k] = unavail[k] || []).push({ period: String(r.Period || ''), reason: String(r.Reason || '') });
  });
  const rooms = {};
  readSheet_(db, 'Session_Rooms').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    rooms[String(r.Room_Code)] = r;
  });
  const sess = readSheet_(db, 'Sessions').filter(function (r) {
    return String(r.Session_ID).trim() === session;
  })[0] || null;
  return { db: db, session: session, sess: sess, duties: duties,
           contacts: contacts, settings: settings, unavail: unavail, rooms: rooms };
}

function isTrue_(v) { return String(v).toUpperCase() === 'TRUE' || v === true; }

/** ชื่อที่ใช้เรียกคนในข้อความ — ถ้าไม่มีในฐานกลางใช้ชื่อที่ตั้งเพิ่ม */
function personName_(ctx, email) {
  const e = String(email || '').toLowerCase();
  const c = ctx.contacts[e];
  if (c && c.Name) return String(c.Name);
  const s = ctx.settings[e];
  if (s && s.Extra_Name) return String(s.Extra_Name);
  return e;
}

function personType_(ctx, email) {
  const c = ctx.contacts[String(email || '').toLowerCase()];
  return c ? String(c.Type || 'support') : 'support';
}

/** คนนี้แจ้งไม่ว่างวันนี้ช่วงนี้ไว้ไหม (ช่วงว่าง = ไม่ว่างทั้งวัน) */
function unavailReason_(ctx, email, date, period) {
  const rows = ctx.unavail[String(email).toLowerCase() + '|' + date] || [];
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].period || rows[i].period === period) return rows[i].reason || 'แจ้งไม่ว่าง';
  }
  return '';
}

/** เวรของคนนี้ที่ชนเวลาจริงกับช่วงที่ถาม */
function clashingDuty_(ctx, email, date, win, exceptId) {
  const e = String(email).toLowerCase();
  for (let i = 0; i < ctx.duties.length; i++) {
    const d = ctx.duties[i];
    if (String(d.Email).toLowerCase() !== e) continue;
    if (ymd_(d.Exam_Date) !== date) continue;
    if (exceptId && String(d.Duty_ID) === String(exceptId)) continue;
    const w = dutyWindow_(d);
    if (timeOverlap_(win.from, win.to, w.from, w.to)) return d;
  }
  return null;
}

function dutiesOfDay_(ctx, email, date) {
  const e = String(email).toLowerCase();
  return ctx.duties.filter(function (d) {
    return String(d.Email).toLowerCase() === e && ymd_(d.Exam_Date) === date;
  });
}

// ── กฎการยกเวร ─────────────────────────────────────────────────────────
/** ok = ยกให้ได้ · warn = ยกให้ได้แต่ต้องรู้ไว้ · block = ยกให้ไม่ได้ */
function V_(verdict, reason, fix) {
  return { verdict: verdict, reason: reason, fix: fix || '' };
}

/**
 * เวรใบนี้อยู่ในสภาพที่เจ้าตัวยกให้คนอื่นได้ไหม
 * แยกจาก giveCheck_ เพราะหน้าจอต้องบอกเหตุผลตั้งแต่ตอนเลือกเวร
 */
function canOfferDuty_(ctx, duty, byAdmin) {
  const st = String(duty.Status);
  if (st === 'ยกเลิก')
    return V_('block', 'เวรใบนี้ถูกยกเลิกไปแล้ว');
  if (st === 'ยืนยันแล้ว')
    return V_('block', 'ยืนยันแล้ว — การยืนยันคือการยอมรับเวรที่ได้รับมอบหมาย',
              'ถ้าจำเป็นต้องยกให้จริง กด "ยกเลิกยืนยัน" ที่การ์ดใบนี้ก่อน แล้วจึงยกให้ได้');
  if (st === 'รอคู่แลกตอบ' || st === 'ประกาศแลก' || st === 'มีคำขอเข้ามา')
    return V_('block', 'เวรใบนี้มีคำขอค้างอยู่แล้ว', 'รอให้คำขอเดิมจบ หรือกดยกเลิกคำขอเดิมก่อน');
  if (st === 'แลกสำเร็จ' || st === 'รับแทนสำเร็จ')
    return V_('block', 'เวรใบนี้ถูกยกให้คนอื่นไปแล้ว');

  const status = ctx.sess ? String(ctx.sess.Status) : '';
  if (!byAdmin && status !== 'Swap' && status !== 'Locked')
    return V_('block', 'ตอนนี้รอบสอบยังไม่เปิดให้ยกเวร (สถานะ: ' + (status || 'ไม่ทราบ') + ')',
              'รอให้ผู้ดูแลล็อกร่างและเปิดช่วงแลกเวรก่อน');
  return V_('ok', '');
}

/**
 * ยกเวรใบนี้ให้คนนี้ได้ไหม — ตัวตัดสินกลาง ใช้ทั้งฝั่งหน้าจอและฝั่งบันทึกจริง
 * ทุกคำตอบต้องมีเหตุผลเป็นประโยคที่คนอ่านรู้เรื่อง ไม่มีการคืนค่าว่าง
 */
function giveCheck_(ctx, duty, toEmail, byAdmin) {
  const to = String(toEmail || '').toLowerCase();
  const from = String(duty.Email || '').toLowerCase();
  const date = ymd_(duty.Exam_Date);
  const win = dutyWindow_(duty);
  const role = String(duty.Role);
  const name = personName_(ctx, to);
  const set = ctx.settings[to] || {};
  const type = personType_(ctx, to);

  if (!to) return V_('block', 'ยังไม่ได้เลือกคนรับ');
  if (to === from) return V_('block', 'เป็นเวรของคนนี้อยู่แล้ว');
  if (ctx.settings[to] && !isTrue_(set.Active) && String(set.Active) !== '')
    return V_('block', name + ' ถูกปิดการใช้งานอยู่', 'ให้ผู้ดูแลเปิดสถานะใช้งานที่หน้าจัดการคนก่อน');

  // ── สิทธิ์ตามบทบาทของเวร ──
  if (role === 'เปิดห้อง') {
    if (!isTrue_(set.Opener_Rotation))
      return V_('block', name + ' ไม่ได้อยู่ในรอบหมุนเวียนผู้เปิดห้อง',
                'เวรเปิดห้องยกให้ได้เฉพาะผู้เปิดห้องด้วยกันเท่านั้น');
    const busyAll = dutiesOfDay_(ctx, to, date);
    if (busyAll.length)
      return V_('block', name + ' ไม่ว่างทั้งวัน — มีเวรอยู่แล้ว ' + busyAll.length + ' รายการใน ' + date,
                'เวรเปิดห้องนับเป็นงานทั้งวัน จึงต้องยกให้คนที่ว่างทั้งวันเท่านั้น');
    return V_('ok', 'ยกเวรเปิดห้อง "ทั้งวัน" ' + date + ' ให้ ' + name);
  }

  if (role === 'จ่ายข้อสอบ' && !isTrue_(set.Distributor_Pool))
    return V_('block', name + ' ไม่ได้อยู่ในกลุ่มผู้จ่ายข้อสอบ',
              'เวรจ่ายข้อสอบยกให้ได้เฉพาะคนในกลุ่มจ่ายข้อสอบเท่านั้น');

  if (role === 'อาจารย์คุมวิชาตนเอง' && type !== 'faculty')
    return V_('block', name + ' เป็นพนักงาน — รับเวรที่อาจารย์คุมวิชาของตนเองไม่ได้',
              'เวรแบบนี้ยกให้อาจารย์ท่านอื่นได้ทุกท่าน แต่ยกให้พนักงานไม่ได้');

  if (role === 'คุมสอบ' && type !== 'faculty' && !isTrue_(set.Invig_Eligible))
    return V_('block', name + ' ไม่มีสิทธิ์คุมสอบ (ตั้งค่าไว้ว่าคุมสอบไม่ได้)',
              'บางคนรับหน้าที่เปิดห้องอย่างเดียว ให้เลือกคนอื่นที่คุมสอบได้');

  // ── ว่างจริงไหม (เทียบเวลาสอบจริง ไม่ใช่ช่วง) ──
  const leave = unavailReason_(ctx, to, date, String(duty.Period));
  if (leave)
    return V_('block', name + ' แจ้งไม่ว่างวันนี้ไว้แล้ว (' + leave + ')',
              'เลือกคนอื่น หรือให้เจ้าตัวแก้วันไม่ว่างของตัวเองก่อน');

  const clash = clashingDuty_(ctx, to, date, win, null);
  if (clash) {
    const cw = dutyWindow_(clash);
    return V_('block', name + ' ไม่ว่างช่วงนี้ — มีเวร ' + String(clash.Role) +
              ' ' + cw.start + '–' + cw.end + ' ซึ่งทับเวลากัน',
              'เวลาสอบจริงของสองรายการนี้ทับกัน จึงรับพร้อมกันไม่ได้');
  }

  // ── รับได้ แต่มีเรื่องที่ควรรู้ ──
  const dayDuties = dutiesOfDay_(ctx, to, date);
  const site = (ctx.rooms[String(duty.Room_Code)] || {}).Zone || '';
  for (let i = 0; i < dayDuties.length; i++) {
    const w = dutyWindow_(dayDuties[i]);
    const gap = Math.min(Math.abs(w.from - win.to), Math.abs(win.from - w.to));
    const otherSite = (ctx.rooms[String(dayDuties[i].Room_Code)] || {}).Zone || '';
    if (gap <= 90 && site && otherSite && site !== otherSite) {
      return V_('warn', name + ' ต้องย้ายตึกระหว่างสองเวรที่ติดกันในวันเดียว (' +
                otherSite + ' → ' + site + ' ห่างกัน ' + gap + ' นาที)',
                'ยกให้ได้ แต่ควรบอกเขาไว้ก่อนว่าต้องเดินข้ามตึก');
    }
  }
  if (dayDuties.length + 1 >= 3)
    return V_('warn', name + ' จะมีเวรครบ 3 ช่วงในวันเดียว (' + date + ')',
              'ยกให้ได้ เพราะการยกเวรเป็นความสมัครใจของผู้รับ แต่ถือว่าหนักสำหรับวันเดียว');

  const wd = Number(duty.Weekday || 0);
  if (wd >= 6)
    return V_('warn', name + ' ว่างและรับได้ · เวรนี้เป็นวันเสาร์-อาทิตย์',
              'ยกให้ได้ แต่ระบบจะนับเข้าสัดส่วนวันหยุดของผู้รับในตารางงานจริง');

  return V_('ok', name + ' ว่างช่วงนี้และมีสิทธิ์รับเวร' + role);
}

// ── endpoint: ใครรับเวรใบนี้ได้บ้าง ─────────────────────────────────────
/**
 * เลือกเวรของตัวเองก่อน → ได้รายชื่อคนที่รับได้จริง เรียงคนที่เหมาะที่สุดขึ้นก่อน
 * คนที่รับไม่ได้ก็ส่งกลับไปด้วย พร้อมเหตุผล — เพื่อไม่ให้ผู้ใช้เดาว่าทำไมไม่มีชื่อ
 */
function apiGetGiveCandidates(viewAs, sessionId, dutyId) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    const session = sessionId || DEFAULT_SESSION;
    const ctx = swapContext_(session);
    const duty = ctx.duties.filter(function (d) {
      return String(d.Duty_ID) === String(dutyId);
    })[0];
    if (!duty) throw new Error('ไม่พบเวร ' + dutyId + ' ในรอบ ' + session);

    const isAdmin = v.actor.isAdmin;
    if (String(duty.Email).toLowerCase() !== v.subject.email && !isAdmin)
      throw new Error('เวรใบนี้ไม่ใช่ของคุณ จึงยกให้คนอื่นไม่ได้');

    const offer = canOfferDuty_(ctx, duty, isAdmin);
    const emails = {};
    Object.keys(ctx.contacts).forEach(function (e) { emails[e] = true; });
    Object.keys(ctx.settings).forEach(function (e) { emails[e] = true; });
    delete emails[String(duty.Email).toLowerCase()];

    const win = dutyWindow_(duty);
    const date = ymd_(duty.Exam_Date);
    const rank = { ok: 0, warn: 1, block: 2 };

    const list = Object.keys(emails).map(function (e) {
      const c = giveCheck_(ctx, duty, e, isAdmin);
      return {
        email: e,
        name: personName_(ctx, e),
        unit: String((ctx.contacts[e] || {}).Unit || (ctx.settings[e] || {}).Extra_Unit || ''),
        type: personType_(ctx, e),
        typeLabel: personType_(ctx, e) === 'faculty' ? 'อาจารย์' : 'พนักงาน',
        verdict: c.verdict, reason: c.reason, fix: c.fix,
        dutiesThatDay: dutiesOfDay_(ctx, e, date).length
      };
    }).sort(function (a, b) {
      if (rank[a.verdict] !== rank[b.verdict]) return rank[a.verdict] - rank[b.verdict];
      if (a.dutiesThatDay !== b.dutiesThatDay) return a.dutiesThatDay - b.dutiesThatDay;
      return a.name.localeCompare(b.name, 'th');
    });

    return {
      duty: {
        id: String(duty.Duty_ID), date: date, period: String(duty.Period),
        periodText: periodText_(duty.Period, win.start, win.end),
        start: win.start, end: win.end, role: String(duty.Role),
        section: String(duty.Section_Key || ''), room: String(duty.Room_Code || ''),
        status: String(duty.Status), owner: String(duty.Email).toLowerCase()
      },
      canOffer: offer.verdict !== 'block',
      offerReason: offer.reason, offerFix: offer.fix,
      candidates: list,
      countOk: list.filter(function (x) { return x.verdict === 'ok'; }).length,
      countWarn: list.filter(function (x) { return x.verdict === 'warn'; }).length,
      countBlock: list.filter(function (x) { return x.verdict === 'block'; }).length
    };
  });
}

/** ตารางของคนคนหนึ่งทั้งรอบ — ใช้วาดฝั่งขวาของหน้าเทียบตาราง */
function apiGetPersonGrid(viewAs, sessionId, email, compareDutyId) {
  return guard_(function () {
    requireUser_();
    const session = sessionId || DEFAULT_SESSION;
    const ctx = swapContext_(session);
    const e = String(email || '').toLowerCase();
    const cmp = compareDutyId ? ctx.duties.filter(function (d) {
      return String(d.Duty_ID) === String(compareDutyId);
    })[0] : null;

    const cells = ctx.duties.filter(function (d) {
      return String(d.Email).toLowerCase() === e;
    }).map(function (d) {
      const w = dutyWindow_(d);
      return {
        id: String(d.Duty_ID), date: ymd_(d.Exam_Date), period: String(d.Period),
        start: w.start, end: w.end, periodText: periodText_(d.Period, w.start, w.end),
        role: String(d.Role), section: String(d.Section_Key || ''),
        room: String(d.Room_Code || ''), status: String(d.Status)
      };
    });

    const verdict = cmp ? giveCheck_(ctx, cmp, e, false) : null;
    const leaves = [];
    Object.keys(ctx.unavail).forEach(function (k) {
      if (k.indexOf(e + '|') !== 0) return;
      ctx.unavail[k].forEach(function (u) {
        leaves.push({ date: k.split('|')[1], period: u.period, reason: u.reason });
      });
    });

    return {
      email: e, name: personName_(ctx, e), type: personType_(ctx, e),
      unit: String((ctx.contacts[e] || {}).Unit || ''),
      duties: cells, unavailable: leaves,
      target: cmp ? {
        date: ymd_(cmp.Exam_Date), period: String(cmp.Period),
        verdict: verdict.verdict, reason: verdict.reason, fix: verdict.fix
      } : null
    };
  });
}

// ── endpoint: ยกเลิกยืนยัน ──────────────────────────────────────────────
/**
 * ยืนยันแล้วจะยกเวรให้ไม่ได้ ต้องถอยกลับมาก่อน — ทำได้เฉพาะเจ้าตัว
 * บันทึก log ทุกครั้ง เพราะ Admin ต้องเห็นว่าใครถอนคำยืนยันไปแล้วบ้าง
 */
function apiUnconfirmDuty(viewAs, sessionId, dutyId, reason) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'unconfirmDuty');
    const session = sessionId || DEFAULT_SESSION;
    const why = clean_(reason, 300);
    if (!why) throw new Error('ต้องบอกเหตุผลที่ขอถอนคำยืนยัน เพื่อให้ผู้ดูแลเห็นที่มา');

    const ctx = swapContext_(session);
    const duty = ctx.duties.filter(function (d) {
      return String(d.Duty_ID) === String(dutyId);
    })[0];
    if (!duty) throw new Error('ไม่พบเวร ' + dutyId);
    if (String(duty.Email).toLowerCase() !== v.subject.email)
      throw new Error('ถอนคำยืนยันได้เฉพาะเวรของตัวเองเท่านั้น');
    if (String(duty.Status) !== 'ยืนยันแล้ว')
      throw new Error('เวรใบนี้ยังไม่ได้ยืนยัน จึงไม่ต้องถอน (สถานะตอนนี้: ' + duty.Status + ')');

    setDutyStatus_(ctx.db, dutyId, 'รอยืนยัน');
    logDutyEvent_(ctx.db, dutyId, 'reopen', v.actor.email,
                  String(duty.Email), '', '', 'ถอนคำยืนยัน: ' + why);
    audit_(v.actor.email, 'unconfirmDuty', dutyId, viewAs, why);
    return { dutyId: String(dutyId), status: 'รอยืนยัน',
             message: 'ถอนคำยืนยันแล้ว — ตอนนี้ยกเวรใบนี้ให้คนอื่นได้' };
  });
}

// ── endpoint: ส่งคำขอยกเวรให้ ───────────────────────────────────────────
function apiCreateGive(viewAs, sessionId, dutyId, toEmail, message) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'createGive');
    const session = sessionId || DEFAULT_SESSION;
    const to = String(toEmail || '').toLowerCase();
    const msg = clean_(message, 500);
    const ctx = swapContext_(session);

    const duty = ctx.duties.filter(function (d) {
      return String(d.Duty_ID) === String(dutyId);
    })[0];
    if (!duty) throw new Error('ไม่พบเวร ' + dutyId);
    if (String(duty.Email).toLowerCase() !== v.subject.email)
      throw new Error('ยกให้ได้เฉพาะเวรของตัวเอง');

    const offer = canOfferDuty_(ctx, duty, false);
    if (offer.verdict === 'block')
      throw new Error(offer.reason + (offer.fix ? '\n\nทางแก้: ' + offer.fix : ''));

    const chk = giveCheck_(ctx, duty, to, false);
    if (chk.verdict === 'block')
      throw new Error(chk.reason + (chk.fix ? '\n\nทางแก้: ' + chk.fix : ''));

    const swapId = createSwapRow_(ctx.db, session, dutyId, v.subject.email, to, msg, '');
    setDutyStatus_(ctx.db, dutyId, 'รอคู่แลกตอบ');
    logDutyEvent_(ctx.db, dutyId, 'swap_out', v.actor.email,
                  v.subject.email, to, swapId, 'ส่งคำขอยกเวรให้ ' + personName_(ctx, to));
    audit_(v.actor.email, 'createGive', dutyId, viewAs, 'ให้ ' + to);

    return { swapId: swapId, verdict: chk.verdict, reason: chk.reason,
             message: 'ส่งคำขอแล้ว — รอ ' + personName_(ctx, to) + ' กดรับ' };
  });
}

// ── endpoint: ผู้รับตอบคำขอ ─────────────────────────────────────────────
/**
 * ผู้รับกดรับ = เวรย้ายทันที
 * Admin ไม่ได้เป็นด่านอนุมัติ แต่เห็นรายการนี้ในคิวเพื่อรู้ว่าตารางเปลี่ยนตรงไหน
 */
function apiRespondGive(viewAs, sessionId, swapId, accept, reason) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'respondGive');
    const session = sessionId || DEFAULT_SESSION;
    const ctx = swapContext_(session);
    const why = clean_(reason, 300);

    const sh = ctx.db.getSheetByName('Swap_Requests');
    const vals = sh.getDataRange().getValues();
    const col = {}; vals[0].forEach(function (n, i) { col[String(n)] = i; });
    let row = -1;
    for (let i = 1; i < vals.length; i++) {
      if (String(vals[i][col.Swap_ID]) === String(swapId)) { row = i; break; }
    }
    if (row < 0) throw new Error('ไม่พบคำขอ ' + swapId);
    if (String(vals[row][col.Counterpart]).toLowerCase() !== v.subject.email)
      throw new Error('คำขอนี้ไม่ได้ส่งถึงคุณ');
    if (String(vals[row][col.Status]) !== 'รอคู่แลกตอบ')
      throw new Error('คำขอนี้ตอบไปแล้ว (สถานะ: ' + vals[row][col.Status] + ')');

    const dutyId = String(vals[row][col.Duty_A]);
    const requester = String(vals[row][col.Requester]).toLowerCase();
    const duty = ctx.duties.filter(function (d) {
      return String(d.Duty_ID) === dutyId;
    })[0];
    if (!duty) throw new Error('ไม่พบเวรของคำขอนี้');

    if (!accept) {
      if (!why) throw new Error('ปฏิเสธต้องบอกเหตุผล เพื่อให้ผู้ขอรู้ว่าจะไปต่อทางไหน');
      sh.getRange(row + 1, col.Status + 1).setValue('ปฏิเสธ');
      sh.getRange(row + 1, col.Reason + 1).setValue(why);
      sh.getRange(row + 1, col.Counterpart_At + 1).setValue(now_());
      setDutyStatus_(ctx.db, dutyId, 'รอยืนยัน');
      logDutyEvent_(ctx.db, dutyId, 'flag', v.actor.email, requester,
                    v.subject.email, swapId, 'ปฏิเสธคำขอ: ' + why);
      audit_(v.actor.email, 'rejectGive', dutyId, viewAs, why);
      return { status: 'ปฏิเสธ', message: 'ปฏิเสธคำขอแล้ว — เวรกลับไปอยู่กับผู้ขอตามเดิม' };
    }

    // กฎอาจเปลี่ยนระหว่างที่คำขอค้างอยู่ — ตรวจซ้ำก่อนย้ายจริงเสมอ
    const chk = giveCheck_(ctx, duty, v.subject.email, false);
    if (chk.verdict === 'block')
      throw new Error('ตอนนี้รับเวรนี้ไม่ได้แล้ว — ' + chk.reason +
                      (chk.fix ? '\n\nทางแก้: ' + chk.fix : ''));

    moveDutyOwner_(ctx.db, dutyId, v.subject.email);
    setDutyStatus_(ctx.db, dutyId, 'รับแทนสำเร็จ');
    sh.getRange(row + 1, col.Status + 1).setValue('อนุมัติแล้ว');
    sh.getRange(row + 1, col.Counterpart_At + 1).setValue(now_());
    logDutyEvent_(ctx.db, dutyId, 'swap_in', v.actor.email, requester,
                  v.subject.email, swapId, 'รับเวรแทน — มีผลทันที');
    audit_(v.actor.email, 'acceptGive', dutyId, viewAs, 'จาก ' + requester);

    return { status: 'อนุมัติแล้ว', verdict: chk.verdict, reason: chk.reason,
             message: 'รับเวรแล้ว เวรย้ายมาเป็นของคุณทันที\n' +
                      'stack ร่างของทั้งสองฝ่ายไม่เปลี่ยน — ตารางงานจริงของคุณ +1' };
  });
}

// ── endpoint: กระดานประกาศหาคนรับ ───────────────────────────────────────
/** ประกาศหาคนรับ โดยยังไม่เจาะจงตัวคน — ใครที่รับได้จะเห็นบนกระดาน */
function apiAnnounceDuty(viewAs, sessionId, dutyId, message) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'announceDuty');
    const session = sessionId || DEFAULT_SESSION;
    const ctx = swapContext_(session);
    const duty = ctx.duties.filter(function (d) {
      return String(d.Duty_ID) === String(dutyId);
    })[0];
    if (!duty) throw new Error('ไม่พบเวร ' + dutyId);
    if (String(duty.Email).toLowerCase() !== v.subject.email)
      throw new Error('ประกาศได้เฉพาะเวรของตัวเอง');
    const offer = canOfferDuty_(ctx, duty, false);
    if (offer.verdict === 'block')
      throw new Error(offer.reason + (offer.fix ? '\n\nทางแก้: ' + offer.fix : ''));

    const swapId = createSwapRow_(ctx.db, session, dutyId, v.subject.email, '',
                                  clean_(message, 500), '');
    setDutyStatus_(ctx.db, dutyId, 'ประกาศแลก');
    logDutyEvent_(ctx.db, dutyId, 'swap_out', v.actor.email, v.subject.email, '',
                  swapId, 'ประกาศหาคนรับแทน');
    audit_(v.actor.email, 'announceDuty', dutyId, viewAs, '');
    return { swapId: swapId, message: 'ประกาศแล้ว — คนที่ว่างช่วงนี้จะเห็นบนกระดาน' };
  });
}

/** รายการเวรที่ประกาศหาคนรับ พร้อมคำตัดสินว่า "ฉัน" รับได้ไหม */
function apiGetSwapBoard(viewAs, sessionId) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    const session = sessionId || DEFAULT_SESSION;
    const ctx = swapContext_(session);
    const me = v.subject.email;

    const open = readSheet_(ctx.db, 'Swap_Requests').filter(function (r) {
      return String(r.Session_ID).trim() === session &&
             String(r.Status) === 'รอคู่แลกตอบ' &&
             !String(r.Counterpart || '').trim();
    });

    return open.map(function (r) {
      const duty = ctx.duties.filter(function (d) {
        return String(d.Duty_ID) === String(r.Duty_A);
      })[0];
      if (!duty) return null;
      const w = dutyWindow_(duty);
      const chk = giveCheck_(ctx, duty, me, false);
      const owner = String(r.Requester).toLowerCase();
      const offers = offersOf_(ctx.db, String(r.Swap_ID))
        .filter(function (o) { return o.status === 'รอเจ้าของเลือก'; });
      const mineOffer = offers.filter(function (o) { return o.email === me; })[0];

      return {
        swapId: String(r.Swap_ID), dutyId: String(duty.Duty_ID),
        from: owner, fromName: personName_(ctx, owner),
        isMine: owner === me,          // ประกาศของเราเอง → เห็นรายชื่อผู้อาสาและเลือกได้
        date: ymd_(duty.Exam_Date), period: String(duty.Period),
        periodText: periodText_(duty.Period, w.start, w.end),
        role: String(duty.Role), section: String(duty.Section_Key || ''),
        room: String(duty.Room_Code || ''), message: String(r.Message || ''),
        volunteerCount: offers.length,
        iVolunteered: !!mineOffer,
        // รายชื่อผู้อาสาเปิดให้เฉพาะเจ้าของเวร — คนอื่นเห็นแค่จำนวน
        volunteers: owner === me ? offers.map(function (o) {
          const c = giveCheck_(ctx, duty, o.email, false);
          return { email: o.email, name: personName_(ctx, o.email),
                   type: personType_(ctx, o.email),
                   typeLabel: personType_(ctx, o.email) === 'faculty' ? 'อาจารย์' : 'พนักงาน',
                   message: o.message, at: o.at,
                   verdict: c.verdict, reason: c.reason, fix: c.fix,
                   dutiesThatDay: dutiesOfDay_(ctx, o.email, ymd_(duty.Exam_Date)).length };
        }) : [],
        canTake: chk.verdict !== 'block', verdict: chk.verdict,
        reason: chk.reason, fix: chk.fix
      };
    }).filter(function (x) { return !!x; });
  });
}

/**
 * อาสารับเวรจากกระดาน
 * ⭐ ไม่ใช่ "ใครกดก่อนได้ก่อน" — การกดตรงนี้คือการยกมือบอกว่าเรารับได้
 * เวรยังเป็นของเจ้าของเดิมทุกประการ จนกว่าเจ้าของจะเลือกว่าจะยกให้ใคร
 * เพราะบ่อยครั้งมีคนอาสาหลายคน แล้วเจ้าตัวอยากเลือกเอง
 */
function apiVolunteerForDuty(viewAs, sessionId, swapId, message) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'volunteerForDuty');
    const session = sessionId || DEFAULT_SESSION;
    const ctx = swapContext_(session);
    const me = v.subject.email;

    const swap = swapRow_(ctx.db, swapId);
    if (!swap) throw new Error('ไม่พบประกาศนี้');
    if (String(swap.val(swap.col.Status)) !== 'รอคู่แลกตอบ')
      throw new Error('ประกาศนี้จบไปแล้ว (สถานะ: ' + swap.val(swap.col.Status) + ')');
    if (String(swap.val(swap.col.Counterpart) || '').trim())
      throw new Error('ประกาศนี้เจ้าของเลือกคนรับไปแล้ว');

    const dutyId = String(swap.val(swap.col.Duty_A));
    const owner = String(swap.val(swap.col.Requester)).toLowerCase();
    if (owner === me) throw new Error('เป็นประกาศของคุณเอง');

    const duty = ctx.duties.filter(function (d) {
      return String(d.Duty_ID) === dutyId;
    })[0];
    if (!duty) throw new Error('ไม่พบเวรของประกาศนี้');

    const chk = giveCheck_(ctx, duty, me, false);
    if (chk.verdict === 'block')
      throw new Error('คุณรับเวรนี้ไม่ได้ — ' + chk.reason +
                      (chk.fix ? '\n\nทางแก้: ' + chk.fix : ''));

    const existing = offersOf_(ctx.db, swapId).filter(function (o) {
      return o.email === me && o.status === 'รอเจ้าของเลือก';
    });
    if (existing.length) throw new Error('คุณยกมืออาสารับเวรนี้ไว้แล้ว รอเจ้าของเลือก');

    const sh = ctx.db.getSheetByName('Swap_Offers');
    const id = 'OFR-' + Utilities.getUuid().slice(0, 8);
    sh.appendRow([id, String(swapId), session, dutyId, me,
                  clean_(message, 300), 'รอเจ้าของเลือก', now_(), '']);
    logDutyEvent_(ctx.db, dutyId, 'flag', v.actor.email, owner, me, swapId,
                  'ยกมืออาสารับเวรนี้');
    audit_(v.actor.email, 'volunteerForDuty', dutyId, viewAs, 'ประกาศ ' + swapId);
    bumpLiveStamp_('volunteer ' + swapId);

    return { offerId: id, verdict: chk.verdict, reason: chk.reason,
             message: 'ยกมือแล้ว — เวรยังเป็นของ ' + personName_(ctx, owner) +
                      ' อยู่ จนกว่าเขาจะเลือกว่าจะยกให้ใคร' };
  });
}

/** ถอนตัวจากการอาสา — ทำได้ตราบใดที่เจ้าของยังไม่เลือก */
function apiWithdrawVolunteer(viewAs, sessionId, swapId) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'withdrawVolunteer');
    const db = getDb_();
    const sh = db.getSheetByName('Swap_Offers');
    const vals = sh.getDataRange().getValues();
    const col = {}; vals[0].forEach(function (n, i) { col[String(n)] = i; });
    for (let i = 1; i < vals.length; i++) {
      if (String(vals[i][col.Swap_ID]) !== String(swapId)) continue;
      if (String(vals[i][col.Email]).toLowerCase() !== v.subject.email) continue;
      if (String(vals[i][col.Status]) !== 'รอเจ้าของเลือก') continue;
      sh.getRange(i + 1, col.Status + 1).setValue('ถอนตัว');
      sh.getRange(i + 1, col.Decided_At + 1).setValue(now_());
      audit_(v.actor.email, 'withdrawVolunteer', String(swapId), viewAs, '');
      bumpLiveStamp_('withdraw ' + swapId);
      return { message: 'ถอนตัวแล้ว' };
    }
    throw new Error('ไม่พบการอาสาของคุณในประกาศนี้ หรือเจ้าของตัดสินใจไปแล้ว');
  });
}

/**
 * เจ้าของเวรเลือกว่าจะยกให้ใคร — นี่คือจุดเดียวที่เวรย้ายมือจริง
 * คนที่ไม่ได้รับเลือกจะถูกปิดสถานะให้เรียบร้อย ไม่ปล่อยค้างให้เขารอเก้อ
 */
function apiChooseVolunteer(viewAs, sessionId, swapId, toEmail) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'chooseVolunteer');
    const session = sessionId || DEFAULT_SESSION;
    const to = String(toEmail || '').toLowerCase();
    const ctx = swapContext_(session);

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const swap = swapRow_(ctx.db, swapId);
      if (!swap) throw new Error('ไม่พบประกาศนี้');
      const owner = String(swap.val(swap.col.Requester)).toLowerCase();
      if (owner !== v.subject.email)
        throw new Error('เลือกผู้รับได้เฉพาะเจ้าของเวรเท่านั้น');
      if (String(swap.val(swap.col.Status)) !== 'รอคู่แลกตอบ')
        throw new Error('ประกาศนี้จบไปแล้ว');

      const dutyId = String(swap.val(swap.col.Duty_A));
      const duty = ctx.duties.filter(function (d) {
        return String(d.Duty_ID) === dutyId;
      })[0];
      if (!duty) throw new Error('ไม่พบเวรของประกาศนี้');

      const offers = offersOf_(ctx.db, swapId);
      const picked = offers.filter(function (o) {
        return o.email === to && o.status === 'รอเจ้าของเลือก';
      })[0];
      if (!picked) throw new Error('คนนี้ไม่ได้อยู่ในรายชื่อผู้อาสารับเวรนี้');

      // กฎอาจเปลี่ยนระหว่างรอ — ตรวจซ้ำก่อนย้ายจริงเสมอ
      const chk = giveCheck_(ctx, duty, to, false);
      if (chk.verdict === 'block')
        throw new Error('ตอนนี้ยกให้คนนี้ไม่ได้แล้ว — ' + chk.reason +
                        (chk.fix ? '\n\nทางแก้: ' + chk.fix : ''));

      const sh = ctx.db.getSheetByName('Swap_Offers');
      const vals = sh.getDataRange().getValues();
      const c = {}; vals[0].forEach(function (n, i) { c[String(n)] = i; });
      for (let i = 1; i < vals.length; i++) {
        if (String(vals[i][c.Swap_ID]) !== String(swapId)) continue;
        if (String(vals[i][c.Status]) !== 'รอเจ้าของเลือก') continue;
        const isPick = String(vals[i][c.Email]).toLowerCase() === to;
        sh.getRange(i + 1, c.Status + 1).setValue(isPick ? 'ได้รับเลือก' : 'ไม่ได้รับเลือก');
        sh.getRange(i + 1, c.Decided_At + 1).setValue(now_());
      }

      swap.set(swap.col.Counterpart, to);
      swap.set(swap.col.Status, 'อนุมัติแล้ว');
      swap.set(swap.col.Counterpart_At, now_());
      moveDutyOwner_(ctx.db, dutyId, to);
      setDutyStatus_(ctx.db, dutyId, 'รับแทนสำเร็จ');
      logDutyEvent_(ctx.db, dutyId, 'swap_in', v.actor.email, owner, to, swapId,
                    'เจ้าของเลือกผู้รับจากผู้อาสา ' + offers.length + ' คน');
      audit_(v.actor.email, 'chooseVolunteer', dutyId, viewAs, 'ให้ ' + to);

      const others = offers.length - 1;
      return { verdict: chk.verdict, reason: chk.reason,
               message: 'ยกเวรให้ ' + personName_(ctx, to) + ' แล้ว' +
                        (others > 0 ? ' · แจ้งผู้อาสาอีก ' + others +
                         ' คนว่าไม่ได้รับเลือกเรียบร้อย' : '') };
    } finally {
      lock.releaseLock();
    }
  });
}

/** ผู้อาสาทั้งหมดของประกาศหนึ่ง */
function offersOf_(db, swapId) {
  const sh = db.getSheetByName('Swap_Offers');
  if (!sh) return [];
  return readSheet_(db, 'Swap_Offers').filter(function (r) {
    return String(r.Swap_ID) === String(swapId);
  }).map(function (r) {
    return { id: String(r.Offer_ID), email: String(r.Email).toLowerCase(),
             message: String(r.Message || ''), status: String(r.Status),
             at: String(r.Created_At || '') };
  });
}

/** หาแถวคำขอใน Swap_Requests แล้วคืนตัวช่วยอ่าน/เขียนแถวนั้น */
function swapRow_(db, swapId) {
  const sh = db.getSheetByName('Swap_Requests');
  const vals = sh.getDataRange().getValues();
  const col = {}; vals[0].forEach(function (n, i) { col[String(n)] = i; });
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][col.Swap_ID]) !== String(swapId)) continue;
    const row = i;
    return {
      col: col, row: row,
      val: function (ci) { return vals[row][ci]; },
      set: function (ci, value) { sh.getRange(row + 1, ci + 1).setValue(value); }
    };
  }
  return null;
}

// ── endpoint: Admin ปรับตารางหลังปิดการแลก ──────────────────────────────
/**
 * Admin ย้ายเวรจาก a ไป b ได้ แต่ต้องออกมาเป็นคำขอที่เห็นได้เหมือนคำขอปกติ
 * ติดป้าย "โดยแอดมิน" ไว้ชัด — ระบบนี้ไม่มีการแก้ตารางแบบเงียบ
 */
function apiAdminReassign(viewAs, sessionId, dutyId, toEmail, reason) {
  return guardCap_('admin', function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'adminReassign');
    const session = sessionId || DEFAULT_SESSION;
    const to = String(toEmail || '').toLowerCase();
    const why = clean_(reason, 500);
    if (!why) throw new Error('ต้องบอกเหตุผลที่ผู้ดูแลย้ายเวรนี้ เพื่อให้ทุกฝ่ายเห็นที่มา');

    const ctx = swapContext_(session);
    const duty = ctx.duties.filter(function (d) {
      return String(d.Duty_ID) === String(dutyId);
    })[0];
    if (!duty) throw new Error('ไม่พบเวร ' + dutyId);
    const from = String(duty.Email).toLowerCase();
    if (from === to) throw new Error('เวรใบนี้เป็นของคนนี้อยู่แล้ว');

    // Admin ข้ามข้อจำกัดเรื่องสถานะรอบได้ แต่ข้ามกฎ "คนรับต้องรับได้จริง" ไม่ได้
    const chk = giveCheck_(ctx, duty, to, true);
    if (chk.verdict === 'block')
      throw new Error(chk.reason + (chk.fix ? '\n\nทางแก้: ' + chk.fix : ''));

    const swapId = createSwapRow_(ctx.db, session, dutyId, from, to,
                                  'โดยแอดมิน: ' + why, v.actor.email);
    moveDutyOwner_(ctx.db, dutyId, to);
    setDutyStatus_(ctx.db, dutyId, 'รับแทนสำเร็จ');
    logDutyEvent_(ctx.db, dutyId, 'reassign', v.actor.email, from, to, swapId,
                  'ผู้ดูแลย้ายเวร: ' + why);
    audit_(v.actor.email, 'adminReassign', dutyId, viewAs, from + ' → ' + to + ' : ' + why);

    return { swapId: swapId, verdict: chk.verdict, reason: chk.reason,
             message: 'ย้ายเวรแล้ว — รายการนี้ขึ้นเป็นคำขอติดป้าย "โดยแอดมิน" ให้ทั้งสองฝ่ายเห็น' };
  });
}

/** ยกเลิกคำขอที่ตัวเองส่งไป — ทำได้ตราบใดที่อีกฝ่ายยังไม่ตอบ */
function apiCancelGive(viewAs, sessionId, swapId, reason) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    assertCanAct_(viewAs, 'cancelGive');
    const session = sessionId || DEFAULT_SESSION;
    const db = getDb_();
    const sh = db.getSheetByName('Swap_Requests');
    const vals = sh.getDataRange().getValues();
    const col = {}; vals[0].forEach(function (n, i) { col[String(n)] = i; });
    let row = -1;
    for (let i = 1; i < vals.length; i++) {
      if (String(vals[i][col.Swap_ID]) === String(swapId)) { row = i; break; }
    }
    if (row < 0) throw new Error('ไม่พบคำขอ ' + swapId);
    if (String(vals[row][col.Requester]).toLowerCase() !== v.subject.email)
      throw new Error('ยกเลิกได้เฉพาะคำขอที่ตัวเองส่ง');
    if (String(vals[row][col.Status]) !== 'รอคู่แลกตอบ')
      throw new Error('คำขอนี้จบไปแล้ว ยกเลิกไม่ได้ (สถานะ: ' + vals[row][col.Status] + ')');

    const dutyId = String(vals[row][col.Duty_A]);
    sh.getRange(row + 1, col.Status + 1).setValue('ยกเลิก');
    sh.getRange(row + 1, col.Reason + 1).setValue(clean_(reason, 300));
    setDutyStatus_(db, dutyId, 'รอยืนยัน');
    logDutyEvent_(db, dutyId, 'cancel', v.actor.email, v.subject.email, '',
                  swapId, 'ผู้ขอยกเลิกคำขอเอง');
    audit_(v.actor.email, 'cancelGive', dutyId, viewAs, '');
    return { message: 'ยกเลิกคำขอแล้ว — เวรกลับมาอยู่กับคุณตามเดิม' };
  });
}

// ── ตัวช่วยเขียนข้อมูล ──────────────────────────────────────────────────
/** เปลี่ยนสถานะเวร — ไม่แตะเจ้าของ และไม่ลบแถวเด็ดขาด */
function setDutyStatus_(db, dutyId, status) {
  const sh = db.getSheetByName('Duties');
  const vals = sh.getDataRange().getValues();
  const col = {}; vals[0].forEach(function (n, i) { col[String(n)] = i; });
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][col.Duty_ID]) !== String(dutyId)) continue;
    sh.getRange(i + 1, col.Status + 1).setValue(status);
    sh.getRange(i + 1, col.Updated_At + 1).setValue(now_());
    bumpLiveStamp_('setDutyStatus ' + dutyId);
    return true;
  }
  throw new Error('ไม่พบเวร ' + dutyId + ' ในตาราง Duties');
}

/** ย้ายเจ้าของเวร — Duty_ID เดิมไม่เปลี่ยน เพื่อให้ log และรายงานตามรอยได้ */
function moveDutyOwner_(db, dutyId, toEmail) {
  const sh = db.getSheetByName('Duties');
  const vals = sh.getDataRange().getValues();
  const col = {}; vals[0].forEach(function (n, i) { col[String(n)] = i; });
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][col.Duty_ID]) !== String(dutyId)) continue;
    sh.getRange(i + 1, col.Email + 1).setValue(String(toEmail).toLowerCase());
    sh.getRange(i + 1, col.Source + 1).setValue('swap');
    sh.getRange(i + 1, col.Updated_At + 1).setValue(now_());
    bumpLiveStamp_('moveDutyOwner ' + dutyId);
    return true;
  }
  throw new Error('ไม่พบเวร ' + dutyId + ' ในตาราง Duties');
}

/** Duty_B เว้นว่างเสมอ — ระบบนี้ไม่มีการแลก 1:1 */
function createSwapRow_(db, session, dutyId, requester, counterpart, message, byAdmin) {
  const sh = db.getSheetByName('Swap_Requests');
  const id = 'SWP-' + Utilities.getUuid().slice(0, 8);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const rec = {
    Swap_ID: id, Session_ID: session, Duty_A: String(dutyId), Duty_B: '',
    Requester: String(requester).toLowerCase(),
    Counterpart: String(counterpart || '').toLowerCase(),
    Status: 'รอคู่แลกตอบ', Message: message || '', Counterpart_At: '',
    Approved_By: byAdmin || '', Approved_At: byAdmin ? now_() : '',
    Reason: '', Created_At: now_(), By_Admin: byAdmin ? 'TRUE' : 'FALSE'
  };
  sh.appendRow(headers.map(function (h) { return rec[h] !== undefined ? rec[h] : ''; }));
  bumpLiveStamp_('swap ' + id);
  return id;
}

function logDutyEvent_(db, dutyId, action, actor, fromEmail, toEmail, swapId, note) {
  const sh = db.getSheetByName('Duty_Events');
  if (!sh) return;
  sh.appendRow(['EVT-' + Utilities.getUuid().slice(0, 8), String(dutyId), action,
                String(actor || ''), String(fromEmail || ''), String(toEmail || ''),
                String(swapId || ''), String(note || ''), now_()]);
}
