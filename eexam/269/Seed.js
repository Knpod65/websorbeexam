/**
 * Seed.js — ข้อมูลตัวอย่างสำหรับ mock/ทดสอบ ตามบรีฟข้อ 8
 * ชื่อและเบอร์เป็นข้อมูลสมมติทั้งหมด
 *
 * ⚠️ รันเฉพาะตอน dev — seedDemoData() จะไม่เขียนทับถ้าชีตมีข้อมูลอยู่แล้ว
 */

const SESSION = '1/2569-FINAL';

/** 1=จันทร์ … 7=อาทิตย์ (ให้ตรงกับ Weekday ใน schema) */
function weekdayOf_(isoDate) {
  const d = new Date(isoDate + 'T00:00:00+07:00');
  return d.getDay() === 0 ? 7 : d.getDay();
}

const DEMO_PEOPLE = [
  // email, ชื่อ, หน่วยงาน, มือถือ, type, คุมสอบได้, pool จ่ายข้อสอบ, เปิดห้อง, วันเริ่มงาน
  ['somchai.j@cmu.ac.th',  'นายสมชาย ใจดี',          'หน่วยบริหารงานบุคคล',        '081-000-0001', 'support', true,  true,  false, '2018-06-01'],
  ['pimchanok.s@cmu.ac.th','นางสาวพิมพ์ชนก สุขใจ',     'งานบริการการศึกษา',          '081-000-0002', 'support', true,  true,  false, '2019-03-15'],
  ['anucha.w@cmu.ac.th',   'นายอนุชา วงศ์ทอง',        'งานบริการการศึกษา',          '081-000-0003', 'support', true,  true,  false, '2017-11-01'],
  ['kanya.p@cmu.ac.th',    'นางกัญญา ประเสริฐ',       'หน่วยการเงินและพัสดุ',        '081-000-0004', 'support', true,  true,  false, '2016-05-20'],
  ['thanawat.k@cmu.ac.th', 'นายธนวัฒน์ กิตติคุณ',      'งานบริการการศึกษา',          '081-000-0005', 'support', true,  true,  false, '2020-08-03'],
  ['naruemon.c@cmu.ac.th', 'นางสาวนฤมล ชัยมงคล',      'หน่วยนโยบายและแผน',          '081-000-0006', 'support', true,  true,  false, '2015-01-12'],
  ['wichai.t@cmu.ac.th',   'นายวิชัย ธรรมรักษ์',       'หน่วยเทคโนโลยีสารสนเทศ',      '081-000-0007', 'support', true,  true,  false, '2019-09-01'],
  ['sudarat.m@cmu.ac.th',  'นางสุดารัตน์ มั่นคง',       'งานบริการการศึกษา',          '081-000-0008', 'support', true,  true,  false, '2014-07-07'],
  // ผู้เปิดห้องสลับวัน 2 คน — คนที่ 2 คุมสอบไม่ได้
  ['prasit.b@cmu.ac.th',   'นายประสิทธิ์ บุญมี',       'หน่วยอาคารสถานที่',           '081-000-0009', 'support', true,  false, true,  '2013-02-01'],
  ['manop.r@cmu.ac.th',    'นายมานพ รุ่งเรือง',        'หน่วยอาคารสถานที่',           '081-000-0010', 'support', false, false, true,  '2012-10-01'],
  // พนักงานใหม่ stack = 0
  ['ratchanok.i@cmu.ac.th','นางสาวรัชนก อินทรา',      'งานบริการการศึกษา',          '081-000-0011', 'support', true,  false, false, '2026-08-01'],
  // อาจารย์
  ['asst.somsak@cmu.ac.th','ผศ.ดร.สมศักดิ์ เกียรติยศ', 'สำนักวิชาการเมืองการปกครอง',  '081-000-0012', 'faculty', false, false, false, '2010-06-01'],
  ['dr.wanida@cmu.ac.th',  'อ.ดร.วนิดา แสงทอง',       'สำนักวิชาการเมืองการปกครอง',  '081-000-0013', 'faculty', false, false, false, '2015-06-01']
];

