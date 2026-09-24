#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""เทียบ 4 ทางเลือกของช่วง 27 ต.ค. + หาช่วงเที่ยงที่ยังว่าง เพื่อให้อาจารย์เลือกได้"""
import json, collections, datetime
import pandas as pd

SCEN = ['', 'A', 'B', 'C', 'D']
ROOMS = [('PSB1101',150,1),('PSB1201',50,1),('PSB1204',40,1),('PSB1205',44,1),('PSB1206',44,1),
         ('PSB1207',25,1),('PSB1208',25,1),('PSB1301',33,0),('PSB1302',55,1),('PSB1303',10,1),
         ('PSB1306',10,1),('PSB1307',32,1),('PSB1308',44,1),('PSB1309',44,1),('PSB1310',54,1),
         ('PSB1311',25,1),('PSB1312',25,1),('AUD50',175,1)]
USABLE = sum(s - 2 for _, s, a in ROOMS if a)          # หักเผื่อที่นั่งเว้น 2 ที่/ห้อง
WD = ['จ.','อ.','พ.','พฤ.','ศ.','ส.','อา.']

def load(s):
    suf = ('_' + s) if s else ''
    return (json.load(open('opt_input%s.json' % suf, encoding='utf-8')),
            json.load(open('opt_output%s.json' % suf, encoding='utf-8')))

def label(inp):
    return inp['meta'].get('scenario_name') or 'ปัจจุบัน · 128203 อยู่ 27 ต.ค. เที่ยง'

rows, slot_rows, unplaced_rows = [], [], []
for s in SCEN:
    inp, out = load(s)
    need = collections.defaultdict(int)
    nsec = collections.defaultdict(int)
    for x in inp['sections']:
        k = (x['Exam_Date'], x['Start_Time'], x['End_Time'])
        need[k] += x['Students']; nsec[k] += 1
    placed = collections.defaultdict(int)
    for a in out['allocations']:
        placed[(a['date'], a['start'], a['end'])] += a['students']

    bad = out['roomProblems']
    load_per = out['perPersonLoad']
    vals = sorted(load_per.values())
    duties = out['duties']
    staff = [d for d in duties if d['role'] in ('คุมสอบ', 'จ่ายข้อสอบ')]
    weekend = sum(1 for d in staff
                  if datetime.date.fromisoformat(d['date']).isoweekday() >= 6)

    rows.append({
        'รูปแบบ': label(inp),
        'ตอนที่เข้าสอบกลาง': len([x for x in inp['sections']]),
        'ตอนที่จัดห้องได้': len({a['sectionKey'] for a in out['allocations']}),
        '⛔ จัดห้องไม่ได้': len(bad),
        'ที่นั่งที่ต้องใช้รวม': sum(need.values()),
        'ช่วงสอบ': len(need),
        'ช่วงที่แน่นเกิน 80%': sum(1 for k, v in need.items() if v > USABLE * 0.8),
        'ที่นั่งช่วงตึงสุด': max(need.values()),
        'เวรพนักงาน (คุม+จ่าย)': len(staff),
        'เวรเสาร์-อาทิตย์': weekend,
        'คนที่ได้เวร': len(load_per),
        'เวรมากสุด/คน': vals[-1] if vals else 0,
        'เวรน้อยสุด/คน': vals[0] if vals else 0,
        'ห่างมาก-น้อย': (vals[-1] - vals[0]) if vals else 0,
    })
    for p in bad:
        unplaced_rows.append({'รูปแบบ': label(inp), 'ปัญหา': p['detail']})
    for k in sorted(need):
        slot_rows.append({'รูปแบบ': label(inp), 'วันสอบ': k[0],
                          'วัน': WD[datetime.date.fromisoformat(k[0]).isoweekday() - 1],
                          'เวลา': k[1] + '-' + k[2], 'ตอน': nsec[k],
                          'ที่นั่งที่ต้องใช้': need[k], 'นั่งได้จริง': placed[k],
                          'ตกค้าง': need[k] - placed[k],
                          '% ของความจุ': round(need[k] * 100.0 / USABLE, 1)})

# ── ช่วงเที่ยงที่ยังว่าง — ไว้ให้อาจารย์เลือกวันใหม่ ──
inp0, _ = load('')
used = collections.defaultdict(int)
for x in inp0['sections']:
    used[(x['Exam_Date'], x['Start_Time'], x['End_Time'])] += x['Students']
dates = sorted({x['Exam_Date'] for x in inp0['sections']})
d0 = datetime.date.fromisoformat(dates[0]); d1 = datetime.date.fromisoformat(dates[-1])
free = []
d = d0
while d <= d1:
    iso = d.isoformat()
    for st, en, nm in [('08:00', '11:00', 'เช้า'), ('12:00', '15:00', 'เที่ยง'), ('15:30', '18:30', 'เย็น')]:
        u = used[(iso, st, en)]
        free.append({'วันสอบ': iso, 'วัน': WD[d.isoweekday() - 1], 'ช่วง': nm,
                     'เวลา': st + '-' + en, 'ใช้ไปแล้ว (คน)': u,
                     'เหลือ (คน)': USABLE - u, '% ที่ใช้': round(u * 100.0 / USABLE, 1),
                     'รับ 128203 (88 คน) ได้ไหม': 'ได้' if USABLE - u >= 88 else 'ไม่ได้'})
    d += datetime.timedelta(days=1)
df_free = pd.DataFrame(free)

with pd.ExcelWriter('เทียบ4รูปแบบ_27ตค_1-2569-FINAL.xlsx', engine='openpyxl') as w:
    pd.DataFrame(rows).to_excel(w, sheet_name='เทียบรูปแบบ', index=False)
    pd.DataFrame(unplaced_rows).to_excel(w, sheet_name='ตอนที่ยังจัดห้องไม่ได้', index=False)
    df_free.to_excel(w, sheet_name='ช่วงที่ยังว่าง', index=False)
    pd.DataFrame(slot_rows).to_excel(w, sheet_name='ภาระทุกช่วง-ทุกรูปแบบ', index=False)

print(pd.DataFrame(rows).to_string(index=False))
print()
print('── ช่วงเที่ยงที่รับ 128203 (88 คน) ได้ ──')
print(df_free[(df_free['ช่วง'] == 'เที่ยง') & (df_free['รับ 128203 (88 คน) ได้ไหม'] == 'ได้')]
      [['วันสอบ', 'วัน', 'ใช้ไปแล้ว (คน)', 'เหลือ (คน)', '% ที่ใช้']].to_string(index=False))
print()
print('wrote เทียบ4รูปแบบ_27ตค_1-2569-FINAL.xlsx · ความจุใช้ได้', USABLE, 'ที่นั่ง')
