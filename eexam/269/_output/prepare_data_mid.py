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
import json, io, openpyxl, datetime, collections

ROUND = '2/2569-MID'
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
no_dist_slots = sorted({(a['date'], a['start'], a['end']) for a in plan['allocations']
                        if (a['date'], a['start'] + '-' + a['end']) not in dist_slots})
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
    'rooms': [dict(r, active=True) for r in plan['rooms']],
    'allocations': plan['allocations'],
    'room_locks': {}, 'staff_locks': {}, 'opener_dist_exceptions': [], 'handovers': [],
    'unavail': dict(unavail), 'unavail_log': log,
    'contacts': contacts, 'settings': settings,
    'stack_people': stack_people, 'stack_cell_rows': cell_rows,
    'dist_stack_people': dist_people, 'dist_stack_cell_rows': [],
}
json.dump(out, io.open('opt_input_MID.json', 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
print('คน %d · สแตครวม %d ใบ · ห้อง-ตอน %d · ต้องการพนักงาน %d คน-ช่วง'
      % (len(stack_people), out['meta']['stack_duties'], len(plan['allocations']),
         sum(a['staffNeeded'] for a in plan['allocations'])))
print('ช่วงที่ไม่ส่งคนเดินข้อสอบ (ตามผังผู้ดูแล) %d ช่วง: %s'
      % (len(no_dist_slots), ' · '.join('%s %s-%s' % k for k in no_dist_slots)))
print('วันไม่ว่าง %d รายการ (จากเวรอังกฤษ 2/2569 %d วัน-คน)' % (len(log), eng_blocked))
