# -*- coding: utf-8 -*-
"""ปรับจำนวนคนในผังที่ล็อกไว้ให้ตรงกับทะเบียนล่าสุด — รอบ 2/2569-MID

    python3 -I apply_enrollment_mid.py            ดูว่าจะเปลี่ยนอะไรบ้าง ยังไม่เขียน
    python3 -I apply_enrollment_mid.py --write    เขียนจริงลง opt_output_MID.json

อ่าน  ../_data/enrollment_2-2569.json   จำนวนผู้ลงทะเบียนล่าสุดรายตอน
      ../_data/rooms.csv                ที่นั่งสอบของห้อง
เขียน opt_output_MID.json               ช่อง students ของแถวที่เกี่ยว

⚠️ แก้ที่ opt_output_MID.json เท่านั้น ห้ามแก้ .final.json เพราะมันถูกสร้างใหม่ทุกครั้ง
   ที่รัน apply_handovers_mid.py ฉะนั้นหลังรันตัวนี้ต้องรัน apply_handovers_mid.py ต่อ แล้วตามด้วยชุด ③

## วิธีกระจายส่วนต่าง — ขยับน้อยที่สุด ไม่ใช่เกลี่ยใหม่

ตอนที่แยกหลายห้องมีคนรู้แล้วว่าใครอยู่ห้องไหน และประกาศไปแล้ว
ถ้าคำนวณสัดส่วนใหม่ทั้งตอน ห้องที่จำนวนไม่ได้เปลี่ยนก็จะขยับตามไปด้วยโดยไม่จำเป็น
จึงเติมหรือลดทีละที่นั่ง
   ลด  → หยิบจากห้องที่แน่นที่สุดก่อน (สัดส่วนที่ใช้สูงสุด)
   เพิ่ม → ใส่ห้องที่โล่งที่สุดก่อน (เหลือที่มากสุด) และไม่ใส่เกินความจุ
ตอนที่มีห้องเดียวก็เปลี่ยนห้องนั้นตรง ๆ

## สองเรื่องที่สคริปต์ตัดสินเองไม่ได้ จะฟ้องแล้วหยุด

1. ห้องล้น — ที่นั่งไม่พอรับจำนวนใหม่ ต้องย้ายห้องซึ่งเป็นเรื่องของผู้ดูแล
2. โควตาผู้คุมของห้องไหนเปลี่ยน — แปลว่าต้องเพิ่มหรือลดกรรมการ ซึ่งขยับสแตคของคน
   ผู้ดูแลต้องตัดสินว่าใครเข้าใครออก สคริปต์ลงชื่อแทนไม่ได้

ตอนที่ใช้ห้องร่วมกับตอนอื่น (course เป็น A+B) และตอนที่สอบออนไลน์ ข้ามไปทั้งหมด
ของรวมห้องนั้นจำนวนมาจากช่อง regist ใน instructors_2-2569.json คนละทางกัน
"""
import json, io, csv, sys, collections

WRITE = '--write' in sys.argv
OUT = 'opt_output_MID.json'

LAY = json.load(io.open('../_data/enrollment_2-2569.json', encoding='utf-8'))
if LAY['round'] != '2/2569-MID':
    raise SystemExit('คนละรอบกัน: %s' % LAY['round'])
WANT = {(s['course'], str(s['sec']).zfill(3)): int(s['regist']) for s in LAY['sections']}

CAP = {r['Room_Code']: int(r['Exam_Capacity'] or 0)
       for r in csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig'))}

o = json.load(io.open(OUT, encoding='utf-8'))

quota = lambda n: 1 if n <= 10 else 2 if n <= 70 else 3 if n <= 150 else 4

by = collections.defaultdict(list)
for a in o['allocations']:
    room = str(a.get('room') or '')
    if not room or room.startswith('online'):
        continue
    if len(a['course'].split('+')) > 1:          # ห้องที่สองตอนใช้ร่วมกัน ข้าม
        continue
    by[(a['course'], str(a['sec']).zfill(3))].append(a)

changed, stop = [], []
for key in sorted(by):
    if key not in WANT:
        continue
    al = sorted(by[key], key=lambda a: (a.get('seq', 0), a['room']))
    now = [int(a['students']) for a in al]
    cap = [CAP.get(a['room'], 0) for a in al]
    delta = WANT[key] - sum(now)
    if not delta:
        continue
    new = list(now)
    for _ in range(abs(delta)):
        if delta < 0:
            i = max((i for i in range(len(al)) if new[i] > 0),
                    key=lambda i: new[i] / float(cap[i] or 1), default=None)
            if i is None:
                break
            new[i] -= 1
        else:
            i = max((i for i in range(len(al)) if new[i] < cap[i]),
                    key=lambda i: cap[i] - new[i], default=None)
            if i is None:
                break
            new[i] += 1
    if sum(new) != WANT[key]:
        stop.append('%s/%s: ที่นั่งรวมของห้องที่มีอยู่ไม่พอรับ %d คน (รับได้ %d)'
                    % (key[0], key[1], WANT[key], sum(cap)))
        continue
    bad = ['%s รับ %d ที่ แต่จะมี %d คน' % (al[i]['room'], cap[i], new[i])
           for i in range(len(al)) if new[i] > cap[i]]
    if bad:
        stop.append('%s/%s: %s' % (key[0], key[1], ' · '.join(bad)))
        continue
    qch = ['%s %d→%d คน ทำให้โควตา %d→%d' % (al[i]['room'], now[i], new[i],
                                              quota(now[i]), quota(new[i]))
           for i in range(len(al)) if quota(now[i]) != quota(new[i])]
    if qch:
        stop.append('%s/%s: %s' % (key[0], key[1], ' · '.join(qch)))
        continue
    changed.append((key, al, now, new, cap))

if stop:
    print('หยุด — มี %d ตอนที่ผู้ดูแลต้องตัดสินก่อน' % len(stop))
    for s in stop:
        print('   ' + s)
    raise SystemExit(1)

for key, al, now, new, cap in changed:
    print('%s/%s  %d → %d คน   %s' % (key[0], key[1], sum(now), sum(new),
          ' · '.join('%s %d→%d (ที่นั่ง %d)' % (al[i]['room'], now[i], new[i], cap[i])
                     for i in range(len(al)) if now[i] != new[i])))
    full = [al[i]['room'] for i in range(len(al)) if new[i] == cap[i]]
    if full:
        print('      ห้องเต็มพอดีหลังปรับ: %s' % ', '.join(full))
    if WRITE:
        for i, a in enumerate(al):
            a['students'] = new[i]

print('ตอนที่ปรับ %d ตอน' % len(changed))
if WRITE:
    io.open(OUT, 'w', encoding='utf-8').write(json.dumps(o, ensure_ascii=False, indent=1) + '\n')
    print('เขียน %s แล้ว — ต่อด้วย apply_handovers_mid.py แล้วชุด ③' % OUT)
else:
    print('ยังไม่เขียน — ใส่ --write ถ้าจะเขียนจริง')
