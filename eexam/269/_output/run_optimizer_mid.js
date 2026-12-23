/**
 * จัดเวรรอบกลางภาค 2/2569 ด้วยตัวจัดร่างจริง (Optimize.js + Optimizer.js)
 *
 * ต่างจาก run_optimizer.js: รอบนี้ "ไม่จัดห้องใหม่"
 * ผังห้องเป็นของผู้ดูแลอยู่แล้ว (opt_input_MID.json.allocations)
 * จึงข้าม planRooms_ ไปเลย แล้วรันตั้งแต่ขั้นกระจายข้อสอบเป็นต้นไป
 */
const fs = require('fs'), path = require('path');
// --replan-rooms = เปิดขั้น A ให้ตัวจัดร่างจัดห้องใหม่เองทั้งรอบ
// แทนที่จะรับผังห้องของผู้ดูแลมาใช้ตามเดิม
const REPLAN = process.argv.includes('--replan-rooms');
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
// ขั้น A ใช้ชุดฟังก์ชันจัดห้องเพิ่ม — ชุดเดียวกับที่ run_optimizer.js (รอบ 1) ใช้
const ROOM_FNS = REPLAN ? ['function usableSeats_', 'function maxSeats_',
  'function seatSqueeze_', 'function pickRooms_', 'function roomPos_', 'function roomOrder_',
  'const BUILDING_LINKS_', 'const DOORS_PER_FLOOR_', 'function doorWalk_', 'function floorNum_', 'function walkCost_',
  'function splitStudents_', 'function facultyRoomIndex_',
  'function mergeFacultySections_'] : [];
code += grab(R('Optimizer.js'), ROOM_FNS.concat(['const OPT = {', 'function staffNeeded_',
  'function distributorsNeeded_', 'function distCanInvigilate_', 'function distinctRooms_',
  'function perPersonCap_',
  'function cellKey_', 'function spreadExcess_', 'function spreadScore_', 'function supplyShares_',
  'function gapOf_', 'function attachGaps_', 'function fairIndex_', 'function teamMedianRate_',
  'function capFor_', 'function pickScore_', 'function canTakeMoreToday_',
  'function dutyBand_',
  'function proposeOpenerRotation_', 'function addDays_']));
code += grab(R('Swap.js'), ['function periodOfStart_', 'function mins_', 'function timeOverlap_']);
code += grab(R('Rooms.js'), ['function slotsCovering_']);
code += grab(R('Optimize.js'), (REPLAN ? ['function roomFreeFor_', 'function planRooms_'] : [])
  .concat(['function planDistributors_', 'function isBlocked_',
  'function assignDuties_', 'function planOpeners_',
  // สเต็ป E2/E3 ของ optimizer — ใช้ตัวเดียวกับที่แอพ GAS เรียก
  'function balanceWeekendPairs_', 'function balancePeriodMix_']));
code += 'function ymd_(v){return String(v).slice(0,10);}\n' +
        'function hm_(v){return String(v).slice(0,5);}\n' +
        'function weekdayOf_(d){var t=new Date(d+"T00:00:00Z");var w=t.getUTCDay();return w===0?7:w;}\n';
eval(code);

const input = JSON.parse(fs.readFileSync(path.join(__dirname, 'opt_input_MID.json'), 'utf8'));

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

const ctx = {
  sections: [], rooms: input.rooms, slotMap: {},
  settings: input.settings, contacts: input.contacts, roster: {},
  roomLocks: input.room_locks || {}, staffLocks: input.staff_locks || {},
  openerDistExceptions: input.opener_dist_exceptions || [],
  unavail: input.unavail || {},
  stacks: buildStackSet_(input.stack_people, input.stack_cell_rows),
  distStacks: buildStackSet_(input.dist_stack_people, input.dist_stack_cell_rows),
};

