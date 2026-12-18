/**
 * ทดสอบกฎความเป็นธรรมของ optimizer — รันด้วย: node _tests/fairness.test.js
 * ดึงเฉพาะฟังก์ชันบริสุทธิ์จาก Optimizer.js มารัน ไม่ต้องมี Google Sheets
 *
 * ตรวจ 4 เรื่องที่เจ้าของระบบสั่งไว้
 *   1. ต้องดู "วันในสัปดาห์ × ช่วงเวลา พร้อมกัน" ไม่ใช่แยกแกน
 *   2. ต้อง normalize เพราะ 21 ช่องมีงานไม่เท่ากัน — เทียบจำนวนดิบไม่ได้
 *   3. ต้องดูภาพรวมด้วย ไม่ใช่ดูแต่รายช่อง
 *   4. คนใหม่ต้องไม่ถูกเทงานทั้งรอบ เพราะ stack เริ่มที่ศูนย์
 */
const fs = require('fs'), path = require('path');
let src = fs.readFileSync(path.join(__dirname, '..', 'Optimizer.js'), 'utf8');
const keep = ['const OPT = {', 'function cellKey_', 'function supplyShares_', 'function gapOf_',
              'function attachGaps_', 'function fairIndex_', 'function teamMedianRate_',
              'function capFor_', 'function spreadExcess_', 'function spreadScore_', 'function pickScore_', 'function perPersonCap_'];
let out = '';
for (const k of keep) {
  let i = src.indexOf(k);
  if (i < 0) { console.log('MISSING ' + k); process.exit(1); }
  let d = 0, j = src.indexOf('{', i);
  do { if (src[j] === '{') d++; else if (src[j] === '}') d--; j++; } while (d > 0 && j < src.length);
  out += src.slice(i, j).replace(/^const OPT = /, 'globalThis.OPT = ') + (k.startsWith('const') ? ';' : '') + '\n';
}
eval(out);
const GRACE = OPT.NEWCOMER_GRACE_ROUNDS;
let failed = 0;
const check = (ok, msg) => { console.log((ok ? '  ✅ ' : '  ❌ ') + msg); if (!ok) failed++; };

/* ── สัดส่วนงานจริงของคณะ: มีงานแค่ 8 ช่องจาก 21 และหนักไม่เท่ากัน ── */
const SUPPLY = [
  { weekday: 7, period: 'P1', count: 11 }, { weekday: 3, period: 'P2', count: 10 },
  { weekday: 7, period: 'P3', count: 8 },  { weekday: 1, period: 'P3', count: 7 },
  { weekday: 4, period: 'P2', count: 6 },  { weekday: 1, period: 'P1', count: 5 },
  { weekday: 6, period: 'P3', count: 4 },  { weekday: 6, period: 'P2', count: 1 },
];
const shares = supplyShares_(SUPPLY);
console.log('\n── สัดส่วนงานจริง ──');
console.log('  มีงาน ' + shares.activeCells + ' ช่องจาก 21 · รวม ' + shares.total + ' ใบ');
console.log('  อาทิตย์-เช้า ' + (shares.cell['7|P1'] * 100).toFixed(1) + '%' +
            ' · เสาร์-บ่าย ' + (shares.cell['6|P2'] * 100).toFixed(1) + '%');

const mk = (name, rounds, total, byCell) => {
  const p = { name, rounds, total, byCell, byWeekday: {}, byPeriod: {}, weekend: 0 };
  for (const k in byCell) {
    const [w, per] = k.split('|');
    p.byWeekday[w] = (p.byWeekday[w] || 0) + byCell[k];
    p.byPeriod[per] = (p.byPeriod[per] || 0) + byCell[k];
    if (Number(w) >= 6) p.weekend += byCell[k];
  }
  p.weekendRatio = total ? p.weekend / total : 0;
  return p;
};

/* ── 1+2) normalize: ได้ช่องที่หายาก 1 ครั้ง = กินไปแล้วทั้งช่อง ── */
console.log('\n── ทดสอบ 1+2: 21 ช่องมีงานไม่เท่ากัน ต้อง normalize ──');
const teamRate = 4;
// A ได้ เสาร์-บ่าย 1 ครั้ง (ช่องนั้นมีงานแค่ 1 ใบทั้งรอบ = เขากินไปหมดแล้ว)
// B ได้ อาทิตย์-เช้า 3 ครั้ง (ช่องนั้นมีงาน 11 ใบ = เขากินไปแค่ส่วนหนึ่ง)
// ยอดรวม B มากกว่า A แต่ถ้าถามว่า "ใครควรได้ เสาร์-บ่าย ใบถัดไป" ต้องเป็น B
const A = attachGaps_(mk('A', 6, 12, { '6|P2': 1, '7|P1': 2, '3|P2': 2, '7|P3': 2,
                                       '1|P3': 2, '4|P2': 1, '1|P1': 1, '6|P3': 1 }), shares, teamRate);
