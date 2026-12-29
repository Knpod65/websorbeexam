# -*- coding: utf-8 -*-
"""ย้ายห้องของตอนสอบหลังล็อกร่าง รอบกลางภาค 2/2569

    python3 -I apply_room_moves_mid.py            ตรวจอย่างเดียว
    python3 -I apply_room_moves_mid.py --write    เขียนจริง

อ่าน ../_data/room_moves_after_lock_2-2569.json แล้วแก้ผังห้องใน opt_output_MID.json
  moves      ย้ายห้องในช่วงเดิม
  slot_moves ยกทั้งตอนไปวันหรือเวลาอื่น พร้อมใบเวรที่ผูกกับห้องนั้น
ส่วนใบเวรที่ผูกกับห้องนั้น apply_handovers_mid.py อ่านไฟล์เดียวกันแล้วย้ายตามเอง
ต้องรันคู่กันเสมอ ถ้าย้ายแค่ผัง build_web_mid.py จะฟ้องว่าผังกับใบเวรไม่ตรงกัน

⚠️ แก้ที่ opt_output_MID.json ซึ่งเป็นผังตั้งต้น ไม่ใช่ opt_output_MID.final.json
   เพราะ apply_handovers_mid.py สร้าง .final ใหม่จากผังตั้งต้นทุกครั้งที่รัน

คนคุมคนเดิม ช่วงเดิม เปลี่ยนแค่เลขห้อง สแตคจึงไม่ขยับ
รันซ้ำได้ ถ้าย้ายไปแล้วจะบอกว่าไม่มีอะไรให้ทำ
"""
import json, io, sys, csv, collections

SRC = 'opt_output_MID.json'
MOV = '../_data/room_moves_after_lock_2-2569.json'
WRITE = '--write' in sys.argv

cap = {}
for r in csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig')):
    cap[r['Room_Code']] = int(r['Exam_Capacity'] or 0)

out = json.load(io.open(SRC, encoding='utf-8'))
mv_all = json.load(io.open(MOV, encoding='utf-8'))['moves']

# ช่วงเวลาที่ห้องใช้ไม่ได้ — ย้ายเข้าไปไม่ได้ และถ้ามีตอนสอบค้างอยู่ต้องรู้ด้วย
# เทียบแบบคาบเกี่ยว ไม่ใช่เท่ากันเป๊ะ ๆ เพราะสอบ 08:00-11:00 ก็กินเวลา 9-11 ที่เขากันไว้
BLK = json.load(io.open('../_data/room_blocks_2-2569.json',
                        encoding='utf-8')).get('blocked_windows', [])
def blocked(room, date, start, end):
    for b in BLK:
        if b['room'] == room and b['date'] == date \
           and start < b['to'] and b['from'] < end:
            return b
    return None

for a in out['allocations']:
    b = blocked(a['room'], a['date'], a['start'], a['end'])
    if b and not any(m['date'] == a['date'] and m['start'] == a['start']
                     and m['from'] == a['room'] for m in mv_all):
        raise SystemExit('ห้องถูกกันไว้: %s %s %s-%s ยังมีตอนสอบอยู่ — %s'
                         % (a['room'], a['date'], a['start'], a['end'], b['reason']))

# ห้องที่ถูกจองไว้แล้วในแต่ละช่วง — ปลายทางต้องว่างจริง
busy = collections.defaultdict(set)
for a in out['allocations']:
    busy[(a['date'], a['start'])].add(a['room'])

done, todo = [], []
for mv in mv_all:
    hit = [a for a in out['allocations']
           if a['date'] == mv['date'] and a['start'] == mv['start']
           and a['room'] == mv['from'] and str(a['course']) == mv['course']
           and str(a['sec']) == mv['sec']]
    if not hit:
        # ย้ายไปแล้วหรือยัง — ถ้าปลายทางมีตอนนี้อยู่ ถือว่าเสร็จแล้ว
        if any(a['date'] == mv['date'] and a['start'] == mv['start']
               and a['room'] == mv['to'] and str(a['course']) == mv['course']
               and str(a['sec']) == mv['sec'] for a in out['allocations']):
            done.append(mv)
            continue
        raise SystemExit('ย้ายห้อง: หาแถว %s %s %s %s/%s ไม่เจอ'
                         % (mv['date'], mv['start'], mv['from'], mv['course'], mv['sec']))
    if len(hit) != 1:
        raise SystemExit('ย้ายห้อง: %s %s %s เจอ %d แถว'
                         % (mv['date'], mv['start'], mv['from'], len(hit)))
    if mv['to'] in busy[(mv['date'], mv['start'])]:
        raise SystemExit('ย้ายห้อง: ปลายทาง %s %s %s ไม่ว่าง'
                         % (mv['date'], mv['start'], mv['to']))
    b = blocked(mv['to'], mv['date'], hit[0]['start'], hit[0]['end'])
    if b:
        raise SystemExit('ย้ายห้อง: ปลายทาง %s ถูกกันไว้ %s %s-%s — %s'
                         % (mv['to'], b['date'], b['from'], b['to'], b['reason']))
    if cap.get(mv['to'], 0) < hit[0]['students']:
        raise SystemExit('ย้ายห้อง: %s รับ %d ที่ แต่มี %d คน'
                         % (mv['to'], cap.get(mv['to'], 0), hit[0]['students']))
    busy[(mv['date'], mv['start'])].discard(mv['from'])
    busy[(mv['date'], mv['start'])].add(mv['to'])
    todo.append((mv, hit[0]))

