# -*- coding: utf-8 -*-
"""หน้าเว็บ "เวรคุมสอบของฉัน" รอบกลางภาค 2/2569 — สร้างจากไฟล์สรุปที่ผู้ดูแลส่งมา

ใช้หน้าเดิมของรอบ 1/2569 เป็นแม่แบบ เปลี่ยนแค่ข้อมูล
รอบนี้ยังไม่มีการยกเวร ไม่มีตอนที่เพิ่มหลังประกาศ และไม่มีตารางของหน่วยงานอื่น
ช่องเหล่านั้นจึงว่าง หน้าเว็บซ่อนส่วนที่ไม่มีข้อมูลเอง

⚠️ ไฟล์สรุปมีสแตคสะสมเป็น "ยอดรวมต่อคน" เท่านั้น ไม่มีรายละเอียดรายวัน–ช่วง
   ตารางความถี่จึงแสดงเฉพาะเวรของรอบนี้ และตั้งธง cellHistory=false ไว้ให้หน้าเว็บ
   เปลี่ยนคำอธิบาย ไม่ให้ไปเขียนว่าเป็นยอดสะสม
"""
import openpyxl, json, collections, datetime, re

SRC = '/Users/kinompungpound/Downloads/สรุปตารางเวรคุมสอบกลางภาค_2-69_รวม_v3.xlsx'
ROUND = '2/2569-MID'   # ข้อมูลจากแฟ้มสรุป v3 (มีสถานะคนใหม่ สแตคจ่ายข้อสอบ และสถิติรวม)
wb = openpyxl.load_workbook(SRC, data_only=True)

def rows(t):
    ws = wb[t]; it = ws.iter_rows(values_only=True)
    head = [str(x).strip() if x is not None else '' for x in next(it)]
    return [dict(zip(head, r)) for r in it if any(x is not None for x in r)]

place   = rows('จัดห้อง (ตามตอน)')
proctor = rows('ผู้คุมสอบ (ตามห้อง)')
dist    = rows('จ่ายข้อสอบ')
opener  = rows('เปิดห้อง')
load    = rows('ภาระรายคน')
notes   = [c[0].value for c in wb['สมมติฐานและการตรวจ'].iter_rows() if c[0].value]

STACK_IDX = [1, 2, 3, 4, 5, 6, 7]                 # จันทร์→อาทิตย์
def cell(date, period):
    wd = datetime.date.fromisoformat(date).isoweekday()
    return (wd - 1) * 3 + int(str(period)[1]) - 1

# ── คน ──
# แถวท้ายแฟ้มเป็นสถิติรวม ไม่ใช่คน — แยกออกมาเก็บไว้ต่างหาก
STATS_ROWS = ('เวรรอบนี้', 'สแตครวมก่อน', 'สแตครวมหลัง', 'สแตคจ่ายก่อน', 'สแตคจ่ายหลัง')
def num(x):
    try: return float(re.sub(r'[^0-9.\-]', '', str(x)))
    except Exception: return None
teamStats, persons = {}, []
for r in load:
    n = str(r['ชื่อ'] or '').strip()
    if not n: continue
    if n.startswith(STATS_ROWS):
        teamStats[n] = {'min': num(r['รวมเวรรอบนี้']), 'max': num(r['สแตครวมก่อน']),
                        'median': num(r['สแตครวมหลัง']), 'mean': num(r['เพิ่ม']),
                        'sd': num(r['สแตคจ่ายข้อสอบก่อน (3 รอบ)'])}
    else: persons.append(r)
load = persons

pid, people = {}, []
for i, r in enumerate(load):
    name = str(r['ชื่อ']).strip()
    pid[name] = 'p%d' % i
    people.append({'id': pid[name], 'name': name, 'kind': 'staff',
                   'canProctor': (r['คุมสอบ'] or 0) > 0 or name != 'ชนะชล',
                   'inDistPool': r['สแตคจ่ายข้อสอบก่อน (3 รอบ)'] is not None
                                 or (r['จ่ายข้อสอบ'] or 0) > 0,
                   'before': [0] * 21, 'after': [0] * 21,
                   'isNew': str(r['สถานะ'] or '').strip() == 'คนใหม่',
                   'stackBefore': r['สแตครวมก่อน'], 'stackAfter': r['สแตครวมหลัง'],
                   'distBefore': r['สแตคจ่ายข้อสอบก่อน (3 รอบ)'],
                   'distAfter': r['สแตคจ่ายข้อสอบหลัง'],
                   'roundProctor': r['คุมสอบ'] or 0, 'roundDist': r['จ่ายข้อสอบ'] or 0,
                   'roundOpener': r['เปิดห้อง'] or 0, 'roundTotal': r['รวมเวรรอบนี้'] or 0})
