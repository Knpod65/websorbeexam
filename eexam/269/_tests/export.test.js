/**
 * ทดสอบ Export.js (ดาวน์โหลดร่างตารางคุมสอบ / รายงานเต็ม) — รันด้วย: node _tests/export.test.js
 * ทดสอบเฉพาะฟังก์ชันบริสุทธิ์ (shortName_/buildDraftScheduleRows_/buildFullReportSheets_)
 * ด้วยข้อมูลจำลอง — ไม่แตะ Google Sheets เลย
 */
const fs = require('fs'), path = require('path');
const code = fs.readFileSync(path.join(__dirname, '..', 'Export.js'), 'utf8');
eval(code);

let failures = 0;
function assertEq(actual, expected, label) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log('FAIL ' + label + '\n  got:      ' + a + '\n  expected: ' + e);
  } else {
    console.log('ok   ' + label);
  }
}

// ── shortName_ ──
assertEq(shortName_('ผศ.ดร.พิชญ์อาภา พิศุทธ์เศรณี', 'faculty'), 'ผศ.ดร.พิชญ์อาภา', 'shortName_ faculty title+first');
assertEq(shortName_('อ.ดร.Matthew Robson', 'faculty'), 'อ.ดร.Matthew', 'shortName_ faculty english name');
assertEq(shortName_('นางสาวอารยา ฟ้ารุ่งสาง', 'support'), 'อารยา', 'shortName_ support drop title+surname');
assertEq(shortName_('นางสิรินภัทร สมพงษ์ (หัวหน้างาน)', 'support'), 'สิรินภัทร', 'shortName_ support drop parenthetical');

// ── buildDraftScheduleRows_: basic room, zone split distributor, merge split ──
const duties = [
  // ห้อง PSB1101 — อาจารย์ + พนักงาน 1 คน
  { Role: 'อาจารย์คุมวิชาตนเอง', Email: 'prof1@cmu.ac.th', Section_Key: 'K1', Room_Code: 'PSB1101' },
  { Role: 'คุมสอบ', Email: 'staff1@cmu.ac.th', Section_Key: 'K1', Room_Code: 'PSB1101' },
  // ห้อง PSB1101 อีกตอน (merged group) — ไม่มีอาจารย์ มีพนักงาน 2 คน
  { Role: 'คุมสอบ', Email: 'staff2@cmu.ac.th', Section_Key: 'MERGED1', Room_Code: 'PSB1201' },
  { Role: 'คุมสอบ', Email: 'staff3@cmu.ac.th', Section_Key: 'MERGED1', Room_Code: 'PSB1201' },
  // จ่ายข้อสอบ PS โซนเดียวกับ PSB1101/PSB1201, และ EC โซนแยกสำหรับ ECON-A
  { Role: 'จ่ายข้อสอบ', Email: 'distPS@cmu.ac.th', Exam_Date: '2026-10-27', Start_Time: '12:00', Zone: 'PS' },
  { Role: 'จ่ายข้อสอบ', Email: 'distEC@cmu.ac.th', Exam_Date: '2026-10-27', Start_Time: '12:00', Zone: 'EC' },
  // ห้อง ECON-A ที่ตึกอื่น
  { Role: 'อาจารย์คุมวิชาตนเอง', Email: 'prof2@cmu.ac.th', Section_Key: 'K2', Room_Code: 'ECON-A' }
];
const roomAssignments = [
  { Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00', Section_Key: 'K1',
    Course_Code: '126101', Sec: '001', Room_Code: 'PSB1101', Zone: 'PS', Students_Count: 40 },
  { Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00', Section_Key: 'MERGED1',
    Course_Code: '127101+127101', Sec: '003+701', Room_Code: 'PSB1201', Zone: 'PS', Students_Count: 51 },
  { Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00', Section_Key: 'K2',
    Course_Code: '126101', Sec: '701', Room_Code: 'ECON-A', Zone: 'EC', Students_Count: 64 }
];
const openers = [
  { Exam_Date: '2026-10-27', Zone: '', Email: 'opener@cmu.ac.th' }
];
const merges = [
  { Merged_Key: 'MERGED1', Sub_Key: 'K1a', Sub_Course: '127101', Sub_Sec: '003', Sub_Title: 'A', Sub_Students: 28 },
  { Merged_Key: 'MERGED1', Sub_Key: 'K1b', Sub_Course: '127101', Sub_Sec: '701', Sub_Title: 'B', Sub_Students: 23 }
];
const contacts = {
  'prof1@cmu.ac.th': { name: 'ผศ.ดร.พิชญ์อาภา พิศุทธ์เศรณี', type: 'faculty' },
  'prof2@cmu.ac.th': { name: 'อ.ดร.Matthew Robson', type: 'faculty' },
  'staff1@cmu.ac.th': { name: 'นางสาวอารยา ฟ้ารุ่งสาง', type: 'support' },
  'staff2@cmu.ac.th': { name: 'นายชัยตรี ศรีใจ', type: 'support' },
  'staff3@cmu.ac.th': { name: 'นายวชิราวุธ ยาเก๋', type: 'support' },
  'distPS@cmu.ac.th': { name: 'นายวชิรวิทย์ สิทธิอาษา', type: 'support' },
  'distEC@cmu.ac.th': { name: 'นางสาวภัทรลภา อุพพา', type: 'support' },
  'opener@cmu.ac.th': { name: 'นางธีราภัณฑ์ ยะโสภา', type: 'support' }
};
const nameOf = function (email) { return contacts[email] || { name: email, type: 'support' }; };