const DEMO_ROOMS = [
  // code, ชื่อ, อาคาร, ชั้น, คณะเจ้าของ, ยืม?, ความจุ, ความจุสอบ, ผู้ประสาน, เบอร์, ใครเปิด, หมายเหตุ
  ['PSB-HALL', 'ห้องประชุมใหญ่', 'อาคาร 50 ปี', '1', 'รัฐศาสตร์ฯ',   false, 220, 150, '', '', 'ours', 'มีโปรเจกเตอร์', true],
  ['PSB-1101', 'PSB 1101',      'อาคารเรียนรวม', '1', 'รัฐศาสตร์ฯ',   false, 60,  40,  '', '', 'ours', '', true],
  ['PSB-2201', 'ห้องสัมมนาชั้น 2','อาคารเรียนรวม', '2', 'รัฐศาสตร์ฯ',   false, 50,  35,  '', '', 'ours', '', true],
  ['ECB-2201', 'ECB.2201',      'อาคารเศรษฐศาสตร์','2','เศรษฐศาสตร์',  true,  100, 70,  'คุณสมหญิง (ธุรการ ศศ.)', '053-000-201', 'theirs', 'รับ-คืนกุญแจที่ธุรการชั้น 1', true],
  ['ECB-2301', 'ECB.2301',      'อาคารเศรษฐศาสตร์','3','เศรษฐศาสตร์',  true,  40,  25,  'คุณสมหญิง (ธุรการ ศศ.)', '053-000-201', 'theirs', '', true],
  ['ECB-2302', 'ECB.2302',      'อาคารเศรษฐศาสตร์','3','เศรษฐศาสตร์',  true,  40,  25,  'คุณสมหญิง (ธุรการ ศศ.)', '053-000-201', 'theirs', '', true]
];

const DEMO_SECTIONS = [
  // Section_Key, รหัสวิชา, ตอน, ชื่อวิชา, จำนวน นศ., วันสอบ, ช่วง, อาจารย์เจ้าของวิชา
  ['127101-001', '127101', '001', 'Introduction to Political Science',        170, '2026-10-25', 'P1', 'asst.somsak@cmu.ac.th'],
  ['127101-002', '127101', '002', 'Introduction to Political Science',        150, '2026-10-25', 'P1', 'asst.somsak@cmu.ac.th'],
  ['127312-001', '127312', '001', 'Modern Thai State and Political Dynamics', 128, '2026-10-21', 'P2', 'dr.wanida@cmu.ac.th']
];

