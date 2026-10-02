/**
 * Etl.js — ด่านแรกของ exchangeExam: ดึงข้อมูลจากระบบเดิมเข้ามาเป็น staging แล้วล็อก
 *
 * ระบบเดิม = e-EXAM (ระบบจัดสอบของคณะ) — เราอ่านอย่างเดียว ไม่เขียนกลับ
 * ระบบนี้  = exchangeExam (แลกเวรตารางสอบ)
 *
 * ไหลของข้อมูล
 *   [e-Overpayload_Report]  Contacts ──────────────► [allContacts] Contacts      (ตารางรายชื่อกลาง)
 *   [e-EXAM Data]  Exam_Responses + Schedules ─────► [schedulExam] ETL_Sections  (staging ก่อน optimize)
 *                  + Courses_Import + Regular_Exam_Schedule
 *
 * กฎคัดวิชาเข้าระบบ (ตามที่ตกลงกัน)
 *   - ดูทีละ "รหัสวิชา" แล้วรวมคำตอบของทุกตอนในวิชานั้น
 *   - ทุกตอนตอบ central เหมือนกัน            → รับเข้าอัตโนมัติ (Include = TRUE)
 *   - ตอบไม่ตรงกัน แต่มีอย่างน้อย 1 ตอน central → ต้องให้คนเลือกก่อน (Needs_Choice = TRUE)
 *   - ไม่มีตอนไหนตอบ central                 → ดึงมาเก็บไว้ด้วย แต่ Include = FALSE ไว้ถามในระบบทีหลัง
 *   - ทุกกรณีต้องพก "วันและเวลาสอบ" มาด้วยเสมอ
 */

const SRC = {
  WORKLOAD: '1rpgjd8CTOzerFx7sTkOTYl65m7VAbEaw4sI8DJOMFfE', // e-Overpayload_Report_2_2568 (ต้นทาง Contacts)
  EXAM:     '1DCHVxVwkAupIiYBI22JB9MMAON0BFbtH9FWR6JaZXdM'  // e-EXAM Data (ETL snapshots)
};
const DEST = {
  CONTACTS: '1-wef3D49NOG77mg418FPHC7N4EDpPrgKbHH9gC_43p8', // allContacts
  SCHEDULE: '1e7EcPgSpy4XWcGymS7XOXlhmKCfR1T7vNdoFiG-Mf70'  // schedulExam
};


/**
 * นโยบาย sync รายตาราง — ไม่ใช่กฎเดียวทั้งระบบ
 *
 *   LIVE   อ่านใหม่ทุกครั้ง                 Exam_Sessions, Regular_Exam_Schedule, Section_Exclusions
 *   UNTIL  อัปเดตได้จนกว่าจะถูกตัดสิน/ล็อก    Exam_Responses, Schedules
 *   FROZEN ตรึงตั้งแต่ดึงครั้งแรก ไม่อัปเดตอีก  Students_Import, Courses_Import (จำนวนนักศึกษา)
 *
 * เหตุผลของ FROZEN: จำนวนนักศึกษาที่ลงใน e-EXAM ผ่านกระบวนการยืนยันมาแล้วว่าคงที่
 * ใครถอนทีหลังไม่นับ — ยึดจำนวนเต็มที่ได้มาตอนนั้น เพื่อให้ที่นั่งและห้องไม่ขยับ
 */
const SYNC_POLICY = {
  Exam_Sessions:         'LIVE',
  Regular_Exam_Schedule: 'LIVE',
  Section_Exclusions:    'LIVE',
  Exam_Responses:        'UNTIL',
  Schedules:             'UNTIL',
  Courses_Import:        'FROZEN',
  Students_Import:       'FROZEN'
};

const DEFAULT_SESSION = '1/2569-FINAL';

/** คอลัมน์ที่ต้องเป็นข้อความเสมอ ไม่งั้น Sheets จะกลืนศูนย์นำหน้าและเติม .0 */
const TXT_ID   = ['Section_Key', 'Source_Section_Key', 'Extra_ID', 'Course_Code', 'Sec', 'Lab'];
const TXT_TIME = ['Exam_Date', 'Start_Time', 'End_Time', 'Period', 'Time'];
const CENTRAL = 'central';

/** เปิด spreadsheet โดยให้ Script Property ทับค่า default ได้ (เผื่อย้ายไฟล์) */
function ssById_(key, fallbackId) {
  const id = PropertiesService.getScriptProperties().getProperty(key) || fallbackId;
  return SpreadsheetApp.openById(id);
}

/** อ่านชีตเป็น array ของ object — ค่าว่างคืนเป็น '' เสมอ */
function readSheet_(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getDataRange().getValues();
  const hdr = values[0].map(function (h) { return String(h).trim(); });
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(function (c) { return c === '' || c === null; })) continue;
    const o = {};
    for (let j = 0; j < hdr.length; j++) o[hdr[j]] = row[j] === null ? '' : row[j];
    out.push(o);
  }
  return out;
}

/**
 * เขียนทับทั้งชีต (สร้างถ้ายังไม่มี) พร้อมจัดหัวตาราง
 * textCols = ชื่อคอลัมน์ที่ต้องเก็บเป็นข้อความ ไม่ให้ Sheets แปลงเป็นตัวเลข/วันที่
 *            ('126101' ต้องไม่กลายเป็น 126101.0 และ '001' ต้องไม่กลายเป็น 1)
 */
function writeSheet_(ss, name, headers, rows, textCols) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  sh.clear();
  sh.getRange(1, 1, 1, headers.length).setValues([headers])
    .setBackground(HEADER_BG).setFontColor(HEADER_FG).setFontWeight('bold').setWrap(true);

  // ต้องตั้ง format ก่อน setValues ไม่งั้นค่าถูกแปลงไปแล้ว
  if (textCols && textCols.length) {
    const span = Math.max(sh.getMaxRows() - 1, 1);
    textCols.forEach(function (n) {
      const i = headers.indexOf(n);
      if (i !== -1) sh.getRange(2, i + 1, span, 1).setNumberFormat('@');
    });
  }
  if (rows.length) sh.getRange(2, 1, rows.length, headers.length).setValues(rows);
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 32);
  sh.autoResizeColumns(1, headers.length);
  return sh;
}


/**
 * เขียนเฉพาะแถวของรอบนี้ โดยไม่แตะแถวของรอบอื่น
 *
 * ระบบนี้ถือหลายรอบสอบพร้อมกันเสมอ (MID / FINAL / ข้ามปี) เพราะ stack เป็นตัวสะสมข้ามรอบ
 * ถ้าใช้ writeSheet_ ธรรมดาซึ่ง clear ทั้งชีต การดึงรอบที่สองจะลบรอบแรกทิ้งทันที
 */
function writeSessionSheet_(ss, name, headers, rows, session, textCols) {
  const keep = [];
  const sh0 = ss.getSheetByName(name);
  if (sh0 && sh0.getLastRow() > 1) {
    const v = sh0.getDataRange().getValues();
    const h = v[0].map(String);
    const iS = h.indexOf('Session_ID');
    if (iS !== -1) {
      // จับคู่คอลัมน์เดิมเข้ากับหัวตารางใหม่ เผื่อ schema เปลี่ยนระหว่างทาง
      const map = headers.map(function (col) { return h.indexOf(col); });
      for (let i = 1; i < v.length; i++) {
        if (String(v[i][iS]).trim() === session) continue;       // ของรอบนี้ ให้เขียนทับด้วยของใหม่
        if (v[i].every(function (c) { return c === '' || c === null; })) continue;
        keep.push(map.map(function (j) { return j === -1 ? '' : v[i][j]; }));
      }
    }
  }
  return writeSheet_(ss, name, headers, keep.concat(rows), textCols);
}