let allocations, roomProblems = [], mergeMap = {};
if (REPLAN) {
  console.log('── A) จัดห้องใหม่ทั้งรอบ ──');
  /* อาจารย์คนเดียวสอบหลายตอนพร้อมกัน -> รวมเป็นตอนเดียว กันขาดคนคุมห้องที่สอง
     ต้องทำก่อนจัดห้อง ด้วยกติกาเดียวกับแอพ ไม่ใช่เดาเอง */
  const fm = mergeFacultySections_(input.sections, input.rooms);
  mergeMap = fm.mergeMap;
  if (Object.keys(mergeMap).length) {
    console.log('รวมตอนอาจารย์คนเดียวกัน ' + Object.keys(mergeMap).length + ' กลุ่ม:');
    Object.keys(mergeMap).forEach(k => console.log('  ' + k + ' <- ' + mergeMap[k].join(', ')));
  }
  /* ที่นั่งที่คณะกันห้องให้เฉย ๆ (on-site ของวิชาออนไลน์) ไม่ผ่านการจัดห้อง
     planRooms_ บังคับให้ตอนที่ไม่ขอคนคุมอยู่ห้องเดียว เพราะปกติไม่มีใครดูห้องที่สอง
     แต่เคสนี้ผู้ดูแลเจาะจงเองว่าใช้สองห้องและอาจารย์ดูแลเอง จึงกันห้องไว้ตรง ๆ
     แล้วบอก planRooms_ ว่าห้องพวกนั้นไม่ว่างในช่วงนั้น ผ่าน slotMap ตามกลไกเดิม */
  const reserved = [];
  const skipKeys = new Set();
  (input.online_courses || []).forEach(oc => {
    const o = oc.onsite;
    if (!o || !(o.rooms || []).length) return;
    const idx = slotsCovering_(oc.start, oc.end);
    let left = Number(o.students || 0);
    o.rooms.forEach(code => {
      const r = input.rooms.find(x => x.code === code);
      if (!r) throw new Error('ที่นั่ง on-site: ไม่รู้จักห้อง ' + code);
      const bits = TIME_SLOTS.map((_, i) => idx.indexOf(i) >= 0 ? '0' : '1').join('');
      ctx.slotMap[code + '|' + oc.date] = { bits: bits };
      // แบ่งตามที่นั่งที่ "ใช้ได้จริง" คือหักที่เผื่อออกแล้ว
      // ถ้าแบ่งตามความจุเต็ม ห้องแรกจะกินที่เผื่อหมดแล้วขึ้นเป็นเกิน 100% ในหน้าเว็บ
      const take = Math.min(left, usableSeats_(r.seats));
      left -= take;
      if (take <= 0) return;
      reserved.push({
        sectionKey: oc.round_key || (input.meta.round + '|' + oc.code + '|' + o.sec + '|000'),
        course: oc.code, sec: o.sec, lab: '000',
        room: code, zone: r.zone, building: r.building,
        date: oc.date, start: oc.start, end: oc.end, period: oc.period,
        students: take, staffNeeded: 0, hasFaculty: false,
        facultyEmail: '', facultyName: '', merged: '', distHelp: '',
        window: idx, seats: [], hasRealIds: false, borrowed: false, isExtra: true,
        noDuty: true, noDist: true, seq: 1,
      });
    });
    if (left > 0) throw new Error('ที่นั่ง on-site: ห้องที่กันไว้ไม่พอ เหลือ ' + left + ' คน');
    skipKeys.add(oc.code + '|' + o.sec);
  });
  ctx.sections = fm.sections.filter(s =>
    !skipKeys.has(String(s.Course_Code) + '|' + String(s.Sec)));
  const rp = planRooms_(ctx);
  allocations = rp.allocations.concat(reserved);
  roomProblems = rp.problems || [];
  if (reserved.length) {
    console.log('กันห้องให้ที่นั่ง on-site ' + reserved.length + ' ห้อง: ' +
      reserved.map(a => a.room + ' ' + a.students + ' คน').join(' · '));
  }
  console.log('ตอนทั้งหมด ' + fm.sections.length + ' · จัดห้องได้ ' +
    new Set(allocations.map(a => a.sectionKey)).size + ' ตอน · ใช้ห้องรวม ' + allocations.length);
  if (roomProblems.length) {
    console.log('ปัญหาจัดห้อง ' + roomProblems.length + ' เรื่อง:');
    roomProblems.forEach(x => console.log('  - ' + x.detail));
  }
  /* ที่นั่งที่คณะกันห้องให้เฉย ๆ ไม่ต้องจัดคนคุมและคนจ่ายข้อสอบ
     ผังของผู้ดูแลมีธงนี้มาให้ แต่พอจัดห้องเองต้องตีกลับจากกติกาของวิชาออนไลน์ */
  const noDutySecs = new Set();
  (input.online_courses || []).forEach(oc => {
    const o = oc.onsite;
    if (o) noDutySecs.add(oc.code + '|' + o.sec);
  });
  allocations.forEach(a => {
    if (noDutySecs.has(a.course + '|' + a.sec)) {
      a.noDuty = true; a.noDist = true; a.staffNeeded = 0;
    }
  });
  const walk = [];
  const byKey = {};
  allocations.forEach(a => { (byKey[a.sectionKey] = byKey[a.sectionKey] || []).push(a); });
  Object.keys(byKey).forEach(k => {
    const g = byKey[k];
    if (g.length < 2) return;
    const fl = g.map(a => (input.rooms.find(r => r.code === a.room) || {}).floor);
    walk.push('  ' + g[0].course + '/' + g[0].sec + ' ' + g[0].date + ' ' + g[0].start +
      ' -> ' + g.map((a, i) => a.room + '(ช.' + fl[i] + ')').join(' + '));
  });
  if (walk.length) { console.log('ตอนที่แยกห้อง ' + walk.length + ' ตอน:'); walk.forEach(x => console.log(x)); }
} else {
  /* ผังห้องของผู้ดูแล — เติมเฉพาะช่องที่ planRooms_ เคยเติมให้ แล้วส่งต่อตามเดิม */
  allocations = input.allocations.map(a => Object.assign({}, a, {
    window: slotsCovering_(a.start, a.end),
    seats: [], hasRealIds: false, borrowed: false, isExtra: false,
    // noDuty = แถวที่คณะกันห้องให้เฉย ๆ ไม่จัดคนคุม (เช่น ที่นั่ง on-site ของวิชาออนไลน์)
    // ต้องรับค่าจากอินพุต ไม่ใช่ตั้ง false ตายตัว ไม่งั้น staffNeeded จะถูกคิดใหม่
    noDuty: !!a.noDuty, noDist: !!a.noDist, seq: 1,
  }));
  console.log('── A) ผังห้อง (ของผู้ดูแล ไม่จัดใหม่) ──');
  console.log('ห้อง-ตอน ' + allocations.length + ' · ห้องที่ใช้ ' +
    new Set(allocations.map(a => a.room)).size + ' · อาจารย์คุมเอง ' +
    allocations.filter(a => a.hasFaculty).length);
}