byname = {p['name']: p for p in people}

# ── เวร ──
duties = []
def add(name, date, time, period, role, room, code='', sec=''):
    name = str(name).strip()
    if not name: return
    if name not in pid: raise SystemExit('ไม่รู้จักชื่อ: ' + name)
    duties.append({'pid': pid[name], 'date': date, 'time': time, 'p': period,
                   'role': role, 'room': room or None, 'count': 1,
                   'course': code, 'sec': sec})
    byname[name]['after'][cell(date, period)] += 1

for r in proctor:
    for who in re.split(r'[,·]', str(r['ผู้คุมสอบ (พนักงาน)'] or '')):
        add(who, str(r['วันที่']), str(r['เวลา']), str(r['ช่วง']), 'proctor',
            r['ห้อง'], str(r['รหัสวิชา']), str(r['ตอน']))
PERIOD_TIME = {}
for r in place: PERIOD_TIME.setdefault((str(r['วันที่']), str(r['ช่วง'])), str(r['เวลา']))
for r in dist:
    d, p = str(r['วันที่']), str(r['ช่วง'])
    add(r['ผู้จ่ายข้อสอบ'], d, PERIOD_TIME.get((d, p), ''), p, 'dist', None)
# ผู้เปิดห้องนับวันละ 1 เวร ลงไว้ที่ช่วงแรกของวันนั้น
for r in opener:
    d = str(r['วันที่'])
    ps = sorted({str(x['ช่วง']) for x in place if str(x['วันที่']) == d})
    add(r['ผู้เปิดห้อง'], d, PERIOD_TIME.get((d, ps[0]), ''), ps[0], 'opener', None)

# ── ชื่อวิชาและอาจารย์ประจำวิชา (จากระบบทะเบียน เทอม 2/2569) ──
# กติกาที่ผู้ดูแลให้ไว้: ตอนที่มีอาจารย์คนเดียว คนนั้นคือผู้คุมของตอนนั้นเลย
# ตอนที่มีหลายคน ต้องรอยืนยันว่าใครมาคุม จึงเว้นชื่อไว้ แล้วลิสต์ออกมาให้ไปถาม
REG = json.load(open('../_data/instructors_2-2569.json', encoding='utf-8'))
REG_TERM, REG_SEC = REG['term'], REG['sections']
need_ask = []

# ── ห้องสอบ ──
rooms = collections.defaultdict(list)
need = {(str(r['วันที่']), str(r['เวลา']), r['ห้อง'], str(r['รหัสวิชา']), str(r['ตอน'])): r
        for r in proctor}
for r in place:
    k = '%s|%s|%s' % (str(r['วันที่']), str(r['เวลา']), r['ห้อง'])
    pr = need.get((str(r['วันที่']), str(r['เวลา']), r['ห้อง'], str(r['รหัสวิชา']), str(r['ตอน'])), {})
    code, sec = str(r['รหัสวิชา']), str(r['ตอน']).zfill(3)
    reg = REG_SEC.get(code + '|' + sec, {})
    lecs = reg.get('lecturers') or []
    if len(lecs) > 1 and (code, sec) not in [x[0] for x in need_ask]:
        need_ask.append([(code, sec), str(r['วันที่']), str(r['เวลา']), r['ห้อง'],
                         reg.get('title', ''), lecs])
    rooms[k].append({'code': code, 'sec': str(r['ตอน']),
                     'name': reg.get('title') or '',
                     'room': r['ห้อง'], 'n': r['นศ.ในห้อง'], 'full': r['% ใช้ที่นั่ง'],
                     'teacher': lecs[0] if len(lecs) == 1 else '',
                     'teacherOptions': lecs if len(lecs) > 1 else None,
                     'need': pr.get('พนักงานที่ต้องการ', 0),
                     'distHelp': None, 'range': '(ไม่มีรายชื่อจริง)', 'squeeze': 0,
                     'added': False, 'key': '%s/%s' % (r['รหัสวิชา'], r['ตอน'])})

