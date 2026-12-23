/**
 * ทดสอบกติกาที่แอดมินแก้ได้ — รันด้วย: node _tests/rules.test.js
 *
 * ครอบ 3 เรื่อง
 *   1) บันไดโควตาผู้คุมสอบ (quota.tiers) — แปลงข้อความ · ใช้งาน · ตั้งค่าผิดต้องถอยไปใช้บันไดมาตรฐาน
 *   2) การอ่านค่าจากชีต Opt_Settings — ค่ากลาง · ค่าของรอบทับค่ากลาง · ไม่มีชีตก็ต้องเดินได้
 *   3) เกณฑ์ห้องใหญ่ (bigRoom.*) — ตอนใหญ่ได้ห้องใหญ่ · ตอนเล็กไม่ไปนั่งห้องใหญ่ · ไม่มีทางอื่นก็ยังใช้ได้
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
code += grab(R('Schema.js'), ['const STAFF_QUOTA = ', 'const OPT_RULE_DEFAULTS = ',
  'function parseQuotaTiers_', 'function quotaTiersText_', 'function quotaFor_', 'function optRules_']);
code += 'globalThis.OPT_RULE_KEYS = Object.keys(OPT_RULE_DEFAULTS);\n';
code += grab(R('Optimizer.js'), ['const OPT = {', 'function usableSeats_', 'function maxSeats_',
  'function seatSqueeze_', 'function pickRooms_', 'function roomPos_', 'function roomOrder_', 'const BUILDING_LINKS_', 'const DOORS_PER_FLOOR_', 'function doorWalk_', 'function floorNum_', 'function walkCost_', 'function splitStudents_',
  'function facultyRoomIndex_', 'function staffNeeded_']);
code += grab(R('Swap.js'), ['function periodOfStart_', 'function mins_', 'function timeOverlap_']);
code += grab(R('Rooms.js'), ['function slotsCovering_']);
code += grab(R('Optimize.js'), ['function roomFreeFor_', 'function planRooms_']);
code += 'globalThis.TIME_SLOTS=(function(){var o=[];for(var m=480;m<=1110;m+=30)' +
        "o.push(('0'+Math.floor(m/60)).slice(-2)+':'+('0'+(m%60)).slice(-2));return o;})();\n";
code += 'function ymd_(v){return String(v).slice(0,10);}\n' +
        'function hm_(v){return String(v).slice(0,5);}\n';
eval(code);

let failed = 0;
const check = (ok, msg, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + msg + (!ok && extra ? ' → ' + extra : ''));
  if (!ok) failed++;
};

/* ══ 1) บันไดโควตา ══ */
console.log('\n── บันไดโควตาผู้คุมสอบ ──');
{
  const t = parseQuotaTiers_('10:1,70:2,150:3,*:4');
  check(!!t && t.length === 4, 'แปลงบันไดมาตรฐานได้');
  check(quotaTiersText_(t) === '10:1,70:2,150:3,*:4', 'เขียนกลับเป็นข้อความเดิมได้', quotaTiersText_(t));

  const same = [1, 10, 11, 70, 71, 150, 151, 400]
    .every(n => quotaFor_(n, t) === quotaFor_(n));
  check(same, 'บันไดจากข้อความให้ผลเท่ากับ STAFF_QUOTA ทุกช่วง');

  check(parseQuotaTiers_('150:3,10:1,70:2,*:4').map(x => x.quota).join() === '1,2,3,4',
    'เขียนสลับลำดับมา ต้องเรียงให้เองก่อนใช้');

  const t2 = parseQuotaTiers_('30:1,*:2');
  check(quotaFor_(30, t2) === 1 && quotaFor_(31, t2) === 2 && quotaFor_(9999, t2) === 2,
    'บันไดที่แอดมินตั้งเองใช้งานได้จริง');

  const t3 = parseQuotaTiers_('20:1,100:2');          // ลืมใส่ขั้น *
  check(!!t3 && quotaFor_(9999, t3) === 2, 'ลืมขั้น * → เติมขั้นสุดท้ายให้เองจากโควตาสูงสุด');

  ['', 'abc', '10:1,xx', '10:0', '0:3', '10'].forEach(bad => {
    check(parseQuotaTiers_(bad) === null, 'ข้อความใช้ไม่ได้ "' + bad + '" → คืน null');
  });

  check(staffNeeded_(56, 1, 0) === 1 && staffNeeded_(56, 1, 0, t) === 1,
    'staffNeeded_ ไม่ส่งบันได = ส่งบันไดมาตรฐาน ให้ผลเท่ากัน');
  check(staffNeeded_(56, 1, 0, parseQuotaTiers_('30:1,*:5')) === 4,
    'staffNeeded_ ใช้บันไดที่ส่งเข้ามาจริง (5 − อาจารย์ 1 = 4)', staffNeeded_(56, 1, 0, parseQuotaTiers_('30:1,*:5')));
}

