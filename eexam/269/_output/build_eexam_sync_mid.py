# -*- coding: utf-8 -*-
"""ชุดข้อมูลที่จะส่งกลับขึ้นต้นทาง e-EXAM Data — รอบ 2/2569-MID

ปลายทางของเรา (หน้าเว็บ ตารางสอบ ใบคำสั่ง ใบเบิก ใบขอใช้สถานที่) ตรงกันหมดแล้ว
แต่ต้นทางที่อาจารย์เห็นในแอพ e-EXAM ยังไม่รู้เรื่องห้องและผู้คุมเลยสักแถว
แฟ้มนี้คือสะพานกลับ: ตอนสอบ → วันเวลา + ห้อง + คนคุมของห้องนั้น

อ่าน  web_data_mid.json         ชุดเดียวกับหน้าเว็บที่ประกาศไปแล้ว
      ../_data/guest_sections_2-2569.json  ตอนที่โผล่มาหลังล็อก
เขียน eexam_sync_mid.json       ให้ฟังก์ชันในแอพ e-EXAM หยิบไปลง
                                Schedules · Room_Assignments · Invigilators

⛔ ไม่ใส่คนจ่ายข้อสอบกับคนเปิดห้อง — อาจารย์ไม่ต้องรู้ และไม่ใช่ผู้คุมของห้อง
   (ผู้ดูแลสั่งไว้ตอนออกแบบเมลแจ้งเตือน 29 ธ.ค. 69)
   ยกเว้นคนจ่ายข้อสอบที่ถูกนับเป็นกรรมการของห้องนั้นอยู่แล้ว (ช่อง distHelp)
   เขาอยู่คุมจริงจนจบ ต้องมีชื่อ ไม่งั้นอาจารย์นึกว่าต้องอยู่คนเดียว

รัน: python3 build_eexam_sync_mid.py
"""
import json, io, os, collections, datetime

ROUND = '2/2569-MID'
WEB = json.load(io.open('web_data_mid.json', encoding='utf-8'))
if WEB['round'] != ROUND:
    raise SystemExit('คนละรอบกัน: %s' % WEB['round'])
G = '../_data/guest_sections_2-2569.json'
GUEST = json.load(io.open(G, encoding='utf-8'))['sections'] if os.path.exists(G) else []
NAME = {p['id']: p['name'] for p in WEB['people']}
TITLES = json.load(io.open('../_data/people_titles.json', encoding='utf-8'))

# ชื่อเต็มของพนักงาน ใช้ในเมลที่ส่งถึงอาจารย์ ชื่อเล่นในระบบอ่านไม่รู้ว่าใคร
FULL, MAIL = {}, {}
for em, row in (TITLES.get('people') or {}).items():
    n = str(row.get('short') or '').strip()
    if n and row.get('kind') == 'staff':
        FULL[n] = str(row.get('display') or n).strip()
        MAIL[n] = em

# ชื่อเล่นที่เราเรียกกันในตาราง สะกดไม่ตรงกับทะเบียนบุคคล ต่างกันสระตัวเดียว
# ถ้าไม่โยงไว้ ชื่อที่ส่งกลับต้นทางจะเป็นชื่อเล่นลอย ๆ ไม่มีอีเมล แอพจับคู่คนไม่ได้
ALIAS = {'พิชชา': 'พีชชา'}
for ours, theirs in ALIAS.items():
    if theirs in FULL and ours not in FULL:
        FULL[ours], MAIL[ours] = FULL[theirs], MAIL[theirs]

# ── ผู้คุมของแต่ละห้อง ──
# ใบเวรบอกวัน-เวลา-ห้อง ส่วนการ์ดห้องบอกว่าห้องนั้นมีตอนอะไรอยู่
# จึงจับคู่ด้วยคีย์เดียวกับที่หน้าเว็บใช้ ไม่ต้องเดาเอง
staff = collections.defaultdict(list)
for d in WEB['duties']:
    if d['role'] != 'proctor' or not d.get('room'):
        continue
    staff['%s|%s|%s' % (d['date'], d['time'], d['room'])].append(NAME[d['pid']])

# คนจ่ายข้อสอบที่ถูกนับเป็นกรรมการคุมห้องนั้นด้วย — ไม่ได้แปลว่าทุกช่วงห้องเดียว
# กติกาคือโควตาคนคุมตามจำนวนผู้เข้าสอบ หักอาจารย์ที่อยู่ในห้องและพนักงานที่จัดให้แล้ว
# ถ้ายังขาดอยู่ และช่วงนั้นมีห้องสอบห้องเดียว คนจ่ายข้อสอบก็อยู่คุมห้องนั้นต่อจนจบ
# (ถ้าขาดเกินกว่านั้นอีก ต้องจัดกรรมการเพิ่มตั้งแต่ตอน optimize ไม่ใช่มาฝากคนจ่าย)
# build_web_mid.py คิดไว้ให้แล้วในช่อง distHelp ที่นี่จึงแค่หยิบมาใช้ ไม่คิดใหม่
for key, cards in WEB['rooms'].items():
    for c in cards:
        for n in [x.strip() for x in str(c.get('distHelp') or '').split(',') if x.strip()]:
            if n not in staff[key]:
                staff[key].append(n)

