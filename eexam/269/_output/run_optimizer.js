/**
 * รันตัวจัดร่างจริง (Optimizer.js + Optimize.js) กับข้อมูลจริงที่เตรียมไว้ใน opt_input.json
 * ไม่แตะ Google Sheets ใด ๆ — เหมือน apiPreviewOptimizer แต่รันนอกระบบ (ตามคำขอ)
 *
 * ใช้เทคนิคเดียวกับ _tests/optimize.test.js: ดึงฟังก์ชันบริสุทธิ์จากไฟล์จริงมา eval
 */
const fs = require('fs'), path = require('path');
const REPO = '/Users/kinompungpound/eexam/269';
const R = f => fs.readFileSync(path.join(REPO, f), 'utf8');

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
code += grab(R('Schema.js'), ['const STAFF_QUOTA = ', 'function quotaFor_']);
code += 'globalThis.TIME_SLOTS=(function(){var o=[];for(var m=480;m<=1110;m+=30)' +
        "o.push(('0'+Math.floor(m/60)).slice(-2)+':'+('0'+(m%60)).slice(-2));return o;})();\n";
code += grab(R('Optimizer.js'), ['const OPT = {', 'function usableSeats_', 'function maxSeats_', 'function seatSqueeze_', 'function pickRooms_', 'function roomPos_', 'function roomOrder_', 'const BUILDING_LINKS_', 'const DOORS_PER_FLOOR_', 'function doorWalk_', 'function floorNum_', 'function walkCost_', 'function distinctRooms_',
  'function splitStudents_', 'function facultyRoomIndex_', 'function staffNeeded_',
  'function distributorsNeeded_', 'function distCanInvigilate_', 'function perPersonCap_',
  'function cellKey_', 'function spreadExcess_', 'function spreadScore_', 'function supplyShares_', 'function gapOf_', 'function attachGaps_',
  'function fairIndex_', 'function teamMedianRate_', 'function capFor_', 'function pickScore_',
  'function canTakeMoreToday_', 'function proposeOpenerRotation_', 'function mergeFacultySections_',
  'function addDays_']);
code += grab(R('Swap.js'), ['function periodOfStart_', 'function mins_', 'function timeOverlap_']);
code += grab(R('Rooms.js'), ['function slotsCovering_']);
code += grab(R('Optimize.js'), ['function roomFreeFor_', 'function planRooms_',
  'function planDistributors_', 'function isBlocked_', 'function assignDuties_',
  'function planOpeners_']);
code += 'function ymd_(v){return String(v).slice(0,10);}\n' +
        'function hm_(v){return String(v).slice(0,5);}\n' +
        'function weekdayOf_(d){var t=new Date(d+"T00:00:00Z");var w=t.getUTCDay();return w===0?7:w;}\n';
eval(code);

/* ── ห้องจริง 18 ห้อง 849 ที่นั่งใช้ได้ (ยืนยันแล้วว่าเป็นชุดเดียวกับที่ใช้จริงในระบบ) ──
 * PSB1301 ถูกงดใช้เฉพาะรอบนี้ตามคำขอ (active:false) — ยังอยู่ในชุด 18 ห้องเหมือนเดิม
 * แค่ตัดออกจากที่นั่งที่หาได้ ไม่ได้ลบออกจากผังห้องถาวร */
const SCENARIO = (process.argv[2] || '').trim().toUpperCase();
const SUF = SCENARIO ? '_' + SCENARIO : '';
const input = JSON.parse(fs.readFileSync(path.join(__dirname, 'opt_input' + SUF + '.json'), 'utf8'));

/* ชั้น + Sort_Key ของห้อง อ่านจากทะเบียนห้องจริง (_data/rooms.csv)
   เดิมฮาร์ดโค้ด floor:'1' ทุกห้อง ทำให้กติกา "ห้องที่แยกต้องเดินถึงกัน" ไม่มีผลเลย
   ห้องยืมของคณะเศรษฐศาสตร์ไม่อยู่ในทะเบียน → เดาชั้นจากรหัสห้อง (ECB.2301 = ชั้น 3) */
