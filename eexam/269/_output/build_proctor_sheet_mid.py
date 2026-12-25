# -*- coding: utf-8 -*-
"""ตารางคุมสอบ (รูปแบบเดียวกับที่ผู้ดูแลทำเอง) ของรอบกลางภาค 2/2569

    python3 build_proctor_sheet_mid.py

อ่าน web_data_mid.json + _data/people_titles.json แล้วเขียน
ตารางคุมสอบกลางภาค_2-2569.xlsx : ชีตเดียว ตารางหลัก + ตารางกลุ่มวิชาภาษาอังกฤษ
"""
import json, io, re, difflib, datetime
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

SRC   = 'web_data_mid.json'
TITLE = '../_data/people_titles.json'
OUT   = 'ตารางคุมสอบกลางภาค_2-2569.xlsx'

HEAD  = 'ตารางคุมสอบกลางภาค ประจำภาคการศึกษาที่ 2 ปีการศึกษา 2569'
ENG_HEAD = 'ตารางคุมสอบกลางภาคกลุ่มวิชาภาษาอังกฤษ ประจำภาคการศึกษาที่ 2 ปีการศึกษา 2569'
ENG_NOTE = ('ตามคำสั่งคณะมนุษยศาสตร์ ที่ 634/2569 และตารางสอบภาคพิเศษแนบคำสั่งที่ 633/2569 '
            '— ไม่ใช่เวรของคณะ ไม่นับสแตค ไม่เข้าใบเบิก')

# อาจารย์ต่างชาติ: เล่มของผู้ดูแลเขียนคำนำหน้าแบบไทย
OVERRIDE = {'LEE KIAN CHENG': 'รศ.ดร.LEE', 'MATTHEW ROBSON': 'อ.ดร.Matthew'}

