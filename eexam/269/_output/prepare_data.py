#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
เตรียมข้อมูลจริง (examdata.xlsx + stack_frequency.csv) ให้พร้อมป้อนให้ Node
(run_optimizer.js) ซึ่งเรียกฟังก์ชันจริงจาก Optimizer.js/Optimize.js

สมมติฐานที่ใช้เฉพาะรันนี้ (ตามคำขอ ไม่ลงระบบ):
  1) วิชาที่อาจารย์ตอบไม่ตรงกันในระดับตอน (needsChoice) แต่มีอย่างน้อย 1 ตอนตอบ
     "สอบในตาราง" (central) -> ถือว่า "สอบในตาราง" ทั้งวิชา (ทุกตอน Include=TRUE)
  2) เกตุดาว (ketdao.l@cmu.ac.th) ออกจากพนักงานแล้ว -> ตัดออกจาก DISTRIBUTOR_POOL
     ของรอบนี้ (ประวัติเดิมใน stack ไม่แตะ)
"""
import json
import re
import sys
import openpyxl

SRC = '../_data/examdata.xlsx'
SESSION = '1/2569-FINAL'
TERM = '1/2569'
# รูปแบบที่จะรัน — ว่าง = ตามที่เป็นอยู่จริง, A/B/C/D = ทางเลือกใน admin_actions.json
SCENARIO = (sys.argv[1] if len(sys.argv) > 1 else '').strip().upper()
OUT = 'opt_input%s.json' % (('_' + SCENARIO) if SCENARIO else '')

CENTRAL = 'central'

wb = openpyxl.load_workbook(SRC, read_only=True, data_only=True)


def rows(sheet):
    ws = wb[sheet]
    it = ws.iter_rows(values_only=True)
    header = [str(h) if h is not None else '' for h in next(it)]
    out = []
    for r in it:
        if all(v is None for v in r):
            continue
        d = {}
        for h, v in zip(header, r):
            if h == '':
                continue
            if h in d:  # คอลัมน์ชื่อซ้ำ (มีในไฟล์จริง) เก็บอันแรกพอ
                continue
            d[h] = v
        out.append(d)
    return out


def code_(v):
    if v is None:
        return ''
    s = str(v).strip()
    if s.endswith('.0') and s.replace('.0', '', 1).replace('-', '', 1).isdigit():
        s = s.split('.')[0]
    return s


def pad3_(v):
    s = code_(v)
    if s == '':
        return ''
    return s if len(s) >= 3 else ('000' + s)[-3:]


def ymd_(v):
    if v is None or v == '':
        return ''
    if hasattr(v, 'strftime'):
        return v.strftime('%Y-%m-%d')
    return str(v).strip()[:10]


def hm_(v):
    if v is None or v == '':
        return ''
    if hasattr(v, 'strftime'):
        return v.strftime('%H:%M')
    return str(v).strip()[:5]


# ── โหลดชีตที่ต้องใช้ ──
responses_all = rows('Exam_Responses')
responses = [r for r in responses_all if str(r.get('Session_ID', '')).strip() == SESSION]

schedules = {}
for r in rows('Schedules'):
    if str(r.get('Session_ID', '')).strip() == SESSION:
        schedules[str(r.get('Section_Key', '')).strip()] = r

courses_by_key = {}
for r in rows('Courses_Import'):
    if str(r.get('Session_ID', '')).strip() != TERM:
        continue
    k = code_(r.get('Course_Code')) + '|' + pad3_(r.get('Sec')) + '|' + pad3_(r.get('Lab'))
    courses_by_key[k] = r

roster_by_key = {}
for r in rows('Students_Import'):
    if str(r.get('Session_ID', '')).strip() != TERM:
        continue
    k = code_(r.get('Course_Code')) + '|' + pad3_(r.get('Sec')) + '|' + pad3_(r.get('Lab'))
    roster_by_key.setdefault(k, []).append({
        'id': code_(r.get('Student_ID')),
        'name': str(r.get('Name') or '').strip(),
    })

excluded = {}
for r in rows('Section_Exclusions'):
    if str(r.get('Active', '')).upper() == 'TRUE':
        excluded[str(r.get('Section_Key', '')).strip()] = r.get('Reason') or 'ถูกคัดออก'

contacts_rows = rows('Contacts')

# ── กฎตัดสินชุดเดียวกับ Etl.js (พอร์ตมาตรง ๆ ไม่ใช่กฎเฉพาะรันนี้) ──
# ทุกอย่างในบล็อกนี้มีคู่แฝดอยู่ใน ../Etl.js — ถ้าแก้ที่นั่นต้องแก้ที่นี่ด้วย
# ไม่มีรหัสวิชาอยู่ในเงื่อนไขไหนเลย ของที่เป็นการตัดสินใจของคนอยู่ใน admin_actions.json

regular_slots = set()
for r in rows('Regular_Exam_Schedule'):
    if str(r.get('Term_ID', '')).strip() != TERM:
        continue
    k = ymd_(r.get('Exam_Date')) + '|' + hm_(r.get('Start_Time')) + '|' + hm_(r.get('End_Time'))
    if len(k) > 2:
        regular_slots.add(k)


def on_regular_grid(key):
    """ตอนนี้ถูกจัดลงช่องมาตรฐานของทะเบียนไหม (ต้องตรงทั้งวัน+เริ่ม+จบ)

    ⛔ รับเฉพาะแถวที่ทะเบียนประกาศจริง — แถว proposed ยังเป็นแค่ข้อเสนอ
       กฎนี้ใช้กับตอนที่อาจารย์ไม่ได้ตอบอะไรเลย ถ้ารับ proposed ด้วย
       เท่ากับดึงเข้าสอบกลางโดยไม่มีหลักฐานสักฝั่ง
    """
    sc = schedules.get(key)
    if not sc or not sc.get('Exam_Date'):
        return False
    if str(sc.get('Status') or '').strip() != 'confirmed_by_registrar':
        return False
    return (ymd_(sc['Exam_Date']) + '|' + hm_(sc.get('Start_Time')) + '|' +
            hm_(sc.get('End_Time'))) in regular_slots


SLOT_OWNER = {'ตามตารางทะเบียน': 'registrar', 'เลือกวัน/เวลาเอง': 'instructor',
              'ตามที่อาจารย์กรอก': 'instructor', 'ตามวิชา': 'course'}
SLOT_PICK_REG, SLOT_PICK_INS, SLOT_PICK_OWN = 'ตามตารางทะเบียน', 'ตามที่อาจารย์กรอก', 'ผู้ดูแลกำหนดเอง'


def pick_slot(confirmed, reg, req, pick, own=None):
    """เจ้าของวันเวลาคือคนที่อาจารย์กดเลือกไว้เอง — ไม่ลากทุกตอนไปลงตารางทะเบียน"""
    owner = SLOT_OWNER.get(str(confirmed or '').strip(), '')
    differs = bool(reg and req) and reg != req
    if pick == SLOT_PICK_OWN and own:
        return own, 'admin', owner, differs
    if pick == SLOT_PICK_REG and reg:
        return reg, 'registrar', owner, differs
    if pick == SLOT_PICK_INS and req:
        return req, 'instructor', owner, differs
    if owner == 'instructor' and req:
        return req, 'instructor', owner, differs
    if owner == 'registrar' and reg:
        return reg, 'registrar', owner, differs
    if reg:
        return reg, 'registrar', owner, differs
    if req:
        return req, 'instructor', owner, differs
    return None, '', owner, False


def slot_of(r, pick='', own=None):
    key = str(r.get('Section_Key')).strip()
    sc = schedules.get(key)
    reg = ((ymd_(sc['Exam_Date']), hm_(sc.get('Start_Time')), hm_(sc.get('End_Time')))
           if sc and sc.get('Exam_Date') else None)
    req = ((ymd_(r.get('Requested_Exam_Date')), hm_(r.get('Requested_Start_Time')),
            hm_(r.get('Requested_End_Time'))) if r.get('Requested_Exam_Date') else None)
    use, frm, owner, differs = pick_slot(r.get('Schedule_Confirmed'), reg, req, pick, own)
    src = {'admin': 'ผู้ดูแลกำหนดเอง', 'instructor': 'อาจารย์กรอกเอง'}.get(
        frm, ('Regular_Exam_Schedule' if on_regular_grid(key) else 'Schedules') if frm else '')
    return {'use': use, 'src': src, 'owner': owner, 'reg': reg, 'req': req, 'differs': differs}


# ── สิ่งที่ผู้ดูแลกดเอง (เก็บเป็นข้อมูล มี log ครบ ไม่ใช่เงื่อนไขในโค้ด) ──
with open('admin_actions.json', encoding='utf-8') as f:
    ADMIN = json.load(f)
admin_choice = {str(x['Course_Code']): x for x in ADMIN.get('course_choices', [])}
admin_override = {str(x['Section_Key']): x for x in ADMIN.get('section_overrides', [])}
admin_slot = {str(x['Section_Key']): x for x in ADMIN.get('slot_decisions', [])}
# อาจารย์ผู้รับผิดชอบที่ผู้ดูแลกรอกให้ — ต้นทางบางตอนไม่มีชื่ออาจารย์มาเลย
# ถ้าปล่อยว่าง ตอนนั้นจะไม่มี "อาจารย์คุมวิชาตนเอง" แล้วต้องใช้พนักงานเต็มโควตา
admin_instructor = {str(x['Section_Key']): x for x in ADMIN.get('instructor_overrides', [])}
# ห้องที่ผู้ดูแลล็อกให้ตอนนั้นเอง — ระบบจะไม่เลือกห้องใหม่ให้
admin_rooms = {str(x['Section_Key']): list(x['Rooms']) for x in ADMIN.get('room_locks', [])}
# คนคุมสอบที่ผู้ดูแลตกลงกับเจ้าตัวไว้แล้ว — ระบบต้องลงตามนั้น
admin_staff = {str(x['Section_Key']): [str(e).lower() for e in x['Staff']]
               for x in ADMIN.get('staff_locks', [])}

# ทางเลือกที่กำลังเทียบกันอยู่ — ทับคำตัดสินปกติเฉพาะตอนที่ระบุ
SC = (ADMIN.get('scenarios', {}) or {}).get(SCENARIO, {}) if SCENARIO else {}
for mv in SC.get('slot_moves', []):
    admin_slot[str(mv['Section_Key'])] = {'Decision': 'ผู้ดูแลกำหนดเอง',
                                          'Custom_Slot': mv['Slot'],
                                          'Reason': '[' + SCENARIO + '] ' + mv.get('Reason', '')}
scenario_drop = {str(x['Section_Key']): x.get('Reason', '')
                 for x in SC.get('drop_sections', [])}
# ตอนที่ถูกกำหนดให้ไปสอบที่ตึกคณะอื่น — ใช้ได้เฉพาะห้องในโซนนั้น
scenario_zone = {str(x['Section_Key']): x for x in SC.get('zone_locks', [])}


def parse_slot_text(t):
    import re
    m = re.match(r'^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$', str(t or '').strip())
    return (m.group(1), hm_(m.group(2)), hm_(m.group(3))) if m else None


# ── รอบที่ 1: สรุปคำตอบรายวิชา ──
by_course = {}
for r in responses:
    by_course.setdefault(code_(r.get('Course_Code')), []).append(r)

decision = {}
for c, secs in by_course.items():
    nCentral = nOther = nBlank = nRegular = nSameSlot = 0
    for sx in secs:
        m = str(sx.get('Exam_Mode') or '').strip()
        if m == CENTRAL:
            nCentral += 1
        elif m:
            nOther += 1
    # หลักฐาน "ทะเบียนจัดช่องให้" ใช้ได้เฉพาะเมื่อไม่มีใครในวิชาเดียวกันตอบค้าน
    trust_grid = (nOther == 0)
    for sx in secs:
        if str(sx.get('Exam_Mode') or '').strip():
            continue
        if trust_grid and on_regular_grid(str(sx.get('Section_Key')).strip()):
            nRegular += 1
        else:
            nBlank += 1

    # ช่องสอบของวิชา — ใช้ "ช่องที่ตอนนั้นใช้จริง" ไม่ใช่แถวทะเบียนอย่างเดียว
    central_slot, slot_conflict = None, False
    for sx in secs:
        m = str(sx.get('Exam_Mode') or '').strip()
        k = str(sx.get('Section_Key')).strip()
        if not (m == CENTRAL or (not m and trust_grid and on_regular_grid(k))):
            continue
        use = slot_of(sx)['use']
        if not use:
            continue
        if central_slot is None:
            central_slot = use
        elif central_slot != use:
            slot_conflict = True
    if slot_conflict:
        central_slot = None

    # ตอบว่าจัดสอบเอง แต่ทะเบียนจัดช่องเดียวกับตอนที่สอบกลางเป๊ะ -> ร่วมสอบด้วย
    # ⛔ ยกเว้น no_exam เด็ดขาด — "ไม่มีสอบ" หักล้างด้วยตารางไม่ได้
    if central_slot:
        for sx in secs:
            m = str(sx.get('Exam_Mode') or '').strip()
            if not m or m == CENTRAL or m == 'no_exam':
                continue
            sc = schedules.get(str(sx.get('Section_Key')).strip())
            if not sc or not sc.get('Exam_Date'):
                continue
            if (ymd_(sc['Exam_Date']), hm_(sc.get('Start_Time')), hm_(sc.get('End_Time'))) != central_slot:
                continue
            nSameSlot += 1
            nOther -= 1

    central_side = nCentral + nRegular + nSameSlot
    hasCentral = central_side > 0
    allCentral = hasCentral and nOther == 0 and nBlank == 0 and nRegular == 0 and nSameSlot == 0
    needsChoice = hasCentral and (nOther > 0 or nBlank > 0 or nRegular > 0 or nSameSlot > 0)
    decision[c] = {
        'course': c, 'title': secs[0].get('Course_Title'), 'sections': len(secs),
        'nCentral': nCentral, 'nOther': nOther, 'nBlank': nBlank,
        'nRegular': nRegular, 'nSameSlot': nSameSlot,
        'centralSlot': list(central_slot) if central_slot else None,
        'hasCentral': hasCentral, 'allCentral': allCentral, 'needsChoice': needsChoice,
        'majority': CENTRAL if central_side >= nOther else 'other',
        'choice': (admin_choice.get(c) or {}).get('Choice', ''),
        'choice_reason': (admin_choice.get(c) or {}).get('Reason', ''),
    }


def cluster_of(mode, dec, key):
    if mode == CENTRAL:
        return CENTRAL, False, ''
    if mode:
        if mode != 'no_exam' and dec['centralSlot']:
            sc = schedules.get(key)
            if sc and sc.get('Exam_Date') and \
               [ymd_(sc['Exam_Date']), hm_(sc.get('Start_Time')), hm_(sc.get('End_Time'))] == dec['centralSlot']:
                return CENTRAL, True, 'ช่องเดียวกับวิชา'
        return 'other', False, ''
    if dec['nOther'] == 0 and on_regular_grid(key):
        return CENTRAL, True, 'ตารางทะเบียน'
    return dec['majority'], True, 'เสียงส่วนใหญ่'


# ── รอบที่ 2: แตกเป็นรายตอน + ตัดสิน Include ──
sections_out = []
override_log = []
slot_conflict_log = []
skipped_no_schedule = []
skipped_no_students = []
borrowed_schedule_log = []

for r in responses:
    key = str(r.get('Section_Key')).strip()
    c = code_(r.get('Course_Code'))
    sec, lab = pad3_(r.get('Sec')), pad3_(r.get('Lab'))
    dec = decision[c]
    mode = str(r.get('Exam_Mode') or '').strip()
    if excluded.get(key):
        continue
    if key in scenario_drop:       # ตัดออกตามรูปแบบที่กำลังเทียบ (เช่น ยกไปสอบนอกคณะ)
        continue

    ad = admin_slot.get(key) or {}
    pick = ad.get('Decision', '')
    own = parse_slot_text(ad.get('Custom_Slot'))
    sl = slot_of(r, pick, own)
    date = st = en = ''
    src = ''
    if sl['use']:
        date, st, en = sl['use']
        src = sl['src']

    cl, assumed, why = cluster_of(mode, dec, key)
    ovr = (admin_override.get(key) or {}).get('Override', '')
    # ลำดับความสำคัญ: override รายตอน > คำตัดสินระดับวิชา > เงื่อนไขอัตโนมัติ
    # คำตัดสินที่ผู้ดูแลบันทึกไว้ต้องมีผลเสมอ ไม่ใช่มีผลเฉพาะตอน needsChoice = TRUE
    # (ดู includeOf_ ใน Etl.js — เคส 127303 ที่ไม่มีใครตอบเลย)
    ch = str(dec.get('choice') or '').strip()
    if ovr:
        include = (ovr == 'เอาเข้า')
    elif ch and ch != CENTRAL:
        include = False
    else:
        # คำตัดสินระดับวิชาลบคำตอบของรายตอนไม่ได้ — ต้องยังเกาะกลุ่ม central อยู่
        include = cl == CENTRAL and (dec['allCentral'] or ch == CENTRAL)

    # ช่องของวิชา: ตอนที่ถูกดึงเข้ามา หรือตอบ central แต่ไม่มีวันเลย
    inherited = ''
    cs = dec['centralSlot']
    if cs:
        # "ถูกดึงเข้า" = สุดท้ายแล้วเข้าสอบกลาง ทั้งที่ตัวเองไม่ได้ตอบ central
        # ใช้ผล include ตัวจริง ไม่ใช่เงื่อนไขย่อยที่บังคับว่าต้องไม่ตอบอะไรเลย
        # (ดู pulledIn ใน Etl.js — เคส 128403 ตอน 001 ที่ตอบ self_arranged)
        pulled = include
        pinned = pick in (SLOT_PICK_INS, SLOT_PICK_OWN)
        if mode == CENTRAL and not date:
            inherited = '(ไม่มีตาราง)'
            date, st, en, src = cs[0], cs[1], cs[2], 'ช่องสอบของวิชาเดียวกัน'
        elif mode != CENTRAL and pulled and not pinned and (not date or [date, st, en] != cs):
            inherited = (date + ' ' + st + '-' + en) if date else '(ไม่มีตาราง)'
            date, st, en, src = cs[0], cs[1], cs[2], 'ช่องสอบของวิชาเดียวกัน'
    if inherited:
        borrowed_schedule_log.append({'section_key': key, 'course': c, 'was': inherited,
                                      'date': date, 'start': st, 'end': en})

    if sl['differs'] or inherited or pick:
        slot_conflict_log.append({
            'section_key': key, 'course': c, 'sec': sec, 'title': str(r.get('Course_Title') or ''),
            'mode': mode or '(ไม่ตอบ)', 'confirmed': str(r.get('Schedule_Confirmed') or '(ไม่ได้เลือก)'),
            'registrar': ' '.join([sl['reg'][0], sl['reg'][1] + '-' + sl['reg'][2]]) if sl['reg'] else '(ไม่มี)',
            'instructor': ' '.join([sl['req'][0], sl['req'][1] + '-' + sl['req'][2]]) if sl['req'] else '(ไม่มี)',
            'used': (date + ' ' + st + '-' + en) if date else '(ไม่มี)', 'used_source': src,
            'why': ('ผู้ดูแลตัดสินทับ' if pick else
                    ('ถูกดึงเข้าสอบกลาง จึงใช้ช่องของวิชา' if inherited else
                     ('อาจารย์เลือกวัน/เวลาเอง' if sl['owner'] == 'instructor'
                      else ('อาจารย์ให้ยึดตารางทะเบียน' if sl['owner'] == 'registrar'
                            else 'ไม่ได้เลือกไว้ — ใช้ลำดับสำรอง')))),
            'admin_decision': pick, 'admin_reason': ad.get('Reason', ''), 'include': include,
        })

    if not include:
        continue
    if assumed or ovr:
        override_log.append({
            'course': c, 'title': dec['title'], 'section_key': key, 'sec': sec, 'lab': lab,
            'own_mode': mode or '(ไม่ตอบ)', 'why': ovr or why,
            'course_verdict': 'central=%d ทะเบียน=%d ช่องเดียวกัน=%d อื่น=%d ไม่ตอบ=%d' % (
                dec['nCentral'], dec['nRegular'], dec['nSameSlot'], dec['nOther'], dec['nBlank']),
        })

    short_key = c + '|' + sec + '|' + lab
    ci = courses_by_key.get(short_key) or {}
    roster = roster_by_key.get(short_key) or []
    n_use = int(ci.get('Students') or 0) or len(roster)

    if not date or not st or not en:
        skipped_no_schedule.append(key)
        continue
    if not n_use:
        skipped_no_students.append(key)
        continue

    sections_out.append({
        'Section_Key': key, 'Course_Code': c, 'Sec': sec, 'Lab': lab,
        'Course_Title': str(r.get('Course_Title') or ''),
        'Exam_Date': date, 'Start_Time': st, 'End_Time': en, 'Students': n_use,
        'Responsible_Email': (str((admin_instructor.get(key) or {}).get('Responsible_Email')
                                  or r.get('Responsible_Email') or '').strip().lower()),
        '_instructor_from_admin': key in admin_instructor,
        'Include': 'TRUE', '_own_mode': mode or '(ไม่ตอบ)',
        '_assumed': bool(assumed or ovr), '_date_source': src,
        'Room_Zone': (scenario_zone.get(key) or {}).get('Zone', ''),
        '_zone_reason': (scenario_zone.get(key) or {}).get('Reason', ''),
    })

def _flag(v, fallback):
    """ค่าธงที่เว้นว่างได้ — เว้นว่าง = ใช้ค่าสำรอง"""
    if v is None or str(v).strip() == '':
        return 'TRUE' if fallback else 'FALSE'
    return 'TRUE' if (v is True or str(v).strip().upper() == 'TRUE') else 'FALSE'


# ── ตอนเพิ่ม: เดินเข้าท่อเดียวกับตอนปกติ ไม่ใช่แค่ตัวเลขในชีต ──
extras_out, extras_blocked = [], []
for x in ADMIN.get('extra_sections', []):
    if not x.get('Active', True):
        continue
    ekey = 'EXTRA|' + str(x['Extra_ID'])
    row = {
        'Section_Key': ekey, 'Course_Code': code_(x['Course_Code']),
        'Sec': pad3_(x['Sec']), 'Lab': pad3_(x.get('Lab') or '000'),
        'Course_Title': str(x.get('Course_Title') or ''),
        'Exam_Date': ymd_(x.get('Exam_Date')), 'Start_Time': hm_(x.get('Start_Time')),
        'End_Time': hm_(x.get('End_Time')), 'Students': int(x.get('Students_Onsite') or 0),
        'Responsible_Email': str(x.get('Responsible_Email') or '').strip().lower(),
        'Include': 'TRUE', 'Is_Extra': 'TRUE', 'Extra_Kind': str(x.get('Kind') or ''),
        # ขอคนคุม กับ ขอคนเดินส่งข้อสอบ เป็นคนละคำขอ เว้นว่าง = ตาม Counts_As_Central
        'Needs_Invigilation': _flag(x.get('Needs_Invigilator'), x.get('Counts_As_Central')),
        'Needs_Distributor': _flag(x.get('Needs_Distributor'), x.get('Counts_As_Central')),
        '_own_mode': '(ตอนเพิ่ม)', '_assumed': False, '_date_source': 'ผู้ดูแลกำหนดเอง',
        '_extra_id': str(x['Extra_ID']), '_reason': str(x.get('Reason') or ''),
        '_instructor_name': str(x.get('Instructor_Name') or ''),
        '_room_pref': str(x.get('Room_Preference') or ''),
    }
    if not (row['Exam_Date'] and row['Start_Time'] and row['End_Time']) or not row['Students']:
        row['_blocked'] = ('ยังไม่มีวันเวลาสอบ' if not row['Exam_Date'] else 'ยังไม่ได้กรอกจำนวนคน')
        extras_blocked.append(row)
        continue
    extras_out.append(row)
sections_out.extend(extras_out)

roster_out = {}
for s in sections_out:
    if s.get('Is_Extra') == 'TRUE':
        # ⛔ ตอน onsite ไม่แนบรายชื่อ — รู้แค่ว่ามากี่คน ไม่รู้ว่าใครมา
        #    การแปะรายชื่อจะได้ผังที่นั่งที่ดูน่าเชื่อถือแต่ผิด
        roster_out[s['Section_Key']] = []
        continue
    roster_out[s['Section_Key']] = roster_by_key.get(
        s['Course_Code'] + '|' + s['Sec'] + '|' + s['Lab']) or []

overridden_courses = [c for c, d in decision.items() if d['needsChoice']]

# ── วันไม่ว่าง ──────────────────────────────────────────────────────────────
# อ่านจาก admin_actions.json คีย์ "unavailability" ซึ่งมีคอลัมน์ตรงกับชีต
# Unavailability ของจริง (Session_ID · Email · Exam_Date · Period · Reason)
# เหมือนผู้ดูแลกดปุ่ม apiSetUnavailability ทีละแถว ไม่มีรหัสวิชา/ชื่อคนฝังในโค้ดนี้
#
# Exam_Date = '*WEEKEND*' คือทางลัดของผู้ดูแล: กางเป็นทุกวันเสาร์-อาทิตย์ของรอบนี้
# Period ว่าง = ไม่ว่างทั้งวัน (ตรงกับ isBlocked_ ของจริง)
#
# ⚠️ ช่องโหว่ที่แถวพวกนี้ปิดอยู่: ตารางสอบระบบอื่น (เช่น ภาษาอังกฤษพื้นฐาน 001xxx)
#    ไม่ได้อยู่ในฐานข้อมูลเดียวกับเรา optimize จึงมองไม่เห็นและจ่ายเวรทับได้
#    เวรจากระบบอื่นต้องถูกบันทึกเป็นแถว "ไม่ว่าง" เสมอ
import datetime
weekend_dates = sorted({s['Exam_Date'] for s in sections_out
                         if datetime.date.fromisoformat(s['Exam_Date']).isoweekday() >= 6})
unavail_out = {}
unavail_log = []
for row in ADMIN.get('unavailability', []):
    if str(row.get('Session_ID') or SESSION) != SESSION:
        continue
    email = str(row['Email']).strip().lower()
    period = str(row.get('Period') or '')
    raw = str(row.get('Exam_Date') or '').strip()
    dates = weekend_dates if raw == '*WEEKEND*' else ([raw] if raw else [])
    for d in dates:
        unavail_out.setdefault(email + '|' + d, [])
        if period not in unavail_out[email + '|' + d]:
            unavail_out[email + '|' + d].append(period)
        unavail_log.append({'Email': email, 'Name': row.get('Name', ''), 'Exam_Date': d,
                            'Period': period, 'Reason': row.get('Reason', ''),
                            'Source': row.get('Source', ''),
                            'Created_By': row.get('Created_By', ''),
                            'Created_At': row.get('Created_At', '')})

# ── คน: Contacts + EXTRA_PEOPLE + DISTRIBUTOR_POOL (ตัดเกตุดาวออกจากรอบนี้) + OPENER_ROTATION ──
OPENER_ROTATION = ['chanachon.th@cmu.ac.th', 'thiraphan.y@cmu.ac.th']
DISTRIBUTOR_POOL_FULL = [
    'pitcha.k@cmu.ac.th', 'pornchanok.s@cmu.ac.th', 'phusanisa.sai@cmu.ac.th',
    'mathawee.m@cmu.ac.th', 'rungtiwa.p@cmu.ac.th', 'warinthorn.s@cmu.ac.th',
    'atikant.s@cmu.ac.th', 'ketdao.l@cmu.ac.th',
    # พนักงานใหม่ 2 คน — ยังไม่มีอีเมลจริง ใช้ a@/b@cmu.ac.th ชั่วคราวตามที่สั่งไว้ตรง ๆ
    # ⚠️ ต้องกลับมาแก้เป็นอีเมลจริงทันทีที่รู้ ทั้งที่นี่และใน Etl.js ของจริง
    'a@cmu.ac.th',   # นายวชิรวิทย์ สิทธิอาษา
    'b@cmu.ac.th',   # นางสาวภัทรลภา อุพพา
]
KETDAO = 'ketdao.l@cmu.ac.th'
DISTRIBUTOR_POOL = [e for e in DISTRIBUTOR_POOL_FULL if e != KETDAO]  # <<< คำขอ: ตัดเกตุดาวออก

# หัวหน้างานทุกหน่วย (ตำแหน่ง ไม่ใช่ตัวบุคคล) + เลขานุการคณะฯ — ไม่ทำเวรสอบใด ๆ เลย
NO_EXAM_DUTY = {
    'kanokwan.pribwai@cmu.ac.th',  # กนกวรรณ — หัวหน้างานบริหารงานบุคคล (เดิมสิรินภัทร)
    'kraipol.p@cmu.ac.th',         # ไกรพล — หัวหน้างานยุทธศาสตร์และพัฒนาคุณภาพองค์กร
    'napaporn.ph@cmu.ac.th',       # นภาภรณ์ — หัวหน้างานกลุ่มหลักสูตรและวิชาการ
    'rapattra.h@cmu.ac.th',        # รภัทรา — หัวหน้างานหน่วยวิจัย
    'paweena.t@cmu.ac.th',         # ปวีณา — เลขานุการคณะฯ
}
# คุมสอบไม่ได้เป็นการเฉพาะตัว (เปิดห้อง/จ่ายข้อสอบยังทำได้ปกติ)
INVIG_INELIGIBLE_EXTRA = {'chanachon.th@cmu.ac.th'}

EXTRA_PEOPLE = [
    ['ext.chanikan@local', 'ชนิกานต์', 'พนักงานเก่า', 'support', False],
    ['ext.boonsuchada@local', 'อ.บุญสุชาดา', 'อาจารย์ต่างคณะ', 'faculty', True],
    ['ext.phumis@local', 'อ.ภูมิศร์', 'อาจารย์ต่างคณะ', 'faculty', True],
    ['ext.alice@local', 'รศ.ดร.อลิส ชาร์ป', 'อาจารย์ต่างคณะ', 'faculty', True],
    # พนักงานใหม่ 2 คน — เข้า pool จ่ายข้อสอบทันทีตามที่สั่ง อีเมลจริงยังไม่มา ใช้ a@/b@cmu.ac.th ชั่วคราว
    ['a@cmu.ac.th', 'นายวชิรวิทย์ สิทธิอาษา', 'พนักงานใหม่', 'support', True],
    ['b@cmu.ac.th', 'นางสาวภัทรลภา อุพพา', 'พนักงานใหม่', 'support', True],
]

contacts_out = {}
settings_out = {}
pool_set = set(DISTRIBUTOR_POOL)
opener_set = set(OPENER_ROTATION)


def settings_row(email, is_faculty):
    no_duty = email in NO_EXAM_DUTY
    cant_invig = is_faculty or no_duty or email in INVIG_INELIGIBLE_EXTRA
    return {
        'Email': email, 'Active': 'TRUE',
        'Invig_Eligible': 'FALSE' if cant_invig else 'TRUE',
        'Distributor_Pool': 'TRUE' if (not no_duty and email in pool_set) else 'FALSE',
        'Opener_Rotation': 'TRUE' if (not no_duty and email in opener_set) else 'FALSE',
    }


for c in contacts_rows:
    email = str(c.get('Email') or '').strip().lower()
    if not email:
        continue
    ctype = str(c.get('Type') or '').strip().lower()
    contacts_out[email] = {'Email': email, 'Name': str(c.get('Name') or ''),
                            'Unit': str(c.get('Unit') or ''), 'Type': ctype}
    if email == KETDAO:
        continue  # เกตุดาวออกแล้ว — ไม่ใส่ในรายชื่อที่ยังทำงานอยู่ของรอบนี้เลย
    settings_out[email] = settings_row(email, ctype == 'faculty')

for email, name, unit, ctype, active in EXTRA_PEOPLE:
    email = email.lower()
    if email in contacts_out:
        continue
    contacts_out[email] = {'Email': email, 'Name': name, 'Unit': unit, 'Type': ctype}
    if not active:
        continue
    settings_out[email] = settings_row(email, ctype == 'faculty')

missing_pool = [e for e in DISTRIBUTOR_POOL if e not in contacts_out]
no_duty_applied = {e: settings_out.get(e) for e in NO_EXAM_DUTY}

# ── stack baseline จาก stack_frequency.csv (2 รอบก่อนหน้า: 1/2569-MID + 2/2568-FINAL) ──
import csv
WD_COLS = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']  # 1..7
PERIODS = ['P1', 'P2', 'P3']

people_hist = []
cell_rows = []  # สำหรับ supplyShares_: [{weekday, period, count}]
with open('../_data/stack_frequency.csv', encoding='utf-8-sig') as f:
    reader = csv.DictReader(f)
    for row in reader:
        email = (row.get('Email') or '').strip().lower()
        if not email:
            continue
        byCell = {}
        total = 0
        weekend = 0
        for wi, wd_th in enumerate(WD_COLS):
            wd = wi + 1
            for p in PERIODS:
                col = wd_th + '-' + p
                raw = (row.get(col) or '').strip()
                n = int(raw) if raw else 0
                if n:
                    byCell[str(wd) + '|' + p] = n
                    total += n
                    if wd >= 6:
                        weekend += n
                    cell_rows.append({'weekday': wd, 'period': p, 'count': n})
        is_active_person = email in settings_out  # เกตุดาวจะหลุดตรงนี้เอง (ตัดออกจาก settings แล้ว)
        people_hist.append({
            'email': email, 'byCell': byCell, 'total': total, 'weekend': weekend,
            'rounds': 2,  # ประวัติจากไฟล์นี้ครอบคลุม 2 รอบก่อนหน้า (MID 1/2569 + FINAL 2/2568)
            'stillActive': is_active_person,
        })

hist_emails = {p['email'] for p in people_hist}
# ใครที่ Active อยู่ตอนนี้ แต่ไม่มีประวัติเลย -> คนใหม่ (rounds=0)
for email in settings_out:
    if settings_out[email]['Invig_Eligible'] != 'TRUE':
        continue  # ไม่ใช่กำลังคุมสอบ/จ่ายข้อสอบ ไม่ต้องมีสต๊อก
    if email in hist_emails:
        continue
    people_hist.append({'email': email, 'byCell': {}, 'total': 0, 'weekend': 0,
                         'rounds': 0, 'stillActive': True})

# ตัดคนที่ไม่ active แล้วออกจากสต๊อกที่จะใช้จ่ายเวร (เกตุดาว) — ประวัติเก่ายังเก็บไว้ในไฟล์ csv เดิม ไม่แตะ
people_for_ctx = [p for p in people_hist if p['stillActive']]

# ── สต๊อก "ชั้นที่ 2" เฉพาะจ่ายข้อสอบ จาก pdf_stack.json (มี role จริงจาก PDF รอบ 1/2569-MID) ──
# stack_frequency.csv ไม่มีมิติ role (นับรวมทุกบทบาทปนกัน) จึงใช้ pdf_stack.json ที่ role ถูกต้องแทน
dist_hist = {}
try:
    with open('../_data/pdf_stack.json', encoding='utf-8') as f:
        pdf_stack = json.load(f)
except FileNotFoundError:
    pdf_stack = []

WEEKDAY_OF = {}  # cache


def weekday_of(date_str):
    if date_str not in WEEKDAY_OF:
        import datetime
        d = datetime.date.fromisoformat(date_str)
        WEEKDAY_OF[date_str] = d.isoweekday()  # 1=จันทร์ ... 7=อาทิตย์ ตรงกับ weekdayOf_() ของระบบ
    return WEEKDAY_OF[date_str]


dist_cell_rows = []
for r in pdf_stack:
    if r.get('role') != 'จ่ายข้อสอบ':
        continue
    email = (r.get('email') or '').strip().lower()
    if not email:
        continue
    wd = weekday_of(r['date'])
    period = r['period']
    d = dist_hist.setdefault(email, {'email': email, 'byCell': {}, 'total': 0, 'weekend': 0})
    k = str(wd) + '|' + period
    d['byCell'][k] = d['byCell'].get(k, 0) + 1
    d['total'] += 1
    if wd >= 6:
        d['weekend'] += 1
    dist_cell_rows.append({'weekday': wd, 'period': period, 'count': 1})

dist_people_for_ctx = []
for p in people_for_ctx:
    dp = dist_hist.get(p['email'])
    dist_people_for_ctx.append({
        'email': p['email'],
        'byCell': dict(dp['byCell']) if dp else {},
        'total': dp['total'] if dp else 0,
        'weekend': dp['weekend'] if dp else 0,
        'rounds': 1 if dp else 0,  # pdf_stack.json ครอบคลุมแค่ 1 รอบ (1/2569-MID)
    })

out = {
    'meta': {
        'session': SESSION, 'term': TERM,
        'scenario': SCENARIO, 'scenario_name': SC.get('name', 'ตามที่เป็นอยู่'),
        'scenario_note': SC.get('note', ''),
        'scenario_moves': SC.get('slot_moves', []),
        'scenario_drops': SC.get('drop_sections', []),
        'assumption_1_needsChoice_courses': overridden_courses,
        'assumption_1_added_sections': len(override_log),
        'admin_actions_file': 'admin_actions.json',
        'admin_choices': len(admin_choice),
        'admin_overrides': len(admin_override),
        'admin_slot_decisions': len(admin_slot),
        'extras_used': len(extras_out),
        'extras_blocked': [{'key': x['Section_Key'], 'course': x['Course_Code'],
                            'sec': x['Sec'], 'students': x['Students'],
                            'why': x['_blocked'], 'reason': x['_reason']} for x in extras_blocked],
        'open_questions': ADMIN.get('open_questions', []),
        'assumption_2_ketdao_removed_from_pool': True,
        'sections_total_responses': len(responses),
        'sections_included': len(sections_out),
        'skipped_no_schedule': skipped_no_schedule,
        'skipped_no_students': skipped_no_students,
        'missing_pool_contacts': missing_pool,
        'no_exam_duty_emails': sorted(NO_EXAM_DUTY),
        'no_exam_duty_settings': no_duty_applied,
        'invig_ineligible_extra': sorted(INVIG_INELIGIBLE_EXTRA),
        'sirinaphat_reinstated': settings_out.get('ketsinee.s@cmu.ac.th'),
        'dist_layer_source': 'pdf_stack.json role=จ่ายข้อสอบ (1/2569-MID เท่านั้น)',
        'dist_layer_entries': len(dist_cell_rows),
    },
    'rooms': ADMIN.get('rooms', []) + ADMIN.get('borrowed_rooms', []),
    'zone_locks': SC.get('zone_locks', []),
    'room_locks': admin_rooms,
    'staff_locks': admin_staff,
    # ⛔ คำขอยกเวร ไม่ใช่ข้อมูลเข้า optimize — ส่งต่อให้รายงานอย่างเดียว
    'handovers': ADMIN.get('handovers', []),
    'sections': sections_out,
    'roster': roster_out,
    # เวรจากตารางสอบ "ระบบอื่น" ที่เคยเกิดขึ้นจริง — ดูจาก src ที่ไม่ใช่รหัสรอบของระบบเรา
    # (รอบของเราเป็นรูปแบบ <เทอม>/<ปี>-MID|FINAL) ใช้เป็นรายชื่อกลุ่มเสี่ยงว่ารอบนี้ก็อาจถูกเรียกอีก
    'external_prev_duties': [
        {'email': r['email'], 'name': r.get('name', ''), 'date': r['date'],
         'period': r['period'], 'src': r['src']}
        for r in pdf_stack
        if not re.match(r'^\d+/\d{4}-(MID|FINAL)$', str(r.get('src', '')))
    ],
    'unavail': unavail_out,
    'unavail_log': unavail_log,
    'contacts': contacts_out,
    'settings': settings_out,
    'stack_people': people_for_ctx,
    'stack_cell_rows': cell_rows,
    'dist_stack_people': dist_people_for_ctx,
    'dist_stack_cell_rows': dist_cell_rows,
    'override_log': override_log,
    'borrowed_schedule_log': borrowed_schedule_log,
    'slot_conflict_log': slot_conflict_log,
    'missing_instructor': [
        {'Section_Key': x['Section_Key'], 'Course_Code': x['Course_Code'],
         'Sec': x['Sec'], 'Course_Title': x.get('Course_Title', ''),
         'Students': x['Students'], 'Exam_Date': x['Exam_Date'],
         'Start_Time': x['Start_Time']}
        for x in sections_out
        if x.get('Include') == 'TRUE' and not x.get('Responsible_Email')
        and not str(x.get('Is_Extra', '')) == 'TRUE'
    ],
    'admin_actions': ADMIN,
    'decision_table': decision,
}

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)

print('sections included:', len(sections_out), '(ในนั้นเป็นตอนเพิ่ม', len(extras_out), ')')
print('วันเวลาที่สองฝั่งไม่ตรงกัน / ถูกตัดสิน:', len(slot_conflict_log))
print('ตอนที่ยืมช่องของวิชา:', len(borrowed_schedule_log))
print('ตอนเพิ่มที่ยังกรอกไม่ครบ:', [(x['Course_Code'], x['Sec'], x['_blocked']) for x in extras_blocked])
print('needsChoice courses (overridden to central):', overridden_courses)
print('sections added by override:', len(override_log))
print('skipped (no schedule):', len(skipped_no_schedule), skipped_no_schedule[:5])
print('skipped (no students):', len(skipped_no_students), skipped_no_students[:5])
print('missing pool contacts:', missing_pool)
print('stack people used:', len(people_for_ctx))
print('no-exam-duty (หัวหน้างาน+เลขา):', no_duty_applied)
print('chanachon (คุมสอบไม่ได้):', settings_out.get('chanachon.th@cmu.ac.th'))
print('sirinaphat (กลับมาทำหน้าที่ปกติ):', settings_out.get('ketsinee.s@cmu.ac.th'))
print('วันไม่ว่างของธนภัทร+โศศิษฐา (เสาร์-อาทิตย์รอบนี้):', weekend_dates)
print('dist-layer history entries (pdf_stack.json):', len(dist_cell_rows))
print('wrote', OUT)
