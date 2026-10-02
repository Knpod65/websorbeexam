# -*- coding: utf-8 -*-
"""แกะ "ร่างตารางคุมสอบ" ที่ประกาศออกไปแล้ว ให้เป็นข้อมูล

ร่างนี้คือ "ของจริง" ที่ทุกคนเห็นแล้ว ไม่ใช่ผล optimize รอบล่าสุด
ระบบต้องยึดตามนี้ แล้วค่อยเอาการยกเวรกับตอนที่เพิ่มทีหลังมาซ้อนทับ

⚠️ PDF เขียนข้อความเป็น 2 ชั้นซ้อนกัน
   ชั้นมีพิกัด : เวลา · ชื่ออาจารย์ · กรรมการคุมสอบ · (บางส่วนของ) จ่ายข้อสอบ-เปิดห้อง
   ชั้น y = 0  : รหัสวิชา ตอน ห้อง นศ. · คำนำหน้าชื่ออาจารย์ · ชื่อที่ชั้นแรกไม่ได้วาด
   ต้องประกบกันถึงจะได้ทั้งแถว

คอลัมน์แบ่งตามพิกัด x
   x <  250  เวลา
   250–430   กรรมการคุมสอบ  = "อาจารย์ - พนักงานคุมสอบ"
   x >= 430  "จ่ายข้อสอบ - เปิดห้อง"   ← คนหน้าคือคนจ่าย คนหลังคือคนเปิดห้อง
"""
from pypdf import PdfReader
import re, json, sys

SRC = sys.argv[1] if len(sys.argv) > 1 else '/Users/kinompungpound/Downloads/(ร่าง)ตารางสอบปลายภาค_1-2569.pdf'
COL_INV, COL_RIGHT = 250, 430
TH = {'มกราคม':1,'กุมภาพันธ์':2,'มีนาคม':3,'เมษายน':4,'พฤษภาคม':5,'มิถุนายน':6,
      'กรกฎาคม':7,'สิงหาคม':8,'กันยายน':9,'ตุลาคม':10,'พฤศจิกายน':11,'ธันวาคม':12}
TITLES = ('ผศ', 'รศ', 'อ', 'ดร', 'ศ')

reader = PdfReader(SRC)
rows = []
for pg in range(4):
    pos, flat = [], []
    def visit(text, cm, tm, fd, fs):
        t = text.strip()
        if not t: return
        y = round(cm[5] + tm[5], 1); x = round(cm[4] + tm[4], 1)
        (flat if y == 0 else pos).append((y, x, t))
    reader.pages[pg].extract_text(visitor_text=visit)

    # ── บรรทัดที่มีพิกัด ──
    lines = {}
    for y, x, t in pos: lines.setdefault(round(y), []).append((x, t))
    heads, body = [], []
    for y in sorted(lines, reverse=True):
        toks = sorted(lines[y])
        joined = ''.join(t for _, t in toks)
        m = re.search(r'วัน\S*ที่(\d+)(\S+?)(\d{4})', joined)
        if m and 'ตารางคุมสอบ' not in joined:
            heads.append((y, '2026-%02d-%02d' % (TH[m.group(2)], int(m.group(1))))); continue
        mid = ''.join(t for x, t in toks if COL_INV <= x < COL_RIGHT)
        right = ''.join(t for x, t in toks if x >= COL_RIGHT)
        tm_ = [t for x, t in toks if re.match(r'^\d{2}:\d{2}-\d{2}:\d{2}$', t)]
        if not tm_:
            # บรรทัดที่มีแต่คอลัมน์ขวา (จ่าย-เปิด) ของช่วงก่อนหน้า — ผูกกับแถวล่าสุด
            if right and body: body[-1][3] = (body[-1][3] + right)
            continue
        body.append([y, tm_[0], mid, right])

    # ── ชั้น y = 0: ไล่เป็นแถวตามลำดับอ่าน ──
    toks = [t for _, _, t in flat]
    cells, i = [], 0
    while i < len(toks):
        if re.match(r'^\d{6}$', toks[i]) and i + 3 < len(toks):
            code, sec, room, n = toks[i], toks[i+1], toks[i+2], toks[i+3]
            j = i + 4; extra = []
            while j < len(toks) and not re.match(r'^\d{6}$', toks[j]) and toks[j] != 'วิชา':
                extra.append(toks[j]); j += 1
            cells.append({'code': code, 'sec': sec, 'room': room,
                          'n': int(n) if n.isdigit() else None, 'extra': extra})
            i = j
        else: i += 1

    if len(cells) != len(body):
        print('⚠️ หน้า %d จำนวนแถวไม่ตรง: ตาราง %d · บรรทัด %d' % (pg+1, len(cells), len(body)))
    for k, (y, tm_, mid, right) in enumerate(body):
        above = [(hy, dd) for hy, dd in heads if hy > y]
        date = min(above)[1] if above else None
        c = cells[k] if k < len(cells) else {}
        extra = list(c.get('extra', []))
        title = extra.pop(0) if extra and extra[0] in TITLES else ''

        """ชื่อในเซลล์หนึ่งถูกวาดสองชั้น: ตัวต้นอยู่ชั้น y = 0 ส่วนที่เหลืออยู่ชั้นมีพิกัด
           ดูว่าชั้นมีพิกัดของเซลล์นั้น "ขึ้นต้นด้วยตัวคั่น" ไหม ถ้าใช่ แปลว่าชื่อแรกตกอยู่ชั้น y = 0
             มิดขึ้นต้นด้วย ','  → ชื่อผู้คุมสอบคนแรกอยู่ใน y = 0
             ขวาขึ้นต้นด้วย '-' → ชื่อผู้จ่ายข้อสอบอยู่ใน y = 0
           ถ้าไม่ดูตรงนี้ ชื่อผู้คุมสอบจะถูกนับเป็นผู้จ่ายข้อสอบทั้งแถว"""
        dist_in_flat = bool(right) and right.lstrip().startswith('-')
        dist = ''
        if dist_in_flat and extra:
            dist = extra.pop()                      # ตัวท้ายสุดคือเซลล์ขวา
        inst, inv_pos = (mid.split('-', 1) + [''])[:2] if '-' in mid else ((mid, '') if mid else ('', ''))
        if mid.lstrip().startswith(','):
            inst, inv_pos = '', mid
        inv = [s.strip() for s in re.split(r'[,،]', ''.join(extra) + inv_pos) if s.strip()]
        if not dist_in_flat and right:
            dist = right.split('-', 1)[0].strip()
        opener = right.split('-', 1)[1].strip() if '-' in right else ''

        pending = any('*' in x for x in inv + [dist, opener])
        clean = lambda s: s.replace('*', '').strip()
        rows.append({'date': date, 'start': tm_.split('-')[0], 'end': tm_.split('-')[1],
                     'code': c.get('code'), 'sec': c.get('sec'), 'room': c.get('room'),
                     'n': c.get('n'),
                     'teacher': (title + inst).strip(),
                     'invigilators': [clean(x) for x in inv if clean(x)],
                     'distributor': clean(dist), 'opener': clean(opener),
                     'pending': pending})

json.dump({'source': SRC.split('/')[-1], 'rows': rows},
          open('draft_roster.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('แกะได้ %d แถว · มีคนคุม %d · มีคนจ่าย %d · มีคนเปิดห้อง %d' % (
    len(rows), sum(1 for r in rows if r['invigilators']),
    sum(1 for r in rows if r['distributor']), sum(1 for r in rows if r['opener'])))