TH_MONTH = ['', 'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
            'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
TH_DAY = ['วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์', 'วันอาทิตย์']

def th_date(iso):
    d = datetime.date.fromisoformat(iso)
    return '%sที่ %d %s %d' % (TH_DAY[d.weekday()], d.day, TH_MONTH[d.month], d.year + 543)

# ---------- ข้อมูล ----------
D = json.load(io.open(SRC, encoding='utf-8'))
TT = json.load(io.open(TITLE, encoding='utf-8'))['people']

# ห้องที่มีชื่อเรียกจริงของตัวเอง — ใบนี้ต้องเรียกเหมือนใบคำสั่งและตารางสอบ
# ถ้าใบหนึ่งเขียน AUD50 อีกใบเขียนห้องประชุมใหญ่ คนอ่านจะนึกว่าเป็นคนละห้อง
ROOMNAME = dict((k, v['th']) for k, v in (D.get('roomNames') or {}).items())
def rm(c): return ROOMNAME.get(c, c or '')

fac_by_first = {}
for p in TT.values():
    if p['kind'] == 'faculty':
        fac_by_first.setdefault(p['first'], p)

def teacher_short(name):
    """ชื่ออาจารย์อย่างที่ลงในตาราง: คำนำหน้าวิชาการ + ชื่อต้น"""
    if not name: return ''
    name = name.strip()
    if name in OVERRIDE: return OVERRIDE[name]
    first = name.split()[0]
    p = fac_by_first.get(first)
    if not p:
        near = difflib.get_close_matches(first, list(fac_by_first), 1, 0.75)
        p = fac_by_first[near[0]] if near else None
    return p['short'] if p else first

NAME = {p['id']: p['name'] for p in D['people']}

# เวรพนักงานรายห้อง / คนจ่ายข้อสอบ / คนเปิดอาคาร
proctor, dist, opener = {}, {}, {}
for x in D['duties']:
    k = (x['date'], x['time'])
    if x['role'] == 'proctor':
        proctor.setdefault(k + (x['room'],), []).append(NAME[x['pid']])
    elif x['role'] == 'dist':
        dist.setdefault(k, []).append(NAME[x['pid']])
    else:
        # คนเปิดอาคารถือเป็นของทั้งวัน จึงลงชื่อเดิมทุกช่วงของวันนั้น
        opener.setdefault(x['date'], []).append(NAME[x['pid']])

# แถวทั้งหมด: (วัน, เวลา) -> [ {course, sec, room, n, teacher, staff} ]
blocks = {}
for key, secs in D['rooms'].items():
    date, time, room = key.split('|')
    for s in secs:
        blocks.setdefault((date, time), []).append({
            'course': s['code'], 'sec': s['sec'], 'room': room, 'n': s['n'],
            # อาจารย์ยกเวรวิชาตนเองให้คนอื่น ต้องขึ้นชื่อคนที่ไปจริง พร้อมบอกว่าแทนใคร
            # ใบนี้คือใบที่คนหน้างานใช้ตามตัว ถ้าเขียนชื่อคนที่ไม่ได้มาจะหากันไม่เจอ
            'teacher': ('%s แทน %s' % (s['facultyStandIn'],
                                       teacher_short(s.get('facultyGone') or s['teacher']))
                        if s.get('facultyStandIn')
                        else teacher_short(s['teacher']) if s.get('facultyHere') else ''),
            'selfRun': bool(s.get('selfRun')),
            # คนจ่ายข้อสอบที่อยู่คุมห้องนี้ต่อ ถือเป็นกรรมการคุมสอบของห้องด้วย
            # จึงต้องมีชื่อในช่องนี้ ไม่ใช่โผล่แต่ช่องคนจ่าย
            # วิชาที่สอบออนไลน์ไม่มีกรรมการคุมสอบของคณะ แต่มีผู้ช่วยที่กันไว้ให้
            # อาจารย์คนละหนึ่งคน (สกาวกวิน สัพพัญญู อารยา) ต้องมีชื่อในช่องนี้ด้วย
            # ไม่งั้นใบเซ็นชื่อจะขึ้นแต่ชื่ออาจารย์ แล้วผู้ช่วยไม่มีที่ลงชื่อ
            'staff': proctor.get((date, time, room), [])
                     + ([h.strip() for h in str(s['distHelp']).split(',') if h.strip()]
                        if s.get('distHelp') else [])
                     + ([s['helper'].strip()] if s.get('helper') else []),
        })
for v in blocks.values():                        # รหัสวิชา → ตอน → ห้อง
    v.sort(key=lambda r: (r['course'], r['sec'], r['room']))

# ⚠️ ใบจ่ายข้อสอบออกเป็น "ช่วงรวม" ของคาบ ไม่ใช่ต่อหน้าต่างสอบ
#    เสาร์ 23 ม.ค. เช้า ใบเดียวครอบ 08:00-12:00 ส่วนแถวห้องเป็น
#    08:00-10:00 / 08:00-11:00 / 10:00-12:00 ถ้าเทียบสตริงเวลาตรง ๆ จะไม่เจอ
#    แล้วช่องกรรมการจะขึ้นแต่ชื่อคนเปิดอาคาร เหมือนไม่มีคนจ่ายข้อสอบทั้งคาบ
#    จึงต้องเทียบแบบเวลาทับกัน ปลายชนปลาย (12:00 ต่อ 12:00) ไม่ถือว่าทับ
def _mins(t):
    h, m = str(t).split(':')[:2]
    return int(h) * 60 + int(m)

def _span(time):
    a, b = str(time).split('-')[:2]
    return _mins(a), _mins(b)

def dist_for(date, time):
    a1, a2 = _span(time)
    out = []
    for (dt, tm), names in dist.items():
        if dt != date:
            continue
        b1, b2 = _span(tm)
        if a1 < b2 and b1 < a2:
            for n in names:
                if n not in out:
                    out.append(n)
    return out

def pair(date, time):
    d = ' , '.join(dist_for(date, time))
    o = ' , '.join(sorted(set(opener.get(date, []))))
    if not d and not o: return '-'
    if not o: return '%s -' % d
    return '%s - %s' % (d, o) if d else '- %s' % o

def committee(r):
    staff = ', '.join(r['staff'])
    # ที่นั่ง on-site ของวิชาออนไลน์: คณะกันห้องให้เฉย ๆ ไม่ได้ส่งใครไปคุม
    # ปล่อยช่องว่างไว้จะอ่านเหมือนลืมใส่ จึงบอกให้ชัดเหมือนหน้าเผยแพร่
    if not r['teacher'] and not staff and r.get('selfRun'):
        return 'คณะกันห้องให้ อาจารย์ดูแลเอง'
    if r['teacher'] and staff: return '%s - %s' % (r['teacher'], staff)
    return r['teacher'] or staff

# ---------- รูปแบบ ----------
def F16(size=16, **kw): return Font(name='TH SarabunPSK', size=size, **kw)
NAVY  = PatternFill('solid', fgColor='FF1F3864')
LIGHT = PatternFill('solid', fgColor='FFDCE6F1')
thin, med = Side(style='thin'), Side(style='medium')
COLS  = 'ABCDEFG'
WIDTH = {'A': 14, 'B': 16.57, 'C': 8, 'D': 10, 'E': 6, 'F': 39.57, 'G': 30}
HEADERS = ['เวลา', 'วิชา', 'ตอน', 'ห้อง', 'นศ.', 'กรรมการคุมสอบ', None]

wb = openpyxl.Workbook()
ws = wb.active
ws.title = 'ตารางคุมสอบ'
for c, w in WIDTH.items(): ws.column_dimensions[c].width = w
row = 1

def edge(col, top=thin, bottom=thin):
    return Border(left=med if col == 'A' else thin, right=med if col == 'G' else thin,
                  top=top, bottom=bottom)

def put_title(text, size=20, h=26.25, bold=True, bottom=None):
    global row
    for col in COLS:
        c = ws[col + str(row)]
        c.font = F16(size=size, bold=bold)
        c.alignment = Alignment(horizontal='center', vertical='center')
        if bottom: c.border = Border(bottom=bottom)
    ws['A' + str(row)] = text
    ws.row_dimensions[row].height = h
    row += 1

def put_day(text):
    global row
    for col in COLS:
        c = ws[col + str(row)]
        c.fill = NAVY
        c.font = F16(bold=True, color='FFFFFFFF')
        c.alignment = Alignment(horizontal='centerContinuous', vertical='center')
        c.border = edge(col, top=med)
    ws['A' + str(row)] = text
    ws.row_dimensions[row].height = 21
    row += 1
    for col, h in zip(COLS, HEADERS):
        c = ws[col + str(row)]
        c.fill = LIGHT
        c.font = F16(bold=True, color='FF1F3864')
        c.alignment = Alignment(horizontal='centerContinuous' if col in 'FG' else 'center',
                                vertical='center')
        c.border = Border(left=med if col == 'A' else thin, right=med if col == 'G' else thin,
                          top=thin)
        if h: c.value = h
    ws.row_dimensions[row].height = 21.75
    row += 1

def put_row(values, first=False, last=False):
    """values = (เวลา, วิชา, ตอน, ห้อง, นศ., กรรมการ, คู่ประจำรอบ)"""
    global row
    for col, v in zip(COLS, values):
        c = ws[col + str(row)]
        c.value = v
        c.font = F16()
        c.alignment = Alignment(horizontal='left' if col in 'FG' else 'center',
                                vertical='center', wrap_text=True)
        c.border = edge(col, top=med if first else thin, bottom=med if last else thin)
    ws.row_dimensions[row].height = 21.75
    row += 1

def merge(col, r1, r2):
    if r2 > r1: ws.merge_cells('%s%d:%s%d' % (col, r1, col, r2))

def runs(rows, keyf):
    """ช่วงแถวที่ค่าเดียวกันติดกัน -> [(แถวแรก, แถวสุดท้าย)]"""
    out, start = [], 0
    for i in range(1, len(rows) + 1):
        if i == len(rows) or keyf(rows[i]) != keyf(rows[start]):
            out.append((start, i - 1)); start = i
    return out

# ---------- ตารางหลัก ----------
put_title(HEAD)
ws.row_dimensions[row].height = 16.5
row += 1

for date in D['days']:
    times = sorted(t for (d, t) in blocks if d == date)
    if not times: continue
    put_day(th_date(date))
    day_pairs = []                                # (แถวแรก, แถวสุดท้าย, คู่ประจำรอบ)
    for time in times:
        rows_ = blocks[(date, time)]
        r0 = row
        for i, r in enumerate(rows_):
            # ⚠️ ตัด #<ตอน> ตอนเขียนลงช่องเท่านั้น ห้ามตัดใน blocks
            #    เพราะคอลัมน์กรรมการผสานเซลล์ตาม "ห้อง" ถ้าทุกตอนกลายเป็น online เหมือนกัน
            #    มันจะผสานรวดเดียวทั้ง 21 ตอน แล้วเหลือชื่ออาจารย์แค่แถวแรก
            put_row((time if i == 0 else None, r['course'], r['sec'],
                     rm(str(r['room']).split('#')[0]), r['n'],
                     committee(r), pair(date, time) if i == 0 else None),
                    first=(i == 0), last=(i == len(rows_) - 1))
        merge('A', r0, row - 1)
        for a, b in runs(rows_, lambda r: r['course']): merge('B', r0 + a, r0 + b)
        for a, b in runs(rows_, lambda r: (r['course'], r['sec'])): merge('C', r0 + a, r0 + b)
        for a, b in runs(rows_, lambda r: r['room']): merge('F', r0 + a, r0 + b)
        day_pairs.append((r0, row - 1, pair(date, time)))
    # คอลัมน์ G: ยุบรวมหลายรอบในวันเดียวกันเมื่อเป็นคู่เดิม
    i = 0
    while i < len(day_pairs):
        j = i
        while j + 1 < len(day_pairs) and day_pairs[j + 1][2] == day_pairs[i][2]: j += 1
        for k in range(i + 1, j + 1): ws['G%d' % day_pairs[k][0]] = None
        merge('G', day_pairs[i][0], day_pairs[j][1])
        i = j + 1

# ---------- ตารางกลุ่มวิชาภาษาอังกฤษ ----------
eng = {}
# แยกรายคน ไม่รวมเป็นก้อนตามวิชาอีกแล้ว — แต่ละคนต้องรู้ห้องและตอนของตัวเอง
for x in D.get('engDuties', []):
    eng.setdefault((x['date'], x['time'], rm(str(x.get('room') or '')),
                    NAME[x['pid']]), []).extend(x.get('secs') or [x['code']])
if eng:
    ws.row_dimensions[row].height = 16.5
    row += 1
    put_title(ENG_HEAD)
    put_title(ENG_NOTE, size=16, h=21.75, bold=False, bottom=med)
    for date in sorted({k[0] for k in eng}):
        put_day(th_date(date))
        keys = sorted(k for k in eng if k[0] == date)
        for i, k in enumerate(keys):
            secs = eng[k]
            code = secs[0].split('/')[0]
            sec_txt = ', '.join(x.split('/')[1] for x in secs)
            # ห้องตามคำสั่งของเขา ไม่กำกับเรื่อง PSB1101 ปิดใช้งาน — แจ้งคณะมนุษยศาสตร์ไปแล้ว
            put_row((k[1], code, sec_txt, k[2], None, k[3], None),
                    first=True, last=True)

# ตั้งค่าหน้ากระดาษแบบเดียวกับเล่มของผู้ดูแล: A4 แนวตั้ง ย่อให้พอดีความกว้าง
ws.page_setup.paperSize = ws.PAPERSIZE_A4
ws.page_setup.orientation = 'portrait'
ws.sheet_properties.pageSetUpPr.fitToPage = True
ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
ws.page_margins.left = ws.page_margins.right = 0.236
ws.page_margins.top = ws.page_margins.bottom = 0.748

wb.save(OUT)

nrow = sum(len(v) for v in blocks.values())
print('เขียน %s' % OUT)
print('วันสอบ %d วัน · ช่วงสอบ %d ช่วง · แถวห้อง-ตอน %d แถว · เวรพนักงาน %d ใบ'
      % (len({d for d, t in blocks}), len(blocks), nrow,
         sum(1 for x in D['duties'] if x['role'] == 'proctor')))
print('ตารางภาษาอังกฤษ %d รายการ' % len(eng))
miss = sorted({s['teacher'] for v in D['rooms'].values() for s in v
               if s.get('facultyHere') and s.get('teacher')
               and teacher_short(s['teacher']) == s['teacher'].split()[0]})
if miss: print('ยังไม่มีคำนำหน้า: %s' % ' · '.join(miss))