/** '126101.0' / 126101 → '126101' ; ตัดทศนิยมที่ติดมาจาก Sheets */
function code_(v) {
  if (v === '' || v === null || v === undefined) return '';
  let s = String(v).trim();
  if (/^\d+\.0+$/.test(s)) s = s.split('.')[0];
  return s;
}
/** ตอน/แล็บ ให้เป็น 3 หลักเสมอ: 1 → '001' */
function pad3_(v) {
  const s = code_(v);
  return s === '' ? '' : (s.length >= 3 ? s : ('000' + s).slice(-3));
}
function ymd_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, 'Asia/Bangkok', 'yyyy-MM-dd');
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);      // 21/10/2026
  if (m) return m[3] + '-' + m[2] + '-' + m[1];
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[1] + '-' + m[2] + '-' + m[3] : s;
}
function hm_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, 'Asia/Bangkok', 'HH:mm');
  }
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})/);
  return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : String(v).trim();
}
/** เวลาเริ่ม → ช่วง P1/P2/P3 ตามนิยามในบรีฟ */
function periodOf_(start) {
  const t = hm_(start);
  if (!t) return '';
  if (t < '11:30') return 'P1';
  if (t < '15:15') return 'P2';
  return 'P3';
}
function now_() { return Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss'); }


/* ══════════════════════════════════════════════════════════════
   1) รายชื่อกลาง: e-Overpayload → allContacts
   ══════════════════════════════════════════════════════════════ */

function importContacts() {
  const src = ssById_('SRC_WORKLOAD_ID', SRC.WORKLOAD);
  const dst = ssById_('DEST_CONTACTS_ID', DEST.CONTACTS);
  const rows = readSheet_(src, 'Contacts');
  if (!rows.length) throw new Error('ไม่พบข้อมูลในชีต Contacts ของ ' + src.getName());

  const seen = {}, out = [], dup = [], bad = [];
  const stamp = now_();
  rows.forEach(function (r) {
    const email = String(r.Email || '').trim().toLowerCase();
    const name  = String(r.Name || '').trim();
    if (!email || email.indexOf('@') === -1) { bad.push(name || '(ไม่มีชื่อ)'); return; }
    if (seen[email]) { dup.push(email); return; }
    seen[email] = true;
    out.push([email, name, String(r.Unit || '').trim(), String(r.Mobile || '').trim(),
              String(r.Type || '').trim().toLowerCase(), src.getName(), stamp]);
  });

  out.sort(function (a, b) { return a[4] === b[4] ? a[1].localeCompare(b[1], 'th') : a[4].localeCompare(b[4]); });

  writeSheet_(dst, 'Contacts',
    ['Email', 'Name', 'Unit', 'Mobile', 'Type', 'Source_File', 'Synced_At'], out, ['Mobile']);

  // ลบชีตเปล่าที่ติดมาตอนสร้างไฟล์
  ['ชีต1', 'Sheet1'].forEach(function (n) {
    const sh = dst.getSheetByName(n);
    if (sh && dst.getSheets().length > 1 && sh.getLastRow() === 0) dst.deleteSheet(sh);
  });

  const faculty = out.filter(function (r) { return r[4] === 'faculty'; }).length;
  const msg = 'ซิงค์รายชื่อกลางแล้ว: ' + out.length + ' คน' +
    ' (faculty ' + faculty + ' / support ' + (out.length - faculty) + ')' +
    (dup.length ? '\nอีเมลซ้ำ ข้ามไป ' + dup.length + ' แถว' : '') +
    (bad.length ? '\n⚠️ ไม่มีอีเมลที่ใช้ได้ ' + bad.length + ' แถว: ' + bad.slice(0, 5).join(', ') : '') +
    '\n\nปลายทาง: ' + dst.getUrl();
  Logger.log(msg);
  return msg;
}



/* ── คอมเมนต์ที่อาจารย์เขียนติดมากับคำตอบ ──
   ค่าที่เป็น enum รู้จักแล้วไม่ใช่คอมเมนต์ ที่เหลือคือข้อความอิสระที่ต้องพกติดมาด้วย
   สำคัญกับกลุ่ม other เป็นพิเศษ เพราะเป็นเหตุผลว่าทำไมถึงไม่เข้าสอบกลาง */
const KNOWN_FORMAT = ['central', 'no_exam', 'online', 'unscheduled', 'other',
                      'in_class', 'self_arranged', 'สอบในคาบเรียน'];

function freeText_(v, known) {
  const t = String(v === null || v === undefined ? '' : v).trim();
  if (!t) return '';
  return known.indexOf(t) === -1 ? t : '';
}

/** รวมข้อความอิสระทุกช่องเป็นบรรทัดเดียว ติดป้ายว่ามาจากช่องไหน */
function collectComments_(r) {
  const parts = [];
  const push = function (label, v) {
    const t = String(v === null || v === undefined ? '' : v).trim();
    if (t) parts.push(label + ': ' + t);
  };
  push('รูปแบบสอบ', freeText_(r.Exam_Format, KNOWN_FORMAT));
  push('คำสั่งพิเศษ', r.Special_Instructions);
  push('เหตุผลขอเปลี่ยนวันเวลา', r.Schedule_Change_Reason);
  push('หมายเหตุรายชื่อ นศ.', r.Student_Notes);
  push('หมายเหตุข้อสอบ', r.Material_Notes);
  push('เหตุผลตรวจทาน', r.Review_Reason);
  push('วัสดุอื่น', r.Other_Material_Label);
  return parts.join(' | ');
}


/** เดาว่าคอมเมนต์นี้กำลังขออะไร เพื่อให้ Admin เห็นก่อนว่าต้องอ่านแถวไหน */
const ASK_ROOM = ['ห้อง', 'จองห้อง', 'จัดห้อง', 'ออนไซต์', 'onsite', 'ห้องประชุม'];
const ASK_TIME = ['ต้องการจัดสอบ', 'ขอสอบวันที่', 'เปลี่ยนวัน', 'เปลี่ยนเวลา', 'ขอเลื่อน'];
const SAY_NONE = ['ไม่มีการสอบ', 'ไม่มีนักศึกษา', 'ไม่มีการสอน'];

function commentFlag_(text) {
  const t = String(text || '');
  if (!t) return '';
  const hit = function (words) {
    for (let i = 0; i < words.length; i++) if (t.indexOf(words[i]) !== -1) return true;
    return false;
  };
  if (hit(SAY_NONE)) return 'ไม่มีสอบจริง';
  const room = hit(ASK_ROOM), time = hit(ASK_TIME);
  if (room && time) return '⚠️ ขอทั้งห้องและวันเวลา';
  if (room) return '⚠️ ขอห้องสอบ';
  if (time) return '⚠️ ขอวันเวลา';
  return 'มีข้อความ ควรอ่าน';
}

/** สร้างชีตถ้ายังไม่มี แต่ถ้ามีแล้วไม่แตะข้อมูล — ใช้กับชีตที่คนกรอกเอง */
function ensureSheet_(ss, name, headers, textCols) {
  let sh = ss.getSheetByName(name);
  if (sh) return sh;
  return writeSheet_(ss, name, headers, [], textCols);
}

/** ค่าที่คนกรอกไว้เอง ต้องไม่หายตอนรัน ETL ซ้ำ */
function keepColumn_(ss, sheetName, keyCol, valCol) {
  const out = {};
  const sh = ss.getSheetByName(sheetName);
  if (!sh || sh.getLastRow() < 2) return out;
  const v = sh.getDataRange().getValues();
  const h = v[0].map(String);
  const ik = h.indexOf(keyCol), iv = h.indexOf(valCol);
  if (ik === -1 || iv === -1) return out;
  for (let i = 1; i < v.length; i++) {
    const k = String(v[i][ik]).trim();
    const val = String(v[i][iv] || '').trim();
    if (k && val) out[k] = val;
  }
  return out;
}


/**
 * ⭐ ใครเป็นเจ้าของ "วันเวลาสอบ" ของตอนนี้
 *
 * ช่อง Schedule_Confirmed คือสิ่งที่อาจารย์กดเลือกเองตอนกรอกใน e-EXAM
 * จึงเป็นคำตอบที่ชัดที่สุดว่าตอนนี้ตั้งใจให้ยึดอะไร ระบบต้องไม่ลาก
 * ทุกตอนไปลงตารางทะเบียนเหมือนกันหมด เพราะจะทับคำตอบของคนที่เลือกวันเอง
 *
 * ค่าที่เจอจริงในข้อมูล: ตามตารางทะเบียน / เลือกวัน/เวลาเอง /
 *                       ตามที่อาจารย์กรอก / ตามวิชา / (เว้นว่าง)
 * ค่าที่ไม่รู้จักถือว่า "ไม่ได้เลือก" แล้วใช้ลำดับสำรอง ไม่ทำให้พัง
 */
const SLOT_OWNER = {
  'ตามตารางทะเบียน'  : 'registrar',
  'เลือกวัน/เวลาเอง'  : 'instructor',
  'ตามที่อาจารย์กรอก' : 'instructor',
  'ตามวิชา'          : 'course'
};
const SLOT_PICK_REG = 'ตามตารางทะเบียน';
const SLOT_PICK_INS = 'ตามที่อาจารย์กรอก';
/* บางเคสไม่มีฝั่งไหนถูกเลย — อาจารย์เขียนวันเวลามาในคอมเมนต์เป็นข้อความอิสระ
   ระบบอ่านไม่ได้ แต่คนอ่านได้ จึงต้องมีช่องให้ผู้ดูแลกรอกวันเวลาเองตรง ๆ */
const SLOT_PICK_OWN = 'ผู้ดูแลกำหนดเอง';

/**
 * ตัวตัดสินล้วน ๆ — ไม่แตะชีต เพื่อให้เขียนเทสต์ได้
 * @param {string} confirmed ค่าในช่อง Schedule_Confirmed
 * @param {?Object} reg ช่องของทะเบียน {date,start,end}
 * @param {?Object} req ช่องที่อาจารย์กรอก {date,start,end}
 * @param {string} pick คำตัดสินของผู้ดูแล (ถ้ามี) — ทับทุกอย่าง
 * @param {?Object} own วันเวลาที่ผู้ดูแลกรอกเอง ใช้คู่กับ pick = ผู้ดูแลกำหนดเอง
 * @return {{use:?Object, from:string, owner:string, differs:boolean}}
 */
function pickSlot_(confirmed, reg, req, pick, own) {
  const owner = SLOT_OWNER[String(confirmed || '').trim()] || '';
  const differs = !!(reg && req) &&
    (reg.date !== req.date || reg.start !== req.start || reg.end !== req.end);
  if (pick === SLOT_PICK_OWN && own) return { use: own, from: 'admin', owner: owner, differs: differs };
  if (pick === SLOT_PICK_REG && reg) return { use: reg, from: 'registrar', owner: owner, differs: differs };
  if (pick === SLOT_PICK_INS && req) return { use: req, from: 'instructor', owner: owner, differs: differs };
  if (owner === 'instructor' && req)  return { use: req, from: 'instructor', owner: owner, differs: differs };
  if (owner === 'registrar' && reg)   return { use: reg, from: 'registrar', owner: owner, differs: differs };
  if (reg)                            return { use: reg, from: 'registrar', owner: owner, differs: differs };
  if (req)                            return { use: req, from: 'instructor', owner: owner, differs: differs };
  return { use: null, from: '', owner: owner, differs: false };
}

/* ══════════════════════════════════════════════════════════════
   2) ETL ตารางสอบ: e-EXAM Data → schedulExam (staging ก่อน optimize)
   ══════════════════════════════════════════════════════════════ */

function runExamEtl(sessionId) {
  const session = sessionId || DEFAULT_SESSION;
  const src = ssById_('SRC_EXAM_ID', SRC.EXAM);
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);

  if (isBatchLocked_(dst, session)) {
    throw new Error('รอบ ' + session + ' ถูกล็อกไว้แล้ว — ถ้าจะดึงใหม่ต้อง unlockEtlBatch("' + session + '") ก่อน');
  }

  // เวรเป็นผลของตารางสอบ — ดึงใหม่ได้ แต่ต้องรู้ว่ากระทบเวรที่มีอยู่
  // ไม่ลบเวรทิ้งเด็ดขาด แค่ยกธงไว้ให้ไปจัดร่างใหม่ ซึ่งจะตีตราแทนที่ให้เอง
  const impact = scheduleImpact_(session);
  if (impact) {
    raiseIssue_(session, 'SCHEDULE_CHANGED', 'session', session,
      'รอบนี้จัดร่างเวรไปแล้ว ' + impact.duties + ' ใบ' +
      (impact.confirmed ? ' (ยืนยันแล้ว ' + impact.confirmed + ')' : '') +
      (impact.locked ? ' และล็อกร่างแล้ว' : '') +
      ' — หลังดึงตารางใหม่ต้องจัดร่างใหม่ เวรที่ไม่กระทบจะคงเดิม');
  }

  const responses = readSheet_(src, 'Exam_Responses')
    .filter(function (r) { return String(r.Session_ID).trim() === session; });
  if (!responses.length) throw new Error('ไม่พบข้อมูลรอบ ' + session + ' ใน Exam_Responses');

  // index ข้อมูลประกอบ
  const schedules = {};
  readSheet_(src, 'Schedules').forEach(function (r) {
    if (String(r.Session_ID).trim() === session) schedules[String(r.Section_Key).trim()] = r;
  });

  const term = session.split('-')[0];                 // '1/2569-FINAL' → '1/2569'
  const students = {};
  readSheet_(src, 'Courses_Import').forEach(function (r) {
    if (String(r.Session_ID).trim() !== term) return;
    students[code_(r.Course_Code) + '|' + pad3_(r.Sec) + '|' + pad3_(r.Lab)] = r;
  });

  // รายชื่อนักศึกษารายคน — จำนวนจริงต่อตอน และใช้ตรวจการชนเวลา
  // เชื่อถือได้กว่า Courses_Import.Students เพราะนับจากหัวจริง
  const roster = {};        // sectionKey(short) → [student,…]
  readSheet_(src, 'Students_Import').forEach(function (r) {
    if (String(r.Session_ID).trim() !== term) return;
    const k = code_(r.Course_Code) + '|' + pad3_(r.Sec) + '|' + pad3_(r.Lab);
    (roster[k] = roster[k] || []).push({
      id: code_(r.Student_ID),
      name: String(r.Name || '').trim(),
      sname: String(r.SName || '').trim(),
      type: String(r.Type_Regist || '').trim(),
      major: String(r.Major || '').trim()
    });
  });

  const excluded = {};
  readSheet_(src, 'Section_Exclusions').forEach(function (r) {
    if (String(r.Active).toUpperCase() === 'TRUE') excluded[String(r.Section_Key).trim()] = r.Reason || 'ถูกคัดออก';
  });

  // ── รอบที่ 1: สรุปคำตอบรายวิชา แล้วแบ่งตอนออกเป็น 2 กลุ่ม ──
  // กลุ่ม central = ตอบ central ตรงๆ
  // กลุ่ม other   = ตอบอย่างอื่นที่ไม่ใช่ central (no_exam / self_arranged / online / in_class / other)
  // ตอนที่ "ไม่ตอบ" ไม่มีเสียงของตัวเอง → ให้เกาะไปกับกลุ่มที่ใหญ่กว่า แล้วตีตรา Assumed ไว้ให้เห็น
  const byCourse = {};
  responses.forEach(function (r) {
    const c = code_(r.Course_Code);
    (byCourse[c] = byCourse[c] || []).push(r);
  });

  // ค่าที่คนกรอกเองต้องรอดจากการรันซ้ำทุกตัว
  const prevOverride = keepColumn_(dst, 'ETL_Sections', 'Section_Key', 'Override');
  // คำตัดสินว่าจะยึดวันเวลาของใคร เมื่อทะเบียนกับที่อาจารย์กรอกไม่ตรงกัน
  const prevSlotPick = keepColumn_(dst, 'ETL_Slot_Conflicts', 'Section_Key', 'Decision');
  const prevSlotBy   = keepColumn_(dst, 'ETL_Slot_Conflicts', 'Section_Key', 'Decided_By');
  const prevSlotOwn  = keepColumn_(dst, 'ETL_Slot_Conflicts', 'Section_Key', 'Custom_Slot');
  const prevAction   = keepColumn_(dst, 'ETL_Other_Comments', 'Section_Key', 'Action');
  const prevActionBy = keepColumn_(dst, 'ETL_Other_Comments', 'Section_Key', 'Action_By');

  // เก็บคำตอบที่เคยเลือกไว้ ไม่ให้หายตอนรัน ETL ซ้ำ
  // จำนวนนักศึกษาเป็น FROZEN — ตอนที่เคยดึงมาแล้วจะไม่ถูกคำนวณใหม่
  const prevStudents = {};
  readSheet_(dst, 'ETL_Sections').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    prevStudents[String(r.Section_Key).trim()] = {
      use: Number(r.Students || 0),
      roster: Number(r.Students_Roster || 0),
      registrar: Number(r.Students_Registrar || 0),
      byType: String(r.Students_By_Type || '')
    };
  });

  const prevChoice = {};
  readSheet_(dst, 'ETL_Course_Decisions').forEach(function (r) {
    if (String(r.Session_ID).trim() === session) {
      prevChoice[code_(r.Course_Code)] = {
        choice: String(r.Choice || '').trim(),
        by: String(r.Decided_By || '').trim(),
        at: String(r.Decided_At || '').trim()
      };
    }
  });

  /**
   * ⭐ ช่องเวลาของ "ตารางสอบมาตรฐาน" ที่ทะเบียนประกาศไว้สำหรับภาคนี้
   *
   * ทำไมต้องมี: มีตอนที่อาจารย์ยืนยันรับผิดชอบวิชาแล้ว แต่ไม่ได้กรอกว่าจะสอบแบบไหน
   * ถ้าดูแค่ Exam_Mode จะเห็นเป็น "ไม่ตอบ" แล้วตกหล่นไปทั้งที่ทะเบียนจัดช่องให้แล้ว
   * การที่ตารางของตอนนั้นตรงกับช่องมาตรฐานเป๊ะ ๆ คือหลักฐานว่า
   * "วิชานี้สอบตามตารางปกติของทะเบียน" ซึ่งหนักแน่นพอ ๆ กับการตอบว่า central
   *
   * ⚠️ ต้องตรงทั้ง วัน + เวลาเริ่ม + เวลาจบ — ตรงแค่วันไม่พอ
   * เพราะการจัดสอบพิเศษนอกตารางก็ใช้วันเดียวกันได้
   */
  const regularSlots = {};
  readSheet_(src, 'Regular_Exam_Schedule').forEach(function (r) {
    if (String(r.Term_ID).trim() !== term) return;
    const k = ymd_(r.Exam_Date) + '|' + hm_(r.Start_Time) + '|' + hm_(r.End_Time);
    if (k.length > 2) regularSlots[k] = true;
  });

  /**
   * ตอนนี้ถูกจัดลงช่องมาตรฐานของทะเบียนไหม
   *
   * ⛔ ต้องเป็นแถวที่ทะเบียน "ประกาศจริง" เท่านั้น (Status = confirmed_by_registrar)
   *    แถว proposed คือช่องที่ยังเป็นข้อเสนอ ไม่ใช่คำยืนยันของทะเบียน
   *
   * ทำไมถึงสำคัญ: กฎนี้ใช้กับตอนที่ "อาจารย์ไม่ได้ตอบอะไรเลย" เท่านั้น
   * ถ้ายอมรับแถว proposed ด้วย เท่ากับดึงวิชาเข้าสอบกลางโดยไม่มีหลักฐานสักฝั่ง
   * — ไม่มีใครบอกว่ามีสอบ และทะเบียนก็ยังไม่ได้ประกาศ
   * ของจริงรอบนี้: 127303 · 128429 · 128481 · 140106 เข้ามาแบบนั้นทั้งหมด
   * (สัมมนา 11 คน · วิชาเลือก 13 คน · SDGs 10 คน — ไม่น่ามีสอบกลางจริง)
   */
  function onRegularGrid_(key) {
    const sc = schedules[key];
    if (!sc || !sc.Exam_Date) return false;
    if (String(sc.Status || '').trim() !== 'confirmed_by_registrar') return false;
    return !!regularSlots[ymd_(sc.Exam_Date) + '|' + hm_(sc.Start_Time) + '|' + hm_(sc.End_Time)];
  }

  /**
   * คืนช่องเวลาที่ควรใช้ พร้อมหลักฐานว่าเลือกมาจากไหน
   * ไม่ตัดสินแทนคนเมื่อสองฝั่งไม่ตรงกัน — คืน differs มาให้เก็บเป็นรายการให้ Admin ดู
   */
  function slotOf_(r, key, pick, own) {
    const sc = schedules[key];
    const reg = (sc && sc.Exam_Date)
      ? { date: ymd_(sc.Exam_Date), start: hm_(sc.Start_Time), end: hm_(sc.End_Time),
          status: String(sc.Status || '') }
      : null;
    const req = r.Requested_Exam_Date
      ? { date: ymd_(r.Requested_Exam_Date), start: hm_(r.Requested_Start_Time),
          end: hm_(r.Requested_End_Time), status: 'requested' }
      : null;
    const p = pickSlot_(r.Schedule_Confirmed, reg, req, pick, own);
    const src = p.from === 'admin' ? 'ผู้ดูแลกำหนดเอง'
              : (p.from === 'instructor' ? 'อาจารย์กรอกเอง'
              : (p.from === 'registrar' ? (onRegularGrid_(key) ? 'Regular_Exam_Schedule' : 'Schedules') : ''));
    return { use: p.use, src: src, owner: p.owner, reg: reg, req: req, differs: p.differs };
  }

  const decision = {};
  Object.keys(byCourse).forEach(function (c) {
    const secs = byCourse[c];
    const modes = {};
    let nCentral = 0, nOther = 0, nBlank = 0, nRegular = 0, nSameSlot = 0;

    // รอบแรก: นับเฉพาะคำตอบที่ชัดเจน
    secs.forEach(function (sx) {
      const m = String(sx.Exam_Mode || '').trim();
      if (m === CENTRAL) { nCentral++; modes[CENTRAL] = true; }
      else if (m) { nOther++; modes[m] = true; }
    });
    const nOtherRaw = nOther;   // ใช้ตัดสิน trustGrid ก่อนจะมีการจัดกลุ่มใหม่

    /**
     * ⚠️ หลักฐาน "ทะเบียนจัดช่องมาตรฐานให้" ใช้ได้เฉพาะตอนที่
     * ไม่มีใครในวิชาเดียวกันตอบค้านมาเลย (nOther === 0)
     *
     * เหตุผลจากข้อมูลจริง: 126359 Cooperative Education มี 6 ตอน
     * 4 ตอนตอบชัดว่า no_exam (สหกิจศึกษาไม่มีสอบ) อีก 2 ตอนไม่ตอบ
     * ทะเบียนจัดช่องให้ "ทั้งวิชา" อัตโนมัติ ทั้ง 6 ตอนจึงอยู่บนช่องมาตรฐานหมด
     * ถ้าเชื่อตารางทะเบียนโดยไม่ดูคำตอบพี่น้อง จะดึงวิชาที่ไม่มีสอบเข้ามา
     *
     * คำตอบของคนมีน้ำหนักกว่าการที่ระบบทะเบียนจัดช่องให้อัตโนมัติเสมอ
     */
    const trustGrid = nOtherRaw === 0;

    // รอบสอง: ตอนที่ไม่ตอบ จะนับเป็นฝั่งไหน
    secs.forEach(function (sx) {
      if (String(sx.Exam_Mode || '').trim()) return;
      if (trustGrid && onRegularGrid_(String(sx.Section_Key).trim())) {
        nRegular++; modes['(ตามตารางทะเบียน)'] = true;
      } else { nBlank++; modes['(ไม่ตอบ)'] = true; }
    });

    /**
     * ⭐ ช่องสอบกลางของวิชานี้ — วันและเวลาที่ตอนซึ่ง "สอบกลางจริง" ใช้อยู่
     *
     * ใช้ตอนที่ต้องดึงตอนอื่นเข้ามาร่วมสอบ (ตอนที่ตอบว่าจัดสอบเอง หรือไม่ตอบ)
     * กติกา: ถ้าถูกดึงเข้าสอบกลาง ต้องสอบ "วันเดียวเวลาเดียว" กับตอนอื่นของวิชา
     * ไม่ใช่ไปใช้วันที่อาจารย์ขอไว้ตอนที่ยังคิดว่าจะจัดสอบเอง
     *
     * ⚠️ ยอมรับเฉพาะเมื่อตอนที่สอบกลางทั้งหมด "ใช้ช่องเดียวกันหมด"
     * ถ้ากระจายหลายช่อง แปลว่าวิชานี้ตั้งใจแยกเวลา ระบบจะไม่เดาให้
     */
    let centralSlot = null, slotConflict = false;
    secs.forEach(function (sx) {
      const m = String(sx.Exam_Mode || '').trim();
      const k = String(sx.Section_Key).trim();
      const onGrid = onRegularGrid_(k);
      if (!(m === CENTRAL || (!m && trustGrid && onGrid))) return;
      /* ⚠️ ต้องใช้ "ช่องที่ตอนนั้นใช้จริง" ไม่ใช่แถวของทะเบียนอย่างเดียว
         มีวิชาที่ทุกตอนเลือกวันเองและไม่มีแถวใน Schedules เลย (เช่นวิชาบัณฑิตศึกษา)
         ถ้าดูแต่ทะเบียน วิชาแบบนั้นจะไม่มีช่องของวิชา แล้วตอนที่ไม่ได้กรอกวัน
         ก็จะไม่มีวันสอบตลอดไป ทั้งที่พี่น้องตอนเดียวกันบอกวันไว้ชัดเจน */
      const use = (slotOf_(sx, k, '') || {}).use;
      if (!use || !use.date) return;
      const slot = { date: use.date, start: use.start, end: use.end };
      if (!centralSlot) { centralSlot = slot; return; }
      if (centralSlot.date !== slot.date || centralSlot.start !== slot.start ||
          centralSlot.end !== slot.end) slotConflict = true;
    });
    if (slotConflict) centralSlot = null;
    /**
     * ⭐ ตอนที่ตอบว่าจัดสอบเอง แต่ทะเบียนจัดให้ "ช่องเดียวกับตอนที่สอบกลาง" เป๊ะ ๆ
     *    = ความจริงคือสอบพร้อมกันในตารางกลาง ตอนที่กรอกอาจเข้าใจคำถามคนละแบบ
     *    จึงนับกลับมาเป็นฝั่งสอบกลาง โดยไม่ต้องให้ใครไปไล่แก้ทีละตอน
     *
     * ⛔ ยกเว้น no_exam เด็ดขาด — "ไม่มีสอบ" คือคำยืนยันว่าไม่มีข้อสอบอยู่จริง
     *    ไม่มีหลักฐานเรื่องตารางอะไรมาหักล้างได้ (ทะเบียนจัดช่องให้ทุกตอนอัตโนมัติอยู่แล้ว)
     */
    if (centralSlot) {
      secs.forEach(function (sx) {
        const m = String(sx.Exam_Mode || '').trim();
        if (!m || m === CENTRAL || m === 'no_exam') return;
        const sc = schedules[String(sx.Section_Key).trim()];
        if (!sc || !sc.Exam_Date) return;
        if (ymd_(sc.Exam_Date) !== centralSlot.date ||
            hm_(sc.Start_Time) !== centralSlot.start ||
            hm_(sc.End_Time) !== centralSlot.end) return;
        nSameSlot++; nOther--; modes['(ช่องเดียวกับวิชา)'] = true;
      });
    }

    // ตอนที่ทะเบียนจัดช่องให้แล้ว มีน้ำหนักเท่ากับตอบว่า central
    const centralSide = nCentral + nRegular + nSameSlot;
    const hasCentral = centralSide > 0;
    const allCentral = hasCentral && nOther === 0 && nBlank === 0 &&
                       nRegular === 0 && nSameSlot === 0;
    const needsChoice = hasCentral &&
                        (nOther > 0 || nBlank > 0 || nRegular > 0 || nSameSlot > 0);
    // เสียงส่วนใหญ่ระหว่าง 2 กลุ่ม — เสมอกันให้ central ชนะ (เพราะมีคนยืนยันว่าสอบจริง)
    const majority = centralSide >= nOther ? CENTRAL : 'other';
    const prev = prevChoice[c] || {};

    decision[c] = {
      centralSlot: centralSlot,
      course: c,
      title: secs[0].Course_Title,
      sections: secs.length,
      nCentral: nCentral, nOther: nOther, nBlank: nBlank,
      nRegular: nRegular, nSameSlot: nSameSlot,
      modes: Object.keys(modes).join(' / '),
      hasCentral: hasCentral,
      allCentral: allCentral,
      needsChoice: needsChoice,
      majority: majority,
      suggested: majority,
      choice: prev.choice || '',
      decidedBy: prev.by || '',
      decidedAt: prev.at || '',
      verdict: allCentral ? 'รับเข้าอัตโนมัติ'
             : (hasCentral ? (nRegular && !nCentral ? 'ตามตารางทะเบียน — ต้องเลือกก่อน' : 'ต้องเลือกก่อน')
                           : 'ไม่มีสอบกลาง')
    };
  });

  /**
   * ตอนนี้เกาะกลุ่มไหน และเอาเข้ากระบวนการสอบกลางไหม
   * - ตอบ central          → กลุ่ม central
   * - ตอบอย่างอื่น          → กลุ่ม other
   * - ไม่ตอบ               → เกาะกลุ่มเสียงส่วนใหญ่ (Assumed = TRUE)
   * Include จะเป็น TRUE ก็ต่อเมื่ออยู่กลุ่ม central และวิชานั้นตัดสินให้ใช้กลุ่ม central แล้ว
   */
  function clusterOf_(mode, dec, key) {
    if (mode === CENTRAL) return { cluster: CENTRAL, assumed: false, why: '' };
    if (mode) {
      // ตอบว่าจัดสอบเอง แต่ทะเบียนจัดช่องเดียวกับตอนที่สอบกลางของวิชา → ร่วมสอบด้วย
      // no_exam ไม่เข้าข่าย เพราะ "ไม่มีสอบ" หักล้างด้วยตารางไม่ได้
      if (mode !== 'no_exam' && dec.centralSlot && key) {
        const sc = schedules[key];
        if (sc && sc.Exam_Date &&
            ymd_(sc.Exam_Date) === dec.centralSlot.date &&
            hm_(sc.Start_Time) === dec.centralSlot.start &&
            hm_(sc.End_Time) === dec.centralSlot.end) {
          return { cluster: CENTRAL, assumed: true, why: 'ช่องเดียวกับวิชา' };
        }
      }
      return { cluster: 'other', assumed: false, why: '' };
    }
    // ไม่ตอบ แต่ทะเบียนจัดช่องมาตรฐานให้แล้ว → เกาะ central ตรง ๆ ไม่ต้องรอเสียงส่วนใหญ่
    // ใช้หลักฐานตารางทะเบียนได้เฉพาะเมื่อไม่มีใครในวิชาเดียวกันตอบค้าน
    if (key && dec.nOther === 0 && onRegularGrid_(key))
      return { cluster: CENTRAL, assumed: true, why: 'ตารางทะเบียน' };
    return { cluster: dec.majority, assumed: true, why: 'เสียงส่วนใหญ่' };
  }
  function includeOf_(cl, dec) {
    /* ⭐ คำตัดสินของคนมาก่อนเงื่อนไขอัตโนมัติเสมอ
       เดิมอ่าน dec.choice เฉพาะตอน needsChoice = TRUE เท่านั้น
       ซึ่งเป็นจริงก็ต่อเมื่อ "มีอย่างน้อย 1 ตอนตอบ central" — วิชาที่ไม่มีใครตอบเลย
       จึงถูกมองข้ามคำตัดสินของผู้ดูแลแบบเงียบ ๆ กดไปก็ไม่มีอะไรเกิดขึ้น
       (127303 Research Methodology — ยืนยันความรับผิดชอบแล้วแต่ไม่ได้ตอบ Exam_Mode
        ตารางทะเบียนมีช่องให้ แต่สถานะยัง proposed จึงไม่เข้าเงื่อนไขอัตโนมัติสักทาง)
       คำตัดสินที่ถูกบันทึกไว้แล้วต้องมีผลเสมอ ทั้งทาง "เอาเข้า" และ "ไม่เอา" */
    const ch = String(dec.choice || '').trim();
    // กดว่า "ไม่สอบกลาง" = ตัดออกทั้งวิชา ไม่ว่าตอนไหนจะตอบอะไร
    if (ch && ch !== CENTRAL) return false;
    /* ⛔ คำตัดสินระดับวิชา "ลบคำตอบของรายตอน" ไม่ได้
       ตอนที่ตอบ no_exam ไว้ชัด ๆ ต้องไม่ถูกลากเข้ามาเพราะวิชาถูกตัดสินว่าสอบกลาง
       (127711 / 127716 ตอน 801 ตอบ no_exam — ร่างตารางจริงก็ไม่มีสองตอนนี้)
       อยากดึงตอนที่ตอบค้านเข้ามา ต้องกดทับ "รายตอน" ซึ่งเป็นการตัดสินที่ตรงจุดกว่า */
    if (cl.cluster !== CENTRAL) return false;
    /* ⭐ ถึงตรงนี้ = ตอนนี้เกาะกลุ่ม central อยู่แล้ว
       เดิมยังต้องรอ needsChoice = TRUE ด้วย ซึ่งเป็นจริงก็ต่อเมื่อมีตอนไหนตอบ central
       วิชาที่ไม่มีใครตอบเลยจึงถูกมองข้ามคำตัดสินของผู้ดูแลเงียบ ๆ (127303) */
    return dec.allCentral || ch === CENTRAL;
  }

  // ── รอบที่ 2: แตกเป็นรายตอน ──
  const secRows = [];
  const otherComments = {};   // course_code → คอมเมนต์ของตอนที่ไม่ได้อยู่กลุ่ม central
  const otherRows = [];       // แถวเต็มของตอนกลุ่ม other ที่เขียนคอมเมนต์ทิ้งไว้
  const slotRows2 = [];       // ตอนที่วันเวลาของทะเบียนกับของอาจารย์ไม่ตรงกัน
  let noDate = 0, nFrozen = 0;

  responses.forEach(function (r) {
    const key  = String(r.Section_Key).trim();
    const c    = code_(r.Course_Code);
    const sec  = pad3_(r.Sec), lab = pad3_(r.Lab);
    const dec  = decision[c];
    const mode = String(r.Exam_Mode || '').trim();

    /**
     * วันเวลา: ยึดตามที่อาจารย์เลือกไว้ในช่อง Schedule_Confirmed เป็นหลัก
     * ถ้าเขาเลือก "เลือกวัน/เวลาเอง" แล้วเราไปใช้ตารางทะเบียนทับ
     * เท่ากับลบคำตอบเขาทิ้งเงียบ ๆ โดยไม่มีใครรู้
     *
     * เมื่อสองฝั่งไม่ตรงกัน ระบบเลือกค่าตั้งต้นให้ตามเจ้าของช่อง
     * แล้วเก็บเรื่องไว้ใน ETL_Slot_Conflicts ให้ Admin ตัดสินทับได้
     */
    const pick = prevSlotPick[key] || '';
    const own  = parseSlotText_(prevSlotOwn[key] || '');
    const sl = slotOf_(r, key, pick, own);

    let date = '', st = '', en = '', schedStatus = '', dateSrc = '';
    if (sl.use) {
      date = sl.use.date; st = sl.use.start; en = sl.use.end;
      schedStatus = sl.use.status; dateSrc = sl.src;
    }
    if (!date && mode === CENTRAL) noDate++;

    /**
     * ตอนที่ถูกดึงเข้าสอบกลางทั้งที่ตัวเองไม่ได้ตอบว่า central
     * ต้องใช้ช่องสอบของวิชา ไม่ใช่วันเวลาที่ตัวเองขอไว้
     * ครอบคลุมทั้งกรณีที่ไม่มีตารางเลย และกรณีที่มีแต่คนละช่องกับเพื่อน
     */
    // ต้องรู้ก่อนว่าตอนนี้เกาะกลุ่มไหน เพราะมีผลกับการสืบทอดช่องเวลาของวิชา
    const cl = clusterOf_(mode, dec, key);

    let slotInherited = '';
    /* ตอนที่ตอบ central เองแต่ไม่มีวันเวลาเลย ก็ต้องได้ช่องของวิชาเหมือนกัน
       ไม่งั้นจะค้างเป็น "ไม่มีตารางสอบ" ทั้งที่พี่น้องตอนเดียวกันมีวันชัดเจน */
    if (mode === CENTRAL && !date && dec && dec.centralSlot) {
      const cs0 = dec.centralSlot;
      slotInherited = '(ไม่มีตาราง)';
      date = cs0.date; st = cs0.start; en = cs0.end;
      schedStatus = 'inherited'; dateSrc = 'ช่องสอบของวิชาเดียวกัน';
    }
    if (mode !== CENTRAL && dec && dec.centralSlot) {
      const cs = dec.centralSlot;
      /* "ถูกดึงเข้า" = สุดท้ายแล้วตอนนี้เข้าสอบกลาง ทั้งที่ตัวเองไม่ได้ตอบ central
         (เงื่อนไข mode !== CENTRAL ถูกเช็กไปแล้วที่ if ข้างบน)

         ⚠️ เดิมเขียนเป็น 4 เงื่อนไขย่อย ซึ่ง 2 อันบังคับว่า "ต้องไม่ตอบอะไรเลย" (!mode)
            ตอนที่ตอบ self_arranged แล้วถูกคำตัดสินระดับวิชาดึงเข้ามา จึงหลุดทุกข้อ
            ผลคือมันเก็บวันเวลาเดิมของตัวเองไว้ แยกไปสอบอีกวันคนละวันกับเพื่อนในวิชา
            (128403 ตอน 001 อ.รวีวรรณ ตอบ self_arranged ไม่ได้กรอกวันเลย
             ทะเบียนเสนอ 1 พ.ย. 15:30 ไว้แบบ proposed → ไปโผล่ที่ 1 พ.ย.
             ทั้งที่ ตอน 002 อ.อุดมโชค สอบ 29 ต.ค. 12:00 ซึ่งเป็นช่องของวิชา)

         ใช้ผลการ include ตัวจริงเป็นคำตอบ จะได้ไม่มีทางหลุดอีก */
      const pulledIn = prevOverride[key] === 'เอาเข้า' ? true
                     : prevOverride[key] === 'ไม่เอา' ? false
                     : includeOf_(cl, dec);
      // Admin สั่งชัดว่าให้ยึดของอาจารย์ → ไม่ลากกลับเข้าช่องของวิชา
      const pinned = (pick === SLOT_PICK_INS);
      if (pulledIn && !pinned && (!date || date !== cs.date || st !== cs.start || en !== cs.end)) {
        slotInherited = date ? (date + ' ' + st + '-' + en) : '(ไม่มีตาราง)';
        date = cs.date; st = cs.start; en = cs.end;
        schedStatus = 'inherited';
        dateSrc = 'ช่องสอบของวิชาเดียวกัน';
      }
    }


    const period = periodOf_(st);

    const isExcluded = !!excluded[key];

    const shortKey = c + '|' + sec + '|' + lab;
    const ci0 = students[shortKey] || {};
    const rlist = roster[shortKey] || [];
    // ยึด "จำนวนเต็มจากทะเบียน" เป็นหลัก — คนที่ถอนไปแล้วไม่นับออก
    // รายชื่อจริงใช้ทำผังที่นั่งและตรวจชนเวลา ไม่ได้ใช้เป็นตัวเลขวางแผน
    let nCourse = Number(ci0.Students || 0);
    let nRoster = rlist.length;
    const byType = {};
    rlist.forEach(function (x) { byType[x.type || '?'] = (byType[x.type || '?'] || 0) + 1; });
    let typeStr = Object.keys(byType).sort().map(function (k) { return k + ':' + byType[k]; }).join(' ');

    // FROZEN: เคยดึงมาแล้วก็ใช้ของเดิม ไม่คำนวณใหม่
    const frozen = prevStudents[key];
    if (frozen && frozen.use) {
      nCourse = frozen.registrar || nCourse;
      nRoster = frozen.roster || nRoster;
      typeStr = frozen.byType || typeStr;
      nFrozen++;
    }
    const nUse = (frozen && frozen.use) ? frozen.use : (nCourse || nRoster);

    /* เก็บเรื่องที่ "ทะเบียนกับที่อาจารย์กรอกไม่ตรงกัน" ไว้ให้ Admin ตัดสิน
       รวมถึงกรณีที่ถูกลากเข้าช่องของวิชา ซึ่งทิ้งวันที่อาจารย์ขอไว้ */
    if (sl.differs || slotInherited || pick) {
      slotRows2.push([key, session, c, sec, lab, String(r.Course_Title || ''),
        mode || '(ไม่ตอบ)', String(r.Schedule_Confirmed || '(ไม่ได้เลือก)'),
        sl.reg ? (sl.reg.date + ' ' + sl.reg.start + '-' + sl.reg.end) : '(ไม่มี)',
        sl.req ? (sl.req.date + ' ' + sl.req.start + '-' + sl.req.end) : '(ไม่มี)',
        date + ' ' + st + '-' + en, dateSrc,
        slotInherited ? 'ถูกดึงเข้าสอบกลาง จึงใช้ช่องของวิชา' :
          (sl.owner === 'instructor' ? 'อาจารย์เลือกวัน/เวลาเอง'
                                     : 'อาจารย์ให้ยึดตารางทะเบียน'),
        String(r.Responsible_Email || '').toLowerCase(), nUse,
        pick, prevSlotBy[key] || '', prevSlotOwn[key] || '']);
    }

    const ovr = prevOverride[key] || '';           // คนเลือกทับรายตอนไว้ไหม
    const include = !isExcluded && (ovr ? ovr === 'เอาเข้า' : includeOf_(cl, dec));
    const comments = collectComments_(r);
    const flag = (comments && cl.cluster !== CENTRAL) ? commentFlag_(comments) : '';
    if (comments && cl.cluster !== CENTRAL) {
      (otherComments[c] = otherComments[c] || [])
        .push(sec + (lab !== '000' ? '-' + lab : '') + ' [' + (mode || 'ไม่ตอบ') + '] ' + comments);
      otherRows.push([key, session, c, sec, lab, String(r.Course_Title || ''),
        mode || '(ไม่ตอบ)', String(r.Responsible_Email || '').toLowerCase(),
        nUse, date, st, en, flag, comments,
        prevAction[key] || '', prevActionBy[key] || '']);
    }

    secRows.push([
      key, session, c, sec, lab, String(r.Course_Title || ''),
      mode || '(ไม่ตอบ)', String(r.Status || ''), String(r.Schedule_Confirmed || ''),
      date, st, en, period, schedStatus, dateSrc,
      nUse, nRoster, nCourse, (nRoster && nCourse && nRoster !== nCourse) ? (nRoster - nCourse) : '',
      typeStr, (frozen && frozen.use) ? 'TRUE' : 'FALSE',
      String(r.Responsible_Email || '').toLowerCase(),
      String(r.Room_Type || ''), Number(r.Expected_Room_Count || 0),
      String(r.Special_Accommodations || ''), comments,
      cl.cluster, cl.assumed ? 'TRUE' : 'FALSE',
      ovr, include ? 'TRUE' : 'FALSE',
      dec.needsChoice ? 'TRUE' : 'FALSE',
      isExcluded ? excluded[key] : '',
      dec.verdict
    ]);
  });

  // เรียงตาม วันสอบ → ช่วง → รหัสวิชา → ตอน
  secRows.sort(function (a, b) {
    return (a[9] + a[12] + a[2] + a[3]).localeCompare(b[9] + b[12] + b[2] + b[3]);
  });

  // ── เขียนผลลง staging ──
  const SEC_COLS = [
    'Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title',
    'Exam_Mode', 'Response_Status', 'Schedule_Confirmed',
    'Exam_Date', 'Start_Time', 'End_Time', 'Period', 'Schedule_Status', 'Date_Source',
    'Students', 'Students_Roster', 'Students_Registrar', 'Students_Diff', 'Students_By_Type',
    'Students_Frozen',
    'Responsible_Email', 'Room_Type', 'Expected_Room_Count', 'Special_Accommodations',
    'Comments', 'Cluster', 'Assumed', 'Override', 'Include', 'Needs_Choice',
    'Excluded_Reason', 'Course_Verdict'
  ];
  const C = {};   // ชื่อคอลัมน์ → index กันพลาดเวลาเพิ่ม/ย้ายคอลัมน์
  SEC_COLS.forEach(function (n, i) { C[n] = i; });
  const secSh = writeSessionSheet_(dst, 'ETL_Sections', SEC_COLS, secRows, session, TXT_ID.concat(TXT_TIME));
  if (secRows.length) {
    const ovrRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(['เอาเข้า', 'ไม่เอา'], true).setAllowInvalid(false)
      .setHelpText('เลือกทับรายตอน — เว้นว่าง = ใช้ผลระดับวิชา').build();
    secSh.getRange(2, C.Override + 1, secRows.length, 1).setDataValidation(ovrRule);
    secSh.getRange(1, C.Override + 1).setNote(
      'เลือกทับเป็นรายตอน ใช้ตอนที่ผลระดับวิชาไม่ตรงกับความจริง\n' +
      '  เอาเข้า = ดึงตอนนี้เข้าสอบกลาง แม้วิชาจะตัดสินเป็น other\n' +
      '  ไม่เอา  = ตัดตอนนี้ออก แม้วิชาจะเป็น central\n' +
      '  เว้นว่าง = ใช้ผลระดับวิชาตามปกติ\n\n' +
      'ค่าที่กรอกไว้จะไม่หายเวลารัน ETL ซ้ำ');
  }

  const decRows = Object.keys(decision).sort().map(function (c) {
    const d = decision[c];
    return [session, c, String(d.title || ''), d.sections,
            d.nCentral, d.nOther, d.nBlank, d.modes,
            d.nRegular || 0, d.nSameSlot || 0, d.verdict, d.needsChoice ? 'TRUE' : 'FALSE',
            (otherComments[c] || []).join('\n'),
            d.needsChoice ? d.suggested : '', d.choice, d.decidedBy, d.decidedAt];
  });
  const decSh = writeSessionSheet_(dst, 'ETL_Course_Decisions', [
    'Session_ID', 'Course_Code', 'Course_Title', 'Sections',
    'Central_Sections', 'Other_Sections', 'Blank_Sections', 'Answers_Found',
    'Regular_Sections', 'SameSlot_Sections', 'Verdict', 'Needs_Choice', 'Other_Comments',
    'Suggested_Choice', 'Choice', 'Decided_By', 'Decided_At'
  ], decRows, session, ['Course_Code']);

  // Choice มีได้แค่ 2 ค่า — เกาะกลุ่ม central หรือเกาะกลุ่ม other
  if (decRows.length) {
    const rule = SpreadsheetApp.newDataValidation()
      .requireValueInList([CENTRAL, 'other'], true)
      .setAllowInvalid(false)
      .setHelpText('central = เอาเฉพาะตอนที่เกาะกลุ่ม central | other = ทั้งวิชาไม่เข้าสอบกลาง')
      .build();
    decSh.getRange(2, 13, decRows.length, 1).setDataValidation(rule);
    decSh.getRange(1, 13).setNote(
      'เลือก 1 ใน 2:\n' +
      '  central = เอาเฉพาะตอนที่เกาะกลุ่ม central เข้าสอบกลาง ตอนที่เหลือไม่เอา\n' +
      '  other   = ทั้งวิชาไม่เข้าสอบกลาง\n\n' +
      'ตอนที่ "ไม่ตอบ" จะเกาะไปกับกลุ่มที่ใหญ่กว่า และถูกตีตรา Assumed = TRUE ใน ETL_Sections\n' +
      'กรอกเสร็จแล้วรัน applyChoices() เพื่ออัปเดต Include');
    decSh.getRange(2, 11, decRows.length, 1).setWrap(true);   // Other_Comments
    decSh.setColumnWidth(11, 420);
  }

  // ── รายชื่อนักศึกษาของตอนที่เข้าสอบกลาง + ตรวจการชนเวลา ──
  // รายชื่อนักศึกษาเป็น FROZEN เช่นกัน — ตอนที่เคยดึงแล้วใช้แถวเดิม ไม่ดึงใหม่
  const keptStu = {};
  readSheet_(dst, 'ETL_Students').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    const k = String(r.Section_Key).trim();
    (keptStu[k] = keptStu[k] || []).push(r);
  });

  const stuRows = [], slotOf = {}, byStudent = {};
  secRows.forEach(function (r) {
    if (r[C.Include] !== 'TRUE') return;
    const k = r[C.Course_Code] + '|' + r[C.Sec] + '|' + r[C.Lab];
    const slot = r[C.Exam_Date] + '|' + r[C.Period];
    slotOf[k] = slot;
    const had = keptStu[r[C.Section_Key]];
    const list = had
      ? had.map(function (x) {          // ใช้รายชื่อเดิมที่ตรึงไว้
          return { id: code_(x.Student_ID), name: String(x.Name || ''), sname: String(x.SName || ''),
                   major: String(x.Major || ''), type: String(x.Type_Regist || '') };
        })
      : (roster[k] || []);
    list.forEach(function (st2) {
      stuRows.push([session, r[C.Section_Key], r[C.Course_Code], r[C.Sec], r[C.Lab],
        st2.id, st2.name, st2.sname, st2.major, st2.type,
        r[C.Exam_Date], r[C.Period], r[C.Start_Time], r[C.End_Time]]);
      byStudent[st2.id] = byStudent[st2.id] || { name: st2.name + ' ' + st2.sname, slots: {} };
      (byStudent[st2.id].slots[slot] = byStudent[st2.id].slots[slot] || []).push(r[C.Section_Key]);
    });
  });
  /* ตอนเพิ่มชนิด "ตอนสร้างใหม่" คือทั้งตอนจริง ๆ ถ้าทะเบียนมีรายชื่อก็ใช้ได้เลย
     ⛔ ชนิด "ที่นั่ง onsite เพิ่ม" ไม่แนบรายชื่อเด็ดขาด — เรารู้แค่ว่ามากี่คน
        ไม่รู้ว่าใครมา การแปะรายชื่อจะกลายเป็นผังที่นั่งที่ดูน่าเชื่อถือแต่ผิด */
  extraSections_(dst, session).forEach(function (ex) {
    if (String(ex.Extra_Kind) !== 'ตอนสร้างใหม่') return;
    const list = roster[ex.Course_Code + '|' + ex.Sec + '|' + ex.Lab] || [];
    if (!list.length) return;
    list.forEach(function (st2) {
      stuRows.push([session, ex.Section_Key, ex.Course_Code, ex.Sec, ex.Lab,
        st2.id, st2.name, st2.sname, st2.major, st2.type,
        ex.Exam_Date, ex.Period, ex.Start_Time, ex.End_Time]);
    });
  });

  writeSessionSheet_(dst, 'ETL_Students', ['Session_ID', 'Section_Key', 'Course_Code', 'Sec', 'Lab',
    'Student_ID', 'Name', 'SName', 'Major', 'Type_Regist',
    'Exam_Date', 'Period', 'Start_Time', 'End_Time'], stuRows, session,
    ['Section_Key', 'Course_Code', 'Sec', 'Lab', 'Student_ID', 'Exam_Date', 'Period',
     'Start_Time', 'End_Time']);

  const clashRows = [];
  Object.keys(byStudent).forEach(function (sid) {
    const st2 = byStudent[sid];
    Object.keys(st2.slots).forEach(function (slot) {
      if (st2.slots[slot].length < 2) return;
      const p = slot.split('|');
      clashRows.push([session, sid, st2.name, p[0], p[1], PERIOD_TIME[p[1]] || '',
        st2.slots[slot].length, st2.slots[slot].join(' / '), '', '']);
    });
  });
  const clSh = writeSessionSheet_(dst, 'ETL_Student_Clashes', ['Session_ID', 'Student_ID', 'Name',
    'Exam_Date', 'Period', 'Time', 'Exams', 'Section_Keys', 'Resolution', 'Resolved_By'],
    clashRows, session, ['Student_ID', 'Exam_Date', 'Period']);
  if (clashRows.length) {
    clSh.getRange(1, 9).setNote(
      'นักศึกษาคนนี้มีสอบกลางมากกว่า 1 วิชาในช่วงเดียวกัน — ต้องแก้ก่อนจัดร่าง\n' +
      'ทางเลือก: ย้ายวันสอบของวิชาใดวิชาหนึ่ง / จัดสอบซ้อน / ให้สอบชดเชย');
  }

  // ── ตอนกลุ่ม other ที่เขียนคอมเมนต์ทิ้งไว้ — บางรายขอห้องจริงทั้งที่ไม่ได้ตอบ central ──
  otherRows.sort(function (a, b) { return String(b[12]).localeCompare(String(a[12])); });
  const othSh = writeSessionSheet_(dst, 'ETL_Other_Comments', [
    'Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title',
    'Exam_Mode', 'Responsible_Email', 'Students', 'Exam_Date', 'Start_Time', 'End_Time',
    'Flag', 'Comments', 'Action', 'Action_By'
  ], otherRows, session, TXT_ID.concat(TXT_TIME));
  if (otherRows.length) {
    othSh.getRange(2, 14, otherRows.length, 1).setWrap(true);
    othSh.setColumnWidth(14, 460);
    const act = SpreadsheetApp.newDataValidation()
      .requireValueInList(['ดึงเข้าสอบกลาง',
                           'เปิดที่นั่ง onsite เพิ่ม',
                           'จัดห้องให้แต่ไม่นับเป็นสอบกลาง',
                           'ไม่ต้องทำอะไร'], true)
      .setAllowInvalid(false).build();
    othSh.getRange(2, 15, otherRows.length, 1).setDataValidation(act);
    othSh.getRange(1, 13).setNote(
      'Flag เดาจากคำในคอมเมนต์ ไม่ใช่คำตอบทางการ — ต้องอ่านเองก่อนตัดสินใจ\n' +
      '⚠️ ขอห้องสอบ / ขอวันเวลา = ตอนนี้ไม่ได้ตอบ central แต่ข้อความบอกว่าต้องใช้ห้องจริง');
    othSh.getRange(1, 15).setNote(
      'ดึงเข้าสอบกลาง            = เอาทั้งตอนเข้าระบบ (เท่ากับ Override = เอาเข้า)\n' +
      'เปิดที่นั่ง onsite เพิ่ม     = ตอนนี้สอบออนไลน์/จัดเอง แต่ต้องกันห้องให้คนที่มาสอบ onsite\n' +
      '                            ระบบจะสร้าง "ตอนเพิ่ม" ใน ETL_Extra_Sections ให้ แล้วไปกรอกจำนวนคน\n' +
      'จัดห้องให้แต่ไม่นับเป็นสอบกลาง = กันห้องให้ แต่ไม่นับเป็นภาระคุมสอบของคณะ\n' +
      'ไม่ต้องทำอะไร              = ปล่อยผ่าน\n\n' +
      'กรอกเสร็จแล้วรัน applyOtherActions()');
  }

  /* ── วันเวลาที่สองฝั่งไม่ตรงกัน — ของจริงที่ต้องให้คนตัดสิน ไม่ใช่ให้ระบบเงียบ ──
     ระบบเลือกค่าตั้งต้นให้แล้วตามที่อาจารย์กดไว้ในช่อง Schedule_Confirmed
     ช่อง Decision มีไว้ให้ Admin สั่งทับเมื่อรู้ข้อเท็จจริงมากกว่าที่ข้อมูลบอก */
  const SLOT_COLS = ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title',
    'Exam_Mode', 'Schedule_Confirmed', 'Registrar_Slot', 'Instructor_Slot',
    'Used_Slot', 'Used_Source', 'Why', 'Responsible_Email', 'Students',
    'Decision', 'Decided_By', 'Custom_Slot'];
  const slotSh = writeSessionSheet_(dst, 'ETL_Slot_Conflicts', SLOT_COLS, slotRows2, session,
    TXT_ID.concat(['Registrar_Slot', 'Instructor_Slot', 'Used_Slot']));
  if (slotRows2.length) {
    const dRule = SpreadsheetApp.newDataValidation()
      .requireValueInList([SLOT_PICK_REG, SLOT_PICK_INS, SLOT_PICK_OWN], true)
      .setAllowInvalid(false).build();
    slotSh.getRange(2, SLOT_COLS.indexOf('Decision') + 1, slotRows2.length, 1).setDataValidation(dRule);
    slotSh.getRange(1, SLOT_COLS.indexOf('Decision') + 1).setNote(
      'เว้นว่าง = ใช้ตามที่อาจารย์กดเลือกไว้ในช่อง Schedule_Confirmed\n' +
      'ตามตารางทะเบียน  = บังคับใช้ช่องของทะเบียน\n' +
      'ตามที่อาจารย์กรอก = บังคับใช้วันเวลาที่อาจารย์กรอก และไม่ลากกลับเข้าช่องของวิชา\n' +
      'ผู้ดูแลกำหนดเอง   = ใช้ค่าในคอลัมน์ Custom_Slot (รูปแบบ YYYY-MM-DD HH:MM-HH:MM)\n' +
      '                   ใช้กับเคสที่อาจารย์เขียนวันเวลามาเป็นข้อความอิสระ ระบบอ่านไม่ได้\n\n' +
      'ค่าที่กรอกไว้จะไม่หายเวลารัน ETL ซ้ำ');
  }

  // ── ตอนเพิ่มที่คนสร้างเอง — ไม่เคยถูกล้างตอนรัน ETL ซ้ำ ──
  const extSh = ensureSheet_(dst, 'ETL_Extra_Sections', EXTRA_COLS, TXT_ID.concat(TXT_TIME));
  decorateExtraSheet_(extSh);

  // ใช้ตัวเดียวกับที่ใช้ตอน applyChoices เพื่อให้ "จำนวนวิชา" กับ "จำนวน นศ."
  // นับจากฐานเดียวกันเสมอ (Include = TRUE) ไม่งั้นจะได้ slot ที่มีวิชาแต่ นศ. = 0
  rebuildSlots_(dst, session);
  const slotRows = readSheet_(dst, 'ETL_Slots');

  // ตารางทะเบียน (ใช้เป็น fallback ตอนจัดร่าง)
  const reg = readSheet_(src, 'Regular_Exam_Schedule')
    .filter(function (r) { return String(r.Term_ID).trim() === term; })
    .map(function (r) {
      return [r.Term_ID, r.Pattern, ymd_(r.Exam_Date), hm_(r.Start_Time), hm_(r.End_Time),
              periodOf_(r.Start_Time), r.Source];
    });
  // ตารางทะเบียนแยกตามภาคการศึกษา ไม่ใช่รายรอบ — เก็บของภาคอื่นไว้ด้วย
  const regKeep = readSheet_(dst, 'Regular_Exam_Schedule')
    .filter(function (r) { return String(r.Term_ID).trim() !== term; })
    .map(function (r) {
      return [r.Term_ID, r.Pattern, ymd_(r.Exam_Date), hm_(r.Start_Time), hm_(r.End_Time),
              String(r.Period || ''), r.Source];
    });
  writeSheet_(dst, 'Regular_Exam_Schedule',
    ['Term_ID', 'Pattern', 'Exam_Date', 'Start_Time', 'End_Time', 'Period', 'Source'],
    regKeep.concat(reg), ['Term_ID'].concat(TXT_TIME));

  ['ชีต1', 'Sheet1'].forEach(function (n) {
    const sh0 = dst.getSheetByName(n);
    if (sh0 && dst.getSheets().length > 1 && sh0.getLastRow() === 0) dst.deleteSheet(sh0);
  });

  // ── log การรัน ──
  // นับจาก decision โดยตรง ไม่อิง index ของแถว (เคยพังตอนเพิ่มคอลัมน์มาแล้ว)
  const codes   = Object.keys(decision);
  const auto    = codes.filter(function (c) { return decision[c].allCentral; }).length;
  const choice  = codes.filter(function (c) { return decision[c].needsChoice; }).length;
  const nocen   = codes.filter(function (c) { return !decision[c].hasCentral; }).length;
  const decided = codes.filter(function (c) { return decision[c].needsChoice && decision[c].choice; }).length;
  const incl    = secRows.filter(function (r) { return r[C.Include] === 'TRUE'; }).length;
  const batchId = 'ETL-' + session + '-' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd-HHmmss');

  appendLog_(dst, [batchId, session, now_(), Session.getActiveUser().getEmail() || 'script',
    responses.length, codes.length, auto, choice, nocen, incl, noDate,
    'Draft', '', '',
    'ดึงจาก ' + src.getName()]);

  const msg =
    '✅ ETL รอบ ' + session + ' เสร็จแล้ว  [' + batchId + ']\n\n' +
    'ตอนทั้งหมด            : ' + responses.length + '\n' +
    'วิชาทั้งหมด            : ' + codes.length + '\n' +
    '  ✅ รับเข้าอัตโนมัติ    : ' + auto + ' วิชา\n' +
    '  ⚠️ ต้องเลือกก่อน      : ' + choice + ' วิชา' +
        (choice ? ' (เลือกแล้ว ' + decided + '/' + choice + ')' : '') + '\n' +
    '  ➖ ไม่มีสอบกลาง       : ' + nocen + ' วิชา\n' +
    'ตอนที่ Include ตอนนี้   : ' + incl + '\n' +
    (noDate ? '⚠️ ตอน central ที่ยังไม่มีวันเวลา: ' + noDate + '\n' : 'วันเวลาสอบครบทุกตอน central ✅\n') +
    'ช่วงสอบที่ใช้จริง       : ' + slotRows.length + ' slot\n' +
    'รายชื่อนักศึกษาที่ดึงมา : ' + stuRows.length + ' ที่นั่ง\n' +
    (nFrozen ? '🔒 จำนวนนักศึกษาที่ตรึงไว้จากการดึงครั้งก่อน: ' + nFrozen + ' ตอน (ไม่คำนวณใหม่)\n' : '') +
    (clashRows.length ? '🚨 นักศึกษาชนเวลา: ' + clashRows.length + ' ราย — ดูชีต ETL_Student_Clashes\n'
                      : 'ไม่มีนักศึกษาชนเวลา ✅\n') +
    (slotRows2.length ? '🕐 วันเวลาที่ทะเบียนกับอาจารย์ไม่ตรงกัน: ' + slotRows2.length +
      ' ตอน — ดูชีต ETL_Slot_Conflicts\n' : '') +
    (otherRows.length ? '📝 ตอนกลุ่ม other ที่เขียนคอมเมนต์ไว้: ' + otherRows.length +
      ' — ดูชีต ETL_Other_Comments (บางรายขอห้องจริง)\n' : '') + '\n' +
    'ยังเป็น Draft — ตรวจ ETL_Course_Decisions ให้ครบแล้วค่อย lockEtlBatch()\n' +
    dst.getUrl();
  Logger.log(msg);
  return msg;
}

