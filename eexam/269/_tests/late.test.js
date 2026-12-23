/**
 * ทดสอบการเพิ่ม/ย้ายหลังประกาศ (Late.js) — รันด้วย: node _tests/late.test.js
 *
 * ของที่ต้องกันไว้ให้ได้
 *   1) สถานะ — เพิ่มได้เฉพาะ Locked/Swap · ก่อนล็อกให้ไปจัดร่าง · ปิดตารางแล้วต้องถอยก่อน
 *   2) ห้องว่าง — ห้องที่มีเวร/มีผลจัดห้องทับเวลาอยู่ ต้องไม่ถูกเสนอ
 *   3) คนว่าง — กฎแข็งครบ (แจ้งไม่ว่าง · ชนเวลา · 1 งาน/วัน · คนเปิดห้อง · ไม่คุมสอบ · อาจารย์)
 *              และเรียงคนที่ได้งานน้อยสุดมาก่อน
 *   4) ตอนเพิ่ม — ได้ห้องพอดี ได้คนตามโควตา และเตือนเรื่องที่ระบบไม่เดาให้
 *   5) ย้ายห้อง — แก้ใบเดิมในที่เดิม (คง Duty_ID) · ห้องใหม่ชนอยู่ก็ห้ามย้าย
 *   6) ⛔ ของเดิมต้องไม่ถูกแตะ — แผนห้ามมีคำสั่งลบ/แทนที่ใบที่ประกาศไปแล้ว
 */
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function grab(src, names) {
  let out = '';
  for (const k of names) {
    const i = src.indexOf(k);
    if (i < 0) { console.log('MISSING ' + k); process.exit(1); }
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
code += grab(R('Schema.js'), ['const PERIOD_TIME = ', 'function quotaFor_',
  'function parseQuotaTiers_']);
code += grab(R('Optimizer.js'), ['const OPT = {', 'function usableSeats_', 'function maxSeats_',
  'function seatSqueeze_', 'function pickRooms_', 'function roomPos_', 'function roomOrder_', 'const BUILDING_LINKS_', 'const DOORS_PER_FLOOR_', 'function doorWalk_', 'function floorNum_', 'function walkCost_', 'function canTakeMoreToday_']);
code += grab(R('Swap.js'), ['function mins_', 'function dutyWindow_', 'function timeOverlap_']);
code += grab(R('Optimize.js'), ['function isBlocked_', 'function roomFreeFor_']);
code += grab(R('Rooms.js'), ['function slotsCovering_']);
code += grab(R('Late.js'), ['const LATE_OK_STATUS', 'function lateStatusBlock_',
  'function roomBusyMap_', 'function roomTaken_', 'function lateFreeRooms_',
  'function lateLoadMap_', 'function lateStaffCandidates_', 'function lateSectionKeys_',
  'function lateReq_', 'function latePlan_', 'function latePlanSection_',
  'function latePlanStaff_', 'function latePlanMoveRoom_', 'function lateAdded_']);
// ตัวแทนของ ymd_/hm_/periodOf_ ตัวจริงใน Etl.js — ของว่างต้องคืน '' ไม่ใช่ "undef"
// (ถ้าสตับคืนสตริงของ undefined เงื่อนไข !q.start จะเป็นจริงผิด ๆ แล้วเทสต์โกหกเรา)
code += 'function ymd_(v){return (v===""||v==null)?"":String(v).slice(0,10);}\n' +
        'function hm_(v){return (v===""||v==null)?"":String(v).slice(0,5);}\n' +
        'function periodOf_(s){const t=hm_(s); if(!t) return "";' +
        'return t<"11:30"?"P1":(t<"15:15"?"P2":"P3");}\n' +
        'function weekdayOf_(d){return 3;}\n' +
        'globalThis.Logger={log:function(){}};\n';
eval(code);

let failed = 0;
const check = (ok, msg, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + msg + (!ok && extra ? ' → ' + extra : ''));
  if (!ok) failed++;
};

/* ── โรงจำลอง: รอบที่ล็อกแล้ว มี 4 ห้อง 6 พนักงาน 1 อาจารย์ ── */
const DATE = '2569-05-10';
const mkDuty = (id, email, role, room, start, end, status) => ({
  Duty_ID: id, Session_ID: 'S1', Exam_Date: DATE, Start_Time: start, End_Time: end,
  Period: start < '11:00' ? 'P1' : 'P2', Role: role, Section_Key: 'OLD-001',
  Room_Code: room, Zone: 'PS', Email: email, Status: status || 'รอยืนยัน', Source: 'draft'
});

function mkCtx(over) {
  const settings = {};
  ['a@x.ac.th', 'b@x.ac.th', 'c@x.ac.th', 'd@x.ac.th', 'e@x.ac.th', 'f@x.ac.th']
    .forEach(e => { settings[e] = { Email: e, Active: 'TRUE', Invig_Eligible: 'TRUE',
                                    Distributor_Pool: 'FALSE' }; });
  settings['t@x.ac.th'] = { Email: 't@x.ac.th', Active: 'TRUE', Invig_Eligible: 'TRUE' };
  const contacts = {};
  Object.keys(settings).forEach(e => { contacts[e] = { Email: e, Name: e[0].toUpperCase(),
                                                       Type: 'support' }; });
  contacts['t@x.ac.th'].Type = 'faculty';

  return Object.assign({
    db: {}, session: 'S1', status: 'Locked',
    duties: [mkDuty('D1', 'a@x.ac.th', 'คุมสอบ', 'R1', '09:00', '12:00'),
             mkDuty('D2', 'b@x.ac.th', 'คุมสอบ', 'R1', '09:00', '12:00', 'ยืนยันแล้ว')],
    allocations: [{ Session_ID: 'S1', Section_Key: 'OLD-001', Room_Code: 'R1',
                    Exam_Date: DATE, Start_Time: '09:00', End_Time: '12:00',
                    Students_Count: 40 }],
    rooms: [{ code: 'R1', name: 'ห้อง 1', seats: 42, zone: 'PS', floor: '1', active: true },
            { code: 'R2', name: 'ห้อง 2', seats: 42, zone: 'PS', floor: '1', active: true },
            { code: 'R3', name: 'ห้อง 3', seats: 12, zone: 'PS', floor: '2', active: true },
            { code: 'R9', name: 'ห้องยืม', seats: 90, zone: 'EC', floor: '1', active: true,
              borrowed: true }],
    slotMap: {}, rules: { quotaTiers: parseQuotaTiers_('10:1,70:2,150:3,*:4') },
    settings: settings, contacts: contacts, unavail: {}, openerOfDay: {}
  }, over || {});
}

/* ══ 1) สถานะ ══ */
console.log('\n── เพิ่มได้ตอนไหน ──');
check(lateStatusBlock_('Locked') === '' && lateStatusBlock_('Swap') === '',
  'ล็อกร่างแล้ว / เปิดให้ยกเวร — เพิ่มได้');
check(/จัดร่าง/.test(lateStatusBlock_('Draft')) && /จัดร่าง/.test(lateStatusBlock_('Confirming')),
  'ยังไม่ล็อก — ไม่ให้เพิ่มทีละใบ แต่บอกให้ไปกดจัดร่าง (ซึ่งเกลี่ยงานทั้งรอบ)');
['Final', 'Closed'].forEach(s => check(/ถอยสถานะ/.test(lateStatusBlock_(s)),
  'ปิดตารางแล้ว (' + s + ') — บอกให้ถอยสถานะก่อน ไม่ปล่อยให้เขียนทับภาพนิ่ง'));
{
  const p = latePlan_(mkCtx({ status: 'Final' }), { kind: 'section', reason: 'x' });
  check(p.blockers.length === 1 && !p.duties.length,
    'สถานะที่ห้ามไว้ หยุดตั้งแต่ต้น ไม่คำนวณต่อ', p.blockers.length);
}
{
  const p = latePlan_(mkCtx(), { kind: 'section', course: '127101', sec: '001',
    students: 10, date: DATE, start: '13:00', end: '16:00' });
  check(p.blockers.some(b => /เหตุผล/.test(b)), 'ไม่เขียนเหตุผล = ทำไม่ได้');
}

/* ══ 2) ห้องว่าง ══ */
console.log('\n── ห้องไหนว่างจริง ──');
{
  const lc = mkCtx();
  const busy = roomBusyMap_(lc);
  const free = lateFreeRooms_(lc, busy, DATE, '09:00', '12:00', '');
  const codes = free.map(r => r.code).sort();
  check(codes.join(',') === 'R2,R3', 'R1 ถูกใช้อยู่ช่วงนั้น จึงไม่ถูกเสนอ', codes.join(','));
  check(!codes.includes('R9'), 'ห้องที่ยืมมาเพื่อวิชาหนึ่ง ไม่ไหลไปตอนอื่นเอง');
  const later = lateFreeRooms_(lc, busy, DATE, '13:00', '16:00', '').map(r => r.code).sort();
  check(later.join(',') === 'R1,R2,R3', 'คนละช่วงเวลา R1 กลับมาว่าง', later.join(','));
  check(lateFreeRooms_(lc, busy, DATE, '13:00', '16:00', 'EC').map(r => r.code).join(',') === 'R9',
    'ระบุโซนมา = ใช้ได้เฉพาะโซนนั้น และห้องยืมในโซนนั้นใช้ได้');
}
{
  // ห้องที่มีผลจัดห้องแต่ไม่มีใบเวร (อาจารย์ดูแลเอง) ต้องถือว่าไม่ว่างด้วย
  const lc = mkCtx({ duties: [], allocations: [{ Session_ID: 'S1', Room_Code: 'R2',
    Exam_Date: DATE, Start_Time: '09:00', End_Time: '12:00', Students_Count: 30 }] });
  const free = lateFreeRooms_(lc, roomBusyMap_(lc), DATE, '10:00', '11:00', '');
  check(!free.some(r => r.code === 'R2'),
    'ห้องที่มีผลจัดห้องอยู่แต่ไม่มีใบเวร (อาจารย์คุมเอง) ก็ไม่ว่าง');
}

/* ══ 3) คนว่าง ══ */
console.log('\n── ใครรับได้ ใครรับไม่ได้เพราะอะไร ──');
{
  const lc = mkCtx();
  const cands = lateStaffCandidates_(lc, lateLoadMap_(lc), 'invig', DATE, '13:00', '16:00', 'P2');
  const why = {};
  cands.no.forEach(c => { why[c.email] = c.why; });
  check(!cands.ok.some(c => c.email === 't@x.ac.th') && !why['t@x.ac.th'],
    'อาจารย์ไม่ขึ้นเป็นตัวเลือกเลย — ระบบไม่จ่ายเวรให้อาจารย์');
  check(/วันนี้มีเวรแล้ว/.test(why['a@x.ac.th'] || ''),
    'a มีเวรเช้าแล้ว → เพดาน 1 งาน/วัน', why['a@x.ac.th']);
  check(cands.ok.length === 4 && cands.ok.every(c => c.round === 0),
    'เหลือ 4 คนที่ยังไม่ได้งานเลยในรอบนี้', cands.ok.length);
}
{
  const lc = mkCtx();
  lc.unavail['c@x.ac.th|' + DATE] = ['P2'];
  lc.openerOfDay[DATE] = 'd@x.ac.th';
  lc.settings['e@x.ac.th'].Invig_Eligible = 'FALSE';
  const cands = lateStaffCandidates_(lc, lateLoadMap_(lc), 'invig', DATE, '13:00', '16:00', 'P2');
  const why = {};
  cands.no.forEach(c => { why[c.email] = c.why; });
  check(/แจ้งไม่ว่าง/.test(why['c@x.ac.th'] || ''), 'แจ้งไม่ว่างช่วงนั้น = กฎแข็ง', why['c@x.ac.th']);
  check(/เปิดห้อง/.test(why['d@x.ac.th'] || ''),
    'คนเปิดห้องของวันนั้น รับเวรอื่นไม่ได้', why['d@x.ac.th']);
  check(!cands.ok.some(c => c.email === 'e@x.ac.th'), 'ตั้งค่าไว้ว่าไม่คุมสอบ = ไม่ถูกเลือก');
  check(cands.ok.map(c => c.email).join(',') === 'f@x.ac.th',
    'เหลือ f คนเดียว', cands.ok.map(c => c.email).join(','));
}
{
  // ชนเวลาจริง ไม่ใช่ชนแค่ชื่อช่วง — เวรบ่ายคาบเกี่ยวกับใบ 11:00–14:00
  const lc = mkCtx({ duties: [mkDuty('D9', 'f@x.ac.th', 'คุมสอบ', 'R3', '11:00', '14:00')] });
  const cands = lateStaffCandidates_(lc, lateLoadMap_(lc), 'invig', DATE, '13:00', '16:00', 'P2');
  const why = (cands.no.filter(c => c.email === 'f@x.ac.th')[0] || {}).why || '';
  check(/ชนเวลา|วันนี้มีเวรแล้ว/.test(why), 'ใบที่คาบเกี่ยวเวลากัน ถูกกันออก', why);
}
{
  // เรียงคนที่รอบนี้ได้งานน้อยสุดมาก่อน — เท่ากันเรียงอีเมลให้ผลคงที่
  const lc = mkCtx({ duties: [
    mkDuty('D1', 'f@x.ac.th', 'คุมสอบ', 'R1', '09:00', '12:00'),
    mkDuty('D2', 'f@x.ac.th', 'คุมสอบ', 'R2', '09:00', '12:00')] });
  const cands = lateStaffCandidates_(lc, lateLoadMap_(lc), 'invig', '2569-05-11', '13:00', '16:00', 'P2');
  const first = cands.ok[0], last = cands.ok[cands.ok.length - 1];
  check(first.email === 'a@x.ac.th' && first.round === 0 &&
        last.email === 'f@x.ac.th' && last.round === 2,
    'คนที่รอบนี้ได้งานน้อยสุดมาก่อน คนที่ได้เยอะอยู่ท้าย',
    cands.ok.map(c => c.email + ':' + c.round).join(' '));
  const again = lateStaffCandidates_(lc, lateLoadMap_(lc), 'invig', '2569-05-11', '13:00', '16:00', 'P2');
  check(JSON.stringify(again.ok) === JSON.stringify(cands.ok), 'กดซ้ำได้ผลเดิมทุกครั้ง');
}

/* ══ 4) ตอนเพิ่ม ══ */
console.log('\n── ตอนเพิ่มหลังประกาศ ──');
{
  const lc = mkCtx();
  const p = latePlan_(lc, { kind: 'section', course: '127101', sec: '001', students: 40,
    date: DATE, start: '13:00', end: '16:00', ownerEmail: 't@x.ac.th',
    reason: 'อาจารย์ขอเปิดสอบเพิ่ม' });
  check(!p.blockers.length, 'ทำได้', p.blockers.join(' / '));
  check(p.rooms.length === 1 && p.rooms[0].code === 'R1',
    'ได้ห้องเดียวที่พอดีที่สุด (R1 42 ที่ รับ 40 คน)', JSON.stringify(p.rooms.map(r => r.code)));
  check(p.rooms[0].quota === 2, 'โควตา 40 คน = 2 คนคุม', p.rooms[0].quota);
  check(p.duties.filter(d => d.role === 'อาจารย์คุมวิชาตนเอง').length === 1,
    'อาจารย์เจ้าของวิชาได้ใบของตัวเอง 1 ใบ');
  check(p.duties.filter(d => d.role === 'คุมสอบ').length === 1,
    'เหลือต้องใช้พนักงาน 1 คน (โควตา 2 หักอาจารย์ 1)',
    p.duties.filter(d => d.role === 'คุมสอบ').length);
  check(p.duties.filter(d => d.role === 'คุมสอบ')[0].email === 'c@x.ac.th',
    'ได้คนที่ยังว่างจริง (a กับ b ติดเวรเช้าวันเดียวกัน — เพดาน 1 งาน/วัน)',
    p.duties.filter(d => d.role === 'คุมสอบ')[0].email);
  check(p.warnings.some(w => /จ่ายข้อสอบ/.test(w)),
    'เตือนว่าช่วงนี้ยังไม่มีใบจ่ายข้อสอบ — ระบบไม่เดาให้');
  check(p.warnings.some(w => /เปิดห้อง/.test(w)), 'เตือนว่าวันนั้นยังไม่มีคนเปิดห้อง');
}
{
  const lc = mkCtx();
  const p = latePlan_(lc, { kind: 'section', course: '127101', sec: '001', students: 10,
    date: DATE, start: '09:00', end: '12:00', reason: 'x' });
  check(p.rooms.length === 1 && p.rooms[0].code === 'R3',
    'ตอนเล็กได้ห้องเล็ก และไม่แตะห้องที่มีสอบอยู่', JSON.stringify(p.rooms.map(r => r.code)));
  check(p.warnings.some(w => /อาจารย์เจ้าของวิชา/.test(w)),
    'ไม่ระบุอาจารย์ = เตือน และคิดโควตาเต็ม');
  check(p.duties.length === 1 && p.duties[0].role === 'คุมสอบ', 'โควตา 10 คน = คุม 1 คน');
}
{
  const lc = mkCtx();
  const p = latePlan_(lc, { kind: 'section', course: '127101', sec: '001', students: 300,
    date: DATE, start: '13:00', end: '16:00', reason: 'x' });
  check(p.blockers.some(b => /รับ 300 คนไม่ไหว/.test(b)),
    'ห้องว่างไม่พอ = บอกตรง ๆ พร้อมตัวเลขที่นั่งรวม', p.blockers.join(' / '));
}
{
  const lc = mkCtx();
  const p = latePlan_(lc, { kind: 'section', sectionKey: 'OLD-001', course: 'OLD', sec: '001',
    students: 10, date: DATE, start: '13:00', end: '16:00', reason: 'x' });
  check(p.blockers.some(b => /มีอยู่ในรอบนี้แล้ว/.test(b)), 'ตอนที่มีอยู่แล้ว เพิ่มซ้ำไม่ได้');
}
{
  // ไม่มีใครว่างเลย → ไม่ล้ม แต่ต้องบอกว่าขาดกี่คน
  const lc = mkCtx();
  Object.keys(lc.settings).forEach(e => { lc.unavail[e + '|' + DATE] = ['']; });
  const p = latePlan_(lc, { kind: 'section', course: '127101', sec: '001', students: 40,
    date: DATE, start: '13:00', end: '16:00', reason: 'x' });
  check(p.warnings.some(w => /ยังขาดคนคุม/.test(w)), 'ไม่มีคนว่าง = เตือนว่าขาด ไม่ใช่เงียบ');
  check(p.busyStaff.length >= 6, 'บอกรายชื่อคนที่รับไม่ได้พร้อมเหตุผลให้แอดมินอ่าน',
    p.busyStaff.length);
}

/* ══ 5) ย้ายห้อง ══ */
console.log('\n── ย้ายห้องหลังประกาศ ──');
{
  const lc = mkCtx();
  const p = latePlan_(lc, { kind: 'moveRoom', date: DATE, roomCode: 'R1', toRoom: 'R2',
    reason: 'แอร์เสีย' });
  check(!p.blockers.length, 'ย้ายไป R2 ที่ว่างได้', p.blockers.join(' / '));
  check(p.edits.length === 2 && p.edits.every(e => e.to === 'R2'),
    'ย้ายใบเดิมทั้งสองใบของห้องนั้น', p.edits.length);
  check(p.edits.map(e => e.dutyId).sort().join(',') === 'D1,D2',
    'อ้างถึงใบเดิมด้วย Duty_ID — ใบไม่ถูกออกใหม่ คนจึงไม่ต้องยืนยันซ้ำ');
  check(p.warnings.some(w => /ยืนยันไปแล้ว/.test(w)),
    'มีคนยืนยันไปแล้ว = เตือนให้ไปบอกเขาเอง');
  check(!p.duties.length, 'ย้ายห้องไม่ออกใบใหม่');
}
{
  const lc = mkCtx({ rooms: [
    { code: 'R1', name: '1', seats: 42, zone: 'PS', floor: '1', active: true },
    { code: 'R3', name: '3', seats: 12, zone: 'PS', floor: '2', active: true }] });
  const p = latePlan_(lc, { kind: 'moveRoom', date: DATE, roomCode: 'R1', toRoom: 'R3',
    reason: 'x' });
  check(p.blockers.some(b => /เกินความจุห้อง/.test(b)),
    'ห้องใหม่เล็กกว่าจำนวนคน = ห้ามย้าย', p.blockers.join(' / '));
}
{
  const lc = mkCtx();
  lc.duties.push(mkDuty('D3', 'c@x.ac.th', 'คุมสอบ', 'R2', '10:00', '13:00'));
  const p = latePlan_(lc, { kind: 'moveRoom', date: DATE, roomCode: 'R1', toRoom: 'R2',
    reason: 'x' });
  check(p.blockers.some(b => /มีการสอบอื่นอยู่แล้ว/.test(b)),
    'ห้องใหม่มีสอบอื่นทับเวลา = ห้ามย้าย', p.blockers.join(' / '));
}
{
  const p = latePlan_(mkCtx(), { kind: 'moveRoom', date: DATE, roomCode: 'R3', toRoom: 'R2',
    reason: 'x' });
  check(p.blockers.some(b => /ไม่มีอะไรให้ย้าย/.test(b)), 'ห้องที่ไม่มีเวรอยู่ ย้ายไม่ได้');
}

/* ══ 6) ⛔ ของเดิมต้องไม่ถูกแตะ ══ */
console.log('\n── ของที่ประกาศไปแล้วต้องไม่ถูกแตะ ──');
{
  const kinds = [
    { kind: 'section', course: '127101', sec: '001', students: 40, date: DATE,
      start: '13:00', end: '16:00', reason: 'x' },
    { kind: 'staff', date: DATE, start: '09:00', end: '12:00', roomCode: 'R1', reason: 'x' },
    { kind: 'moveRoom', date: DATE, roomCode: 'R1', toRoom: 'R2', reason: 'x' }
  ];
  let clean = true, note = '';
  kinds.forEach(req => {
    const lc = mkCtx();
    const before = JSON.stringify(lc.duties);
    const p = latePlan_(lc, req);
    if (JSON.stringify(lc.duties) !== before) { clean = false; note = req.kind + ' แก้ context'; }
    // แผนต้องไม่มีช่องที่สั่งลบหรือแทนที่ใบเดิมเลย
    if (p.supersede || p.cancel || p.remove) { clean = false; note = req.kind + ' มีคำสั่งลบ'; }
    (p.edits || []).forEach(e => {
      if (!e.dutyId) { clean = false; note = req.kind + ' แก้ใบที่ไม่มี Duty_ID'; }
      if ('email' in e && e.email === '') { clean = false; note = req.kind + ' ล้างเจ้าของใบ'; }
    });
  });
  check(clean, 'ทุก kind วางแผนได้โดยไม่แตะใบเดิม และไม่มีคำสั่งลบ/แทนที่', note);
}
{
  const lc = mkCtx();
  const p = latePlan_(lc, { kind: 'staff', date: DATE, start: '09:00', end: '12:00',
    roomCode: 'R1', reason: 'ห้องนี้คนน้อยเกิน' });
  check(p.duties.length === 1 && p.duties[0].room === 'R1',
    'เพิ่มคนคุมห้องเดิมได้ 1 ใบ', JSON.stringify(p.duties));
  check(p.duties[0].email !== 'a@x.ac.th' && p.duties[0].email !== 'b@x.ac.th',
    'ไม่เลือกคนที่อยู่ห้องนั้นอยู่แล้ว (เขาติดเวรช่วงนั้น)');
}
{
  const lc = mkCtx();
  const p = latePlan_(lc, { kind: 'staff', date: DATE, start: '09:00', end: '12:00',
    roomCode: 'R1', email: 'a@x.ac.th', reason: 'x' });
  check(p.blockers.some(b => /รับไม่ได้/.test(b)),
    'เลือกคนที่รับไม่ได้มาเอง = บอกเหตุผลและห้าม', p.blockers.join(' / '));
}
{
  const lc = mkCtx({ duties: mkCtx().duties.concat([
    Object.assign(mkDuty('L1', 'f@x.ac.th', 'คุมสอบ', 'R2', '13:00', '16:00'),
                  { Source: 'late' })]) });
  const added = lateAdded_(lc);
  check(added.length === 1 && added[0].dutyId === 'L1',
    'รายการ "เพิ่มหลังประกาศ" อ่านจาก Source=late ไม่ต้องมีชีตใหม่', added.length);
}

console.log(failed ? '\n✗ late: ล้ม ' + failed + ' ข้อ' : '\n✓ late: ผ่านทั้งหมด');
process.exit(failed ? 1 : 0);
