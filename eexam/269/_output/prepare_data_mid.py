# -*- coding: utf-8 -*-
"""เตรียมอินพุต optimizer รอบกลางภาค 2/2569 → opt_input_MID.json

ต่างจาก prepare_data.py ตรงที่รอบนี้ "ไม่จัดห้องใหม่"
ผังห้องเป็นของผู้ดูแล (mid_room_plan.json ที่ build_web_mid.py เขียนไว้
 — ผ่านการรวมห้อง ยืนยันอาจารย์ และคำสั่งเติมคนแล้ว)
optimizer จึงรับผิดชอบเฉพาะ "ใครไปห้องไหน" คือคุมสอบ จ่ายข้อสอบ และเปิดห้อง

สแตคสะสมมาจาก _data/stack_all_rounds.xlsx ชีต "รวมทุกรอบ" ของผู้ดูแล (ร่าง 5 รอบ 391 ใบ)
เวรสอบภาษาอังกฤษพื้นฐาน 2/2569 วันที่ 18 ม.ค. ยังไม่อยู่ในแฟ้มนั้น
จึงใส่เป็น "วันไม่ว่างรายช่วง" แบบกฎแข็ง ไม่ให้จัดเวรทับ
"""
import json, io, csv, sys, openpyxl, datetime, collections

ROUND = '2/2569-MID'
# --replan-rooms = ให้ตัวจัดร่างจัดห้องใหม่เองทั้งรอบ (เปิดขั้น A planRooms_)
# โหมดปกติยังรับผังห้องของผู้ดูแลมาตามเดิม
REPLAN = '--replan-rooms' in sys.argv

plan = json.load(io.open('mid_room_plan.json', encoding='utf-8'))
base = json.load(io.open('opt_input_D.json', encoding='utf-8'))   # ทะเบียนคน/กติกา ไม่ผูกกับรอบ
settings, contacts = base['settings'], base['contacts']

PRE = ('นางสาว', 'นาง', 'นาย', 'ผศ.ดร.', 'ผศ.', 'รศ.ดร.', 'รศ.', 'อ.ดร.', 'ดร.', 'อ.', 'ว่าที่ ร.ต.')
ALIAS = {'พีชชา': 'พิชชา'}            # ทะเบียนสะกดต่างจากแฟ้มรอบ 2/2569
def firstname(n):
    n = str(n or '').strip()
    for p in PRE:
        if n.startswith(p):
            n = n[len(p):].strip(); break
    return n.split()[0] if n.split() else ''
def staffname(n): return ALIAS.get(firstname(n), firstname(n))

mail = {}
for em, c in contacts.items():
    if c.get('Type') != 'faculty':
        mail.setdefault(staffname(c.get('Name')), em.strip())

MONTHS_ = {'JAN': 1, 'FEB': 2, 'MAR': 3, 'APR': 4, 'MAY': 5, 'JUN': 6,
           'JUL': 7, 'AUG': 8, 'SEP': 9, 'OCT': 10, 'NOV': 11, 'DEC': 12}


def parse_mid_(s):
    """'20 JAN 2027 12:00-15:00' -> ('2027-01-20', ('12:00', '15:00'))"""
    d, mon, yr, rng = s.split()
    a, b = rng.split('-')
    return '%s-%02d-%02d' % (yr, MONTHS_[mon.upper()], int(d)), (a, b)


def period_of_(start):
    """ช่วงตัดสินจากเวลาเริ่มสอบอย่างเดียว — กติกาเดียวกับ periodOfStart_ ใน Swap.js"""
    return 'P1' if start < '12:00' else ('P2' if start < '15:30' else 'P3')


# ── สแตคสะสมจากแฟ้มผู้ดูแล ──
wb = openpyxl.load_workbook('../_data/stack_all_rounds.xlsx', data_only=True)
srows = [list(r) for r in wb['รวมทุกรอบ'].iter_rows(values_only=True)]
stack_xl = {}
for r in srows[4:]:
    nm = str(r[0]).strip() if r[0] else ''
    if not nm or nm == 'รวมพนักงาน':
        continue
    stack_xl[nm] = [int(x or 0) for x in r[1:22]]

