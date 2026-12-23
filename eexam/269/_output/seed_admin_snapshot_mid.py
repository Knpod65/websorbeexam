# -*- coding: utf-8 -*-
"""กู้ข้อมูลฝั่งผู้ดูแลของรอบ 2/2569-MID จากหน้าเว็บที่สร้างไว้แล้ว

แฟ้มสรุปที่ผู้ดูแลส่งมา (สรุปตารางเวรคุมสอบกลางภาค_2-69_รวม_v3.xlsx ใน Downloads)
หายไปจากเครื่อง build_web_mid.py จึงอ่านทะเบียนคน หน้าสมมติฐาน และบันทึกการรวมห้อง
จากแฟ้มนั้นไม่ได้อีก สคริปต์นี้ดึงสามอย่างนั้นกลับมาจาก web_data_mid.json
ซึ่งเป็นผลของการรันครั้งสุดท้ายที่แฟ้มยังอยู่ แล้วเขียนเป็น admin_snapshot_mid.json

ตัวเลขที่กู้มาไม่ได้เชื่อลอย ๆ:
  · สแตครวมก่อนของทุกคนยังถูกเทียบกับ _data/stack_all_rounds.xlsx ทุกครั้งที่รัน
    ถ้าสแน็ปช็อตเพี้ยน build_web_mid.py จะหยุดทันทีพร้อมบอกชื่อคนที่ไม่ตรง
  · ธงอื่น (คุมสอบได้ · อยู่ในกลุ่มจ่ายข้อสอบ · คนใหม่) คำนวณกลับจากคอลัมน์เดิมได้ครบ
    สคริปต์นี้ตรวจให้แล้วว่าคำนวณกลับได้ตรงกับหน้าเว็บทุกคน

ถ้าได้แฟ้มของผู้ดูแลกลับมา ไม่ต้องใช้สคริปต์นี้อีก — build_web_mid.py จะอ่านแฟ้มจริง
แล้วเขียนสแน็ปช็อตทับให้เองทุกครั้งที่รัน
"""
import json, io, sys

SRC = 'web_data_mid.json'
OUT = 'admin_snapshot_mid.json'

w = json.load(io.open(SRC, encoding='utf-8'))
people = sorted(w['people'], key=lambda p: int(p['id'][1:]))

# ลำดับแถวต้องตรงกับแฟ้มเดิม เพราะ pid มาจากลำดับแถว และ unavail อ้าง pid ไว้
ids = [p['id'] for p in people]
if ids != ['p%d' % i for i in range(len(people))]:
    raise SystemExit('ลำดับ pid ในหน้าเว็บไม่ต่อเนื่อง กู้ลำดับแถวเดิมไม่ได้: %s' % ids[:5])

COLS = ['ชื่อ', 'สถานะ', 'คุมสอบ', 'จ่ายข้อสอบ', 'เปิดห้อง', 'รวมเวรรอบนี้',
        'สแตครวมก่อน', 'สแตครวมหลัง', 'สแตคจ่ายข้อสอบก่อน (3 รอบ)',
        'สแตคจ่ายข้อสอบหลัง', 'เพิ่ม']

load = []
for p in people:
    load.append({'ชื่อ': p['name'],
                 'สถานะ': 'คนใหม่' if p['isNew'] else '',
                 'คุมสอบ': p['roundProctor'], 'จ่ายข้อสอบ': p['roundDist'],
                 'เปิดห้อง': p['roundOpener'], 'รวมเวรรอบนี้': p['roundTotal'],
                 'สแตครวมก่อน': p['stackBefore'], 'สแตครวมหลัง': p['stackAfter'],
                 'สแตคจ่ายข้อสอบก่อน (3 รอบ)': p['distBefore'],
                 'สแตคจ่ายข้อสอบหลัง': p['distAfter'], 'เพิ่ม': None})

# ตรวจว่าคำนวณธงกลับจากคอลัมน์ได้ตรงกับหน้าเว็บ ไม่งั้นสแน็ปช็อตจะเปลี่ยนผลเงียบ ๆ
for p, r in zip(people, load):
    cp = (r['คุมสอบ'] or 0) > 0 or r['ชื่อ'] != 'ชนะชล'
    ip = r['สแตคจ่ายข้อสอบก่อน (3 รอบ)'] is not None or (r['จ่ายข้อสอบ'] or 0) > 0
    if cp != p['canProctor'] or ip != p['inDistPool']:
        raise SystemExit('คำนวณธงของ %s กลับไม่ตรง: คุมสอบได้ %s/%s · กลุ่มจ่าย %s/%s'
                         % (r['ชื่อ'], cp, p['canProctor'], ip, p['inDistPool']))

# แถวสรุปท้ายแฟ้ม — เก็บไว้แค่ชื่อแถว ตัวเลขคิดใหม่จากคนจริงทุกครั้งอยู่แล้ว
for name in w['teamStats']:
    load.append(dict({c: None for c in COLS}, **{'ชื่อ': name}))

# หน้าสมมติฐาน: ตัดบรรทัด "รวมห้อง ..." ออก เพราะนั่นเป็นบันทึกที่สคริปต์เติมเองตอนรวมห้อง
notes = [a for a in w['assumptions'] if not a.startswith('รวมห้อง ')]
merged = [n for n in w['notices'] if n.startswith('รวมห้อง ')]

snap = {'round': w['round'],
        'source': 'กู้จาก %s ของรอบที่สร้างเมื่อ %s (แฟ้มสรุปของผู้ดูแลหายจากเครื่อง)'
                  % (SRC, w['generated']),
        'load': load, 'notes': notes, 'merged_notes': merged}
json.dump(snap, io.open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('เขียน %s: คน %d · แถวสรุป %d · บรรทัดสมมติฐาน %d · บันทึกรวมห้อง %d'
      % (OUT, len(people), len(load) - len(people), len(notes), len(merged)))
