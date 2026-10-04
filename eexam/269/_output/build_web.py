# -*- coding: utf-8 -*-
"""สร้าง DATA ของหน้าเว็บ "เวรคุมสอบของฉัน" จากผลล่าสุด + การยกเวรที่อนุมัติแล้ว
ชั้นข้อมูล: ร่าง (optimize)  +  การยกเวร (ชั้นตารางงานจริง) → ติดธง swapped ให้ใบที่เปลี่ยนมือ"""
import json, collections, datetime, sys

inp = json.load(open('opt_input_D.json', encoding='utf-8'))
# ร่างที่ "ประกาศออกไปแล้ว" — ใช้เทียบว่าตอนไหนเพิ่มเข้ามาทีหลัง
pub = json.load(open('../_data/draft_published.json', encoding='utf-8'))
PUBLISHED = {tuple(x) for x in pub['sections']}
out = json.load(open('opt_output_D.json', encoding='utf-8'))
fin = json.load(open('final_duties.json', encoding='utf-8'))
ad  = json.load(open('admin_actions.json', encoding='utf-8'))

contacts = inp['contacts']; settings = inp['settings']
ROLE = {'คุมสอบ': 'proctor', 'จ่ายข้อสอบ': 'dist', 'เปิดห้อง': 'opener',
        'อาจารย์คุมวิชาตนเอง': 'own'}
PER = {'P1': 'เช้า', 'P2': 'บ่าย', 'P3': 'เย็น'}

emails = sorted({d['email'] for d in fin['duties']} |
                {e for e, s in settings.items() if s.get('Active') == 'TRUE'})
pid = {e: 'p%d' % n for n, e in enumerate(emails)}

SKIP = {'kanokwan.pribwai@cmu.ac.th': 'หัวหน้างานบริหารงานบุคคล — ไม่ทำเวรสอบเลย',
        'kraipol.p@cmu.ac.th': 'หัวหน้างานยุทธศาสตร์ฯ — ไม่ทำเวรสอบเลย',
        'napaporn.ph@cmu.ac.th': 'หัวหน้างานหลักสูตรฯ — ไม่ทำเวรสอบเลย',
        'rapattra.h@cmu.ac.th': 'หัวหน้างานวิจัย — ไม่ทำเวรสอบเลย',
        'paweena.t@cmu.ac.th': 'เลขานุการคณะฯ — ไม่ทำเวรสอบเลย'}

stk = {p['email']: p for p in inp['stack_people']}
COLS = ['จ.-P1','จ.-P2','จ.-P3','อ.-P1','อ.-P2','อ.-P3','พ.-P1','พ.-P2','พ.-P3',
        'พฤ.-P1','พฤ.-P2','พฤ.-P3','ศ.-P1','ศ.-P2','ศ.-P3','ส.-P1','ส.-P2','ส.-P3',
        'อา.-P1','อา.-P2','อา.-P3']
def cell(wd, p): return (wd - 1) * 3 + int(p[1]) - 1

people = []
for e in emails:
    c = contacts.get(e, {})
    before = [0] * 21
    for k, v in (stk.get(e, {}).get('byCell') or {}).items():
        wd, p = k.split('|'); before[cell(int(wd), p)] += v
    after = list(before)
    for d in fin['duties']:
        if d['email'] == e and d.get('count'):
            after[cell(d['weekday'], d['period'])] += 1
    row = {'id': pid[e], 'name': c.get('Name', e), 'kind':
           'teacher' if c.get('Type') == 'faculty' else 'staff',
           'canProctor': settings.get(e, {}).get('Invig_Eligible') == 'TRUE',
           'inDistPool': settings.get(e, {}).get('Distributor_Pool') == 'TRUE',
           'before': before, 'after': after}
    if e in SKIP: row['note'] = SKIP[e]
    people.append(row)
people.sort(key=lambda r: (r['kind'] != 'staff', r['name']))

title = {}
for s in inp['sections']:
    title[s['Section_Key']] = s.get('Course_Title', '')
def is_added(alloc):
    """ตอนนี้ไม่มีอยู่ในร่างที่ประกาศออกไป = เพิ่มเข้ามาทีหลัง
    ตอนที่ถูกรวมห้อง (code มี '+') นับว่าเพิ่ม ก็ต่อเมื่อทุกส่วนไม่อยู่ในร่าง"""
    parts = list(zip(alloc['course'].split('+'), alloc['sec'].split('+')))
    return all(t not in PUBLISHED for t in parts)

added_rooms = {'%s|%s|%s' % (a['date'], a['start'], a['room'])
               for a in out['allocations'] if is_added(a)}
added_keys = {a['sectionKey'] for a in out['allocations'] if is_added(a)}