function appendLog_(dst, row) {
  let sh = dst.getSheetByName('ETL_Runs');
  if (!sh) {
    sh = writeSheet_(dst, 'ETL_Runs', ['Batch_ID', 'Session_ID', 'Run_At', 'Run_By',
      'Sections', 'Courses', 'Auto_Include', 'Needs_Choice', 'No_Central',
      'Sections_Included', 'Missing_Schedule', 'Status', 'Locked_By', 'Locked_At', 'Note'], []);
  }
  sh.appendRow(row);
}

function isBatchLocked_(dst, session) {
  const runs = readSheet_(dst, 'ETL_Runs');
  for (let i = runs.length - 1; i >= 0; i--) {
    if (String(runs[i].Session_ID).trim() === session) return String(runs[i].Status).trim() === 'Locked';
  }
  return false;
}

/**
 * ล็อก batch — ด่านแรกจบตรงนี้ หลังจากนี้ระบบค่อยเอาไปจัดร่าง/optimize ต่อ
 * เงื่อนไข: ต้องไม่มีวิชาที่ Needs_Choice ค้างโดยยังไม่เลือก
 */
function lockEtlBatch(sessionId) {
  const session = sessionId || DEFAULT_SESSION;
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);

  auditEtl_(session);              // ลงทะเบียนปัญหาทั้งหมดก่อน
  assertNoBlockers_(session, 'etl'); // แล้วค่อยกั้นด้วยภาษาเดียวกันทั้งระบบ

  applyChoices(session);   // ให้ Include ตรงกับคำตอบล่าสุดก่อนตรึง

  const sh = dst.getSheetByName('ETL_Runs');
  const values = sh.getDataRange().getValues();
  const hdr = values[0].map(String);
  const iSess = hdr.indexOf('Session_ID'), iStatus = hdr.indexOf('Status');
  const iBy = hdr.indexOf('Locked_By'), iAt = hdr.indexOf('Locked_At');
  let target = -1;
  for (let i = values.length - 1; i >= 1; i--) {
    if (String(values[i][iSess]).trim() === session) { target = i; break; }
  }
  if (target === -1) throw new Error('ไม่พบ batch ของรอบ ' + session + ' — รัน runExamEtl() ก่อน');

  sh.getRange(target + 1, iStatus + 1).setValue('Locked');
  sh.getRange(target + 1, iBy + 1).setValue(Session.getActiveUser().getEmail() || 'script');
  sh.getRange(target + 1, iAt + 1).setValue(now_());

  ['ETL_Sections', 'ETL_Course_Decisions', 'ETL_Slots',
   'ETL_Extra_Sections', 'ETL_Other_Comments'].forEach(function (n) {
    const s = dst.getSheetByName(n);
    if (!s) return;
    const p = s.protect().setDescription('ล็อกโดย ETL batch ' + session + ' — ' + now_());
    p.removeEditors(p.getEditors());
  });

  const msg = '🔒 ล็อกรอบ ' + session + ' แล้ว — ข้อมูลชุดนี้พร้อมส่งต่อให้ขั้น optimize\n' + dst.getUrl();
  Logger.log(msg);
  return msg;
}