# คนในรอบนี้ = ชุดที่ผู้ดูแลใช้ในแฟ้ม 2/2569 (web_data_mid.json)
web = json.load(io.open('web_data_mid.json', encoding='utf-8'))
roster_names = [p['name'] for p in web['people']]
dist_before = {p['name']: p.get('distBefore') for p in web['people']}

PER = ['P1', 'P2', 'P3']
stack_people, cell_rows = [], []
missing = []
for nm in roster_names:
    em = mail.get(nm)
    if not em:
        missing.append(nm); continue
    cells = stack_xl.get(nm)
    if cells is None:
        raise SystemExit('ไม่มีสแตคของ %s ในแฟ้มสแตค' % nm)
    byCell, weekend = {}, 0
    for i, v in enumerate(cells):
        if not v:
            continue
        wd, per = i // 3 + 1, PER[i % 3]
        byCell['%d|%s' % (wd, per)] = v
        if wd >= 6:
            weekend += v
        cell_rows.append({'weekday': wd, 'period': per, 'count': v})
    stack_people.append({'email': em, 'byCell': byCell, 'total': sum(cells),
                         'weekend': weekend, 'rounds': 5, 'stillActive': True})
if missing:
    raise SystemExit('หาอีเมลไม่เจอ: ' + ', '.join(missing))

# สแตคจ่ายข้อสอบ: แฟ้มมีแต่ยอดรวม ไม่มีรายช่อง จึงไม่มี byCell ให้เฉลี่ย
dist_people = [{'email': mail[nm], 'byCell': {}, 'total': int(dist_before.get(nm) or 0),
                'weekend': 0, 'rounds': 3, 'stillActive': True}
               for nm in roster_names if mail.get(nm)]

# ── ช่วงที่ผู้ดูแลไม่ส่งคนเดินข้อสอบเลย ──
# ยึดผังของผู้ดูแลตรง ๆ ว่าช่วงไหนไม่มีใบจ่ายข้อสอบ ไม่เดาจากโควตา
# (เป็นช่วงที่มีห้องสอบห้องเดียวและอาจารย์คุมเอง) จึงไม่เพิ่มใบเวรเองในช่วงเหล่านั้น
# แต่ต้องถามผู้ดูแลว่าตั้งใจให้อาจารย์รับข้อสอบเองจริงไหม
slot_time = {(x['date'], x['time']) for x in web['duties']}
dist_slots = {(x['date'], x['time']) for x in web['duties'] if x['role'] == 'dist'}
# ⚠️ ใบจ่ายข้อสอบออกเป็น "ช่วงรวม" ของคาบ ไม่ใช่ต่อหน้าต่างสอบ
#    เช่น เสาร์ 23 ม.ค. เช้า ใบเดียวครอบ 08:00-12:00 ส่วนแถวห้องเป็น
#    08:00-10:00 / 08:00-11:00 / 10:00-12:00
#    ถ้าเทียบสตริงเวลาตรง ๆ จะสรุปผิดว่าหน้าต่างพวกนั้น "ไม่มีคนจ่าย"
#    แล้วติดธง noDist ให้ห้องที่มีคนจ่ายอยู่จริง จึงต้องเทียบแบบเวลาทับกัน
#    ปลายชนปลาย (12:00 ต่อ 12:00) ไม่ถือว่าทับ
def _mins(t):
    h, m = str(t).split(':')[:2]
    return int(h) * 60 + int(m)

def _covered(date, start, end):
    a1, a2 = _mins(start), _mins(end)
    for d, tm in dist_slots:
        if d != date or '-' not in str(tm):
            continue
        b, e = str(tm).split('-')[:2]
        if a1 < _mins(e) and _mins(b) < a2:
            return True
    return False

no_dist_slots = sorted({(a['date'], a['start'], a['end']) for a in plan['allocations']
                        if not _covered(a['date'], a['start'], a['end'])})
