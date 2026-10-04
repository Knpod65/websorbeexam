# -*- coding: utf-8 -*-
"""ตารางสอบ + เวรคุมสอบ ฉบับปัจจุบัน เป็นไฟล์ Excel

ต่างจาก ผล_optimize_*.xlsx ตรงที่ไฟล์นั้นเล่าว่า optimize คิดอะไร
ส่วนไฟล์นี้คือ "ของจริงที่ใช้อยู่" = ร่างที่ประกาศ + ยกเวร + ตอนที่เพิ่มหลังประกาศ
ข้อมูลชุดเดียวกับหน้าเว็บ คำสั่งแต่งตั้ง และใบเบิก จึงไม่มีทางเพี้ยนกันเอง
"""
import json, collections, datetime
import pandas as pd

fin  = json.load(open('final_duties.json', encoding='utf-8'))
inp  = json.load(open('opt_input_D.json', encoding='utf-8'))
ad   = json.load(open('admin_actions.json', encoding='utf-8'))
web  = json.load(open('web_data.json', encoding='utf-8'))
draft = json.load(open('draft_roster.json', encoding='utf-8'))['rows']
duties, contacts = fin['duties'], inp['contacts']
title = {s['Section_Key']: s.get('Course_Title', '') for s in inp['sections']}
TITLE2 = {}
for s in inp['sections']:
    TITLE2[(s.get('Course_Code'), str(s.get('Section_Code') or '').zfill(3))] = s.get('Course_Title', '')

DAY = ['จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์','อาทิตย์']
MON = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
PER = {'P1': 'เช้า', 'P2': 'กลางวัน', 'P3': 'เย็น'}
ROOM = {'AUD50': 'ห้องประชุมใหญ่ อาคาร 50 ปีฯ'}
def dtext(iso):
    d = datetime.date.fromisoformat(iso)
    return '%s %d %s %d' % (DAY[d.weekday()], d.day, MON[d.month-1], d.year+543)
def nm(e): return contacts.get(e, {}).get('Name', e)
def rm(c): return ROOM.get(c, c)

# ── 1. ตารางสอบรายห้อง ──
rows = []
for k, cards in sorted(web['rooms'].items()):
    date, time, room = k.split('|')
    start = time.split('-')[0]
    here = [d for d in duties if d['date'] == date and d['start'] == start
            and d['room'] == room and not d.get('ext')]
    slot = [d for d in duties if d['date'] == date and d['start'] == start and not d.get('ext')]
    rows.append({
        'วันที่': date, 'วัน': dtext(date), 'เวลา': time,
        'ช่วง': PER.get(next((d['period'] for d in slot), ''), ''),
        'ห้องสอบ': rm(room),
        'กระบวนวิชา': ', '.join(sorted({c['code'] for c in cards})),
        'ตอน': ', '.join(c['sec'] for c in cards),
        'ชื่อวิชา': ' + '.join(sorted({c['name'] for c in cards if c['name']})),
        'นศ.': sum(c['n'] for c in cards),
        'อาจารย์ประจำวิชา': ', '.join(sorted({nm(d['email']) for d in here
                                             if d['role'] == 'อาจารย์คุมวิชาตนเอง'})),
        'กรรมการคุมสอบ': ', '.join(sorted(nm(d['email']) for d in here if d['role'] == 'คุมสอบ')),
        'ผู้จ่ายข้อสอบ': ', '.join(sorted({nm(d['email']) for d in slot if d['role'] == 'จ่ายข้อสอบ'})),
        'ผู้เปิดห้อง': ', '.join(sorted({nm(d['email']) for d in slot if d['role'] == 'เปิดห้อง'})),
        'เพิ่มหลังประกาศร่าง': 'ใช่' if any(c['added'] for c in cards) else '',
    })
df_rooms = pd.DataFrame(rows).sort_values(['วันที่', 'เวลา', 'ห้องสอบ'])

# ── 2. เวรรายคน ──
rows = []
for d in sorted(duties, key=lambda x: (nm(x['email']), x['date'], x['start'])):
    rows.append({
        'ชื่อ': nm(d['email']), 'อีเมล': d['email'],
        'ประเภท': 'อาจารย์' if contacts.get(d['email'], {}).get('Type') == 'faculty' else 'พนักงาน',
        'วันที่': d['date'], 'วัน': dtext(d['date']),
        'เวลา': '%s-%s' % (d['start'], d['end']), 'ช่วง': PER.get(d['period'], ''),
        'หน้าที่': d['role'], 'ห้องสอบ': rm(d['room'] or ''),
        'กระบวนวิชา': d.get('course', ''), 'ตอน': d.get('sec', ''),
        'นับเป็นเวร': d.get('count', 0),
        'หมายเหตุการนับ': d.get('merged', ''),
        'ได้จากการแลกกับ': nm(d['swappedFrom']) if d.get('swapped') else '',
        'เพิ่มหลังประกาศร่าง': 'ใช่' if d.get('added') else '',
        'ตารางอื่น': d.get('ext', ''),
    })
df_duties = pd.DataFrame(rows)

