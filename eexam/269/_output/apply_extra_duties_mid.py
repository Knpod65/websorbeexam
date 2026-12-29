# -*- coding: utf-8 -*-
"""เพิ่มเวรที่เกิดขึ้นหลังล็อกร่าง ลงในร่างฐานของรอบ 2/2569-MID

อ่าน  ../_data/extra_duties_2-2569.json  ใบเวรที่ผู้ดูแลสั่งเพิ่ม
      ../_data/guest_sections_2-2569.json  ตอนที่โผล่มาหลังล็อก (ใช้ยืนยันว่ามีสอบจริง)
เขียน opt_output_MID.json                  ร่างฐาน — ไม่ใช่ .final.json

⚠️ ต่างจากการยกเวร: เวรที่เพิ่มใหม่ "ขยับสแตค +1 จริง"
   คนนั้นทำงานเพิ่มขึ้นมาจริง ไม่ใช่แค่เปลี่ยนมือกัน รอบถัดไปจึงต้องเห็นตัวเลขนี้
   ลำดับที่ถูกต้องคือ เขียนที่นี่ → apply_handovers_mid.py → build_web_mid.py
   → inject_web_data_mid.py → freeze_mid.py --relock

⛔ ห้ามเขียนลง opt_output_MID.final.json เพราะแฟ้มนั้นถูกสร้างใหม่ทุกครั้ง
   ที่รัน apply_handovers_mid.py ของที่เขียนไว้จะหายเงียบ ๆ

รัน: python3 apply_extra_duties_mid.py [--write]
"""
import json, io, os, sys, datetime

ROUND = '2/2569-MID'
WRITE = '--write' in sys.argv
EXT = '../_data/extra_duties_2-2569.json'
GST = '../_data/guest_sections_2-2569.json'

doc = json.load(io.open(EXT, encoding='utf-8'))
if doc.get('round') != ROUND:
    raise SystemExit('คนละรอบกัน: ใบเวรเพิ่ม %s' % doc.get('round'))

OUT = json.load(io.open('opt_output_MID.json', encoding='utf-8'))
INP = json.load(io.open('opt_input_MID.json', encoding='utf-8'))
LOCK = json.load(io.open('locked_mid.json', encoding='utf-8'))
GUEST = json.load(io.open(GST, encoding='utf-8'))['sections'] if os.path.exists(GST) else []

STACK = {s['email']: s for s in LOCK['stack']}

# อาจารย์ประจำวิชาไม่ได้อยู่ในสแตค เพราะสแตคนับเฉพาะพนักงานของคณะ
# แต่อาจารย์ที่คุมวิชาตนเองก็ต้องมีใบเวร ไม่งั้นใบคำสั่งจะไม่มีชื่อท่าน
#
# ⚠️ ใบเวรพวกนี้ใช้คีย์ 'reg:<ชื่อ-นามสกุล>' ไม่ใช่อีเมล เพราะมาจากแฟ้มสำนักทะเบียน
#    ถ้าใส่อีเมลจริงลงไป ใบคำสั่งจะแตกเป็นคนละคนสองคน ชื่อเดียวกันสองหน้า
#    จึงยอมรับเฉพาะคีย์ที่มีอยู่แล้วในร่างที่ล็อก
FAC = {}
for _d in LOCK['duties']:
    if _d.get('role') == 'อาจารย์คุมวิชาตนเอง' and str(_d.get('email', '')).startswith('reg:'):
        FAC[_d['email']] = {'email': _d['email'], 'name': _d.get('name') or _d['email'][4:]}

UNAVAIL = set(INP.get('unavail') or {})
ZONE = {r['code']: r.get('zone', '') for r in INP['rooms']}
WHY = {}
for u in INP.get('unavail_log') or []:
    WHY['%s|%s' % (u['email'], u['date'])] = u.get('reason', '')

PER = lambda t: 'P1' if t < '12:00' else ('P2' if t < '15:30' else 'P3')

