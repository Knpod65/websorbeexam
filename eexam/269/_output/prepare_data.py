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
import openpyxl

SRC = '../_data/examdata.xlsx'
SESSION = '1/2569-FINAL'
TERM = '1/2569'
OUT = 'opt_input.json'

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

# ── รอบที่ 1: สรุปคำตอบรายวิชา ──
by_course = {}
for r in responses:
    c = code_(r.get('Course_Code'))
    by_course.setdefault(c, []).append(r)

decision = {}
for c, secs in by_course.items():
    nCentral = nOther = nBlank = 0
    for s in secs:
        m = str(s.get('Exam_Mode') or '').strip()
        if m == CENTRAL:
            nCentral += 1
        elif m:
            nOther += 1
        else:
            nBlank += 1
    hasCentral = nCentral > 0
    allCentral = hasCentral and nOther == 0 and nBlank == 0
    needsChoice = hasCentral and (nOther > 0 or nBlank > 0)
    decision[c] = {
        'course': c, 'title': secs[0].get('Course_Title'),
        'sections': len(secs), 'nCentral': nCentral, 'nOther': nOther, 'nBlank': nBlank,
        'hasCentral': hasCentral, 'allCentral': allCentral, 'needsChoice': needsChoice,
    }

overridden_courses = [c for c, d in decision.items() if d['needsChoice']]

# ── ตอนที่ไม่มีวันสอบของตัวเอง แต่ตอนอื่นในวิชาเดียวกันมี -> ยืมวัน/เวลาจากตอนพี่น้องมาใช้ ──
# ตามคำขอเฉพาะ 5 ตอนนี้เท่านั้น (ไม่ใช่กฎทั่วไป) เพราะพี่น้องตอนเดียวกันสอบพร้อมกันจริง
BORROW_SCHEDULE_FROM_SIBLING = {
    '1/2569-FINAL|127207|002|000', '1/2569-FINAL|127717|001|000',
    '1/2569-FINAL|127759|801|000', '1/2569-FINAL|127716|801|000',
    '1/2569-FINAL|127711|801|000',
}
course_schedule_ref = {}
for r in responses:
    c0 = code_(r.get('Course_Code'))
    if c0 in course_schedule_ref:
        continue
    key0 = str(r.get('Section_Key')).strip()
    s0 = schedules.get(key0)
    if s0 and s0.get('Exam_Date'):
        course_schedule_ref[c0] = (ymd_(s0.get('Exam_Date')), hm_(s0.get('Start_Time')), hm_(s0.get('End_Time')))
    elif r.get('Requested_Exam_Date'):  # เหมือน fallback ในลูปหลัก — บางตอนไม่มีใน Schedules แต่มีที่อาจารย์ขอเอง
        course_schedule_ref[c0] = (ymd_(r.get('Requested_Exam_Date')), hm_(r.get('Requested_Start_Time')),
                                    hm_(r.get('Requested_End_Time')))

# ── รอบที่ 2: แตกเป็นรายตอน + ตัดสิน Include ──
sections_out = []
override_log = []  # เก็บไว้ให้รายงาน — ตอนไหนถูก include เพราะ assumption นี้
skipped_no_schedule = []
skipped_no_students = []
borrowed_schedule_log = []