function unlockEtlBatch(sessionId) {
  const session = sessionId || DEFAULT_SESSION;
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  ['ETL_Sections', 'ETL_Course_Decisions', 'ETL_Slots',
   'ETL_Extra_Sections', 'ETL_Other_Comments'].forEach(function (n) {
    const s = dst.getSheetByName(n);
    if (s) s.getProtections(SpreadsheetApp.ProtectionType.SHEET)
            .forEach(function (p) { p.remove(); });
  });
  const sh = dst.getSheetByName('ETL_Runs');
  const values = sh.getDataRange().getValues();
  const hdr = values[0].map(String);
  const iSess = hdr.indexOf('Session_ID'), iStatus = hdr.indexOf('Status');
  for (let i = values.length - 1; i >= 1; i--) {
    if (String(values[i][iSess]).trim() === session) { sh.getRange(i + 1, iStatus + 1).setValue('Draft'); break; }
  }

  const impact = scheduleImpact_(session);
  return '🔓 ปลดล็อกรอบ ' + session + ' แล้ว' +
    (impact ? '\n\n⚠️ รอบนี้มีเวรอยู่ ' + impact.duties + ' ใบ' +
      (impact.confirmed ? ' (ยืนยันแล้ว ' + impact.confirmed + ')' : '') +
      '\nถ้าตารางสอบเปลี่ยน ต้องจัดร่างใหม่ — เวรจะไม่ถูกลบ แต่ใบที่กระทบจะถูกตีตราแทนที่' : '');
}