nd = set(no_dist_slots)
for a in plan['allocations']:
    if (a['date'], a['start'], a['end']) in nd:
        a['noDist'] = True

# ── วันไม่ว่าง ──
unavail = collections.defaultdict(list)
log = []
for u in plan['unavail']:
    em = mail.get(u['name'])
    if em:
        unavail[em + '|' + u['date']].append('')      # '' = ไม่ว่างทั้งวัน
        log.append({'email': em, 'name': u['name'], 'date': u['date'],
                    'period': '(ทั้งวัน)', 'reason': u['reason']})

# เวรสอบภาษาอังกฤษพื้นฐาน 2/2569 — กันช่วงที่ติดไว้ ไม่ให้ชนอีก
ENG_2569 = [('2027-01-18', 'P2', '001102',
             ['ณัฐธยาน์', 'ณภัคสุรางค์', 'ภัทรลภา', 'วชิรวิทย์', 'สิรินภัทร', 'วชิราวุธ', 'พิชชารีย์']),
            ('2027-01-18', 'P3', '001201',
             ['สิริมา', 'กชกานต์', 'วรินทร', 'ชัยตรี', 'พรชนก', 'วีรภัทร์'])]
eng_blocked = 0
for date, per, code, who in ENG_2569:
    for nm in who:
        em = mail.get(nm)
        if not em:
            raise SystemExit('เวรอังกฤษ: หาอีเมลของ %s ไม่เจอ' % nm)
        # กฎรอบนี้คือ 1 เวรต่อวัน เวรอังกฤษจึงกินทั้งวัน ไม่ใช่แค่ช่วงนั้น
        if '' not in unavail[em + '|' + date]:
            unavail[em + '|' + date].append('')
            log.append({'email': em, 'name': nm, 'date': date, 'period': '(ทั้งวัน)',
                        'reason': 'คุมสอบภาษาอังกฤษพื้นฐาน %s ช่วง %s' % (code, per)})
            eng_blocked += 1

# ── ⭐ วิชาที่สอบออนไลน์ทั้งวิชา (เช่น 140104) ──
#
# ลักษณะเฉพาะ: ทุกตอนสอบพร้อมกันผ่านระบบออนไลน์ อาจารย์คุมเอง
#   • ตอนออนไลน์ไม่ใช้ห้อง ไม่ต้องมีคนคุม ไม่ต้องมีคนจ่ายข้อสอบ ไม่ต้องเปิดห้อง
#   • แต่คณะส่งพนักงานไป "ช่วยคุม" ให้อาจารย์คนละ 1 คน ที่ตอนใหญ่ที่สุดของเขา
#   • ใบช่วยคุมไม่นับเป็นเวร (ไม่เข้า stack ไม่เข้าใบเบิก) — ยึดตามรอบ 1/2569
#     แต่กันทั้งวันไม่ให้รับเวรอื่น ด้วยเหตุผลเดียวกับเวรสอบภาษาอังกฤษ คือกฎ 1 งาน/วัน
#   • ถ้ามีนักศึกษาขอสอบ on-site จะมีอีก 1 แถวที่จองห้องจริง แต่ยังไม่มีคนคุม/คนจ่าย
#
# ⚠️ รายชื่อตอน จำนวนนักศึกษา และชื่ออาจารย์ ดึงจากทะเบียนของเราเอง
#    (_data/instructors_2-2569.json) ไฟล์กติกาเก็บแค่กติกา ไม่เก็บตัวเลข
# ห้องที่กันไว้ทั้งรอบ — ไม่ใช่การปิดห้องถาวร ทะเบียนห้องยังเป็น Active ตามเดิม
BLOCKS = json.load(io.open('../_data/room_blocks_2-2569.json', encoding='utf-8'))
BLOCKED = {b['room']: b['reason'] for b in BLOCKS['blocked']}
_clash = sorted({a['room'] for a in plan['allocations'] if a['room'] in BLOCKED})
if _clash:
    raise SystemExit('ผังมีตอนสอบอยู่ในห้องที่กันไว้ทั้งรอบ: %s' % ', '.join(_clash))
