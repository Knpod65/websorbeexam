# -*- coding: utf-8 -*-
"""แกะ "ร่างตารางคุมสอบปลายภาคกลุ่มวิชาภาษาอังกฤษ" ออกจากหน้าสุดท้ายของแฟ้มร่าง

ตารางนี้เป็นของอีกระบบหนึ่ง (กลุ่มวิชาภาษาอังกฤษจัดเอง) แต่คนคุมคือพนักงานชุดเดียวกับเรา
ภาระเวรของเขาจึงต้องนับรวม ไม่งั้นจะมองไม่เห็นว่าใครชนกันหรือใครหนักเกิน

⚠️ หน้านี้เขียนข้อความ 2 ชั้นเหมือนหน้าอื่น แต่ "ชั้นมีพิกัด" แทบว่าง
   ชั้น y=0 จึงเป็นตัวจริง และมันเรียงเป็นชุด: รหัสวิชา [ตอน] ห้อง [นศ.] ชื่อผู้คุม... ชนะชล
   ชั้นมีพิกัดเก็บเวลากับ "ชื่อที่ล้นออกมา" (เช่น ", กชกานต์") ไว้ — ต้องประกบกลับเข้าแถว

ช่วงเวลาอ่านจากกลุ่มวิชา ซึ่งหน้านี้แยกเป็นช่วงละกลุ่มชัดเจน
   001201      → 08:00-11:00
   001101      → 12:00-15:00
   001202/122x → 15:30-18:30
"""
from pypdf import PdfReader
import re, json, sys

SRC = sys.argv[1] if len(sys.argv) > 1 else \
      '/Users/kinompungpound/Downloads/(ร่าง)ตารางสอบปลายภาค_1-2569.pdf'
TH = {'ตุลาคม': 10, 'พฤศจิกายน': 11}
SLOT = {'001201': ('08:00', '11:00'), '001101': ('12:00', '15:00'),
        '001202, 00122x': ('15:30', '18:30')}
OPENER = 'ชนะชล'          # คนสุดท้ายของทุกแถวคือผู้เปิดห้อง ไม่ใช่ผู้คุม

reader = PdfReader(SRC)
pos, flat = [], []
def visit(text, cm, tm, fd, fs):
    t = text.strip()
    if not t: return
    y = round(cm[5] + tm[5], 1); x = round(cm[4] + tm[4], 1)
    (flat if y == 0 else pos).append((y, x, t))
reader.pages[len(reader.pages) - 1].extract_text(visitor_text=visit)

# ── วันที่ของตารางภาษาอังกฤษ (หัวตารางที่อยู่ใต้ชื่อเรื่องของกลุ่มวิชาภาษาอังกฤษ) ──
lines = {}
for y, x, t in pos: lines.setdefault(round(y), []).append((x, t))
title_y = next(y for y in lines
               if 'กลุ่มวิชาภาษาอังกฤษ' in ''.join(t for _, t in lines[y]))
date = None
for y in sorted((y for y in lines if y < title_y), reverse=True):
    m = re.search(r'วัน\S*ที่(\d+)(\S+?)(\d{4})',
                  ''.join(t for _, t in sorted(lines[y])))
    if m: date = '2026-%02d-%02d' % (TH[m.group(2)], int(m.group(1))); break

# ── แถวจริง: อ่านจากบรรทัดที่ pypdf ประกบ 2 ชั้นให้แล้ว ──
# แต่ละบรรทัดสมบูรณ์ในตัวเอง (มีเวลาของมันเอง) แม้ลำดับบรรทัดท้ายแฟ้มจะสลับที่
ROW = re.compile(r'^(\d\d:\d\d)-(\d\d:\d\d)\s+(001\d{3}(?:, 00122x)?)\s*(.*)$')
rows = []
for ln in (reader.pages[len(reader.pages) - 1].extract_text() or '').split('\n'):
    m = ROW.match(ln.strip())
    if not m: continue
    st, en, course, rest = m.groups()
    sec = room = ''; n = 0; names = []
    for t in rest.split():
        if re.match(r'^(PSB|HB|AUD)', t): room = t
        elif re.match(r'^\d{3}$', t) and not sec and not room: sec = t
        elif re.match(r'^\d+$', t): n = int(t)
        else: names.append(t)
    # คนสุดท้ายคือผู้เปิดห้อง และมันต่อท้ายมาโดยไม่มีจุลภาคคั่น เพราะอยู่คนละคอลัมน์
    txt = ' '.join(names)
    opener = OPENER if txt.endswith(OPENER) else ''
    if opener: txt = txt[:-len(OPENER)]
    inv = [x.strip() for x in txt.split(',') if x.strip()]
    rows.append({'start': st, 'end': en, 'course': course, 'sec': sec,
                 'room': room, 'n': n, 'inv': [x for x in inv if x != OPENER],
                 'opener': opener})
# เซลล์ผู้คุมบางเซลล์ถูกวาดไว้ในชั้นมีพิกัดล้วน ๆ จึงไม่โผล่ในบรรทัดข้างบน
# เอาไปใส่ให้แถว "ล้น" ของช่วงเดียวกัน (แถวที่มีห้องแต่ไม่มีตอน/จำนวน นศ. และยังไม่มีคนคุม)
TIME = re.compile(r'^(\d\d:\d\d)-\d\d:\d\d$')
have = {n for r in rows for n in r['inv']}
for y in sorted(lines, reverse=True):
    toks = sorted(lines[y])
    t0 = next((t for _, t in toks if TIME.match(t)), '')
    cell = [t for x, t in toks
            if 255 <= x < 360 and re.match(r'^[ก-๙]+$', t) and t != OPENER]
    if not t0 or not cell or cell[0] in have: continue
    for r in rows:
        if r['start'] == TIME.match(t0).group(1) and r['room'] \
           and not r['sec'] and not r['n'] and not r['inv']:
            r['inv'] = cell; r['opener'] = r['opener'] or OPENER; break

rows.sort(key=lambda r: (r['start'], r['room'] or 'zz'))

out = [{'date': date, 'start': r['start'], 'end': r['end'], 'course': r['course'],
        'sec': r['sec'], 'room': r['room'], 'n': r['n'],
        'invigilators': r['inv'], 'opener': r['opener']} for r in rows]
json.dump({'source': '(ร่าง) ตารางคุมสอบปลายภาคกลุ่มวิชาภาษาอังกฤษ 1/2569 '
                     '— หน้าสุดท้ายของ ' + SRC.split('/')[-1],
           'system': 'กลุ่มวิชาภาษาอังกฤษ (คนละระบบกับของคณะ)',
           'rows': out},
          open('../_data/english_roster.json', 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
print('ภาษาอังกฤษ %s · %d แถว · ผู้คุม %d ชื่อ'
      % (date, len(out), sum(len(r['invigilators']) for r in out)))