duties = []
for d in fin['duties']:
    row = {'pid': pid[d['email']], 'date': d['date'],
           'time': d['start'] + '-' + d['end'], 'p': d['period'],
           'role': ROLE.get(d['role'], d['role']), 'room': d['room'] or None,
           'count': d.get('count', 0)}
    # ใบที่ไม่นับซ้ำ บอกด้วยว่าไปรวมกับเวรใด จะได้ไม่ดูเหมือนเวรหาย
    if d.get('merged'): row['merged'] = d['merged']
    # เวรของอีกระบบ (กลุ่มวิชาภาษาอังกฤษ) — แสดงรวมเพื่อให้เห็นภาระจริงและจุดที่ชนกัน
    if d.get('ext'):
        row['ext'] = d['ext']
        row['course'] = d['course'] + (('/' + d['sec']) if d['sec'] else '')
    if d.get('pending'):
        row['pending'] = True; row['pendingWhy'] = d.get('pendingWhy', '')
    # เวรที่เกิดจากตอนที่เพิ่มเข้ามาหลังประกาศร่าง
    if '%s|%s|%s' % (d['date'], d['start'], d['room'] or '') in added_rooms:
        row['added'] = True
    if d.get('swapped'):
        row['swapped'] = True
        row['fromPid'] = pid.get(d['swappedFrom'], '')
        row['fromName'] = contacts.get(d['swappedFrom'], {}).get('Name', d['swappedFrom'])
    duties.append(row)

rooms = collections.defaultdict(list)
draft_rows = json.load(open('draft_roster.json', encoding='utf-8'))['rows']

# ⚠️ การ์ดห้องยึดตามร่างที่ประกาศ ไม่ใช่ผล optimize
# ตั้งแต่ตรึงร่าง ใบเวรใช้ห้องตามร่าง แต่ optimize ย้ายห้องของตัวเองไปแล้ว
# ถ้าหยิบจาก optimize ตรง ๆ คนจะเห็นชื่อวิชาผิดห้อง (เคส 29 ต.ค. PSB1204/1205)
# เอาเฉพาะรายละเอียดที่ร่างไม่มี (ความจุ ช่วงรหัส นศ. จำนวนคนที่ต้องใช้) มาจาก optimize
ALLOC = {}
for a in out['allocations']:
    for cs in zip(a['course'].split('+'), a['sec'].split('+')):
        ALLOC[(a['date'], a['start']) + cs] = a

def card(date, start, end, room, code, sec, n, added):
    a = ALLOC.get((date, start, code, sec)) or {}
    cap = a.get('seatsUsable') or 0
    return {'code': code, 'sec': sec, 'name': title.get(a.get('sectionKey', ''), ''),
            'room': room, 'n': n,
            'full': round(100 * n / cap, 1) if cap else 0,
            'teacher': contacts.get(a.get('facultyEmail') or '', {}).get('Name', ''),
            'need': a.get('staffNeeded', 0),
            'distHelp': contacts.get(a.get('distHelps') or '', {}).get('Name') if a.get('distHelps') else None,
            'range': (a['idFrom'] + ' - ' + a['idTo']) if a.get('idFrom') else '(ไม่มีรายชื่อจริง)',
            'squeeze': a.get('squeeze') or 0, 'added': added,
            'key': a.get('sectionKey', code + '/' + sec)}

for r in draft_rows:
    if not r['date'] or r['code'] == '140104' or r['room'] in (None, 'online', ''): continue
    k = '%s|%s-%s|%s' % (r['date'], r['start'], r['end'], r['room'])
    for sec in str(r['sec']).split('+'):
        rooms[k].append(card(r['date'], r['start'], r['end'], r['room'],
                             r['code'], sec, r['n'], False))
for a in out['allocations']:          # ตอนที่เพิ่มหลังประกาศร่าง
    if not is_added(a): continue
    k = '%s|%s-%s|%s' % (a['date'], a['start'], a['end'], a['room'])
    for code, sec in zip(a['course'].split('+'), a['sec'].split('+')):
        rooms[k].append(card(a['date'], a['start'], a['end'], a['room'],
                             code, sec, a['students'], True))

# ห้องที่มีสองวิชาซ้อนกันในช่วงเดียว — บอกให้รู้ ไม่ใช่ซ่อน
clash = [{'date': k.split('|')[0], 'time': k.split('|')[1], 'room': k.split('|')[2],
          'what': sorted({'%s/%s' % (e['code'], e['sec']) for e in v})}
         for k, v in rooms.items()
         if len({(e['code'], e['sec']) for e in v}) > 1
         and any(e['added'] for e in v) != all(e['added'] for e in v)]

