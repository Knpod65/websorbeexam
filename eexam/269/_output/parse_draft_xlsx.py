# -*- coding: utf-8 -*-
"""แกะ "ร่างตารางคุมสอบ" จากไฟล์ Excel ต้นฉบับ — ต้นทางของ PDF ที่ประกาศออกไป

ใช้ไฟล์นี้แทนการแกะ PDF เพราะ PDF เขียนข้อความซ้อนกัน 2 ชั้นและกลืนบางช่องหายไป
(เช่น ห้องของตอน 044 กลุ่มภาษาอังกฤษ และเลขตอน/จำนวน นศ. ของช่องที่ผสานเซลล์)
โครงหน้าตารางเหมือนกันทุกประการ จึงให้ผลที่เทียบกันได้ตรง ๆ

รูปแบบแผ่นงาน
  คอลัมน์  เวลา | วิชา | ตอน | ห้อง | นศ. | กรรมการคุมสอบ | (จ่ายข้อสอบ - เปิดห้อง)
  ช่อง "กรรมการคุมสอบ"  = "อาจารย์ - ผู้คุม1, ผู้คุม2"  (ไม่มีขีด = มีแต่พนักงาน)
  ช่องขวาสุด            = "ผู้จ่ายข้อสอบ - ผู้เปิดห้อง"  ("-" เปล่า = ไม่มี)
  แถวที่ไม่มีเวลา        = ส่วนต่อของแถวบน (เซลล์ที่ผสานกันไว้) — เก็บเป็นตอน/จำนวนเพิ่ม
  "**"                  = ยังไม่แน่ใจ ณ ตอนนั้น
"""
import openpyxl, re, json, sys

SRC = sys.argv[1] if len(sys.argv) > 1 else \
      '/Users/kinompungpound/Downloads/ร่างตารางคุมสอบ_1-2569(1).xlsx'
TH = {'มกราคม':1,'กุมภาพันธ์':2,'มีนาคม':3,'เมษายน':4,'พฤษภาคม':5,'มิถุนายน':6,
      'กรกฎาคม':7,'สิงหาคม':8,'กันยายน':9,'ตุลาคม':10,'พฤศจิกายน':11,'ธันวาคม':12}
TITLES = ('ผศ.ดร.', 'รศ.ดร.', 'อ.ดร.', 'ผศ.', 'รศ.', 'อ.', 'ดร.')
ROOMFIX = {'ห้องประชุมใหญ่ อาคาร 50 ปีฯ': 'AUD50'}

def people(cell):
    """แยก "อาจารย์ - คนคุม1, คนคุม2" ออกเป็น (อาจารย์, [คนคุม...])
       ไม่มีขีด = ทั้งช่องเป็นพนักงาน ยกเว้นขึ้นต้นด้วยคำนำหน้าอาจารย์"""
    t = (cell or '').strip()
    if not t or t == '-': return '', [], False
    pending = '**' in t
    t = t.replace('**', '').strip()
    if ' - ' in t or t.endswith('-') or re.match(r'^\S+\s*-\s', t):
        head, _, tail = t.partition('-')
        head, tail = head.strip(), tail.strip()
    elif t.startswith(TITLES):
        head, tail = t, ''
    else:
        head, tail = '', t
    inv = [x.strip() for x in tail.split(',') if x.strip()]
    return head, inv, pending

def pair(cell):
    """ช่องขวาสุด: "ผู้จ่ายข้อสอบ - ผู้เปิดห้อง" """
    t = (cell or '').strip()
    if not t or t == '-': return '', ''
    a, _, b = t.partition('-')
    return a.strip(), b.strip()

ws = openpyxl.load_workbook(SRC, data_only=True).active
table, date, rows = 'main', None, []
for r in ws.iter_rows(values_only=True):
    c = ['' if x is None else str(x).strip() for x in r] + [''] * 7
    joined = ' '.join(c)
    if 'ตารางคุมสอบปลายภาค' in c[0]:
        table = ('english' if 'ภาษาอังกฤษ' in c[0] else
                 '140104' if '140104' in c[0] else 'main')
        continue
    m = re.match(r'^วัน\S*ที่\s*(\d+)\s*(\S+?)\s*(\d{4})$', c[0])
    if m: date = '2026-%02d-%02d' % (TH[m.group(2)], int(m.group(1))); continue
    if c[0] == 'เวลา' or not joined.strip(): continue
    tm = re.match(r'^(\d{2}:\d{2})-(\d{2}:\d{2})$', c[0])
    if not tm:
        # ส่วนต่อของแถวบน — เซลล์ตอน/จำนวน นศ. ที่ผสานไว้
        # ⚠️ บางแถวผู้ทำตารางพิมพ์จำนวน นศ. ไว้ใต้คอลัมน์ "ตอน"
        #    รู้ได้เพราะแถวหลักไม่มีจำนวน นศ. และส่วนต่อก็ไม่มีช่องจำนวนของตัวเอง
        if rows and (c[2] or c[4]):
            under_sec = c[2] and not c[4] and not rows[-1]['ns']
            if under_sec: rows[-1]['ns'].append(int(c[2]))
            elif c[2]: rows[-1]['secs'].append(c[2])
            if c[4].isdigit(): rows[-1]['ns'].append(int(c[4]))
        continue
    teacher, inv, pend = people(c[5])
    dist, opener = pair(c[6])
    rows.append({'table': table, 'date': date,
                 'start': tm.group(1), 'end': tm.group(2),
                 'code': c[1], 'sec': c[2], 'secs': [c[2]] if c[2] else [],
                 'room': ROOMFIX.get(c[3], c[3]), 'n': int(c[4]) if c[4].isdigit() else 0,
                 'ns': [int(c[4])] if c[4].isdigit() else [],
                 'teacher': teacher, 'invigilators': inv,
                 'distributor': dist, 'opener': opener, 'pending': pend})

for x in rows:
    x['n'] = sum(x['ns']) or x['n']
    x['sec'] = '+'.join(x['secs']) if len(x['secs']) > 1 else x['sec']
    del x['secs'], x['ns']

main = [x for x in rows if x['table'] != 'english']
eng  = [x for x in rows if x['table'] == 'english']
json.dump({'source': SRC.split('/')[-1] + ' (ต้นฉบับของ PDF ที่ประกาศ)',
           'rows': main},   # คง 'table' ไว้ เพราะวิชา 140104 เป็นตารางแยกของอีกหน่วยงาน
          open('draft_roster.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump({'source': SRC.split('/')[-1] + ' (ต้นฉบับของ PDF ที่ประกาศ)',
           'system': 'กลุ่มวิชาภาษาอังกฤษ (คนละระบบกับของคณะ)',
           'rows': [{'date': x['date'], 'start': x['start'], 'end': x['end'],
                     'course': x['code'], 'sec': x['sec'], 'room': x['room'],
                     'n': x['n'], 'invigilators': x['invigilators'],
                     'opener': x['distributor'] or x['opener']} for x in eng]},
          open('../_data/english_roster.json', 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
print('ตารางคณะ %d แถว (ผู้คุม %d · จ่าย %d · เปิดห้อง %d · รอยืนยัน %d) · ภาษาอังกฤษ %d แถว'
      % (len(main), sum(len(x['invigilators']) for x in main),
         sum(1 for x in main if x['distributor']), sum(1 for x in main if x['opener']),
         sum(1 for x in main if x['pending']), len(eng)))