ALL_DONE = bool(done) and not todo

for mv, a in todo:
    a['room'] = mv['to']
    # ที่นั่งสูงสุดของห้องใหม่ — ที่นั่งที่ใช้จริงไม่เปลี่ยน เพราะจำนวนคนเท่าเดิม
    a['seatsMax'] = cap[mv['to']]
    print('%s %s  %s → %s  %s/%s · %d คน · ที่นั่ง %d'
          % (mv['date'], mv['start'], mv['from'], mv['to'], mv['course'], mv['sec'],
             a['students'], cap[mv['to']]))

# ── ยกทั้งตอนไปวันหรือเวลาอื่น ──
# ไม่ใช่การย้ายห้อง จึงตรวจกันคนละชุด: ปลายทางต้องว่างในวันเวลาใหม่
# และตอนนั้นต้องไม่ไปชนกับวิชาอื่นของอาจารย์ท่านเดียวกัน
slot = json.load(io.open(MOV, encoding='utf-8')).get('slot_moves', [])
taken = collections.defaultdict(set)
for a in out['allocations']:
    taken[(a['date'], a['start'])].add(a['room'])
PER = lambda t: 'P1' if t < '12:00' else ('P2' if t < '15:30' else 'P3')
slot_done = []
for mv in slot:
    f, t = mv['from'], mv['to']
    hit = [a for a in out['allocations']
           if a['date'] == f['date'] and a['start'] == f['start'] and a['room'] == f['room']
           and str(a['course']) == mv['course'] and str(a['sec']) == mv['sec']]
    if not hit:
        if any(a['date'] == t['date'] and a['start'] == t['start'] and a['room'] == t['room']
               and str(a['course']) == mv['course'] and str(a['sec']) == mv['sec']
               for a in out['allocations']):
            slot_done.append(mv)
            continue
        raise SystemExit('ยกตอนสอบ: หาแถว %s/%s ที่ %s %s %s ไม่เจอ'
                         % (mv['course'], mv['sec'], f['date'], f['start'], f['room']))
    a = hit[0]
    if t['room'] in taken[(t['date'], t['start'])]:
        raise SystemExit('ยกตอนสอบ: ปลายทาง %s %s %s ไม่ว่าง'
                         % (t['room'], t['date'], t['start']))
    if cap.get(t['room'], 0) < a['students']:
        raise SystemExit('ยกตอนสอบ: %s รับ %d ที่ แต่มี %d คน'
                         % (t['room'], cap.get(t['room'], 0), a['students']))
    b = blocked(t['room'], t['date'], t['start'], t['end'])
    if b:
        raise SystemExit('ยกตอนสอบ: ปลายทางถูกกันไว้ — %s' % b['reason'])
    # อาจารย์ท่านเดียวกันสอบสองวิชาพร้อมกันไม่ได้
    for o in out['allocations']:
        if o is a or not a.get('facultyEmail') or o.get('facultyEmail') != a['facultyEmail']:
            continue
        if o['date'] == t['date'] and o['start'] < t['end'] and t['start'] < o['end']:
            raise SystemExit('ยกตอนสอบ: อาจารย์ติดคุม %s/%s ที่ %s ในเวลาเดียวกัน'
                             % (o['course'], o['sec'], o['room']))
    taken[(f['date'], f['start'])].discard(f['room'])
    taken[(t['date'], t['start'])].add(t['room'])
    hh, mm = (int(x) for x in t['start'].split(':'))
    eh, em = (int(x) for x in t['end'].split(':'))
    a.update(date=t['date'], start=t['start'], end=t['end'], room=t['room'],
             period=PER(t['start']), seatsMax=cap[t['room']],
             window={'from': hh * 60 + mm, 'to': eh * 60 + em})
    slot_done.append(mv)
    print('ยกทั้งตอน %s/%s: %s %s → %s %s-%s ที่ %s (%d คน · ที่นั่ง %d)'
          % (mv['course'], mv['sec'], f['date'], f['start'],
             t['date'], t['start'], t['end'], t['room'], a['students'], cap[t['room']]))

left = sorted({a['room'] for a in out['allocations'] if a['room'] == 'PSB1301'})
print('ย้าย %d แถว · ยังเหลือ PSB1301 ในผัง %d แถว' % (len(todo), len(left)))
if WRITE:
    json.dump(out, io.open(SRC, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('เขียน %s แล้ว' % SRC)
else:
    print('ยังไม่เขียน — ใส่ --write ถ้าจะเขียนจริง')
