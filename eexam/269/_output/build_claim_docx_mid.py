# -*- coding: utf-8 -*-
"""สร้าง "ใบเบิกค่าคุมสอบ" ของรอบกลางภาค 2/2569 แยกหน้าตามวัน–ช่วงเวลา

ยึดตามคำสั่งแต่งตั้งโดยตรง: ใครมีชื่อคุมห้องไหนในคำสั่ง ก็ลงใบเบิกห้องนั้น
(exec ครึ่งบนของ build_order_docx_mid.py มาใช้ จะได้เป็นตัวแปลงเวร → ห้อง
 ตัวเดียวกันเป๊ะ ๆ ไม่มีทางเพี้ยนกัน)

⚠️ อัตราค่าตอบแทนไม่เท่ากันทุกวัน — วันธรรมดา 120 บาท เสาร์อาทิตย์ 200 บาท
   รอบนี้สอบถึงวันอาทิตย์ที่ 24 ม.ค. จึงมีทั้งสองอัตรา ของรอบปลายภาค 1/2569
   ตั้งไว้ตายตัวที่ 120 เพราะรอบนั้นไม่มีวันหยุด ห้ามลอกตัวเลขนั้นมา

หน้าแนวนอน A4 หนึ่งหน้าต่อหนึ่งช่วงสอบ ช่องกระบวนวิชา/ตอน/ห้องสอบ ผสานแนวตั้ง
ครอบกรรมการทุกคนของห้องนั้น เหมือนแบบฟอร์มเดิมที่ใช้อยู่
"""
import os, re, shutil, zipfile, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
SRC_PY = os.path.join(HERE, 'build_order_docx_mid.py')
src = open(SRC_PY, encoding='utf-8').read()
ns_ = {'__name__': 'ord_', '__file__': SRC_PY}
exec(compile(src.split("if __name__ != 'ord_':")[0], SRC_PY, 'exec'), ns_)
by_person, slot_rooms, contacts = ns_['by_person'], ns_['slot_rooms'], ns_['contacts']
fin, day_text, room_text = ns_['fin'], ns_['day_text'], ns_['room_text']

RATE_WEEKDAY = 120.00
RATE_WEEKEND = 200.00
TPL = os.path.join(HERE, 'คำสั่งกรรมการคุมสอบรายบุคคล_ปลายภาค1-2569_ฉบับจัดทำ.docx')
OUT = 'ใบเบิกค่าคุมสอบ_กลางภาค2-2569.docx'
MON = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
       'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
DAY = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']


def rate_of(iso):
    """เสาร์อาทิตย์จ่ายสูงกว่า — ตัดสินจากวันในสัปดาห์ของวันสอบ"""
    return RATE_WEEKEND if datetime.date.fromisoformat(iso).weekday() >= 5 else RATE_WEEKDAY


def long_day(iso):
    d = datetime.date.fromisoformat(iso)
    return 'วัน%sที่ %d %s %d' % (DAY[d.weekday()], d.day, MON[d.month - 1], d.year + 543)


# ── ใครคุมห้องไหน ตามคำสั่ง ──
slot_people = {}                       # (วัน, เวลา) -> {ห้อง: [อีเมล]}
for em, rows in by_person.items():
    for (date, start), room in rows.items():
        slot_people.setdefault((date, start), {}).setdefault(room, []).append(em)


def is_faculty(e):
    return contacts.get(e, {}).get('Type') == 'faculty'


# เครื่องหมาย * ในช่องหมายเหตุ = ช่วงนั้นเขาเป็นผู้จ่ายข้อสอบหรือผู้เปิดห้องด้วย
starred = {(d['email'], d['date'], d['start']) for d in fin
           if d['role'] in ('จ่ายข้อสอบ', 'เปิดห้อง')}
# ชื่อในสมุดรายชื่อมีวงเล็บตำแหน่งต่อท้ายบางคน — ใบเบิกไม่ต้องมีตำแหน่ง
def pay_name(e):
    return re.sub(r'\s*\([^)]*\)\s*$', '', contacts.get(e, {}).get('Name', e)).strip()


E = lambda s: (str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))