console.log('\n── B) กระจายข้อสอบ ──');
const slots = planDistributors_(allocations);
console.log('ช่วงสอบ ' + Object.keys(slots).length + ' ช่วง · ต้องการคนจ่าย ' +
  Object.values(slots).reduce((s, x) => s + x.distributorsNeeded, 0) + ' คน-ช่วง');

console.log('\n── C) จ่ายเวรคุมสอบ ──');
const asg = assignDuties_(ctx, slots);
const invig = asg.duties.filter(d => d.role === 'คุมสอบ');
const dist = asg.duties.filter(d => d.role === 'จ่ายข้อสอบ');
const facD = asg.duties.filter(d => d.role === 'อาจารย์คุมวิชาตนเอง');
console.log('เวรพนักงาน ' + (invig.length + dist.length) + ' ใบ · คุมสอบ ' + invig.length +
  ' · จ่ายข้อสอบ ' + dist.length + ' · อาจารย์คุมวิชาตนเอง ' + facD.length);
console.log('ต้องการคน ' + asg.totalNeed + ' คน-ช่วง · เพดานต่อคน ' + asg.baseCap);
if (asg.shortages.length) {
  console.log('ขาดคน/ปัญหา ' + asg.shortages.length + ' เรื่อง:');
  asg.shortages.forEach(s => console.log('  - ' + s.detail));
}

console.log('\n── D) เปิดห้อง ──');
const openers = planOpeners_(ctx, slots);
console.log('วันสอบ ' + openers.length + ' วัน');