slots = sorted({(str(r['วันที่']), str(r['เวลา']), str(r['ช่วง'])) for r in place})
slots = [{'date': a, 'time': b, 'p': c} for a, b, c in slots]
days = sorted({s['date'] for s in slots})
d0, d1 = datetime.date.fromisoformat(days[0]), datetime.date.fromisoformat(days[-1])
days = [(d0 + datetime.timedelta(days=n)).isoformat() for n in range((d1 - d0).days + 1)]

# ── วันไม่ว่าง ที่ระบุไว้ในหน้าสมมติฐาน ──
unavail = ([{'pid': pid['ธนภัทร'], 'date': d, 'reason': 'ไม่ปฏิบัติงานเสาร์–อาทิตย์'}
            for d in ('2027-01-23', '2027-01-24')] +
           [{'pid': pid['ณภัคสุรางค์'], 'date': d, 'reason': 'แจ้งไม่ว่าง 22–24 ม.ค.'}
            for d in ('2027-01-22', '2027-01-23', '2027-01-24')])

DATA = {'round': ROUND, 'generated': datetime.date.today().isoformat(),
        'cellHistory': False,
        'summary': {'rooms': len(place), 'slots': len(slots), 'duties': len(duties),
                    'counted': len(duties), 'cap': 3,
                    'swaps': 0, 'added': 0, 'ext': 0},
        'addedSections': [], 'days': days, 'slots': slots,
        'stackCols': ['จ.-P1','จ.-P2','จ.-P3','อ.-P1','อ.-P2','อ.-P3','พ.-P1','พ.-P2','พ.-P3',
                      'พฤ.-P1','พฤ.-P2','พฤ.-P3','ศ.-P1','ศ.-P2','ศ.-P3','ส.-P1','ส.-P2','ส.-P3',
                      'อา.-P1','อา.-P2','อา.-P3'],
        'people': sorted(people, key=lambda p: p['name']),
        'duties': duties, 'rooms': rooms,
        'problems': [n for n in notes if n.startswith('ไม่รวม')],
        'roomBldg': {}, 'distBldg': {}, 'unavail': unavail,
        'swaps': [], 'clash': [], 'extRooms': [], 'assumptions': notes,
        'teamStats': teamStats, 'teacherFrom': REG_TERM}
json.dump(DATA, open('web_data_mid.json', 'w', encoding='utf-8'), ensure_ascii=False)

# ── ตรวจกับหน้า "ภาระรายคน" ──
got = collections.Counter()
for d in duties: got[(d['pid'], d['role'])] += 1
bad = []
for r in load:
    n = str(r['ชื่อ']).strip()
    for role, col in (('proctor', 'คุมสอบ'), ('dist', 'จ่ายข้อสอบ'), ('opener', 'เปิดห้อง')):
        if got[(pid[n], role)] != (r[col] or 0):
            bad.append('%s %s: แฟ้ม %s ≠ นับได้ %d' % (n, col, r[col], got[(pid[n], role)]))
have = {(c['code'], c['sec']) for v in rooms.values() for c in v if c['teacher']}
allsec = {(c['code'], c['sec']) for v in rooms.values() for c in v}
print('ชื่อวิชา %d/%d ตอน · อาจารย์คนเดียวลงชื่อได้เลย %d · ต้องถามก่อน %d'
      % (len({(c['code'], c['sec']) for v in rooms.values() for c in v if c['name']}),
         len(allsec), len(have), len(need_ask)))
for k, d, t, rm, ti, ls in need_ask:
    print('   %s/%s  %s %s %-8s %s → %s' % (k[0], k[1], d, t, rm, ti[:34], ' · '.join(ls)))
print('คน %d · เวร %d · ห้อง %d · ช่วงสอบ %d · วัน %d'
      % (len(people), len(duties), len(place), len(slots), len(opener)))
print('ตรงกับหน้าภาระรายคน' if not bad else 'ไม่ตรง:\n  ' + '\n  '.join(bad))
