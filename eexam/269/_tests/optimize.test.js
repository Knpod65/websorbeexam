/**
 * ทดสอบทั้งสายของการจัดร่าง — รันด้วย: node _tests/optimize.test.js
 *
 * ดึงฟังก์ชันวางแผนจาก Optimize.js + กฎจาก Optimizer.js + Schema.js มารัน
 * โดยสร้าง ctx ขึ้นเองแทนการอ่าน Google Sheets
 * ตรวจว่า A→B→C ทำงานต่อกันได้จริง และกฎเหล็กไม่ถูกละเมิด
 */
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function grab(src, names) {
  let out = '';
  for (const k of names) {
    const i = src.indexOf(k);
    if (i < 0) { console.log('MISSING ' + k); process.exit(1); }
    // บางตัวเป็น array บางตัวเป็น object ต้องดูว่าเปิดด้วยวงเล็บแบบไหน
    const b1 = src.indexOf('{', i), b2 = src.indexOf('[', i);
    const open = (b2 >= 0 && b2 < b1) ? '[' : '{', close = open === '[' ? ']' : '}';
    let d = 0, j = src.indexOf(open, i);
    do { if (src[j] === open) d++; else if (src[j] === close) d--; j++; } while (d > 0 && j < src.length);
    out += src.slice(i, j).replace(/^const ([A-Z_]+) = /, 'globalThis.$1 = ') +
           (k.startsWith('const') ? ';' : '') + '\n';
  }
  return out;
}
let code = '';
code += grab(R('Schema.js'), ['const STAFF_QUOTA = ', 'function quotaFor_']);
code += 'globalThis.TIME_SLOTS=(function(){var o=[];for(var m=480;m<=1110;m+=30)' +
        "o.push(('0'+Math.floor(m/60)).slice(-2)+':'+('0'+(m%60)).slice(-2));return o;})();\n";
code += grab(R('Optimizer.js'), ['const OPT = {', 'function usableSeats_', 'function maxSeats_', 'function seatSqueeze_', 'function pickRooms_', 'function roomPos_', 'function roomOrder_', 'const BUILDING_LINKS_', 'const DOORS_PER_FLOOR_', 'function doorWalk_', 'function floorNum_', 'function walkCost_',
  'function splitStudents_', 'function facultyRoomIndex_', 'function staffNeeded_',
  'function distributorsNeeded_', 'function distCanInvigilate_', 'function distinctRooms_',
  'function perPersonCap_', 'function dutyBand_',
  'function cellKey_', 'function spreadExcess_', 'function spreadScore_', 'function supplyShares_', 'function gapOf_', 'function attachGaps_',
  'function fairIndex_', 'function teamMedianRate_', 'function capFor_', 'function pickScore_',
  'function canTakeMoreToday_', 'function proposeOpenerRotation_', 'function mergeFacultySections_',
  'function addDays_']);
code += grab(R('Swap.js'), ['function periodOfStart_', 'function mins_', 'function timeOverlap_']);
code += grab(R('Etl.js'), ['const SLOT_OWNER = ', 'function pickSlot_']);

globalThis.SLOT_PICK_REG='ตามตารางทะเบียน';
globalThis.SLOT_PICK_INS='ตามที่อาจารย์กรอก';
globalThis.SLOT_PICK_OWN='ผู้ดูแลกำหนดเอง';
code += "var SLOT_PICK_REG=globalThis.SLOT_PICK_REG,SLOT_PICK_INS=globalThis.SLOT_PICK_INS," +
        "SLOT_PICK_OWN=globalThis.SLOT_PICK_OWN;\n";
code += grab(R('Rooms.js'), ['function slotsCovering_']);
code += grab(R('Optimize.js'), ['function roomFreeFor_', 'function planRooms_',
  'function planDistributors_', 'function isBlocked_', 'function assignDuties_',
  'function planOpeners_']);
code += 'function ymd_(v){return String(v).slice(0,10);}\n' +
        'function hm_(v){return String(v).slice(0,5);}\n' +
        'function weekdayOf_(d){var t=new Date(d+"T00:00:00Z");var w=t.getUTCDay();return w===0?7:w;}\n';
eval(code);

let failed = 0;
const check = (ok, msg) => { console.log((ok ? '  ✅ ' : '  ❌ ') + msg); if (!ok) failed++; };

/* ── ข้อมูลสังเคราะห์จากตัวเลขจริงของคณะ ── */
const SLOTS = [
  ['2026-10-21', '12:00', '15:00', 6, 319], ['2026-10-22', '12:00', '15:00', 5, 239],
  ['2026-10-24', '12:00', '15:00', 1, 135], ['2026-10-25', '08:00', '11:00', 11, 323],
  ['2026-10-26', '08:00', '11:00', 5, 189], ['2026-10-26', '15:30', '18:30', 7, 290],
  ['2026-10-28', '12:00', '15:00', 4, 88],  ['2026-10-29', '12:00', '15:00', 1, 85],
  ['2026-10-31', '15:30', '18:30', 4, 133], ['2026-11-01', '15:30', '18:30', 8, 426],
];
const ROOMS = [
  ['PSB1101', 150], ['PSB1201', 50], ['PSB1204', 40], ['PSB1205', 44], ['PSB1206', 44],
  ['PSB1207', 25], ['PSB1208', 25], ['PSB1301', 42], ['PSB1302', 60], ['PSB1303', 10],
  ['PSB1306', 10], ['PSB1307', 32], ['PSB1308', 44], ['PSB1309', 44], ['PSB1310', 54],
  ['PSB1311', 25], ['PSB1312', 25], ['AUD50', 150],
].map(([code, seats]) => ({ code, seats, zone: 'PS', building: 'อาคารรัฐศาสตร์', floor: '1', active: true }));

const sections = [];
SLOTS.forEach(([date, start, end, nSec, students], si) => {
  const per = Math.max(1, Math.floor(students / nSec));
  for (let i = 0; i < nSec; i++) {
    const n = i === nSec - 1 ? students - per * (nSec - 1) : per;
    sections.push({
      Section_Key: 'S' + si + '-' + i, Course_Code: '1271' + (10 + si), Sec: '00' + (i + 1), Lab: '000',
      Exam_Date: date, Start_Time: start, End_Time: end, Students: n,
      Responsible_Email: 'fac' + (i % 4) + '@cmu.ac.th', Include: 'TRUE',
    });
  }
});

