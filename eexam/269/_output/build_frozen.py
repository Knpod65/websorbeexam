# -*- coding: utf-8 -*-
"""ตารางเวร "ของจริง" = ร่างที่ประกาศ (ตรึง) + ยกเวร + ตอนที่เพิ่มหลังประกาศ

⛔ ไม่ optimize ทับ — ร่างประกาศไปแล้ว ทุกคนรู้เวรตัวเองแล้ว
   การ optimize ใหม่จะสลับคนที่ไม่ได้ขออะไรไปทั้งตาราง
"""
import json, collections, datetime, re

draft = json.load(open('draft_roster.json', encoding='utf-8'))['rows']
inp   = json.load(open('opt_input_D.json', encoding='utf-8'))
out   = json.load(open('opt_output_D.json', encoding='utf-8'))
ad    = json.load(open('admin_actions.json', encoding='utf-8'))
pub   = json.load(open('../_data/draft_published.json', encoding='utf-8'))
PUBLISHED = {tuple(x) for x in pub['sections']}
contacts, settings = inp['contacts'], inp['settings']

TITLES = ('ผศ.ดร.', 'รศ.ดร.', 'อ.ดร.', 'ผศ.', 'รศ.', 'อ.', 'ดร.')
def short(n):
    for p in ('นางสาว', 'นาง', 'นาย') + TITLES: n = n.replace(p, '')
    return n.strip().split(' ')[0]

# ชื่อต้นซ้ำกันได้ (พรชนก มี 2 คน — อาจารย์กับพนักงาน คนละคนกัน)
# คอลัมน์กรรมการในร่างเขียนชื่อพนักงานเสมอ จึงจับคู่เฉพาะฝั่งพนักงาน
STAFF = {}; FACULTY = {}
for e, c in contacts.items():
    (FACULTY if c.get('Type') == 'faculty' else STAFF).setdefault(short(c.get('Name', '')), e)
amb = collections.Counter(short(c.get('Name', '')) for c in contacts.values())
AMBIGUOUS = {k for k, v in amb.items() if v > 1}

ZONE = {x['code']: x.get('zone', '') for x in inp['rooms']}
ROOMFIX = {'ห้องประชุมใหญ่': 'AUD50'}
unknown = collections.Counter()
def staff_email(name):
    """ชื่อในเอกสารพิมพ์ไม่ตรงกับฐานรายชื่อได้ เช่น 'วีรภัทร' กับ 'วีรภัทร์'
    จึงลองตัดไม้ทัณฑฆาต/สระท้ายออกก่อนจะยอมแพ้ — แต่ต้องเหลือคู่ที่ตรงเพียงคู่เดียว"""
    n = short(str(name))        # ฟอร์มเขียนเต็มชื่อ-นามสกุลก็ได้ ตัดให้เหลือชื่อต้น
    if not n: return None
    e = STAFF.get(n)
    if e: return e
    base = n.rstrip('์')
    hit = [v for k, v in STAFF.items() if k.rstrip('์') == base]
    if len(hit) == 1: return hit[0]
    unknown[n] += 1
    return None

# ── ① เวรจากร่างที่ประกาศ ──
duties = []
for r in draft:
    # 140104 เป็นตารางของอีกหน่วยงาน (ออนไลน์เกือบทั้งหมด) — ไปเข้าชั้น "ไม่นับเวร" ข้างล่าง
    if not r['date'] or r['room'] in (None, 'online') or r['code'] == '140104': continue
    room = ROOMFIX.get(r['room'], r['room'])
    base = {'date': r['date'], 'start': r['start'], 'end': r['end'],
            'period': 'P1' if r['start'] < '12:00' else ('P2' if r['start'] < '15:30' else 'P3'),
            'weekday': datetime.date.fromisoformat(r['date']).isoweekday(),
            'room': room, 'sectionKey': '%s|%s' % (r['code'], r['sec']),
            'course': r['code'], 'sec': r['sec'], 'src': 'ร่าง'}
    for who in r['invigilators']:
        e = staff_email(who)
        if e: duties.append(dict(base, email=e, role='คุมสอบ', pending=r['pending']))
    if r['teacher']:
        e = FACULTY.get(short(r['teacher']))
        if e: duties.append(dict(base, email=e, role='อาจารย์คุมวิชาตนเอง'))
    # ช่วงหนึ่งมีผู้จ่ายข้อสอบได้โซนละคน ร่างเขียนชื่อไว้บนแถวของโซนนั้น
    # ห้องของแถวจึงเป็นตัวบอกว่าเขารับผิดชอบโซนไหน (27 ต.ค. มี PS กับ EC พร้อมกัน)
    zone = ZONE.get(room, '')
    if r['distributor']:
        e = staff_email(r['distributor'])
        if e: duties.append(dict(base, email=e, role='จ่ายข้อสอบ', room='',
                                 zone=zone, pending=r['pending']))
    if r['opener']:
        e = staff_email(r['opener'])
        # ผู้เปิดห้องเป็นคนเดียวทั้งวัน ไม่ได้แบ่งตามโซน จึงไม่ติดโซนให้
        if e: duties.append(dict(base, email=e, role='เปิดห้อง', room=''))
