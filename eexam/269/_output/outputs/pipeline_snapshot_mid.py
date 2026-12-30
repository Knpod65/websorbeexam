# -*- coding: utf-8 -*-
"""snapshot ของรอบกลางภาค 2/2569 สำหรับตัวสร้างเอกสาร (ใบเซ็นชื่อ · ปกซอง · ใบปะหน้าห้อง)

    python3 -I pipeline_snapshot_mid.py

ฝาแฝดของ pipeline_snapshot.py ซึ่งผูกกับรอบปลายภาค 1/2569 ไว้ตายตัว
อ่านไฟล์ของรอบนี้แทน
   _output/final_duties_mid.json · opt_output_MID.final.json · opt_input_MID.json · web_data_mid.json
 + รายชื่อนักศึกษาจาก work/regist_mid.xlsx (แฟ้มทะเบียน studentfacofregistall ที่ถอดรหัสแล้ว)

⚠️ แฟ้มทะเบียนมีข้อมูลนักศึกษา จึงต้องอยู่ใน work/ เท่านั้น ซึ่ง .gitignore กันไว้แล้ว
   ห้ามคัดลอกออกไปไว้ที่อื่นใน repo

คอลัมน์ที่ใช้จากแฟ้มทะเบียน: ID · NAME · SNAME · COURSENO · SECLEC · SECLAB · GRADE
   GRADE = 'W' คือถอนกระบวนวิชา — ผู้ดูแลสั่งให้ "คงชื่อไว้ แต่ขีดว่าถอน" (30 ธ.ค. 2569)
   จึงต่อท้ายชื่อว่า (ถอน W) ไม่ตัดออกจากใบ และไม่ลดจำนวนคนที่วางแผนไว้
   เพราะกรรมการคุมสอบต้องเห็นว่าที่นั่งว่างเพราะถอน ไม่ใช่เพราะขาดสอบ

การแบ่งนักศึกษาลงห้องของตอนที่แยกหลายห้อง: เรียงตามรหัสแล้วตัดตามจำนวนของแต่ละห้อง
ตามลำดับ seq เหมือนรอบก่อน เพราะทะเบียนไม่ได้บอกว่าใครนั่งห้องไหน
"""
import json, io, os, datetime, collections, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cfg import WORK
import openpyxl

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + os.sep
load = lambda n: json.load(io.open(D + n, encoding='utf-8'))

fin = load('final_duties_mid.json')
inp = load('opt_input_MID.json')
out = load('opt_output_MID.final.json')
web = load('web_data_mid.json')

REG = os.environ.get('REGIST_XLSX') or (WORK + 'regist_mid.xlsx')
if not os.path.exists(REG):
    raise SystemExit('ไม่พบ %s — วางแฟ้มทะเบียนที่ถอดรหัสแล้วไว้ที่นั่นก่อน' % REG)

wb = openpyxl.load_workbook(REG, read_only=True, data_only=True)
ws = wb[wb.sheetnames[0]]
rows = [r for r in ws.iter_rows(values_only=True)]
hi = next(i for i, r in enumerate(rows) if r and str(r[0]).strip() == 'ID')
head = [str(h).strip() if h is not None else '' for h in rows[hi]]
col = {h: i for i, h in enumerate(head)}
stu = collections.defaultdict(list)          # (วิชา, ตอน) -> [{id, name, w}]
for r in rows[hi + 1:]:
    if not r or not r[col['ID']]:
        continue
    sid = str(r[col['ID']]).strip()
    name = ('%s %s' % (r[col['NAME']] or '', r[col['SNAME']] or '')).strip()
    w = str(r[col['GRADE']] or '').strip().upper() == 'W'
    key = (str(r[col['COURSENO']]).strip(), str(r[col['SECLEC']]).strip().zfill(3))
    stu[key].append({'id': sid, 'name': name + (' (ถอน W)' if w else ''), 'w': w})
for v in stu.values():
    v.sort(key=lambda s: s['id'])

title = {}
for cards in web['rooms'].values():
    for c in cards:
        title[(c['code'], str(c['sec']))] = c.get('name', '')

# ห้องของแต่ละตอน เรียงตาม seq เพื่อตัดรายชื่อลงห้องให้คงที่ทุกครั้งที่รัน
by_sec = collections.defaultdict(list)
for a in out['allocations']:
    if str(a.get('room') or '').startswith('online') or not a.get('room'):
        continue
    for c, s in zip(a['course'].split('+'), a['sec'].split('+')):
        # ที่นั่ง on-site ของวิชาออนไลน์ใช้ตอนว่า "on-site" ไม่ใช่เลขตอน
        # เป็นห้องที่คณะกันให้เฉย ๆ ไม่มีใบเซ็นชื่อและไม่มีซองข้อสอบ
        if not str(s).strip().isdigit():
            continue
        by_sec[(c, str(s).zfill(3))].append(a)
for v in by_sec.values():
    v.sort(key=lambda a: (a['date'], a['start'], a.get('seq', 0), a['room']))