const STAFF = 32, FAC = 4;
const settings = {}, contacts = {};
for (let i = 0; i < STAFF; i++) {
  const e = 'staff' + i + '@cmu.ac.th';
  settings[e] = { Email: e, Active: 'TRUE', Invig_Eligible: i < 30 ? 'TRUE' : 'FALSE',
                  Distributor_Pool: i < 8 ? 'TRUE' : 'FALSE',
                  Opener_Rotation: i >= 30 ? 'TRUE' : 'FALSE' };
  contacts[e] = { Email: e, Type: 'support', Name: 'พนักงาน ' + i };
}
for (let i = 0; i < FAC; i++) {
  const e = 'fac' + i + '@cmu.ac.th';
  settings[e] = { Email: e, Active: 'TRUE', Invig_Eligible: 'TRUE',
                  Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' };
  contacts[e] = { Email: e, Type: 'faculty', Name: 'อาจารย์ ' + i };
}

const people = Object.keys(settings).map(e => ({
  email: e, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0,
  rounds: 4, weekendRatio: 0, isNew: false,
}));
const shares = supplyShares_([{ weekday: 1, period: 'P1', count: 1 }]);
const teamRate = 0;
people.forEach(p => attachGaps_(p, shares, teamRate));

/* คนหนึ่งแจ้งไม่ว่าง เพื่อพิสูจน์ว่ากฎแข็งไม่ถูกละเมิด */
const BLOCKED = 'staff3@cmu.ac.th', BLOCKED_DATE = '2026-11-01';
/* รายชื่อนักศึกษาจริงรายตอน — รหัส 9 หลักเรียงขึ้น */
const roster = {};
let sid = 660000000;
sections.forEach(sec => {
  roster[sec.Section_Key] = [];
  for (let i = 0; i < sec.Students; i++) roster[sec.Section_Key].push({ id: String(++sid) });
});

// สต๊อกชั้นจ่ายข้อสอบ (แยกจากภาพรวม) — ในฟิกซ์เจอร์นี้ไม่มีประวัติจริงเหมือนกันทั้งคู่ (teamRate=0)
// แต่ต้องเป็นอ็อบเจ็กต์คนละชุด ไม่ใช่ตัวเดียวกับ people เพราะ give() จะแก้สองชุดนี้แยกกัน
const distPeople = Object.keys(settings).map(e => ({
  email: e, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0,
  rounds: 4, weekendRatio: 0, isNew: false,
}));
distPeople.forEach(p => attachGaps_(p, shares, teamRate));

const ctx = {
  sections, rooms: ROOMS, slotMap: {}, settings, contacts, roster,
  unavail: { [BLOCKED + '|' + BLOCKED_DATE]: [''] },   // เว้นว่าง = ไม่ว่างทั้งวัน
  stacks: { people, teamRate, shares },
  distStacks: { people: distPeople, teamRate, shares },
};

console.log('\n── A) จัดห้อง ──');
const rp = planRooms_(ctx);
console.log('  ตอนทั้งหมด ' + sections.length + ' · จัดห้องได้ ' +
  new Set(rp.allocations.map(a => a.sectionKey)).size + ' ตอน · ใช้ห้องรวม ' + rp.allocations.length + ' รายการ');
console.log('  ปัญหา ' + rp.problems.length + (rp.problems.length ? ': ' + rp.problems[0].detail : ''));
check(rp.allocations.length > 0, 'จัดห้องออกมาได้');
check(rp.problems.length === 0, 'ไม่มีตอนไหนหาห้องไม่ได้');

/* ห้ามมีห้องไหนถูกใช้ซ้อนเวลากัน */
const clash = [];
const byRoom = {};
rp.allocations.forEach(a => {
  const k = a.room + '|' + a.date;
  (byRoom[k] = byRoom[k] || []).forEach(o => {
    if (timeOverlap_(a.window.from, a.window.to, o.from, o.to)) clash.push(k);
  });
  byRoom[k].push(a.window);
});
check(clash.length === 0, 'ไม่มีห้องถูกจองซ้อนเวลากัน' + (clash.length ? ' (' + clash[0] + ')' : ''));

/* ที่นั่งต้องพอทุกห้อง */
const overfull = rp.allocations.filter(a => {
  const r = ROOMS.find(x => x.code === a.room);
  return a.students > usableSeats_(r.seats);
});
check(overfull.length === 0, 'ไม่มีห้องไหนใส่นักศึกษาเกินที่นั่ง (หักเผื่อ ' + OPT.SEAT_BUFFER + ' ที่)');

/* จำนวนคนที่ถูกจัดเข้าห้อง ต้องเท่ากับจำนวนที่ลงทะเบียนเป๊ะ ไม่ตกหล่นไม่ซ้ำ */
const placed = {}, want = {};
rp.allocations.forEach(a => { placed[a.sectionKey] = (placed[a.sectionKey] || 0) + a.students; });
sections.forEach(s2 => { want[s2.Section_Key] = s2.Students; });
const lost = Object.keys(want).filter(k => (placed[k] || 0) !== want[k]);
check(lost.length === 0, 'นักศึกษาถูกจัดเข้าห้องครบทุกคน ไม่ตกหล่น' +
  (lost.length ? ' (ตก ' + lost.length + ' ตอน เช่น ' + lost[0] + ' ได้ ' + (placed[lost[0]]||0) + '/' + want[lost[0]] + ')' : ''));

/* ช่วงรหัสต้องต่อกันและเรียงขึ้น */
const badRange = rp.allocations.filter(a => a.students > 0 && (!a.idFrom || !a.idTo || a.idFrom > a.idTo));
check(badRange.length === 0, 'ทุกห้องมีช่วงรหัสนักศึกษาที่ถูกต้อง');

/* ── ผังที่นั่งรายคน: เรียงรหัสน้อยไปมาก แล้วตัดเข้าห้องตามลำดับ ── */
console.log('\n── A2) ผังที่นั่งรายคน ──');
const seatRows = [];
rp.allocations.forEach(a => {
  if (!a.hasRealIds) return;
  a.seats.forEach((st, i) => seatRows.push({
    sectionKey: a.sectionKey, room: a.room, seq: i + 1, id: st.id, roomSeq: a.seq,
  }));
});
console.log('  ที่นั่งทั้งหมด ' + seatRows.length + ' คน');
check(seatRows.length === sections.reduce((x, s2) => x + s2.Students, 0),
  'ที่นั่งครบเท่าจำนวนนักศึกษาที่ลงทะเบียน');

/* ไม่มีใครถูกจัดสองที่ */
const idSeen = {}, dup = [];
seatRows.forEach(r => { const k = r.sectionKey + '|' + r.id; if (idSeen[k]) dup.push(k); idSeen[k] = 1; });
check(dup.length === 0, 'ไม่มีนักศึกษาคนไหนถูกจัดที่นั่งซ้ำ');

/* ภายในห้องเดียวกัน รหัสต้องเรียงขึ้นตามลำดับที่นั่ง */
const byRoomSec = {};
seatRows.forEach(r => { (byRoomSec[r.sectionKey + '|' + r.room] = byRoomSec[r.sectionKey + '|' + r.room] || []).push(r); });
const notSorted = Object.keys(byRoomSec).filter(k => {
  const list = byRoomSec[k].slice().sort((a, b) => a.seq - b.seq);
  for (let i = 1; i < list.length; i++) if (String(list[i].id) < String(list[i - 1].id)) return true;
  return false;
});
check(notSorted.length === 0, 'ในแต่ละห้อง รหัสนักศึกษาเรียงจากน้อยไปมากตามลำดับที่นั่ง');

/* ข้ามห้อง: ห้องลำดับถัดไปต้องได้รหัสที่มากกว่าห้องก่อนหน้าทั้งหมด (ตัดต่อกันไม่สลับ) */
const bySec = {};
seatRows.forEach(r => { (bySec[r.sectionKey] = bySec[r.sectionKey] || []).push(r); });
const crossBad = Object.keys(bySec).filter(k => {
  const rooms = {};
  bySec[k].forEach(r => { (rooms[r.roomSeq] = rooms[r.roomSeq] || []).push(String(r.id)); });
  const seqs = Object.keys(rooms).map(Number).sort((a, b) => a - b);
  for (let i = 1; i < seqs.length; i++) {
    const prevMax = rooms[seqs[i - 1]].reduce((m, x) => x > m ? x : m, '');
    const curMin = rooms[seqs[i]].reduce((m, x) => (m === '' || x < m) ? x : m, '');
    if (curMin < prevMax) return true;
  }
  return false;
});
const splitSecs = Object.keys(bySec).filter(k => new Set(bySec[k].map(r => r.room)).size > 1);
console.log('  ตอนที่ต้องแยกห้อง ' + splitSecs.length + ' ตอน');
check(crossBad.length === 0,
  'ตอนที่แยกห้อง — ห้องถัดไปได้รหัสที่มากกว่าห้องก่อนหน้าทั้งหมด (ตัดต่อกัน ไม่สลับ)');

console.log('\n── B) กระจายข้อสอบ ──');
const slots = planDistributors_(rp.allocations);
const slotKeys = Object.keys(slots);
console.log('  ช่วงสอบ ' + slotKeys.length + ' ช่วง · ต้องมีคนกระจายรวม ' +
  slotKeys.reduce((a, k) => a + slots[k].distributorsNeeded, 0) + ' คน-ช่วง');
check(slotKeys.length === SLOTS.length, 'จำนวนช่วงสอบตรงกับตารางจริง (' + slotKeys.length + ')');

console.log('\n── B2) คนจ่ายข้อสอบเป็น "คนประจำช่วง" ไม่ใช่ประจำคาบสอบ ──');
{
  /* อาจารย์เลือกเวลาสอบเองได้ ช่วงบ่ายวันเดียวจึงมีได้ทั้ง 12:00–15:00 และ 13:00–16:00
     เกิดขึ้นจริงแล้วในรอบ 1/2569 ที่ 22 ต.ค. บ่าย โซน PS แล้วออกใบจ่ายข้อสอบไปสองใบ
     ทั้งที่กติกาของคณะคือคนเดินส่งข้อสอบคนเดียวรับผิดชอบทั้งช่วง */
  const A = (room, start, end, period, zone) =>
    ({ date: '2027-05-10', start, end, period, zone, room, students: 20,
       staffNeeded: 1, noDist: false, window: start + '-' + end });

  const sl = planDistributors_([
    A('R1', '12:00', '15:00', 'P2', 'PS'),
    A('R2', '12:00', '15:00', 'P2', 'PS'),
    A('R3', '13:00', '16:00', 'P2', 'PS'),
  ]);
  const own = sl['2027-05-10|12:00|15:00'], late = sl['2027-05-10|13:00|16:00'];
  check(own.distributorsNeeded === 1, 'B2: คาบแรกของช่วงถือใบจ่ายข้อสอบ 1 ใบ');
  check(late.distributorsNeeded === 0, 'B2: คาบหลังในช่วงเดียวกันไม่ขอคนเพิ่ม');
  const total = Object.keys(sl).reduce((a, k) => a + sl[k].distributorsNeeded, 0);
  check(total === 1, 'B2: ช่วงบ่ายวันนั้นทั้งช่วงใช้คนเดินส่งข้อสอบคนเดียว');
  const oz = own.zoneList.find(z => z.zone === 'PS');
  check(oz.distRoomCount === 3, 'B2: คนคนนั้นรับผิดชอบห้องของทั้งช่วง (3 ห้อง)');
  check(oz.distFrom === '12:00' && oz.distTo === '16:00',
    'B2: ใบเวรกินเวลาทั้งช่วง 12:00–16:00 ไม่ใช่แค่คาบแรก (กันถูกจองงานอื่นทับ)');
  check(late.zoneList.find(z => z.zone === 'PS').distCoveredBy === '2027-05-10|12:00|15:00',
    'B2: คาบหลังรู้ว่าใบไหนเป็นคนส่งข้อสอบให้');

  // คนละช่วงกัน ต้องแยกใบตามเดิม
  const sl2 = planDistributors_([
    A('R1', '09:00', '11:00', 'P1', 'PS'),
    A('R2', '13:00', '15:00', 'P2', 'PS'),
  ]);
  check(Object.keys(sl2).reduce((a, k) => a + sl2[k].distributorsNeeded, 0) === 2,
    'B2: เช้ากับบ่ายเป็นคนละช่วง ต้องมีคนละใบ');

  // ช่วงเดียวกันแต่คนละโซน ต้องแยกใบ — คนละตึกต้องมีคนเดินของตัวเอง
  const sl3 = planDistributors_([
    A('R1', '12:00', '15:00', 'P2', 'PS'),
    A('E1', '13:00', '16:00', 'P2', 'EC'),
  ]);
  check(Object.keys(sl3).reduce((a, k) => a + sl3[k].distributorsNeeded, 0) === 2,
    'B2: ช่วงเดียวกันแต่คนละโซน ยังต้องมีคนเดินส่งข้อสอบโซนละคน');

  // ห้องเดียวทั้งช่วง (คร่อมสองคาบ) ยังให้คนกระจายคุมห้องนั้นต่อได้
  const sl4 = planDistributors_([A('R1', '12:00', '15:00', 'P2', 'PS')]);
  check(sl4['2027-05-10|12:00|15:00'].zoneList[0].canAlsoInvigilate === true,
    'B2: ทั้งช่วงมีห้องเดียว → คนกระจายคุมห้องนั้นต่อได้ (นับเป็นเวรเดียว)');
  const sl5 = planDistributors_([
    A('R1', '12:00', '15:00', 'P2', 'PS'),
    A('R2', '13:00', '16:00', 'P2', 'PS'),
  ]);
  check(sl5['2027-05-10|12:00|15:00'].zoneList[0].canAlsoInvigilate === false,
    'B2: ทั้งช่วงมีสองห้องคนละคาบ → คนกระจายคุมห้องเองไม่ได้ อยู่สองห้องพร้อมกันไม่ได้');
}

console.log('\n── C) จ่ายเวร ──');
const asg = assignDuties_(ctx, slots);
const invig = asg.duties.filter(d => d.role === 'คุมสอบ');
const dist = asg.duties.filter(d => d.role === 'จ่ายข้อสอบ');
const facD = asg.duties.filter(d => d.role === 'อาจารย์คุมวิชาตนเอง');
console.log('  เวรทั้งหมด ' + asg.duties.length + ' ใบ · คุมสอบ ' + invig.length +
  ' · จ่ายข้อสอบ ' + dist.length + ' · อาจารย์คุมวิชาตนเอง ' + facD.length);
console.log('  ต้องการคน ' + asg.totalNeed + ' คน-ช่วง · เพดานต่อคน ' + asg.baseCap);
console.log('  ขาดคน ' + asg.shortages.length + ' เรื่อง' +
  (asg.shortages.length ? ': ' + asg.shortages[0].detail : ''));
check(asg.duties.length > 0, 'จ่ายเวรออกมาได้');

/* กฎเหล็ก 1: ห้ามจ่ายทับวันที่แจ้งไม่ว่าง */
const violated = asg.duties.filter(d => d.email === BLOCKED && d.date === BLOCKED_DATE);
check(violated.length === 0, 'ไม่จ่ายเวรให้คนที่แจ้งไม่ว่าง (' + BLOCKED + ' วันที่ ' + BLOCKED_DATE + ')');

/* กฎเหล็ก 2: optimize ห้ามเพิ่มงานให้อาจารย์ นอกจากวิชาตัวเอง */
const facExtra = asg.duties.filter(d =>
  (contacts[d.email] || {}).Type === 'faculty' && d.role !== 'อาจารย์คุมวิชาตนเอง');
check(facExtra.length === 0, 'ไม่จ่ายเวรเพิ่มให้อาจารย์ (เจอ ' + facExtra.length + ' ใบ)');

/* กฎเหล็ก 3: 1 คน 1 งานต่อวัน ตอน optimize */
const perDay = {};
asg.duties.filter(d => d.role !== 'อาจารย์คุมวิชาตนเอง')
  .forEach(d => { const k = d.email + '|' + d.date; perDay[k] = (perDay[k] || 0) + 1; });
const over = Object.keys(perDay).filter(k => perDay[k] > OPT.MAX_DUTIES_PER_DAY_OPTIMIZE);
check(over.length === 0, '1 คน 1 งานต่อวัน (เกิน ' + over.length + ' ราย)');

/* กฎเหล็ก 4: ห้ามชนเวลาตัวเอง */
const seen = {}, tclash = [];
asg.duties.forEach(d => {
  const k = d.email + '|' + d.date + '|' + d.start;
  if (seen[k]) tclash.push(k);
  seen[k] = 1;
});
check(tclash.length === 0, 'ไม่มีใครถูกจ่ายซ้อนเวลาตัวเอง');

/* กฎเหล็ก 5: คนคุมต้องมีสิทธิ์คุม · คนจ่ายต้องอยู่ใน pool */
const badInvig = invig.filter(d => settings[d.email].Invig_Eligible === 'FALSE');
const badDist = dist.filter(d => settings[d.email].Distributor_Pool !== 'TRUE');
check(badInvig.length === 0 && badDist.length === 0, 'สิทธิ์ถูกต้องทุกใบ');

/* ⛔ ทุกใบต้องมีเวลาจริง ไม่ใช่แค่ป้ายช่วง
   ฝั่งยกเวรใช้เวลาจริงตรวจการชนเวลา ถ้าปล่อยว่างมันจะถอยไปใช้เวลามาตรฐานของช่วง
   แล้วคำนวณผิดเงียบ ๆ กับวิชาที่อาจารย์เลือกเวลาเอง */
{
  const noTime = asg.duties.filter(d => !d.start || !d.end);
  check(noTime.length === 0,
    'ทุกใบเวรมีเวลาเริ่ม-จบจริง (ขาด ' + noTime.length + ' ใบ)');
  const byRole = {};
  asg.duties.forEach(d => {
    if (!d.start || !d.end) byRole[d.role] = (byRole[d.role] || 0) + 1;
  });
  check(Object.keys(byRole).length === 0,
    'ไม่มีบทบาทไหนที่เวลาหาย (' + JSON.stringify(byRole) + ')');
}

/* ความเป็นธรรม: ช่วงห่างของจำนวนเวรต่อคน */
const cnt = {};
asg.duties.filter(d => d.role !== 'อาจารย์คุมวิชาตนเอง')
  .forEach(d => { cnt[d.email] = (cnt[d.email] || 0) + 1; });
const vals = Object.values(cnt);
console.log('  คนที่ได้เวร ' + vals.length + ' คน · น้อยสุด ' + Math.min(...vals) +
  ' · มากสุด ' + Math.max(...vals));
/* เพดานนี้เคยเป็น 2 — ขยายเป็น 3 ตอนเพิ่มโควตาวันหยุดต่อคน (WEEKEND_OVER_QUOTA)
   เป็นการแลกที่ตั้งใจ: กันไม่ให้ใครโดนวันหยุด 3 จาก 4 วัน แลกกับยอดรวมที่อาจห่างขึ้น 1 ใบ
   เพราะคนที่เต็มโควตาวันหยุดแล้วต้องถอยให้คนอื่น แม้ตัวเองจะเป็นตัวเลือกที่แฟร์ที่สุดก็ตาม
   ของจริงรอบ 1/2569-FINAL ไม่ได้แย่ลง (2-7 ใบ sd 1.07 → 1.02) */
check(Math.max(...vals) - Math.min(...vals) <= 3,
  'ภาระต่อคนห่างกันไม่เกิน 3 ใบ (ห่าง ' + (Math.max(...vals) - Math.min(...vals)) + ')');

/* สิ่งที่ได้มาแลก: ต้องไม่มีใครเกินโควตาวันหยุดของรอบนี้ */
{
  const wkDuties = asg.duties.filter(d => d.role !== 'อาจารย์คุมวิชาตนเอง' &&
                                          weekdayOf_(d.date) >= 6);
  const perPerson = {};
  wkDuties.forEach(d => { (perPerson[d.email] = perPerson[d.email] || new Set()).add(d.date); });
  const eligible = Object.keys(settings)
    .filter(e => String(settings[e].Invig_Eligible).toUpperCase() === 'TRUE').length;
  const quota = eligible ? Math.max(1, Math.ceil(wkDuties.length / eligible)) : 0;
  const over = Object.keys(perPerson).filter(e => perPerson[e].size > quota);
  check(over.length === 0,
    'ไม่มีใครได้วันหยุดเกินโควตาของรอบนี้ (' + quota + ' วัน/คน · เกิน ' + over.length + ' คน)');
}

console.log('\n── D) เวรเปิดห้อง ──');
const openerDuties = asg.duties.filter(d => d.role === 'เปิดห้อง');
const openerDays = new Set();
Object.keys(slots).forEach(k => openerDays.add(slots[k].date));
check(openerDuties.length === openerDays.size,
  'ได้เวรเปิดห้องวันละ 1 ใบพอดี (' + openerDuties.length + '/' + openerDays.size + ' วัน)');

/* ⚠️ กติกาการนับ: 1 วัน = 1 ใบ ลงที่ช่วงแรกของวัน
   ตรึงไว้ด้วยเทสต์ เพราะเป็น "วิธีนับ" ไม่ใช่ "เวลาทำงานจริง"
   ถ้าใครเผลอแก้ให้ลงหลายใบ/วัน stack ของคนเปิดห้องจะเฟ้อทันที */
{
  const perDay = {};
  openerDuties.forEach(d => { perDay[d.date] = (perDay[d.date] || 0) + 1; });
  const many = Object.keys(perDay).filter(k => perDay[k] > 1);
  check(many.length === 0,
    'เวรเปิดห้องนับวันละ 1 ใบเสมอ ไม่ว่าวันนั้นจะสอบกี่ช่วง (วันที่เกิน ' + many.length + ')');
}

/* ลงช่องตามเวลาเริ่มของรอบแรกของวันนั้นเท่านั้น */
const firstSlotOfDay = {};
Object.keys(slots).forEach(k => {
  const s = slots[k];
  const cur = firstSlotOfDay[s.date];
  if (!cur || mins_(s.start) < mins_(cur.start)) firstSlotOfDay[s.date] = s;
});
const badOpenerPeriod = openerDuties.filter(d => d.period !== firstSlotOfDay[d.date].period);
check(badOpenerPeriod.length === 0,
  'เวรเปิดห้องลงช่องตามเวลาเริ่มของรอบแรกของวันนั้นเท่านั้น');
const dupOpenerDay = {};
const openerDupBad = openerDuties.filter(d => {
  const k = d.email + '|' + d.date;
  if (dupOpenerDay[k]) return true;
  dupOpenerDay[k] = true;
  return false;
});
check(openerDupBad.length === 0, 'ไม่มีใครได้เวรเปิดห้องซ้ำวันเดียวกัน');

/* ในฟิกซ์เจอร์นี้ผู้เปิดห้องทั้งสองคน Invig_Eligible=FALSE — ต้องไม่มีทางได้เวรคุมสอบเลย แม้เป็น fallback */
const openerEmails = Object.keys(settings).filter(e => settings[e].Opener_Rotation === 'TRUE');
const openerInvig = invig.filter(d => openerEmails.indexOf(d.email) >= 0);
check(openerInvig.length === 0,
  'ผู้เปิดห้องที่ Invig_Eligible=FALSE ไม่มีทางถูกเลือกคุมสอบแบบ fallback (เจอ ' + openerInvig.length + ' ใบ)');

console.log('\n── D2) คนเปิดห้องคุมสอบไม่ได้เลย แม้จะขาดคน ──');
{
  // สร้าง ctx จิ๋วแยกต่างหาก: 1 ห้อง ต้องการคุม 2 คน แต่มีคนคุมสอบได้จริงแค่ 1
  // (อีกคนแจ้งไม่ว่าง) ผู้เปิดห้องของวันนั้น (Invig_Eligible=TRUE) ต้องถูกดึงมาคุมเพิ่มแทนการขาดคน
  const miniSections = [{
    Section_Key: 'MINI-1', Course_Code: '999999', Sec: '001', Lab: '000',
    Exam_Date: '2027-01-04', Start_Time: '08:00', End_Time: '11:00',
    Students: 60, Responsible_Email: '', Include: 'TRUE',
  }];
  const miniRooms = [{ code: 'MINI-A', seats: 62, zone: 'MZ', building: 'อาคารทดสอบ', floor: '1', active: true }];
  const miniSettings = {
    // proposeOpenerRotation_() ต้องมีคนหมุนเวียนอย่างน้อย 2 คนถึงจะทำงาน (ไม่งั้นคืน [] ตรงๆ)
    // มีสอบแค่ 1 วัน -> วันที่ 0 ได้ openerEmails[0] เสมอ = opener.can (มาก่อนตามลำดับคีย์)
    'regular@test.local': { Email: 'regular@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
    'blocked@test.local': { Email: 'blocked@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
    'opener.can@test.local': { Email: 'opener.can@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'TRUE' },
    // Invig_Eligible=FALSE โดยตั้งใจ — มีไว้แค่ให้ proposeOpenerRotation_() มีคนหมุนครบ 2 คน ไม่ใช่ผู้สมัครคุมสอบ
    'opener.other@test.local': { Email: 'opener.other@test.local', Active: 'TRUE', Invig_Eligible: 'FALSE', Distributor_Pool: 'FALSE', Opener_Rotation: 'TRUE' },
  };
  const miniContacts = {};
  Object.keys(miniSettings).forEach(e => { miniContacts[e] = { Email: e, Type: 'support', Name: e }; });
  const miniPeople = Object.keys(miniSettings).map(e => ({
    email: e, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0, rounds: 0, weekendRatio: 0, isNew: true,
  }));
  const miniShares = supplyShares_([{ weekday: 1, period: 'P1', count: 1 }]);
  miniPeople.forEach(p => attachGaps_(p, miniShares, 0));
  const miniDistPeople = Object.keys(miniSettings).map(e => ({
    email: e, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0, rounds: 0, weekendRatio: 0, isNew: true,
  }));
  miniDistPeople.forEach(p => attachGaps_(p, miniShares, 0));
  const miniCtx = {
    sections: miniSections, rooms: miniRooms, slotMap: {}, settings: miniSettings, contacts: miniContacts,
    roster: {}, unavail: { 'blocked@test.local|2027-01-04': [''] },
    stacks: { people: miniPeople, teamRate: 0, shares: miniShares },
    distStacks: { people: miniDistPeople, teamRate: 0, shares: miniShares },
  };
  const miniRp = planRooms_(miniCtx);
  check(miniRp.problems.length === 0, 'จิ๋ว: จัดห้องได้ (ต้องการคุม 2 คน)');
  const miniSlots = planDistributors_(miniRp.allocations);
  const miniAsg = assignDuties_(miniCtx, miniSlots);
  const miniInvig = miniAsg.duties.filter(d => d.role === 'คุมสอบ');
  const miniOpen = miniAsg.duties.filter(d => d.role === 'เปิดห้อง');
  check(miniOpen.length === 1 && miniOpen[0].email === 'opener.can@test.local',
    'จิ๋ว: ผู้เปิดห้องได้เวรเปิดห้องฐาน 1 ใบ');
  /* ⛔ กฎเหล็ก: คนเปิดห้องคุมสอบใน "ช่วงเวลาเดียวกับที่ตัวเองเปิดห้อง" ไม่ได้
     อยู่สองที่พร้อมกันไม่ได้ — ขาดคนก็ต้องฟ้องว่าขาด ไม่ใช่เติมด้วยคนที่ไม่ว่างจริง
     รอบจิ๋วนี้มีช่วงเดียว และเป็นช่วงที่เขาเปิดห้องพอดี จึงต้องไม่ถูกดึง */
  check(!miniInvig.some(d => d.email === 'opener.can@test.local'),
    'จิ๋ว: ผู้เปิดห้องไม่ถูกดึงมาคุมสอบในช่วงเวลาที่ตัวเองกำลังเปิดห้องอยู่');
  check(miniInvig.filter(d => d.email === 'regular@test.local').length === 1,
    'จิ๋ว: คนคุมสอบปกติยังได้ 1 ใบตามเดิม');
  check(miniAsg.shortages.filter(s => s.code === 'STAFF_SHORT').length === 1,
    'จิ๋ว: ขาดคนจริง → ฟ้อง STAFF_SHORT ตรง ๆ ไม่กลบด้วยคนที่ติดงานอยู่');

  /* แต่ fallback ยังต้องทำงานเมื่อเป็น "คนละช่วงเวลา" ของวันเดียวกัน
     เปิดห้องตอนเช้าแล้วมาช่วยคุมตอนบ่าย ทำได้จริง ไม่ได้ชนกัน */
  {
    const two = [
      Object.assign({}, miniSections[0], { Section_Key: 'MINI-AM' }),
      Object.assign({}, miniSections[0], { Section_Key: 'MINI-PM',
        Start_Time: '12:00', End_Time: '15:00' }),
    ];
    const rooms2 = miniRooms.concat([{ code: 'MINI-B', seats: 62, zone: 'MZ',
      building: 'อาคารทดสอบ', floor: '1', active: true }]);
    const ctx2 = Object.assign({}, miniCtx, { sections: two, rooms: rooms2 });
    const rp2 = planRooms_(ctx2);
    const asg2 = assignDuties_(ctx2, planDistributors_(rp2.allocations));
    const inv2 = asg2.duties.filter(d => d.role === 'คุมสอบ');
    const open2 = asg2.duties.filter(d => d.role === 'เปิดห้อง')[0];
    const pulled = inv2.filter(d => d.email === 'opener.can@test.local');
    /* ⛔ กลับด้านจากเดิมโดยตั้งใจ (มติล่าสุด)
       เดิม: ขาดคนจริง ๆ ให้ดึงผู้เปิดห้องมาคุมได้ ถ้าคนละช่วงเวลา
       ใหม่: ห้ามเด็ดขาด — หน้าที่เขาคือดูความเรียบร้อยทั้งตึกทั้งวัน
             เปิดห้องให้ทุกช่วง รับของ แก้ปัญหาหน้างาน
             ถ้าเข้าไปยืนประจำห้องหนึ่ง ห้องที่เหลือก็ไม่มีคนดูแล */
    check(pulled.length === 0,
      'จิ๋ว2: ขาดคนก็ห้ามดึงผู้เปิดห้องมาคุม (เจอ ' + pulled.length + ' ใบ)');
    check(asg2.shortages.some(x => x.code === 'STAFF_SHORT'),
      'จิ๋ว2: ต้องฟ้อง STAFF_SHORT แทน ไม่ใช่ทำให้ตัวเลขครบด้วยการดึงเขาออกจากหน้าที่');
    check(!!open2, 'จิ๋ว2: เขายังได้เวรเปิดห้องของเขาตามปกติ');
  }
}

console.log('\n── D3) ชั้นจ่ายข้อสอบ: ไม่ปนกับภาพรวม (คนละสต๊อก) ──');
{
  // a: ภาพรวมสูง (เคยคุมสอบเยอะ) แต่ไม่เคยจ่ายข้อสอบเลย · b: ภาพรวม 0 แต่จ่ายข้อสอบไปแล้ว 5 ครั้ง
  // ถ้าเลือกด้วยสต๊อกภาพรวม (ของเดิมก่อนมีชั้นนี้) จะเลือก b ผิด เพราะ b ภาพรวมต่ำกว่า
  // ถ้าเลือกด้วยสต๊อกชั้นจ่ายข้อสอบ (ที่เพิ่งทำ) ต้องเลือก a เพราะ a ไม่เคยจ่ายข้อสอบเลย
  const miniSections2 = [{
    Section_Key: 'MINI2-1', Course_Code: '999998', Sec: '001', Lab: '000',
    Exam_Date: '2027-02-01', Start_Time: '08:00', End_Time: '11:00',
    Students: 5, Responsible_Email: '', Include: 'TRUE',
  }];
  const miniRooms2 = [{ code: 'MINI-B', seats: 7, zone: 'MZ2', building: 'อาคารทดสอบ2', floor: '1', active: true }];
  const miniSettings2 = {
    'a@test.local': { Email: 'a@test.local', Active: 'TRUE', Invig_Eligible: 'FALSE', Distributor_Pool: 'TRUE', Opener_Rotation: 'FALSE' },
    'b@test.local': { Email: 'b@test.local', Active: 'TRUE', Invig_Eligible: 'FALSE', Distributor_Pool: 'TRUE', Opener_Rotation: 'FALSE' },
  };
  const miniContacts2 = {};
  Object.keys(miniSettings2).forEach(e => { miniContacts2[e] = { Email: e, Type: 'support', Name: e }; });
  const mk = (email, total) => ({ email, byCell: {}, byWeekday: {}, byPeriod: {}, total, weekend: 0, rounds: 0, weekendRatio: 0, isNew: false });
  const overallPeople = [mk('a@test.local', 10), mk('b@test.local', 0)];
  const distPeople2 = [mk('a@test.local', 0), mk('b@test.local', 5)];
  const shares2 = supplyShares_([{ weekday: 1, period: 'P1', count: 1 }]);
  overallPeople.forEach(p => attachGaps_(p, shares2, 0));
  distPeople2.forEach(p => attachGaps_(p, shares2, 0));
  const miniCtx2 = {
    sections: miniSections2, rooms: miniRooms2, slotMap: {}, settings: miniSettings2, contacts: miniContacts2,
    roster: {}, unavail: {},
    stacks: { people: overallPeople, teamRate: 0, shares: shares2 },
    distStacks: { people: distPeople2, teamRate: 0, shares: shares2 },
  };
  const miniRp2 = planRooms_(miniCtx2);
  const miniSlots2 = planDistributors_(miniRp2.allocations);
  const miniAsg2 = assignDuties_(miniCtx2, miniSlots2);
  const miniDist2 = miniAsg2.duties.filter(d => d.role === 'จ่ายข้อสอบ');
  check(miniDist2.length === 1 && miniDist2[0].email === 'a@test.local',
    'จิ๋ว: เลือกคนจ่ายข้อสอบด้วยสต๊อกชั้นจ่ายข้อสอบ ไม่ใช่ภาพรวม (a ไม่เคยจ่ายเลยแม้ภาพรวมจะสูงกว่า b มาก)');
}

console.log('\n── E) แบ่งนักศึกษาข้ามห้องตามสัดส่วนความจุ (ไม่ยัดห้องแรกจนเต็มก่อน) ──');
{
  const bySection = {};
  rp.allocations.forEach(a => { (bySection[a.sectionKey] = bySection[a.sectionKey] || []).push(a); });
  const splitAllocs = Object.values(bySection).filter(list => list.length > 1);
  console.log('  ตอนที่แยกห้องในฟิกซ์เจอร์นี้ ' + splitAllocs.length + ' ตอน');
  let worstGapPct = 0, worstKey = '';
  splitAllocs.forEach(list => {
    const occ = list.map(a => a.students / usableSeats_(ROOMS.find(r => r.code === a.room).seats));
    const gapPct = (Math.max(...occ) - Math.min(...occ)) * 100;
    if (gapPct > worstGapPct) { worstGapPct = gapPct; worstKey = list[0].sectionKey; }
  });
  console.log('  ช่องว่างเปอร์เซ็นต์เติมห้องที่ห่างที่สุดในกลุ่มเดียวกัน ' + worstGapPct.toFixed(1) + '% (' + worstKey + ')');
  check(splitAllocs.length > 0, 'มีตอนที่ต้องแยกห้องให้ตรวจ (' + splitAllocs.length + ' ตอน)');
  check(worstGapPct <= 15,
    'ทุกห้องในตอนที่ถูกแยก เติมเป็นเปอร์เซ็นต์ใกล้เคียงกัน ไม่ใช่ห้องแรกแน่นแต่ห้องหลังว่างโหรง (ห่างสุด ' +
    worstGapPct.toFixed(1) + '%)');
}

console.log('\n── F) กระจายข้อสอบช่วยคุมได้ต่อเมื่อโซน "ห้องเดียว" จริง ๆ เท่านั้น ──');
{
  // ตอนเดียว 30 คน ห้องเดียวพอ (ไม่ต้องแยก) — กรณีปกติที่กฎนี้ต้องยังใช้ได้เหมือนเดิม
  const secF = [{
    Section_Key: 'F-SINGLE', Course_Code: '777777', Sec: '001', Lab: '000',
    Exam_Date: '2027-03-01', Start_Time: '08:00', End_Time: '11:00',
    Students: 30, Responsible_Email: '', Include: 'TRUE',
  }];
  const roomsF = [{ code: 'F-A', seats: 32, zone: 'FZ', building: 'ตึกทดสอบ', floor: '1', active: true }];
  const settingsF = {
    'dist.f@test.local': { Email: 'dist.f@test.local', Active: 'TRUE', Invig_Eligible: 'FALSE', Distributor_Pool: 'TRUE', Opener_Rotation: 'FALSE' },
    'invig.f1@test.local': { Email: 'invig.f1@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
  };
  const contactsF = {};
  Object.keys(settingsF).forEach(e => { contactsF[e] = { Email: e, Type: 'support', Name: e }; });
  const mkF = email => ({ email, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0, rounds: 0, weekendRatio: 0, isNew: true });
  const peopleF = Object.keys(settingsF).map(mkF);
  const sharesF = supplyShares_([{ weekday: 1, period: 'P1', count: 1 }]);
  peopleF.forEach(p => attachGaps_(p, sharesF, 0));
  const distPeopleF = Object.keys(settingsF).map(mkF);
  distPeopleF.forEach(p => attachGaps_(p, sharesF, 0));
  const ctxF = {
    sections: secF, rooms: roomsF, slotMap: {}, settings: settingsF, contacts: contactsF,
    roster: {}, unavail: {},
    stacks: { people: peopleF, teamRate: 0, shares: sharesF },
    distStacks: { people: distPeopleF, teamRate: 0, shares: sharesF },
  };
  const rpF = planRooms_(ctxF);
  check(rpF.problems.length === 0 && rpF.allocations.length === 1, 'F: ตอนนี้อยู่ห้องเดียวตามคาด (ไม่ต้องแยก)');
  const slotsF = planDistributors_(rpF.allocations);
  const zF = slotsF[Object.keys(slotsF)[0]].zoneList[0];
  check(zF.canAlsoInvigilate === true, 'F: โซนห้องเดียวจริง ๆ — คนกระจายข้อสอบช่วยคุมได้ (พฤติกรรมเดิม)');
  const needBefore = zF.rooms.reduce((s, r) => s + r.staffNeeded, 0);
  const asgF = assignDuties_(ctxF, slotsF);
  const helpedRoom = zF.rooms.find(r => r.distHelps === 'dist.f@test.local');
  check(!!helpedRoom, 'F: ห้องเดียวนั้นถูกคนกระจายข้อสอบช่วยคุมจริง (distHelps ถูกตั้งค่า)');
  const needAfter = zF.rooms.reduce((s, r) => s + r.staffNeeded, 0);
  check(needAfter === needBefore - 1, 'F: โควตาคนคุมของห้องนั้นลดลง 1 พอดี');
}

console.log('\n── F-SPLIT) ตอนสอบเดียวกันแต่ถูกแยกเป็น 2 ห้อง — คนกระจายข้อสอบต้องคุมไปด้วยไม่ได้ ──');
{
  // ⚠️ ย้ำ (แก้กลับจากที่เคยลองขยายกฎ): "ห้องเดียว" หมายถึงนับห้องจริง ๆ ไม่ใช่นับตอนสอบ
  // แม้จะเป็นตอนเดียวกัน ถ้าต้องแยกมากกว่า 1 ห้อง ก็ยังไม่เข้าเงื่อนไขนี้
  const secFS = [{
    Section_Key: 'F-SPLIT', Course_Code: '777778', Sec: '001', Lab: '000',
    Exam_Date: '2027-03-01', Start_Time: '08:00', End_Time: '11:00',
    Students: 90, Responsible_Email: '', Include: 'TRUE',
  }];
  const roomsFS = [
    { code: 'FS-A', seats: 52, zone: 'FSZ', building: 'ตึกทดสอบ', floor: '1', active: true },
    { code: 'FS-B', seats: 42, zone: 'FSZ', building: 'ตึกทดสอบ', floor: '1', active: true },
  ];
  const settingsFS = {
    'dist.fs@test.local': { Email: 'dist.fs@test.local', Active: 'TRUE', Invig_Eligible: 'FALSE', Distributor_Pool: 'TRUE', Opener_Rotation: 'FALSE' },
    'invig.fs1@test.local': { Email: 'invig.fs1@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
    'invig.fs2@test.local': { Email: 'invig.fs2@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
    'invig.fs3@test.local': { Email: 'invig.fs3@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
  };
  const contactsFS = {};
  Object.keys(settingsFS).forEach(e => { contactsFS[e] = { Email: e, Type: 'support', Name: e }; });
  const mkFS = email => ({ email, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0, rounds: 0, weekendRatio: 0, isNew: true });
  const peopleFS = Object.keys(settingsFS).map(mkFS);
  const sharesFS = supplyShares_([{ weekday: 1, period: 'P1', count: 1 }]);
  peopleFS.forEach(p => attachGaps_(p, sharesFS, 0));
  const distPeopleFS = Object.keys(settingsFS).map(mkFS);
  distPeopleFS.forEach(p => attachGaps_(p, sharesFS, 0));
  const ctxFS = {
    sections: secFS, rooms: roomsFS, slotMap: {}, settings: settingsFS, contacts: contactsFS,
    roster: {}, unavail: {},
    stacks: { people: peopleFS, teamRate: 0, shares: sharesFS },
    distStacks: { people: distPeopleFS, teamRate: 0, shares: sharesFS },
  };
  const rpFS = planRooms_(ctxFS);
  check(rpFS.allocations.length === 2, 'F-SPLIT: ตอนนี้ถูกแยกเป็น 2 ห้องตามคาด');
  const slotsFS = planDistributors_(rpFS.allocations);
  const zFS = slotsFS[Object.keys(slotsFS)[0]].zoneList[0];
  check(zFS.canAlsoInvigilate === false,
    'F-SPLIT: แม้เป็นตอนสอบเดียวกัน แต่แยก 2 ห้อง — คนกระจายข้อสอบคุมไปด้วยไม่ได้');
}

console.log('\n── F2) โซนมี 2 ตอนสอบต่างกัน — คนกระจายข้อสอบต้องคุมไปด้วยไม่ได้ ──');
{
  const secF2 = [
    { Section_Key: 'F2-A', Course_Code: '777801', Sec: '001', Lab: '000',
      Exam_Date: '2027-03-02', Start_Time: '08:00', End_Time: '11:00',
      Students: 8, Responsible_Email: '', Include: 'TRUE' },
    { Section_Key: 'F2-B', Course_Code: '777802', Sec: '001', Lab: '000',
      Exam_Date: '2027-03-02', Start_Time: '08:00', End_Time: '11:00',
      Students: 8, Responsible_Email: '', Include: 'TRUE' },
  ];
  const roomsF2 = [
    { code: 'F2-A', seats: 12, zone: 'FZ2', building: 'ตึกทดสอบ2', floor: '1', active: true },
    { code: 'F2-B', seats: 12, zone: 'FZ2', building: 'ตึกทดสอบ2', floor: '1', active: true },
  ];
  const settingsF2 = {
    'dist.f2@test.local': { Email: 'dist.f2@test.local', Active: 'TRUE', Invig_Eligible: 'FALSE', Distributor_Pool: 'TRUE', Opener_Rotation: 'FALSE' },
    'invig.f2a@test.local': { Email: 'invig.f2a@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
    'invig.f2b@test.local': { Email: 'invig.f2b@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
  };
  const contactsF2 = {};
  Object.keys(settingsF2).forEach(e => { contactsF2[e] = { Email: e, Type: 'support', Name: e }; });
  const mkF2 = email => ({ email, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0, rounds: 0, weekendRatio: 0, isNew: true });
  const peopleF2 = Object.keys(settingsF2).map(mkF2);
  const sharesF2 = supplyShares_([{ weekday: 1, period: 'P1', count: 1 }]);
  peopleF2.forEach(p => attachGaps_(p, sharesF2, 0));
  const distPeopleF2 = Object.keys(settingsF2).map(mkF2);
  distPeopleF2.forEach(p => attachGaps_(p, sharesF2, 0));
  const ctxF2 = {
    sections: secF2, rooms: roomsF2, slotMap: {}, settings: settingsF2, contacts: contactsF2,
    roster: {}, unavail: {},
    stacks: { people: peopleF2, teamRate: 0, shares: sharesF2 },
    distStacks: { people: distPeopleF2, teamRate: 0, shares: sharesF2 },
  };
  const rpF2 = planRooms_(ctxF2);
  check(rpF2.allocations.length === 2, 'F2: 2 ตอน ได้คนละห้อง');
  const slotsF2 = planDistributors_(rpF2.allocations);
  const zF2 = slotsF2[Object.keys(slotsF2)[0]].zoneList[0];
  check(zF2.canAlsoInvigilate === false,
    'F2: โซนที่มี 2 ตอนสอบต่างกันในห้องต่างกัน คนกระจายข้อสอบคุมไปด้วยไม่ได้ (ต้องส่ง 2 ชุด)');
}

console.log('\n── G) เลือกห้องแยกแบบ "ติดกัน" ไม่ใช่แค่ห้องใหญ่สุดก่อน ──');
{
  // Z1=10, Z2=10, Z3=40, Z4=10 เรียงติดกันตามรหัส ต้องการ 45 ที่นั่ง (ไม่มีห้องเดียวพอ)
  // แบบเดิม (ไล่ห้องใหญ่สุดก่อน) จะได้ Z3+Z1 (ข้าม Z2 ไปเลย ไม่ติดกัน)
  // แบบใหม่ต้องได้ช่วงห้องที่ติดกันจริง ๆ เช่น Z2+Z3 หรือ Z3+Z4 ไม่ใช่ Z1+Z3
  const roomsG = [
    { code: 'Z1', seats: 10, zone: 'GZ', building: 'ตึกจี', floor: '1', active: true },
    { code: 'Z2', seats: 10, zone: 'GZ', building: 'ตึกจี', floor: '1', active: true },
    { code: 'Z3', seats: 40, zone: 'GZ', building: 'ตึกจี', floor: '1', active: true },
    { code: 'Z4', seats: 10, zone: 'GZ', building: 'ตึกจี', floor: '1', active: true },
  ];
  const pickedG = pickRooms_(45, roomsG);
  const codesG = pickedG.map(r => r.code);
  console.log('  เลือกได้:', codesG.join(', '));
  check(pickedG.length === 2, 'G: เลือก 2 ห้อง (น้อยที่สุดที่พอ)');
  check(!(codesG.includes('Z1') && codesG.includes('Z3') && !codesG.includes('Z2')),
    'G: ไม่ข้าม Z2 ไปเลือก Z1+Z3 (ห้องไม่ติดกัน) แบบเดิม');
  const idxG = codesG.map(c => roomsG.findIndex(r => r.code === c)).sort((a, b) => a - b);
  check(idxG[idxG.length - 1] - idxG[0] === idxG.length - 1,
    'G: ห้องที่เลือกเป็นช่วงต่อเนื่องติดกันจริง (ไม่มีห้องอื่นคั่นกลาง)');
}

console.log('\n── G2) ห้องที่แยกต้องเดินถึงกันจริง: คิดเป็นระยะเดิน (PSB1↔PSB2 เชื่อมกันชั้น 2) ──');
{
  const PS = 'อาคารรัฐศาสตร์', Y50 = 'อาคาร 50 ปี';
  const R = (code, seats, floor, building) =>
    ({ code, seats, floor: String(floor), building, zone: 'PS', active: true });

  // เคสจริง 126101/004 รอบ 1/2569 — ห้องที่เหลือคร่อมสองชั้น
  // แบบเดิมได้ PSB1207(ช.2) + อีกสามห้องชั้น 3 · แบบใหม่ต้องจบในชั้นเดียว
  const crossFloor = pickRooms_(74, [R('PSB1207', 50, 2, PS), R('PSB1306', 20, 3, PS),
                                     R('PSB1311', 50, 3, PS), R('PSB1312', 50, 3, PS)]);
  const cf = crossFloor.map(r => r.code);
  console.log('  คร่อมสองชั้น → ' + cf.join(', '));
  check(new Set(crossFloor.map(r => r.floor)).size === 1, 'G2: เลือกชั้นเดียวกันเมื่อชั้นนั้นพอ');
  check(crossFloor.length === 2, 'G2: ใช้ห้องน้อยที่สุดที่พอ');

  /* ── ห้องที่คั่นกลางต้องนับห้องจริง ไม่ใช่ห้องที่ว่างอยู่ ──
     คนเดินต้องเดินผ่านห้องที่มีคนสอบและห้องที่ปิดใช้งานเหมือนกัน
     เคสจริง: PSB1202 กับ PSB1203 ปิดอยู่ จึงไม่เคยอยู่ในรายการห้องว่าง
     แบบเดิมนับจากรายการ PSB1201 กับ PSB1204 เลยได้ 0 เหมือนติดกัน */
  {
    // สองชุดที่นั่งพอเท่ากัน ห้องเท่ากัน ต่างกันแค่ชิดหรือห่าง
    const pick = pickRooms_(60, [R('PSB1201', 32, 2, PS), R('PSB1204', 32, 2, PS),
                                 R('PSB1207', 32, 2, PS), R('PSB1208', 32, 2, PS)]);
    const got = pick.map(r => r.code).sort().join('+');
    console.log('  เลือกชุดที่ชิดกันจริง → ' + got);
    check(got === 'PSB1207+PSB1208',
      'G2: เอาห้องที่ติดกันจริง ไม่ใช่ห้องที่ดูติดกันเพราะห้องคั่นถูกใช้อยู่ (ได้ ' + got + ')');
  }
  {
    // ห้องคนละอาคารแต่ชั้นเดียวกัน ห้ามเอาเลขห้องมาลบกันข้ามอาคาร
    const pick = pickRooms_(100, [R('AUD50', 60, 3, Y50), R('PSB1302', 60, 3, PS)]);
    check(pick && pick.length === 2, 'G2: ข้ามอาคารได้เมื่อจำเป็น แม้เลขห้องห่างกันมาก');
  }

  /* ── ที่นั่งเท่ากัน เอาชั้นต่ำก่อน ── */
  {
    // ห้องเดียวพอ และมีสองใบที่นั่งเท่ากันพอดี ต่างกันแค่ชั้น
    const pick = pickRooms_(40, [R('PSB1308', 46, 3, PS), R('PSB1205', 46, 2, PS)]);
    console.log('  ที่นั่งเท่ากัน ห้องเดียว → ' + pick[0].code);
    check(pick[0].code === 'PSB1205',
      'G2: ที่นั่งเท่ากัน เอาห้องชั้นต่ำกว่า (ได้ ' + pick[0].code + ')');
  }
  {
    /* ⚠️ ชั้นต้องมาทีหลังที่นั่ง ไม่ใช่มาก่อน
       PSB1101 ชั้น 1 จุ 150 ถ้าชั้นนำหน้า ตอน 40 คนจะคว้าห้องนั้นไปทั้งใบ
       แล้วตอนใหญ่ที่เหลือต้องขึ้นไปแยกห้องบนชั้น 3 */
    const pick = pickRooms_(40, [R('PSB1101', 152, 1, PS), R('PSB1308', 46, 3, PS)]);
    check(pick[0].code === 'PSB1308',
      'G2: ห้องพอดีตัวบนชั้นสูงยังชนะห้องใหญ่โตบนชั้น 1 (ได้ ' + pick[0].code + ')');
  }
  {
    // แยกห้อง สองชุดเหมือนกันทุกอย่าง ต่างกันแค่ชั้น
    const pick = pickRooms_(80, [R('PSB1308', 46, 3, PS), R('PSB1309', 46, 3, PS),
                                 R('PSB1205', 46, 2, PS), R('PSB1206', 46, 2, PS)]);
    const got = pick.map(r => r.code).sort().join('+');
    console.log('  ที่นั่งเท่ากัน แยกห้อง → ' + got);
    check(got === 'PSB1205+PSB1206',
      'G2: ชุดห้องที่เสมอกันหมด เอาชุดที่อยู่ชั้นต่ำกว่า (ได้ ' + got + ')');
  }

  // ชั้นเดียวไม่พอจริง → ยอมข้ามชั้นได้ แต่ต้องอยู่อาคารเดียวกัน
  const mustCross = pickRooms_(120, [R('PSB1207', 50, 2, PS), R('PSB1208', 50, 2, PS),
                                     R('PSB1311', 50, 3, PS)]);
  check(mustCross && mustCross.length === 3, 'G2: ชั้นเดียวไม่พอ → ข้ามชั้นในอาคารเดียวกันได้');
  check(mustCross && new Set(mustCross.map(r => r.building)).size === 1,
    'G2: ข้ามชั้นได้ แต่ยังอยู่อาคารเดียวกัน');

  /* ⚠️ หัวใจของข้อนี้: อาคาร 50 ปี คือ PSB2 และเชื่อมกับอาคารรัฐศาสตร์ (PSB1) ที่ชั้น 2
     คนเดินถึงกันได้จริง จึงไม่ใช่กำแพงห้ามข้าม แต่คิดเป็นระยะเดิน (ขึ้นลงมาที่ชั้น 2 ก่อน) */
  const crossBldg = pickRooms_(120, [R('AUD50', 80, 3, Y50), R('PSB1302', 60, 3, PS)]);
  check(crossBldg && crossBldg.length === 2,
    'G2: เหลือแต่ห้องคนละอาคารที่เชื่อมกันอยู่ → จัดให้ได้ ไม่ตีว่าเดินไม่ถึง');
  check(walkCost_(R('AUD50', 80, 3, Y50), R('PSB1302', 60, 3, PS)) === 3,
    'G2: AUD50(ช.3 PSB2) → PSB1302(ช.3 PSB1) = ลงชั้น2 + ข้ามทางเชื่อม + ขึ้นชั้น3 = 3');
  /* ชั้น 2 ทั้งคู่ = ไม่ต้องขึ้นลงบันได เหลือค่าข้ามทางเชื่อม 1
     บวกระยะเดินตามระเบียงไปถึงปากทาง ซึ่งอยู่ที่ PSB1201 ฝั่งหนึ่ง PSB2204 อีกฝั่งหนึ่ง
     PSB2201 ห่างปากทาง 3 บาน · PSB1204 ห่างปากทาง 3 บาน · 8 บาน = บันได 1 ชั้น */
  check(walkCost_(R('PSB2201', 40, 2, Y50), R('PSB1204', 40, 2, PS)) === 1 + 3/8 + 3/8,
    'G2: ชั้น 2 ทั้งคู่ = ข้ามทางเชื่อม + เดินไประเบียงถึงปากทางทั้งสองฝั่ง');

  /* ── ปากทางเชื่อมอยู่ตรงไหนก็มีผล ──
     เคยคิดว่าห้องชั้น 2 ทุกห้องใกล้ AUD50 เท่ากัน ทั้งที่ PSB1208 อยู่สุดระเบียง
     ต้องเดินผ่านอีกเจ็ดบานกว่าจะถึงปากทางที่ PSB1201 */
  {
    const aud = R('AUD50', 150, 3, Y50);
    const near = walkCost_(R('PSB1201', 50, 2, PS), aud);
    const far  = walkCost_(R('PSB1208', 25, 2, PS), aud);
    console.log('  PSB1201→AUD50 = ' + near + ' · PSB1208→AUD50 = ' + far);
    check(near === 2, 'G2: ห้องตรงปากทางเชื่อม ไม่ต้องเดินตามระเบียงเพิ่ม (ได้ ' + near + ')');
    check(far === 2 + 7/8, 'G2: ห้องสุดระเบียงเดินไกลกว่าเจ็ดบาน (ได้ ' + far + ')');
    check(far > near, 'G2: ห้องสุดระเบียงต้องไกลกว่าห้องตรงปากทาง');
  }
  /* ห้องที่ไม่ได้อยู่ชั้นของทางเชื่อม ไม่คิดระยะระเบียงให้
     เพราะต้องใช้บันได แล้วเราไม่รู้ว่าบันไดอยู่ตรงไหน — ไม่เดาดีกว่าเดาผิด */
  check(walkCost_(R('PSB1312', 25, 3, PS), R('AUD50', 150, 3, Y50)) === 3,
    'G2: ห้องคนละชั้นกับทางเชื่อม ไม่บวกระยะระเบียงที่เดาไม่ได้');
  check(walkCost_(R('X', 10, 1, 'ตึกไกล'), R('PSB1204', 40, 2, PS)) === Infinity,
    'G2: อาคารที่ไม่มีทางเชื่อม = เดินไม่ถึง');
  check(pickRooms_(120, [R('X1', 60, 1, 'ตึกไกล'), R('PSB1302', 60, 3, PS)]) === null,
    'G2: เหลือแต่ห้องที่เดินไม่ถึงกัน → ไม่จัดให้เอง ต้องให้คนตัดสิน');

  // ใกล้กว่าต้องชนะ: อาคารเดียวกันคนละชั้น (เดิน 1) ต้องมาก่อนข้ามทางเชื่อม (เดิน 3)
  const nearFirst = pickRooms_(100, [R('PSB1302', 60, 3, PS), R('PSB1207', 60, 2, PS),
                                     R('AUD50', 60, 3, Y50)]);
  check(nearFirst && new Set(nearFirst.map(r => r.building)).size === 1,
    'G2: มีทางเลือกในอาคารเดียวกัน → ไม่ข้ามทางเชื่อม');

  const inY50 = pickRooms_(70, [R('AUD50', 60, 3, Y50), R('PSB2201', 40, 2, Y50),
                                R('PSB1302', 60, 3, PS)]);
  check(inY50 && new Set(inY50.map(r => r.building)).size === 1 && inY50.length === 2,
    'G2: อาคาร 50 ปี พอในตัวเอง → ไม่ไปหยิบห้องอีกอาคาร');

  /* กันสะกดชื่ออาคารเพี้ยน — ถ้าชื่อใน BUILDING_LINKS_ ไม่ตรงกับทะเบียนห้อง
     ทางเชื่อมจะเงียบ ๆ หายไป ห้องสองอาคารจะกลายเป็น "เดินไม่ถึงกัน" โดยไม่มีใครรู้ */
  {
    const csv = fs.readFileSync(path.join(__dirname, '..', '_data/rooms.csv'), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const H = csv[0].split(',');
    const regRooms = csv.slice(1).map(l => { const c = l.split(','); const o = {};
      H.forEach((h, i) => o[h] = c[i]); return o; });
    const bldgs = new Set(regRooms.map(r => r.Building));
    BUILDING_LINKS_.forEach(L => {
      check(bldgs.has(L.a), 'G2: ชื่ออาคาร "' + L.a + '" ในตารางทางเชื่อม มีอยู่จริงในทะเบียนห้อง');
      check(bldgs.has(L.b), 'G2: ชื่ออาคาร "' + L.b + '" ในตารางทางเชื่อม มีอยู่จริงในทะเบียนห้อง');
    });
    const reg = c => regRooms.find(r => r.Room_Code === c);
    const asRoom = c => ({ code: c, building: reg(c).Building, floor: reg(c).Floor });
    // AUD50 อยู่ชั้น 3 จึงไม่บวกระยะระเบียง · PSB1204 ห่างปากทาง PSB1201 สามบาน
    check(walkCost_(asRoom('AUD50'), asRoom('PSB1204')) === 2 + 3/8,
      'G2: ทะเบียนจริง — AUD50 (PSB2 ช.3) → PSB1204 (PSB1 ช.2) = บันได 1 ชั้น + ทางเชื่อม + ระเบียง 3 บาน');
    /* ปากทางเชื่อมที่เขียนไว้ต้องเป็นห้องที่มีอยู่จริงและอยู่บนชั้นของทางเชื่อม
       ถ้าพิมพ์เลขผิด doorWalk_ จะเงียบ ๆ คืนระยะที่ไม่มีความหมาย */
    BUILDING_LINKS_.forEach(L => {
      [[L.a, L.doorA], [L.b, L.doorB]].forEach(([bld, door]) => {
        const hit = regRooms.find(r => roomPos_({ code: r.Room_Code, sortKey: r.Sort_Key }) === door
                                    && r.Building === bld);
        check(!!hit && String(hit.Floor) === String(L.floor),
          'G2: ปากทางเชื่อม ' + door + ' ของ ' + bld + ' เป็นห้องจริงบนชั้น ' + L.floor);
      });
    });
    check(walkCost_(asRoom('AUD50'), asRoom('PSB2204')) === 1,
      'G2: ทะเบียนจริง — AUD50 กับ PSB2204 อยู่อาคารเดียวกัน ต่างกันชั้นเดียว');
  }

  // ชั้นต้องเทียบแบบตัวเลข ไม่ใช่ตัวอักษร ไม่งั้นชั้น 10 จะมาก่อนชั้น 2
  check(roomOrder_({ floor: '2', code: 'A' }, { floor: '10', code: 'A' }) < 0,
    'G2: ชั้น 2 มาก่อนชั้น 10 (เทียบเป็นตัวเลข)');
}

console.log('\n── H) รวมตอนของอาจารย์คนเดียวกัน สอบพร้อมกัน ถ้าห้องพอ ──');
{
  const secH = [
    { Section_Key: 'H-A', Course_Code: '900001', Sec: '001', Lab: '000', Course_Title: 'วิชา A',
      Exam_Date: '2027-04-01', Start_Time: '08:00', End_Time: '11:00',
      Students: 20, Responsible_Email: 'prof.h@cmu.ac.th', Include: 'TRUE' },
    { Section_Key: 'H-B', Course_Code: '900002', Sec: '001', Lab: '000', Course_Title: 'วิชา B',
      Exam_Date: '2027-04-01', Start_Time: '08:00', End_Time: '11:00',
      Students: 15, Responsible_Email: 'prof.h@cmu.ac.th', Include: 'TRUE' },
    // ตอนของอาจารย์คนละคน เวลาเดียวกัน ต้องไม่ถูกรวมด้วย
    { Section_Key: 'H-C', Course_Code: '900003', Sec: '001', Lab: '000', Course_Title: 'วิชา C',
      Exam_Date: '2027-04-01', Start_Time: '08:00', End_Time: '11:00',
      Students: 5, Responsible_Email: 'other.h@cmu.ac.th', Include: 'TRUE' },
  ];
  const roomsHbig = [{ code: 'H-ROOM', seats: 37, zone: 'HZ', building: 'ตึกเอช', floor: '1', active: true }];
  const mergedBig = mergeFacultySections_(secH, roomsHbig);
  const mergedKeyBig = Object.keys(mergedBig.mergeMap)[0];
  check(Object.keys(mergedBig.mergeMap).length === 1, 'H: รวมได้ 1 กลุ่ม (เฉพาะ A+B ของ prof.h)');
  check(mergedKeyBig === 'H-A+H-B', 'H: กลุ่มที่รวมคือ H-A+H-B');
  const mergedSecBig = mergedBig.sections.find(s => s.Section_Key === mergedKeyBig);
  check(!!mergedSecBig && mergedSecBig.Students === 35, 'H: ตอนรวมมีจำนวนนักศึกษา 35 คนพอดี (20+15)');
  check(mergedBig.sections.some(s => s.Section_Key === 'H-C'), 'H: ตอนของอาจารย์คนอื่น (H-C) ไม่ถูกรวมด้วย ยังแยกอยู่');
  check(mergedBig.sections.length === 2, 'H: เหลือ 2 ตอนหลังรวม (ตอนรวม + H-C)');

  // จัดห้องจริงต้องได้ห้องเดียว ไม่ใช่ 2 ห้อง และมีอาจารย์อยู่ห้องนั้น
  const ctxH = { sections: mergedBig.sections, rooms: roomsHbig, roster: {}, slotMap: {},
    contacts: { 'prof.h@cmu.ac.th': { Email: 'prof.h@cmu.ac.th', Type: 'faculty' } } };
  const rpH = planRooms_(ctxH);
  const allocH = rpH.allocations.filter(a => a.sectionKey === mergedKeyBig);
  check(allocH.length === 1 && allocH[0].room === 'H-ROOM', 'H: ตอนรวมได้ห้องเดียวห้องเดียวกันหมด');
  check(allocH[0].hasFaculty === true && allocH[0].facultyEmail === 'prof.h@cmu.ac.th',
    'H: อาจารย์เจ้าของ (prof.h) อยู่ในห้องรวมนั้น');

  // ห้องเล็กเกินไป (ไม่พอรวม 35 คน) -> ต้องไม่รวม ปล่อยแยกตามปกติ
  const roomsHsmall = [{ code: 'H-SMALL', seats: 22, zone: 'HZ', building: 'ตึกเอช', floor: '1', active: true }];
  const mergedSmall = mergeFacultySections_(secH, roomsHsmall);
  check(Object.keys(mergedSmall.mergeMap).length === 0,
    'H: ห้องใหญ่สุดในรอบนี้ไม่พอรวม (22 < 35) -> ไม่รวม ปล่อยแยกห้องตามปกติ');
  check(mergedSmall.sections.length === 3, 'H: ไม่รวม -> ยังมีครบ 3 ตอนเหมือนเดิม');
}

console.log('\n── I) โทษเวรวันติดกัน (CONSECUTIVE_DAY) ──');
{
  // ทดสอบตรง ๆ ที่ pickScore_: สต๊อกเดียวกันเป๊ะ ต่างกันแค่ consecutiveDay ต้องห่างกันเท่ากับค่าโทษพอดี
  const stI = { gapCell: {}, gapWd: {}, gapPer: {}, gapTotal: 0, weekendRatio: 0 };
  const ctxNo = { weekday: 3, period: 'P2', isWeekend: false, adjacentSameDay: false, consecutiveDay: false };
  const ctxYes = { weekday: 3, period: 'P2', isWeekend: false, adjacentSameDay: false, consecutiveDay: true };
  const diff = pickScore_(stI, ctxYes) - pickScore_(stI, ctxNo);
  check(diff === OPT.PENALTY.CONSECUTIVE_DAY,
    'I: pickScore_ บวกโทษวันติดกันพอดี ' + OPT.PENALTY.CONSECUTIVE_DAY + ' แต้ม (ได้ ' + diff + ')');

  // ทดสอบทั้งสาย: คนที่ทำงานเมื่อวานแล้ว ต้องไม่ถูกเลือกซ้ำวันถัดไปถ้ามีคนอื่นว่างพอ ๆ กัน
  const secI = [
    { Section_Key: 'I-1', Course_Code: '888001', Sec: '001', Lab: '000',
      Exam_Date: '2027-05-03', Start_Time: '08:00', End_Time: '11:00',
      Students: 8, Responsible_Email: '', Include: 'TRUE' },
    { Section_Key: 'I-2', Course_Code: '888002', Sec: '001', Lab: '000',
      Exam_Date: '2027-05-04', Start_Time: '08:00', End_Time: '11:00',
      Students: 8, Responsible_Email: '', Include: 'TRUE' },
  ];
  const roomsI = [
    { code: 'I-A', seats: 10, zone: 'IZ1', building: 'ตึกไอ1', floor: '1', active: true },
    { code: 'I-B', seats: 10, zone: 'IZ2', building: 'ตึกไอ2', floor: '1', active: true },
  ];
  const settingsI = {
    'i1@test.local': { Email: 'i1@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
    'i2@test.local': { Email: 'i2@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
  };
  const contactsI = {};
  Object.keys(settingsI).forEach(e => { contactsI[e] = { Email: e, Type: 'support', Name: e }; });
  const mkI = email => ({ email, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0, rounds: 4, weekendRatio: 0, isNew: false });
  const peopleI = Object.keys(settingsI).map(mkI);
  const sharesI = supplyShares_([{ weekday: 1, period: 'P1', count: 1 }]);
  peopleI.forEach(p => attachGaps_(p, sharesI, 0));
  const distPeopleI = Object.keys(settingsI).map(mkI);
  distPeopleI.forEach(p => attachGaps_(p, sharesI, 0));
  const ctxI = {
    sections: secI, rooms: roomsI, slotMap: {}, settings: settingsI, contacts: contactsI,
    roster: {}, unavail: {},
    stacks: { people: peopleI, teamRate: 0, shares: sharesI },
    distStacks: { people: distPeopleI, teamRate: 0, shares: sharesI },
  };
  const rpI = planRooms_(ctxI);
  const slotsI = planDistributors_(rpI.allocations);
  const asgI = assignDuties_(ctxI, slotsI);
  const invigI = asgI.duties.filter(d => d.role === 'คุมสอบ').sort((a, b) => a.date.localeCompare(b.date));
  console.log('  วันที่ 1 ได้:', invigI.filter(d => d.date === '2027-05-03').map(d => d.email).join(','));
  console.log('  วันที่ 2 ได้:', invigI.filter(d => d.date === '2027-05-04').map(d => d.email).join(','));
  const day1 = new Set(invigI.filter(d => d.date === '2027-05-03').map(d => d.email));
  const day2 = new Set(invigI.filter(d => d.date === '2027-05-04').map(d => d.email));
  const overlap = [...day1].filter(e => day2.has(e));
  check(overlap.length === 0,
    'I: คนที่คุมวันแรกแล้ว ไม่ถูกเลือกซ้ำวันถัดไป (มีอีกคนว่างพอกันเลือกได้) เจอซ้ำ ' + overlap.length + ' คน');
}

console.log('\n── J) โทษเสาร์/อาทิตย์ติดกันข้ามสัปดาห์ (CONSECUTIVE_WEEKEND) ──');
{
  // ทดสอบตรง pickScore_: ต่างกันแค่ consecutiveWeekend ต้องห่างเท่ากับค่าโทษพอดี
  const stJ = { gapCell: {}, gapWd: {}, gapPer: {}, gapTotal: 0, weekendRatio: 0 };
  const ctxNoJ = { weekday: 6, period: 'P2', isWeekend: true, adjacentSameDay: false, consecutiveDay: false, consecutiveWeekend: false };
  const ctxYesJ = { weekday: 6, period: 'P2', isWeekend: true, adjacentSameDay: false, consecutiveDay: false, consecutiveWeekend: true };
  const diffJ = pickScore_(stJ, ctxYesJ) - pickScore_(stJ, ctxNoJ);
  check(diffJ === OPT.PENALTY.CONSECUTIVE_WEEKEND,
    'J: pickScore_ บวกโทษเสาร์/อาทิตย์ติดกันพอดี ' + OPT.PENALTY.CONSECUTIVE_WEEKEND + ' แต้ม (ได้ ' + diffJ + ')');

  // ทดสอบทั้งสาย: เสาร์สัปดาห์ที่แล้วได้เวรไปแล้ว พอถึงเสาร์สัปดาห์นี้ (ห่าง 7 วัน ไม่ใช่วันติดกัน)
  // ต้องหลีกไปให้อีกคนที่ว่างพอกัน ไม่ใช่ได้ซ้ำอีก
  const secJ = [
    { Section_Key: 'J-1', Course_Code: '888101', Sec: '001', Lab: '000',
      Exam_Date: '2027-05-08', Start_Time: '08:00', End_Time: '11:00',   // เสาร์
      Students: 8, Responsible_Email: '', Include: 'TRUE' },
    { Section_Key: 'J-2', Course_Code: '888102', Sec: '001', Lab: '000',
      Exam_Date: '2027-05-15', Start_Time: '08:00', End_Time: '11:00',   // เสาร์ถัดไป (ห่าง 7 วัน)
      Students: 8, Responsible_Email: '', Include: 'TRUE' },
  ];
  const roomsJ = [
    { code: 'J-A', seats: 10, zone: 'JZ1', building: 'ตึกเจ1', floor: '1', active: true },
    { code: 'J-B', seats: 10, zone: 'JZ2', building: 'ตึกเจ2', floor: '1', active: true },
  ];
  const settingsJ = {
    'j1@test.local': { Email: 'j1@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
    'j2@test.local': { Email: 'j2@test.local', Active: 'TRUE', Invig_Eligible: 'TRUE', Distributor_Pool: 'FALSE', Opener_Rotation: 'FALSE' },
  };
  const contactsJ = {};
  Object.keys(settingsJ).forEach(e => { contactsJ[e] = { Email: e, Type: 'support', Name: e }; });
  const mkJ = email => ({ email, byCell: {}, byWeekday: {}, byPeriod: {}, total: 0, weekend: 0, rounds: 4, weekendRatio: 0, isNew: false });
  const peopleJ = Object.keys(settingsJ).map(mkJ);
  const sharesJ = supplyShares_([{ weekday: 6, period: 'P1', count: 1 }]);
  peopleJ.forEach(p => attachGaps_(p, sharesJ, 0));
  const distPeopleJ = Object.keys(settingsJ).map(mkJ);
  distPeopleJ.forEach(p => attachGaps_(p, sharesJ, 0));
  const ctxJ = {
    sections: secJ, rooms: roomsJ, slotMap: {}, settings: settingsJ, contacts: contactsJ,
    roster: {}, unavail: {},
    stacks: { people: peopleJ, teamRate: 0, shares: sharesJ },
    distStacks: { people: distPeopleJ, teamRate: 0, shares: sharesJ },
  };
  const rpJ = planRooms_(ctxJ);
  const slotsJ = planDistributors_(rpJ.allocations);
  const asgJ = assignDuties_(ctxJ, slotsJ);
  const invigJ = asgJ.duties.filter(d => d.role === 'คุมสอบ').sort((a, b) => a.date.localeCompare(b.date));
  console.log('  เสาร์ที่ 1 (8 พ.ค.) ได้:', invigJ.filter(d => d.date === '2027-05-08').map(d => d.email).join(','));
  console.log('  เสาร์ที่ 2 (15 พ.ค.) ได้:', invigJ.filter(d => d.date === '2027-05-15').map(d => d.email).join(','));
  const wk1J = new Set(invigJ.filter(d => d.date === '2027-05-08').map(d => d.email));
  const wk2J = new Set(invigJ.filter(d => d.date === '2027-05-15').map(d => d.email));
  const overlapJ = [...wk1J].filter(e => wk2J.has(e));
  check(overlapJ.length === 0,
    'J: คนที่ได้เสาร์สัปดาห์ที่แล้ว ไม่ถูกเลือกซ้ำเสาร์สัปดาห์นี้ (มีอีกคนว่างพอกันเลือกได้) เจอซ้ำ ' + overlapJ.length + ' คน');
}

/* ══════════════════════════════════════════════════════════════
   K) ใครเป็นเจ้าของวันเวลาสอบ
   ──────────────────────────────────────────────────────────────
   ของจริงในข้อมูล: 9 ตอนที่ทะเบียนจัดไว้อย่าง แต่อาจารย์กรอกไว้อีกอย่าง
   ถ้าลากทุกตอนไปลงตารางทะเบียน = ลบคำตอบที่เขากรอกทิ้งโดยไม่มีใครรู้
   ══════════════════════════════════════════════════════════════ */
console.log('\n── K) เจ้าของวันเวลาสอบ (pickSlot_) ──');
{
  const REG = { date: '2026-11-01', start: '15:30', end: '18:30' };
  const REQ = { date: '2026-10-29', start: '12:00', end: '15:00' };

  let r = pickSlot_('เลือกวัน/เวลาเอง', REG, REQ, '');
  check(r.use === REQ, 'K: อาจารย์เลือกวันเอง → ใช้วันของอาจารย์ ไม่ใช่ของทะเบียน');
  check(r.differs === true, 'K: รู้ว่าสองฝั่งไม่ตรงกัน จึงยกขึ้นมาให้ผู้ดูแลเห็น');

  r = pickSlot_('ตามที่อาจารย์กรอก', REG, REQ, '');
  check(r.use === REQ, 'K: "ตามที่อาจารย์กรอก" ก็คือฝั่งอาจารย์เช่นกัน');

  r = pickSlot_('ตามตารางทะเบียน', REG, REQ, '');
  check(r.use === REG, 'K: อาจารย์กดว่าให้ยึดทะเบียน → ใช้ของทะเบียน แม้จะเคยกรอกวันไว้');

  r = pickSlot_('', REG, REQ, '');
  check(r.use === REG, 'K: ไม่ได้เลือกอะไรเลย → ทะเบียนมาก่อน');

  r = pickSlot_('', null, REQ, '');
  check(r.use === REQ, 'K: ทะเบียนไม่มีตารางให้ → ใช้ที่อาจารย์กรอกแทน ไม่ปล่อยว่าง');
  check(r.differs === false, 'K: มีฝั่งเดียว ไม่นับว่าขัดกัน จึงไม่ไปรบกวนผู้ดูแล');

  r = pickSlot_('เลือกวัน/เวลาเอง', REG, REQ, SLOT_PICK_REG);
  check(r.use === REG, 'K: ผู้ดูแลสั่งให้ยึดทะเบียน → ทับค่าตั้งต้นได้');
  r = pickSlot_('ตามตารางทะเบียน', REG, REQ, SLOT_PICK_INS);
  check(r.use === REQ, 'K: ผู้ดูแลสั่งให้ยึดของอาจารย์ → ทับค่าตั้งต้นได้เช่นกัน');

  const SAME = { date: '2026-11-01', start: '15:30', end: '18:30' };
  check(pickSlot_('เลือกวัน/เวลาเอง', REG, SAME, '').differs === false,
    'K: สองฝั่งตรงกันเป๊ะ ไม่ต้องยกขึ้นมาให้ตัดสิน');

  const OWN = { date: '2026-10-20', start: '15:30', end: '18:30' };
  r = pickSlot_('ตามตารางทะเบียน', REG, REQ, SLOT_PICK_OWN, OWN);
  check(r.use === OWN, 'K: ผู้ดูแลกรอกวันเวลาเอง → ชนะทุกฝั่ง (เคสที่อาจารย์เขียนมาเป็นข้อความ)');
  check(pickSlot_('ตามตารางทะเบียน', REG, REQ, SLOT_PICK_OWN, null).use === REG,
    'K: สั่ง "กำหนดเอง" แต่ไม่ได้กรอกค่า → ไม่ทำให้วันเวลาหาย ตกกลับไปลำดับปกติ');

    check(pickSlot_('อะไรก็ไม่รู้', REG, REQ, '').use === REG,
    'K: ค่าที่ไม่รู้จักในช่อง Schedule_Confirmed ไม่ทำให้พัง — ตกไปที่ลำดับสำรอง');
}

/* ══════════════════════════════════════════════════════════════
   L) ตอนเพิ่ม — ต้องได้ห้องจริง ไม่ใช่ค้างอยู่ในชีต
   ──────────────────────────────────────────────────────────────
   เคสจริง: "ปกติสอบออนไลน์ แต่ขอจองห้องใหญ่เผื่อคนมาสอบที่คณะ"
            และวิชาของอาจารย์นอกคณะที่ต้องกันห้องให้ แต่ไม่ใช่ภาระคุมสอบของคณะ
   ══════════════════════════════════════════════════════════════ */
console.log('\n── L) ตอนเพิ่ม (Extra Sections) ──');
{
  const roomsL = [
    { code: 'PSB1101', seats: 150, zone: 'PS', active: true },
    { code: 'PSB1302', seats: 55, zone: 'PS', active: true },
    { code: 'PSB1201', seats: 50, zone: 'PS', active: true },
  ];
  const secL = [
    { Section_Key: 'L-NORMAL', Course_Code: '111111', Sec: '001', Lab: '000',
      Exam_Date: '2026-10-20', Start_Time: '12:00', End_Time: '15:00',
      Students: 40, Responsible_Email: '', Include: 'TRUE' },
    // ① กันห้องให้คนมาสอบที่คณะ — ยังเป็นภาระของคณะ ต้องมีคนคุม
    { Section_Key: 'EXTRA|EXT-0001', Course_Code: '222222', Sec: '014', Lab: '000',
      Exam_Date: '2026-10-20', Start_Time: '12:00', End_Time: '15:00',
      Students: 50, Responsible_Email: '', Include: 'TRUE',
      Is_Extra: 'TRUE', Extra_Kind: 'ที่นั่ง onsite เพิ่ม', Needs_Invigilation: 'TRUE' },
    // ② อาจารย์นอกคณะ — กันห้องให้ แต่ไม่ใช่ภาระคุมสอบของคณะ
    { Section_Key: 'EXTRA|EXT-0002', Course_Code: '333333', Sec: '701', Lab: '000',
      Exam_Date: '2026-10-20', Start_Time: '12:00', End_Time: '15:00',
      Students: 30, Responsible_Email: '', Include: 'TRUE',
      Is_Extra: 'TRUE', Extra_Kind: 'จัดห้องไม่นับสอบกลาง', Needs_Invigilation: 'FALSE' },
  ];
  const ctxL = { sections: secL, rooms: roomsL, slotMap: {}, settings: {}, contacts: {},
                 roster: {}, unavail: {} };
  const rpL = planRooms_(ctxL);
  const byKey = {};
  rpL.allocations.forEach(a => { (byKey[a.sectionKey] = byKey[a.sectionKey] || []).push(a); });

  check(!!byKey['EXTRA|EXT-0001'], 'L: ตอนเพิ่มแบบ onsite ได้ห้องจริง ไม่ใช่ค้างอยู่ในชีต');
  check(!!byKey['EXTRA|EXT-0002'], 'L: ตอนของอาจารย์นอกคณะก็ได้ห้องเหมือนกัน');
  check(rpL.problems.length === 0, 'L: ไม่มีปัญหาค้าง (' + rpL.problems.map(p => p.code).join(',') + ')');

  const needA = (byKey['EXTRA|EXT-0001'] || []).reduce((n, a) => n + a.staffNeeded, 0);
  const needB = (byKey['EXTRA|EXT-0002'] || []).reduce((n, a) => n + a.staffNeeded, 0);
  check(needA > 0, 'L: ตอนที่นับเป็นภาระของคณะ ต้องมีคนคุม (' + needA + ' คน)');
  check(needB === 0, 'L: ตอนที่กันห้องให้เฉย ๆ ต้องไม่กินคนคุมของคณะ (' + needB + ' คน)');

  // ห้องต้องไม่ถูกจองซ้อนกัน แม้จะเป็นตอนเพิ่ม
  const used = rpL.allocations.map(a => a.room);
  check(new Set(used).size === used.length,
    'L: ตอนเพิ่มจองห้องจริง ห้องเดียวกันไม่ถูกใช้ซ้อนในช่วงเดียวกัน');

  // รวมตอนของอาจารย์คนเดียวกัน (เคส 2 ตอนสอบห้องเดียวกัน) ต้องไม่ทำธงหาย
  const mergeL = mergeFacultySections_([
    { Section_Key: 'EXTRA|EXT-0011', Course_Code: '444444', Sec: '701', Lab: '000',
      Exam_Date: '2026-10-20', Start_Time: '12:00', End_Time: '15:00',
      Students: 30, Responsible_Email: 'out@x.ac.th', Include: 'TRUE',
      Is_Extra: 'TRUE', Extra_Kind: 'จัดห้องไม่นับสอบกลาง', Needs_Invigilation: 'FALSE' },
    { Section_Key: 'EXTRA|EXT-0012', Course_Code: '444444', Sec: '702', Lab: '000',
      Exam_Date: '2026-10-20', Start_Time: '12:00', End_Time: '15:00',
      Students: 23, Responsible_Email: 'out@x.ac.th', Include: 'TRUE',
      Is_Extra: 'TRUE', Extra_Kind: 'จัดห้องไม่นับสอบกลาง', Needs_Invigilation: 'FALSE' },
  ], roomsL);
  const mL = mergeL.sections.filter(x => String(x.Section_Key).indexOf('+') >= 0)[0];
  check(!!mL && mL.Students === 53, 'L: 2 ตอนของอาจารย์คนเดียวกัน รวมเป็นตอนเดียว 53 คน (นั่งห้องเดียวกัน)');
  check(!!mL && String(mL.Is_Extra) === 'TRUE' && String(mL.Needs_Invigilation) === 'FALSE',
    'L: ตอนที่รวมแล้วยังเป็นตอนเพิ่มที่ไม่กินเวรของคณะ — ธงไม่หายตอนรวม');
  const mixL = mergeFacultySections_([
    { Section_Key: 'N1', Course_Code: '5', Sec: '001', Lab: '000', Exam_Date: '2026-10-20',
      Start_Time: '12:00', End_Time: '15:00', Students: 10, Responsible_Email: 'p@x', Include: 'TRUE' },
    { Section_Key: 'EXTRA|EXT-0013', Course_Code: '6', Sec: '001', Lab: '000', Exam_Date: '2026-10-20',
      Start_Time: '12:00', End_Time: '15:00', Students: 10, Responsible_Email: 'p@x', Include: 'TRUE',
      Is_Extra: 'TRUE', Needs_Invigilation: 'FALSE' },
  ], roomsL).sections.filter(x => String(x.Section_Key).indexOf('+') >= 0)[0];
  check(!!mixL && String(mixL.Needs_Invigilation) === 'TRUE',
    'L: รวมตอนปกติเข้ากับตอนเพิ่ม → ยังต้องมีคนคุม ไม่ตัดเวรทิ้งเงียบ ๆ');

  /* ⭐ "ขอคนคุม" กับ "ขอคนเดินส่งข้อสอบ" เป็นคนละคำขอ
     เคสจริง 140104: สอบออนไลน์ ขอแค่ห้องเผื่อคนมาสอบ อาจารย์ดูแลเองทั้งสองอย่าง */
  {
    const roomsN = [{ code: 'BIG', seats: 90, zone: 'PS', active: true }];
    const secN = [{ Section_Key: 'EXTRA|EXT-9001', Course_Code: '140104', Sec: '014', Lab: '000',
      Exam_Date: '2026-10-20', Start_Time: '12:00', End_Time: '15:00',
      Students: 50, Responsible_Email: 'prof@x', Include: 'TRUE',
      Is_Extra: 'TRUE', Extra_Kind: 'ที่นั่ง onsite เพิ่ม',
      Needs_Invigilation: 'FALSE', Needs_Distributor: 'FALSE' }];
    const ctxN = { sections: secN, rooms: roomsN, slotMap: {}, settings: {},
                   contacts: { 'prof@x': { Email: 'prof@x', Name: 'prof', Type: 'faculty' } },
                   roster: {}, unavail: {} };
    const rpN = planRooms_(ctxN);
    check(rpN.allocations.length === 1, 'L: ไม่ขอคนเลย → ยังได้ห้องจริง (กันที่นั่งให้)');
    check(rpN.allocations[0].staffNeeded === 0, 'L: แต่ไม่ต้องใช้พนักงานคุมสักคน');
    check(rpN.allocations[0].hasFaculty === true,
      'L: และยังบันทึกว่าอาจารย์เจ้าของวิชาอยู่ห้องนั้น — เหลือแค่อาจารย์ตามที่ขอ');
    const slN = planDistributors_(rpN.allocations);
    const kN = '2026-10-20|12:00|15:00';
    check(slN[kN].distributorsNeeded === 0, 'L: ไม่ต้องมีคนเดินส่งข้อสอบให้เลย');
    check(slN[kN].zoneList[0].rooms.length === 1,
      'L: ห้องยังอยู่ในสายพาน ไม่ได้หายไปจากการจัด');

    // ขอคนคุม แต่ไม่ขอคนส่งข้อสอบ — ต้องแยกกันได้จริง
    const secN2 = [Object.assign({}, secN[0],
      { Needs_Invigilation: 'TRUE', Responsible_Email: '' })];
    const rpN2 = planRooms_(Object.assign({}, ctxN, { sections: secN2 }));
    check(rpN2.allocations[0].staffNeeded > 0, 'L: ขอคนคุมอย่างเดียว → ต้องมีพนักงานคุม');
    check(planDistributors_(rpN2.allocations)[kN].distributorsNeeded === 0,
      'L: แต่ยังไม่ต้องมีคนเดินส่งข้อสอบ');
  }

  const slotsL = planDistributors_(rpL.allocations);
  const kL = '2026-10-20|12:00|15:00';
  const distRooms = [];
  slotsL[kL].zoneList.forEach(z => z.rooms.forEach(r => distRooms.push(r.sectionKey)));
  const distOnly = [];
  slotsL[kL].zoneList.forEach(z => (z.distRooms || []).forEach(r => distOnly.push(r.sectionKey)));
  check(distOnly.indexOf('EXTRA|EXT-0002') === -1,
    'L: ห้องที่ไม่ขอคนส่งข้อสอบ ไม่ถูกนับตอนหาคนเดินส่ง');
  check(distRooms.indexOf('EXTRA|EXT-0002') >= 0,
    'L: แต่ยังอยู่ในสายพาน — ห้องนั้นยังต้องมีคนคุมและยังบันทึกอาจารย์ได้');
  check(distRooms.indexOf('EXTRA|EXT-0001') >= 0,
    'L: ห้อง onsite ที่ยังเป็นภาระของคณะ ยังต้องมีคนจ่ายข้อสอบตามปกติ');
}

/* ══════════════════════════════════════════════════════════════
   M) ลำดับความแรงของโทษวันหยุด
   ──────────────────────────────────────────────────────────────
   สิ่งที่คนบ่นจริงเรียงจากหนักไปเบา:
     เสียสุดสัปดาห์ 2 สัปดาห์ติด  >  วันธรรมดาติดกัน  >  เสาร์ชนอาทิตย์ก้อนเดียว
   ของเดิมกลับหัว (เสาร์ชนอาทิตย์แพงกว่าสองสุดสัปดาห์) ตัวจัดร่างเลยไล่คน
   ออกจากการทำรวดเดียวจบ ไปโปะเป็นคนละสุดสัปดาห์แทน ซึ่งแย่กว่าในสายตาคนทำงาน
   ══════════════════════════════════════════════════════════════ */
console.log('\n── M) ลำดับความแรงของโทษวันหยุด ──');
{
  const P = OPT.PENALTY;
  const base = { gapCell: {}, gapWd: {}, gapPer: {}, gapTotal: 0, weekendRatio: 0 };
  const wkCtx = { weekday: 7, period: 'P2', isWeekend: true, teamRate: 0 };
  const dayCtx = { weekday: 3, period: 'P2', isWeekend: false, teamRate: 0 };
  const w = o => pickScore_(base, Object.assign({}, wkCtx, o));
  const d = o => pickScore_(base, Object.assign({}, dayCtx, o));

  // ราคารวมของแต่ละสถานการณ์ เทียบกับ "วันธรรมดาเดี่ยว ๆ"
  const plain       = d({});
  const weekdayPair = d({ consecutiveDay: true }) - plain;
  const satSunPair  = (w({}) - plain) + (w({ weekendSameBlock: true, consecutiveDay: true }) - plain);
  const twoWeekends = (w({}) - plain) +
                      (w({ consecutiveWeekend: true }) - plain);

  check(satSunPair > twoWeekends,
    'M: เสาร์ชนอาทิตย์ แย่กว่าเสียสองสุดสัปดาห์ (มติล่าสุด) (' +
    satSunPair + ' > ' + twoWeekends + ')');
  check(twoWeekends > weekdayPair,
    'M: เสียสองสุดสัปดาห์ แย่กว่าวันธรรมดาติดกัน (' + twoWeekends + ' > ' + weekdayPair + ')');

  /* เย็นแล้วเช้าวันถัดไป — ถ้าเลี่ยงวันติดกันไม่ได้ อย่างน้อยอย่าให้เป็นคู่นี้
     เลิก 18:30 แล้วต้องมา 08:00 เหลือพักไม่ถึง 14 ชั่วโมง */
  const evMorn = d({ consecutiveDay: true, eveningToMorning: true }) - plain;
  check(evMorn > weekdayPair,
    'M: เย็นชนเช้า แย่กว่าวันติดกันธรรมดา (' + evMorn + ' > ' + weekdayPair + ')');
  check(evMorn === P.CONSECUTIVE_DAY + P.EVENING_TO_MORNING,
    'M: เย็นชนเช้าบวกทับวันติดกัน ไม่ใช่คิดแทน (' + evMorn + ')');
  check(twoWeekends > evMorn,
    'M: แต่ยังไม่หนักเท่าเสียสองสุดสัปดาห์ (' + twoWeekends + ' > ' + evMorn + ')');

  // ตัวจ่ายเวรตัดสินทีละช่อง จึงต้องให้ "รับต่อให้จบก้อน" ถูกกว่า "เปิดก้อนใหม่"
  // ไม่งั้นทุกคนจะโดนคนละ 1 วันหยุด แล้วสุดสัปดาห์ที่สองไม่เหลือใครที่ยังว่างทั้งก้อน
  /* ⚠️ กลับด้านจากมติเดิมโดยตั้งใจ
     เดิม: รวบให้จบสุดสัปดาห์เดียวดีกว่า → ก้อนเดิมถูกกว่าก้อนใหม่
     ใหม่: เสาร์ชนอาทิตย์คือสิ่งที่แย่ที่สุด → ก้อนเดิมต้องแพงกว่าก้อนใหม่
     ผลคือระบบจะกระจายวันหยุดให้คนละวัน แล้วยอมให้บางคนโดนสองสุดสัปดาห์แทน */
  check(P.WEEKEND_SAME_BLOCK > P.WEEKEND_NEW_BLOCK,
    'M: เติมวันในก้อนเดิม แพงกว่าเปิดก้อนใหม่ (' +
    P.WEEKEND_SAME_BLOCK + ' > ' + P.WEEKEND_NEW_BLOCK + ') — เลี่ยงเสาร์ชนอาทิตย์ก่อน');
  check(P.WEEKEND_SAME_BLOCK > P.CONSECUTIVE_DAY,
    'M: แต่ยังแพงกว่าวันธรรมดาติดกัน (' +
    P.WEEKEND_SAME_BLOCK + ' > ' + P.CONSECUTIVE_DAY + ')');

  // เสาร์ชนอาทิตย์คิดครั้งเดียว ไม่บวกซ้ำกับวันติดกันธรรมดา
  check(w({ weekendSameBlock: true, consecutiveDay: true }) ===
        w({ weekendSameBlock: true }),
    'M: เสาร์ชนอาทิตย์คิดแทนวันติดกัน ไม่บวกซ้อน');
  // แต่ ศ.→ส. หรือ อา.→จ. ยังคิดวันติดกันตามปกติ
  check(w({ consecutiveDay: true }) - w({}) === P.CONSECUTIVE_DAY,
    'M: ศ.→ส. / อา.→จ. ยังคิดโทษวันติดกันเต็ม ' + P.CONSECUTIVE_DAY);

  check(w({ consecutiveWeekend: true }) - w({}) === P.CONSECUTIVE_WEEKEND,
    'M: เปิดสุดสัปดาห์ก้อนที่สอง บวกเพิ่ม ' + P.CONSECUTIVE_WEEKEND);

  /* จุดสมดุล: เลี่ยง "เสาร์ชนอาทิตย์" กับ "เสียสองสุดสัปดาห์" พร้อมกันไม่ได้
     เพราะวันหยุดมีน้อยแต่เวรเยอะ คนจำนวนหนึ่งต้องรับวันหยุด 2 วันแน่นอน
     โควตา pairsAllowed คือตัวเลื่อนว่าจะให้ 2 วันนั้นอยู่ก้อนเดียวหรือคนละก้อน */
  const wkFull = { weekday: 7, period: 'P2', isWeekend: true, teamRate: 0 };
  const sameUnder = pickScore_(base, Object.assign({}, wkFull,
    { weekendSameBlock: true, pairsUsed: 0, pairsAllowed: 10 }));
  const sameOver = pickScore_(base, Object.assign({}, wkFull,
    { weekendSameBlock: true, pairsUsed: 10, pairsAllowed: 10 }));
  const newBlockSecond = pickScore_(base, Object.assign({}, wkFull,
    { weekendSameBlock: false, consecutiveWeekend: true, pairsUsed: 10, pairsAllowed: 10 }));
  check(sameUnder > newBlockSecond,
    'M: เสาร์ชนอาทิตย์แพงกว่าเปิดสุดสัปดาห์ที่สองตั้งแต่ต้น (' +
    sameUnder + ' > ' + newBlockSecond + ')');
  check(sameOver > sameUnder,
    'M: เต็มโควตาแล้วยิ่งแพงขึ้นไปอีก เป็นเพดานกันเคสสุดวิสัย (' +
    sameOver + ' > ' + sameUnder + ')');
  check(OPT.WEEKEND_PAIR_CAP_RATIO >= 0 && OPT.WEEKEND_PAIR_CAP_RATIO <= 1,
    'M: สัดส่วนโควตาอยู่ในช่วง 0-1 (' + OPT.WEEKEND_PAIR_CAP_RATIO + ')');

  /* โควตาวันหยุดต่อคน — กันคนที่โดนวันหยุด 3 จาก 4 วัน ทั้งที่ยังมีคนอื่นว่าง */
  const overQuota = pickScore_(Object.assign({}, base, { weekendThisRound: 2 }),
    Object.assign({}, wkFull, { weekendQuota: 2, pairsUsed: 0, pairsAllowed: 10 }));
  const underQuota = pickScore_(Object.assign({}, base, { weekendThisRound: 1 }),
    Object.assign({}, wkFull, { weekendQuota: 2, pairsUsed: 0, pairsAllowed: 10 }));
  check(overQuota - underQuota === OPT.PENALTY.WEEKEND_OVER_QUOTA,
    'M: เกินโควตาวันหยุดต่อคน บวกโทษ ' + OPT.PENALTY.WEEKEND_OVER_QUOTA);
  check(OPT.PENALTY.WEEKEND_OVER_QUOTA >
        OPT.PENALTY.WEEKEND_NEW_BLOCK + OPT.PENALTY.CONSECUTIVE_WEEKEND,
    'M: โทษเกินโควตาแพงกว่าทุกเคสวันหยุด จึงเป็นทางเลือกสุดท้ายจริง');

  // 1 งาน/วัน เป็นกฎแข็งตอน optimize — สองช่วงในวันเดียวกันเกิดไม่ได้อยู่แล้ว
  check(canTakeMoreToday_('staff', 1, true) === false,
    'M: พนักงานรับงานที่สองในวันเดียวกันไม่ได้ตอน optimize (กฎแข็ง ไม่ใช่แค่โทษ)');
  check(canTakeMoreToday_('staff', 0, true) === true, 'M: งานแรกของวันรับได้ปกติ');
}

/* ══════════════════════════════════════════════════════════════
   N) รอบเปิดห้องต้องรู้เรื่องวันหยุดด้วย
   ──────────────────────────────────────────────────────────────
   เดิมหมุนตามลำดับวันเฉย ๆ คนที่บังเอิญตรงกับเสาร์สัปดาห์นี้
   และอาทิตย์สัปดาห์หน้า จะเสียวันหยุดทั้งสองสัปดาห์โดยไม่มีใครตั้งใจ
   ══════════════════════════════════════════════════════════════ */
console.log('\n── N) รอบเปิดห้อง กับวันหยุดสองสัปดาห์ติด ──');
{
  // 24-25 ต.ค. และ 31 ต.ค.-1 พ.ย. 2026 คือสองสุดสัปดาห์ของรอบสอบจริง
  const DATES = ['2026-10-21', '2026-10-22', '2026-10-24', '2026-10-25', '2026-10-26',
                 '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31',
                 '2026-11-01', '2026-11-02'];
  const OPEN = ['o1@t', 'o2@t', 'o3@t', 'o4@t', 'o5@t'];
  const rot = proposeOpenerRotation_(DATES, OPEN);

  check(rot.length === DATES.length, 'N: ได้คนเปิดห้องครบทุกวัน (' + rot.length + '/' + DATES.length + ')');
  check(rot.every((r, i) => i === 0 || rot[i - 1].date <= r.date), 'N: ผลเรียงตามวันที่');

  const wkOf = d => (weekdayOf_(d) === 7 ? addDays_(d, -1) : d);
  const datesDiff = (a, b) =>
    Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
  const weekends = {};
  rot.forEach(r => {
    if (weekdayOf_(r.date) < 6) return;
    (weekends[r.email] = weekends[r.email] || new Set()).add(wkOf(r.date));
  });
  const twoWeekends = Object.keys(weekends).filter(e => weekends[e].size > 1);
  check(twoWeekends.length === 0,
    'N: ไม่มีใครถูกจัดเปิดห้องสองสุดสัปดาห์ติดกัน (เจอ ' + twoWeekends.length + ' คน)');

  // คนพอ (5 คน ต่อวันหยุด 4 วัน) → ต้องไม่มีใครได้เสาร์ชนอาทิตย์เลย
  const wkPairs = [];
  Object.keys(weekends).forEach(e => {
    const mine = rot.filter(r => r.email === e && weekdayOf_(r.date) >= 6)
                    .map(r => r.date).sort();
    for (let i = 1; i < mine.length; i++) {
      const a = datesDiff(mine[i - 1], mine[i]);
      if (a === 1) wkPairs.push(e);
    }
  });
  check(wkPairs.length === 0,
    'N: คนพอ → ไม่มีใครได้เสาร์ชนอาทิตย์ (เจอ ' + wkPairs.length + ' คน)');
  check(Object.keys(weekends).length === 4,
    'N: วันหยุด 4 วันกระจายให้ 4 คนคนละวัน (ได้ ' + Object.keys(weekends).length + ' คน)');

  const perPerson = {};
  rot.forEach(r => { perPerson[r.email] = (perPerson[r.email] || 0) + 1; });
  const counts = OPEN.map(e => perPerson[e] || 0);
  check(Math.max(...counts) - Math.min(...counts) <= 1,
    'N: จำนวนวันที่เปิดห้องยังกระจายเท่า ๆ กัน (' + counts.join(',') + ')');

  // เคสจริงของคณะ: มีคนหมุนเปิดห้องแค่ 2 คน แต่มีวันหยุด 4 วัน
  // เลี่ยงไม่ได้ที่ใครสักคนต้องได้วันหยุดหลายวัน — ต้องเลือกให้ "จบในก้อนเดียว"
  {
    const two = proposeOpenerRotation_(DATES, ['a@t', 'b@t']);
    const wk2 = {};
    two.forEach(r => {
      if (weekdayOf_(r.date) < 6) return;
      (wk2[r.email] = wk2[r.email] || new Set()).add(wkOf(r.date));
    });
    check(Object.keys(wk2).every(e => wk2[e].size === 1),
      'N: มีคนหมุนแค่ 2 คน · 4 วันหยุด → ยังไม่มีใครเสียสองสุดสัปดาห์ (รวบให้จบก้อนเดียว)');
    check(Object.keys(wk2).length === 2, 'N: วันหยุดถูกแบ่งกันคนละก้อน ไม่กองที่คนเดียว');
  }

  // ของเดิม: คนเดียวกันซ้ำวันเดียวกันไม่ได้ และยังคืน [] เมื่อมีคนหมุนไม่ถึง 2
  check(proposeOpenerRotation_(DATES, ['only@t']).length === 0,
    'N: มีคนหมุนคนเดียว ยังคืนค่าว่างเหมือนเดิม');
  const byDate = {};
  rot.forEach(r => { byDate[r.date] = (byDate[r.date] || 0) + 1; });
  check(Object.keys(byDate).every(d => byDate[d] === 1), 'N: วันละ 1 คนพอดี');
}

/* ══════════════════════════════════════════════════════════════
   O) ไปสอบที่ตึกคณะอื่น
   ──────────────────────────────────────────────────────────────
   ห้องที่ยืมจากคณะอื่นต้องใช้ได้เฉพาะตอนที่ถูกกำหนดมาให้
   และคนละตึก = คนละโซน = ต้องมีคนเดินจ่ายข้อสอบของตัวเอง
   ══════════════════════════════════════════════════════════════ */
console.log('\n── O) ไปสอบที่ตึกคณะอื่น ──');
{
  const roomsO = [
    { code: 'PSB1101', seats: 150, zone: 'PS', active: true },
    { code: 'PSB1302', seats: 55, zone: 'PS', active: true },
    { code: 'ECON201', seats: 90, zone: 'EC', active: true, borrowed: true },
    { code: 'ECON202', seats: 90, zone: 'EC', active: true, borrowed: true },
  ];
  const secO = [
    { Section_Key: 'HOME-1', Course_Code: '111', Sec: '001', Lab: '000',
      Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00',
      Students: 40, Responsible_Email: '', Include: 'TRUE' },
    { Section_Key: 'ECON-A', Course_Code: '222', Sec: '701', Lab: '000',
      Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00',
      Students: 64, Responsible_Email: '', Include: 'TRUE', Room_Zone: 'EC' },
    { Section_Key: 'ECON-B', Course_Code: '222', Sec: '702', Lab: '000',
      Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00',
      Students: 79, Responsible_Email: '', Include: 'TRUE', Room_Zone: 'EC' },
  ];
  const ctxO = { sections: secO, rooms: roomsO, slotMap: {}, settings: {}, contacts: {},
                 roster: {}, unavail: {} };
  const rpO = planRooms_(ctxO);
  const zoneOf = {};
  rpO.allocations.forEach(a => { (zoneOf[a.sectionKey] = zoneOf[a.sectionKey] || []).push(a.zone); });

  check(rpO.problems.length === 0, 'O: จัดห้องได้ครบ (' + rpO.problems.map(p => p.code).join(',') + ')');
  check((zoneOf['HOME-1'] || []).every(z => z === 'PS'),
    'O: ตอนที่ไม่ได้ระบุโซน ไม่ไหลไปนั่งห้องที่ยืมมาจากคณะอื่น');
  check((zoneOf['ECON-A'] || []).every(z => z === 'EC') && (zoneOf['ECON-A'] || []).length,
    'O: ตอนที่กำหนดให้ไปคณะเศรษฐศาสตร์ ได้ห้องในโซน EC จริง');
  check((zoneOf['ECON-B'] || []).every(z => z === 'EC') && (zoneOf['ECON-B'] || []).length,
    'O: อีกตอนก็ได้ห้องโซน EC เช่นกัน');

  const slotsO = planDistributors_(rpO.allocations);
  const kO = '2026-10-27|12:00|15:00';
  check(slotsO[kO].distributorsNeeded === 2,
    'O: สองตึก = ต้องมีคนจ่ายข้อสอบ 2 คน คนละตึก (ได้ ' +
    slotsO[kO].distributorsNeeded + ')');
  const zones = slotsO[kO].zoneList.map(z => z.zone).sort();
  check(zones.join(',') === 'EC,PS', 'O: แยกโซนถูกต้อง (' + zones.join(',') + ')');
  const ecZone = slotsO[kO].zoneList.filter(z => z.zone === 'EC')[0];
  check(ecZone.rooms.length === 2 && ecZone.canAlsoInvigilate === false,
    'O: ตึก EC มี 2 ห้อง คนจ่ายข้อสอบจึงคุมสอบแทนไม่ได้ ต้องมีคนคุมแยก');

  /* ⭐ คนจ่ายข้อสอบของสองตึก ต้องเป็นคนละคน — เดินข้ามคณะกลางคาบไม่ทัน
     และเวรจ่ายข้อสอบไม่มีเลขห้อง ถ้าไม่ติดโซนไว้ จะไม่มีใครรู้ว่าต้องไปส่งตึกไหน */
  {
    const peopleO = ['d1@t', 'd2@t', 'd3@t', 'i1@t', 'i2@t', 'i3@t', 'i4@t', 'i5@t', 'i6@t'];
    const settingsO = {}, contactsO = {}, stackO = [];
    peopleO.forEach(e => {
      settingsO[e] = { Email: e, Active: 'TRUE', Invig_Eligible: 'TRUE',
                       Distributor_Pool: e.startsWith('d') ? 'TRUE' : 'FALSE',
                       Opener_Rotation: 'FALSE' };
      contactsO[e] = { Email: e, Name: e, Type: 'staff' };
      stackO.push({ email: e, byCell: {}, byWeekday: {}, byPeriod: {},
                    total: 0, weekend: 0, rounds: 1, gapCell: {}, gapWd: {},
                    gapPer: {}, gapTotal: 0, weekendRatio: 0 });
    });
    const sharesO = supplyShares_([{ weekday: 2, period: 'P2', count: 1 }]);
    stackO.forEach(p => attachGaps_(p, sharesO, 0));
    const distStackO = JSON.parse(JSON.stringify(stackO));
    distStackO.forEach(p => attachGaps_(p, sharesO, 0));
    const ctxD = { sections: secO, rooms: roomsO, slotMap: {}, settings: settingsO,
                   contacts: contactsO, roster: {}, unavail: {},
                   stacks: { people: stackO, teamRate: 0, shares: sharesO },
                   distStacks: { people: distStackO, teamRate: 0, shares: sharesO } };
    const rpD = planRooms_(ctxD);
    const slotsD = planDistributors_(rpD.allocations);
    const asgD = assignDuties_(ctxD, slotsD);

    const dist = asgD.duties.filter(d => d.role === 'จ่ายข้อสอบ');
    check(dist.length === 2, 'O: สองตึก → จ่ายเวรจ่ายข้อสอบ 2 ใบ (ได้ ' + dist.length + ')');
    check(new Set(dist.map(d => d.email)).size === 2,
      'O: คนจ่ายข้อสอบสองตึกต้องเป็นคนละคน — เดินข้ามคณะกลางคาบไม่ทัน');
    check(dist.every(d => d.zone),
      'O: เวรจ่ายข้อสอบทุกใบติดโซนไว้ (ใบนี้ไม่มีเลขห้อง ถ้าไม่มีโซนจะไม่รู้ว่าไปตึกไหน)');
    check(new Set(dist.map(d => d.zone)).size === 2 &&
          dist.map(d => d.zone).sort().join(',') === 'EC,PS',
      'O: โซนของสองใบต่างกันจริง (' + dist.map(d => d.zone).sort().join(',') + ')');

    const invEC = asgD.duties.filter(d => d.role === 'คุมสอบ' && d.zone === 'EC');
    check(invEC.length > 0 && invEC.every(d => d.room.indexOf('ECON') === 0),
      'O: เวรคุมสอบที่ตึกอื่นก็ติดโซนและเลขห้องของตึกนั้น');
    const ecPeople = new Set(invEC.map(d => d.email));
    const psPeople = new Set(asgD.duties.filter(d => d.role === 'คุมสอบ' && d.zone === 'PS')
                                        .map(d => d.email));
    check([...ecPeople].every(e => !psPeople.has(e)),
      'O: คนที่ไปคุมตึกอื่น ไม่ถูกจัดให้คุมตึกเราในช่วงเดียวกันด้วย');
  }

  /* ⛔ คนเปิดห้องของวันนั้น ออกไปตึกคณะอื่นไม่ได้
     เวรเปิดห้องนับเป็น 1 ใบที่ช่วงแรกของวัน แต่ของจริงคือความรับผิดชอบทั้งวัน
     วันที่สอบ 2 ช่วง เขาต้องเปิดห้องให้ทั้งสองช่วง ถ้าส่งไปคุมที่ตึกอื่นช่วงหลัง
     ช่วงนั้นจะไม่มีคนเปิดห้องให้ตึกเรา และเวลาไม่ได้ทับกันตรง ๆ จึงไม่มี error ขึ้น */
  {
    const roomsP = [
      { code: 'PSB1101', seats: 150, zone: 'PS', active: true },
      { code: 'ECON201', seats: 90, zone: 'EC', active: true, borrowed: true },
    ];
    const secP = [
      // ช่วงเช้า: ตึกเราอย่างเดียว — คนเปิดห้องรับเวรเปิดห้องตรงนี้
      { Section_Key: 'AM', Course_Code: '111', Sec: '001', Lab: '000',
        Exam_Date: '2026-10-27', Start_Time: '08:00', End_Time: '11:00',
        Students: 30, Responsible_Email: '', Include: 'TRUE' },
      // ช่วงบ่าย: มีแต่ตึกคณะอื่น — ห้ามดึงคนเปิดห้องข้ามไป
      { Section_Key: 'PM-AWAY', Course_Code: '222', Sec: '701', Lab: '000',
        Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00',
        Students: 60, Responsible_Email: '', Include: 'TRUE', Room_Zone: 'EC' },
    ];
    // มีคนเดียวที่คุมสอบได้ และเขาคือคนเปิดห้องด้วย → ต้องยอมขาดคน ไม่ใช่ส่งเขาข้ามตึก
    const onlyOne = ['op1@t', 'op2@t'];
    const setP = {}, conP = {}, stkP = [];
    onlyOne.forEach((e, i) => {
      setP[e] = { Email: e, Active: 'TRUE', Invig_Eligible: 'TRUE',
                  Distributor_Pool: 'TRUE', Opener_Rotation: 'TRUE' };
      conP[e] = { Email: e, Name: e, Type: 'staff' };
      stkP.push({ email: e, byCell: {}, byWeekday: {}, byPeriod: {},
                  total: 0, weekend: 0, rounds: 1 });
    });
    const shP = supplyShares_([{ weekday: 2, period: 'P2', count: 1 }]);
    stkP.forEach(p => attachGaps_(p, shP, 0));
    const dsP = JSON.parse(JSON.stringify(stkP));
    dsP.forEach(p => attachGaps_(p, shP, 0));
    const ctxP = { sections: secP, rooms: roomsP, slotMap: {}, settings: setP,
                   contacts: conP, roster: {}, unavail: {},
                   stacks: { people: stkP, teamRate: 0, shares: shP },
                   distStacks: { people: dsP, teamRate: 0, shares: shP } };
    const rpP = planRooms_(ctxP);
    const slP = planDistributors_(rpP.allocations);
    const asgP = assignDuties_(ctxP, slP);

    const openers = asgP.duties.filter(d => d.role === 'เปิดห้อง' && d.date === '2026-10-27');
    check(openers.length === 1, 'O: มีคนเปิดห้องของวันนั้น 1 คน');
    const opener = openers[0].email;
    const awayDuties = asgP.duties.filter(d => d.email === opener && d.zone === 'EC');
    check(awayDuties.length === 0,
      'O: คนเปิดห้องไม่ถูกส่งไปทำเวรที่ตึกคณะอื่นในวันเดียวกัน (เจอ ' + awayDuties.length + ' ใบ)');
    check(asgP.shortages.some(x => x.code === 'STAFF_SHORT'),
      'O: ถ้าเหลือแต่คนเปิดห้อง ต้องฟ้องว่าขาดคน ไม่ใช่แอบดึงเขาข้ามตึกไป');

    /* ⭐ ห้องตึกอื่นต้องได้จัดก่อนห้องตึกเรา — มันหาคนได้ยากกว่า
       ถ้าจัดทีหลัง พอถึงคิวคนก็หมดพอดี แล้วฟ้องขาดคนทั้งที่จริง ๆ จัดครบได้
       ของจริง 27 ต.ค.: ต้องการ 32 มีคน 32 แต่ 1 ในนั้นคือคนเปิดห้อง
       ซึ่งรับได้เฉพาะห้องในตึกเรา — สลับลำดับแล้วจัดได้ครบ 0 ปัญหา */
    {
      const roomsQ = [
        { code: 'PSB-A', seats: 60, zone: 'PS', active: true },
        { code: 'ECO-A', seats: 60, zone: 'EC', active: true, borrowed: true },
      ];
      const secQ = [
        { Section_Key: 'Q-HOME', Course_Code: '111', Sec: '001', Lab: '000',
          Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00',
          Students: 50, Responsible_Email: '', Include: 'TRUE' },
        { Section_Key: 'Q-AWAY', Course_Code: '222', Sec: '701', Lab: '000',
          Exam_Date: '2026-10-27', Start_Time: '12:00', End_Time: '15:00',
          Students: 50, Responsible_Email: '', Include: 'TRUE', Room_Zone: 'EC' },
      ];
      // คนพอดีเป๊ะ และหนึ่งในนั้นคือคนเปิดห้อง (ไปตึกอื่นไม่ได้)
      const who = ['q1@t', 'q2@t', 'q3@t', 'q4@t', 'q5@t'];
      const setQ = {}, conQ = {}, stkQ = [];
      who.forEach((e, i) => {
        setQ[e] = { Email: e, Active: 'TRUE', Invig_Eligible: 'TRUE',
                    Distributor_Pool: i < 2 ? 'TRUE' : 'FALSE',
                    Opener_Rotation: i < 2 ? 'TRUE' : 'FALSE' };
        conQ[e] = { Email: e, Name: e, Type: 'staff' };
        stkQ.push({ email: e, byCell: {}, byWeekday: {}, byPeriod: {},
                    total: 0, weekend: 0, rounds: 1 });
      });
      const shQ = supplyShares_([{ weekday: 2, period: 'P2', count: 1 }]);
      stkQ.forEach(p => attachGaps_(p, shQ, 0));
      const dsQ = JSON.parse(JSON.stringify(stkQ));
      dsQ.forEach(p => attachGaps_(p, shQ, 0));
      const ctxQ = { sections: secQ, rooms: roomsQ, slotMap: {}, settings: setQ,
                     contacts: conQ, roster: {}, unavail: {},
                     stacks: { people: stkQ, teamRate: 0, shares: shQ },
                     distStacks: { people: dsQ, teamRate: 0, shares: shQ } };
      const rpQ = planRooms_(ctxQ);
      const asgQ = assignDuties_(ctxQ, planDistributors_(rpQ.allocations));
      const shortQ = asgQ.shortages.filter(x => x.code === 'STAFF_SHORT');
      check(shortQ.length === 0,
        'O: คนพอดีเป๊ะ → จัดได้ครบ ไม่ฟ้องขาดคน (ฟ้อง ' + shortQ.length + ' เรื่อง)');
      const awayInv = asgQ.duties.filter(d => d.role === 'คุมสอบ' && d.zone === 'EC');
      check(awayInv.length > 0, 'O: ห้องตึกอื่นได้คนคุมจริง');
      const openerQ = asgQ.duties.filter(d => d.role === 'เปิดห้อง')
                                 .map(d => d.email);
      check(awayInv.every(d => openerQ.indexOf(d.email) === -1),
        'O: และคนที่ไปตึกอื่นไม่ใช่คนเปิดห้อง');
    }

    // และเวลาที่ทับกันจริงก็ยังห้ามเหมือนเดิม
    const byPerson = {};
    asgP.duties.forEach(d => { (byPerson[d.email] = byPerson[d.email] || []).push(d); });
    let clash = 0;
    Object.keys(byPerson).forEach(e => {
      const ds = byPerson[e];
      for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
        if (ds[i].date !== ds[j].date) continue;
        if (mins_(ds[i].start) < mins_(ds[j].end) && mins_(ds[j].start) < mins_(ds[i].end)) clash++;
      }
    });
    check(clash === 0, 'O: ไม่มีใครถูกจัดให้อยู่สองที่ในเวลาเดียวกัน (เจอ ' + clash + ' คู่)');
  }

  check(OPT.OPENER_STAYS_IN_OWN_BUILDING === true,
    'O: กติกา "คนเปิดห้องอยู่ประจำตึกตัวเอง" เป็นสวิตช์ ปิดได้ถ้าคณะรับได้ (ตอนนี้เปิดอยู่)');

  // ไม่มีห้องในโซนที่กำหนด ต้องฟ้อง ไม่ใช่เงียบแล้วไปนั่งตึกเรา
  const ctxNo = Object.assign({}, ctxO, { rooms: roomsO.filter(r => r.zone === 'PS') });
  const rpNo = planRooms_(ctxNo);
  check(rpNo.problems.length === 2 &&
        rpNo.problems.every(p => p.code === 'ROOM_SEATS_SHORT'),
    'O: ไม่มีห้องในโซนที่กำหนด → ฟ้องเป็นปัญหา ไม่แอบย้ายกลับมาตึกเรา');
  check(!rpNo.allocations.some(a => a.sectionKey.indexOf('ECON') === 0),
    'O: และไม่ได้ห้องในตึกเราแทนจริง ๆ');
}

/* ══════════════════════════════════════════════════════════════
   P) หลักฐาน "ตารางทะเบียน" ต้องเป็นของที่ประกาศจริง
   ──────────────────────────────────────────────────────────────
   กฎนี้ใช้กับตอนที่อาจารย์ไม่ได้ตอบอะไรเลย จึงเป็นหลักฐานชิ้นเดียวที่มี
   ถ้ายอมรับแถว proposed ด้วย = ดึงเข้าสอบกลางโดยไม่มีหลักฐานสักฝั่ง
   ══════════════════════════════════════════════════════════════ */
console.log('\n── P) หลักฐานตารางทะเบียน ──');
{
  const SLOT = { d: '2026-11-02', s: '12:00', e: '15:00' };
  const grid = {};
  grid[SLOT.d + '|' + SLOT.s + '|' + SLOT.e] = true;

  // จำลอง onRegularGrid_ ตามที่เขียนไว้จริงใน Etl.js
  const onGrid = function (sc) {
    if (!sc || !sc.Exam_Date) return false;
    if (String(sc.Status || '').trim() !== 'confirmed_by_registrar') return false;
    return !!grid[sc.Exam_Date + '|' + sc.Start_Time + '|' + sc.End_Time];
  };

  const published = { Exam_Date: SLOT.d, Start_Time: SLOT.s, End_Time: SLOT.e,
                      Status: 'confirmed_by_registrar' };
  const proposed = { Exam_Date: SLOT.d, Start_Time: SLOT.s, End_Time: SLOT.e,
                     Status: 'proposed' };
  const offGrid = { Exam_Date: '2026-11-03', Start_Time: SLOT.s, End_Time: SLOT.e,
                    Status: 'confirmed_by_registrar' };

  check(onGrid(published) === true, 'P: ทะเบียนประกาศแล้ว + ตรงช่องมาตรฐาน → นับเป็นหลักฐาน');
  check(onGrid(proposed) === false,
    'P: แถว proposed ไม่นับ — ยังเป็นแค่ข้อเสนอ ไม่ใช่คำยืนยันของทะเบียน');
  check(onGrid(offGrid) === false, 'P: ประกาศแล้วแต่ไม่ตรงช่องมาตรฐาน ก็ไม่นับ');
  check(onGrid(null) === false, 'P: ไม่มีแถวตารางเลย ก็ไม่นับ');
}

console.log('\n── Q) เวรจากตารางสอบระบบอื่น (บันทึกเป็น "ไม่ว่าง") ──');
{
  // ตารางสอบของระบบอื่น (ภาษาอังกฤษพื้นฐาน 001xxx) ไม่ได้อยู่ในฐานข้อมูลเดียวกับเรา
  // ทางเดียวที่ optimize จะรู้คือมีคนบันทึกเป็นแถว "ไม่ว่าง" ไว้ก่อน
  // แถวพวกนี้ระบุช่วงได้ (ไม่ใช่ทั้งวัน) เพราะคนคนนั้นยังว่างช่วงอื่นของวันเดียวกัน
  const c = { unavail: {
    'ext@test.local|2026-10-19': ['P2'],          // ติดคุมสอบระบบอื่นเฉพาะ P2
    'leave@test.local|2026-10-19': [''],          // ลาทั้งวัน
  } };

  check(isBlocked_(c, 'ext@test.local', '2026-10-19', 'P2') === true,
    'Q: ช่วงที่ติดเวรระบบอื่น ถูกกันออกจริง');
  check(isBlocked_(c, 'ext@test.local', '2026-10-19', 'P1') === false,
    'Q: ช่วงอื่นของวันเดียวกัน ยังรับเวรได้ — ไม่เหมาเป็นทั้งวัน');
  check(isBlocked_(c, 'ext@test.local', '2026-10-20', 'P2') === false,
    'Q: วันอื่นไม่ถูกกัน');
  check(isBlocked_(c, 'leave@test.local', '2026-10-19', 'P3') === true,
    'Q: เว้น Period ว่าง = ไม่ว่างทั้งวัน ทุกช่วง');
  check(isBlocked_(c, 'free@test.local', '2026-10-19', 'P2') === false,
    'Q: คนที่ไม่มีแถวไม่ว่าง ไม่ถูกกัน');
}

console.log('\n── R) ส่วนผสมรายคนในรอบนี้ (SPREAD) ──');
{
  // งานรอบนี้: เช้า 20% บ่าย 50% เย็น 30%
  const SH = { per: { P1: 0.2, P2: 0.5, P3: 0.3 },
               wd:  { 1: 0.5, 2: 0.5 },
               cell: { '1|P1': 0.1, '1|P2': 0.25, '1|P3': 0.15,
                       '2|P1': 0.1, '2|P2': 0.25, '2|P3': 0.15 } };
  const CAP = OPT.SPREAD.CAP;

  // เกินเมื่อรับเพิ่ม: 3 ใบเย็นอยู่แล้วจาก 4 ใบ งานเย็นมีแค่ 30%
  check(spreadExcess_(3, 4, 0.3, CAP) > 0, 'R: กระจุกเกินส่วนผสมของงาน → เป็นโทษ');
  // ยังไม่มีเย็นเลยทั้งที่ได้มา 4 ใบ
  check(spreadExcess_(0, 4, 0.3, CAP) < 0, 'R: ยังไม่ถึงส่วนของตัวเอง → เป็นแต้มบวก');
  check(spreadExcess_(99, 99, 0.0001, CAP) === CAP, 'R: ตัดเพดานด้านบน');
  check(spreadExcess_(0, 99, 0.99, CAP) === -CAP, 'R: ตัดเพดานด้านล่าง');

  // ใบแรกของทุกคนต้องได้คะแนนเท่ากัน ไม่ว่าใครจะเป็นใคร
  const fresh = { rTotal: 0, rPer: {}, rWd: {}, rCell: {} };
  check(spreadScore_(fresh, SH, 1, 'P3') === spreadScore_(fresh, SH, 1, 'P3'),
    'R: คนที่ยังไม่มีเวรเลย ไม่ถูกแกนนี้เท/เว้น');

  // คนที่โดนเย็นมาแล้ว 3 จาก 4 ควรแพ้คนที่ได้เย็นแค่ 1 จาก 4 เมื่อช่องถัดไปเป็นเย็น
  const heavy = { rTotal: 4, rPer: { P3: 3, P2: 1 }, rWd: { 1: 4 }, rCell: { '1|P3': 3, '1|P2': 1 } };
  const light = { rTotal: 4, rPer: { P3: 1, P2: 3 }, rWd: { 1: 4 }, rCell: { '1|P3': 1, '1|P2': 3 } };
  check(spreadScore_(heavy, SH, 1, 'P3') > spreadScore_(light, SH, 1, 'P3'),
    'R: ยอดรวมเท่ากัน แต่คนที่เย็นกระจุกกว่า ได้คะแนนแย่กว่า — สิ่งที่ภาพรวมมองไม่เห็น');
  // แต่พอเป็นช่องเช้าซึ่งเขายังไม่มี เขาต้องกลับมาได้เปรียบ
  check(spreadScore_(heavy, SH, 1, 'P1') < spreadScore_(heavy, SH, 1, 'P3'),
    'R: คนเดียวกัน ช่องที่เขายังไม่มี ดีกว่าช่องที่เขามีเยอะแล้ว');

  // กระจายเวลาได้ แต่ไปกระจุกวันเดิม ต้องยังถูกจับได้
  const oneDay = { rTotal: 4, rPer: { P1: 1, P2: 2, P3: 1 }, rWd: { 1: 4 },
                   rCell: { '1|P1': 1, '1|P2': 2, '1|P3': 1 } };
  const twoDay = { rTotal: 4, rPer: { P1: 1, P2: 2, P3: 1 }, rWd: { 1: 2, 2: 2 },
                   rCell: { '1|P1': 1, '1|P2': 1, '2|P2': 1, '2|P3': 1 } };
  check(spreadScore_(oneDay, SH, 1, 'P2') > spreadScore_(twoDay, SH, 1, 'P2'),
    'R: ส่วนผสมเวลาเท่ากัน แต่คนที่กระจุกวันเดิมแย่กว่า');

  // ⛔ ห้ามแรงจนกลบเรื่องวันหยุด — เพดานรวมต้องต่ำกว่าโทษวันหยุดก้อนใหม่
  const ceiling = OPT.SPREAD.CAP *
    (OPT.SPREAD.period + OPT.SPREAD.weekday + OPT.SPREAD.cell);
  check(ceiling < OPT.PENALTY.WEEKEND_NEW_BLOCK,
    'R: เพดานของ SPREAD (' + ceiling.toFixed(0) + ') ต่ำกว่าโทษวันหยุด (' +
    OPT.PENALTY.WEEKEND_NEW_BLOCK + ') — ส่วนผสมห้ามดันใครไปเสียสุดสัปดาห์เพิ่ม');
}

console.log('\n── S) คนจ่ายข้อสอบช่วยคุม · นับเป็น 1 เวร ──');
{
  // กฎ: โซนที่มีห้องต้องส่งเพียงห้องเดียว คนจ่ายข้อสอบอยู่คุมห้องนั้นต่อได้
  check(distCanInvigilate_(1) === true, 'S: โซนห้องเดียว → ช่วยคุมได้');
  check(distCanInvigilate_(2) === false, 'S: สองห้องขึ้นไป → ต้องเดินส่ง ช่วยคุมไม่ได้');
  check(distCanInvigilate_(0) === false, 'S: ไม่มีห้องต้องส่ง → ไม่มีอะไรให้ช่วย');
  check(distinctRooms_([{ room: 'PSB1204' }, { room: 'PSB1204' }]) === 1,
    'S: สองตอนในห้องเดียวกัน นับเป็นห้องเดียว');
  check(distinctRooms_([{ room: 'PSB1204' }, { room: 'PSB1205' }]) === 2,
    'S: คนละห้อง นับสองห้อง');
  check(distCanInvigilate_(distinctRooms_([{ room: 'PSB1204' }, { room: 'PSB1204' }])) === true,
    'S: ห้องเดียวที่รวมสองตอน คนกระจายยังคุมร่วมได้');

  // แต่ถ้านักศึกษาน้อยจนอาจารย์คนเดียวครบโควตา เขาไม่ได้ช่วยอะไร
  check(quotaFor_(4) === 1, 'S: 4 คน ต้องมีคนคุม 1');
  check(staffNeeded_(4, 1, 0) === 0, 'S: 4 คน + อาจารย์ → ไม่ต้องใช้พนักงานอยู่แล้ว');
  check(staffNeeded_(4, 1, 1) === staffNeeded_(4, 1, 0),
    'S: คนจ่ายข้อสอบไม่ได้ลดภาระเลย → ห้ามติดป้ายว่าช่วยคุม');
  // 56 คน = โควตา 2 อาจารย์ 1 → ขาด 1 คนจ่ายข้อสอบเติมพอดี
  check(staffNeeded_(56, 1, 0) === 1 && staffNeeded_(56, 1, 1) === 0,
    'S: 56 คน อาจารย์ 1 → คนจ่ายข้อสอบเติมแล้วไม่ต้องหาพนักงานเพิ่ม');
  // 135 คน = โควตา 3 ถึงช่วยแล้วก็ยังขาด
  check(staffNeeded_(135, 1, 1) === 1, 'S: 135 คน ช่วยแล้วยังขาดพนักงาน 1 คน');

  // ⛔ นับเป็น 1 เวร — ผลลัพธ์จริงต้องไม่มีใครได้สองใบในช่วงเดียวกัน
  const seen = {};
  let dup = 0;
  asg.duties.forEach(function (d) {
    const k = d.email + '|' + d.date + '|' + d.start;
    if (seen[k]) dup++;
    seen[k] = 1;
  });
  check(dup === 0, 'S: ไม่มีใครได้เกิน 1 เวรในช่วงเวลาเดียวกัน (ช่วยคุม = ยังนับ 1 ใบ)');
}

console.log('\n── T) ความสม่ำเสมอของกลุ่มจ่ายข้อสอบ ──');
{
  const base = { gapCell: {}, gapWd: {}, gapPer: {}, gapTotal: 0 };
  const ctxOf = function (done) {
    return { weekday: 1, period: 'P2', roleQuota: 3, roleDone: done };
  };
  check(pickScore_(base, ctxOf(0)) < pickScore_(base, ctxOf(1)),
    'T: คนที่ยังไม่เคยจ่ายข้อสอบรอบนี้ มาก่อนคนที่จ่ายไปแล้ว 1 ใบ');
  check(pickScore_(base, ctxOf(1)) < pickScore_(base, ctxOf(3)),
    'T: ยิ่งจ่ายไปมาก ยิ่งถอยหลัง');
  // ไม่ใช่กฎห้าม — ถ้าไม่เหลือใครก็ยังรับเกินได้
  check(isFinite(pickScore_(base, ctxOf(9))), 'T: เกินโควตาแล้วยังรับได้ ไม่ใช่การบล็อก');
  // แต่ต้องไม่แรงจนกลบเรื่องวันหยุด
  check(OPT.PENALTY.ROLE_BALANCE_MAX < OPT.PENALTY.WEEKEND_SAME_BLOCK,
    'T: เพดานการเกลี่ยบทบาท (' + OPT.PENALTY.ROLE_BALANCE_MAX + ') ต่ำกว่าโทษเสาร์ชนอาทิตย์ (' +
    OPT.PENALTY.WEEKEND_SAME_BLOCK + ')');
  // คนคุมสอบไม่มีโควตาบทบาท จึงต้องไม่ถูกคิดราคานี้เลย
  check(pickScore_(base, { weekday: 1, period: 'P2', roleQuota: 0, roleDone: 5 }) ===
        pickScore_(base, { weekday: 1, period: 'P2', roleQuota: 0, roleDone: 0 }),
    'T: ตอนเลือกคนคุมสอบ ไม่เอาโควตาจ่ายข้อสอบมาคิด');
}

console.log('\n── T2) กันคิวไว้ให้คนที่ตามหลังในกลุ่มจ่ายข้อสอบ ──');
{
  /* หลักคิดเดียวกับภาพรวม (ใครตามหลังได้ก่อน) เอามาใช้กับกลุ่มจ่ายข้อสอบ
     ปัญหาจริงรอบ 2/2569: พนักงานใหม่ตามหลังกลุ่มจ่ายอยู่มาก แต่ถูกชั้นคุมสอบ
     ดึงไปจนเต็มเพดานเวรของรอบ พอถึงคิวใบจ่ายวันหลังก็ไม่เหลือช่องให้รับ */
  const base = { gapCell: {}, gapWd: {}, gapPer: {}, gapTotal: 0 };
  const inv = function (reserve) {
    return { weekday: 1, period: 'P2', roleQuota: 0, roleDone: 0, reserveRole: reserve };
  };
  check(pickScore_(base, inv(0)) < pickScore_(base, inv(1)),
    'T2: ตอนเลือกคนคุมสอบ คนที่ตามหลังกลุ่มจ่าย 1 ใบ ถูกถอยไว้ทีหลังคนที่ไม่ตามหลัง');
  check(pickScore_(base, inv(1)) < pickScore_(base, inv(3)),
    'T2: ยิ่งตามหลังมาก ยิ่งถูกกันคิวไว้แรงขึ้น');
  check(pickScore_(base, inv(5)) === pickScore_(base, inv(3)),
    'T2: การกันคิวมีเพดาน ไม่โตไปเรื่อย ๆ (' + OPT.PENALTY.ROLE_RESERVE_MAX + ' แต้ม)');
  check(isFinite(pickScore_(base, inv(9))),
    'T2: เป็นลำดับการเลือก ไม่ใช่การห้าม ถ้าไม่เหลือใครคุมสอบก็ยังถูกเลือกได้');
  // ต้องไม่แรงจนกลบเรื่องวันหยุด ซึ่งเป็นมติที่หนักกว่า
  check(OPT.PENALTY.ROLE_RESERVE_MAX < OPT.PENALTY.WEEKEND_SAME_BLOCK,
    'T2: เพดานการกันคิว (' + OPT.PENALTY.ROLE_RESERVE_MAX + ') ต่ำกว่าโทษเสาร์ชนอาทิตย์ (' +
    OPT.PENALTY.WEEKEND_SAME_BLOCK + ')');
  // ⚠️ ตอนเลือก "คนจ่ายข้อสอบ" เองต้องไม่ถอย ไม่งั้นจะขัดกับเจตนาของกฎนี้เอง
  //    ผู้เรียกส่ง reserveRole = 0 ให้เสมอเมื่อ need === 'dist' (ดู Optimize.js)
  check(pickScore_(base, { weekday: 1, period: 'P2', roleQuota: 3, roleDone: 0, reserveRole: 0 }) <
        pickScore_(base, { weekday: 1, period: 'P2', roleQuota: 3, roleDone: 1, reserveRole: 0 }),
    'T2: ชั้นจ่ายข้อสอบยังเรียงตามจำนวนใบที่จ่ายไปแล้วตามเดิม');
  // กติกาการนับเวรต้องไม่ถูกแตะ — reserveRole เป็นแค่คะแนน ไม่ใช่การนับ
  check(pickScore_(base, inv(0)) === pickScore_(base, { weekday: 1, period: 'P2' }),
    'T2: ไม่ตามหลังใคร = คะแนนเท่าเดิมเป๊ะ ไม่มีผลข้างเคียงกับกรณีปกติ');
}

console.log('\n── U) ตอนที่ไม่ขอคนคุม ต้องอยู่ห้องเดียว ──');
{
  const R = [{ code: 'BIG', seats: 60, zone: 'PS' }, { code: 'S1', seats: 30, zone: 'PS' },
             { code: 'S2', seats: 30, zone: 'PS' }];
  const mk = function (students, needInvig) {
    return [{ Section_Key: 'EXTRA|X', Course_Code: '999999', Sec: '701', Lab: '000',
              Course_Title: 'อาจารย์ดูแลเอง', Exam_Date: '2027-01-04',
              Start_Time: '12:00', End_Time: '15:00', Students: students,
              Responsible_Email: 'own@test.local', Include: 'TRUE',
              Is_Extra: 'TRUE', Extra_Kind: 'ตอนสร้างใหม่',
              Needs_Invigilation: needInvig ? 'TRUE' : 'FALSE',
              Needs_Distributor: 'FALSE' }];
  };
  const run = function (students, needInvig) {
    return planRooms_({ sections: mk(students, needInvig), rooms: R, roster: {}, slotMap: {},
                        contacts: { 'own@test.local': { Type: 'faculty' } } });
  };

  // 45 คน ห้องใหญ่รับได้ (60−2=58) → ต้องได้ห้องเดียว
  const a = run(45, false);
  check(a.allocations.length === 1, 'U: ไม่ขอคนคุม + มีห้องเดียวที่พอ → ไม่แยกห้อง');
  check(a.allocations[0].room === 'BIG', 'U: เลือกห้องที่พอจริง');
  check(a.problems.length === 0, 'U: ไม่มีปัญหาเมื่อหาห้องเดียวได้');

  // ตอนปกติ (ขอคนคุม) 45 คน ยังแยกห้องได้ตามเดิม ไม่ถูกกฎใหม่กระทบ
  const b = run(45, true);
  check(b.allocations.length >= 1, 'U: ตอนที่ขอคนคุม ยังทำงานเหมือนเดิม');

  // 57 คน — ห้องใหญ่ 60 ที่ มีที่เผื่อ 2 เหลือ 58 → ยังพอแบบไม่ต้องกินที่เผื่อ
  const f0 = run(57, false);
  check(f0.allocations[0].squeeze === 0, 'U: ยังพอแบบที่เผื่อครบ → ไม่กินที่เผื่อ');

  // 59 คน — เกินที่เผื่อแต่ไม่เกินความจุ 60 → ยอมกินที่เผื่อ 1 ที่ และต้องบันทึกไว้
  const f1 = run(59, false);
  check(f1.allocations.length === 1 && f1.allocations[0].room === 'BIG',
    'U: ไม่มีห้องไหนพอแบบมีที่เผื่อ → ยอมกินที่เผื่อ แทนที่จะแยกห้อง');
  check(f1.allocations[0].squeeze === 1, 'U: บอกได้ว่ากินที่เผื่อไปกี่ที่');
  check(f1.allocations[0].students <= f1.allocations[0].seatsMax,
    'U: ⛔ ห้ามเกินความจุห้องเด็ดขาด');
  check(f1.problems.some(function (p) { return p.code === 'SEAT_BUFFER_USED'; }),
    'U: ทุกครั้งที่กินที่เผื่อ ต้องขึ้นบันทึกให้เห็น ไม่ใช่เงียบ ๆ');

  // 61 คน — เกินความจุจริง → ห้ามใช้ ต้องขึ้นปัญหา
  const f2 = run(61, false);
  check(f2.allocations.length === 0, 'U: เกินความจุห้อง → ไม่จัดให้');

  // 90 คน ไม่มีห้องเดียวที่พอ → ต้องขึ้นปัญหา ห้ามแยกเงียบ ๆ
  const c = run(90, false);
  check(c.allocations.length === 0, 'U: หาห้องเดียวไม่ได้ → ไม่จัดห้องให้เลย');
  check(c.problems.length === 1 && c.problems[0].code === 'EXTRA_NEEDS_ONE_ROOM',
    'U: ยก EXTRA_NEEDS_ONE_ROOM ขึ้นทะเบียนปัญหา');
  check(/ขาดอีก \d+ ที่นั่ง/.test(c.problems[0].detail),
    'U: บอกด้วยว่าขาดอีกกี่ที่นั่ง จะได้ตัดสินใจได้');

  // กฎที่นั่งล้วน ๆ
  check(seatSqueeze_(53, 55) === 0, 'U: 53 จาก 55 → ที่เผื่อยังครบ');
  check(seatSqueeze_(54, 55) === 1, 'U: 54 จาก 55 → กินที่เผื่อ 1 ที่');
  check(seatSqueeze_(55, 55) === 2, 'U: 55 จาก 55 → กินที่เผื่อหมดพอดี');
  check(seatSqueeze_(56, 55) === -1, 'U: 56 จาก 55 → เกินความจุ ใช้ไม่ได้');
  check(maxSeats_(55) - usableSeats_(55) === OPT.SEAT_BUFFER,
    'U: ส่วนต่างระหว่างความจุจริงกับที่ใช้ปกติ = ที่เผื่อพอดี');

  // หลายตอนของอาจารย์คนเดียวกัน ช่วงเดียวกัน → รวมเป็นห้องเดียว
  const two = [
    { Section_Key: 'EXTRA|A', Course_Code: '213362', Sec: '701', Lab: '000',
      Course_Title: 'ตอน 701', Exam_Date: '2027-01-04', Start_Time: '12:00', End_Time: '15:00',
      Students: 19, Responsible_Email: 'own@test.local', Include: 'TRUE',
      Is_Extra: 'TRUE', Needs_Invigilation: 'FALSE', Needs_Distributor: 'FALSE' },
    { Section_Key: 'EXTRA|B', Course_Code: '213362', Sec: '702', Lab: '000',
      Course_Title: 'ตอน 702', Exam_Date: '2027-01-04', Start_Time: '12:00', End_Time: '15:00',
      Students: 26, Responsible_Email: 'own@test.local', Include: 'TRUE',
      Is_Extra: 'TRUE', Needs_Invigilation: 'FALSE', Needs_Distributor: 'FALSE' }];
  const m = mergeFacultySections_(two, R);
  check(m.sections.length === 1, 'U: อาจารย์คนเดียวกัน ช่วงเดียวกัน → รวมเป็นตอนเดียว');
  check(m.sections[0].Students === 45, 'U: จำนวนคนรวมกันถูก');
  check(m.sections[0].Needs_Invigilation === 'FALSE',
    'U: ทั้งสองตอนไม่ขอคนคุม ตอนที่รวมแล้วก็ต้องไม่ขอ');
  const mr = planRooms_({ sections: m.sections, rooms: R, roster: {}, slotMap: {},
                          contacts: { 'own@test.local': { Type: 'faculty' } } });
  check(mr.allocations.length === 1, 'U: ตอนที่รวมแล้วได้ห้องเดียวจริง');
}

console.log('\n── V) คำตัดสินของผู้ดูแล มาก่อนเงื่อนไขอัตโนมัติ ──');
{
  const CENTRAL_ = 'central';
  // สำเนา includeOf_ จาก Etl.js — กติกาเดียวกับของจริง
  const includeOf = function (cl, dec) {
    const ch = String(dec.choice || '').trim();
    if (ch && ch !== CENTRAL_) return false;
    if (cl.cluster !== CENTRAL_) return false;
    return dec.allCentral || ch === CENTRAL_;
  };
  const CEN = { cluster: CENTRAL_ }, OTH = { cluster: 'other' };

  // ทุกตอนตอบ central → เข้าเอง ไม่ต้องรอใครกด
  check(includeOf(CEN, { allCentral: true, needsChoice: false, choice: '' }) === true,
    'V: ทุกตอนตอบสอบกลาง → เข้าอัตโนมัติ');

  // ตอบไม่ตรงกัน ยังไม่มีใครกด → ยังไม่เข้า
  check(includeOf(CEN, { allCentral: false, needsChoice: true, choice: '' }) === false,
    'V: ต้องให้คนเลือก แต่ยังไม่เลือก → ยังไม่เข้า');

  // ⭐ ไม่มีใครตอบเลย (needsChoice = false เพราะไม่มีตอนไหนตอบ central)
  //    ผู้ดูแลกดว่าสอบกลาง ต้องมีผล — เดิมถูกมองข้ามเงียบ ๆ
  //    ตอนที่ไม่ตอบอะไรจะเกาะกลุ่มตาม majority ของวิชา จึงเป็น CEN
  check(includeOf(CEN, { allCentral: false, needsChoice: false, choice: CENTRAL_ }) === true,
    'V: ไม่มีใครตอบเลย แต่ผู้ดูแลกดว่าสอบกลาง → ต้องเข้า (เคส 127303)');

  // ⛔ แต่คำตัดสินระดับวิชา ลบคำตอบของรายตอนไม่ได้
  check(includeOf(OTH, { allCentral: false, needsChoice: true, choice: CENTRAL_ }) === false,
    'V: ตอนที่ตอบ no_exam ไว้ชัด ไม่ถูกลากเข้าเพราะคำตัดสินระดับวิชา (127711/127716 ตอน 801)');

  // กดว่าไม่สอบกลาง ต้องตัดออกได้ แม้ทุกตอนจะตอบ central
  check(includeOf(CEN, { allCentral: true, needsChoice: false, choice: 'no_exam' }) === false,
    'V: ผู้ดูแลกดว่าไม่สอบกลาง → ตัดออกได้ แม้ระบบจะว่าเข้า');

  // อยากดึงตอนที่ตอบค้านเข้ามา ต้องกดทับ "รายตอน" ซึ่งตรงจุดกว่า
  // (128403 ตอน 001 ตอบ self_arranged → ใช้ Override เอาเข้า)
  check(includeOf(CEN, { allCentral: false, needsChoice: true, choice: CENTRAL_ }) === true,
    'V: ตอนที่ยังเกาะกลุ่ม central + คำตัดสินว่าสอบกลาง → เข้า (128101 ตอน 002 ช่องเดียวกับวิชา)');

  // ไม่มีคำตัดสิน + ไม่เข้าเงื่อนไขไหน → ไม่เข้า (126359 สหกิจ ต้องไม่ถูกลากเข้ามา)
  check(includeOf(OTH, { allCentral: false, needsChoice: false, choice: '' }) === false,
    'V: ไม่มีคำตัดสิน และไม่เข้าเงื่อนไขอัตโนมัติ → ไม่เข้า');
}

console.log('\n── W) ตอนที่ถูกดึงเข้า ต้องใช้ช่องสอบของวิชา ──');
{
  const CENTRAL_ = 'central';
  const includeOf = function (cl, dec) {
    const ch = String(dec.choice || '').trim();
    if (ch) return ch === CENTRAL_;
    if (cl.cluster !== CENTRAL_) return false;
    if (dec.allCentral) return true;
    if (!dec.needsChoice) return false;
    return false;
  };
  // สำเนา pulledIn จาก Etl.js
  const pulledIn = function (ovr, cl, dec) {
    return ovr === 'เอาเข้า' ? true : ovr === 'ไม่เอา' ? false : includeOf(cl, dec);
  };
  const OTH = { cluster: 'other' }, CEN = { cluster: CENTRAL_ };

  // ⭐ 128403 ตอน 001 — ตอบ self_arranged · คำตัดสินระดับวิชา = central
  //    ต้องถือว่า "ถูกดึงเข้า" แล้วไปใช้ช่องของวิชา ไม่ใช่เก็บวันของตัวเองไว้
  check(pulledIn('', OTH, { choice: CENTRAL_, needsChoice: true, allCentral: false }) === true,
    'W: ตอบ self_arranged แต่คำตัดสินระดับวิชาว่าสอบกลาง → นับว่าถูกดึงเข้า');

  // ตอนที่ไม่ตอบอะไรเลย ก็ยังต้องถูกดึงเข้าเหมือนเดิม (พฤติกรรมเดิมต้องไม่หาย)
  check(pulledIn('', OTH, { choice: CENTRAL_, needsChoice: false, allCentral: false }) === true,
    'W: ไม่ตอบอะไรเลย + คำตัดสินว่าสอบกลาง → ถูกดึงเข้า');
  check(pulledIn('เอาเข้า', OTH, { choice: '', needsChoice: false, allCentral: false }) === true,
    'W: ผู้ดูแลกด "เอาเข้า" รายตอน → ถูกดึงเข้า');

  // ตอนที่ไม่ได้เข้าสอบกลาง ต้องไม่ถูกลากช่องของวิชามาใส่
  check(pulledIn('', OTH, { choice: '', needsChoice: false, allCentral: false }) === false,
    'W: ไม่ได้เข้าสอบกลาง → ไม่ยืมช่องของวิชา (126359 สหกิจ)');
  check(pulledIn('ไม่เอา', CEN, { choice: CENTRAL_, needsChoice: true, allCentral: false }) === false,
    'W: ผู้ดูแลกด "ไม่เอา" → ไม่ยืมช่องของวิชา แม้วิชาจะสอบกลาง');

  // ตอนที่ตอบ central เองและมีวันของตัวเอง ไม่เข้าบล็อกนี้เลย (ถูกกันด้วย mode !== CENTRAL)
  check(pulledIn('', CEN, { choice: CENTRAL_, needsChoice: true, allCentral: false }) === true,
    'W: ตอนที่เกาะกลุ่ม central ก็ถูกดึงเข้า — แต่ถ้าตอบ central เอง จะไม่เข้าบล็อกยืมช่อง');
}

console.log('\n── X) ผู้ดูแลล็อกห้องให้รายตอน ──');
{
  const R = [{ code: 'BIG', seats: 60, zone: 'PS' }, { code: 'A', seats: 44, zone: 'PS' },
             { code: 'B', seats: 44, zone: 'PS' }, { code: 'TINY', seats: 10, zone: 'PS' }];
  const sec = function (n) {
    return [{ Section_Key: 'K', Course_Code: '127303', Sec: '001', Lab: '000',
              Course_Title: 'ล็อกห้อง', Exam_Date: '2027-01-04',
              Start_Time: '12:00', End_Time: '15:00', Students: n,
              Responsible_Email: 'own@test.local', Include: 'TRUE' }];
  };
  const run = function (n, locks) {
    return planRooms_({ sections: sec(n), rooms: R, roster: {}, slotMap: {},
                        roomLocks: locks || {},
                        contacts: { 'own@test.local': { Type: 'faculty' } } });
  };

  // ไม่ล็อก 82 คน → ระบบเลือกเอง
  const free = run(82);
  check(free.allocations.length > 0, 'X: ไม่ล็อก → ระบบเลือกห้องเอง');

  // ล็อก A+B → ต้องได้ A กับ B เท่านั้น แม้ BIG จะว่างและใหญ่กว่า
  const lk = run(82, { K: ['A', 'B'] });
  check(lk.allocations.map(function (a) { return a.room; }).sort().join(',') === 'A,B',
    'X: ล็อกห้องไหน ต้องได้ห้องนั้น แม้มีห้องที่ระบบชอบกว่าว่างอยู่');
  check(lk.allocations.reduce(function (n, a) { return n + a.students; }, 0) === 82,
    'X: คนครบทุกคน');
  check(lk.problems.length === 0, 'X: ล็อกที่ใช้ได้ ไม่ขึ้นปัญหา');

  // ⛔ ล็อกแล้วที่นั่งไม่พอ → ต้องขึ้นปัญหา ไม่ใช่เงียบ
  const bad = run(82, { K: ['TINY'] });
  check(bad.allocations.length === 0, 'X: ล็อกห้องที่เล็กเกิน → ไม่จัดให้');
  check(bad.problems.length === 1 && bad.problems[0].code === 'ROOM_LOCK_UNUSABLE',
    'X: ยก ROOM_LOCK_UNUSABLE ขึ้นทะเบียนปัญหา');

  // ⛔ ล็อกห้องที่ไม่มีอยู่จริง → ต้องขึ้นปัญหา
  const ghost = run(40, { K: ['NOPE'] });
  check(ghost.problems.length === 1 && ghost.problems[0].code === 'ROOM_LOCK_UNUSABLE',
    'X: ล็อกห้องที่ไม่มีในรอบ → ขึ้นปัญหา ไม่ใช่เงียบแล้วไปเลือกห้องอื่นให้');
  check(/NOPE/.test(ghost.problems[0].detail), 'X: บอกชื่อห้องที่มีปัญหาด้วย');

  // ตอนอื่นไม่ถูกกระทบ
  const other = planRooms_({ sections: sec(40), rooms: R, roster: {}, slotMap: {},
                             roomLocks: { OTHER: ['TINY'] },
                             contacts: { 'own@test.local': { Type: 'faculty' } } });
  check(other.allocations.length > 0 && other.problems.length === 0,
    'X: ล็อกของตอนอื่น ไม่กระทบตอนนี้');
}

console.log('\n── Y) ผู้ดูแลล็อกตัวคนคุมสอบ ──');
{
  const mk = function (locks, unavail) {
    const ctx2 = {
      sections: sections, rooms: ROOMS, slotMap: {}, settings: settings, contacts: contacts,
      roster: roster, unavail: unavail || {}, staffLocks: locks || {},
      stacks: { people: people.map(p => JSON.parse(JSON.stringify(p))), teamRate, shares },
      distStacks: { people: distPeople.map(p => JSON.parse(JSON.stringify(p))), teamRate, shares },
    };
    ctx2.stacks.people.forEach(p => attachGaps_(p, shares, teamRate));
    ctx2.distStacks.people.forEach(p => attachGaps_(p, shares, teamRate));
    const rp2 = planRooms_(ctx2);
    return { asg: assignDuties_(ctx2, planDistributors_(rp2.allocations)), rp: rp2 };
  };

  // หาตอนหนึ่งที่มีคนคุมจริง แล้วล็อกคนที่ไม่ได้ถูกเลือกตามปกติเข้าไป
  const base = mk();
  const anyInvig = base.asg.duties.filter(d => d.role === 'คุมสอบ')[0];
  check(!!anyInvig, 'Y: มีเวรคุมสอบให้ทดสอบ');
  const target = anyInvig.sectionKey;
  // ต้องเลือกคนที่ "ว่างจริงในช่วงนั้น" ไม่ใช่แค่ไม่ได้คุมตอนนี้
  // คนที่ติดเวรห้องอื่นในช่วงเดียวกันอยู่แล้ว ล็อกไปก็ลงไม่ได้ ซึ่งถูกต้องตามกฎ
  const slot0 = base.asg.duties.filter(d => d.sectionKey === target)[0];
  const busyThen = new Set(base.asg.duties
    .filter(d => d.date === slot0.date && d.start === slot0.start).map(d => d.email));
  const outsider = Object.keys(settings).filter(e =>
    String(settings[e].Invig_Eligible).toUpperCase() !== 'FALSE' && !busyThen.has(e))[0];
  check(!!outsider, 'Y: มีคนว่างในช่วงนั้นให้ล็อกทดสอบ');

  const locked = mk({ [target]: [outsider] });
  const got = locked.asg.duties
    .filter(d => d.sectionKey === target && d.role === 'คุมสอบ').map(d => d.email);
  check(got.indexOf(outsider) >= 0,
    'Y: คนที่ถูกล็อก ได้ลงตอนนั้นจริง แม้ปกติระบบจะไม่เลือกเขา');
  check(locked.asg.shortages.filter(x => x.code === 'STAFF_LOCK_UNUSABLE').length === 0,
    'Y: ล็อกที่ใช้ได้ ไม่ขึ้นปัญหา');

  // ⛔ ล็อกคนที่แจ้งไม่ว่าง → ห้ามฝ่าฝืน ต้องขึ้นปัญหาแทน
  const blocked = mk({ [target]: [outsider] }, { [outsider + '|' + slot0.date]: [''] });
  const got2 = blocked.asg.duties
    .filter(d => d.sectionKey === target && d.role === 'คุมสอบ').map(d => d.email);
  check(got2.indexOf(outsider) === -1,
    'Y: ⛔ ล็อกไม่ลบกฎ "วันไม่ว่าง" — คนที่แจ้งไม่ว่างยังห้ามถูกจ่ายเวร');
  check(blocked.asg.shortages.some(x => x.code === 'STAFF_LOCK_UNUSABLE'),
    'Y: ล็อกที่ลงให้ไม่ได้ ต้องขึ้นทะเบียนปัญหา ไม่ใช่เงียบแล้วหาคนอื่นแทน');
  check(blocked.asg.shortages.some(x =>
    x.code === 'STAFF_LOCK_UNUSABLE' && /ไม่ว่าง/.test(x.detail)),
    'Y: บอกเหตุผลด้วยว่าทำไมลงไม่ได้');
  // แต่ห้องนั้นต้องยังมีคนคุมครบ — ระบบหาคนอื่นมาแทนต่อได้
  check(got2.length > 0, 'Y: ล็อกใช้ไม่ได้ ก็ยังต้องหาคนมาคุมห้องนั้นให้ครบ');
}

console.log('\n── Z) ยกเว้นให้คนเปิดห้องจ่ายข้อสอบ (รายกรณี) ──');
{
  const mk = function (exc) {
    const c = {
      sections: sections, rooms: ROOMS, slotMap: {}, settings: settings, contacts: contacts,
      roster: roster, unavail: {}, openerDistExceptions: exc || [],
      stacks: { people: people.map(p => JSON.parse(JSON.stringify(p))), teamRate, shares },
      distStacks: { people: distPeople.map(p => JSON.parse(JSON.stringify(p))), teamRate, shares },
    };
    c.stacks.people.forEach(p => attachGaps_(p, shares, teamRate));
    c.distStacks.people.forEach(p => attachGaps_(p, shares, teamRate));
    const rp = planRooms_(c);
    return assignDuties_(c, planDistributors_(rp.allocations));
  };
  const base = mk();
  const openerDuty = base.duties.filter(d => d.role === 'เปิดห้อง')[0];
  check(!!openerDuty, 'Z: มีเวรเปิดห้องให้ทดสอบ');
  const op = openerDuty.email, day = openerDuty.date;

  const otherSame = base.duties.filter(d =>
    d.email === op && d.date === day && d.role !== 'เปิดห้อง');
  check(otherSame.length === 0, 'Z: ปกติคนเปิดห้องไม่ได้เวรอื่นในวันเดียวกันเลย');

  // ⚠️ ยกเว้นผูกกับช่วงเวลาได้ด้วย ไม่ใช่แค่วัน
  const slotsOfDay = [...new Set(base.duties.filter(d => d.date === day && d.start).map(d => d.start))].sort();
  if (slotsOfDay.length > 1) {
    const only = mk([{ Email: op, Exam_Date: day, Start_Time: slotsOfDay[0] }]);
    const gotTimes = only.duties
      .filter(d => d.email === op && d.date === day && d.role === 'จ่ายข้อสอบ')
      .map(d => d.start);
    check(gotTimes.every(t => t === slotsOfDay[0]),
      'Z: ระบุช่วงเวลาไว้ → ได้เฉพาะช่วงนั้น ไม่กวาดงานจ่ายข้อสอบทั้งวัน');
  } else {
    check(true, 'Z: (วันนี้มีช่วงเดียว ข้ามการทดสอบช่วงเวลา)');
  }

  const exc = mk([{ Email: op, Exam_Date: day }]);
  const now = exc.duties.filter(d => d.email === op && d.date === day);
  const roles = now.map(d => d.role);
  check(roles.indexOf('จ่ายข้อสอบ') >= 0,
    'Z: เว้น Start_Time ว่าง = ทั้งวัน รับเวรจ่ายข้อสอบได้');
  check(roles.indexOf('คุมสอบ') === -1,
    'Z: ⛔ ยกเว้นเฉพาะจ่ายข้อสอบ — คุมสอบยังห้ามเด็ดขาด');

  // ต้องเป็นรายวัน ไม่ใช่เปิดทิ้งไว้ทุกวัน
  const otherDay = exc.duties.filter(d =>
    d.email === op && d.date !== day && d.role !== 'เปิดห้อง');
  const openerDays = new Set(exc.duties.filter(d => d.role === 'เปิดห้อง' && d.email === op)
    .map(d => d.date));
  check(otherDay.filter(d => openerDays.has(d.date)).length === 0,
    'Z: วันอื่นที่เขาเปิดห้อง ยังรับเวรอื่นไม่ได้ — ยกเว้นผูกกับวันที่ระบุเท่านั้น');

  // ยกเว้นให้คนที่ไม่ได้เปิดห้องวันนั้น ต้องไม่มีผล
  const noop = mk([{ Email: 'nobody@test.local', Exam_Date: day }]);
  check(noop.duties.filter(d => d.email === op && d.date === day).length === 1,
    'Z: ยกเว้นให้คนอื่น ไม่กระทบคนเปิดห้อง');
}

/* ── T3) ช่วงภาระต่อคน: หาค่ากลางก่อน แล้วกางปีกข้างละ 1 ──
   กติกานี้คือ "มาตรฐานความรู้สึกว่าไม่ได้มากหรือน้อยเกินไป" ของทั้งระบบ
   เคยพังมาแล้วเพราะผูกพื้นไว้กับ Math.floor(ค่าเฉลี่ย) − 1 ซึ่งเหวี่ยงตามเศษ */
console.log('\nT3) ช่วงภาระต่อคน (dutyBand_)');
{
  const a = dutyBand_(96, 32);          // เฉลี่ย 3.00 พอดี
  const b = dutyBand_(95, 32);          // เฉลี่ย 2.97 — เคยได้ช่วง 1–3
  check(a.mid === 3 && a.floor === 2 && a.ceil === 4,
    'T3: 96 ใบ/32 คน → ค่ากลาง 3 ช่วง 2–4 (ได้ ' + a.floor + '–' + a.ceil + ')');
  check(b.mid === 3 && b.floor === 2 && b.ceil === 4,
    'T3: 95 ใบ/32 คน → ค่ากลาง 3 ช่วง 2–4 เหมือนกัน (ได้ ' + b.floor + '–' + b.ceil + ')');
  check(a.floor === b.floor && a.ceil === b.ceil,
    'T3: ใบต่างกัน 1 ใบ ต้องไม่ทำให้ช่วงกระโดด');
  // เศษเล็กน้อยรอบ ๆ ค่ากลางต้องให้ช่วงเดียวกันทั้งหมด
  const near = [90, 92, 95, 96, 100, 104].map(n => dutyBand_(n, 32));
  check(near.every(x => x.floor === 2 && x.ceil === 4),
    'T3: 90–104 ใบ/32 คน อยู่ในช่วง 2–4 ทั้งหมด');
  // พื้นต้องไม่สูงเกินกว่าที่แจกได้จริง ไม่ว่าตัวเลขไหน
  let bad = null;
  for (let heads = 1; heads <= 60 && !bad; heads++) {
    for (let total = 0; total <= heads * 6; total++) {
      const x = dutyBand_(total, heads);
      if (x.floor * heads > total && total >= heads) { bad = total + '/' + heads; break; }
    }
  }
  check(!bad, 'T3: พื้น × จำนวนคน ไม่เคยเกินเวรที่มีจริง' + (bad ? ' (พังที่ ' + bad + ')' : ''));
  check(dutyBand_(64, 32).floor === 1 && dutyBand_(64, 32).ceil === 3,
    'T3: ค่ากลาง 2 → ช่วง 1–3 (พื้นไม่ต่ำกว่า 1)');
  const z = dutyBand_(0, 0);
  check(z.floor === 0 && z.ceil === 0, 'T3: ไม่มีคนเลย ไม่ระเบิด');
}

console.log(failed ? '\n❌ ไม่ผ่าน ' + failed + ' ข้อ' : '\n✅ ผ่านทั้งหมด');
process.exit(failed ? 1 : 0);