# ซ้ำซ้อน: คนจ่าย/คนเปิดถูกเขียนซ้ำในหลายแถวของช่วงเดียวกัน
seen = set(); uniq = []
for d in duties:
    k = (d['email'], d['date'], d['start'], d['role'], d['room'], d.get('zone', ''))
    if k in seen: continue
    seen.add(k); uniq.append(d)
duties = uniq

# ── ② ตอนที่เพิ่มหลังประกาศร่าง — เอาเวรจากผล optimize มาเติม ──
def is_added(a):
    return all((c, s) not in PUBLISHED
               for c, s in zip(a['course'].split('+'), a['sec'].split('+')))
# เก็บวิชา/ตอนของห้องไว้ด้วย ไม่งั้นใบยกเวรที่อ้างรหัสวิชาจะหาเวรนี้ไม่เจอ
added_rooms = {(a['date'], a['start'], a['room']): a
               for a in out['allocations'] if is_added(a)}
for d in out['duties']:
    a = added_rooms.get((d['date'], d['start'], d['room']))
    if a:
        duties.append(dict(d, src='เพิ่มหลังประกาศ', added=True,
                           course=a['course'], sec=a['sec'],
                           sectionKey=a['sectionKey'], pending=False))

# ── ③ ยกเวร — ซ้อนทับบนร่าง ──
busy = collections.defaultdict(set)
for d in duties: busy[(d['email'], d['date'])].add(d['period'])
applied, refused = [], []
# การยกเวรต่อกันเป็นทอด ๆ ได้ (ก→ข แล้ว ข→ค) ถ้าทำรอบเดียวตามลำดับในแฟ้ม
# ใบที่สองจะหาเวรไม่เจอ เพราะตอนนั้นยังไม่ได้ย้ายมาถึงมือเขา จึงวนจนกว่าจะนิ่ง
pending_h = list(ad['handovers'])
for _round in range(5):
    again = []
    for h in pending_h:
        frm, to = h['From_Email'], h.get('To_Email')
        if not to:
            to = staff_email(h.get('To_Name', '')) or ''
        want = re.search(r'(\d{6})/(\d{3})', h['Duty'])
        cand = [d for d in duties if d['email'] == frm and d['date'] == h['Exam_Date']
                and d['period'] == h['Period'] and d['role'] != 'อาจารย์คุมวิชาตนเอง']
        if want:  cand = [d for d in cand if d['course'] == want.group(1)]
        elif 'จ่ายข้อสอบ' in h['Duty']: cand = [d for d in cand if d['role'] == 'จ่ายข้อสอบ']
        if not cand: again.append((h, 'ไม่มีใบเวรนี้ในร่าง')); continue
        if not to:   again.append((h, 'ไม่รู้อีเมลผู้รับ')); continue
        if h['Period'] in busy[(to, h['Exam_Date'])]:
            again.append((h, 'ผู้รับติดเวรอื่นในช่วงเดียวกัน')); continue
        d = cand[0]; d['swappedFrom'] = frm; d['email'] = to; d['swapped'] = True
        busy[(to, h['Exam_Date'])].add(h['Period']); busy[(frm, h['Exam_Date'])].discard(h['Period'])
        applied.append(h)
    if len(again) == len(pending_h): refused = again; break
    pending_h = [h for h, _ in again]
    refused = again