const REG = (function () {
  const lines = R('_data/rooms.csv').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const H = lines[0].split(','), m = {};
  lines.slice(1).forEach(l => { const c = l.split(','), o = {};
    H.forEach((h, i) => o[h] = c[i]); m[o.Room_Code] = o; });
  return m;
})();
function floorFor_(code) {
  if (REG[code] && REG[code].Floor) return String(REG[code].Floor);
  const m = String(code).match(/[.\-]?(\d)\d{2}$/);        // ECB.2301 -> 3 (เลขตัวที่สองจากท้าย 3 หลัก)
  if (m) return String(Number(String(code).match(/(\d)\d{2}$/)[1]));
  const s = String(code).match(/(\d)$/);                    // ECB-SEM2 -> ชั้น 2 (ตามหมายเหตุในอินพุต)
  return s ? s[1] : '';
}
const ROOMS = input.rooms.map(r => ({
  code: r.code, seats: r.seats, zone: r.zone || 'PS',
  building: r.building || '', floor: floorFor_(r.code),
  sortKey: (REG[r.code] && REG[r.code].Sort_Key) || '',
  borrowed: !!r.borrowed, ownerFaculty: r.owner_faculty || '',
  active: r.active !== false,
}));


const settings = input.settings;
const contacts = input.contacts;
const roster = {};
Object.keys(input.roster).forEach(k => { roster[k] = input.roster[k]; });

// อาจารย์คนเดียวกันสอบหลายวิชาพร้อมกัน + ห้องพอรวม -> รวมเป็นตอนเดียว (เหมือน optimizeContext_ จริง)
const roomsForMergeCheck = ROOMS.filter(r => r.active !== false);
const facMerge = mergeFacultySections_(input.sections, roomsForMergeCheck);
const sections = facMerge.sections;
Object.keys(facMerge.mergeMap).forEach(mergedKey => {
  const combined = [];
  facMerge.mergeMap[mergedKey].forEach(origKey => { (roster[origKey] || []).forEach(st => combined.push(st)); });
  if (combined.length) roster[mergedKey] = combined;
});
if (Object.keys(facMerge.mergeMap).length) {
  console.log('รวมตอนอาจารย์คนเดียวกัน ' + Object.keys(facMerge.mergeMap).length + ' กลุ่ม:');
  Object.keys(facMerge.mergeMap).forEach(k => console.log('  ' + k + ' <- ' + facMerge.mergeMap[k].join(', ')));
}

/* ── stacks: เหมือน buildStacks_() แต่ใช้ข้อมูลจริงที่เตรียมไว้แทนการอ่านชีต ──
 * ใช้ฟังก์ชันเดียวกันสร้างได้ทั้งสต๊อกภาพรวม และสต๊อกชั้นจ่ายข้อสอบ (แค่ป้อนข้อมูลคนละชุด) */
function buildStackSet_(peopleRaw, cellRows) {
  const people = peopleRaw.map(p => {
    const byWeekday = {}, byPeriod = {};
    Object.keys(p.byCell).forEach(k => {
      const [wd, per] = k.split('|');
      byWeekday[wd] = (byWeekday[wd] || 0) + p.byCell[k];
      byPeriod[per] = (byPeriod[per] || 0) + p.byCell[k];
    });
    return {
      email: p.email, byCell: p.byCell, byWeekday, byPeriod,
      total: p.total, weekend: p.weekend, rounds: p.rounds,
      weekendRatio: p.total ? p.weekend / p.total : 0,
      isNew: p.rounds < Number(OPT.NEWCOMER_GRACE_ROUNDS || 0),
    };
  });
  const shares = supplyShares_(cellRows);
  const teamRate = teamMedianRate_(people);
  people.forEach(p => attachGaps_(p, shares, teamRate));
  return { people, shares, teamRate };
}

const stacks = buildStackSet_(input.stack_people, input.stack_cell_rows);
const distStacks = buildStackSet_(input.dist_stack_people, input.dist_stack_cell_rows);

const ctx = {
  sections, rooms: ROOMS.filter(r => r.active !== false), slotMap: {}, settings, contacts, roster,
  roomLocks: input.room_locks || {},
  staffLocks: input.staff_locks || {},
  openerDistExceptions: input.opener_dist_exceptions || [],
  unavail: input.unavail || {},   // ธนภัทร+โศศิษฐา ไม่ว่างเสาร์-อาทิตย์รอบนี้ (เรียน ป.โท) — อื่นๆ ยังไม่มีใครกรอก
  stacks, distStacks,
};