/* ══════════════════════════════════════════════════════════════
   E) เกลี่ยให้ทุกคนอยู่ในช่วงเฉลี่ย
   เวรทั้งหมด ÷ จำนวนคน = ค่าเฉลี่ย → ปัดเป็นค่ากลาง → ช่วงที่ยอมรับคือ ค่ากลาง ± 1
   ใครต่ำกว่าพื้น ให้ย้ายเวรจากคนที่สูงกว่าพื้นมาให้ โดยไม่ฝ่ากฎแข็งข้อใดเลย
   เลือกคู่ย้ายที่ "ผู้รับยังไม่เคยได้ช่องวัน×ช่วงนั้น" มากที่สุด
   เวรเปิดห้องไม่ย้าย เพราะหมุนเวียนกันเองตามกติกาคนเปิดห้อง
   ══════════════════════════════════════════════════════════════ */
function rebalance_(ctx, duties, openers) {
  const movable = duties.filter(d => d.role === 'คุมสอบ' || d.role === 'จ่ายข้อสอบ');
  const openLoad = {}, openDay = {};
  openers.forEach(o => (o.emails || (o.email ? [o.email] : [])).filter(Boolean)
    .forEach(e => { openLoad[e] = (openLoad[e] || 0) + 1; openDay[e + '|' + o.date] = true; }));
  const pool = ctx.stacks.people.filter(p => ctx.settings[p.email] &&
    String((ctx.contacts[p.email] || {}).Type || 'support') !== 'faculty');
  const total = movable.length + Object.values(openLoad).reduce((a, b) => a + b, 0);
  const heads = pool.length;
  /* ช่วงที่ครอบ: ไม่ใช่ "ทุกคนเท่ากัน" แต่เป็น "ไม่มีใครได้มากหรือน้อยเกินไป"
     กติกาอยู่ที่ dutyBand_ ใน Optimizer.js ที่เดียว — หาค่ากลางก่อน แล้วกางปีกข้างละ 1
     อย่าเขียนสูตรซ้ำที่นี่ ไม่งั้นมาตรฐานจะแตกเป็นสองชุดโดยไม่มีใครรู้ */
  const band = dutyBand_(total, heads);
  const floor = band.floor, ceil = band.ceil;
  console.log('เวรรวม ' + total + ' ใบ · คน ' + heads + ' · เฉลี่ย ' +
    band.avg.toFixed(2) + ' · ค่ากลาง ' + band.mid +
    ' → ช่วงที่ครอบ ' + floor + '–' + ceil + ' ใบ');

  const load = {}, dayOf = {};
  pool.forEach(p => { load[p.email] = openLoad[p.email] || 0; });
  Object.keys(openDay).forEach(k => { dayOf[k] = true; });
  movable.forEach(d => { load[d.email] = (load[d.email] || 0) + 1;
                         dayOf[d.email + '|' + d.date] = true; });

  const st = {}; pool.forEach(p => { st[p.email] = p; });

  /* ⭐ ใบจ่ายข้อสอบมีไม้บรรทัดของตัวเอง — สแตคเฉพาะกลุ่มจ่ายข้อสอบ
     ขั้นเกลี่ยนี้มองแต่ "เวรรวม" ถ้าปล่อยไว้มันจะดึงใบจ่ายจากคนที่ตามหลัง
     ในกลุ่มจ่ายข้อสอบไปให้คนอื่น เพื่อแก้ยอดรวม แล้วความเป็นธรรมของกลุ่มพังเงียบ ๆ
     รอบ 2/2569 เจอมาแล้ว: พอขยับพื้นเวรรวมขึ้น วชิรวิทย์เหลือใบจ่าย 1 ใบ
     ทั้งที่เป็นคนที่ตามหลังที่สุดในกลุ่ม และเพิ่งกันคิวไว้ให้เขาเมื่อรอบก่อน
     กติกา: ห้ามดึงใบจ่ายข้อสอบออกจากคนที่สะสมของกลุ่มยังต่ำกว่าค่ากลางของกลุ่ม */
  const distSt = {};
  (ctx.distStacks && ctx.distStacks.people || []).forEach(p => { distSt[p.email] = p.total || 0; });
  const distPool = pool.map(p => p.email).filter(e =>
    String((ctx.settings[e] || {}).Distributor_Pool || '').toUpperCase() === 'TRUE');
  const distLoad = {};
  distPool.forEach(e => { distLoad[e] = distSt[e] || 0; });
  movable.forEach(d => {
    if (d.role === 'จ่ายข้อสอบ' && distLoad[d.email] !== undefined) distLoad[d.email] += 1;
  });
  const distMid = (function () {
    const v = distPool.map(e => distLoad[e]).sort((a, b) => a - b);
    if (!v.length) return 0;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  })();
  // ผู้ให้รายนี้ยกใบจ่ายข้อสอบไม่ได้ เพราะยังตามหลังค่ากลางของกลุ่มอยู่
  const distLocked = (d, from) =>
    d.role === 'จ่ายข้อสอบ' && distLoad[from] !== undefined && distLoad[from] <= distMid;
  const distMove = (from, to) => {
    if (distLoad[from] !== undefined) distLoad[from] -= 1;
    if (distLoad[to] !== undefined) distLoad[to] += 1;
  };
  const cellOf = d => weekdayOf_(d.date) + '|' + d.period;
  // จำนวนครั้งที่คนนี้เคยได้ช่องนี้ = สแตคสะสม + ที่เพิ่งได้ในรอบนี้
  const roundCell = {};
  movable.forEach(d => { const k = d.email + '|' + cellOf(d);
                         roundCell[k] = (roundCell[k] || 0) + 1; });
  const seen = (email, cell) =>
    ((st[email] && st[email].byCell[cell]) || 0) + (roundCell[email + '|' + cell] || 0);
  const weekendDays = email => {
    const s = new Set();
    movable.forEach(d => { if (d.email === email && weekdayOf_(d.date) >= 6) s.add(d.date); });
    Object.keys(openDay).forEach(k => { const [e, dt] = k.split('|');
      if (e === email && weekdayOf_(dt) >= 6) s.add(dt); });
    return s;
  };
  const canTake = (email, d) => {
    const stg = ctx.settings[email]; if (!stg) return false;
    if (String(stg.Active).toUpperCase() === 'FALSE') return false;
    if (d.role === 'คุมสอบ' && String(stg.Invig_Eligible).toUpperCase() !== 'TRUE') return false;
    if (d.role === 'จ่ายข้อสอบ' && String(stg.Distributor_Pool).toUpperCase() !== 'TRUE') return false;
    // คนเปิดห้องรับเวรอื่นไม่ได้ (ยกเว้นที่ผู้ดูแลอนุมัติเป็นราย ๆ ซึ่งรอบนี้ไม่มี)
    if (String(stg.Opener_Rotation).toUpperCase() === 'TRUE') return false;
    if (isBlocked_(ctx, email, d.date, d.period)) return false;
    if (dayOf[email + '|' + d.date]) return false;            // วันละ 1 เวร
    if (weekdayOf_(d.date) >= 6) {                            // ห้ามได้ทั้งเสาร์และอาทิตย์
      const w = weekendDays(email); w.add(d.date);
      if (w.size >= 2) return false;
    }
    return true;
  };

  let moved = 0;
  for (let guard = 0; guard < 200; guard++) {
    const short = pool.map(p => p.email).filter(e => load[e] < floor)
      .sort((a, b) => load[a] - load[b]);
    if (!short.length) break;
    let best = null;
    short.forEach(to => {
      movable.forEach(d => {
        if (load[d.email] <= floor) return;            // ผู้ให้ต้องไม่ตกต่ำกว่าพื้นเอง
        if (distLocked(d, d.email)) return;            // ห้ามดึงใบจ่ายจากคนที่ตามหลังในกลุ่ม
        if (!canTake(to, d)) return;
        const c = cellOf(d);
        // ยิ่งผู้รับไม่เคยได้ช่องนี้ และผู้ให้ได้ช่องนี้บ่อย ยิ่งคุ้มที่จะย้าย
        const score = (seen(d.email, c) - seen(to, c)) * 10 + (load[d.email] - load[to]);
        if (!best || score > best.score) best = { d, to, from: d.email, c, score };
      });
    });
    if (!best) {
      /* ย้ายตรง ๆ ไม่ได้แล้ว — วันที่เขาว่างอยู่ มีแต่คนที่อยู่พอดีพื้น
         จึงต่อเป็นลูกโซ่: คนนั้นยกเวรวันนั้นให้ แล้วไปรับเวรของคนที่สูงกว่าพื้นในวันอื่นแทน */
      let chain = null;
      short.forEach(to => {
        movable.forEach(d1 => {
          if (load[d1.email] < floor || !canTake(to, d1)) return;
          const mid = d1.email;
          movable.forEach(d2 => {
            if (d2 === d1 || load[d2.email] <= floor) return;
            if (distLocked(d2, d2.email)) return;
            if (d2.date === d1.date) return;             // ต้องเป็นคนละวัน ไม่งั้นไม่ได้อะไรเพิ่ม
            if (d2.email === mid || d2.email === to) return;
            const held = dayOf[mid + '|' + d1.date];
            delete dayOf[mid + '|' + d1.date];           // สมมติว่าเขายกใบนั้นไปแล้ว
            const ok = canTake(mid, d2);
            if (held) dayOf[mid + '|' + d1.date] = true;
            if (!ok) return;
            const sc = (seen(mid, cellOf(d1)) - seen(to, cellOf(d1))) * 10 +
                       (seen(d2.email, cellOf(d2)) - seen(mid, cellOf(d2))) * 10 +
                       (load[d2.email] - load[to]);
            if (!chain || sc > chain.score) chain = { d1, d2, to, mid, score: sc };
          });
        });
      });
      if (!chain) break;
      const a = chain, c1 = cellOf(a.d1), c2 = cellOf(a.d2), giver = a.d2.email;
      roundCell[a.mid + '|' + c1]--; roundCell[a.to + '|' + c1] = (roundCell[a.to + '|' + c1] || 0) + 1;
      roundCell[giver + '|' + c2]--; roundCell[a.mid + '|' + c2] = (roundCell[a.mid + '|' + c2] || 0) + 1;
      delete dayOf[a.mid + '|' + a.d1.date]; dayOf[a.to + '|' + a.d1.date] = true;
      delete dayOf[giver + '|' + a.d2.date]; dayOf[a.mid + '|' + a.d2.date] = true;
      load[a.to]++; load[giver]--;
      a.d1.email = a.to; a.d2.email = a.mid;
      moved += 2;
      continue;
    }
    roundCell[best.from + '|' + best.c]--;
    roundCell[best.to + '|' + best.c] = (roundCell[best.to + '|' + best.c] || 0) + 1;
    delete dayOf[best.from + '|' + best.d.date];
    dayOf[best.to + '|' + best.d.date] = true;
    load[best.from]--; load[best.to]++;
    best.d.email = best.to;
    moved++;
  }
  /* ── ทำให้ความต่างภายในช่วง "อธิบายได้" ──
     ถ้า A สแตคสะสมหนากว่า B อยู่มาก แต่รอบนี้ A ยังได้มากกว่า B อีก แบบนั้นค้านสายตา
     ย้ายเวรจาก A ไป B ได้เมื่อไม่ฝ่ากฎ และทั้งคู่ยังอยู่ในช่วง */
  const stackOf = e => (st[e] ? st[e].total : 0);
  const GAP = 2;                       // ต่างกันน้อยกว่านี้ถือว่าพอ ๆ กัน ไม่ต้องขยับ
  let fixed = 0;
  for (let guard = 0; guard < 200; guard++) {
    let best = null;
    movable.forEach(d => {
      const from = d.email;
      if (load[from] - 1 < floor) return;
      if (distLocked(d, from)) return;
      pool.forEach(p => {
        const to = p.email;
        if (to === from || load[to] + 1 > ceil) return;
        if (load[to] >= load[from]) return;                 // ต้องเป็นคนที่ได้น้อยกว่า
        if (stackOf(from) - stackOf(to) < GAP) return;      // และสแตคหนากว่าอย่างมีนัย
        if (!canTake(to, d)) return;
        const c = cellOf(d);
        const sc = (stackOf(from) - stackOf(to)) * 4 +
                   (seen(from, c) - seen(to, c)) * 10 + (load[from] - load[to]);
        if (!best || sc > best.sc) best = { d, to, from, c, sc };
      });
    });
    if (!best) break;
    roundCell[best.from + '|' + best.c]--;
    roundCell[best.to + '|' + best.c] = (roundCell[best.to + '|' + best.c] || 0) + 1;
    delete dayOf[best.from + '|' + best.d.date];
    dayOf[best.to + '|' + best.d.date] = true;
    load[best.from]--; load[best.to]++;
    best.d.email = best.to;
    fixed++;
  }
  if (fixed) console.log('ปรับให้ความต่างอิงสแตคสะสม ' + fixed + ' ใบ');

  const left = pool.map(p => p.email).filter(e => load[e] < floor);
  console.log('เกลี่ยเวร ' + moved + ' ใบ' +
    (left.length ? ' · ยังต่ำกว่าพื้น ' + left.length + ' คน: ' +
      left.map(e => e + ' (' + load[e] + ')').join(', ') : ' · ทุกคนอยู่ในช่วงแล้ว'));
  const v = pool.map(p => load[p.email]);
  console.log('ภาระต่อคน ' + Math.min(...v) + '–' + Math.max(...v) + ' ใบ');
  return load;
}
const loadAfter = rebalance_(ctx, asg.duties, openers);