/* ══════════════════════════════════════════════════════════════
   3) ตารางความถี่ (stack ตั้งต้น) — สร้างชีตเปล่าไว้ให้วางข้อมูลเอง
   ══════════════════════════════════════════════════════════════ */

const WEEKDAY_TH = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'];

/**
 * สร้างชีต Stack_Frequency_Input ในฐานข้อมูลหลักของระบบ
 * รูปแบบกว้าง 7 วัน × 3 ช่วง = 21 คอลัมน์ เพื่อให้วางทับจาก workbook เดิมได้ตรงๆ
 * วางเสร็จแล้วรัน convertFrequencyToBaseline() เพื่อแปลงเป็น Stack_Baseline (รูปแบบยาว)
 */
function buildStackFrequencySheet() {
  const ss = getDb_();
  const headers = ['Email', 'Name'];
  WEEKDAY_TH.forEach(function (d) {
    PERIODS.forEach(function (p) { headers.push(d + '-' + p); });
  });
  headers.push('Total', 'Source_File', 'Updated_At');

  let sh = ss.getSheetByName('Stack_Frequency_Input');
  if (sh && sh.getLastRow() > 1) {
    return 'ชีต Stack_Frequency_Input มีข้อมูลอยู่แล้ว ' + (sh.getLastRow() - 1) + ' แถว — ไม่ได้เขียนทับ';
  }
  sh = writeSheet_(ss, 'Stack_Frequency_Input', headers, []);
  sh.getRange(1, 1).setNote(
    'ตารางความถี่ตั้งต้น (stack baseline)\n' +
    '- 1 แถว = 1 คน\n' +
    '- 21 คอลัมน์กลาง = จำนวนครั้งที่เคยได้เวร แยก 7 วัน × 3 ช่วง\n' +
    '- วางข้อมูลจาก workbook เดิมทับได้เลย\n' +
    '- วางเสร็จรัน convertFrequencyToBaseline() เพื่อแปลงเป็น Stack_Baseline');
  sh.setFrozenColumns(2);
  return '✅ สร้างชีต Stack_Frequency_Input แล้ว (' + headers.length + ' คอลัมน์) — วางข้อมูลได้เลย\n' + ss.getUrl();
}

/** แปลงตารางความถี่แบบกว้าง → Stack_Baseline แบบยาว (Email, Weekday, Period, Role, Count) */
function convertFrequencyToBaseline() {
  const ss = getDb_();
  const rows = readSheet_(ss, 'Stack_Frequency_Input');
  if (!rows.length) return 'ยังไม่มีข้อมูลใน Stack_Frequency_Input';

  const out = [], stamp = now_();
  rows.forEach(function (r) {
    const email = String(r.Email || '').trim().toLowerCase();
    if (!email) return;
    WEEKDAY_TH.forEach(function (d, wi) {
      PERIODS.forEach(function (p) {
        const n = Number(r[d + '-' + p] || 0);
        if (n > 0) out.push([email, wi + 1, p, 'คุมสอบ', n, String(r.Source_File || 'Stack_Frequency_Input'), stamp]);
      });
    });
  });

  const sh = ss.getSheetByName('Stack_Baseline');
  sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), sh.getLastColumn()).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, out[0].length).setValues(out);
  return '✅ แปลงแล้ว: ' + rows.length + ' คน → ' + out.length + ' แถวใน Stack_Baseline';
}


/* ══════════════════════════════════════════════════════════════
   2b) หลังคนเลือกแล้ว: อัปเดต Include ตามคำตอบ
   ══════════════════════════════════════════════════════════════ */

/**
 * อ่านคอลัมน์ Choice ใน ETL_Course_Decisions แล้วคำนวณ Include ใน ETL_Sections ใหม่
 *   Choice = central → เอาเฉพาะตอนที่เกาะกลุ่ม central ของวิชานั้น
 *   Choice = other   → ทั้งวิชาไม่เข้าสอบกลาง
 * ตอนที่ถูก Section_Exclusions คัดออก จะไม่ถูก include ไม่ว่าเลือกอะไร
 */
function applyChoices(sessionId) {
  const session = sessionId || DEFAULT_SESSION;
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);

  const decSh = dst.getSheetByName('ETL_Course_Decisions');
  const secSh = dst.getSheetByName('ETL_Sections');
  if (!decSh || !secSh) throw new Error('ยังไม่มีผล ETL — รัน runExamEtl() ก่อน');

  // ── บันทึกคนที่ตัดสินใจ ลงในแถวที่เพิ่งเลือก ──
  const dv = decSh.getDataRange().getValues();
  const dh = dv[0].map(String);
  const iCode = dh.indexOf('Course_Code'), iChoice = dh.indexOf('Choice');
  const iNeeds = dh.indexOf('Needs_Choice'), iBy = dh.indexOf('Decided_By'), iAt = dh.indexOf('Decided_At');
  const iSess = dh.indexOf('Session_ID');
  const who = Session.getActiveUser().getEmail() || 'script';
  const stamp = now_();

  const choiceOf = {};
  let justDecided = 0;
  for (let i = 1; i < dv.length; i++) {
    if (String(dv[i][iSess]).trim() !== session) continue;
    const code = code_(dv[i][iCode]);
    const ch = String(dv[i][iChoice] || '').trim();
    choiceOf[code] = ch;
    if (ch && !String(dv[i][iBy] || '').trim()) {
      decSh.getRange(i + 1, iBy + 1).setValue(who);
      decSh.getRange(i + 1, iAt + 1).setValue(stamp);
      justDecided++;
    }
    if (!ch && String(dv[i][iNeeds]).toUpperCase() === 'TRUE') choiceOf[code] = '';
  }

  // ── คำนวณ Include ใหม่ ──
  const sv = secSh.getDataRange().getValues();
  const sh_ = sv[0].map(String);
  const j = {};
  sh_.forEach(function (n, k) { j[n] = k; });

  const col = [];
  let included = 0, blocked = 0;
  for (let i = 1; i < sv.length; i++) {
    const r = sv[i];
    if (String(r[j.Session_ID]).trim() !== session) { col.push([r[j.Include]]); continue; }

    const code = code_(r[j.Course_Code]);
    const cluster = String(r[j.Cluster]).trim();
    const verdict = String(r[j.Course_Verdict]).trim();
    const excluded = !!String(r[j.Excluded_Reason] || '').trim();

    const override = String(r[j.Override] || '').trim();

    let inc = false;
    if (excluded) inc = false;
    else if (override) inc = (override === 'เอาเข้า');      // คนเลือกทับรายตอน ชนะเสมอ
    else if (verdict === 'รับเข้าอัตโนมัติ') inc = (cluster === CENTRAL);
    else if (verdict === 'ต้องเลือกก่อน') inc = (choiceOf[code] === CENTRAL && cluster === CENTRAL);
    else inc = false;

    if (inc) included++;
    else if (cluster === CENTRAL && !excluded && !override && !choiceOf[code] &&
             verdict === 'ต้องเลือกก่อน') blocked++;
    col.push([inc ? 'TRUE' : 'FALSE']);
  }
  if (col.length) secSh.getRange(2, j.Include + 1, col.length, 1).setValues(col);

  rebuildSlots_(dst, session);

  const extras = readSheet_(dst, 'ETL_Extra_Sections').filter(function (r) {
    return String(r.Session_ID).trim() === session && String(r.Active).toUpperCase() === 'TRUE';
  });

  const msg = '✅ อัปเดต Include แล้ว\n' +
    'ตอนที่เข้าสอบกลาง : ' + included + '\n' +
    (extras.length ? 'ตอนเพิ่มที่ใช้งานอยู่ : ' + extras.length + '\n' : '') +
    (justDecided ? 'บันทึกผู้ตัดสินใจ : ' + justDecided + ' วิชา\n' : '') +
    (blocked ? '⏳ ยังค้างเพราะยังไม่เลือก : ' + blocked + ' ตอน\n' : 'เลือกครบทุกวิชาแล้ว ✅\n') +
    dst.getUrl();
  Logger.log(msg);
  return msg;
}

/**
 * สร้าง ETL_Slots ใหม่ — 1 แถว = 1 "ช่วงสอบจริง" (วัน + เวลาเริ่ม + เวลาจบ ที่แจ้งมา)
 * ไม่ยุบเข้ากรอบ P1/P2/P3 เพราะตารางสอบจริงของนักศึกษาต้องตรงกับที่อาจารย์แจ้ง
 * คอลัมน์ Period ติดไว้เป็นป้ายกำกับเฉยๆ ใช้ตอนนับ stack ของคนคุมสอบเท่านั้น
 */
function rebuildSlots_(dst, session) {
  const agg = {};
  const key = function (d, st, en) { return d + '|' + (st || '') + '|' + (en || ''); };
  const touch = function (k) {
    agg[k] = agg[k] || { sec: 0, students: 0, extra: 0, extraStudents: 0, needInvig: 0 };
    return agg[k];
  };

  readSheet_(dst, 'ETL_Sections').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    if (String(r.Include).toUpperCase() !== 'TRUE') return;
    const d = ymd_(r.Exam_Date);
    if (!d) return;
    const a = touch(key(d, hm_(r.Start_Time), hm_(r.End_Time)));
    a.sec++; a.students += Number(r.Students || 0);
  });

  readSheet_(dst, 'ETL_Extra_Sections').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    if (String(r.Active).toUpperCase() !== 'TRUE') return;
    const d = ymd_(r.Exam_Date);
    if (!d) return;
    const a = touch(key(d, hm_(r.Start_Time), hm_(r.End_Time)));
    a.extra++; a.extraStudents += Number(r.Students_Onsite || 0);
    if (String(r.Counts_As_Central).toUpperCase() === 'TRUE') a.needInvig++;
  });

  const out = Object.keys(agg).sort().map(function (k) {
    const p = k.split('|');
    const a = agg[k];
    return [session, p[0], p[1], p[2], periodOf_(p[1]), minutesBetween_(p[1], p[2]),
            a.sec, a.students, a.extra, a.extraStudents,
            a.students + a.extraStudents, a.sec + a.needInvig];
  });
  const sh = writeSessionSheet_(dst, 'ETL_Slots',
    ['Session_ID', 'Exam_Date', 'Start_Time', 'End_Time', 'Period', 'Duration_Min',
     'Sections_Central', 'Students_Central', 'Extra_Sections', 'Students_Onsite',
     'Students_Total', 'Needs_Invigilation'], out, session,
    ['Exam_Date', 'Start_Time', 'End_Time', 'Period']);
  if (out.length) {
    sh.getRange(1, 5).setNote(
      'ป้ายกำกับช่วง ใช้ "นับ stack ของคนคุมสอบ" เท่านั้น\n' +
      'ตารางสอบจริงของนักศึกษาและการจัดห้อง ยึด Start_Time/End_Time ที่แจ้งมาเสมอ');
  }
}

/** นาทีระหว่างเวลา 2 ค่า รูปแบบ HH:MM */
function minutesBetween_(a, b) {
  if (!a || !b) return '';
  const toMin = function (t) {
    const p = String(t).split(':');
    return Number(p[0]) * 60 + Number(p[1] || 0);
  };
  const d = toMin(b) - toMin(a);
  return d > 0 ? d : '';
}


/* ══════════════════════════════════════════════════════════════
   2c) ตอนเพิ่ม (Extra Sections)
   ──────────────────────────────────────────────────────────────
   ใช้กับกรณีที่วิชาไม่ได้ตอบ central แต่ยังต้องกันห้องจริง เช่น
   "ปกติสอบออนไลน์ แต่อยากจองห้องใหญ่เผื่อคนที่ลงทะเบียนสอบ onsite"
   → ตอนเดิมยังเป็น online แต่แตก "ตอนเพิ่ม" ออกมา 1 แถวสำหรับที่นั่ง onsite
   ══════════════════════════════════════════════════════════════ */

const EXTRA_COLS = [
  'Extra_ID', 'Session_ID', 'Source_Section_Key', 'Course_Code', 'Sec', 'Lab', 'Course_Title',
  'Kind', 'Exam_Date', 'Start_Time', 'End_Time', 'Period',
  'Students_Onsite', 'Room_Type', 'Room_Preference', 'Counts_As_Central',
  'Needs_Invigilator', 'Needs_Distributor',
  'Responsible_Email', 'Instructor_Name', 'Reason', 'Active', 'Created_By', 'Created_At'
];

const EXTRA_KINDS = ['ที่นั่ง onsite เพิ่ม', 'ตอนสร้างใหม่', 'จัดห้องไม่นับสอบกลาง'];

function decorateExtraSheet_(sh) {
  const n = sh.getMaxRows() - 1;
  const put = function (colName, list) {
    const i = EXTRA_COLS.indexOf(colName);
    const rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(list, true).setAllowInvalid(false).build();
    sh.getRange(2, i + 1, Math.max(n, 1), 1).setDataValidation(rule);
  };
  put('Kind', EXTRA_KINDS);
  put('Period', PERIODS);
  put('Counts_As_Central', ['TRUE', 'FALSE']);
  put('Needs_Invigilator', ['TRUE', 'FALSE']);
  put('Needs_Distributor', ['TRUE', 'FALSE']);
  put('Active', ['TRUE', 'FALSE']);
  sh.getRange(1, 1).setNote(
    'ตอนเพิ่มที่ไม่ได้มาจากคำตอบของอาจารย์โดยตรง\n\n' +
    'ที่นั่ง onsite เพิ่ม   = วิชาสอบออนไลน์/จัดเอง แต่ต้องกันห้องให้คนที่มาสอบที่คณะ\n' +
    '                     Source_Section_Key ชี้ไปที่ตอนต้นทาง ตอนเดิมไม่ถูกแตะ\n' +
    'ตอนสร้างใหม่        = ตอนที่ไม่มีในระบบทะเบียน แต่ต้องจัดสอบ\n' +
    'จัดห้องไม่นับสอบกลาง  = กันห้องให้ แต่ไม่นับเป็นภาระคุมสอบของคณะ\n\n' +
    'Counts_As_Central = TRUE → นับเป็นภาระของคณะ (ค่าตั้งต้นของสองช่องล่าง)\n' +
    'Needs_Invigilator = ต้องจัดคนคุมสอบให้ไหม\n' +
    'Needs_Distributor = ต้องจัดคนเดินส่งข้อสอบให้ไหม\n' +
    '  ⚠️ สองช่องนี้แยกกันจริง — มีเคสที่กันห้องให้เฉย ๆ อาจารย์ดูแลเองทั้งคุมและข้อสอบ\n' +
    '  เว้นว่าง = ใช้ค่าจาก Counts_As_Central\n' +
    'Students_Onsite    = จำนวนคนที่นั่งจริง (ไม่ใช่ยอดลงทะเบียนทั้งตอน)');
  sh.setFrozenRows(1);
}


