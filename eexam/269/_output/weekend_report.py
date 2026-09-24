#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""วัดสิ่งที่คนบ่นได้จริง: วันติดกัน · เสาร์ชนอาทิตย์ · 2 สุดสัปดาห์ติดกัน"""
import json, collections, datetime, sys

SUF = ('_' + sys.argv[1]) if len(sys.argv) > 1 else ''
out = json.load(open('opt_output%s.json' % SUF, encoding='utf-8'))
inp = json.load(open('opt_input%s.json' % SUF, encoding='utf-8'))
NAME = {e: (v.get('Name') or e) for e, v in inp['contacts'].items()}

staff = [d for d in out['duties'] if d['role'] in ('คุมสอบ', 'จ่ายข้อสอบ', 'เปิดห้อง')]
byp = collections.defaultdict(set)
for d in staff:
    byp[d['email']].add(d['date'])

def wk(iso): return datetime.date.fromisoformat(iso).isoweekday()

def weekend_id(iso):
    """เสาร์-อาทิตย์คู่เดียวกันนับเป็นสุดสัปดาห์เดียว — เสาร์กับอาทิตย์ถัดไปคือก้อนเดียวกัน"""
    d = datetime.date.fromisoformat(iso)
    if d.isoweekday() == 6: return d.isoformat()
    if d.isoweekday() == 7: return (d - datetime.timedelta(days=1)).isoformat()
    return None

consec, satsun, twowk, rows = [], [], [], []
for e, ds in byp.items():
    dd = sorted(datetime.date.fromisoformat(x) for x in ds)
    allp = [(dd[i - 1], dd[i]) for i in range(1, len(dd)) if (dd[i] - dd[i - 1]).days == 1]
    ss = [p for p in allp if p[0].isoweekday() == 6 and p[1].isoweekday() == 7]
    pairs = [p for p in allp if p not in ss]   # วันธรรมดาติดกัน แยกจากเสาร์ชนอาทิตย์
    wks = sorted({weekend_id(x.isoformat()) for x in dd if weekend_id(x.isoformat())})
    back = [(wks[i - 1], wks[i]) for i in range(1, len(wks))
            if (datetime.date.fromisoformat(wks[i]) -
                datetime.date.fromisoformat(wks[i - 1])).days <= 7]
    consec += [(e, p) for p in pairs]
    satsun += [(e, p) for p in ss]
    twowk += [(e, b) for b in back]
    rows.append({'email': e, 'name': NAME.get(e, e), 'duties': len(ds),
                 'consec': len(pairs), 'satsun': len(ss), 'twoweekend': len(back),
                 'weekend_days': sum(1 for x in dd if x.isoweekday() >= 6)})

print('  เวรพนักงาน(รวมเปิดห้อง) %d ใบ · คน %d' % (len(staff), len(byp)))
print('  วันธรรมดาติดกัน        %3d คู่ · กระทบ %d คน' % (len(consec), len({e for e, _ in consec})))
print('  เสาร์ชนอาทิตย์         %3d คู่ · กระทบ %d คน' % (len(satsun), len({e for e, _ in satsun})))
print('  2 สุดสัปดาห์ติดกัน      %3d ครั้ง · กระทบ %d คน' % (len(twowk), len({e for e, _ in twowk})))
print('  เวรวันหยุดรวม          %3d ใบ' % sum(r['weekend_days'] for r in rows))
hit = {e for e, _ in consec} | {e for e, _ in satsun} | {e for e, _ in twowk}
print('  คนที่โดนอย่างน้อย 1 เรื่อง %d / %d คน' % (len(hit), len(byp)))
worst = sorted(rows, key=lambda r: (-r['satsun'], -r['twoweekend'], -r['consec']))[:6]
for r in worst:
    if not (r['satsun'] or r['twoweekend'] or r['consec']): continue
    print('     %-28s เวร %d · ติดกัน %d · ส-อา %d · 2 สัปดาห์ %d'
          % (r['name'][:28], r['duties'], r['consec'], r['satsun'], r['twoweekend']))