/* สองสเต็ปนี้อยู่ใน Optimize.js (สเต็ป E2/E3 ของ optimizer จริง) ดึงมาใช้ร่วมกัน */
balanceWeekendPairs_(ctx, asg.duties, openers);
balancePeriodMix_(ctx, asg.duties, openers, allocations);


const perPerson = {};
asg.duties.filter(d => d.role !== 'อาจารย์คุมวิชาตนเอง').forEach(d => {
  perPerson[d.email] = (perPerson[d.email] || 0) + 1;
});
const loads = Object.values(perPerson);
console.log('\nคนที่ได้เวร ' + loads.length + ' คน · น้อยสุด ' + Math.min(...loads) +
  ' · มากสุด ' + Math.max(...loads));

/* เช็กกฎแข็ง: ต้องไม่มีใครได้เวรในวันที่แจ้งไม่ว่าง (รวมวันสอบอังกฤษ) */
let bad = 0;
asg.duties.forEach(d => { if (ctx.unavail[d.email + '|' + d.date]) { bad++;
  console.log('  ⚠️ ฝ่าวันไม่ว่าง: ' + d.email + ' ' + d.date); } });
openers.forEach(o => (o.emails || [o.email]).filter(Boolean).forEach(e => {
  if (ctx.unavail[e + '|' + o.date]) { bad++; console.log('  ⚠️ เปิดห้องวันไม่ว่าง: ' + e + ' ' + o.date); }
}));
console.log('เช็กวันไม่ว่าง: ฝ่า ' + bad + ' ใบ (ต้องเป็น 0)');