sections = {}
for key, cards in WEB['rooms'].items():
    date, time, room = key.split('|')
    start, end = time.split('-')
    for c in cards:
        sec = str(c['sec']).zfill(3) if str(c['sec']).isdigit() else str(c['sec'])
        sk = '%s|%s|%s|000' % (ROUND, c['code'], sec)
        e = sections.setdefault(sk, {
            'sectionKey': sk, 'course': c['code'], 'sec': sec,
            'title': c.get('name') or '', 'date': date, 'start': start, 'end': end,
            'online': bool(c.get('online')), 'guest': bool(c.get('guest')),
            'ownPapers': bool(c.get('ownPapers')), 'rooms': []})
        if c.get('online'):
            continue                      # สอบออนไลน์ ไม่มีห้องจริงให้ลง
        e['rooms'].append({
            'room': room, 'students': int(c.get('n') or 0),
            'invigilators': [{'short': n, 'full': FULL.get(n, n),
                              'email': MAIL.get(n, '')}
                             for n in sorted(set(staff.get(key, [])))],
            # อาจารย์ประจำวิชาที่อยู่ในห้องนั้นจริง นับเป็นผู้คุมของห้องด้วย
            'facultyProctor': (c.get('teacher') or '') if c.get('facultyHere') else '',
            'staffNeeded': int(c.get('need') or 0)})
        # ห้องที่กลุ่มนี้ไปนั่งสมทบอยู่คนละช่วงกับเวลาสอบของตอน
        # ถ้าไม่ติดเวลากำกับไว้ ต้นทางจะอ่านว่าตอนนี้สอบห้องนี้ในเวลาของตัวเอง
        if c.get('coSeat'):
            e['rooms'][-1].update({'coSeat': True, 'at': time,
                                   'why': 'กลุ่มที่ย้ายไปนั่งสอบรอบ %s ห้องนี้' % time})
        if c.get('movedOut'):
            e['rooms'][-1].update({'movedOut': int(c['movedOut']),
                                   'movedTo': c.get('movedTo') or ''})

# ตอนที่แยกหลายห้อง ต้องเรียงห้องให้คงที่ ไม่งั้นรันทีไรสลับที ดูเหมือนมีการแก้
for e in sections.values():
    e['rooms'].sort(key=lambda r: r['room'])
    e['roomCount'] = len(e['rooms'])

out = {
    'round': ROUND,
    'generated': datetime.date.today().isoformat(),
    'source': 'web_data_mid.json (ชุดเดียวกับหน้าเว็บที่ประกาศ)',
    'note': [
        'ส่งกลับขึ้น e-EXAM Data: Schedules · Room_Assignments · Invigilators',
        'ผู้คุม = คนคุมสอบ และคนจ่ายข้อสอบที่นับเป็นกรรมการของห้องนั้น ไม่รวมคนเปิดห้อง',
        'ตอนที่สอบออนไลน์ไม่มีแถวห้อง แต่ยังมีวันเวลาไว้ให้อ้างอิง',
        'guest = ตอนที่ขอใช้ห้องของคณะ ไม่ได้อยู่ในร่างตารางสอบของเรา'],
    'summary': {
        'sections': len(sections),
        'rooms': sum(e['roomCount'] for e in sections.values()),
        'invigSlips': sum(len(r['invigilators']) for e in sections.values()
                          for r in e['rooms']),
        'online': sum(1 for e in sections.values() if e['online']),
        'guest': sum(1 for e in sections.values() if e['guest'])},
    'sections': [sections[k] for k in sorted(sections)]}

io.open('eexam_sync_mid.json', 'w', encoding='utf-8').write(
    json.dumps(out, ensure_ascii=False, indent=1))
s = out['summary']
print('ชุดส่งกลับต้นทาง: ตอน %d · ห้อง %d · ชื่อผู้คุม %d · ออนไลน์ %d · ขอใช้ห้อง %d'
      % (s['sections'], s['rooms'], s['invigSlips'], s['online'], s['guest']))
nostaff = [e['sectionKey'] for e in out['sections']
           if not e['online'] and not any(r['invigilators'] or r['facultyProctor']
                                          for r in e['rooms'])]
if nostaff:
    print('ตอนที่ยังไม่มีชื่อผู้คุมเลย %d ตอน: %s'
          % (len(nostaff), ', '.join(x.split('|', 1)[1] for x in nostaff[:8])))
print('เขียน eexam_sync_mid.json')