/**
 * เวรที่งอกมาจากตารางสอบของรอบนี้
 *
 * ความสัมพันธ์ที่ต้องจำ: เวรเป็น "ผล" ของตารางสอบ ไม่ใช่ของที่อยู่ลอย ๆ
 *   ข้อมูล e-EXAM → ตารางสอบ (schedulExam) → เวร (Duties) → การเปลี่ยนมือ (exchangeExam)
 * ดังนั้นถ้าไปแก้ตารางสอบตอนที่มีเวรแล้ว เวรจะชี้ไปยังวันเวลา/ห้องที่ไม่มีอยู่จริงทันที
 * โดยไม่มี error ใด ๆ ขึ้นมาเตือน — ต้องกันไว้ที่ต้นทาง
 */
function dutiesDependingOn_(session) {
  try {
    return readSheet_(getDb_(), 'Duties').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    });
  } catch (e) {
    return [];   // ยังไม่มีชีต Duties = ยังไม่เคยจัดร่าง
  }
}

/** สรุปว่าการแก้ตารางสอบรอบนี้จะกระทบอะไรบ้าง */
function scheduleImpact_(session) {
  const duties = dutiesDependingOn_(session);
  if (!duties.length) return null;
  const confirmed = duties.filter(function (d) { return String(d.Status) === 'ยืนยันแล้ว'; }).length;
  let locked = 0;
  try {
    locked = readSheet_(getDb_(), 'Locked_Snapshot').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    }).length;
  } catch (e) { /* ยังไม่ล็อกร่าง */ }
  return { duties: duties.length, confirmed: confirmed, locked: locked };
}

/** สร้าง Extra_ID ที่ไม่ซ้ำ */
function nextExtraId_(existing) {
  let max = 0;
  Object.keys(existing).forEach(function (k) {
    const m = String(existing[k].Extra_ID || '').match(/EXT-(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return function () { max++; return 'EXT-' + ('0000' + max).slice(-4); };
}

/**
 * อ่านคอลัมน์ Action ใน ETL_Other_Comments แล้วลงมือทำตาม
 *   ดึงเข้าสอบกลาง             → ตั้ง Override = เอาเข้า ให้ตอนนั้น
 *   เปิดที่นั่ง onsite เพิ่ม      → สร้างแถวใน ETL_Extra_Sections (Counts_As_Central = TRUE)
 *   จัดห้องให้แต่ไม่นับเป็นสอบกลาง → สร้างแถว Extra (Counts_As_Central = FALSE)
 * รันซ้ำได้ ไม่สร้างซ้ำ เพราะเช็คจาก Source_Section_Key + Kind
 */
function applyOtherActions(sessionId) {
  const session = sessionId || DEFAULT_SESSION;
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  const othSh = dst.getSheetByName('ETL_Other_Comments');
  if (!othSh) throw new Error('ยังไม่มี ETL_Other_Comments — รัน runExamEtl() ก่อน');

  const extSh = ensureSheet_(dst, 'ETL_Extra_Sections', EXTRA_COLS, TXT_ID.concat(TXT_TIME));
  const existingRows = readSheet_(dst, 'ETL_Extra_Sections');
  const byKey = {};
  existingRows.forEach(function (r) {
    byKey[String(r.Source_Section_Key).trim() + '|' + String(r.Kind).trim()] = r;
  });
  const nextId = nextExtraId_(existingRows);

  const ov = othSh.getDataRange().getValues();
  const oh = ov[0].map(String);
  const ix = {};
  oh.forEach(function (n, i) { ix[n] = i; });

  const who = Session.getActiveUser().getEmail() || 'script';
  const stamp = now_();
  const newExtras = [];
  const setOverride = [];
  let touched = 0;

  for (let i = 1; i < ov.length; i++) {
    const r = ov[i];
    if (String(r[ix.Session_ID]).trim() !== session) continue;
    const action = String(r[ix.Action] || '').trim();
    if (!action || action === 'ไม่ต้องทำอะไร') continue;

    const key = String(r[ix.Section_Key]).trim();
    if (!String(r[ix.Action_By] || '').trim()) {
      othSh.getRange(i + 1, ix.Action_By + 1).setValue(who + ' · ' + stamp);
    }
    touched++;

    if (action === 'ดึงเข้าสอบกลาง') { setOverride.push(key); continue; }

    const kind = action === 'เปิดที่นั่ง onsite เพิ่ม' ? 'ที่นั่ง onsite เพิ่ม' : 'จัดห้องไม่นับสอบกลาง';
    if (byKey[key + '|' + kind]) continue;          // มีอยู่แล้ว ไม่สร้างซ้ำ

    newExtras.push([
      nextId(), session, key,
      String(r[ix.Course_Code]), String(r[ix.Sec]), String(r[ix.Lab]),
      String(r[ix.Course_Title]), kind,
      ymd_(r[ix.Exam_Date]), hm_(r[ix.Start_Time]), hm_(r[ix.End_Time]),
      periodOf_(r[ix.Start_Time]),
      '',                                            // Students_Onsite — ต้องกรอกเอง
      'normal', '',
      kind === 'ที่นั่ง onsite เพิ่ม' ? 'TRUE' : 'FALSE',
      '', '',                                        // Needs_Invigilator / Needs_Distributor
                                                     // เว้นว่าง = ตามค่า Counts_As_Central
      String(r[ix.Responsible_Email] || ''),
      '',                                            // Instructor_Name — ใช้เมื่ออาจารย์ไม่มีอีเมลในระบบ
      String(r[ix.Comments] || '').slice(0, 500),
      'TRUE', who, stamp
    ]);
  }

  if (newExtras.length) {
    extSh.getRange(extSh.getLastRow() + 1, 1, newExtras.length, EXTRA_COLS.length).setValues(newExtras);
    decorateExtraSheet_(extSh);
  }

  // ตั้ง Override ให้ตอนที่สั่งดึงเข้าสอบกลาง
  if (setOverride.length) {
    const secSh = dst.getSheetByName('ETL_Sections');
    const sv = secSh.getDataRange().getValues();
    const sh_ = sv[0].map(String);
    const iKey = sh_.indexOf('Section_Key'), iOvr = sh_.indexOf('Override');
    const want = {};
    setOverride.forEach(function (k) { want[k] = true; });
    for (let i = 1; i < sv.length; i++) {
      if (want[String(sv[i][iKey]).trim()] && !String(sv[i][iOvr] || '').trim()) {
        secSh.getRange(i + 1, iOvr + 1).setValue('เอาเข้า');
      }
    }
  }

  applyChoices(session);

  const needCount = newExtras.filter(function (r) { return !r[12]; }).length;
  const msg = '✅ ทำตาม Action แล้ว ' + touched + ' รายการ\n' +
    'ตอนที่ดึงเข้าสอบกลาง : ' + setOverride.length + '\n' +
    'ตอนเพิ่มที่สร้างใหม่   : ' + newExtras.length + '\n' +
    (needCount ? '⚠️ ต้องไปกรอก Students_Onsite ใน ETL_Extra_Sections อีก ' + needCount + ' แถว\n' : '') +
    dst.getUrl();
  Logger.log(msg);
  return msg;
}

/**
 * ตอนเพิ่ม → แปลงเป็นรูปแบบเดียวกับ ETL_Sections เพื่อส่งเข้าขั้นจัดร่าง
 *
 * ก่อนหน้านี้ ETL_Extra_Sections ถูกใช้แค่ตอนนับ slot เท่านั้น
 * ตัวจัดร่างไม่เคยอ่านเลย แปลว่า "จัดห้องให้ด้วยนะ" ที่อาจารย์ขอมา
 * จะไม่เคยได้ห้องจริง — ต้องให้เดินเข้าท่อเดียวกับตอนปกติ
 *
 * Counts_As_Central = FALSE → จองห้องให้ แต่ไม่สร้างเวรคุมสอบ
 *   ใช้กับวิชาที่ไม่ใช่ภาระของคณะ (อาจารย์ภายนอก/อาจารย์ชั่วคราว) แต่ต้องกันห้อง
 */
/** ค่าธงที่เว้นว่างได้ — เว้นว่าง = ใช้ค่าสำรอง */
function flagOr_(v, fallback) {
  const t = String(v === null || v === undefined ? '' : v).trim().toUpperCase();
  if (t === 'TRUE' || t === 'FALSE') return t;
  return String(fallback).toUpperCase() === 'TRUE' ? 'TRUE' : 'FALSE';
}

function extraSections_(dst, session) {
  let rows;
  try { rows = readSheet_(dst, 'ETL_Extra_Sections'); }
  catch (e) { return []; }
  return rows.filter(function (r) {
    return String(r.Session_ID).trim() === session &&
           String(r.Active).toUpperCase() === 'TRUE' &&
           ymd_(r.Exam_Date) && Number(r.Students_Onsite || 0) > 0;
  }).map(function (r) {
    return {
      Section_Key: 'EXTRA|' + String(r.Extra_ID),
      Session_ID: session,
      Course_Code: code_(r.Course_Code),
      Sec: pad3_(r.Sec), Lab: pad3_(r.Lab),
      Course_Title: String(r.Course_Title || ''),
      Exam_Date: ymd_(r.Exam_Date), Start_Time: hm_(r.Start_Time), End_Time: hm_(r.End_Time),
      Period: periodOf_(r.Start_Time),
      Students: Number(r.Students_Onsite || 0),
      Responsible_Email: String(r.Responsible_Email || '').toLowerCase(),
      Room_Type: String(r.Room_Type || 'normal'),
      Include: 'TRUE',
      Is_Extra: 'TRUE',
      Extra_ID: String(r.Extra_ID),
      Extra_Kind: String(r.Kind || ''),
      // สองช่องนี้แยกกันจริง: กันห้องให้แต่อาจารย์ดูแลเองทั้งคนคุมและข้อสอบก็มี
      // เว้นว่าง = ใช้ค่าเดิมจาก Counts_As_Central เพื่อให้แถวเก่ายังทำงานเหมือนเดิม
      Needs_Invigilation: flagOr_(r.Needs_Invigilator, r.Counts_As_Central),
      Needs_Distributor: flagOr_(r.Needs_Distributor, r.Counts_As_Central)
    };
  });
}

/* ── ตัดสินว่าจะยึดวันเวลาของใคร เมื่อทะเบียนกับที่อาจารย์กรอกไม่ตรงกัน ──
   เขียนคำตัดสินลง ETL_Slot_Conflicts (รอดจากการรัน ETL ซ้ำ) แล้วอัปเดต
   ETL_Sections ให้ตรงทันที จะได้ไม่ต้องดึงข้อมูลใหม่ทั้งรอบเพียงเพื่อแก้แถวเดียว */

const SLOT_DECISIONS = ['ตามตารางทะเบียน', 'ตามที่อาจารย์กรอก', 'ผู้ดูแลกำหนดเอง', ''];

/** แปลง 'YYYY-MM-DD HH:MM-HH:MM' กลับเป็นชิ้นส่วน */
function parseSlotText_(t) {
  const m = String(t || '').match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/);
  return m ? { date: m[1], start: hm_(m[2]), end: hm_(m[3]) } : null;
}

/** เขียนวันเวลาที่ตัดสินแล้วลงแถวของตอนนั้นใน ETL_Sections */
function writeSectionSlot_(dst, session, key, slot, src) {
  const sh = dst.getSheetByName('ETL_Sections');
  if (!sh) throw new Error('ยังไม่มี ETL_Sections — ดึงข้อมูลก่อน');
  const v = sh.getDataRange().getValues();
  const ix = {};
  v[0].map(String).forEach(function (n, i) { ix[n] = i; });
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][ix.Session_ID]).trim() !== session) continue;
    if (String(v[i][ix.Section_Key]).trim() !== String(key).trim()) continue;
    sh.getRange(i + 1, ix.Exam_Date + 1).setValue(slot.date);
    sh.getRange(i + 1, ix.Start_Time + 1).setValue(slot.start);
    sh.getRange(i + 1, ix.End_Time + 1).setValue(slot.end);
    sh.getRange(i + 1, ix.Period + 1).setValue(periodOf_(slot.start));
    sh.getRange(i + 1, ix.Date_Source + 1).setValue(src);
    sh.getRange(i + 1, ix.Schedule_Status + 1).setValue('ตัดสินโดยผู้ดูแล');
    return { row: v[i], ix: ix };
  }
  throw new Error('ไม่พบตอน ' + key + ' ใน ETL_Sections รอบ ' + session);
}

/**
 * ตัดสินวันเวลาของตอนหนึ่ง
 *
 * 3 ทางเลือก: ยึดทะเบียน · ยึดที่อาจารย์กรอก · ผู้ดูแลกรอกเอง
 * ทางที่สามจำเป็น เพราะมีอาจารย์ที่เขียนวันเวลามาเป็นข้อความอิสระในคอมเมนต์
 * ("ต้องการจัดสอบวันที่ 20 ตุลาคม เวลา 15.30-18.30 น.") ซึ่งระบบอ่านไม่ได้
 * แต่คนอ่านได้ — ถ้าไม่มีช่องให้กรอก คำขอนั้นจะหายไปทั้งที่ทุกคนเห็น
 *
 * คำตัดสินเก็บใน ETL_Slot_Conflicts และรอดจากการรัน ETL ซ้ำเสมอ
 */
function applySlotDecision_(session, sectionKey, value, custom, who) {
  if (SLOT_DECISIONS.indexOf(value) === -1) throw new Error('ค่าไม่ถูกต้อง: ' + value);
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  if (isBatchLocked_(dst, session)) throw new Error('รอบ ' + session + ' ถูกล็อกอยู่ — ปลดล็อกก่อน');

  const SLOT_COLS = ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title',
    'Exam_Mode', 'Schedule_Confirmed', 'Registrar_Slot', 'Instructor_Slot',
    'Used_Slot', 'Used_Source', 'Why', 'Responsible_Email', 'Students',
    'Decision', 'Decided_By', 'Custom_Slot'];
  const sh = ensureSheet_(dst, 'ETL_Slot_Conflicts', SLOT_COLS, TXT_ID.concat(TXT_TIME));
  const ix = {};
  sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String)
    .forEach(function (n, i) { ix[n] = i; });

  const customSlot = value === 'ผู้ดูแลกำหนดเอง' ? parseSlotText_(custom) : null;
  if (value === 'ผู้ดูแลกำหนดเอง' && !customSlot)
    throw new Error('รูปแบบวันเวลาไม่ถูกต้อง — ต้องเป็น YYYY-MM-DD HH:MM-HH:MM');

  // หาแถวเดิม ถ้าไม่มีก็สร้างจากข้อมูลใน ETL_Sections (กรณีที่ตอนนี้ไม่เคยขัดกันมาก่อน)
  const v = sh.getDataRange().getValues();
  let at = -1;
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][ix.Session_ID]).trim() === session &&
        String(v[i][ix.Section_Key]).trim() === String(sectionKey).trim()) { at = i; break; }
  }
  if (at === -1) {
    const secs = readSheet_(dst, 'ETL_Sections').filter(function (r) {
      return String(r.Session_ID).trim() === session &&
             String(r.Section_Key).trim() === String(sectionKey).trim();
    })[0];
    if (!secs) throw new Error('ไม่พบตอน ' + sectionKey + ' ในรอบ ' + session);
    const row = new Array(sh.getLastColumn()).fill('');
    row[ix.Section_Key] = String(sectionKey);
    row[ix.Session_ID] = session;
    row[ix.Course_Code] = code_(secs.Course_Code);
    row[ix.Sec] = pad3_(secs.Sec); row[ix.Lab] = pad3_(secs.Lab);
    row[ix.Course_Title] = String(secs.Course_Title || '');
    row[ix.Exam_Mode] = String(secs.Exam_Mode || '');
    row[ix.Schedule_Confirmed] = String(secs.Schedule_Confirmed || '');
    row[ix.Registrar_Slot] = ymd_(secs.Exam_Date)
      ? ymd_(secs.Exam_Date) + ' ' + hm_(secs.Start_Time) + '-' + hm_(secs.End_Time) : '(ไม่มี)';
    row[ix.Instructor_Slot] = '(ไม่มี)';
    row[ix.Why] = 'ผู้ดูแลกำหนดวันเวลาเอง';
    row[ix.Responsible_Email] = String(secs.Responsible_Email || '');
    row[ix.Students] = Number(secs.Students || 0);
    sh.appendRow(row);
    at = sh.getLastRow() - 1;
  }

  sh.getRange(at + 1, ix.Decision + 1).setValue(value);
  sh.getRange(at + 1, ix.Decided_By + 1).setValue(value ? (who + ' · ' + now_()) : '');
  if (ix.Custom_Slot !== undefined)
    sh.getRange(at + 1, ix.Custom_Slot + 1).setValue(customSlot ? custom : '');

  // at เป็นดัชนีแบบ 0 ที่นับหัวตารางเป็นแถว 0 → เลขแถวจริงคือ at + 1
  const cur = sh.getRange(at + 1, 1, 1, sh.getLastColumn()).getValues()[0];
  let slot = null, src = '';
  if (value === 'ผู้ดูแลกำหนดเอง') { slot = customSlot; src = 'ผู้ดูแลกำหนดเอง'; }
  else if (value === 'ตามตารางทะเบียน') { slot = parseSlotText_(cur[ix.Registrar_Slot]); src = 'Schedules'; }
  else if (value === 'ตามที่อาจารย์กรอก') { slot = parseSlotText_(cur[ix.Instructor_Slot]); src = 'อาจารย์กรอกเอง'; }

  if (!slot) {
    return value
      ? '⚠️ บันทึกคำตัดสินแล้ว แต่ฝั่งที่เลือกไม่มีวันเวลา — กด "ดึงข้อมูลใหม่" เพื่อคำนวณใหม่'
      : 'ล้างคำตัดสินแล้ว — กด "ดึงข้อมูลใหม่" เพื่อกลับไปใช้ค่าที่อาจารย์เลือกไว้';
  }

  writeSectionSlot_(dst, session, sectionKey, slot, src);
  sh.getRange(at + 1, ix.Used_Slot + 1).setValue(slot.date + ' ' + slot.start + '-' + slot.end);
  sh.getRange(at + 1, ix.Used_Source + 1).setValue(src);
  rebuildSlots_(dst, session);
  return 'ใช้ ' + slot.date + ' ' + slot.start + '–' + slot.end + ' (' + src + ')';
}