# ── ③¼ ย้ายห้องรายคนที่ผู้ดูแลสั่ง — คนเดิม ช่วงเดิม เปลี่ยนแค่ห้อง ──
# เป็นการมอบหมายห้อง ไม่ใช่การยกเวร เวรจึงไม่หายไปไหน แค่ย้ายที่ยืน
for mv in ad.get('staff_moves', []):
    hit = [d for d in duties
           if d['email'].lower() == str(mv['Email']).lower()
           and d['date'] == mv['Exam_Date'] and d['start'] == mv['Start_Time']
           and d['room'] == mv['From_Room'] and d['role'] == 'คุมสอบ']
    if not hit:
        print('⚠️ ย้ายห้องไม่สำเร็จ:', mv['Name'], mv['Exam_Date'], mv['From_Room']); continue
    dest = next((r for r in draft if r['date'] == mv['Exam_Date']
                 and r['start'] == mv['Start_Time']
                 and ROOMFIX.get(r['room'], r['room']) == mv['To_Room']), None)
    d = hit[0]
    d['room'] = mv['To_Room']
    d['movedFrom'] = mv['From_Room']
    if dest:
        d['course'], d['sec'] = dest['code'], dest['sec']
        d['sectionKey'] = '%s|%s' % (dest['code'], dest['sec'])
        d['pending'] = False          # ห้องนี้มีชื่อผู้คุมแล้ว

# ── ③½ ตารางคุมสอบกลุ่มวิชาภาษาอังกฤษ — คนละระบบ แต่คนคุมชุดเดียวกัน ──
# ไม่ใช่เวรที่คณะจัด จึงไม่เข้าไปยุ่งกับการยกเวรหรือร่าง แต่ต้องเห็นในภาระเวร
# ไม่งั้นจะไม่รู้ว่าใครชนกัน (ของเดิมบันทึกไว้เป็น "แจ้งไม่สะดวก" ซึ่งบอกแค่ว่าว่างไม่ว่าง)
eng = json.load(open('../_data/english_roster.json', encoding='utf-8'))
PERIOD = {'08:00': 'P1', '12:00': 'P2', '15:30': 'P3'}
eng_unknown = collections.Counter()
seen_opener = set()
for r in eng['rows']:
    wd = datetime.date.fromisoformat(r['date']).isoweekday()
    def add(who, role):
        e = staff_email(who)
        if not e: eng_unknown[who] += 1; return
        duties.append({'email': e, 'date': r['date'], 'start': r['start'],
                       'end': r['end'], 'period': PERIOD.get(r['start'], 'P2'),
                       'weekday': wd, 'role': role, 'room': r['room'],
                       'course': r['course'], 'sec': r['sec'],
                       'sectionKey': r['course'] + '/' + (r['sec'] or '-'),
                       'src': 'ภาษาอังกฤษ', 'ext': 'กลุ่มวิชาภาษาอังกฤษ'})
    for who in r['invigilators']: add(who, 'คุมสอบ')
    # ผู้เปิดห้องคนเดียวกันทั้งช่วง — ลงใบเดียวต่อช่วง ไม่ใช่ต่อห้อง
    if r['opener'] and (r['date'], r['start'], r['opener']) not in seen_opener:
        seen_opener.add((r['date'], r['start'], r['opener']))
        add(r['opener'], 'เปิดห้อง')
# วิชา 140104 ก็เป็นตารางแยกของอีกหน่วยงานเหมือนกัน (ออนไลน์เป็นหลัก + ห้อง on-site 1 ห้อง)
# ผู้ดูแลสั่งว่า "ไม่นับเป็นเวร แต่ขอให้ขึ้นตารางไว้ไม่ให้ลืม"
for r in draft:
    if r['code'] != '140104' or not r['date']: continue
    wd140 = datetime.date.fromisoformat(r['date']).isoweekday()
    for who in r['invigilators']:
        e = staff_email(who)
        if not e: eng_unknown[who] += 1; continue
        duties.append({'email': e, 'date': r['date'], 'start': r['start'],
                       'end': r['end'], 'period': PERIOD.get(r['start'], 'P2'),
                       'weekday': wd140, 'role': 'คุมสอบ', 'room': r['room'],
                       'course': r['code'], 'sec': r['sec'],
                       'sectionKey': r['code'] + '/' + (r['sec'] or '-'),
                       'src': '140104', 'ext': 'ตารางวิชา 140104'})

if eng_unknown: print('⚠️ ชื่อในตารางที่จับคู่ไม่ได้:', dict(eng_unknown))

# ช่องที่ผู้ดูแลทักว่ายังไม่ถูก — ติดธงไว้ ไม่ลบทิ้ง
for note in ad.get('english_notes', []):
    for d in duties:
        if d.get('src') == 'ภาษาอังกฤษ' and d['date'] == note['Exam_Date'] \
           and d['start'] == note['Start_Time'] and d['room'] == note.get('Room') \
           and contacts.get(d['email'], {}).get('Name', '').find(note['Name']) >= 0:
            d['pending'] = True; d['pendingWhy'] = note['Note']

