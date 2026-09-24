#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ใครควรไปช่วยคุมสอบที่ ECON — เรียงลำดับให้เลือก

เกณฑ์ตามลำดับ (ข้อ 1-3 เป็นกฎแข็ง ตัดออกทันที):
  1) คุมสอบได้จริง (Invig_Eligible = TRUE)
  2) ยังไม่มีเวรในวันนั้น — พนักงาน 1 งาน/วัน เป็นกฎแข็ง
  3) ไม่ได้แจ้งว่าไม่ว่างวันนั้น
  4) ภาระสะสมในรอบนี้น้อยกว่า ได้ก่อน
  5) ไม่ต้องทำงานวันติดกัน (25/26 กับ 28 ต.ค.)
"""
import json, collections, datetime, sys

DATE = sys.argv[1] if len(sys.argv) > 1 else '2026-10-27'
SUF = '_' + (sys.argv[2] if len(sys.argv) > 2 else 'D')
inp = json.load(open('opt_input%s.json' % SUF, encoding='utf-8'))
out = json.load(open('opt_output%s.json' % SUF, encoding='utf-8'))
NAME = {e: (v.get('Name') or e) for e, v in inp['contacts'].items()}
UNIT = {e: (v.get('Unit') or '') for e, v in inp['contacts'].items()}

staff = [d for d in out['duties'] if d['role'] in ('คุมสอบ', 'จ่ายข้อสอบ', 'เปิดห้อง')]
byp = collections.defaultdict(list)
for d in staff:
    byp[d['email']].append(d)

prev = (datetime.date.fromisoformat(DATE) - datetime.timedelta(days=1)).isoformat()
nxt = (datetime.date.fromisoformat(DATE) + datetime.timedelta(days=1)).isoformat()
unavail = {e: set(v) for e, v in (inp.get('unavail') or {}).items()} if isinstance(
    inp.get('unavail'), dict) else {}

rows = []
for e, st in inp['settings'].items():
    if str(st.get('Active', 'TRUE')).upper() == 'FALSE':
        continue
    reasons = []
    if str(st.get('Invig_Eligible')).upper() != 'TRUE':
        reasons.append('คุมสอบไม่ได้')
    mine = byp.get(e, [])
    days = {d['date'] for d in mine}
    if DATE in days:
        reasons.append('มีเวรวันนั้นแล้ว (' +
                       '/'.join(sorted({d['role'] for d in mine if d['date'] == DATE})) + ')')
    blocked = [k for k in unavail.get(e, set()) if str(k).startswith(DATE)]
    if blocked:
        reasons.append('แจ้งไม่ว่าง')
    adj = sorted(days & {prev, nxt})
    rows.append({
        'email': e, 'name': NAME.get(e, e), 'unit': UNIT.get(e, ''),
        'duties': len(mine), 'ok': not reasons, 'why_not': ' · '.join(reasons),
        'adjacent': adj,
        'weekend': sum(1 for d in days
                       if datetime.date.fromisoformat(d).isoweekday() >= 6),
    })

avail = [r for r in rows if r['ok']]
avail.sort(key=lambda r: (r['duties'], len(r['adjacent']), r['weekend'], r['name']))

print('วันที่ %s · คนที่ส่งไป ECON ได้ %d คน (จากทั้งหมด %d คน)' % (DATE, len(avail), len(rows)))
print('เวรเฉลี่ยของทีมในรอบนี้ %.2f ใบ/คน\n' % (sum(len(v) for v in byp.values()) / max(1, len(byp))))
print('%-4s %-30s %-26s %5s %-22s %s' % ('อันดับ', 'ชื่อ', 'หน่วยงาน', 'เวร', 'วันติดกันถ้ารับงานนี้', 'วันหยุดที่ทำไปแล้ว'))
for i, r in enumerate(avail[:12], 1):
    adj = ', '.join(r['adjacent']) if r['adjacent'] else '— ไม่ติดวันไหน'
    print('%-6d %-30s %-26s %5d %-22s %d วัน' %
          (i, r['name'][:30], r['unit'][:26], r['duties'], adj, r['weekend']))
print('\nคนที่ส่งไม่ได้:')
for r in sorted(rows, key=lambda x: x['name']):
    if not r['ok']:
        print('   %-30s %s' % (r['name'][:30], r['why_not']))