/**
 * กรอกอาจารย์ผู้รับผิดชอบให้ตอนที่ต้นทางไม่มีชื่อมา
 *
 * ทำไมต้องมี: e-EXAM บางตอนไม่มี Responsible_Email เลย (ยังไม่ได้มอบหมาย หรือ
 * ตกหล่นตอนกรอก) ถ้าปล่อยว่าง ตอนนั้นจะไม่มี "อาจารย์คุมวิชาตนเอง" แล้ว optimize
 * ต้องหาพนักงานมาคุมเต็มโควตา ทั้งที่ความจริงมีอาจารย์อยู่
 * เช่น 127101 ตอน 001 (77 คน) = โควตา 3 → ถ้าไม่มีอาจารย์ต้องใช้พนักงาน 3 คนแทนที่จะเป็น 2
 *
 * ⚠️ ต้นทาง e-EXAM อ่านอย่างเดียว ห้ามเขียนกลับ — แก้ที่ ETL_Sections ของเราเท่านั้น
 *    ถ้าดึงข้อมูลใหม่แล้วต้นทางยังว่าง ต้องกดซ้ำ (จึงบันทึกไว้ใน ETL_Instructor_Fills ด้วย)
 */
function applyInstructorFill_(session, sectionKey, email, who) {
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  if (isBatchLocked_(dst, session)) throw new Error('รอบ ' + session + ' ถูกล็อกอยู่ — ปลดล็อกก่อน');

  const mail = String(email || '').trim().toLowerCase();
  if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail))
    throw new Error('อีเมลไม่ถูกต้อง: ' + email);

  const sh = dst.getSheetByName('ETL_Sections');
  if (!sh) throw new Error('ยังไม่มี ETL_Sections — ดึงข้อมูลก่อน');
  const v = sh.getDataRange().getValues();
  const ix = {};
  v[0].map(String).forEach(function (n, i) { ix[n] = i; });
  if (ix.Responsible_Email === undefined)
    throw new Error('ETL_Sections ไม่มีคอลัมน์ Responsible_Email');

  let at = -1;
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][ix.Session_ID]).trim() !== session) continue;
    if (String(v[i][ix.Section_Key]).trim() !== String(sectionKey).trim()) continue;
    at = i; break;
  }
  if (at === -1) throw new Error('ไม่พบตอน ' + sectionKey + ' ในรอบ ' + session);

  const before = String(v[at][ix.Responsible_Email] || '');
  sh.getRange(at + 1, ix.Responsible_Email + 1).setValue(mail);
  if (ix.Instructor_Name !== undefined) {
    const c = (readSheet_(getDb_(), 'Contacts') || []).filter(function (r) {
      return String(r.Email).trim().toLowerCase() === mail;
    })[0];
    sh.getRange(at + 1, ix.Instructor_Name + 1).setValue(c ? String(c.Name || '') : '');
  }

  // เก็บไว้ต่างหากด้วย เพราะการดึงข้อมูลใหม่จะทับ ETL_Sections ทิ้ง
  const FILL_COLS = ['Session_ID', 'Section_Key', 'Course_Code', 'Sec',
                     'Responsible_Email', 'Was_Before', 'Filled_By', 'Filled_At'];
  const fs = ensureSheet_(dst, 'ETL_Instructor_Fills', FILL_COLS, TXT_ID);
  const fv = fs.getDataRange().getValues();
  const fi = {};
  fv[0].map(String).forEach(function (n, i) { fi[n] = i; });
  let fat = -1;
  for (let i = 1; i < fv.length; i++) {
    if (String(fv[i][fi.Session_ID]).trim() === session &&
        String(fv[i][fi.Section_Key]).trim() === String(sectionKey).trim()) { fat = i; break; }
  }
  const row = new Array(FILL_COLS.length).fill('');
  row[fi.Session_ID] = session;
  row[fi.Section_Key] = String(sectionKey);
  row[fi.Course_Code] = code_(v[at][ix.Course_Code]);
  row[fi.Sec] = pad3_(v[at][ix.Sec]);
  row[fi.Responsible_Email] = mail;
  row[fi.Was_Before] = before;
  row[fi.Filled_By] = who;
  row[fi.Filled_At] = now_();
  if (fat === -1) fs.appendRow(row);
  else fs.getRange(fat + 1, 1, 1, FILL_COLS.length).setValues([row]);

  return mail ? ('ใส่ ' + mail + ' ให้ ' + sectionKey + ' แล้ว')
              : ('ล้างอาจารย์ของ ' + sectionKey + ' แล้ว');
}

/* ── ตอนเพิ่ม: สร้าง/แก้/ปิด จากหน้าเว็บ ──
   เดิมทำได้เฉพาะในชีต ซึ่งแปลว่าคนที่ดูแลจริงต้องออกจากระบบไปแก้มือ
   เคสที่ต้องใช้: วิชาสอบออนไลน์แต่ขอห้องเผื่อคนมาสอบที่คณะ ·
   วิชาของอาจารย์นอกคณะที่ต้องกันห้องให้ · ตอนที่ไม่มีในระบบทะเบียน */

const EXTRA_EDITABLE = ['Course_Code', 'Sec', 'Lab', 'Course_Title', 'Kind',
  'Exam_Date', 'Start_Time', 'End_Time', 'Students_Onsite', 'Room_Type',
  'Room_Preference', 'Counts_As_Central', 'Needs_Invigilator', 'Needs_Distributor',
  'Responsible_Email', 'Instructor_Name', 'Source_Section_Key', 'Reason', 'Active'];

/** ทำให้ค่าที่รับจากหน้าเว็บอยู่ในรูปที่ชีตเข้าใจ และไม่ปล่อยค่ามั่วเข้าไป */
function cleanExtra_(patch) {
  const out = {};
  const p = patch || {};
  const put = function (k, v) { if (v !== undefined && v !== null) out[k] = v; };
  if (p.Course_Code !== undefined) put('Course_Code', code_(p.Course_Code));
  if (p.Sec !== undefined) put('Sec', pad3_(p.Sec));
  if (p.Lab !== undefined) put('Lab', pad3_(p.Lab));
  ['Course_Title', 'Room_Preference', 'Reason', 'Instructor_Name', 'Source_Section_Key']
    .forEach(function (k) { if (p[k] !== undefined) put(k, String(p[k]).slice(0, 500)); });
  if (p.Kind !== undefined) {
    if (EXTRA_KINDS.indexOf(String(p.Kind)) === -1) throw new Error('ประเภทตอนเพิ่มไม่ถูกต้อง: ' + p.Kind);
    put('Kind', String(p.Kind));
  }
  if (p.Exam_Date !== undefined) put('Exam_Date', ymd_(p.Exam_Date));
  if (p.Start_Time !== undefined) put('Start_Time', hm_(p.Start_Time));
  if (p.End_Time !== undefined) put('End_Time', hm_(p.End_Time));
  if (p.Students_Onsite !== undefined) {
    const n = Number(p.Students_Onsite);
    if (!(n >= 0)) throw new Error('จำนวนคนที่นั่ง onsite ต้องเป็นตัวเลข');
    put('Students_Onsite', n);
  }
  if (p.Room_Type !== undefined) put('Room_Type', String(p.Room_Type || 'normal'));
  ['Counts_As_Central', 'Needs_Invigilator', 'Needs_Distributor', 'Active'].forEach(function (k) {
    if (p[k] !== undefined) put(k, (p[k] === true || String(p[k]).toUpperCase() === 'TRUE') ? 'TRUE' : 'FALSE');
  });
  if (p.Responsible_Email !== undefined)
    put('Responsible_Email', String(p.Responsible_Email || '').trim().toLowerCase());
  if (out.Start_Time !== undefined) out.Period = periodOf_(out.Start_Time);
  return out;
}

/** ชีตตอนเพิ่มอาจถูกสร้างไว้ก่อนมีคอลัมน์ใหม่ — เติมหัวที่ขาดโดยไม่แตะข้อมูลเดิม */
function extraSheet_(dst) {
  const sh = ensureSheet_(dst, 'ETL_Extra_Sections', EXTRA_COLS, TXT_ID.concat(TXT_TIME));
  const have = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
  const missing = EXTRA_COLS.filter(function (c) { return have.indexOf(c) === -1; });
  if (missing.length) {
    sh.insertColumnsAfter(have.length, missing.length);
    sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
  }
  return sh;
}

function extraHeader_(sh) {
  const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const ix = {};
  h.forEach(function (n, i) { ix[n] = i; });
  return ix;
}

/** สร้างตอนเพิ่ม 1 แถว คืนค่า Extra_ID */
function createExtraSection(sessionId, patch, who) {
  const session = sessionId || DEFAULT_SESSION;
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  if (isBatchLocked_(dst, session)) throw new Error('รอบ ' + session + ' ถูกล็อกอยู่ — ปลดล็อกก่อน');
  const sh = extraSheet_(dst);
  const ix = extraHeader_(sh);
  const v = cleanExtra_(patch);
  if (!v.Course_Code) throw new Error('ต้องระบุรหัสวิชา');
  if (!v.Kind) v.Kind = 'ตอนสร้างใหม่';

  const id = nextExtraId_(readSheet_(dst, 'ETL_Extra_Sections'))();
  const row = new Array(sh.getLastColumn()).fill('');
  row[ix.Extra_ID] = id;
  row[ix.Session_ID] = session;
  row[ix.Lab] = v.Lab || '000';
  row[ix.Room_Type] = v.Room_Type || 'normal';
  row[ix.Counts_As_Central] = v.Counts_As_Central || 'TRUE';
  row[ix.Active] = v.Active || 'TRUE';
  row[ix.Created_By] = who || 'web';
  row[ix.Created_At] = now_();
  Object.keys(v).forEach(function (k) { if (ix[k] !== undefined) row[ix[k]] = v[k]; });
  sh.appendRow(row);
  decorateExtraSheet_(sh);
  rebuildSlots_(dst, session);
  return id;
}

/** แก้ตอนเพิ่มที่มีอยู่ — เขียนเฉพาะช่องที่ส่งมา */
function updateExtraSection(sessionId, extraId, patch) {
  const session = sessionId || DEFAULT_SESSION;
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  if (isBatchLocked_(dst, session)) throw new Error('รอบ ' + session + ' ถูกล็อกอยู่ — ปลดล็อกก่อน');
  const sh = extraSheet_(dst);
  const ix = extraHeader_(sh);
  const v = cleanExtra_(patch);
  const all = sh.getDataRange().getValues();
  for (let i = 1; i < all.length; i++) {
    if (String(all[i][ix.Extra_ID]).trim() !== String(extraId).trim()) continue;
    if (String(all[i][ix.Session_ID]).trim() !== session) continue;
    Object.keys(v).forEach(function (k) {
      if (ix[k] === undefined) return;
      if (EXTRA_EDITABLE.indexOf(k) === -1 && k !== 'Period') return;
      sh.getRange(i + 1, ix[k] + 1).setValue(v[k]);
    });
    rebuildSlots_(dst, session);
    return true;
  }
  throw new Error('ไม่พบตอนเพิ่ม ' + extraId + ' ในรอบ ' + session);
}

/* ── ดึงตอนข้ามรอบในภาคเรียนเดียวกัน ──
   กลางภาคกับปลายภาคใช้ต้นทางชุดเดียวกัน (Courses_Import / Students_Import
   ผูกกับ Term_ID ไม่ใช่ Session_ID) ของที่เคยจัดไว้รอบก่อนจึงหยิบมาใช้ซ้ำได้
   เคสจริง: วิชาของอาจารย์นอกคณะที่กลางภาคคณะกันห้องให้ แต่ไม่มีในระบบทะเบียน
   จึงไม่มีทางโผล่มาเองในรอบปลายภาค ต้องมีปุ่มให้ดึงกลับมา */

/** รอบอื่นในภาคเรียนเดียวกัน */
function siblingSessions_(session) {
  const term = String(session).split('-')[0];
  const db = getDb_();
  let rows = [];
  try { rows = readSheet_(db, 'Sessions'); } catch (e) { rows = []; }
  if (!rows.length) {
    try { rows = readSheet_(ssById_('SRC_EXAM_ID', SRC.EXAM), 'Exam_Sessions'); } catch (e) { rows = []; }
  }
  return rows.filter(function (r) {
    const id = String(r.Session_ID || '').trim();
    return id && id !== session && id.split('-')[0] === term;
  }).map(function (r) {
    return { id: String(r.Session_ID).trim(), term: term,
             type: String(r.Session_Type || ''), name: String(r.Name || ''),
             status: String(r.Status || '') };
  });
}

/**
 * ตอนที่เคยจัดไว้ในรอบพี่น้อง แต่ยังไม่มีในรอบนี้
 * ดูจาก ETL_Sections ของรอบนั้น + ตอนเพิ่มที่เคยสร้างไว้เองในรอบนั้น
 */
function sectionsFromSiblings_(session) {
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  const sibs = siblingSessions_(session);
  if (!sibs.length) return [];
  const sibIds = {};
  sibs.forEach(function (x) { sibIds[x.id] = x; });

  const hereCodes = {}, hereExtras = {};
  readSheet_(dst, 'ETL_Sections').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    hereCodes[code_(r.Course_Code) + '|' + pad3_(r.Sec) + '|' + pad3_(r.Lab)] = true;
  });
  try {
    readSheet_(dst, 'ETL_Extra_Sections').forEach(function (r) {
      if (String(r.Session_ID).trim() !== session) return;
      hereExtras[code_(r.Course_Code) + '|' + pad3_(r.Sec) + '|' + pad3_(r.Lab)] = true;
    });
  } catch (e) { /* ยังไม่มีชีต */ }

  const out = [];
  const seen = {};
  const push = function (r, from, isExtra) {
    const k = code_(r.Course_Code) + '|' + pad3_(r.Sec) + '|' + pad3_(r.Lab);
    if (!code_(r.Course_Code)) return;
    if (hereCodes[k] || hereExtras[k] || seen[k]) return;
    seen[k] = true;
    out.push({
      from: from, fromName: (sibIds[from] || {}).name || from,
      code: code_(r.Course_Code), sec: pad3_(r.Sec), lab: pad3_(r.Lab),
      title: String(r.Course_Title || ''),
      students: Number(isExtra ? (r.Students_Onsite || 0) : (r.Students || 0)),
      email: String(r.Responsible_Email || '').toLowerCase(),
      date: ymd_(r.Exam_Date), start: hm_(r.Start_Time), end: hm_(r.End_Time),
      wasExtra: !!isExtra
    });
  };
  readSheet_(dst, 'ETL_Sections').forEach(function (r) {
    const sid = String(r.Session_ID).trim();
    if (!sibIds[sid]) return;
    if (String(r.Include).toUpperCase() !== 'TRUE') return;
    push(r, sid, false);
  });
  try {
    readSheet_(dst, 'ETL_Extra_Sections').forEach(function (r) {
      const sid = String(r.Session_ID).trim();
      if (!sibIds[sid]) return;
      if (String(r.Active).toUpperCase() !== 'TRUE') return;
      push(r, sid, true);
    });
  } catch (e) { /* ยังไม่มีชีต */ }
  return out;
}

/** เพิ่มแถวเปล่าใน ETL_Extra_Sections ไว้กรอกตอนใหม่เอง */
function addExtraSectionRow(sessionId) {
  const session = sessionId || DEFAULT_SESSION;
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  const extSh = ensureSheet_(dst, 'ETL_Extra_Sections', EXTRA_COLS, TXT_ID.concat(TXT_TIME));
  const nextId = nextExtraId_(readSheet_(dst, 'ETL_Extra_Sections'));
  const who = Session.getActiveUser().getEmail() || 'script';
  extSh.appendRow([nextId(), session, '', '', '', '000', '', 'ตอนสร้างใหม่',
    '', '', '', '', '', 'normal', '', 'TRUE', '', '', '', '', '', 'TRUE', who, now_()]);
  decorateExtraSheet_(extSh);
  return '➕ เพิ่มแถวเปล่าใน ETL_Extra_Sections แล้ว — กรอกรหัสวิชา ตอน วันเวลา และจำนวนคนที่นั่ง onsite\n' + dst.getUrl();
}


/* ══════════════════════════════════════════════════════════════
   4) allContacts → ชีต Contacts ในฐานข้อมูลระบบ
   ──────────────────────────────────────────────────────────────
   ทำสำเนาไว้ในไฟล์เดียวกับระบบ เพื่อให้หน้าเว็บโหลดรอบเดียวจบ
   ไม่ต้องยิงข้ามไฟล์ตอนเปิดหน้า (ตามข้อจำกัดในบรีฟข้อ 7)
   ต้นทางจริงยังเป็น allContacts เสมอ ที่นี่เป็นสำเนาที่ซิงค์ทับได้ตลอด
   ══════════════════════════════════════════════════════════════ */

function syncContactsToSystem() {
  const from = ssById_('DEST_CONTACTS_ID', DEST.CONTACTS);
  const db = getDb_();
  const rows = readSheet_(from, 'Contacts');
  if (!rows.length) {
    throw new Error('allContacts ยังว่าง — รัน importContacts() ก่อน');
  }

  const stamp = now_();
  const out = rows.map(function (r) {
    return [String(r.Email || '').trim().toLowerCase(), String(r.Name || '').trim(),
            String(r.Unit || '').trim(), String(r.Mobile || '').trim(),
            String(r.Type || '').trim().toLowerCase(), stamp];
  });

  // เก็บคนที่ระบบเพิ่มเองไว้ (Is_Extra) — ไม่มีใน allContacts แต่ห้ามหาย
  const settings = readSheet_(db, 'People_Settings');
  const extras = settings.filter(function (r) { return String(r.Is_Extra).toUpperCase() === 'TRUE'; });

  writeSheet_(db, 'Contacts',
    ['Email', 'Name', 'Unit', 'Mobile', 'Type', 'Synced_At'], out, ['Mobile']);

  const faculty = out.filter(function (r) { return r[4] === 'faculty'; }).length;
  const msg = '✅ ซิงค์เข้าระบบแล้ว ' + out.length + ' คน' +
    ' (faculty ' + faculty + ' / support ' + (out.length - faculty) + ')' +
    (extras.length ? '\nบุคคลเพิ่มเติมที่ระบบเก็บไว้เอง: ' + extras.length + ' คน (ไม่ถูกแตะ)' : '');
  Logger.log(msg);
  return msg;
}

