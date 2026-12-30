# -*- coding: utf-8 -*-
"""สร้าง "คำสั่งแต่งตั้งกรรมการคุมสอบ รายบุคคล" ของรอบกลางภาค 2/2569

เป็นฝาแฝดของ build_order_docx.py (รอบปลายภาค 1/2569) แต่อ่านจากไฟล์รอบ 2
รอบ 1 ปิดไปแล้วและห้ามรันซ้ำ จึงแยกไฟล์กันไว้ ไม่แก้ของเดิม

แม่แบบ: ใช้ไฟล์คำสั่งรอบ 1 ที่เคยออกไปแล้วเป็นแม่แบบ คัดลอกบล็อกของคนแรกมา
ทั้งก้อน (25 องค์ประกอบ) แล้วเปลี่ยนเฉพาะชื่อ สังกัด ตาราง และข้อความที่ผูกกับรอบ
ฟอนต์ ระยะ และการจัดหน้าชิดขอบสองข้างแบบไทยจึงเหมือนต้นฉบับโดยไม่ต้องตั้งใหม่

⚠️ ของเดิมไม่เคยแก้บรรทัด "สังกัดคณะ/ภาควิชา" เลย ทุกคนในคำสั่งรอบ 1 จึงขึ้น
   สังกัดเดียวกันหมดตามแม่แบบ ตัวนี้แก้ให้ถูกรายคนแล้ว

⚠️ เลขที่คำสั่งและวันที่สั่งเติมครบแล้ว คือ 201/2569 ลงวันที่ 15 พฤศจิกายน 2569

วิธีแปลงเวรเป็น "ห้องที่คุมสอบ" (คำสั่งพูดถึงกรรมการคุมสอบอย่างเดียว ไม่มีบทบาทอื่น)
  • คุมสอบ / อาจารย์ประจำวิชา → ห้องของตัวเอง
  • จ่ายข้อสอบ               → ห้องที่มีนักศึกษามากที่สุดในช่วงนั้น (ในโซนเดียวกัน)
  • เปิดห้อง เฉพาะช่วงเช้า/เย็น → ห้องที่มีนักศึกษารองลงมา และต้องไม่ซ้ำกับห้องข้างบน
    (ช่วงกลางวันเป็นเวลาทำงานปกติ ไม่นับ) ถ้าช่วงนั้นมีห้องสอบห้องเดียว ให้เข้าห้องเดียวกันได้
  ถ้าช่วงนั้นมีห้องของตัวเองอยู่แล้ว ใช้ห้องนั้น ไม่เพิ่มซ้ำ

วิชาที่สอบออนไลน์ (140104) ไม่เข้าคำสั่ง — อาจารย์ดูแลเอง ไม่มีกรรมการคุมสอบ
ที่นั่ง on-site ของวิชานั้นก็ไม่เข้า เพราะคณะกันห้องให้เฉย ๆ ไม่ได้ส่งคนไปคุม
"""
import json, copy, re, shutil, zipfile, os, sys, datetime
import xml.etree.ElementTree as ET

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
ns = {'w': W}
ET.register_namespace('w', W)
HERE = os.path.dirname(os.path.abspath(__file__))
TPL = sys.argv[1] if len(sys.argv) > 1 else \
      os.path.join(HERE, 'คำสั่งกรรมการคุมสอบรายบุคคล_ปลายภาค1-2569_ฉบับจัดทำ.docx')
OUT = 'คำสั่งกรรมการคุมสอบรายบุคคล_กลางภาค2-2569.docx'

# หลังล็อกร่างแล้ว ใบคำสั่งต้องขึ้นชื่อคนที่ทำเวรจริง จึงอ่านตารางหลังแลกถ้ามี
# (สแตคไม่เกี่ยวกับแฟ้มนี้ — อยู่ใน locked_mid.json ที่ไม่ขยับตามการแลก)
_SRC = os.path.join(HERE, 'opt_output_MID.final.json')
if not os.path.exists(_SRC): _SRC = os.path.join(HERE, 'opt_output_MID.json')
out_ = json.load(open(_SRC, encoding='utf-8'))
inp = json.load(open(os.path.join(HERE, 'opt_input_MID.json'), encoding='utf-8'))
ALIAS = json.load(open(os.path.join(HERE, '../_data/name_aliases.json'), encoding='utf-8'))

fin = out_['duties']
contacts = inp['contacts']
ZONE = {r['code']: r.get('zone', '') for r in inp['rooms']}
ONLINE_CODES = {str(o.get('course')) for o in (out_.get('online_courses') or [])}

THAI_DAY = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']
THAI_MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
            'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