def para(text, align='left', bold=False, size=28):
    rpr = '<w:rPr>%s<w:sz w:val="%d"/><w:szCs w:val="%d"/></w:rPr>' % (
          '<w:b/><w:bCs/>' if bold else '', size, size)
    return ('<w:p><w:pPr><w:jc w:val="%s"/><w:spacing w:after="0"/></w:pPr>'
            '<w:r>%s<w:t xml:space="preserve">%s</w:t></w:r></w:p>'
            % (align, rpr, E(text)))


def rich(parts, align='left', size=28):
    """parts = [(ข้อความ, หนาหรือไม่), ...] — ใช้กับบรรทัดหัวที่ตัวหนาสลับตัวบาง"""
    rs = ''.join('<w:r><w:rPr>%s<w:sz w:val="%d"/><w:szCs w:val="%d"/></w:rPr>'
                 '<w:t xml:space="preserve">%s</w:t></w:r>'
                 % ('<w:b/><w:bCs/>' if b else '', size, size, E(t)) for t, b in parts)
    return '<w:p><w:pPr><w:jc w:val="%s"/><w:spacing w:after="0"/></w:pPr>%s</w:p>' % (align, rs)


BORD = ('<w:tcBorders>' + ''.join(
        '<w:%s w:val="single" w:sz="6" w:space="0" w:color="000000"/>' % s
        for s in ('top', 'left', 'bottom', 'right')) + '</w:tcBorders>')


def cell(w, text='', align='center', vmerge=None, bold=False, size=28, span=0):
    vm = '' if vmerge is None else ('<w:vMerge w:val="restart"/>' if vmerge else '<w:vMerge/>')
    sp = '<w:gridSpan w:val="%d"/>' % span if span else ''
    body = ('' if vmerge is False else para(text, align, bold, size))
    return ('<w:tc><w:tcPr><w:tcW w:w="%d" w:type="dxa"/>%s%s%s'
            '<w:vAlign w:val="center"/></w:tcPr>%s</w:tc>'
            % (w, sp, vm, BORD, body or para('', align, bold, size)))


# ── จำนวนเงินเป็นตัวหนังสือ ──
_N = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า']
_P = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน']