for r in responses:
    key = str(r.get('Section_Key')).strip()
    c = code_(r.get('Course_Code'))
    sec = pad3_(r.get('Sec'))
    lab = pad3_(r.get('Lab'))
    dec = decision[c]
    mode = str(r.get('Exam_Mode') or '').strip()

    if excluded.get(key):
        continue

    # เดิม (ไม่มี assumption): include ก็ต่อเมื่อ dec.allCentral เท่านั้น (needsChoice ยังไม่มีคนเลือก)
    baseline_include = dec['allCentral']
    # ASSUMPTION ของรันนี้: needsChoice ทั้งก้อน -> ถือเป็น "สอบในตาราง" ทั้งวิชา
    assumed_include = dec['needsChoice']
    include = baseline_include or assumed_include
    if not include:
        continue

    if assumed_include and not baseline_include:
        override_log.append({
            'course': c, 'title': dec['title'], 'section_key': key, 'sec': sec, 'lab': lab,
            'own_mode': mode or '(ไม่ตอบ)',
            'course_verdict': ('nCentral=%d nOther=%d nBlank=%d' %
                                (dec['nCentral'], dec['nOther'], dec['nBlank'])),
        })

    s = schedules.get(key)
    date = st = en = ''
    if s and s.get('Exam_Date'):
        date, st, en = ymd_(s.get('Exam_Date')), hm_(s.get('Start_Time')), hm_(s.get('End_Time'))
    elif r.get('Requested_Exam_Date'):
        date = ymd_(r.get('Requested_Exam_Date'))
        st = hm_(r.get('Requested_Start_Time'))
        en = hm_(r.get('Requested_End_Time'))
    if not date and key in BORROW_SCHEDULE_FROM_SIBLING and c in course_schedule_ref:
        date, st, en = course_schedule_ref[c]
        borrowed_schedule_log.append({'section_key': key, 'course': c, 'date': date, 'start': st, 'end': en})

    short_key = c + '|' + sec + '|' + lab
    ci = courses_by_key.get(short_key) or {}
    roster = roster_by_key.get(short_key) or []
    n_course = int(ci.get('Students') or 0)
    n_roster = len(roster)
    n_use = n_course or n_roster

    if not date or not st or not en:
        skipped_no_schedule.append(key)
        continue
    if not n_use:
        skipped_no_students.append(key)
        continue

    sections_out.append({
        'Section_Key': key, 'Course_Code': c, 'Sec': sec, 'Lab': lab,
        'Course_Title': str(r.get('Course_Title') or ''),
        'Exam_Date': date, 'Start_Time': st, 'End_Time': en,
        'Students': n_use,
        'Responsible_Email': str(r.get('Responsible_Email') or '').strip().lower(),
        'Include': 'TRUE',
        '_own_mode': mode or '(ไม่ตอบ)',
        '_assumed': assumed_include and not baseline_include,
    })

roster_out = {}
for s in sections_out:
    short_key = s['Course_Code'] + '|' + s['Sec'] + '|' + s['Lab']
    roster_out[s['Section_Key']] = roster_by_key.get(short_key) or []

# ── วันไม่ว่าง: ธนภัทร + โศศิษฐา เรียน ป.โท รอบนี้ -> ไม่ว่างทุกวันเสาร์-อาทิตย์ของรอบนี้ ──
# กฎแข็ง (เหมือนใครแจ้งไม่ว่างในระบบจริง) เฉพาะรอบนี้ — ไม่ใช่ policy ถาวรแบบ NO_EXAM_DUTY
WEEKEND_BLOCKED = ['thanapat.p@cmu.ac.th', 'sosittha.s@cmu.ac.th']
import datetime
weekend_dates = sorted({s['Exam_Date'] for s in sections_out
                         if datetime.date.fromisoformat(s['Exam_Date']).isoweekday() >= 6})
unavail_out = {}
for email in WEEKEND_BLOCKED:
    for d in weekend_dates:
        unavail_out[email + '|' + d] = ['']  # '' = ทั้งวันทุกช่วง (ตรงกับ isBlocked_ ของจริง)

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
        'assumption_1_needsChoice_courses': overridden_courses,
        'assumption_1_added_sections': len(override_log),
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
    'sections': sections_out,
    'roster': roster_out,
    'unavail': unavail_out,
    'contacts': contacts_out,
    'settings': settings_out,
    'stack_people': people_for_ctx,
    'stack_cell_rows': cell_rows,
    'dist_stack_people': dist_people_for_ctx,
    'dist_stack_cell_rows': dist_cell_rows,
    'override_log': override_log,
    'borrowed_schedule_log': borrowed_schedule_log,
    'decision_table': decision,
}

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)

print('sections included:', len(sections_out))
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