PREFIX = ('ผศ.ดร.', 'รศ.ดร.', 'อ.ดร.', 'ศ.ดร.', 'ผศ.', 'รศ.', 'ศ.', 'อ.', 'ดร.',
          'นางสาว', 'นาง', 'นาย')
ROOMNAME = {'AUD50': 'ห้องประชุมใหญ่ อาคาร 50 ปีฯ'}

# ── ข้อความที่ผูกกับรอบ ──
ROUND_TEXT = {
    4: 'เรื่อง แต่งตั้งกรรมการคุมสอบกลางภาค ประจำภาคการศึกษาที่ 2 ปีการศึกษา 2569',
    # เลขที่คำสั่ง 201/2569 ผู้ดูแลยืนยันเมื่อ 30 ธ.ค. 2569 (คำสั่ง 204/2569 ไม่เกี่ยวกับใบนี้)
    # ปีเป็น 2569 ไม่ใช่ 2570 เพราะคำสั่งออกเดือนพฤศจิกายน 2569 แม้วันสอบจะเป็นมกราคม 2570
    2: 'ที่ 201/2569',
    # วันเดือนปีมาจากตัวคำสั่งจริง ผู้ดูแลยืนยันวันที่ 15 เมื่อ 30 ธ.ค. 2569
    # ปีเป็น 2569 เพราะคำสั่งออกพฤศจิกายน 2569 แม้วันสอบจะเป็นมกราคม 2570
    18: 'สั่ง ณ วันที่ 15 พฤศจิกายน พ.ศ. 2569',
}
BODY_PARA = (
    'ตามที่มหาวิทยาลัยเชียงใหม่ได้กำหนดวันสอบกลางภาค ประจำภาคการศึกษาที่ 2 '
    'ปีการศึกษา 2569 ระหว่างวันที่ 18 – 24 มกราคม พ.ศ. 2570 เพื่อให้การสอบกลางภาค '
    'ประจำภาคการศึกษาที่ 2 ปีการศึกษา 2569 ดำเนินไปด้วยความเรียบร้อย '
    'อาศัยอำนาจตามความในมาตรา 40 แห่งพระราชบัญญัติมหาวิทยาลัยเชียงใหม่ พ.ศ.2551 '
    'ประกอบกับข้อ 6 และข้อ 23 แห่งข้อบังคับมหาวิทยาลัยเชียงใหม่ว่าด้วยชื่อตำแหน่ง '
    'คุณสมบัติเฉพาะตำแหน่ง วาระการดำรงตำแหน่ง การพ้นจากตำแหน่ง '
    'และอำนาจและหน้าที่ของรองอธิการบดี ผู้ช่วยอธิการบดี หัวหน้าส่วนงาน '
    'รองหัวหน้าส่วนงาน และตำแหน่งบริหารอื่นในส่วนงานวิชาการและส่วนงานอื่น พ.ศ.2566 '
    'คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ จึงแต่งตั้งบุคคลผู้มีรายชื่อต่อไปนี้ '
    'เป็นกรรมการคุมสอบตามวัน – เวลา และสถานที่ที่ปรากฏในตาราง '
    'และให้นักศึกษาทุกคนปฏิบัติ ดังนี้')


def day_text(iso):
    d = datetime.date.fromisoformat(iso)
    return '%s %d %s %d' % (THAI_DAY[d.weekday()], d.day, THAI_MON[d.month - 1], d.year + 543)


def room_text(code):
    if code in ROOMNAME:
        return ROOMNAME[code]
    m = re.match(r'^(PSB|HB)(\d+)$', code)
    if m:
        return '%s %s' % (m.group(1), m.group(2))
    if code.startswith('ECON'):
        return 'คณะเศรษฐศาสตร์'
    return code


def plain_name(full):
    n = (full or '').strip()
    for p in PREFIX:
        if n.startswith(p):
            n = n[len(p):]
            break
    return n.strip()


# ── สังกัดของแต่ละคน ──
# อาจารย์ที่ดึงมาจากทะเบียนใช้อีเมลสมมติ reg:ชื่อ จึงไม่มีสังกัดติดมา
# ต้องจับคู่กลับไปหาสมุดรายชื่อคณะด้วยชื่อที่ตัดคำนำหน้าออกแล้ว
def norm(n):
    return re.sub(r'[\s\u0e31-\u0e3a\u0e47-\u0e4e]', '', plain_name(n)).lower()


BY_PLAIN = {}
for em_, v_ in contacts.items():
    if not em_.startswith('reg:') and v_.get('Unit'):
        BY_PLAIN.setdefault(norm(v_.get('Name')), em_)
ALIAS_TO = {norm(a['from']): a['to'] for a in ALIAS['aliases']}