added, kept = [], 0
for x in doc['duties']:
    em, date = x['email'], x['date']
    key = '%s|%s' % (em, date)
    room, start, end = x['room'], x['start'], x['end']

    # เขียนซ้ำได้ — ถ้ามีใบนี้อยู่แล้วก็ข้ามไป ไม่ใช่เพิ่มซ้อน
    if any(d['email'] == em and d['date'] == date and d['start'] == start
           and d.get('room') == room for d in OUT['duties']):
        kept += 1
        continue

    OWN = x['role'] == 'อาจารย์คุมวิชาตนเอง'
    p = STACK.get(em) or (FAC.get(em) if OWN else None)
    if not p:
        raise SystemExit('เพิ่มเวร: ไม่รู้จัก %s (%s)' % (x.get('name') or em, em))
    if x['role'] == 'คุมสอบ' and not p.get('canProctor', True):
        raise SystemExit('เพิ่มเวร: %s คุมสอบไม่ได้' % p['name'])
    if key in UNAVAIL:
        raise SystemExit('เพิ่มเวร: %s ไม่ว่าง %s — %s'
                         % (p['name'], date, WHY.get(key, 'แจ้งไว้ในข้อมูลเข้า')))

    # หนึ่งคนหนึ่งเวรต่อวัน เว้นแต่ผู้ดูแลสั่งให้ซ้อนได้
    clash = [d for d in OUT['duties'] if d['email'] == em and d['date'] == date]
    if clash and not x.get('Allow_Overlap'):
        c = clash[0]
        raise SystemExit('เพิ่มเวร: %s มีเวรวันที่ %s อยู่แล้ว (%s %s %s)'
                         % (p['name'], date, c['start'], c.get('room') or '-', c['role']))

    # ห้องต้องมีการสอบจริงในช่วงนั้น — ไม่งั้นจะมีคนไปยืนเฝ้าห้องเปล่า
    here = [a for a in OUT['allocations']
            if a['room'] == room and a['date'] == date
            and a['start'] < end and start < a['end']]
    gh = [g for g in GUEST
          if g['room'] == room and g['date'] == date
          and g['start'] < end and start < g['end']]
    if not here and not gh:
        raise SystemExit('เพิ่มเวร: %s %s %s-%s ไม่มีการสอบในช่วงนั้น'
                         % (room, date, start, end))
    if gh and not OWN and not any(g.get('ourStaff') for g in gh):
        raise SystemExit('เพิ่มเวร: %s/%s ที่ %s เป็นตอนที่ขอใช้ห้องอย่างเดียว '
                         '(ourStaff ไม่ได้ตั้งไว้) คณะไม่ได้จัดกรรมการให้'
                         % (gh[0]['code'], gh[0]['sec'], room))

    # ห้องละกี่คน — ห้ามเกินโควตาที่ตั้งไว้ และห้ามคนเดิมซ้ำห้อง
    have = [d for d in OUT['duties'] if d.get('room') == room and d['date'] == date
            and d['start'] == start and d['role'] in ('คุมสอบ', 'อาจารย์คุมวิชาตนเอง')]
    # facultyBase = อาจารย์ประจำวิชายืนพื้นในห้องนั้นหนึ่งคน จึงกินโควตาไปหนึ่งที่
    # ตอนที่แยกหลายห้องตั้ง facultyBase ได้ห้องเดียว เพราะอาจารย์ยืนได้ห้องเดียว
    want = int((gh[0].get('staffNeeded') if gh else 0)
               or (here[0].get('staffNeeded') if here else 0) or 0)
    if gh and gh[0].get('facultyBase'):
        want = max(0, want - 1)
    if gh and want and len(have) >= want:
        raise SystemExit('เพิ่มเวร: %s มีผู้คุมครบ %d คนแล้ว' % (room, want))

    OUT['duties'].append({
        'email': em, 'date': date, 'start': start, 'end': end,
        'period': PER(start),
        'weekday': datetime.date.fromisoformat(date).isoweekday(),
        'role': x['role'], 'room': room, 'zone': ZONE.get(room, ''),
        'sectionKey': '%s|%s|%s|000' % (ROUND, x['course'], x['sec']),
        'addedAfterLock': True,
        'addedReason': x.get('reason', '')})
    added.append((p['name'], date, start, room, '%s/%s' % (x['course'], x['sec'])))

for a in added:
    print('เพิ่มเวร: %s · %s %s · %s · %s' % a)
if kept:
    print('มีอยู่แล้ว %d ใบ ข้ามไป' % kept)
if not added:
    raise SystemExit('ไม่มีอะไรต้องเพิ่ม (ใบเวร %d ใบเท่าเดิม)' % len(OUT['duties']))

# เตือนห้องที่ยังไม่ครบโควตา — ไม่ใช่ข้อผิดพลาด แต่ผู้ดูแลต้องรู้
for g in GUEST:
    if not g.get('ourStaff'):
        continue
    have = [d for d in OUT['duties'] if d.get('room') == g['room']
            and d['date'] == g['date'] and d['start'] == g['start']
            and d['role'] in ('คุมสอบ', 'อาจารย์คุมวิชาตนเอง')]
    want = max(0, int(g.get('staffNeeded') or 0) - (1 if g.get('facultyBase') else 0))
    if len(have) < want:
        print('⚠️ %s %s %s: พนักงานของคณะ %d คน ต้องการ %d — ยังขาด %d'
              % (g['room'], g['date'], g['start'], len(have), want, want - len(have)))

if WRITE:
    io.open('opt_output_MID.json', 'w', encoding='utf-8').write(
        json.dumps(OUT, ensure_ascii=False, indent=1))
    print('เขียน opt_output_MID.json แล้ว · ใบเวรรวม %d ใบ' % len(OUT['duties']))
    print('ขั้นต่อไป: apply_handovers_mid.py → build_web_mid.py --optimized '
          '→ inject_web_data_mid.py → freeze_mid.py --relock')
else:
    print('(ยังไม่เขียน — ใส่ --write)')