plan['rooms'] = [r for r in plan['rooms'] if r['code'] not in BLOCKED]

# ย้ายห้องของตอนสอบ ทับผังของผู้ดูแล — เฉพาะรอบนี้
#
# ⚠️ ต้องจับคู่กับ "ผังก่อนย้าย" ทุกแถวก่อน แล้วค่อยเขียนทับทีเดียว
#    เพราะรายการย้ายมักเป็นการสลับห้องกัน (A→B คู่กับ B→A)
#    ถ้าไล่เขียนทีละแถว แถวหลังจะไปเจอห้องที่แถวแรกเพิ่งย้ายมา แล้วพังเงียบ ๆ
OVERRIDES = json.load(io.open('../_data/room_overrides_2-2569.json', encoding='utf-8'))
_moves = []
# โหมดจัดห้องใหม่ไม่ต้องย้ายตามไฟล์นี้ เพราะตัวจัดร่างเลือกห้องเองทั้งรอบ
# (walkCost_ จะเลี่ยงการแยกห้องข้ามชั้นให้เองอยู่แล้ว)
for mv in (OVERRIDES['moves'] if not REPLAN else []):
    hit = [a for a in plan['allocations']
           if a['course'] == mv['course'] and a['sec'] == mv['sec']
           and a['date'] == mv['date'] and a['start'] == mv['start']
           and a['room'] == mv['from']]
    if len(hit) != 1:
        raise SystemExit('ย้ายห้อง %s/%s %s %s จาก %s: หาแถวที่ตรงได้ %d แถว (ต้องได้ 1)'
                         % (mv['course'], mv['sec'], mv['date'], mv['start'],
                            mv['from'], len(hit)))
    if mv['to'] in BLOCKED:
        raise SystemExit('ย้ายห้องไป %s ไม่ได้ ห้องนี้ถูกกันไว้ทั้งรอบ (%s)'
                         % (mv['to'], BLOCKED[mv['to']]))
    _moves.append((hit[0], mv))
for a, mv in _moves:
    a['room'] = mv['to']
# หลังย้ายแล้วต้องไม่มีห้องไหนถูกจองโดยคนละวิชาในช่วงเดียวกัน
# หลายตอนของวิชาเดียวกันในห้องเดียวเป็นเรื่องปกติ (อาจารย์คนเดียวคุมรวม)
_seen = {}
for a in plan['allocations']:
    _seen.setdefault((a['date'], a['start'], a['room']), set()).add(a['course'])
for k, v in sorted(_seen.items()):
    if len(v) > 1:
        raise SystemExit('หลังย้ายห้อง: %s %s ห้อง %s ถูกใช้โดย %s'
                         % (k[0], k[1], k[2], ', '.join(sorted(v))))
if _moves:
    print('ย้ายห้องตามที่ผู้ดูแลสั่ง %d แถว: %s'
          % (len(_moves), ' · '.join('%s/%s %s→%s' % (m['course'], m['sec'], m['from'], m['to'])
                                     for _, m in _moves)))

ONLINE_SPEC = json.load(io.open('../_data/online_courses_2-2569.json', encoding='utf-8'))
REG_2569 = json.load(io.open('../_data/instructors_2-2569.json', encoding='utf-8'))['sections']