def unit_of(em):
    v = contacts.get(em, {})
    if v.get('Unit'):
        return v['Unit']
    key = norm(v.get('Name', em))
    other = ALIAS_TO.get(key) or BY_PLAIN.get(key)
    return contacts.get(other, {}).get('Unit', '') if other else ''


def is_outside_faculty(em):
    return 'ต่างคณะ' in str(contacts.get(em, {}).get('Unit') or '')


# ── ห้องของแต่ละช่วง: มีกี่คน และวิชาอะไรบ้าง ──
slot_rooms = {}            # (วัน, เวลาเริ่ม) -> {ห้อง: {'n': นศ., 'secs': [(วิชา, ตอน)]}}
for a in out_['allocations']:
    if a.get('noDuty') or not a.get('room') or a['room'] in ('online', ''):
        continue
    subs = list(zip(str(a['course']).split('+'), str(a['sec']).split('+')))
    if all(c in ONLINE_CODES for c, _ in subs):
        continue
    s = slot_rooms.setdefault((a['date'], a['start']), {})
    e = s.setdefault(a['room'], {'n': 0, 'secs': []})
    e['n'] += int(a.get('students') or 0)
    for c, sec in subs:
        if (c, sec) not in e['secs']:
            e['secs'].append((c, sec))


# ตอนที่โผล่มาหลังล็อกและคณะจัดกรรมการให้ ไม่ได้อยู่ใน allocations
# แต่ใบเบิกอ่านวิชา-ตอนของห้องจากตารางนี้ ถ้าไม่เติมไว้ช่องวิชาจะเป็นขีด
_GST = os.path.join(HERE, '../_data/guest_sections_2-2569.json')
if os.path.exists(_GST):
    for _g in json.load(open(_GST, encoding='utf-8'))['sections']:
        # อาจารย์ประจำวิชาคุมเองก็ต้องรู้ว่าห้องนั้นสอบวิชาอะไร ไม่ใช่แค่ตอนที่คณะจัดกรรมการให้
        if not _g.get('ourStaff') and not _g.get('facultyProctor'):
            continue
        _e = slot_rooms.setdefault((_g['date'], _g['start']), {}) \
                       .setdefault(_g['room'], {'n': 0, 'secs': []})
        _e['n'] += int(_g.get('students') or 0)
        if (_g['code'], _g['sec']) not in _e['secs']:
            _e['secs'].append((_g['code'], _g['sec']))


def ranked(date, start, zone):
    """ห้องในช่วงนั้น เรียงจากคนมากไปน้อย — จำกัดเฉพาะโซนเดียวกันถ้ารู้โซน"""
    rooms = slot_rooms.get((date, start), {})
    items = [(rm, v) for rm, v in rooms.items() if not zone or ZONE.get(rm, '') == zone]
    if not items:
        items = list(rooms.items())
    return [rm for rm, v in sorted(items, key=lambda kv: (-kv[1]['n'], kv[0]))]


# ── เวรของแต่ละคน → ห้องที่ต้องเขียนลงคำสั่ง ──
by_person = {}
for d in sorted(fin, key=lambda x: (x['email'], x['date'], x['start'])):
    if is_outside_faculty(d['email']):
        continue                                       # อาจารย์ต่างคณะไม่รับคำสั่ง
    key = (d['date'], d['start'])
    rows = by_person.setdefault(d['email'], {})
    role, room = d['role'], d.get('room') or ''
    if role in ('คุมสอบ', 'อาจารย์คุมวิชาตนเอง'):
        if room:
            rows[key] = room                           # ห้องของตัวเอง ชนะทุกกรณี
    elif role == 'จ่ายข้อสอบ':
        order = ranked(d['date'], d['start'], d.get('zone', ''))
        if order:
            rows.setdefault(key, order[0])
    elif role == 'เปิดห้อง' and d['period'] != 'P2':
        order = ranked(d['date'], d['start'], '')
        taken = {rows.get(key)}
        # ห้ามซ้ำกับห้องที่คนจ่ายข้อสอบของช่วงนั้นได้ไป
        dist_rooms = set()
        for x in fin:
            if (x['role'] == 'จ่ายข้อสอบ' and x['date'] == d['date']
                    and x['start'] == d['start']):
                o2 = ranked(x['date'], x['start'], x.get('zone', ''))
                if o2:
                    dist_rooms.add(o2[0])
        # ปกติเอาห้องที่รองลงมา แต่ถ้าช่วงนั้นมีห้องสอบห้องเดียว
        # ก็ให้เข้าห้องเดียวกับคนกระจายข้อสอบได้ ไม่ต้องเว้นว่าง
        pick = next((r for r in order if r not in dist_rooms and r not in taken), None)
        if not pick and len(order) == 1:
            pick = order[0]
        if pick:
            rows.setdefault(key, pick)

