# -*- coding: utf-8 -*-
"""ใส่ข้อมูลของรอบ 2/2569-MID ลงในหน้า _web_mid.html

หน้าเว็บเก็บข้อมูลไว้ในบรรทัด `const DATA = {...}` บรรทัดเดียว ไม่ได้โหลดจากแฟ้มภายนอก
(หน้านี้ถูกเผยแพร่เป็นแฟ้มเดียว จะอ้างถึงแฟ้ม .json ข้าง ๆ ไม่ได้)
เดิมต้องวางเองทุกครั้งหลังรัน build_web_mid.py ซึ่งลืมง่ายและลืมแล้วไม่มีอะไรฟ้อง
หน้าเว็บจะขึ้นห้องชุดเก่าเฉย ๆ ทั้งที่แฟ้มอื่นถูกต้องหมดแล้ว

รันต่อท้าย build_web_mid.py เสมอ:  python3 inject_web_data_mid.py
"""
import json, io, re, sys

PAGE = '_web_mid.html'
DATA = 'web_data_mid.json'

data = json.load(io.open(DATA, encoding='utf-8'))          # พังที่นี่ดีกว่าไปพังในหน้าเว็บ
html = io.open(PAGE, encoding='utf-8').read()

# จับทั้งบรรทัด ไม่ใช่แค่วงเล็บปีกกา เพราะข้อมูลมีวงเล็บซ้อนกันหลายชั้น
# ต้องมีบรรทัดเดียวในแฟ้ม ถ้ามีมากกว่านั้นแปลว่าหน้าเปลี่ยนโครงไปแล้ว อย่าเดาว่าอันไหน
pat = re.compile(r'^const DATA = \{.*\};?$', re.M)
hits = pat.findall(html)
if len(hits) != 1:
    raise SystemExit('หาบรรทัด const DATA ในหน้าเว็บไม่เจอ หรือเจอมากกว่าหนึ่ง (%d)' % len(hits))

# คงเครื่องหมายท้ายบรรทัดตามของเดิม ไม่เติมอัฒภาคให้เองโดยไม่จำเป็น
end = ';' if hits[0].endswith(';') else ''
line = 'const DATA = %s%s' % (json.dumps(data, ensure_ascii=False), end)
if hits[0] == line:
    print('หน้าเว็บตรงกับ %s อยู่แล้ว ไม่ต้องแก้' % DATA)
    sys.exit(0)

io.open(PAGE, 'w', encoding='utf-8').write(pat.sub(lambda m: line, html, count=1))

# อ่านกลับมาตรวจว่าสิ่งที่อยู่ในหน้าเท่ากับแฟ้มจริง ๆ ไม่ใช่แค่เขียนผ่าน
back = pat.findall(io.open(PAGE, encoding='utf-8').read())
raw = back[0][len('const DATA = '):]
if len(back) != 1 or json.loads(raw[:-1] if raw.endswith(';') else raw) != data:
    raise SystemExit('ใส่ข้อมูลแล้วอ่านกลับไม่ตรง — อย่าเพิ่งเผยแพร่หน้านี้')
print('ใส่ข้อมูลลง %s แล้ว: ห้อง-ช่วง %d · เวร %d · คน %d · สร้างเมื่อ %s'
      % (PAGE, len(data['rooms']), len(data['duties']), len(data['people']),
         data['generated']))
