# -*- coding: utf-8 -*-
"""สร้าง "สรุปยอดเงินสดที่ต้องจ่ายรายวัน" ของรอบกลางภาค 2/2569

ไว้ให้การเงินเตรียมซองก่อนถึงวันสอบ — บอกว่าวันนั้นต้องใช้เงินกี่บาท
ใบ 100 กี่ใบ ใบ 20 กี่ใบ แล้วแตกเป็นรายคนในหน้าถัดไปของแต่ละวัน

⚠️ ยอดเงินต้องตรงกับใบเบิกทุกบาท จึงนับเวรจากชุดเดียวกับใบเบิก คือ
   by_person ของ build_order_docx_mid.py (คนละหนึ่งรายการต่อหนึ่งช่วงสอบ)
   ห้ามนับจาก opt_output_MID.json ตรง ๆ เพราะบางบทบาทถูกยุบรวมห้องตอนออกคำสั่ง

⚠️ อัตราไม่เท่ากันทุกวัน — วันธรรมดา 120 เสาร์อาทิตย์ 200 รอบนี้สอบถึง
   วันอาทิตย์ที่ 24 ม.ค. จึงมีทั้งสองอัตรา อย่าลอก 120 ตายตัวจากรอบ 1/2569

ธนบัตร: ใช้ใบ 100 ให้มากที่สุด ที่เหลือเป็นใบ 20 · ยอดที่ไม่ลงตัวกับ 20
จะถูกแจ้งเป็น "เศษ" ไม่ปัดทิ้งเงียบ ๆ (120 = 1×100 + 1×20, 200 = 2×100
ทั้งสองอัตราลงตัว ถ้าวันไหนขึ้นเศษแปลว่าอัตราเพี้ยน ให้ไปตรวจที่อัตรา)
"""
import os, re, shutil, zipfile, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
SRC_PY = os.path.join(HERE, 'build_order_docx_mid.py')
src = open(SRC_PY, encoding='utf-8').read()
ns_ = {'__name__': 'ord_', '__file__': SRC_PY}
exec(compile(src.split("if __name__ != 'ord_':")[0], SRC_PY, 'exec'), ns_)
by_person, contacts = ns_['by_person'], ns_['contacts']

RATE_WEEKDAY = 120.00
RATE_WEEKEND = 200.00
TPL = os.path.join(HERE, 'คำสั่งกรรมการคุมสอบรายบุคคล_ปลายภาค1-2569_ฉบับจัดทำ.docx')
OUT = 'สรุปเงินสดค่าคุมสอบรายวัน_กลางภาค2-2569.docx'
MON = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
       'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
DAY = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']


def rate_of(iso):
    return RATE_WEEKEND if datetime.date.fromisoformat(iso).weekday() >= 5 else RATE_WEEKDAY


def long_day(iso):
    d = datetime.date.fromisoformat(iso)
    return 'วัน%sที่ %d %s %d' % (DAY[d.weekday()], d.day, MON[d.month - 1], d.year + 543)


def notes(amount):
    """ใบ 100 ก่อน ที่เหลือใบ 20 · rem = ส่วนที่ธนบัตรสองชนิดนี้จ่ายไม่พอดี"""
    n100, r = divmod(int(round(amount)), 100)
    n20, rem = divmod(r, 20)
    return n100, n20, rem


def pay_name(e):
    return re.sub(r'\s*\([^)]*\)\s*$', '', contacts.get(e, {}).get('Name', e)).strip()


M = lambda n: format(int(round(n)), ',d')

# ── เวรรายคนรายวัน (ชุดเดียวกับใบเบิก) ──
by_day = {}
for em, rows in by_person.items():
    for (date, start) in rows:
        by_day.setdefault(date, {})
        by_day[date][em] = by_day[date].get(em, 0) + 1

days = []
for date in sorted(by_day):
    rate = rate_of(date)
    rows = []
    for em in sorted(by_day[date], key=pay_name):
        slots = by_day[date][em]
        amt = slots * rate
        n100, n20, rem = notes(amt)
        rows.append({'name': pay_name(em), 'slots': slots, 'amount': amt,
                     'n100': n100, 'n20': n20, 'rem': rem})
    tot = lambda f: sum(r[f] for r in rows)
    days.append({'date': date, 'rate': rate, 'rows': rows, 'people': len(rows),
                 'slots': tot('slots'), 'amount': tot('amount'),
                 'n100': tot('n100'), 'n20': tot('n20'), 'rem': tot('rem')})
g = {k: sum(d[k] for d in days) for k in ('slots', 'amount', 'n100', 'n20', 'rem')}
g['people'] = len({em for d in by_day.values() for em in d})

# ── Word ──
E = lambda s: str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def para(text='', align='left', bold=False, size=28, after=0, brk=False):
    rpr = '<w:rPr>%s<w:sz w:val="%d"/><w:szCs w:val="%d"/></w:rPr>' % (
          '<w:b/><w:bCs/>' if bold else '', size, size)
    run = '' if text == '' else ('<w:r>%s<w:t xml:space="preserve">%s</w:t></w:r>'
                                 % (rpr, E(text)))
    return ('<w:p><w:pPr><w:jc w:val="%s"/><w:spacing w:after="%d"/>%s</w:pPr>%s</w:p>'
            % (align, after, '<w:pageBreakBefore/>' if brk else '', run))


BORD = ('<w:tcBorders>' + ''.join(
        '<w:%s w:val="single" w:sz="6" w:space="0" w:color="000000"/>'
        for s in ()) + '</w:tcBorders>')
BORD = ('<w:tcBorders>' + ''.join(
        '<w:%s w:val="single" w:sz="6" w:space="0" w:color="000000"/>' % s
        for s in ('top', 'left', 'bottom', 'right')) + '</w:tcBorders>')