function seedDemoData() {
  const ss = getDb_();
  setupSheets();
  const done = [];

  // ── Sessions ──
  if (appendIfEmpty_(ss, 'Sessions', [[
    SESSION, 'สอบปลายภาค 1/2569', 'Swap',
    '2026-10-21', '2026-11-02', '2026-10-18 16:00', '2026-10-24 23:59',
    '2026-10-19 09:00', '', ''
  ]])) done.push('Sessions');

  // ── Contacts + People_Settings + Session_Roster ──
  const contacts = DEMO_PEOPLE.map(function (p) { return [p[0], p[1], p[2], p[3], p[4]]; });
  if (appendIfEmpty_(ss, 'Contacts', contacts)) done.push('Contacts');

  const settings = DEMO_PEOPLE.map(function (p) {
    return [p[0], bool_(p[5]), bool_(p[6]), bool_(p[7]), 'TRUE', p[8], 'FALSE', '', '', ''];
  });
  // บุคคลเพิ่มเติมที่ไม่อยู่ในฐานรายชื่อกลาง
  settings.push(['extra.helper1@local', 'TRUE', 'FALSE', 'FALSE', 'TRUE', '2026-09-01',
                 'TRUE', 'นางสาวจันทนา ผู้ช่วยสอบ', 'ผู้ช่วยชั่วคราว', '081-000-0099']);
  if (appendIfEmpty_(ss, 'People_Settings', settings)) done.push('People_Settings');

  const roster = settings.map(function (s) {
    return [SESSION, s[0], 'TRUE', 'admin@cmu.ac.th', '2026-10-01 09:00'];
  });
  if (appendIfEmpty_(ss, 'Session_Roster', roster)) done.push('Session_Roster');

  // ── Rooms ──
  const rooms = DEMO_ROOMS.map(function (r) {
    return [r[0], r[1], r[2], r[3], r[4], bool_(r[5]), r[6], r[7], r[8], r[9], r[10], r[11], bool_(r[12])];
  });
  if (appendIfEmpty_(ss, 'Rooms', rooms)) done.push('Rooms');

  // ── Session_Rooms: ทุกห้อง × ทุกวันสอบ × ทุกช่วง ──
  const dates = examDates_('2026-10-21', '2026-11-02');
  const sr = [];
  dates.forEach(function (d) {
    DEMO_ROOMS.forEach(function (r) {
      PERIODS.forEach(function (p) {
        sr.push([SESSION, r[0], d, p, 'TRUE',
                 r[5] ? 'ยืนยันแล้ว' : '', r[5] ? 'ศธ 6593(7)/1042' : '', 'FALSE']);
      });
    });
  });
  if (appendIfEmpty_(ss, 'Session_Rooms', sr)) done.push('Session_Rooms (' + sr.length + ' แถว)');

  // ── Sections ──
  const secs = DEMO_SECTIONS.map(function (s) {
    return [SESSION, s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], 'TRUE'];
  });
  if (appendIfEmpty_(ss, 'Sections', secs)) done.push('Sections');

  // ── Duties: ฉากสาธิตหน้า 5.3 ──
  // "ฉัน" = somchai.j มีเวรคุมสอบ อา. 25 ต.ค. P1 (คาบที่จะขอแลก)
  const duties = [
    d_('000101', '2026-10-25', 'P1', 'คุมสอบ', '127101-001', 'ECB-2201', 'somchai.j@cmu.ac.th',  'ยืนยันแล้ว'),
    d_('000102', '2026-10-21', 'P2', 'คุมสอบ', '127312-001', 'PSB-1101', 'somchai.j@cmu.ac.th',  'ยืนยันแล้ว'),
    d_('000103', '2026-10-28', 'P3', 'คุมสอบ', '127101-002', 'PSB-HALL', 'somchai.j@cmu.ac.th',  'รอยืนยัน'),
    // เพื่อนที่ว่าง อา. 25 ต.ค. P1 → จะขึ้นเป็น 🟢 ในหน้า 5.3
    d_('000110', '2026-10-21', 'P2', 'คุมสอบ', '127312-001', 'PSB-2201', 'pimchanok.s@cmu.ac.th','ยืนยันแล้ว'),
    // เพื่อนที่ไม่ว่าง อา. 25 ต.ค. P1 → ไปอยู่ในตัวพับ "คนที่ไม่ว่าง"
    d_('000120', '2026-10-25', 'P1', 'คุมสอบ', '127101-002', 'PSB-HALL', 'anucha.w@cmu.ac.th',   'ยืนยันแล้ว'),
    // 🟡 ย้ายตึกช่วงติดกัน: มี P2 ที่ PSB แล้ว ถ้ารับ P3 ที่ ECB จะต้องย้ายตึก
    d_('000130', '2026-10-25', 'P2', 'คุมสอบ', '127101-001', 'PSB-1101', 'kanya.p@cmu.ac.th',    'ยืนยันแล้ว'),
    // ผู้จ่ายข้อสอบ 1 slot = 1 งาน
    d_('000140', '2026-10-25', 'P1', 'จ่ายข้อสอบ', '', '',    'thanawat.k@cmu.ac.th', 'ยืนยันแล้ว'),
    // ผู้เปิดห้องสลับวัน — นับ stack ที่ช่วงสุดท้ายของวัน
    d_('000150', '2026-10-25', 'P3', 'เปิดห้อง', '', '',      'prasit.b@cmu.ac.th',   'ยืนยันแล้ว'),
    d_('000151', '2026-10-26', 'P3', 'เปิดห้อง', '', '',      'manop.r@cmu.ac.th',    'ยืนยันแล้ว'),
    // อาจารย์คุมวิชาตัวเอง
    d_('000160', '2026-10-25', 'P1', 'อาจารย์คุมวิชาตนเอง', '127101-001', 'ECB-2201', 'asst.somsak@cmu.ac.th', 'รอยืนยัน')
  ];
  if (appendIfEmpty_(ss, 'Duties', duties)) done.push('Duties');

  // ── คำขอแลกที่เข้ามาหา "ฉัน" (ทดสอบหน้าเทียบตาราง + ลูกศร) ──
  const swaps = [
    // pimchanok ยกเวรบ่าย 21 ต.ค. ให้ somchai — Duty_B ว่างเสมอ เพราะไม่มีการแลก 1:1
    ['SWP-0001', SESSION, 'DTY-' + SESSION + '-000110', '', 'pimchanok.s@cmu.ac.th',
     'somchai.j@cmu.ac.th', 'รอคู่แลกตอบ', 'ติดประชุมด่วนค่ะ รบกวนช่วยคุมแทนได้ไหมคะ',
     '', '', '', '', '2026-10-22 10:15', 'FALSE'],
    // kanya ประกาศหาคนรับบนกระดาน — Counterpart ว่าง = ยังไม่เจาะจงตัวคน
    ['SWP-0002', SESSION, 'DTY-' + SESSION + '-000130', '',
     'kanya.p@cmu.ac.th', '', 'รอคู่แลกตอบ',
     'ติดงานราชการครับ ใครว่างช่วงนี้ช่วยรับแทนได้ไหมครับ', '', '', '', '',
     '2026-10-22 14:30', 'FALSE']
  ];
  if (appendIfEmpty_(ss, 'Swap_Requests', swaps)) done.push('Swap_Requests');

  const msg = done.length
    ? 'ใส่ข้อมูลตัวอย่างแล้ว:\n- ' + done.join('\n- ') + '\n\nไฟล์: ' + ss.getUrl()
    : 'ทุกชีตมีข้อมูลอยู่แล้ว ไม่ได้เขียนทับ\n\nไฟล์: ' + ss.getUrl();
  Logger.log(msg);
  return msg;
}