# ── 3. ภาระเวรต่อคน ──
rows = []
for e in sorted({d['email'] for d in duties}, key=nm):
    mine = [d for d in duties if d['email'] == e]
    cnt = [d for d in mine if d.get('count')]
    days = sorted({d['date'] for d in cnt})
    we = [x for x in days if datetime.date.fromisoformat(x).isoweekday() >= 6]
    consec = sum(1 for i in range(1, len(days))
                 if (datetime.date.fromisoformat(days[i])
                     - datetime.date.fromisoformat(days[i-1])).days == 1)
    by = collections.Counter(d['role'] for d in cnt)
    rows.append({
        'ชื่อ': nm(e),
        'ประเภท': 'อาจารย์' if contacts.get(e, {}).get('Type') == 'faculty' else 'พนักงาน',
        'เวรที่นับ': len(cnt), 'คุมสอบ': by.get('คุมสอบ', 0),
        'จ่ายข้อสอบ': by.get('จ่ายข้อสอบ', 0), 'เปิดห้อง': by.get('เปิดห้อง', 0),
        'อาจารย์คุมวิชาตนเอง': sum(1 for d in mine if d['role'] == 'อาจารย์คุมวิชาตนเอง'),
        'จำนวนวัน': len(days), 'เสาร์-อาทิตย์': len(we), 'วันติดกัน': consec,
        'ได้จากการแลก': sum(1 for d in cnt if d.get('swapped')),
        'เพิ่มหลังประกาศ': sum(1 for d in cnt if d.get('added')),
        'ตารางอื่น (ไม่นับ)': sum(1 for d in mine if d.get('ext')),
    })
df_load = pd.DataFrame(rows).sort_values(['เวรที่นับ', 'ชื่อ'], ascending=[False, True])

# ── 4. ยกเวร ──
done = set(fin['applied'])
df_hand = pd.DataFrame([{
    'วันที่': h['Exam_Date'], 'วัน': dtext(h['Exam_Date']), 'ช่วง': PER.get(h['Period'], ''),
    'เวลาเริ่ม': h.get('Start_Time', ''), 'เวรที่ยก': h['Duty'],
    'ผู้ยก': h['From_Name'], 'ผู้รับ': h.get('To_Name', ''),
    'ผล': 'สำเร็จ' if (h['From_Email'] + '|' + h['Exam_Date'] + '|' + h['Period']) in done else 'ยังไม่สำเร็จ',
    'ที่มา': h.get('Source', ''), 'บันทึกเมื่อ': h.get('Created_At', ''),
} for h in ad.get('handovers', [])]).sort_values(['วันที่', 'เวลาเริ่ม'])

# ── 5. ตารางของหน่วยงานอื่น (ไม่นับเป็นเวร) ──
df_ext = pd.DataFrame([{
    'ตาราง': d['ext'], 'วันที่': d['date'], 'วัน': dtext(d['date']),
    'เวลา': '%s-%s' % (d['start'], d['end']), 'หน้าที่': d['role'],
    'ห้องสอบ': rm(d['room'] or ''), 'กระบวนวิชา': d.get('course', ''),
    'ตอน': d.get('sec', ''), 'ชื่อ': nm(d['email']),
} for d in duties if d.get('ext')]).sort_values(['วันที่', 'เวลา', 'ห้องสอบ', 'ชื่อ'])

# ── 6. ห้องที่ต่างจากร่างที่ประกาศ ──
D = collections.defaultdict(set)
for r in draft:
    if not r['date'] or r['code'] == '140104' or r['room'] in (None, 'online', ''): continue
    for s in str(r['sec']).split('+'): D[(r['date'], r['start'], r['room'])].add((r['code'], s))
W = collections.defaultdict(set)
for k, v in web['rooms'].items():
    date, time, room = k.split('|')
    for c in v: W[(date, time.split('-')[0], room)].add((c['code'], c['sec']))
rows = []
for k in sorted(set(D) | set(W)):
    a, b = sorted(D.get(k, set())), sorted(W.get(k, set()))
    if a == b: continue
    rows.append({'วันที่': k[0], 'วัน': dtext(k[0]), 'เวลาเริ่ม': k[1], 'ห้องสอบ': rm(k[2]),
                 'ในร่างที่ประกาศ': ', '.join('%s/%s' % x for x in a) or '— ไม่มี —',
                 'ปัจจุบัน': ', '.join('%s/%s' % x for x in b) or '— ไม่มี —'})
df_diff = pd.DataFrame(rows)

XLSX = 'ตารางสอบและเวรคุมสอบ_ปลายภาค1-2569.xlsx'
with pd.ExcelWriter(XLSX, engine='openpyxl') as w:
    df_rooms.to_excel(w, sheet_name='ตารางสอบรายห้อง', index=False)
    df_duties.to_excel(w, sheet_name='เวรรายคน', index=False)
    df_load.to_excel(w, sheet_name='ภาระเวรต่อคน', index=False)
    df_hand.to_excel(w, sheet_name='การยกเวร', index=False)
    df_ext.to_excel(w, sheet_name='ตารางหน่วยงานอื่น', index=False)
    df_diff.to_excel(w, sheet_name='ห้องที่ต่างจากร่าง', index=False)
    for ws in w.book.worksheets:                      # ตรึงหัวตารางและกว้างพอให้อ่านได้
        ws.freeze_panes = 'A2'
        for col in ws.columns:
            width = max((len(str(c.value)) for c in col if c.value is not None), default=8)
            ws.column_dimensions[col[0].column_letter].width = min(44, max(9, width + 2))
print('%s · ห้อง %d · เวร %d · คน %d · ยกเวร %d'
      % (XLSX, len(df_rooms), len(df_duties), len(df_load), len(df_hand)))