/** สรุปสถานะรายชื่อทั้ง 2 ชั้น ไว้โชว์บนหน้าเว็บ */
function contactsStatus_() {
  const out = { source: 0, sourceAt: '', system: 0, systemAt: '', stale: false };
  try {
    const allc = readSheet_(ssById_('DEST_CONTACTS_ID', DEST.CONTACTS), 'Contacts');
    out.source = allc.length;
    out.sourceAt = allc.length ? String(allc[0].Synced_At || '') : '';
  } catch (e) { /* ไฟล์อาจยังว่าง */ }
  try {
    const sys = readSheet_(getDb_(), 'Contacts');
    out.system = sys.length;
    out.systemAt = sys.length ? String(sys[0].Synced_At || '') : '';
  } catch (e) { /* ยังไม่เคยซิงค์ */ }
  out.stale = out.source !== out.system || (!!out.sourceAt && out.sourceAt > out.systemAt);
  return out;
}


/**
 * ⛔ ห้ามลบเวร — ใช้ "ตีตราแทนที่" แทนเสมอ
 *
 * การยืนยันของคนและคำขอยกเวรอ้างถึง Duty_ID ถ้าลบทิ้ง ทุกอย่างที่อ้างถึงจะพังหมด
 * ฟังก์ชันนี้จึงแค่เปลี่ยน Status เป็น "ยกเลิก" เขียนเหตุผล และบันทึกลง Duty_Events
 * แถวเดิมยังอยู่ครบ ใช้ตรวจสอบย้อนหลังได้เสมอ
 *
 * @param {Array} dutyIds เวรที่จะถูกแทนที่ — ถ้าไม่ระบุ = ทั้งรอบ
 * @param {Object} replacedBy แผนที่ Duty_ID เดิม → Duty_ID ใหม่ (ถ้ามี)
 */
function supersedeDuties_(sessionId, dutyIds, reason, replacedBy) {
  const session = sessionId || DEFAULT_SESSION;
  const db = getDb_();
  const sh = db.getSheetByName('Duties');
  if (!sh || sh.getLastRow() < 2) return { count: 0, ids: [] };

  const v = sh.getDataRange().getValues();
  const h = v[0].map(String);
  const c = {};
  h.forEach(function (n, i) { c[n] = i; });
  const want = {};
  (dutyIds || []).forEach(function (x) { want[String(x)] = true; });
  const map = replacedBy || {};

  const touched = [], events = [];
  const who = me_() || 'script';
  const stamp = now_();

  for (let i = 1; i < v.length; i++) {
    if (String(v[i][c.Session_ID]).trim() !== session) continue;
    const id = String(v[i][c.Duty_ID]).trim();
    if (dutyIds && !want[id]) continue;
    if (String(v[i][c.Status]).trim() === 'ยกเลิก') continue;

    sh.getRange(i + 1, c.Status + 1).setValue('ยกเลิก');
    if (c.Cancel_Reason !== undefined) sh.getRange(i + 1, c.Cancel_Reason + 1).setValue(reason || 'จัดร่างใหม่');
    if (c.Superseded_By !== undefined && map[id]) sh.getRange(i + 1, c.Superseded_By + 1).setValue(map[id]);
    if (c.Updated_At !== undefined) sh.getRange(i + 1, c.Updated_At + 1).setValue(stamp);

    touched.push(id);
    events.push([Utilities.getUuid().slice(0, 8), id, map[id] ? 'supersede' : 'cancel', who,
      String(v[i][c.Email] || ''), map[id] || '', '',
      (reason || 'จัดร่างใหม่') + (map[id] ? ' → แทนที่ด้วย ' + map[id] : ''), stamp]);
  }

  const ev = db.getSheetByName('Duty_Events');
  if (ev && events.length) {
    ev.getRange(ev.getLastRow() + 1, 1, events.length, events[0].length).setValues(events);
  }
  if (touched.length) bumpLiveStamp_('supersede ' + touched.length + ' duties');
  return { count: touched.length, ids: touched };
}

/** เวอร์ชันร่างล่าสุดของรอบนี้ */
function currentDraftVersion_(session) {
  let max = 0;
  readSheet_(getDb_(), 'Duties').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    max = Math.max(max, Number(r.Draft_Version || 0));
  });
  return max;
}


/**
 * รอบสอบทั้งหมดที่มีอยู่ — จากต้นทาง e-EXAM พร้อมสถานะฝั่งเรา
 * ระบบถือหลายรอบพร้อมกันเสมอ เพราะ stack เป็นตัวสะสมข้ามรอบ
 */
function apiListSessions(viewAs) {
  return guardCap_('etl', function () {
    const src = ssById_('SRC_EXAM_ID', SRC.EXAM);
    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);

    // batch ล่าสุดของแต่ละรอบฝั่งเรา
    const runs = {};
    readSheet_(dst, 'ETL_Runs').forEach(function (r) {
      runs[String(r.Session_ID).trim()] = r;
    });
    const counts = {};
    readSheet_(dst, 'ETL_Sections').forEach(function (r) {
      const k = String(r.Session_ID).trim();
      counts[k] = counts[k] || { sections: 0, included: 0 };
      counts[k].sections++;
      if (String(r.Include).toUpperCase() === 'TRUE') counts[k].included++;
    });

    const out = readSheet_(src, 'Exam_Sessions').map(function (r) {
      const id = String(r.Session_ID).trim();
      const run = runs[id];
      const c = counts[id] || { sections: 0, included: 0 };
      return {
        id: id, term: String(r.Term_ID || ''), type: String(r.Session_Type || ''),
        name: String(r.Name || id),
        sourceStatus: String(r.Status || ''),        // สถานะฝั่ง e-EXAM (open / paused)
        openAt: String(r.Open_At || ''), closeAt: String(r.Close_At || ''),
        imported: !!run,
        etlStatus: run ? String(run.Status) : '',
        runAt: run ? String(run.Run_At) : '',
        sections: c.sections, included: c.included
      };
    });
    // รอบที่ยังไม่มีในต้นทางแต่เราเคยดึงไว้ (กันข้อมูลหาย)
    Object.keys(runs).forEach(function (id) {
      if (!out.some(function (x) { return x.id === id; })) {
        const c = counts[id] || { sections: 0, included: 0 };
        out.push({ id: id, term: id.split('-')[0], type: '', name: id, sourceStatus: '(ไม่มีในต้นทางแล้ว)',
          openAt: '', closeAt: '', imported: true, etlStatus: String(runs[id].Status),
          runAt: String(runs[id].Run_At), sections: c.sections, included: c.included });
      }
    });
    out.sort(function (a, b) { return b.id.localeCompare(a.id); });
    return out;
  });
}


/* ══════════════════════════════════════════════════════════════
   5) ตั้งค่ารายคน — เติมจากรายชื่อกลาง ไม่เขียนทับของเดิม
   ══════════════════════════════════════════════════════════════ */

/**
 * pool ผู้จ่ายข้อสอบ 8 คน — ปิดตายตัวตาม EMS v17
 * จับคู่กับรายชื่อกลางแล้ว: "พรชนก" มี 2 คน ตัวที่ใช่คือฝั่งพนักงาน ไม่ใช่อาจารย์
 */
/** ผู้เปิดห้องหมุนเวียน 2 คน — ยืนยันจากตารางคุมสอบจริง สลับกันคนละ 6 วัน
 *  ทั้งคู่อยู่หน่วยกายภาพและสิ่งแวดล้อม ตรงกับหน้าที่เปิด-ปิดห้อง */
const OPENER_ROTATION = [
  'chanachon.th@cmu.ac.th',    // ชนะชล ทรฤทธิ์
  'thiraphan.y@cmu.ac.th'      // ธีราภัณฑ์ ยะโสภา
];

const DISTRIBUTOR_POOL = [
  'pitcha.k@cmu.ac.th',        // พีชชา กาบปินะ
  'pornchanok.s@cmu.ac.th',    // พรชนก เสนะสุทธิพันธุ์ (พนักงาน)
  'phusanisa.sai@cmu.ac.th',   // ภูษณิศา สายคำ
  'mathawee.m@cmu.ac.th',      // มาธวี เมืองศรี
  'rungtiwa.p@cmu.ac.th',      // รุ่งทิวา ปาลี
  'warinthorn.s@cmu.ac.th',    // วรินทร สมฟอง
  'atikant.s@cmu.ac.th',       // อติกานต์ แสงวิลัย
  'wachirawit.s@cmu.ac.th',    // วชิรวิทย์ สิทธิอาษา (พนักงานใหม่ · อีเมลจริง 2 ต.ค. 69)
  'phatlapha.o@cmu.ac.th'      // ภัทรลภา อุพพา (พนักงานใหม่ · อีเมลจริง 2 ต.ค. 69)
  // เดิมมี 'ketdao.l@cmu.ac.th' (เกตุดาว หลงลืม) — ลาออกแล้ว เอาออกจาก pool ถาวร
  // ตัดออกวันที่ 23 ก.ย. 2569 · ⚠️ ไม่ย้อนแก้ประวัติเก่าใน stack_frequency.csv/Stack_Baseline
];

/**
 * คนที่ "ทำหน้าที่อยู่" แต่ห้าม assign เวรสอบใด ๆ เลย (คุมสอบ/จ่ายข้อสอบ/เปิดห้อง)
 * เพราะตำแหน่งงานขัดกับการลงเวร ไม่ใช่เพราะไม่มีสิทธิ์
 *   หัวหน้างาน — เปลี่ยนตัวได้ แก้อีเมลตรงนี้ตัวเดียว คนเดิมที่พ้นตำแหน่งจะกลับมาเป็นพนักงานปกติเอง
 *              (ไม่ต้องแก้อะไรเพิ่ม เพราะเขาจะหลุดจากลิสต์นี้ทันที)
 *   เลขานุการคณะฯ — กฎเดียวกับหัวหน้างาน
 * ผลกับ People_Settings: Invig_Eligible / Distributor_Pool / Opener_Rotation = FALSE ทั้งหมด
 * ⚠️ ใช้ได้เฉพาะตอนสร้างแถวใหม่ใน ensurePeopleSettings() — แถวที่มีอยู่แล้วต้องไปแก้เองผ่าน
 *    apiSetPersonFlag() หรือแก้ในชีต People_Settings ตรง ๆ (ฟังก์ชันนี้ไม่แตะแถวเดิม)
 */
const NO_EXAM_DUTY = [
  // หัวหน้างานทุกหน่วย (ตำแหน่ง ไม่ใช่ตัวบุคคล — สลับคนได้ แค่แก้อีเมลตรงนี้)
  'kanokwan.pribwai@cmu.ac.th',  // กนกวรรณ อุ่นนันกาศ — หัวหน้างานบริหารงานบุคคล (เดิม: ketsinee.s@cmu.ac.th สิรินภัทร)
  'kraipol.p@cmu.ac.th',         // ไกรพล ปัญญาสุ — หัวหน้างานยุทธศาสตร์และพัฒนาคุณภาพองค์กร
  'napaporn.ph@cmu.ac.th',       // นภาภรณ์ ปัญญาราษฎร์ — หัวหน้างานกลุ่มหลักสูตรและวิชาการ
  'rapattra.h@cmu.ac.th',        // รภัทรา หิรัญรังสิต — หัวหน้างานหน่วยวิจัย
  'paweena.t@cmu.ac.th'          // ปวีณา ธูปทอง — เลขานุการคณะฯ (กฎเดียวกับหัวหน้างาน)
];

/** คนที่คุมสอบไม่ได้เป็นการเฉพาะตัว (ต่างจาก NO_EXAM_DUTY ตรงที่ยังเปิดห้อง/จ่ายข้อสอบได้ปกติ) */
const INVIG_INELIGIBLE_EXTRA = [
  'chanachon.th@cmu.ac.th'   // ชนะชล ทรฤทธิ์ — เปิดห้องได้ตามเดิม แต่คุมสอบไม่ได้
];


/**
 * บุคคลที่ไม่อยู่ในฐานรายชื่อกลาง แต่มีประวัติคุมสอบจริง
 * ต้องมีที่อยู่ในระบบ ไม่งั้นประวัติหายและมอบหมายงานให้ไม่ได้
 *
 *   อาจารย์ต่างคณะ — สอนให้คณะเรา คุมเฉพาะวิชาของตนเอง
 *                     ถ้าจะเพิ่มวิชา/ตอนให้ทีหลัง ต้องมีแถวนี้ก่อน
 *   พนักงานเก่า     — ปิดใช้งานไว้ แต่เก็บประวัติไว้ให้ stack ย้อนหลังครบ
 *
 * ใช้อีเมลสมมติลงท้าย @local เพราะไม่มีอีเมล @cmu.ac.th ในระบบกลาง
 */
const EXTRA_PEOPLE = [
  // email,                    ชื่อ,                 หน่วยงาน,           type,      ใช้งานอยู่
  ['ext.chanikan@local',      'ชนิกานต์',            'พนักงานเก่า',        'support', false],
  ['ext.boonsuchada@local',   'อ.บุญสุชาดา',         'อาจารย์ต่างคณะ',     'faculty', true],
  ['ext.phumis@local',        'อ.ภูมิศร์',            'อาจารย์ต่างคณะ',     'faculty', true],
  ['ext.alice@local',         'รศ.ดร.อลิส ชาร์ป',     'อาจารย์ต่างคณะ',     'faculty', true]
];

/**
 * สร้างแถวตั้งค่ารายคนให้ครบทุกคนในรายชื่อกลาง
 * ค่าเริ่มต้นตามตรรกะของระบบ:
 *   พนักงาน → คุมสอบได้
 *   อาจารย์ → ระบบไม่ assign ให้ (คุมเฉพาะวิชาของตนเอง ซึ่งเป็นคนละเรื่อง)
 *   ผู้เปิดห้อง → ปิดไว้ทุกคน เพราะอยู่นอกขอบเขต optimizer ต้องตั้งเอง
 * แถวที่มีอยู่แล้วไม่ถูกแตะ
 */
function ensurePeopleSettings() {
  const db = getDb_();
  const sh = db.getSheetByName('People_Settings');
  if (!sh) throw new Error('ยังไม่มีชีต People_Settings — รัน setupSheets() ก่อน');

  const contacts = readSheet_(db, 'Contacts');
  if (!contacts.length) throw new Error('ชีต Contacts ว่าง — รัน syncContactsToSystem() ก่อน');

  const have = {};
  readSheet_(db, 'People_Settings').forEach(function (r) {
    have[String(r.Email).toLowerCase()] = true;
  });

  const pool = {};
  DISTRIBUTOR_POOL.forEach(function (e) { pool[e.toLowerCase()] = true; });
  const openers = {};
  OPENER_ROTATION.forEach(function (e) { openers[e.toLowerCase()] = true; });
  const noDuty = {};
  NO_EXAM_DUTY.forEach(function (e) { noDuty[e.toLowerCase()] = true; });
  const invigOff = {};
  INVIG_INELIGIBLE_EXTRA.forEach(function (e) { invigOff[e.toLowerCase()] = true; });

  const add = [], missing = [];
  contacts.forEach(function (c) {
    const email = String(c.Email).toLowerCase();
    if (!email || have[email]) return;
    const isFaculty = String(c.Type).toLowerCase() === 'faculty';
    const blocked = noDuty[email];
    add.push([email,
      (isFaculty || blocked || invigOff[email]) ? 'FALSE' : 'TRUE',   // Invig_Eligible
      (!blocked && pool[email]) ? 'TRUE' : 'FALSE',                  // Distributor_Pool
      (!blocked && openers[email]) ? 'TRUE' : 'FALSE',               // Opener_Rotation
      'TRUE', '', 'FALSE', '', '', '']);
  });
  Object.keys(pool).forEach(function (e) {
    if (!contacts.some(function (c) { return String(c.Email).toLowerCase() === e; })) missing.push(e);
  });

  // บุคคลที่ไม่อยู่ในรายชื่อกลาง — อาจารย์ต่างคณะและพนักงานเก่า
  EXTRA_PEOPLE.forEach(function (x) {
    const email = x[0].toLowerCase();
    if (have[email]) return;
    const isFaculty = x[3] === 'faculty';
    add.push([email,
      isFaculty ? 'FALSE' : 'TRUE',     // Invig_Eligible
      'FALSE',                          // Distributor_Pool — ตั้งเองถ้าต้องการ
      'FALSE',                          // Opener_Rotation
      x[4] ? 'TRUE' : 'FALSE',          // Active
      '', 'TRUE', x[1], x[2], '']);
  });

  if (add.length) {
    sh.getRange(sh.getLastRow() + 1, 1, add.length, add[0].length).setValues(add);
  }

  const all = readSheet_(db, 'People_Settings');
  const nPool = all.filter(function (r) { return String(r.Distributor_Pool).toUpperCase() === 'TRUE'; }).length;
  const nInvig = all.filter(function (r) { return String(r.Invig_Eligible).toUpperCase() === 'TRUE'; }).length;
  const nOpener = all.filter(function (r) { return String(r.Opener_Rotation).toUpperCase() === 'TRUE'; }).length;

  const msg = '✅ ตั้งค่ารายคนแล้ว\\n' +
    'เพิ่มใหม่          : ' + add.length + ' คน (ของเดิมไม่ถูกแตะ)\\n' +
    'คุมสอบได้         : ' + nInvig + ' คน\\n' +
    'pool จ่ายข้อสอบ   : ' + nPool + ' คน' + (nPool !== 8 ? ' ⚠️ ควรเป็น 8' : ' ✅') + '\\n' +
    'ผู้เปิดห้องหมุนเวียน : ' + nOpener + ' คน' + (nOpener !== 2 ? ' ⚠️ ต้องตั้งเอง 2 คน' : ' ✅') + '\\n' +
    (missing.length ? '⚠️ ไม่พบใน Contacts: ' + missing.join(', ') : '');
  Logger.log(msg);
  return msg;
}

function apiEnsurePeopleSettings(viewAs) {
  return guardCap_('admin', function () {
    assertCanAct_(viewAs, 'ensurePeopleSettings');
    return ensurePeopleSettings();
  });
}