parts, short = [], []
for (c, s), allocs in sorted(by_sec.items()):
    roster = stu.get((c, s), [])
    # ตอนที่ใช้ห้องร่วมกับตอนอื่น (course เป็น A+B) นับยอดรวมของห้อง ไม่ใช่ของตอนนี้
    # จึงเทียบกับแผนไม่ได้ตรง ๆ ข้ามการเตือนไป ไม่งั้นจะเตือนผิดทุกครั้ง
    merged = any(len(a['course'].split('+')) > 1 for a in allocs)
    want = sum(a['students'] for a in allocs)
    if roster and want and not merged and len(roster) != want:
        short.append('%s/%s: แผน %d คน · ทะเบียน %d คน (ต่าง %+d)'
                     % (c, s, want, len(roster), len(roster) - want))
    i = 0
    for a in allocs:
        n = a['students'] if len(a['course'].split('+')) == 1 else len(roster)
        mine = roster[i:i + n]
        i += n
        parts.append(dict(course=c, sec=s, title=title.get((c, s), ''), room=a['room'],
                          zone=a.get('zone', ''), seq=a.get('seq', 1), date=a['date'],
                          start=a['start'], end=a['end'],
                          period=a.get('period') or ('P1' if a['start'] < '12:00' else 'P2' if a['start'] < '15:30' else 'P3'),
                          kind='extra' if a.get('isExtra') else 'regular',
                          n=n if not roster else len(mine),
                          students=[{'id': x['id'], 'name': x['name']} for x in mine],
                          added=bool(a.get('isExtra'))))

# ตอนที่ขอใช้ห้องของคณะ — อยู่ในเลเยอร์ของตัวเอง ไม่ได้อยู่ในผลของ optimizer
# แต่ก็ต้องมีใบเซ็นชื่อและซองข้อสอบเหมือนกัน และใบเวรของห้องพวกนี้อ้างถึงห้องนั้น
# ถ้าไม่ใส่เข้ามา ตัวตรวจของตัวสร้างเอกสารจะฟ้องว่า "ห้องไม่มีการสอบในช่วงนั้น"
GUEST = D + '../_data/guest_sections_2-2569.json'
for g in (json.load(io.open(GUEST, encoding='utf-8'))['sections']
          if os.path.exists(GUEST) else []):
    sec = str(g['sec']).zfill(3)
    if not sec.isdigit():
        continue
    roster = stu.get((str(g['code']), sec), [])
    taken = sum(1 for p in parts if p['course'] == str(g['code']) and p['sec'] == sec)
    mine = roster[:g['students']] if taken == 0 else roster[g['students'] * taken:
                                                            g['students'] * (taken + 1)]
    parts.append(dict(course=str(g['code']), sec=sec, title=g.get('title', ''),
                      room=g['room'], zone='PS', seq=taken + 1, date=g['date'],
                      start=g['start'], end=g['end'],
                      period='P1' if g['start'] < '12:00' else 'P2' if g['start'] < '15:30' else 'P3',
                      kind='regular', n=len(mine) or g['students'],
                      students=[{'id': x['id'], 'name': x['name']} for x in mine],
                      added=True))

people = {e: dict(name=c['Name'], type=c['Type'], unit=c.get('Unit', ''))
          for e, c in inp['contacts'].items()}
rooms = {r['code']: dict(zone=r.get('zone', '')) for r in inp['rooms']}
duties = []
for d in fin['duties']:
    x = {k: d[k] for k in ('email', 'date', 'start', 'end', 'period', 'role', 'course', 'sec',
                           'sectionKey', 'merged') if k in d}
    x['room'] = d.get('room') or ''
    x['zone'] = d.get('zone', '')
    x['count'] = d.get('count', 0)
    x['ext'] = d.get('ext', '')
    x['added'] = bool(d.get('addedAfterLock') or d.get('added'))
    x['swapped'] = bool(d.get('owner') and d.get('owner') != d.get('email'))
    duties.append(x)
    if x['room']:
        rooms.setdefault(x['room'], dict(zone=x['zone']))

snap = dict(schema='exam-output-snapshot/1', session=web.get('round', ''),
            builtAt=datetime.datetime.now().isoformat(timespec='seconds'),
            settings=dict(examKind='กลางภาค', examKindEn='Midterm', semester='2', year='2569',
                          faculty='คณะรัฐศาสตร์และรัฐประศาสนศาสตร์',
                          university='มหาวิทยาลัยเชียงใหม่',
                          claimRate=120, claimRateWeekend=200, externalUnit=''),
            people=people, rooms=rooms, parts=parts, duties=duties,
            externals=[], handovers=[], baseline=[])
json.dump(snap, open(WORK + 'snapshot_mid.json', 'w', encoding='utf-8'), ensure_ascii=False)
nw = sum(1 for v in stu.values() for x in v if x['w'])
print('snapshot_mid.json · ห้อง-ตอน %d · ใบเวร %d · คน %d · ห้อง %d'
      % (len(parts), len(duties), len(people), len(rooms)))
print('รายชื่อนักศึกษา %d ตอน · ถอน W %d คน' % (len(stu), nw))
if short:
    print('⚠️ จำนวนไม่ตรงกับแผน %d ตอน — ตรวจก่อนส่งเอกสาร:' % len(short))
    for line in short:
        print('   ' + line)