const B = attachGaps_(mk('B', 6, 14, { '7|P1': 3, '3|P2': 3, '7|P3': 2,
                                       '1|P3': 2, '4|P2': 2, '1|P1': 1, '6|P3': 1 }), shares, teamRate);
const ctxSat = { weekday: 6, period: 'P2', teamRate };
console.log('  ทั้งคู่กระจายงานตามสัดส่วนเหมือนกัน ต่างแค่ เสาร์-บ่าย และยอดรวม');
console.log('  A ยอดรวม 12 · ได้ เสาร์-บ่าย ไปแล้ว 1 (ช่องนี้มีงานทั้งรอบแค่ 1 ใบ = กินหมดช่อง)');
console.log('  B ยอดรวม 14 · ไม่เคยได้ เสาร์-บ่าย เลย');
console.log('  ส่วนต่างช่อง เสาร์-บ่าย   A = ' + A.gapCell['6|P2'].toFixed(2) +
            '  B = ' + B.gapCell['6|P2'].toFixed(2));
console.log('  ส่วนต่างภาพรวม          A = ' + A.gapTotal.toFixed(2) +
            '  B = ' + B.gapTotal.toFixed(2) + '  (A ได้เปรียบแกนนี้)');
console.log('  คะแนนรวม                A = ' + pickScore_(A, ctxSat).toFixed(1) +
            '  B = ' + pickScore_(B, ctxSat).toFixed(1));
check(pickScore_(B, ctxSat) < pickScore_(A, ctxSat),
      'B ได้ เสาร์-บ่าย ก่อน ทั้งที่ยอดรวมสูงกว่า — normalize ทำงาน');

/* ── 3) ภาพรวมต้องยังมีผล ── */
console.log('\n── ทดสอบ 3: ภาพรวมต้องยังมีผล ไม่ใช่ดูแต่รายช่อง ──');
// ทั้งคู่ไม่เคยได้ พุธ-บ่าย เหมือนกัน · ที่ต่างคือปริมาณงานรวม
const C = attachGaps_(mk('C', 6, 30, { '7|P1': 11, '1|P3': 10, '6|P3': 9 }), shares, teamRate);
const D = attachGaps_(mk('D', 6, 10, { '7|P1': 4, '1|P3': 3, '6|P3': 3 }), shares, teamRate);
const ctxAny = { weekday: 3, period: 'P2', teamRate };
console.log('  C และ D ไม่เคยได้ พุธ-บ่าย ทั้งคู่ · แต่ C ยอดรวม 30, D ยอดรวม 10');
console.log('  ส่วนต่างช่อง พุธ-บ่าย  C = ' + C.gapCell['3|P2'].toFixed(2) +
            '  D = ' + D.gapCell['3|P2'].toFixed(2) + '  (เท่ากัน เพราะไม้บรรทัดไม่อิงยอดตัวเอง)');
console.log('  ส่วนต่างภาพรวม        C = ' + C.gapTotal.toFixed(2) +
            '  D = ' + D.gapTotal.toFixed(2));
check(pickScore_(D, ctxAny) < pickScore_(C, ctxAny), 'D ได้ก่อน — ภาพรวมยังตัดสินได้');

/* ── 4) คนใหม่ ── */
console.log('\n── ทดสอบ 4: คนใหม่ต้องไม่ถูกเทงาน และไม่ถูกเว้น ──');
const team = [];
for (let i = 0; i < 7; i++) {
  const byCell = {}; let left = 16 + i * 2;
  SUPPLY.forEach(s => { const n = Math.round(left * s.count / shares.total); byCell[cellKey_(s.weekday, s.period)] = n; });
  team.push(mk('คนเก่า' + (i + 1), 6, 16 + i * 2, byCell));
}
team.push(mk('คนใหม่', 0, 0, {}));
const rate = teamMedianRate_(team);
team.forEach(p => attachGaps_(p, shares, rate));
console.log('  อัตราต่อรอบ ค่ากลางทีม = ' + rate.toFixed(2));
team.forEach(p => console.log('    ' + p.name.padEnd(9) + ' ยอดดิบ ' + String(p.total).padStart(3) +
  ' | รอบ ' + p.rounds + ' | ส่วนต่างภาพรวม ' + p.gapTotal.toFixed(1).padStart(5) +
  ' | ความเบ้ ' + p.skew.toFixed(2)));

const slots = [];
SUPPLY.forEach(s => { for (let i = 0; i < s.count; i++) slots.push({ weekday: s.weekday, period: s.period }); });
const baseCap = perPersonCap_(slots.length, team.length);
const got = {}; team.forEach(p => got[p.name] = 0);
const live = team.map(p => JSON.parse(JSON.stringify(p)));

