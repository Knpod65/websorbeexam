# -*- coding: utf-8 -*-
"""ด่านตรวจตารางรอบกลางภาค 2/2569 — รันเป็นขั้นสุดท้ายหลังแก้อะไรก็ตาม

    python3 -I check_mid.py

อ่านอย่างเดียว ไม่แก้ไฟล์ใด ๆ · ออกรหัส 1 ถ้าพบข้อผิดพลาด จะได้ใช้คั่นในสคริปต์ได้

อ่าน web_data_mid.json ซึ่งเป็นผลรวมของทุกเลเยอร์แล้ว จึงเห็นภาพเดียวกับที่
หน้าเว็บและเอกสารเห็น ถ้าตรงนี้ผ่าน แปลว่าสิ่งที่ส่งออกไปสอดคล้องกันทั้งชุด

ตรวจ 5 เรื่อง
  1 ที่นั่งพอ            — คนในห้องรวมทุกตอน ต้องไม่เกิน Exam_Capacity ใน rooms.csv
  2 ห้องที่กันไว้ทั้งรอบ   — ต้องไม่มีตอนไหนไปอยู่ (room_blocks_2-2569.json → blocked)
  3 ห้องที่กันไว้เป็นช่วง  — ต้องไม่คาบเกี่ยวเวลาที่กันไว้ (→ blocked_windows)
  4 ห้องเดียวหลายวิชา    — ยอมเฉพาะกรณีกลุ่มมาสมทบที่ตั้งใจ (coSeat) นอกนั้นคือชนกัน
  5 ผู้คุมครบโควตา        — ตามกฎที่ตกลงกันไว้ ไม่ใช่กฎใหม่

⚠️ การนับคนในห้อง ต้องนับสามทาง ไม่ใช่แค่ใบเวรที่ผูกเลขห้อง
   • ใบเวรบทบาท "คุมสอบ" ผูกกับเลขห้องตรง ๆ
   • อาจารย์ประจำวิชาที่ยืนพื้นในห้องนั้น (facultyHere) นับเป็นหนึ่งคน
   • คนจ่ายข้อสอบที่มาช่วยคุม (distHelp) ใบเวรของเขาเป็นบทบาท "จ่ายข้อสอบ"
     ซึ่งไม่ผูกเลขห้อง เขาจึงผูกอยู่กับการ์ดห้องแทน ถ้าลืมนับทางนี้
     ช่วงที่มีห้องสอบห้องเดียวจะขึ้นเตือนว่าคนไม่ครบทั้งที่ครบอยู่

ตอนที่ขอใช้ห้องอย่างเดียว (guest) และห้องที่กันไว้ให้วิชาออนไลน์ (selfRun)
ข้ามข้อ 5 เพราะคณะไม่ได้จัดกรรมการให้
"""
import json, io, csv, collections, sys

W = json.load(io.open('web_data_mid.json', encoding='utf-8'))
BLK = json.load(io.open('../_data/room_blocks_2-2569.json', encoding='utf-8'))
CAP = {}
for r in csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig')):
    CAP[r['Room_Code']] = int(r['Exam_Capacity'] or 0)


def quota(n):
    """โควตาผู้คุมต่อห้อง — ตกลงกันไว้แล้ว ห้ามเปลี่ยนตัวเลขนี้เอง"""
    return 1 if n <= 10 else 2 if n <= 70 else 3 if n <= 150 else 4


bad = collections.defaultdict(list)
blocked = {b['room']: b['reason'] for b in BLK['blocked']}
windows = BLK.get('blocked_windows', [])

NAME = {p['id']: p['name'] for p in W['people']}
by_room = collections.defaultdict(list)
for d in W['duties']:
    if d.get('room'):
        by_room[(d['date'], d['time'], d['room'])].append((NAME.get(d['pid'], d['pid']), d['role']))

for key, cards in sorted(W['rooms'].items()):
    date, time, room = key.split('|')
    if room.startswith('online'):
        continue
    n = sum(c['n'] for c in cards)
    seats = CAP.get(room, 0)

    if seats and n > seats:
        bad['ที่นั่งไม่พอ'].append('%s %s %s: %d คน / %d ที่' % (date, time, room, n, seats))
    if room in blocked:
        bad['ใช้ห้องที่กันไว้ทั้งรอบ'].append('%s %s %s — %s' % (date, time, room, blocked[room]))
    s, e = time.split('-')
    for b in windows:
        if b['room'] == room and b['date'] == date and s < b['to'] and b['from'] < e:
            bad['ใช้ห้องที่กันไว้เป็นช่วง'].append('%s %s %s — %s' % (date, time, room, b['reason']))

    courses = {c['code'] for c in cards}
    if len(courses) > 1 and not [c for c in cards if c.get('coSeat')]:
        bad['ห้องเดียวหลายวิชาโดยไม่ได้ตั้งใจ'].append(
            '%s %s %s: %s' % (date, time, room, ', '.join(sorted(courses))))

    if any(c.get('guest') or c.get('selfRun') for c in cards):
        continue
    staff = by_room.get((date, time, room), [])
    helpers = [x.strip() for c in cards
               for x in str(c.get('distHelp') or '').split(',') if x.strip()]
    here = len(staff) + len(helpers) + (1 if any(c.get('facultyHere') for c in cards) else 0)
    if here < quota(n):
        bad['ผู้คุมไม่ครบโควตา'].append(
            '%s %s %s: %d คน ต้องมี %d · มีจริง %d (%s)'
            % (date, time, room, n, quota(n), here,
               ', '.join(['%s/%s' % x for x in staff] + [h + '/ช่วยคุม' for h in helpers])
               or 'ไม่มีใครเลย'))

seen = {c['key'] for cs in W['rooms'].values() for c in cs}
print('ตรวจ %d ห้อง-ช่วง · %d ตอน (ข้อมูลสร้างเมื่อ %s)'
      % (len(W['rooms']), len(seen), W.get('generated', '-')))
if not bad:
    print('ไม่พบข้อผิดพลาด')
    sys.exit(0)
for k in sorted(bad):
    print('\n── %s (%d) ──' % (k, len(bad[k])))
    for line in bad[k]:
        print('  ' + line)
sys.exit(1)