fs.writeFileSync(path.join(__dirname, 'opt_output_MID.json'), JSON.stringify({
  // ธงบอกปลายทางว่าผังห้องในแฟ้มนี้ "ตัวจัดร่างเลือกเอง" ไม่ใช่ผังของผู้ดูแล
  // build_web_mid.py ใช้ธงนี้ตัดสินว่าจะเอาห้องจากที่ไหน ถ้าไม่มีธงจะทำงานแบบเดิมทุกอย่าง
  meta: Object.assign({}, input.meta, {
    replanned_rooms: REPLAN,
    room_plan_source: REPLAN
      ? 'planRooms_ (ตัวจัดร่างจัดห้องเอง คิดระยะเดินและที่นั่งเผื่อพร้อมการเกลี่ยเวร)'
      : (input.meta || {}).room_plan_source,
  }),
  online_courses: input.online_courses || [],
  allocations, duties: asg.duties, shortages: asg.shortages,
  baseCap: asg.baseCap, totalNeed: asg.totalNeed, openers, perPersonLoad: perPerson,
  slots: Object.keys(slots).map(k => ({ key: k, date: slots[k].date, start: slots[k].start,
    end: slots[k].end, period: slots[k].period,
    distributorsNeeded: slots[k].distributorsNeeded })),
}, null, 1));
console.log('\nwrote opt_output_MID.json');