slots.forEach(ctx => {
  ctx.teamRate = rate;
  const avail = live.filter(p => got[p.name] < capFor_(p, baseCap));
  if (!avail.length) return;
  avail.sort((a, b) => pickScore_(a, ctx) - pickScore_(b, ctx));
  const w = avail[0];
  got[w.name]++;
  const k = cellKey_(ctx.weekday, ctx.period);
  w.byCell[k] = (w.byCell[k] || 0) + 1;
  w.byWeekday[ctx.weekday] = (w.byWeekday[ctx.weekday] || 0) + 1;
  w.byPeriod[ctx.period] = (w.byPeriod[ctx.period] || 0) + 1;
  w.total++;
  attachGaps_(w, shares, rate);
});

console.log('\n  จ่ายเวร ' + slots.length + ' ใบ / คน ' + team.length + ' · เพดานพื้นฐาน ' + baseCap);
team.forEach(p => console.log('    ' + p.name.padEnd(9) + ' ได้ ' + String(got[p.name]).padStart(2) +
  ' ใบ (เพดาน ' + capFor_(p, baseCap) + ')' + (p.rounds < GRACE ? '  ← คนใหม่' : '')));

/* ── คนใหม่ไม่มีเพดานพิเศษแล้ว — ต้องได้เพดานเท่ากับคนเก่า ── */
console.log('\n── ทดสอบ: คนใหม่ใช้เพดานเดียวกับทุกคน ──');
const newbies = team.filter(p => p.rounds < GRACE);
const oldHands = team.filter(p => p.rounds >= GRACE);
check(newbies.every(n => oldHands.every(o => capFor_(n, baseCap) === capFor_(o, baseCap))),
      'เพดานของคนใหม่เท่ากับคนเก่า (ไม่ล็อกว่าคนใหม่ต้องได้เท่าไหร่)');
const OKR = OPT.NEWCOMER_OK_RANGE;
newbies.forEach(p => console.log('    ' + p.name.padEnd(9) + ' ได้ ' + got[p.name] +
  ' ใบ · ช่วงอ้างอิง ' + OKR.min + '-' + OKR.max +
  (got[p.name] >= OKR.min && got[p.name] <= OKR.max ? ' (อยู่ในช่วง)' : ' (นอกช่วง — ไม่ถือว่าผิด)')));
/* ── 5) ต้องลู่เข้าหากัน ไม่ใช่กระจายเท่ากันในรอบเดียว ──
   การที่คนหนึ่งได้ 8 อีกคนได้ 2 ในรอบเดียว ไม่ใช่ความไม่เป็นธรรม
   แต่คือระบบกำลังแก้ความเหลื่อมล้ำที่สะสมมาจากรอบก่อน ๆ
   สิ่งที่ต้องพิสูจน์คือ "หลังจบรอบนี้ ทุกคนต้องห่างจากไม้บรรทัดน้อยลงกว่าเดิม" */
console.log('\n── ทดสอบ 5: ความเหลื่อมล้ำต้องลู่เข้าหากัน ──');
const gapBefore = team.map(p => p.gapTotal);
const gapAfter = team.map(p => (p.total + got[p.name]) - rate * (p.rounds + 1));
const rng = a => Math.max(...a) - Math.min(...a);
console.log('  ช่วงห่างจากไม้บรรทัด  ก่อนรอบนี้ ' + rng(gapBefore).toFixed(1) +
            ' ใบ → หลังรอบนี้ ' + rng(gapAfter).toFixed(1) + ' ใบ');
team.forEach((p, i) => console.log('    ' + p.name.padEnd(9) +
  gapBefore[i].toFixed(1).padStart(6) + ' → ' + gapAfter[i].toFixed(1).padStart(6)));
check(rng(gapAfter) < rng(gapBefore), 'ความเหลื่อมล้ำแคบลงหลังจ่ายเวรรอบนี้');
const newbie = got['คนใหม่'];
const olds = team.filter(p => p.rounds > 0).map(p => got[p.name]);
check(newbie <= Math.max(...olds), 'คนใหม่ไม่ถูกเทงาน (ได้ ' + newbie + ' · คนเก่ามากสุด ' + Math.max(...olds) + ')');
check(newbie >= Math.min(...olds), 'คนใหม่ไม่ถูกเว้น (ได้ ' + newbie + ' · คนเก่าน้อยสุด ' + Math.min(...olds) + ')');

console.log(failed ? '\n❌ ไม่ผ่าน ' + failed + ' ข้อ' : '\n✅ ผ่านทั้งหมด');
process.exit(failed ? 1 : 0);