def cell(w, text='', align='center', bold=False, fill=None, size=28):
    shd = '<w:shd w:val="clear" w:color="auto" w:fill="%s"/>' % fill if fill else ''
    return ('<w:tc><w:tcPr><w:tcW w:w="%d" w:type="dxa"/>%s%s<w:vAlign w:val="center"/>'
            '</w:tcPr>%s</w:tc>' % (w, shd, BORD, para(text, align, bold, size)))


def table(widths, head, body, total=None, name_col=None):
    rows = ['<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>'
            + ''.join(cell(widths[i], head[i], 'center', True, 'D9E2F3')
                      for i in range(len(head))) + '</w:tr>']
    for r in body:
        rows.append('<w:tr><w:trPr><w:cantSplit/></w:trPr>' + ''.join(
            cell(widths[i], r[i], 'left' if i == name_col else 'center')
            for i in range(len(r))) + '</w:tr>')
    if total:
        rows.append('<w:tr><w:trPr><w:cantSplit/></w:trPr>' + ''.join(
            cell(widths[i], total[i], 'center', True, 'F2F2F2')
            for i in range(len(total))) + '</w:tr>')
    return ('<w:tbl><w:tblPr><w:tblW w:w="%d" w:type="dxa"/><w:jc w:val="center"/>'
            '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>%s</w:tblGrid>%s</w:tbl>'
            % (sum(widths), ''.join('<w:gridCol w:w="%d"/>' % w for w in widths),
               ''.join(rows)))


b = para('สรุปยอดเงินสดค่าคุมสอบที่ต้องจ่ายรายวัน', 'center', True, 32)
b += para('การสอบกลางภาค ภาคการศึกษาที่ 2 ปีการศึกษา 2569', 'center', True, 32)
b += para('คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มหาวิทยาลัยเชียงใหม่', 'center', True, 30, after=80)
b += para('อัตรา %s บาท วันธรรมดา · %s บาท เสาร์–อาทิตย์ (ต่อคน ต่อช่วงสอบ) · '
          'ธนบัตรที่ใช้ ใบละ 100 และใบละ 20 บาท'
          % (M(RATE_WEEKDAY), M(RATE_WEEKEND)), 'center', False, 26, after=200)
b += para('สรุปรายวัน', 'left', True, 30, after=60)
W = [3000, 800, 800, 1700, 1300, 1300]
b += table(W, ['วันที่', 'คน', 'ช่วง', 'ยอดเงิน (บาท)', 'ใบ 100 (ใบ)', 'ใบ 20 (ใบ)'],
           [[long_day(d['date']), d['people'], d['slots'], M(d['amount']),
             d['n100'], d['n20']] for d in days],
           ['รวมทั้งหมด', '', g['slots'], M(g['amount']), g['n100'], g['n20']])
b += para('"คน" = จำนวนคนที่ต้องจ่ายในวันนั้น · "ช่วง" = จำนวนเวรรวมของวันนั้น · '
          'ยอดของแต่ละวันคือเงินสดที่ต้องเตรียมก่อนถึงวันนั้น', 'left', False, 24, after=60)
b += para('คนคนเดียวกันมีเวรหลายวันได้ ยอด "คน" ของแต่ละวันจึงบวกกันไม่ได้ '
          'ทั้งรอบมีผู้รับเงิน %d คน' % g['people'], 'left', False, 24)
if g['rem']:
    b += para('คำเตือน มียอดที่ธนบัตร 100 กับ 20 จ่ายไม่พอดีรวม %d บาท ให้ตรวจอัตรา'
              % g['rem'], 'left', True, 26)

W2 = [700, 4200, 800, 1700, 1300, 1300]
for d in days:
    b += para(long_day(d['date']), 'left', True, 32, after=60, brk=True)
    b += para('ต้องจ่าย %d คน · อัตรา %s บาท/ช่วง · รวม %s บาท · '
              'ใบ 100 = %d ใบ · ใบ 20 = %d ใบ'
              % (d['people'], M(d['rate']), M(d['amount']), d['n100'], d['n20']),
              'left', False, 28, after=120)
    b += table(W2, ['ลำดับ', 'ชื่อ – สกุล', 'ช่วง', 'ยอดเงิน (บาท)',
                    'ใบ 100 (ใบ)', 'ใบ 20 (ใบ)'],
               [[i + 1, r['name'], r['slots'],
                 M(r['amount']) + (' (เศษ %d)' % r['rem'] if r['rem'] else ''),
                 r['n100'], r['n20']] for i, r in enumerate(d['rows'])],
               ['', 'รวม', d['slots'], M(d['amount']), d['n100'], d['n20']],
               name_col=1)

SECT = ('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000"'
        ' w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>')
doc = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
       '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
       '<w:body>' + b + SECT + '</w:body></w:document>')

work = os.path.join(os.environ.get('TMPDIR', '/tmp'), '_cash_mid_build')
shutil.rmtree(work, ignore_errors=True)
os.makedirs(work)
with zipfile.ZipFile(TPL) as z:
    z.extractall(work)
open(os.path.join(work, 'word/document.xml'), 'w', encoding='utf-8').write(doc)
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(work):
        for f in files:
            full = os.path.join(root, f)
            z.write(full, os.path.relpath(full, work))

print('สรุปเงินสด %d วัน · ผู้รับเงิน %d คน · เวรรวม %d · เป็นเงิน %s บาท → %s'
      % (len(days), g['people'], g['slots'], M(g['amount']), OUT))
print('  ใบ 100 รวม %d ใบ · ใบ 20 รวม %d ใบ%s'
      % (g['n100'], g['n20'], '' if not g['rem'] else ' · ⚠️ เศษ %d บาท' % g['rem']))