/* ══ 2) อ่านค่าจากชีต ══ */
console.log('\n── อ่านค่าจากชีต Opt_Settings ──');
{
  const dbWith = rows => ({
    getSheetByName: n => (n === 'Opt_Settings' ? { name: n } : null),
    __rows: rows
  });
  globalThis.readSheet_ = (ss, name) => (name === 'Opt_Settings' ? (ss.__rows || []) : []);

  const none = optRules_('1/2569-FINAL', { getSheetByName: () => null });
  check(none.bigRoomThreshold === 150 && none.bigRoomCodes.join() === 'AUD50' && !none.quotaTiersBad,
    'ไม่มีชีต Opt_Settings → ใช้ค่าตั้งต้นทั้งหมด');
  check(quotaFor_(151, none.quotaTiers) === 4, 'ค่าตั้งต้นให้โควตาเดิม');

  const g = optRules_('1/2569-FINAL', dbWith([
    { Session_ID: '', Key: 'bigRoom.threshold', Value: '120' },
    { Session_ID: '', Key: 'bigRoom.rooms', Value: 'AUD50, PSB1101' }
  ]));
  check(g.bigRoomThreshold === 120, 'ค่ากลาง (Session_ID ว่าง) มีผล', g.bigRoomThreshold);
  check(g.bigRoomCodes.join('|') === 'AUD50|PSB1101', 'รายการห้องใหญ่ตัดช่องว่างให้', g.bigRoomCodes.join('|'));

  const s = optRules_('1/2569-FINAL', dbWith([
    { Session_ID: '', Key: 'bigRoom.threshold', Value: '120' },
    { Session_ID: '1/2569-FINAL', Key: 'bigRoom.threshold', Value: '200' },
    { Session_ID: '2/2569-MID', Key: 'bigRoom.threshold', Value: '90' }
  ]));
  check(s.bigRoomThreshold === 200, 'ค่าของรอบนี้ทับค่ากลาง และไม่หลงไปเอาของรอบอื่น', s.bigRoomThreshold);

  // แถวของรอบอยู่ "ก่อน" ค่ากลางในชีต ก็ยังต้องชนะ
  const order = optRules_('1/2569-FINAL', dbWith([
    { Session_ID: '1/2569-FINAL', Key: 'bigRoom.threshold', Value: '200' },
    { Session_ID: '', Key: 'bigRoom.threshold', Value: '120' }
  ]));
  check(order.bigRoomThreshold === 200, 'ลำดับแถวในชีตไม่มีผลต่อการทับค่า', order.bigRoomThreshold);

  const bad = optRules_('1/2569-FINAL', dbWith([
    { Session_ID: '', Key: 'quota.tiers', Value: 'พิมพ์ผิด' }
  ]));
  check(bad.quotaTiersBad === true, 'ตั้งบันไดผิดรูปแบบ → ติดธงให้เตือนในหน้าตั้งค่า');
  check(quotaFor_(151, bad.quotaTiers) === 4, 'ตั้งผิดแล้วต้องถอยไปใช้บันไดมาตรฐาน ไม่ใช่พัง');

  const unknown = optRules_('1/2569-FINAL', dbWith([
    { Session_ID: '', Key: 'ไม่รู้จักคีย์นี้', Value: '1' },
    { Session_ID: '', Key: 'bigRoom.threshold', Value: '' }      // ค่าว่าง = ไม่ตั้ง
  ]));
  check(unknown.bigRoomThreshold === 150, 'คีย์แปลกปลอมและค่าว่างไม่ทำให้ค่าตั้งต้นหาย');
}