# ── ④ นับเป็น "ภาระเวร" กี่เวร ──
# เวรทุกใบยังอยู่ครบและยังแสดงผลครบ — ที่ทำตรงนี้คือทำเครื่องหมายว่าใบไหน "นับ" บ้าง
# กติกาที่ใช้อ่านภาระเวรของพนักงาน:
#   ก. เปิดห้อง = วันละ 1 เวร ไม่ว่าวันนั้นจะมีสอบกี่ช่วง
#   ข. ช่วงที่มีสอบห้องเดียว คนกระจายข้อสอบลงไปช่วยคุมด้วย = ยังนับ 1 เวร
#   ค. คนที่วันนั้นทั้งคุมสอบและเปิดห้อง = นับ 1 เวร
# ผลคือ "วันหนึ่งคนหนึ่งนับได้มากสุดเท่ากับจำนวนช่วงที่เขาลงเวรจริง" ไม่บวกซ้ำจากบทบาทที่ซ้อนกัน
# เวรของกลุ่มวิชาภาษาอังกฤษไม่บวกเพิ่มที่นี่ — สต๊อกเดิมนับรวมไว้ตั้งแต่แรกแล้ว
# แสดงให้เห็นว่าวันนั้นเขาติดอะไรอยู่ก็พอ ถ้านับซ้ำจะกลายเป็นภาระสองเท่า
OWN = 'อาจารย์คุมวิชาตนเอง'
byday = collections.defaultdict(list)
for d in duties:
    d['count'] = 0 if (d['role'] == OWN or d.get('ext')) else 1
    if d['role'] != OWN and not d.get('ext'): byday[(d['email'], d['date'])].append(d)

for (_e, _dt), rows in byday.items():
    # ข. ในช่วงเดียวกัน ถ้าได้ทั้งจ่ายข้อสอบและคุมสอบ ให้ใบคุมสอบไม่นับซ้ำ
    byslot = collections.defaultdict(list)
    for d in rows: byslot[d['start']].append(d)
    for slot in byslot.values():
        if any(d['role'] == 'จ่ายข้อสอบ' for d in slot):
            for d in slot:
                if d['role'] == 'คุมสอบ':
                    d['count'] = 0; d['merged'] = 'จ่ายข้อสอบช่วงเดียวกัน'
    # ก.+ค. เปิดห้องยุบเหลือวันละ 1 และถ้าวันนั้นมีเวรอื่นอยู่แล้ว ไม่นับเพิ่ม
    op = sorted((d for d in rows if d['role'] == 'เปิดห้อง'), key=lambda d: d['start'])
    if op:
        other = any(d['count'] for d in rows if d['role'] != 'เปิดห้อง')
        for d in op[1:]:
            d['count'] = 0; d['merged'] = 'เปิดห้องใบแรกของวัน'
        if other:
            op[0]['count'] = 0; op[0]['merged'] = 'เวรคุมสอบในวันเดียวกัน'

json.dump({'duties': duties,
           'applied': [h['From_Email'] + '|' + h['Exam_Date'] + '|' + h['Period'] for h in applied],
           'refused': [{'h': h, 'why': w} for h, w in refused]},
          open('final_duties.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('นับเป็นภาระเวร %d ใบ จากใบเวรทั้งหมด %d ใบ (ยุบซ้อน %d)'
      % (sum(d['count'] for d in duties), len(duties),
         sum(1 for d in duties if d.get('merged'))))
print('เวรภาษาอังกฤษ %d ใบ (คนละระบบ)'
      % sum(1 for d in duties if d.get('src') == 'ภาษาอังกฤษ'))
print('เวรจากร่าง %d · เพิ่มหลังประกาศ %d · ยกเวรสำเร็จ %d · ทำไม่ได้ %d'
      % (sum(1 for d in duties if d.get('src') == 'ร่าง'),
         sum(1 for d in duties if d.get('added')), len(applied), len(refused)))
if unknown: print('⚠️ ชื่อในร่างที่จับคู่ไม่ได้:', dict(unknown))
if AMBIGUOUS: print('ℹ️ ชื่อต้นซ้ำ (ใช้ฝั่งพนักงาน):', sorted(AMBIGUOUS))
for h, w in refused: print('   ✗ %s %s %-10s %-22s → %-16s %s'
                           % (h['Exam_Date'], h['Period'], h['From_Name'], h['Duty'], h.get('To_Name'), w))