slots = []
for k in sorted({(d['date'], d['start'] + '-' + d['end'], d['period']) for d in fin['duties']}):
    slots.append({'date': k[0], 'time': k[1], 'p': k[2]})
days = sorted({s['date'] for s in slots})
d0, d1 = datetime.date.fromisoformat(days[0]), datetime.date.fromisoformat(days[-1])
days = [(d0 + datetime.timedelta(days=n)).isoformat() for n in range((d1 - d0).days + 1)]

unavail = []
for r in ad.get('unavailability', []):
    if r['Exam_Date'] == '*WEEKEND*':
        for s in slots:
            if datetime.date.fromisoformat(s['date']).isoweekday() >= 6:
                unavail.append({'pid': pid.get(r['Email'], ''), 'date': s['date'],
                                'reason': r['Reason']})
    elif r['Email'] in pid:
        unavail.append({'pid': pid[r['Email']], 'date': r['Exam_Date'], 'reason': r['Reason']})

swaps = []
for h in ad.get('handovers', []):
    key = h['From_Email'] + '|' + h['Exam_Date'] + '|' + h['Period']
    swaps.append({'date': h['Exam_Date'], 'p': h['Period'], 'duty': h['Duty'],
                  'fromName': h['From_Name'], 'toName': h.get('To_Name', ''),
                  'done': key in fin['applied'],
                  'why': next((x['why'] for x in fin['refused']
                               if x['h']['From_Email'] == h['From_Email']
                               and x['h']['Exam_Date'] == h['Exam_Date']
                               and x['h']['Period'] == h['Period']), '')})

distBldg = {}
for d in fin['duties']:
    if d['role'] == 'จ่ายข้อสอบ' and d.get('zone'):
        distBldg['%s|%s-%s|%s' % (d['date'], d['start'], d['end'],
                                  contacts.get(d['email'], {}).get('Name', d['email']))] = d['zone']

# ── ห้องของตารางอื่น (ภาษาอังกฤษ / 140104) ──
# ผู้เปิดห้องต้องรู้ว่าวันนั้นช่วงนั้นมีห้องไหนเป็นของตารางอื่นบ้าง รวมห้องที่ยังไม่มีชื่อผู้คุม
engr = json.load(open('../_data/english_roster.json', encoding='utf-8'))
extRooms = []
for r in engr['rows']:
    if not r['room']: continue
    extRooms.append({'date': r['date'], 'time': r['start'] + '-' + r['end'],
                     'room': r['room'], 'code': r['course'], 'sec': r['sec'],
                     'n': r['n'], 'who': r['invigilators'],
                     'system': engr['system'].split(' (')[0]})
for r in draft_rows:
    if r['code'] != '140104' or not r['date']: continue
    extRooms.append({'date': r['date'], 'time': r['start'] + '-' + r['end'],
                     'room': r['room'], 'code': r['code'], 'sec': r['sec'],
                     'n': r['n'], 'who': r['invigilators'], 'system': 'วิชา 140104'})
extRooms.sort(key=lambda x: (x['date'], x['time'], x['room']))

DATA = {'round': inp['meta']['session'] if isinstance(inp.get('meta'), dict) and 'session' in inp['meta'] else '1/2569-FINAL',
        'generated': datetime.date.today().isoformat(),
        'summary': {'rooms': len(out['allocations']), 'slots': len(slots),
                    'duties': len(fin['duties']),
                    'counted': sum(d.get('count', 0) for d in fin['duties']),
                    'cap': out['baseCap'],
                    'swaps': sum(1 for s in swaps if s['done']),
                    'added': sum(1 for d in duties if d.get('added')),
                    'ext': sum(1 for d in duties if d.get('ext'))},
        'addedSections': sorted({(a['course'], a['sec'],
                                  title.get(a['sectionKey'], ''))
                                 for a in out['allocations'] if is_added(a)}),
        'days': days, 'slots': slots, 'stackCols': COLS, 'people': people,
        'duties': duties, 'rooms': rooms,
        'problems': [p['detail'] for p in out['roomProblems']] + [s['detail'] for s in out['shortages']],
        'roomBldg': {r['code']: r.get('zone', '') for r in inp['rooms'] if r.get('borrowed')},
        'distBldg': distBldg, 'unavail': unavail, 'swaps': swaps, 'clash': clash,
        'extRooms': extRooms}
json.dump(DATA, open('web_data.json', 'w', encoding='utf-8'), ensure_ascii=False)
for c in clash: print('⚠️ ห้องซ้อน:', c['date'], c['time'], c['room'], ' + '.join(c['what']))
print('people %d · duties %d (ยกเวร %d) · rooms %d · slots %d' %
      (len(people), len(duties), DATA['summary']['swaps'], len(rooms), len(slots)))