/* ══ 3) เกณฑ์ห้องใหญ่ ══ */
console.log('\n── เกณฑ์ห้องใหญ่ ──');
{
  const ROOMS = [
    ['AUD50', 150], ['PSB1101', 150], ['PSB1302', 60], ['PSB1205', 44], ['PSB1206', 44],
    ['PSB1207', 25], ['PSB1208', 25]
  ].map(([code, seats]) => ({ code, seats, zone: 'PS', building: 'อาคารรัฐศาสตร์', floor: '1', active: true }));

  const sec = (key, students) => ({
    Section_Key: key, Course_Code: '127101', Sec: '001', Lab: '000',
    Exam_Date: '2026-10-21', Start_Time: '12:00', End_Time: '15:00', Students: students,
    Responsible_Email: 'fac@cmu.ac.th', Include: 'TRUE', Is_Extra: 'FALSE', Needs_Invigilation: 'TRUE'
  });
  const ctxOf = (sections, rules, rooms) => ({
    sections, rooms: rooms || ROOMS, slotMap: {}, roster: {}, rules: rules,
    settings: {}, contacts: {}, unavail: {}
  });
  const roomsOf = (rp, key) => rp.allocations.filter(a => a.sectionKey === key).map(a => a.room).sort();

  const RULES = { bigRoomThreshold: 150, bigRoomCodes: ['AUD50'], quotaTiers: STAFF_QUOTA };

  // ตอนเล็กตอนเดียว — ห้ามไปนั่งห้องใหญ่ ทั้งที่ห้องใหญ่ว่างและพอ
  const small = planRooms_(ctxOf([sec('S-small', 40)], RULES));
  check(small.problems.length === 0, 'ตอนเล็กจัดห้องได้', JSON.stringify(small.problems));
  check(roomsOf(small, 'S-small').indexOf('AUD50') < 0,
    'ตอนเล็กกว่าเกณฑ์ไม่ไปนั่งห้องใหญ่', roomsOf(small, 'S-small').join('+'));

  // ตอนที่ถึงเกณฑ์พอดี — ห้องใหญ่จุ 150 พอดี (ที่เผื่อ 2 ที่ไม่พอ) ต้องยอมกินที่เผื่อ
  // ไม่ใช่หักตอนไปนั่งสองห้อง และต้องรายงานว่ากินที่เผื่อไปกี่ที่
  const big = planRooms_(ctxOf([sec('S-big', 150)], RULES));
  check(roomsOf(big, 'S-big').join('+') === 'AUD50',
    'ตอนตั้งแต่เกณฑ์ขึ้นไปได้ห้องใหญ่ห้องเดียว', roomsOf(big, 'S-big').join('+'));
  check(big.allocations.filter(a => a.sectionKey === 'S-big')[0].squeeze === 2,
    'กินที่เผื่อไป 2 ที่ และถูกบันทึกไว้ให้เห็น',
    JSON.stringify(big.allocations.filter(a => a.sectionKey === 'S-big')[0].squeeze));

  // ใหญ่กว่าความจุห้องใหญ่จริง ๆ → ไม่ฝืนยัดห้องเดียว ต้องแยกห้องตามปกติ
  const over = planRooms_(ctxOf([sec('S-over', 200)], RULES));
  check(roomsOf(over, 'S-over').length > 1,
    'ตอนที่เกินความจุห้องใหญ่ยังแยกห้องตามปกติ', roomsOf(over, 'S-over').join('+'));

  // เกณฑ์ปิด (0) = พฤติกรรมเดิมทั้งหมด
  const off = planRooms_(ctxOf([sec('S-big', 148)], { bigRoomThreshold: 0, bigRoomCodes: [] }));
  const offPlain = planRooms_(ctxOf([sec('S-big', 148)], null));
  check(roomsOf(off, 'S-big').join('+') === roomsOf(offPlain, 'S-big').join('+'),
    'ไม่ตั้งเกณฑ์ = ไม่มี ctx.rules เลย ได้ผลเหมือนกัน');

  // ห้องเล็กไม่พอจริง → ยังยอมให้ตอนเล็กใช้ห้องใหญ่ ดีกว่าสอบไม่ได้
  const onlyBig = [
    { code: 'AUD50', seats: 150, zone: 'PS', building: 'อาคารรัฐศาสตร์', floor: '1', active: true },
    { code: 'PSB1207', seats: 25, zone: 'PS', building: 'อาคารรัฐศาสตร์', floor: '1', active: true }
  ];
  const squeeze = planRooms_(ctxOf([sec('S-mid', 100)], RULES, onlyBig));
  check(squeeze.problems.length === 0 && roomsOf(squeeze, 'S-mid').indexOf('AUD50') >= 0,
    'ห้องอื่นไม่พอ → ตอนเล็กกว่าเกณฑ์ยังใช้ห้องใหญ่ได้', JSON.stringify(squeeze.problems));

  // ห้องใหญ่รับได้รอบละ 1 วิชา — สองตอนใหญ่เวลาเดียวกัน ตอนที่สองต้องไปที่อื่น
  const two = planRooms_(ctxOf([sec('S-a', 148), sec('S-b', 150)], RULES));
  const aRooms = roomsOf(two, 'S-a'), bRooms = roomsOf(two, 'S-b');
  check(!(aRooms.indexOf('AUD50') >= 0 && bRooms.indexOf('AUD50') >= 0),
    'ห้องใหญ่ไม่ถูกจองซ้อนเวลาให้สองตอน', aRooms.join('+') + ' / ' + bRooms.join('+'));

  // ตั้งห้องใหญ่หลายห้อง — เลือกห้องที่พอดีที่สุด ไม่ใช่ห้องแรกในรายการ
  const multi = planRooms_(ctxOf([sec('S-m', 55)],
    { bigRoomThreshold: 50, bigRoomCodes: ['AUD50', 'PSB1302'], quotaTiers: STAFF_QUOTA }));
  check(roomsOf(multi, 'S-m').join('+') === 'PSB1302',
    'ตอนใหญ่เลือกห้องใหญ่ที่พอดีที่สุด', roomsOf(multi, 'S-m').join('+'));
}

console.log(failed ? '\n✗ rules: ล้ม ' + failed + ' ข้อ' : '\n✓ rules: ผ่านทั้งหมด');
process.exit(failed ? 1 : 0);