def thai_int(n):
    if n == 0:
        return 'ศูนย์'
    if n >= 1000000:
        return thai_int(n // 1000000) + 'ล้าน' + (thai_int(n % 1000000) if n % 1000000 else '')
    out, s = '', str(n)
    for i, ch in enumerate(s):
        d, pos = int(ch), len(s) - i - 1
        if d == 0:
            continue
        if pos == 1 and d == 1:
            out += 'สิบ'
        elif pos == 1 and d == 2:
            out += 'ยี่สิบ'
        elif pos == 0 and d == 1 and len(s) > 1:
            out += 'เอ็ด'
        else:
            out += _N[d] + _P[pos]
    return out


def baht_text(amount):
    b = int(round(amount * 100))
    whole, satang = divmod(b, 100)
    return thai_int(whole) + 'บาท' + ('ถ้วน' if not satang else thai_int(satang) + 'สตางค์')


COLS = [620, 1500, 1500, 2850, 3900, 1150, 2000, 760]
HEAD = ['ที่', 'กระบวนวิชา', 'ตอน', 'ห้องสอบ', 'ชื่อ – นามสกุล กรรมการคุมสอบ',
        'จำนวนเงิน', 'ลายเซ็นผู้รับเงิน', 'หมายเหตุ']

pages = []
grand = 0.0
for (date, start) in sorted(slot_people):
    rate = rate_of(date)
    rooms = slot_people[(date, start)]
    end = next((d['end'] for d in fin if d['date'] == date and d['start'] == start), '')
    # ตอนที่ถูกแยกหลายห้องในช่วงเดียวกัน ให้กำกับ (แยก1) (แยก2) เหมือนแบบฟอร์มเดิม
    spread = {}
    for rm in rooms:
        for cs in slot_rooms.get((date, start), {}).get(rm, {}).get('secs', []):
            spread.setdefault(cs, []).append(rm)
    blocks = []
    for rm in rooms:
        secs = slot_rooms.get((date, start), {}).get(rm, {}).get('secs', [])
        codes, labels = [], []
        for c, s in secs:
            codes.append(c)
            many = sorted(spread.get((c, s), []))
            labels.append('%s(แยก%d)' % (s, many.index(rm) + 1) if len(many) > 1 else s)
        blocks.append({'room': rm, 'code': sorted(set(codes)) or ['-'],
                       'sec': labels or ['-'],
                       'people': sorted(rooms[rm], key=lambda e: (not is_faculty(e),
                                        pay_name(e)))})
    blocks.sort(key=lambda b: (b['code'][0], b['sec'][0], b['room']))

    rows = ['<w:tr><w:trPr><w:tblHeader/></w:trPr>' +
            ''.join(cell(COLS[i], HEAD[i], 'center', bold=True) for i in range(8)) + '</w:tr>']
    n = 0
    for b in blocks:
        for j, em in enumerate(b['people']):
            n += 1
            first = (j == 0)
            rows.append('<w:tr>'
                + cell(COLS[0], str(n))
                + cell(COLS[1], '\n'.join(b['code']) if first else '', 'center', vmerge=first)
                + cell(COLS[2], '\n'.join(b['sec']) if first else '', 'center', vmerge=first)
                + cell(COLS[3], room_text(b['room']) if first else '', 'center', vmerge=first)
                + cell(COLS[4], pay_name(em), 'left')
                + cell(COLS[5], '%.2f' % rate, 'center')
                + cell(COLS[6])
                + cell(COLS[7], '*' if (em, date, start) in starred else '') + '</w:tr>')
    amt = n * rate
    grand += amt
    rows.append('<w:tr>'
        + cell(sum(COLS[:5]), 'รวม %d คน  (%s)' % (n, baht_text(amt)), 'right', bold=True, span=5)
        + cell(COLS[5], '%.2f' % amt, 'center', bold=True)
        + cell(COLS[6] + COLS[7], '(ลงชื่อ) ...................................... ผู้จ่ายเงิน',
               'center', size=26, span=2)
        + '</w:tr>')
    tbl = ('<w:tbl><w:tblPr><w:tblW w:w="%d" w:type="dxa"/><w:jc w:val="center"/>'
           '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>%s</w:tblGrid>%s</w:tbl>'
           % (sum(COLS), ''.join('<w:gridCol w:w="%d"/>' % w for w in COLS), ''.join(rows)))
    pages.append(
        para('ใบเบิกค่าคุมสอบกลางภาคเรียนที่ 2 ประจำปีการศึกษา 2569', 'center', True, 32)
        + para('คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มหาวิทยาลัยเชียงใหม่', 'center', True, 32)
        + rich([('วันสอบ ', True), (long_day(date) + ' ', False), ('เวลา ', True),
                ('%s – %s น. ' % (start.replace(':', '.'), end.replace(':', '.')), False),
                ('อัตราค่าตอบแทน ', True), ('%.2f บาท/คน/ช่วงเวลา' % rate, False)], 'center')
        + para('')
        + tbl)

SECT = ('<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>'
        '<w:pgMar w:top="851" w:right="851" w:bottom="851" w:left="851"'
        ' w:header="567" w:footer="567" w:gutter="0"/><w:cols w:space="720"/></w:sectPr>')
BRK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
doc = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
       '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
       '<w:body>' + BRK.join(pages) + SECT + '</w:body></w:document>')

work = os.path.join(os.environ.get('TMPDIR', '/tmp'), '_claim_mid_build')
shutil.rmtree(work, ignore_errors=True)
os.makedirs(work)
with zipfile.ZipFile(TPL) as z:
    z.extractall(work)      # ยืมฟอนต์/สไตล์จากแม่แบบเดิม
open(os.path.join(work, 'word/document.xml'), 'w', encoding='utf-8').write(doc)
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(work):
        for f in files:
            full = os.path.join(root, f)
            z.write(full, os.path.relpath(full, work))

total = sum(len(v) for rooms in slot_people.values() for v in rooms.values())
wk = sorted({d for (d, s) in slot_people if datetime.date.fromisoformat(d).weekday() >= 5})
print('ใบเบิก %d หน้า (ช่วงสอบ) · รายการรวม %d · เป็นเงิน %s บาท'
      % (len(pages), total, format(grand, ',.2f')))
print('  อัตรา 120 วันธรรมดา · 200 เสาร์อาทิตย์ (%s)' % (', '.join(wk) or 'ไม่มี'))