ROOM_SEATS = {r['code']: int(r['seats'] or 0) for r in plan['rooms']}
# ผังของผู้ดูแลเว้นโซน/ตึกว่างไว้ในห้องที่รอบนี้ไม่ได้ใช้ (เช่น PSB1101)
# ห้องที่เพิ่งถูกดึงมาใช้จึงต้องอ่านโซนจากทะเบียนห้องจริง ไม่ใช่ปล่อยว่าง
# โซนว่างจะกลายเป็นโซนปลอมใน planDistributors_ แม้ตอนนี้ยังไม่ทำให้ผลเพี้ยนก็ตาม
_reg_rooms = {r['Room_Code']: r for r in
              csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig'))}
ROOM_ZONE = {}
for r in plan['rooms']:
    z, b = r.get('zone') or '', r.get('building') or ''
    reg = _reg_rooms.get(r['code'], {})
    ROOM_ZONE[r['code']] = (z or reg.get('Zone', ''), b or reg.get('Building', ''))

online_out = []
online_blocked = 0
for spec in ONLINE_SPEC['courses']:
    code = spec['code']
    secs = []
    for key, v in REG_2569.items():
        c, sec = key.split('|')
        if c != code:
            continue
        n = int(v.get('regist') or 0)
        if n == 0 and not spec.get('include_empty_sections'):
            continue
        mid = str(v.get('mid') or '').strip()
        if not mid:
            raise SystemExit('%s ตอน %s ไม่มีวันเวลาสอบกลางภาคในทะเบียน' % (code, sec))
        secs.append({'sec': sec, 'students': n, 'title': v.get('title', ''),
                     'lecturer': (v.get('lecturers') or [''])[0], 'mid': mid})
    if not secs:
        raise SystemExit('ไม่พบตอนของวิชา %s ในทะเบียน 2/2569' % code)

    # วันเวลาสอบต้องเป็นชุดเดียวกันทั้งวิชา ไม่งั้นกติกา "ช่วยคุมช่วงเดียว" ใช้ไม่ได้
    when = {x['mid'] for x in secs}
    if len(when) != 1:
        raise SystemExit('%s มีวันเวลาสอบไม่ตรงกัน: %s' % (code, sorted(when)))
    date, times = parse_mid_(secs[0]['mid'])
    start, end = times

    # ตอนใหญ่ที่สุดของอาจารย์แต่ละคน — เสมอกันให้เลขตอนน้อยกว่า
    by_lec = collections.defaultdict(list)
    for x in secs:
        by_lec[x['lecturer']].append(x)
    biggest, totals = {}, {}
    for lec, rows in by_lec.items():
        rows.sort(key=lambda r: (-r['students'], r['sec']))
        biggest[lec] = rows[0]['sec']
        totals[lec] = sum(r['students'] for r in rows)

    # จับคู่ผู้ช่วย: คู่ที่ระบุไว้ก่อน ที่เหลือเรียงตามยอดนักศึกษารวมของอาจารย์ มากไปน้อย
    pool = list(spec['helpers']['pool'])
    prefer = spec['helpers'].get('prefer', {})
    pair = {}
    for lec, who in prefer.items():
        if lec in by_lec and who in pool:
            pair[lec] = who
            pool.remove(who)
    for lec in sorted(by_lec, key=lambda L: (-totals[L], L)):
        if lec in pair or not pool:
            continue
        pair[lec] = pool.pop(0)
    if len(pair) < len(by_lec):
        raise SystemExit('%s: ผู้ช่วยไม่พอ มีอาจารย์ %d คน แต่ pool มี %d คน'
                         % (code, len(by_lec), len(spec['helpers']['pool'])))

    for x in secs:
        x['helper'] = pair.get(x['lecturer'], '') if x['sec'] == biggest[x['lecturer']] else ''
    secs.sort(key=lambda r: r['sec'])

    # ผู้ช่วยต้องว่างทั้งวัน — กฎ 1 งาน/วัน เหมือนเวรสอบภาษาอังกฤษ
    # เรียงชื่อก่อน เพื่อให้ลำดับบรรทัดในบันทึกวันไม่ว่างคงที่ทุกครั้งที่รัน
    # (set ของ python สลับลำดับได้ตามการสุ่ม hash แม้คู่ที่จับได้จะเหมือนเดิม)
    for who in sorted(set(pair.values())):
        em = mail.get(who)
        if not em:
            raise SystemExit('ผู้ช่วยคุม %s: หาอีเมลไม่เจอ' % who)
        if '' not in unavail[em + '|' + date]:
            unavail[em + '|' + date].append('')
            log.append({'email': em, 'name': who, 'date': date, 'period': '(ทั้งวัน)',
                        'reason': 'ช่วยอาจารย์คุมสอบออนไลน์ %s ช่วง %s-%s' % (code, start, end)})
            online_blocked += 1

    # แถว on-site: จองห้องจริง แต่ไม่ขอคนคุมและไม่ขอคนจ่ายข้อสอบ
    onsite = spec.get('onsite')
    if onsite:
        # ที่นั่ง on-site อาจต้องใช้มากกว่าหนึ่งห้อง ถ้าไม่มีห้องเดียวที่รับไหว
        # เติมห้องแรกให้เต็มที่นั่งสอบก่อน แล้วล้นไปห้องถัดไปตามลำดับที่เขียนไว้
        want = list(onsite.get('rooms') or ([onsite['room']] if onsite.get('room') else []))
        if not want:
            raise SystemExit('%s on-site: ไม่ได้ระบุห้อง' % code)
        busy = {a['room'] for a in plan['allocations']
                if a['date'] == date and a['start'] == start}
        # โหมดจัดห้องใหม่: ที่นั่ง on-site ไปเป็น "ตอนสอบ" ให้ตัวจัดร่างเลือกห้องเอง
        # จึงไม่ต้องจองห้องตรงนี้ และไม่ต้องเทียบกับผังเดิมว่าห้องว่างไหม
        for room in (want if not REPLAN else []):
            if room in BLOCKED:
                raise SystemExit('%s on-site: ห้อง %s ถูกกันไว้ทั้งรอบ (%s)'
                                 % (code, room, BLOCKED[room]))
            if room not in ROOM_SEATS:
                raise SystemExit('%s on-site: ไม่รู้จักห้อง %s' % (code, room))
            if room in busy:
                raise SystemExit('%s on-site: ห้อง %s ถูกใช้แล้วช่วง %s %s'
                                 % (code, room, date, start))
        seats = sum(ROOM_SEATS.get(r, 0) for r in want)
        if not REPLAN and onsite['students'] > seats:
            raise SystemExit('%s on-site: %d คน เกินที่นั่งสอบรวมของ %s (%d ที่)'
                             % (code, onsite['students'], ' + '.join(want), seats))
        left = onsite['students']
        onsite_rooms = []
        for room in (want if not REPLAN else []):
            if left <= 0:
                break
            take = min(left, ROOM_SEATS[room])
            left -= take
            onsite_rooms.append({'room': room, 'students': take, 'seats': ROOM_SEATS[room]})
            zone, building = ROOM_ZONE[room]
            plan['allocations'].append({
                'sectionKey': '%s|%s|%s|000' % (ROUND, code, onsite['sec']),
                'course': code, 'sec': onsite['sec'], 'lab': '000',
                'room': room, 'zone': zone, 'building': building,
                'date': date, 'start': start, 'end': end,
                'period': period_of_(start),
                'students': take,
                'staffNeeded': 0, 'hasFaculty': False, 'facultyEmail': '', 'facultyName': '',
                'merged': '', 'distHelp': '',
                'noDuty': True, 'noDist': True,
            })
        onsite = dict(onsite, rooms=want, placed=onsite_rooms)

    online_out.append({'code': code, 'title': spec.get('title', ''),
                       'date': date, 'start': start, 'end': end,
                       'room_label': spec.get('room_label', 'online'),
                       'needsInvigilator': spec.get('needs_invigilator', False),
                       'needsDistributor': spec.get('needs_distributor', False),
                       'needsOpener': spec.get('needs_opener', False),
                       'helperCountsAsDuty': False,
                       'biggestOf': biggest, 'pair': pair,
                       'sections': secs,
                       'onsite': dict(onsite, period=period_of_(start)) if onsite else None})

# ── ⭐ โหมดจัดห้องใหม่: ส่ง "ตอนสอบ" กับ "ห้องที่ใช้ได้" ให้ตัวจัดร่างเลือกเอง ──
#
# ผังของผู้ดูแลเก็บเป็น "แถวละห้อง" ตอนที่แยกห้องจึงมีหลายแถว
# ต้องรวมกลับเป็นตอนเดียวพร้อมจำนวนนักศึกษารวม ตัวจัดร่างถึงจะเลือกห้องใหม่ได้
#
# ⚠️ ห้ามรวมตอนที่อาจารย์คนเดียวคุมหลายตอนเข้าด้วยกันเอง
#    mergeFacultySections_ ในตัวรันเป็นคนทำ ด้วยกติกาเดียวกับแอพ
sections_out = []
ROOMS_FOR_PLAN = []
if REPLAN:
    # ⚠️ planRooms_ ถือว่า "อาจารย์คุมวิชาตนเอง" ก็ต่อเมื่อ contacts[อีเมล].Type == 'faculty'
    #    รอบนี้อาจารย์ไม่มีอีเมลจริงในระบบ ใช้คีย์ 'reg:ชื่อ' จากทะเบียน
    #    ถ้าไม่ขึ้นทะเบียนไว้ตรงนี้ ทุกห้องจะถูกคิดว่าไม่มีอาจารย์
    #    แล้วคณะต้องส่งคนคุมเองทุกห้อง (เคยได้ 124 ใบ แทนที่จะเป็น 69)
    for a in plan['allocations']:
        em = (a.get('facultyEmail') or '').lower()
        if em and em not in contacts:
            contacts[em] = {'Email': em, 'Type': 'faculty',
                            'Name': a.get('facultyName') or em}

    ROOM_ZONE_CSV, ROOM_BLD_CSV = {}, {}
    for r in csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig')):
        ROOM_ZONE_CSV[r['Room_Code']] = r.get('Zone') or ''
        ROOM_BLD_CSV[r['Room_Code']] = r.get('Building') or ''

    for r in csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig')):
        if str(r.get('Active', '')).upper() != 'TRUE':
            continue
        if int(r.get('Exam_Capacity') or 0) <= 0:
            continue
        if r['Room_Code'] in BLOCKED:
            continue
        ROOMS_FOR_PLAN.append({
            'code': r['Room_Code'], 'seats': int(r['Exam_Capacity']),
            'zone': r.get('Zone') or '', 'building': r.get('Building') or '',
            'floor': r.get('Floor') or '', 'sortKey': r.get('Sort_Key') or '',
            'active': True, 'borrowed': False,
        })

    _sec = collections.OrderedDict()
    for a in plan['allocations']:
        if a.get('noDuty'):
            continue                      # ที่นั่ง on-site เติมทีหลัง พร้อมจำนวนที่ผู้ดูแลกำหนด
        k = a['sectionKey']
        if k not in _sec:
            title = ''
            for key, v in REG_2569.items():
                if str(v.get('course') or '') == a['course'] and str(v.get('sec') or '') == a['sec']:
                    title = v.get('title') or ''
                    break
            _sec[k] = {
                'Section_Key': k, 'Course_Code': a['course'], 'Sec': a['sec'],
                'Lab': a['lab'], 'Course_Title': title,
                'Exam_Date': a['date'], 'Start_Time': a['start'], 'End_Time': a['end'],
                'Students': 0, 'Responsible_Email': '',
                'Include': 'TRUE', 'Is_Extra': 'FALSE',
                # ผังเดิมเขียน zone เป็น 'PS' ทุกแถว ซึ่งเป็นค่าเริ่มต้น ไม่ใช่การล็อกโซน
                # ถ้าส่งไปตรง ๆ planRooms_ จะหาห้องโซน 'PS' ไม่เจอเลย เพราะทะเบียน
                # เก็บโซนเป็นชื่อตึก จึงส่งเป็นค่าว่าง = ไม่ล็อกโซน
                'Room_Zone': '',
            }
        _sec[k]['Students'] += int(a['students'] or 0)
        # ⚠️ ผังเก็บอีเมลอาจารย์ไว้เฉพาะ "แถวห้องที่อาจารย์อยู่" แถวอื่นของตอนเดียวกันเว้นว่าง
        #    ถ้าหยิบจากแถวแรกที่เจอ ตอนที่อาจารย์ไม่ได้อยู่ห้องแรกจะเสียอาจารย์ไปเฉย ๆ
        #    แล้วคณะต้องส่งคนคุมเพิ่มให้ห้องนั้นโดยไม่มีเหตุผล
        if not _sec[k]['Responsible_Email'] and (a.get('facultyEmail') or ''):
            _sec[k]['Responsible_Email'] = a['facultyEmail']
    sections_out = list(_sec.values())

    for oc in online_out:
        o = oc.get('onsite')
        if not o:
            continue
        sections_out.append({
            'Section_Key': '%s|%s|%s|000' % (ROUND, oc['code'], o['sec']),
            'Course_Code': oc['code'], 'Sec': o['sec'], 'Lab': '000',
            'Course_Title': (oc['sections'][0]['title'] if oc['sections'] else ''),
            'Exam_Date': oc['date'], 'Start_Time': oc['start'], 'End_Time': oc['end'],
            'Students': o['students'], 'Responsible_Email': '',
            'Include': 'TRUE', 'Is_Extra': 'TRUE', 'Room_Zone': '',
        })

out = {
    'meta': {'session': ROUND, 'term': '2/2569', 'scenario': 'MID',
             'scenario_name': 'จัดเวรใหม่จากสแตครวมทุกรอบ',
             'room_plan_source': 'mid_room_plan.json (ผังของผู้ดูแล ไม่จัดห้องใหม่)',
             'stack_source': '_data/stack_all_rounds.xlsx · ชีต รวมทุกรอบ',
             'stack_duties': sum(p['total'] for p in stack_people),
             'stack_rounds': 5,
             'eng_2569_blocked_days': eng_blocked,
             'people_in_round': len(stack_people),
             'slots_without_distributor': ['%s %s-%s' % k for k in no_dist_slots],
             'generated': datetime.datetime.now().isoformat(timespec='seconds')},
    # โหมดจัดห้องใหม่ต้องส่งชั้นและ Sort_Key มาด้วย ไม่งั้น walkCost_/roomOrder_
    # ไม่รู้ว่าห้องไหนอยู่ชั้นไหน แล้วจะเลือกชุดห้องโดยไม่สนระยะเดินเลย
    # (ผังของผู้ดูแลไม่มีสองช่องนี้ จึงต้องอ่านจากทะเบียนห้องตรง ๆ)
    'rooms': (ROOMS_FOR_PLAN if REPLAN else [dict(r, active=True) for r in plan['rooms']]),
    'sections': sections_out,
    'allocations': ([] if REPLAN else plan['allocations']),
    'room_locks': {}, 'staff_locks': {}, 'opener_dist_exceptions': [], 'handovers': [],
    'unavail': dict(unavail), 'unavail_log': log,
    'contacts': contacts, 'settings': settings,
    'stack_people': stack_people, 'stack_cell_rows': cell_rows,
    'dist_stack_people': dist_people, 'dist_stack_cell_rows': [],
    'online_courses': online_out,
}
json.dump(out, io.open('opt_input_MID.json', 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
print('คน %d · สแตครวม %d ใบ · ห้อง-ตอน %d · ต้องการพนักงาน %d คน-ช่วง'
      % (len(stack_people), out['meta']['stack_duties'], len(plan['allocations']),
         sum(a['staffNeeded'] for a in plan['allocations'])))
if no_dist_slots:
    print('ช่วงที่ไม่ส่งคนเดินข้อสอบ (ตามผังผู้ดูแล) %d ช่วง: %s'
          % (len(no_dist_slots), ' · '.join('%s %s-%s' % k for k in no_dist_slots)))
print('วันไม่ว่าง %d รายการ (จากเวรอังกฤษ 2/2569 %d วัน-คน)' % (len(log), eng_blocked))