console.log('── A) จัดห้อง ──');
const rp = planRooms_(ctx);
console.log('ตอนทั้งหมด(อินพุต) ' + sections.length + ' · จัดห้องได้ ' +
  new Set(rp.allocations.map(a => a.sectionKey)).size + ' ตอน · ใช้ห้องรวม ' + rp.allocations.length);
if (rp.problems.length) {
  console.log('ปัญหาจัดห้อง ' + rp.problems.length + ' เรื่อง:');
  rp.problems.forEach(p => console.log('  - ' + p.detail));
}

console.log('\n── B) กระจายข้อสอบ ──');
const slots = planDistributors_(rp.allocations);
const slotKeys = Object.keys(slots);
console.log('ช่วงสอบ ' + slotKeys.length + ' ช่วง');

console.log('\n── C) จ่ายเวรคุมสอบ ──');
const asg = assignDuties_(ctx, slots);
const invig = asg.duties.filter(d => d.role === 'คุมสอบ');
const dist = asg.duties.filter(d => d.role === 'จ่ายข้อสอบ');
const facD = asg.duties.filter(d => d.role === 'อาจารย์คุมวิชาตนเอง');
console.log('เวรทั้งหมด ' + asg.duties.length + ' ใบ · คุมสอบ ' + invig.length +
  ' · จ่ายข้อสอบ ' + dist.length + ' · อาจารย์คุมวิชาตนเอง ' + facD.length);
console.log('ต้องการคน ' + asg.totalNeed + ' คน-ช่วง · เพดานต่อคน ' + asg.baseCap);
if (asg.shortages.length) {
  console.log('ขาดคน ' + asg.shortages.length + ' เรื่อง:');
  asg.shortages.forEach(s => console.log('  - ' + s.detail));
}

console.log('\n── D) เปิดห้อง ──');
const openers = planOpeners_(ctx, slots);
console.log('วันสอบ ' + openers.length + ' วัน · หมุนเวียนคนเปิดห้อง');

/* เช็กด่วน: เกตุดาวต้องไม่มีเวรเลย */
const ketdaoDuties = asg.duties.filter(d => d.email === 'ketdao.l@cmu.ac.th');
console.log('\nเช็ก: เวรของเกตุดาว (ต้องเป็น 0) = ' + ketdaoDuties.length);

/* สรุปภาระต่อคน (ไม่รวมอาจารย์คุมวิชาตนเอง) */
const perPerson = {};
asg.duties.filter(d => d.role !== 'อาจารย์คุมวิชาตนเอง').forEach(d => {
  perPerson[d.email] = (perPerson[d.email] || 0) + 1;
});
const loads = Object.values(perPerson);
console.log('คนที่ได้เวร ' + loads.length + ' คน · น้อยสุด ' + (loads.length ? Math.min(...loads) : 0) +
  ' · มากสุด ' + (loads.length ? Math.max(...loads) : 0));

const output = {
  rooms: ROOMS,
  facultyMergeMap: facMerge.mergeMap,
  allocations: rp.allocations,
  roomProblems: rp.problems,
  slots: Object.keys(slots).map(k => ({
    key: k, date: slots[k].date, start: slots[k].start, end: slots[k].end, period: slots[k].period,
    distributorsNeeded: slots[k].distributorsNeeded,
    zones: slots[k].zoneList.map(z => ({ zone: z.zone, rooms: z.rooms.length, distributor: z.distributor })),
  })),
  duties: asg.duties,
  shortages: asg.shortages,
  baseCap: asg.baseCap,
  totalNeed: asg.totalNeed,
  openers,
  perPersonLoad: perPerson,
  summary: {
    sectionsInput: sections.length,
    sectionsRoomed: new Set(rp.allocations.map(a => a.sectionKey)).size,
    roomAllocations: rp.allocations.length,
    examSlots: slotKeys.length,
    dutiesTotal: asg.duties.length,
    dutiesInvig: invig.length,
    dutiesDist: dist.length,
    dutiesFacultyOwn: facD.length,
    ketdaoDuties: ketdaoDuties.length,
  },
};
fs.writeFileSync(path.join(__dirname, 'opt_output' + SUF + '.json'), JSON.stringify(output, null, 1));
console.log('\nwrote opt_output' + SUF + '.json');