function d_(seq, date, period, role, section, room, email, status) {
  return ['DTY-' + SESSION + '-' + seq, SESSION, date, period, weekdayOf_(date),
          role, section, room, email, status, 'draft', ''];
}

function bool_(v) { return v ? 'TRUE' : 'FALSE'; }

/** ไล่วันที่ตั้งแต่ start ถึง end (รวมปลายทาง) */
function examDates_(start, end) {
  const out = [];
  const cur = new Date(start + 'T00:00:00+07:00');
  const last = new Date(end + 'T00:00:00+07:00');
  while (cur <= last) {
    out.push(Utilities.formatDate(cur, 'Asia/Bangkok', 'yyyy-MM-dd'));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

/** เขียนเฉพาะตอนชีตยังว่าง (มีแค่หัวตาราง) — กันเขียนทับข้อมูลจริง */
function appendIfEmpty_(ss, sheetName, rows) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh || sh.getLastRow() > 1 || !rows.length) return false;
  sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  return true;
}

/** ล้างข้อมูลทุกชีต เหลือแค่หัวตาราง — ใช้ตอน dev เท่านั้น */
function clearAllData() {
  const ss = getDb_();
  Object.keys(SCHEMA).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (sh && sh.getLastRow() > 1) {
      sh.getRange(2, 1, sh.getLastRow() - 1, sh.getMaxColumns()).clearContent();
    }
  });
  return 'ล้างข้อมูลทุกชีตแล้ว (หัวตารางยังอยู่)';
}
