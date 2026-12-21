# -*- coding: utf-8 -*-
"""สร้าง _data/people_titles.json จากหน้า "Faculty's Member" ของ POLMIS
ใช้เป็นแหล่งคำนำหน้า/ชื่อเต็มของอาจารย์และพนักงานสำหรับทุกเอกสารที่ออกจากระบบ

    python3 build_people_titles.py <ไฟล์ index.htm ที่บันทึกมา>
"""
import re, io, json, sys, html, datetime, collections

SRC = sys.argv[1] if len(sys.argv) > 1 else '../_data/polmis_members.htm'
OUT = '../_data/people_titles.json'

s = io.open(SRC, encoding='utf-8', errors='replace').read()

# ตัดเอาเฉพาะแท็บ Faculty's Member
i = s.find('id="faculty"')
if i < 0: raise SystemExit('ไม่พบแท็บ Faculty\'s Member ในไฟล์นี้')
body = s[i:]

def txt(x):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', x))).strip()

# เดินทีละชิ้น: หัวสำนัก (h4) / หัวกลุ่มย่อย (h5 ในblockquote) / การ์ดคน
TOKEN = re.compile(
    r'<h4[^>]*>(?P<h4>.*?)</h4>'
    r'|<blockquote.*?<h5[^>]*>(?P<h5>.*?)</h5>'
    r'|<h6 class="card-title mb-0 fw-bold">(?P<name>.*?)</h6>(?P<card>.*?)</div>\s*</div>\s*</div>',
    re.S)

people, unit, group = [], '', ''
for m in TOKEN.finditer(body):
    if m.group('h4') is not None:
        unit, group = txt(m.group('h4')), ''
        continue
    if m.group('h5') is not None:
        group = txt(m.group('h5'))
        continue
    name = txt(m.group('name'))
    card = m.group('card')
    em = re.search(r'alt="([^"]+@[^"]+)"', card) or re.search(r'([a-zA-Z0-9._%-]+@cmu\.ac\.th)', card)
    if not em or not name: continue
    email = em.group(1).strip().lower()
    # บรรทัดข้อความในการ์ด = ชื่อซ้ำ, ตำแหน่ง, (ตำแหน่งบริหาร), อีเมล
    lines = [txt(x) for x in re.findall(r'<(?:p|h5|h6|span|div)[^>]*>([^<]*)</(?:p|h5|h6|span|div)>', card)]
    lines = [l for l in lines if l and l != name and '@' not in l]
    people.append({'email': email, 'display': name, 'unit': unit, 'group': group,
                   'position': lines[0] if lines else '', 'extra': lines[1] if len(lines) > 1 else ''})

TITLES = ['ศ.ดร.', 'รศ.ดร.', 'ผศ.ดร.', 'อ.ดร.', 'ศ.', 'รศ.', 'ผศ.', 'อ.',
          'นางสาว', 'นาง', 'นาย', 'ว่าที่ร้อยตรี']
EN_TITLE = re.compile(r'^(Assoc\.?Prof\.?|Asst\.?Prof\.?|Assoc\.?|Asst\.?|Prof\.?|Dr\.?)+', re.I)

for p in people:
    d = p['display']
    for t in TITLES:
        if d.startswith(t):
            p['title'], rest = t, d[len(t):].strip()
            break
    else:
        m = EN_TITLE.match(d)
        p['title'], rest = (m.group(0) if m else ''), d[m.end():].strip() if m else d
    parts = rest.split()
    p['first'] = parts[0] if parts else rest
    p['last'] = ' '.join(parts[1:])
    p['kind'] = 'faculty' if p['title'] and p['title'] not in ('นางสาว', 'นาง', 'นาย', 'ว่าที่ร้อยตรี') else 'staff'
    # ชื่อสั้นอย่างที่ใช้ในตารางคุมสอบ: คำนำหน้าวิชาการ + ชื่อต้น (อาจารย์) / ชื่อต้นเฉย ๆ (พนักงาน)
    p['short'] = (p['title'] + p['first']) if p['kind'] == 'faculty' else p['first']

by_email = {p['email']: p for p in people}
dup = [e for e, n in collections.Counter(p['email'] for p in people).items() if n > 1]

json.dump({'source': SRC.split('/')[-1], 'fetched': str(datetime.date.today()),
           'count': len(by_email), 'people': by_email},
          io.open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1, sort_keys=True)

print('คน %d (อาจารย์ %d · พนักงาน %d)' % (
    len(by_email), sum(1 for p in by_email.values() if p['kind'] == 'faculty'),
    sum(1 for p in by_email.values() if p['kind'] == 'staff')))
if dup: print('อีเมลซ้ำ:', dup)
print('หน่วยงาน:', ' · '.join(sorted({p['unit'] for p in by_email.values()})))