# ── ตรวจก่อนออกเอกสาร: ห้ามมีใครไม่มีสังกัด ──
_nounit = sorted({contacts.get(e, {}).get('Name', e) for e in by_person
                  if by_person[e] and not unit_of(e)})
if _nounit:
    raise SystemExit(
        'หาสังกัดของคนเหล่านี้ไม่เจอ จึงออกคำสั่งไม่ได้ — เติมที่ _data/name_aliases.json:\n  '
        + '\n  '.join(_nounit))

if __name__ != 'ord_':
    # ── ประกอบเอกสาร ──
    work = os.path.join(os.environ.get('TMPDIR', '/tmp'), '_order_mid_build')
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(work)
    with zipfile.ZipFile(TPL) as z:
        z.extractall(work)
    tree = ET.parse(os.path.join(work, 'word/document.xml'))
    body = tree.getroot().find('w:body', ns)
    els = list(body)
    BLOCK = [copy.deepcopy(e) for e in els[:25]]      # หนึ่งคน = 25 องค์ประกอบ
    sectPr = els[-1]
    NAME_I, UNIT_I, TBL_I = 13, 14, 15
    ROW_TPL = copy.deepcopy(BLOCK[TBL_I].findall('w:tr', ns)[1])

    def set_line(p, text):
        """เขียนข้อความทั้งย่อหน้าใหม่ โดยเก็บรูปแบบของ run แรกไว้"""
        runs = p.findall('w:r', ns)
        if not runs:
            return
        for r in runs[1:]:
            p.remove(r)
        first = True
        for tnode in runs[0].iter('{%s}t' % W):
            tnode.text = text if first else ''
            tnode.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
            first = False

    def set_cell(tc, lines):
        ps = tc.findall('w:p', ns)
        base = copy.deepcopy(ps[0])
        for p in ps:
            tc.remove(p)
        for ln in (lines or ['']):
            p = copy.deepcopy(base)
            runs = p.findall('w:r', ns)
            for r in runs[1:]:
                p.remove(r)
            for tnode in runs[0].iter('{%s}t' % W):
                tnode.text = ln
                tnode.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
            tc.append(p)

    people = sorted(by_person, key=lambda e: (contacts.get(e, {}).get('Type') != 'faculty',
                                              plain_name(contacts.get(e, {}).get('Name', e))))
    for e in body[:]:
        body.remove(e)
    made = 0
    for em in people:
        rows = sorted(by_person[em].items())
        if not rows:
            continue
        blk = [copy.deepcopy(x) for x in BLOCK]
        for i, text in ROUND_TEXT.items():
            set_line(blk[i], text)
        set_line(blk[6], BODY_PARA)
        runs = blk[NAME_I].findall('w:r', ns)
        for tnode in runs[-1].iter('{%s}t' % W):
            tnode.text = plain_name(contacts.get(em, {}).get('Name', em))
        set_line(blk[UNIT_I], 'สังกัดคณะ/ภาควิชา %s' % unit_of(em))
        tbl = blk[TBL_I]
        for tr in tbl.findall('w:tr', ns)[1:]:
            tbl.remove(tr)
        for i, ((date, start), room) in enumerate(rows, 1):
            tr = copy.deepcopy(ROW_TPL)
            tcs = tr.findall('w:tc', ns)
            info = slot_rooms.get((date, start), {}).get(room, {'secs': []})
            end = next((d['end'] for d in fin if d['date'] == date and d['start'] == start), '')
            set_cell(tcs[0], [str(i)])
            set_cell(tcs[1], [day_text(date)])
            set_cell(tcs[2], ['%s - %s' % (start, end)])
            set_cell(tcs[3], [room_text(room)])
            set_cell(tcs[4], ['%s %s 000' % (c, s) for c, s in info['secs']] or ['-'])
            tbl.append(tr)
        for x in blk:
            body.append(x)
        made += 1
    body.append(sectPr)
    tree.write(os.path.join(work, 'word/document.xml'), encoding='UTF-8', xml_declaration=True)

    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
        for root, _, files in os.walk(work):
            for f in files:
                full = os.path.join(root, f)
                z.write(full, os.path.relpath(full, work))
    print('ออกคำสั่ง %d คน → %s' % (made, OUT))
    print('  อาจารย์ %d · พนักงาน %d'
          % (sum(1 for e in people if contacts.get(e, {}).get('Type') == 'faculty'),
             sum(1 for e in people if contacts.get(e, {}).get('Type') != 'faculty')))
    print('  เลขที่คำสั่ง 201/2569 · สั่ง ณ วันที่ 15 พฤศจิกายน 2569')