const rows = buildDraftScheduleRows_(duties, roomAssignments, openers, merges, nameOf);
console.log('\nrows:', JSON.stringify(rows, null, 2));

assertEq(rows.length, 4, 'row count (MERGED1 splits into 2, K1 and K2 stay 1 each)');

const psb1101 = rows.filter(function (r) { return r.room === 'PSB1101'; })[0];
assertEq(psb1101.left, 'ผศ.ดร.พิชญ์อาภา - อารยา', 'PSB1101 left = instructor - staff');
assertEq(psb1101.right, 'วชิรวิทย์ - ธีราภัณฑ์', 'PSB1101 right = PS-zone distributor - opener');

const econA = rows.filter(function (r) { return r.room === 'ECON-A'; })[0];
assertEq(econA.right, 'ภัทรลภา - ธีราภัณฑ์', 'ECON-A right picks EC-zone distributor, not PS one');

const split = rows.filter(function (r) { return r.room === 'PSB1201'; });
assertEq(split.length, 2, 'merged room splits into 2 rows');
assertEq(split.map(function (r) { return r.code + '|' + r.sec + '|' + r.students; }).sort(),
  ['127101|003|28', '127101|701|23'], 'merged room split rows carry correct sub course/sec/students');
split.forEach(function (r) {
  assertEq(r.left, 'ชัยตรี, วชิราวุธ', 'merged room split row keeps the shared staff list: ' + r.code + '|' + r.sec);
  assertEq(r.right, 'วชิรวิทย์ - ธีราภัณฑ์', 'merged room split row keeps the shared dist/opener: ' + r.code + '|' + r.sec);
});

// ── buildFullReportSheets_ smoke test ──
const issues = [
  { Code: 'STAFF_SHORT', Title: 'พนักงานคุมสอบไม่พอในช่วงนี้', Detail: 'ห้อง PSB1201 ขาดอีก 1 คน', Fix: 'เพิ่มคน' },
  { Code: 'ETL_NO_SCHEDULE', Title: 'ไม่เกี่ยว', Detail: 'ไม่ควรถูกกรองเข้ามา', Fix: '' }
];
const sheets = buildFullReportSheets_('1/2569-FINAL', duties, roomAssignments, openers, merges, issues, nameOf);
console.log('\nsheet names:', sheets.map(function (s) { return s.name; }));
assertEq(sheets.map(function (s) { return s.name; }),
  ['สรุป', 'ห้องสอบ', 'เวรคุมสอบ', 'ตอนที่รวมเพราะอาจารย์เดียวกัน', 'ปัญหา'], 'sheet order/names');
const probSheet = sheets.filter(function (s) { return s.name === 'ปัญหา'; })[0];
assertEq(probSheet.rows.length, 1, 'ปัญหา sheet filters out unrelated issue codes (only STAFF_SHORT kept)');

console.log(failures ? ('\n' + failures + ' FAILURE(S)') : '\nALL OK');
process.exit(failures ? 1 : 0);
