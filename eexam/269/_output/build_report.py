#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import json
import pandas as pd
import collections
import datetime

import sys
SCENARIO = (sys.argv[1] if len(sys.argv) > 1 else '').strip().upper()
SUF = ('_' + SCENARIO) if SCENARIO else ''
with open('opt_input%s.json' % SUF, encoding='utf-8') as f:
    inp = json.load(f)
with open('opt_output%s.json' % SUF, encoding='utf-8') as f:
    out = json.load(f)

sections_by_key = {s['Section_Key']: s for s in inp['sections']}
contacts = inp['contacts']
settings = inp['settings']
faculty_merge_map = out.get('facultyMergeMap', {})

def name_of(email):
    c = contacts.get(email)
    return c['Name'] if c else email

def sec_title(key):
    s = sections_by_key.get(key)
    if s:
        return s['Course_Title']
    # ตอนรวม (อาจารย์คนเดียวกัน) — key เป็น "keyA+keyB" ต่อชื่อวิชาของตอนย่อยทั้งหมด
    parts = faculty_merge_map.get(key)
    if parts:
        titles = [sections_by_key[p]['Course_Title'] for p in parts if p in sections_by_key]
        return ' + '.join(titles)
    return ''

# ── 1. สรุป ──
sm = out['summary']
rows_summary = [
    ['รอบ', inp['meta']['session']],
    ['รูปแบบที่รัน', inp['meta'].get('scenario_name', '')],
    ['เหตุผลของรูปแบบนี้', inp['meta'].get('scenario_note', '')],
    ['ตอนที่ตอบแบบสอบถามทั้งหมด (ทุก mode)', inp['meta']['sections_total_responses']],
    ['ตอนที่ถูกดึงเข้าสอบกลางในรันนี้ (Include=TRUE)', inp['meta']['sections_included']],
    ['  - ในจำนวนนี้ เพิ่มมาจาก assumption "ตอบไม่ตรงกัน แต่มีคนตอบสอบในตาราง -> เอาทั้งวิชา"',
     inp['meta']['assumption_1_added_sections']],
    ['  - ตอนที่ถูกตัดออกชั่วคราว เพราะยังไม่มีวันสอบ (ต้องกรอกก่อนจึงจะจัดห้องได้)',
     len(inp['meta']['skipped_no_schedule'])],
    ['ตอนที่จัดห้องได้จริงในรันนี้', sm['sectionsRoomed']],
    ['ตอนที่หาห้องไม่ได้ (ต้องตัดสินใจเพิ่มห้อง/ย้ายเวลา)', len(out['roomProblems'])],
    ['รายการห้องที่ใช้ (1 ตอนอาจใช้หลายห้อง)', sm['roomAllocations']],
    ['ช่วงสอบทั้งหมด (วัน x เวลา)', sm['examSlots']],
    ['เวรทั้งหมด', sm['dutiesTotal']],
    ['  - คุมสอบ (พนักงาน)', sm['dutiesInvig']],
    ['  - จ่ายข้อสอบ (พนักงาน)', sm['dutiesDist']],
    ['  - อาจารย์คุมวิชาตนเอง (ไม่ผ่าน optimizer)', sm['dutiesFacultyOwn']],
    ['เพดานเวรต่อคนในรอบนี้ (base cap)', out['baseCap']],
    ['คนที่ได้รับเวร (คุมสอบ+จ่ายข้อสอบ)', len(out['perPersonLoad'])],
    ['เวรของเกตุดาว (ketdao.l@cmu.ac.th) — ต้องเป็น 0', sm['ketdaoDuties']],
    ['เวรเปิดห้อง (นับวันละ 1 ใบ ที่เวลาเริ่มของรอบแรกของวันนั้น)',
     sum(1 for d in out['duties'] if d['role'] == 'เปิดห้อง')],
    ['ปัญหาตอนจ่ายเวร (ขาดคน/อาจารย์ชนกัน)', len(out['shortages'])],
]
df_summary = pd.DataFrame(rows_summary, columns=['หัวข้อ', 'ค่า'])

assumptions_note = pd.DataFrame([
    ['1', 'วิชาที่อาจารย์ตอบไม่ตรงกันในระดับตอน (มีทั้งตอบ "สอบในตาราง" และตอบอย่างอื่น/ไม่ตอบ) '
          'แต่มีอย่างน้อย 1 ตอนตอบ "สอบในตาราง" -> สมมติว่าทั้งวิชา "สอบในตาราง" หมด (Include=TRUE ทุกตอน) '
          'ไม่ว่าตอนนั้นจะตอบอะไรมาเป็นรายตอนก็ตาม ดูรายชื่อตอนที่ถูกเพิ่มด้วยกติกานี้ในชีต "วิชาที่ถูกเพิ่ม" '
          '(เฉพาะรันนี้ ไม่ได้แก้ระบบจริง)'],
    ['2', 'เกตุดาว (ketdao.l@cmu.ac.th) ลาออกแล้ว -> ตัดออกจาก DISTRIBUTOR_POOL ถาวร '
          '(แก้ในโค้ดจริง Etl.js แล้ว) ไม่ได้รับเวรใหม่อีกต่อไป ประวัติเวรเก่าของเธอใน stack '
          'ยังเก็บไว้เหมือนเดิม ไม่ได้ไปแก้ย้อนหลัง'],
    ['3', 'เวรเปิดห้อง (ธีราภัณฑ์/ชนะชล) นับเป็น 1 เวร/วัน ไม่ว่าวันนั้นจะมีกี่ช่วงสอบ '
          'ลงความถี่ (ช่อง วัน×ช่วง) ด้วยเวลาเริ่มของรอบแรกของวันนั้นเท่านั้น '
          'ถ้าขาดคนคุมสอบจริง ๆ ผู้เปิดห้องที่คุมสอบได้ (ธีราภัณฑ์) รับคุมสอบเพิ่มได้เป็นทางสำรอง '
          '(แก้ในโค้ดจริง Optimize.js/Optimizer.js แล้ว มีเทสต์คลุมใน _tests/optimize.test.js)'],
    ['4', 'หัวหน้างาน "ทุกหน่วย" (ตำแหน่ง ไม่ใช่แค่คนเดียว) + เลขานุการคณะฯ ไม่ทำเวรสอบใด ๆ เลย '
          'ทั้งคุมสอบ/จ่ายข้อสอบ/เปิดห้อง — 5 คน: กนกวรรณ อุ่นนันกาศ (หน. บริหารงานบุคคล, '
          'เดิมสิรินภัทร), ไกรพล ปัญญาสุ (หน. ยุทธศาสตร์ฯ), นภาภรณ์ ปัญญาราษฎร์ (หน. หลักสูตรฯ), '
          'รภัทรา หิรัญรังสิต (หน. วิจัย), ปวีณา ธูปทอง (เลขานุการคณะฯ) — สิรินภัทรพ้นตำแหน่งหัวหน้างานแล้ว '
          'กลับมาคุมสอบ/จ่ายข้อสอบได้ตามปกติ '
          '(แก้ค่าเริ่มต้นในโค้ดจริง Etl.js แล้ว — แถวเดิมใน People_Settings ของทั้ง 5 คนต้องไปแก้เอง '
          'ในระบบจริงด้วย เพราะฟังก์ชันนี้ตั้งค่าเริ่มต้นให้เฉพาะแถวที่สร้างใหม่)'],
    ['5', 'ชนะชล (chanachon.th@cmu.ac.th) คุมสอบไม่ได้เป็นการเฉพาะตัว — ยังเปิดห้องได้ปกติ '
          '(แก้ในโค้ดจริง Etl.js แล้ว เช่นเดียวกับข้อ 4 ต้องไปแก้ People_Settings แถวเดิมในระบบจริงด้วย)'],
    ['6', 'ห้อง PSB1301 (33 ที่นั่ง) งดใช้เฉพาะรอบนี้ — ตัดออกจากรายการห้องที่หาได้ '
          '(เฉพาะรันนี้ ไม่ได้แก้ผังห้องถาวรในระบบจริง)'],
    ['7', 'คนจ่ายข้อสอบมีสต๊อกความเป็นธรรมแยกต่างหากจากภาพรวม (ชั้นที่ 2) — เลือกคนจ่ายข้อสอบ '
          'ด้วยประวัติการจ่ายข้อสอบของตัวเองเท่านั้น ไม่ปนกับประวัติคุมสอบ กันไม่ให้คนที่คุมสอบน้อย '
          'อยู่แล้วโดนดันมาจ่ายข้อสอบซ้ำวัน/ช่วงเดิม ๆ ซ้ำ ๆ พอเลือกแล้วพับกลับเข้าสต๊อกภาพรวมตามปกติ '
          'ให้ชั้นคุมสอบเห็นภาระรวมล่าสุด (แก้ในโค้ดจริง Optimize.js/Optimizer.js แล้ว มีเทสต์คลุม) '
          '⚠️ ประวัติของชั้นนี้ใช้ pdf_stack.json (มี role ถูกต้องจริง) เพราะ stack_frequency.csv '
          'ไม่มีมิติ role — ในระบบจริงชั้นนี้จะว่างจนกว่าจะมีรอบที่ล็อกแล้วอย่างน้อย 1 รอบ'],
    ['8', 'ตอนที่ต้องแยกห้อง (นักศึกษาเยอะเกินห้องเดียว) ตอนนี้แบ่งคนตาม "สัดส่วนความจุ" ของแต่ละห้อง '
          '(ห้องใหญ่ได้เยอะกว่าห้องเล็กตามส่วน ทุกห้องเต็มเป็นเปอร์เซ็นต์ใกล้เคียงกัน) แทนที่จะยัดห้องแรกจน '
          'เต็มก่อนค่อยให้ห้องถัดไป — ดูตัวอย่างจริงในชีต "ห้องที่แยกตามสัดส่วน" '
          '(แก้ในโค้ดจริง Optimizer.js splitStudents_() แล้ว มีเทสต์คลุม)'],
    ['9', 'คนจ่ายข้อสอบช่วยคุมสอบไปด้วยได้เฉพาะโซนที่มีห้องเดียวจริง ๆ เท่านั้น (นับห้อง ไม่ใช่นับตอนสอบ — '
          'เคยลองขยายเป็นนับตอนสอบแล้วแก้กลับตามที่ขอ) '
          '(แก้ในโค้ดจริง Optimizer.js distCanInvigilate_() + Optimize.js แล้ว มีเทสต์คลุม)'],
    ['10', 'ธนภัทร ปัญญาวุฒิ (thanapat.p@cmu.ac.th) และโศศิษฐา ศรีสุข (sosittha.s@cmu.ac.th) '
           'ไม่ว่างทุกวันเสาร์-อาทิตย์ของรอบนี้ (เรียน ป.โท) — เฉพาะรอบนี้เท่านั้น ไม่ใช่ policy ถาวร '
           'ในระบบจริงต้องกรอกผ่านหน้า "วันไม่ว่าง" ตามปกติ (ยังไม่ได้ลงระบบจริงให้ เพราะเป็นข้อมูลรายรอบ '
           'ไม่ใช่โค้ด)'],
    ['11', 'เช็ค stack ย้อนหลังกับ PDF ต้นฉบับจริง 2 ไฟล์ + ภาพตารางคุมสอบภาษาอังกฤษพื้นฐาน 1/2569 แล้ว '
           'พบว่า 21 คนที่คุมสอบภาษาอังกฤษกลางภาค 24 ส.ค. 69 (สอบไปแล้วจริง) ไม่เคยถูกนับใน stack เลย '
           'เพราะเป็นวิชาคนละระบบ (001xxx) เพิ่มให้ครบแล้ว + แก้ช่องโหว่ 2 จุดที่ข้อมูล มี.ค. 2/2568 '
           'หลุดหายตอนแกะ PDF ครั้งแรก (ณัฐธยาน์, สารัตถ์ คนละ 1 ใบ) ดูรายละเอียดใน ../_data/README.md '
           '⚠️ ตารางปลายภาคภาษาอังกฤษ 19 ต.ค. 69 (ยังไม่เกิดขึ้น) ยังมีชื่อเกตุดาวอยู่ในร่าง — เป็นเอกสาร '
           'แยกนอกระบบ Optimizer.js ผู้ดูแลต้องไปแก้เอกสารนั้นเอง'],
    ['12', 'พนักงานใหม่ 2 คน — วชิรวิทย์ สิทธิอาษา และภัทรลภา อุพพา — เข้า DISTRIBUTOR_POOL แล้วตามที่สั่ง '
           '⚠️ ยังไม่มีอีเมลจริง ใช้ a@cmu.ac.th / b@cmu.ac.th ชั่วคราวตามที่ระบุมาตรง ๆ ต้องแก้เป็นอีเมล '
           'จริงทันทีที่รู้ ทั้งในพรีวิวนี้และใน Etl.js ของจริง (ยังไม่ได้ใส่อีเมลปลอมนี้ลงโค้ดจริง '
           'เพราะเสี่ยงอีเมลชนของจริงในอนาคต) เป็นพนักงานใหม่ไม่มีประวัติเก่า ระบบจึงเริ่มที่ "กลาง ๆ" '
           'ให้อัตโนมัติ (ไม่ถูกเทงานและไม่ถูกเว้น) รอบนี้ทั้งคู่ได้คุมสอบคนละ 4 ใบ แต่ยังไม่ได้จ่ายข้อสอบ '
           'เพราะคนอื่นในกลุ่ม 9 คนยังมีส่วนต่างที่ต้องได้ก่อนตามคะแนนความเป็นธรรม'],
    ['13', '5 ตอนที่ไม่มีวันสอบของตัวเอง (127207|002, 127717|001, 127759|801, 127716|801, 127711|801) '
           '— ยืมวัน/เวลาจากตอนอื่นของวิชาเดียวกันที่มีกำหนดแล้วมาใช้ ตามที่สั่ง ดูรายชื่อและวันที่ยืมมา '
           'ในชีต "ตอนที่ยืมวันจากพี่น้อง"'],
    ['14', 'อาจารย์คนเดียวกันสอบมากกว่า 1 วิชาพร้อมกัน ถ้ามีห้องที่นั่งพอรวมทุกคนได้ ตอนนี้รวมเข้าห้องเดียวกัน '
           'ให้เลยแทนที่จะแยกห้อง (กันปัญหาขาดคนคุมห้องที่สองที่อาจารย์ไปไม่ถึง และอาจารย์เองก็คุมง่ายกว่า) '
           'รอบนี้รวมได้ 4 กลุ่ม ดูรายละเอียดในชีต "ตอนที่รวมเพราะอาจารย์เดียวกัน" '
           '(แก้ในโค้ดจริง Optimizer.js mergeFacultySections_() + Optimize.js แล้ว มีเทสต์คลุม)'],
    ['15', 'ตอนที่ต้องแยกห้อง ตอนนี้เลือก "ห้องที่ติดกันจริง" (เรียงตามชั้น/รหัสห้องแล้วหาช่วงต่อเนื่องสั้นสุด '
           'ที่ที่นั่งพอ) แทนการไล่เอาห้องใหญ่สุดก่อนซึ่งอาจได้ห้องกระจัดกระจายข้ามตึก/ข้ามชั้น '
           'อาจารย์เดินคุมห้องติดกันง่ายกว่า (แก้ในโค้ดจริง Optimizer.js pickRooms_() แล้ว มีเทสต์คลุม)'],
    ['16', 'เพิ่มโทษ "เวรวันติดกัน" (CONSECUTIVE_DAY = 60 แต้ม) ที่เดิมประกาศไว้ในโค้ดแต่ไม่เคยทำงานจริง — '
           'ตอนนี้คำนวณจริงต่อผู้สมัครแต่ละคน (เช็กว่าเมื่อวาน/พรุ่งนี้เขามีเวรอยู่แล้วไหม) ก่อนเลือก '
           'ลดเวรวันติดกันได้มาก แต่ **ยังเหลืออยู่บางคู่ที่เลี่ยงไม่ได้จริง** เพราะ 27 ต.ค. ต้องการคนถึง '
           '28 จาก 32 คนที่มีสิทธิ์ทั้งหมด (วิชา 126101 มี 9 ตอนสอบพร้อมกันช่วงเดียว 12:00-15:00 วันเดียว) '
           'เมื่อพูลแทบทั้งหมดต้องทำงานวันนั้น ก็หลีกเลี่ยงไม่ให้ชนกับวันข้างเคียงไม่ได้จริง ๆ — ดูชีต '
           '"เวรวันติดกัน" (รายชื่อที่เหลือ) และ "ความต้องการคนต่อวัน" (เห็น 27 ต.ค. ชัดว่าเป็นคอขวด) '
           '(แก้ในโค้ดจริง Optimizer.js pickScore_()/addDays_() + Optimize.js แล้ว มีเทสต์คลุม)'],
    ['17', 'เพิ่มโทษ "เสาร์/อาทิตย์ติดกันข้ามสัปดาห์" ใหม่ (CONSECUTIVE_WEEKEND = 50 แต้ม) — เดิมไม่มีตรรกะ '
           'นี้เลย (WEEKEND_HEAVY เช็กแค่สัดส่วนสะสมทั้งประวัติ ไม่เช็กว่าเพิ่งได้สัปดาห์ที่แล้วหรือเปล่า) '
           'มีเทสต์ยืนยันว่ากลไกทำงานถูกต้อง (ห้องแล็บ 2 คน 2 เสาร์ห่างกัน 7 วัน คนละคนได้แน่นอน) '
           '⚠️ แต่ในรันจริงตัวเลขรวมไม่ได้ลดลงตรงไปตรงมา — สัปดาห์ที่ 1 (24-25 ต.ค.) ต้องใช้คนเพิ่มจาก 25 '
           'เป็น 29 คน (ผลข้างเคียงจากโทษ CONSECUTIVE_DAY ข้อ 16 ที่ดันบางคนไปทำงานวันอื่นในสัปดาห์นั้นแทน) '
           'ทำให้เพดานที่หลีกเลี่ยงไม่ได้ขยับจาก 14 เป็น 18 คน ผลจริงคือ 20 คน (สูงกว่าเพดานแค่ 2 คน '
           'เทียบกับรันก่อนซึ่งสูงกว่าเพดานเดิม 4 คน — ดีขึ้นเชิงสัดส่วน แต่ตัวเลขรวมดูสูงขึ้นเพราะเพดาน '
           'ขยับ) เป็นความตึงตัวจริงของโควตาเสาร์-อาทิตย์ ไม่ใช่บั๊ก ดูชีต "เสาร์อาทิตย์ติดกันข้ามสัปดาห์" '
           '(แก้ในโค้ดจริง Optimizer.js/Optimize.js แล้ว มีเทสต์คลุม)'],
], columns=['ข้อ', 'สมมติฐาน/การเปลี่ยนแปลงที่ใช้ในรันนี้'])

personnel_note = pd.DataFrame([
    ['หัวหน้างานบริหารงานบุคคล', 'สิรินภัทร สมพงษ์ (ketsinee.s@cmu.ac.th)', 'กนกวรรณ อุ่นนันกาศ (kanokwan.pribwai@cmu.ac.th)',
     'หัวหน้างานไม่ทำเวรสอบเลย — กนกวรรณจึงมีเวร 0 ใบ ในขณะที่สิรินภัทรกลับมาทำหน้าที่ปกติ'],
    ['หัวหน้างานยุทธศาสตร์ฯ', '(เดิมไม่ได้กันออก)', 'ไกรพล ปัญญาสุ (kraipol.p@cmu.ac.th)', 'ไม่ทำเวรสอบเลย มีเวร 0 ใบ'],
    ['หัวหน้างานหลักสูตรฯ', '(เดิมไม่ได้กันออก)', 'นภาภรณ์ ปัญญาราษฎร์ (napaporn.ph@cmu.ac.th)', 'ไม่ทำเวรสอบเลย มีเวร 0 ใบ'],
    ['หัวหน้างานวิจัย', '(เดิมไม่ได้กันออก)', 'รภัทรา หิรัญรังสิต (rapattra.h@cmu.ac.th)', 'ไม่ทำเวรสอบเลย มีเวร 0 ใบ'],
    ['เลขานุการคณะฯ', '(เดิมไม่ได้กันออก)', 'ปวีณา ธูปทอง (paweena.t@cmu.ac.th)',
     'กฎเดียวกับหัวหน้างาน — ไม่ทำเวรสอบเลย มีเวร 0 ใบ'],
    ['คุมสอบไม่ได้ (เฉพาะตัว)', '(เดิมไม่ได้กันออก)', 'ชนะชล ทรฤทธิ์ (chanachon.th@cmu.ac.th)',
     'ยังเปิดห้องได้ปกติ แค่คุมสอบไม่ได้ — ดูเวรเปิดห้องของเขาในชีต "เวรคุมสอบ"'],
    ['pool จ่ายข้อสอบ', 'มีเกตุดาว (ketdao.l@cmu.ac.th)', 'ไม่มีเกตุดาวแล้ว (ลาออก)',
     'ตัดออกถาวร ไม่ใช่แค่รันนี้ — แก้ใน Etl.js DISTRIBUTOR_POOL แล้ว'],
], columns=['เรื่อง', 'เดิม', 'ตอนนี้', 'หมายเหตุ'])

warn_note = pd.DataFrame([
    ['ไม่มีข้อมูล "วันลา/ไม่ว่าง" ของพนักงานในรันนี้ (ยังไม่มีใครกรอกในระบบ) ผลลัพธ์นี้จึงยังไม่ตัดคนที่ลาจริงออก'],
    ['stack ความเป็นธรรมตั้งต้นใช้ stack_frequency.csv (คุมสอบจริง 1/2569-MID + 2/2568-FINAL) สมมติว่าทุกคนในไฟล์นี้ผ่านมาแล้ว 2 รอบ'],
    ['ยังไม่มีข้อมูล "วันไม่ว่าง" และยังไม่มีใครยืนยันตาราง — เป็นผลพรีวิวเพื่อดูภาพรวมเท่านั้น ไม่ใช่ตารางที่ประกาศได้'],
], columns=['ข้อควรระวังของผลลัพธ์นี้'])

# ── 2. วิชาที่ถูกเพิ่มด้วย assumption ──
df_override = pd.DataFrame(inp['override_log'])
if not df_override.empty:
    df_override = df_override.rename(columns={
        'course': 'รหัสวิชา', 'title': 'ชื่อวิชา', 'section_key': 'Section_Key',
        'sec': 'ตอน', 'lab': 'แล็บ', 'own_mode': 'ตอนนี้ตอบเองว่า',
        'course_verdict': 'คะแนนเสียงทั้งวิชา',
    })

# ── 3. ตอนที่ยังไม่มีวันสอบ ──
df_noschedule = pd.DataFrame({'Section_Key': inp['meta']['skipped_no_schedule']})

# ── 3b. ตอนที่ยืมวัน/เวลาจากตอนพี่น้องวิชาเดียวกัน (ตามคำขอเฉพาะ 5 ตอนนี้) ──
borrow_rows = []
for b in inp.get('borrowed_schedule_log', []):
    borrow_rows.append({
        'Section_Key': b['section_key'], 'รหัสวิชา': b['course'], 'ชื่อวิชา': sec_title(b['section_key']),
        'วันที่ยืมมา': b['date'], 'เวลา': b['start'] + '-' + b['end'],
    })
df_borrowed = pd.DataFrame(borrow_rows)

# ── 4. ห้องสอบ ──
seats_of = {r['code']: r['seats'] for r in out['rooms']}
SEAT_BUFFER = 2  # ตรงกับ OPT.SEAT_BUFFER ใน Optimizer.js

alloc_rows = []
for a in out['allocations']:
    usable = max(0, seats_of.get(a['room'], 0) - SEAT_BUFFER)
    alloc_rows.append({
        'วันที่': a['date'], 'เวลา': a['start'] + '-' + a['end'], 'รหัสวิชา': a['course'],
        'ตอน': a['sec'], 'แล็บ': a['lab'], 'ชื่อวิชา': sec_title(a['sectionKey']),
        'ห้อง': a['room'], 'จำนวนคนในห้อง': a['students'],
        'ที่นั่งใช้ปกติ (เผื่อ %d)' % SEAT_BUFFER: usable,
        'ความจุเต็มของห้อง': a.get('seatsMax', seats_of.get(a['room'], 0)),
        'กินที่เผื่อไป': ('⚠️ %d ที่' % a['squeeze']) if a.get('squeeze') else '',
        'เต็ม%': round(100 * a['students'] / usable, 1) if usable else '',
        'มีอาจารย์เจ้าของวิชาไหม': 'มี' if a['hasFaculty'] else '',
        'อาจารย์': name_of(a['facultyEmail']) if a.get('facultyEmail') else '',
        'ต้องการพนักงานคุมเพิ่ม': a['staffNeeded'],
        'คนกระจายข้อสอบช่วยคุมห้องนี้': name_of(a['distHelps']) if a.get('distHelps') else '',
        'ช่วงรหัส นศ.': (a['idFrom'] + ' - ' + a['idTo']) if a.get('idFrom') else '(ไม่มีรายชื่อจริง)',
        'Section_Key': a['sectionKey'],
    })
df_rooms = pd.DataFrame(alloc_rows).sort_values(['วันที่', 'เวลา', 'ห้อง'])

# ── 4b. ห้องที่แยกตามสัดส่วน — โชว์เฉพาะตอนที่ถูกแยกมากกว่า 1 ห้อง ──
from collections import defaultdict
bysec = defaultdict(list)
for a in out['allocations']:
    bysec[a['sectionKey']].append(a)
split_rows = []
for key, allocs in bysec.items():
    if len(allocs) < 2:
        continue
    for a in allocs:
        usable = max(0, seats_of.get(a['room'], 0) - SEAT_BUFFER)
        split_rows.append({
            'ตอน': key, 'ชื่อวิชา': sec_title(key), 'ห้อง': a['room'],
            'ที่นั่งใช้ได้': usable, 'จำนวนคน': a['students'],
            'เต็ม%': round(100 * a['students'] / usable, 1) if usable else '',
        })
df_split = pd.DataFrame(split_rows).sort_values(['ตอน', 'ห้อง'])

# ── 4c. ตอนที่รวมเพราะอาจารย์คนเดียวกันสอบพร้อมกัน + ห้องพอ ──
merge_rows = []
for merged_key, parts in faculty_merge_map.items():
    secs = [sections_by_key[p] for p in parts if p in sections_by_key]
    total_students = sum(s['Students'] for s in secs)
    owner = secs[0]['Responsible_Email'] if secs else ''
    for p, s in zip(parts, secs):
        merge_rows.append({
            'กลุ่มที่รวม': merged_key, 'อาจารย์': name_of(owner), 'ตอนย่อย': p,
            'ชื่อวิชา': s['Course_Title'], 'จำนวน นศ. ตอนนี้': s['Students'],
            'รวมทั้งกลุ่ม': total_students,
        })
df_facmerge = pd.DataFrame(merge_rows)

# ── 5. เวรคุมสอบ ──
# start/end ของทุกบทบาทมีครบแล้ว (แก้บั๊กเดิมใน Optimize.js/give() ไปแล้วในรันนี้)
# โค้ด join ด้านล่างเหลือไว้เป็น safety net เฉยๆ เผื่อรันกับโค้ดรุ่นเก่า
slot_time = {}
for s in out['slots']:
    slot_time[(s['date'], s['period'])] = (s['start'], s['end'])

duty_rows = []
for d in out['duties']:
    st, en = d.get('start'), d.get('end')
    if not st:
        st, en = slot_time.get((d['date'], d['period']), ('', ''))
    duty_rows.append({
        'วันที่': d['date'], 'วัน': ['', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'][d['weekday']],
        'เวลา': st + '-' + en, 'ช่วง': d['period'], 'บทบาท': d['role'],
        'ชื่อ': name_of(d['email']), 'อีเมล': d['email'],
        'วิชา': d['sectionKey'], 'ห้อง': d['room'],
    })
df_duties = pd.DataFrame(duty_rows).sort_values(['วันที่', 'เวลา', 'บทบาท'])

# ── 5b. สแตค x วัน ต่อคน — ก่อน optimize (ของเดิม) เทียบ หลัง optimize (ของเดิม + รอบนี้) ──
# รูปแบบเดียวกับ stack_frequency.csv ที่ใช้กันอยู่แล้ว (Email, Name, จ.-P1 … อา.-P3, Total)
# เพื่อให้แต่ละคนเอาไปตรวจสอบเทียบกับที่ตัวเองมีอยู่ได้ตรง ๆ
WD_TH = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
PERIODS3 = ['P1', 'P2', 'P3']


def wide_stack_row(email, by_cell):
    row = {'อีเมล': email, 'ชื่อ': name_of(email)}
    total = 0
    for wi, wd_th in enumerate(WD_TH):
        wd = wi + 1
        for p in PERIODS3:
            n = by_cell.get(str(wd) + '|' + p, 0)
            row[wd_th + '-' + p] = n if n else ''
            total += n
    row['รวม'] = total
    return row


before_cell = {p['email']: dict(p['byCell']) for p in inp['stack_people']}
# หลัง optimize = ก่อน + เวรที่ได้รับรอบนี้ (ไม่รวม "อาจารย์คุมวิชาตนเอง" — ไม่ผ่าน optimizer/ไม่ถ่วงสต๊อก)
after_cell = {e: dict(c) for e, c in before_cell.items()}
for d in out['duties']:
    if d['role'] == 'อาจารย์คุมวิชาตนเอง':
        continue
    e = d['email']
    k = str(d['weekday']) + '|' + d['period']
    after_cell.setdefault(e, {})
    after_cell[e][k] = after_cell[e].get(k, 0) + 1

all_stack_emails = sorted(set(before_cell) | set(after_cell))
df_stack_before = pd.DataFrame([wide_stack_row(e, before_cell.get(e, {})) for e in all_stack_emails])     .sort_values('ชื่อ')
df_stack_after = pd.DataFrame([wide_stack_row(e, after_cell.get(e, {})) for e in all_stack_emails])     .sort_values('ชื่อ')

# ── 6. ภาระต่อคน ──
# ส่วนผสมของแต่ละคนในรอบนี้ — ยอดรวมเท่ากันไม่ได้แปลว่าชีวิตเหมือนกัน
# คนที่ได้ 5 ใบเป็นเย็น 4 คือคนที่จะมาบ่น ต้องเห็นได้จากตารางนี้ ไม่ใช่ต้องไปนั่งนับเอง
from collections import Counter as _Ct, defaultdict as _dd0
_mix = _dd0(_Ct)
_mixwd = _dd0(set)
_demand = _Ct()
for d in out['duties']:
    if d['role'] == 'อาจารย์คุมวิชาตนเอง':
        continue
    _mix[d['email']][d['period']] += 1
    _mixwd[d['email']].add(d['weekday'])
    _demand[d['period']] += 1
_dtot = sum(_demand.values()) or 1
PNAME = {'P1': 'เช้า', 'P2': 'บ่าย', 'P3': 'เย็น'}

# สต๊อกเดิมก่อนรอบนี้ — ต้องเอามารวม เพราะความเป็นธรรมวัดกันที่ยอดสะสม ไม่ใช่ยอดรอบเดียว
_stk = {p['email']: p for p in inp['stack_people']}
_dstk = {p['email']: p for p in inp.get('dist_stack_people', [])}
_nowd = _Ct()
for d in out['duties']:
    if d['role'] == 'จ่ายข้อสอบ':
        _nowd[d['email']] += 1

load_rows = []
all_emails = set(out['perPersonLoad'].keys())
for e in sorted(all_emails):
    st = settings.get(e, {})
    c = _mix[e]
    n = sum(c.values())
    # "กระจุก" = สัดส่วนของช่วงที่เขาได้บ่อยที่สุด · 1.00 = ได้ช่วงเดิมล้วน
    top = max(c.values()) / n if n else 0
    topp = max(c, key=lambda k: c[k]) if n else ''
    load_rows.append({
        'อีเมล': e, 'ชื่อ': name_of(e),
        'จำนวนเวร (คุมสอบ+จ่ายข้อสอบ)': out['perPersonLoad'].get(e, 0),
        'เช้า P1': c['P1'], 'บ่าย P2': c['P2'], 'เย็น P3': c['P3'],
        'จำนวนวันที่ต่างกัน': len(_mixwd[e]),
        'กระจุกที่ช่วงเดียว': round(top, 2),
        'ช่วงที่ได้บ่อยสุด': PNAME.get(topp, ''),
        'เทียบส่วนผสมของงานทั้งรอบ': '%s %d%% ของเขา · งานทั้งรอบมี %d%%' % (
            PNAME.get(topp, ''), round(top * 100),
            round(_demand[topp] / _dtot * 100)) if n else '',
        'สแตคเดิมก่อนรอบนี้': int(_stk.get(e, {}).get('total', 0)),
        'รวมสะสม (เดิม+รอบนี้)': int(_stk.get(e, {}).get('total', 0)) + n,
        'รอบที่เคยผ่านมา': int(_stk.get(e, {}).get('rounds', 0)),
        'จ่ายข้อสอบ รอบนี้': _nowd[e],
        'จ่ายข้อสอบ เดิม': int(_dstk.get(e, {}).get('total', 0)),
        'จ่ายข้อสอบ รวมสะสม': int(_dstk.get(e, {}).get('total', 0)) + _nowd[e],
        'อยู่ pool จ่ายข้อสอบ': 'ใช่' if st.get('Distributor_Pool') == 'TRUE' else '',
        'คุมสอบได้': 'ใช่' if st.get('Invig_Eligible') == 'TRUE' else '',
    })
# เพิ่มแถวคนที่ตั้งใจให้เวร=0 ให้เห็นชัดว่าถูกกันออกจริง ไม่ใช่ตกหล่น
for e, note in [
    ('ketdao.l@cmu.ac.th', 'ออกจากงานแล้ว — ตัดออกจาก DISTRIBUTOR_POOL ถาวร'),
    ('kanokwan.pribwai@cmu.ac.th', 'หัวหน้างานบริหารงานบุคคล — ไม่ทำเวรสอบเลย'),
    ('kraipol.p@cmu.ac.th', 'หัวหน้างานยุทธศาสตร์ฯ — ไม่ทำเวรสอบเลย'),
    ('napaporn.ph@cmu.ac.th', 'หัวหน้างานหลักสูตรฯ — ไม่ทำเวรสอบเลย'),
    ('rapattra.h@cmu.ac.th', 'หัวหน้างานวิจัย — ไม่ทำเวรสอบเลย'),
    ('paweena.t@cmu.ac.th', 'เลขานุการคณะฯ — ไม่ทำเวรสอบเลย'),
]:
    if e in all_emails:
        continue
    load_rows.append({
        'อีเมล': e, 'ชื่อ': contacts.get(e, {}).get('Name', e),
        'จำนวนเวร (คุมสอบ+จ่ายข้อสอบ)': 0, 'เช้า P1': 0, 'บ่าย P2': 0, 'เย็น P3': 0,
        'จำนวนวันที่ต่างกัน': 0, 'กระจุกที่ช่วงเดียว': '', 'ช่วงที่ได้บ่อยสุด': '',
        'เทียบส่วนผสมของงานทั้งรอบ': '',
        'สแตคเดิมก่อนรอบนี้': int(_stk.get(e, {}).get('total', 0)),
        'รวมสะสม (เดิม+รอบนี้)': int(_stk.get(e, {}).get('total', 0)),
        'รอบที่เคยผ่านมา': int(_stk.get(e, {}).get('rounds', 0)),
        'จ่ายข้อสอบ รอบนี้': 0, 'จ่ายข้อสอบ เดิม': int(_dstk.get(e, {}).get('total', 0)),
        'จ่ายข้อสอบ รวมสะสม': int(_dstk.get(e, {}).get('total', 0)),
        'อยู่ pool จ่ายข้อสอบ': note, 'คุมสอบได้': '',
    })
df_load = pd.DataFrame(load_rows).sort_values('จำนวนเวร (คุมสอบ+จ่ายข้อสอบ)', ascending=False)

# ── 6b. เวรวันติดกัน — ควรเหลือน้อยแล้วหลังใส่ CONSECUTIVE_DAY แต่บางคู่หลีกเลี่ยงไม่ได้จริง ──
import datetime as _dt
from collections import defaultdict as _dd
_by_person_date = _dd(set)
for d in out['duties']:
    if d['role'] == 'อาจารย์คุมวิชาตนเอง':
        continue
    _by_person_date[d['email']].add(d['date'])
consec_rows = []
for email, dates in _by_person_date.items():
    ds = sorted(dates)
    for i in range(len(ds) - 1):
        d1 = _dt.date.fromisoformat(ds[i]); d2 = _dt.date.fromisoformat(ds[i + 1])
        if (d2 - d1).days == 1:
            consec_rows.append({'ชื่อ': name_of(email), 'อีเมล': email, 'วันแรก': ds[i], 'วันถัดไป': ds[i + 1]})
df_consec = pd.DataFrame(consec_rows).sort_values(['วันแรก', 'ชื่อ']) if consec_rows else pd.DataFrame(
    columns=['ชื่อ', 'อีเมล', 'วันแรก', 'วันถัดไป'])

# ความต้องการคนต่อวัน เทียบกับพูลที่มีสิทธิ์ทั้งหมด — ช่วยดูว่าวันติดกันเลี่ยงไม่ได้เพราะวันไหนโหลดหนักเกินพูล
_need_by_date = _dd(int)
for d in out['duties']:
    if d['role'] != 'อาจารย์คุมวิชาตนเอง':
        _need_by_date[d['date']] += 1
pool_size = sum(1 for e, st in settings.items() if st.get('Invig_Eligible') == 'TRUE' or st.get('Distributor_Pool') == 'TRUE')
df_daily_load = pd.DataFrame(
    [{'วันที่': d, 'ต้องการคน': n, 'พูลทั้งหมดที่มีสิทธิ์': pool_size,
      '% ของพูลที่ต้องใช้วันนี้': round(100 * n / pool_size, 1) if pool_size else 0}
     for d, n in sorted(_need_by_date.items())])

# ── 6c. เสาร์-อาทิตย์ติดกันข้ามสัปดาห์ — ได้สัปดาห์นี้แล้วได้อีกสัปดาห์ถัดไปด้วย ──
_WK1 = {'2026-10-24', '2026-10-25'}
_WK2 = {'2026-10-31', '2026-11-01'}
_wk_rows = []
for email, dates in _by_person_date.items():
    d1 = sorted(dates & _WK1)
    d2 = sorted(dates & _WK2)
    if d1 and d2:
        _wk_rows.append({'ชื่อ': name_of(email), 'อีเมล': email,
                          'สัปดาห์ที่ 1 (24-25 ต.ค.)': ', '.join(d1),
                          'สัปดาห์ที่ 2 (31 ต.ค.-1 พ.ย.)': ', '.join(d2)})
df_wk_repeat = pd.DataFrame(_wk_rows).sort_values('ชื่อ') if _wk_rows else pd.DataFrame(
    columns=['ชื่อ', 'อีเมล', 'สัปดาห์ที่ 1 (24-25 ต.ค.)', 'สัปดาห์ที่ 2 (31 ต.ค.-1 พ.ย.)'])
_wk1_people = {e for e, dd in _by_person_date.items() if dd & _WK1}
_wk2_people = {e for e, dd in _by_person_date.items() if dd & _WK2}
_wk_floor = max(0, len(_wk1_people) + len(_wk2_people) - pool_size)

# ── 7. ปัญหา ──
prob_rows = []
for p in out['roomProblems']:
    prob_rows.append({'ประเภท': 'จัดห้อง: ' + p['code'], 'รายละเอียด': p['detail']})
for s in out['shortages']:
    prob_rows.append({'ประเภท': 'จ่ายเวร: ' + s['code'], 'รายละเอียด': s['detail']})
df_problems = pd.DataFrame(prob_rows)

# ── ④ วันเวลาที่ทะเบียนกับที่อาจารย์กรอกไม่ตรงกัน — หน้าตัดสินใจของผู้ดูแล ──
# ต้องเห็นทั้งสองฝั่งพร้อมกัน ฝั่งที่ไม่ได้ใช้คือคำตอบจริงที่อาจารย์กรอกมา ห้ามซ่อน
df_slotconf = pd.DataFrame([{
    'รหัสวิชา': x['course'], 'ตอน': x['sec'], 'ชื่อวิชา': x['title'],
    'โหมดที่ตอบ': x['mode'], 'อาจารย์กดเลือกว่า': x['confirmed'],
    'ตารางทะเบียนจัด': x['registrar'], 'ที่อาจารย์กรอก': x['instructor'],
    'ระบบใช้จริง': x['used'], 'มาจาก': x['used_source'], 'เพราะ': x['why'],
    'ผู้ดูแลสั่งทับ': x['admin_decision'] or '(ไม่ได้สั่ง — ใช้ตามที่อาจารย์กด)',
    'เหตุผลของผู้ดูแล': x['admin_reason'],
    'เข้าสอบกลาง': 'ใช่' if x['include'] else 'ไม่',
} for x in inp.get('slot_conflict_log', [])])

# ── ⑥ ตอนเพิ่ม / ตอนนอกระบบทะเบียน ──
extra_rows = []
for sec in inp['sections']:
    if sec.get('Is_Extra') != 'TRUE':
        continue
    extra_rows.append({
        'Extra_ID': sec.get('_extra_id', ''), 'ประเภท': sec.get('Extra_Kind', ''),
        'รหัสวิชา': sec['Course_Code'], 'ตอน': sec['Sec'], 'ชื่อ': sec['Course_Title'],
        'วันสอบ': sec['Exam_Date'], 'เวลา': sec['Start_Time'] + '-' + sec['End_Time'],
        'คนนั่ง onsite': sec['Students'],
        'ต้องมีคนคุม': 'ใช่' if sec.get('Needs_Invigilation') == 'TRUE' else 'ไม่ (กันห้องให้เฉย ๆ)',
        'อาจารย์': sec.get('_instructor_name') or sec.get('Responsible_Email', ''),
        'ห้องที่ขอ': sec.get('_room_pref', ''), 'สถานะ': '✅ จัดห้องให้แล้ว',
        'เหตุผล / ที่มา': sec.get('_reason', ''),
    })
for x in inp['meta'].get('extras_blocked', []):
    extra_rows.append({
        'Extra_ID': x['key'].replace('EXTRA|', ''), 'ประเภท': '', 'รหัสวิชา': x['course'],
        'ตอน': x['sec'], 'ชื่อ': '', 'วันสอบ': '', 'เวลา': '', 'คนนั่ง onsite': x['students'],
        'ต้องมีคนคุม': '', 'อาจารย์': '', 'ห้องที่ขอ': '',
        'สถานะ': '⛔ ' + x['why'] + ' — ยังจัดห้องให้ไม่ได้', 'เหตุผล / ที่มา': x['reason'],
    })
df_extras = pd.DataFrame(extra_rows)

# ── บันทึกสิ่งที่ผู้ดูแลกดเอง — ต้องตามรอยได้ว่าใครตัดสิน เพราะอะไร ──
AD = inp.get('admin_actions', {})
log_rows = []
for x in AD.get('course_choices', []):
    log_rows.append({'ชนิด': 'เลือกระดับวิชา', 'เป้าหมาย': x['Course_Code'],
                     'ค่าที่ตั้ง': x['Choice'], 'เหตุผล': x.get('Reason', '')})
for x in AD.get('section_overrides', []):
    log_rows.append({'ชนิด': 'เลือกทับรายตอน', 'เป้าหมาย': x['Section_Key'],
                     'ค่าที่ตั้ง': x['Override'], 'เหตุผล': x.get('Reason', '')})
for x in AD.get('slot_decisions', []):
    log_rows.append({'ชนิด': 'ตัดสินวันเวลา', 'เป้าหมาย': x['Section_Key'],
                     'ค่าที่ตั้ง': x['Decision'] + ' → ' + x.get('Custom_Slot', ''),
                     'เหตุผล': x.get('Reason', '')})
for x in AD.get('extra_sections', []):
    log_rows.append({'ชนิด': 'เพิ่มตอนเอง', 'เป้าหมาย': '%s ตอน %s' % (x['Course_Code'], x['Sec']),
                     'ค่าที่ตั้ง': '%s · %s คน · %s' % (x['Kind'], x['Students_Onsite'],
                                                       x.get('Exam_Date') or '(ยังไม่มีวันเวลา)'),
                     'เหตุผล': x.get('Reason', '')})
for r in log_rows:
    r['ผู้ตัดสิน'] = AD.get('actor', '')
    r['เมื่อ'] = AD.get('decided_at', '')
df_adminlog = pd.DataFrame(log_rows,
    columns=['ชนิด', 'เป้าหมาย', 'ค่าที่ตั้ง', 'เหตุผล', 'ผู้ตัดสิน', 'เมื่อ'])

# ── วันไม่ว่าง / เวรจากระบบสอบอื่น ─────────────────────────────────────────
# เวรของตารางสอบระบบอื่น (ภาษาอังกฤษพื้นฐาน 001xxx ฯลฯ) ไม่ได้อยู่ฐานข้อมูลเดียวกับเรา
# ถ้าไม่บันทึกไว้เป็น "ไม่ว่าง" optimize จะมองไม่เห็น แล้วจ่ายเวรทับคนเดิมในเวลาเดียวกัน
un_rows = []
for r in inp.get('unavail_log', []):
    un_rows.append({'อีเมล': r['Email'], 'ชื่อ': r.get('Name') or name_of(r['Email']),
                    'วันที่': r['Exam_Date'], 'ช่วง': r['Period'] or '(ทั้งวัน)',
                    'เหตุผล': r['Reason'], 'ที่มา': r.get('Source', ''),
                    'ใครบันทึก': r.get('Created_By', ''), 'เมื่อ': r.get('Created_At', '')})
df_unavail = pd.DataFrame(un_rows, columns=['อีเมล', 'ชื่อ', 'วันที่', 'ช่วง', 'เหตุผล',
                                            'ที่มา', 'ใครบันทึก', 'เมื่อ'])

# คนที่เคยอยู่ในตารางคุมสอบระบบอื่นรอบก่อน = กลุ่มเสี่ยงว่ารอบนี้ก็อาจถูกเรียกอีก
ext_prev = {}
for r in inp.get('external_prev_duties', []):
    ext_prev.setdefault(r['email'], []).append('%s %s' % (r['date'], r['period']))
blocked_now = {r['Email'] for r in inp.get('unavail_log', [])}
risk_rows = []
for em, when in sorted(ext_prev.items()):
    risk_rows.append({'อีเมล': em, 'ชื่อ': name_of(em),
                      'เคยคุมสอบระบบอื่นเมื่อ': ' · '.join(when),
                      'รอบนี้บันทึกวันไม่ว่างแล้วหรือยัง': 'บันทึกแล้ว' if em in blocked_now else '⚠️ ยังไม่ได้บันทึก',
                      'เวรที่ได้รับรอบนี้': sum(1 for d in out['duties'] if d['email'] == em)})
df_extrisk = pd.DataFrame(risk_rows, columns=['อีเมล', 'ชื่อ', 'เคยคุมสอบระบบอื่นเมื่อ',
                                              'รอบนี้บันทึกวันไม่ว่างแล้วหรือยัง', 'เวรที่ได้รับรอบนี้'])

# ── คำขอยกเวร — คนละชั้นกับการจัดร่าง ──────────────────────────────────────
# ยกเวรเกิด "หลัง" ประกาศร่างแล้ว อยู่ชั้นตารางงานจริง (Final_Snapshot)
# ไม่ใช่ชั้น stack ร่าง จึงต้องไม่เอามาจัดร่างใหม่ ไม่งั้นคนที่รู้เวรตัวเองแล้วจะถูกสลับยกแผง
ho_rows = []
for r in inp.get('handovers', []):
    ho_rows.append({'วันที่': r['Exam_Date'], 'เวลา': r.get('Start_Time', ''),
                    'ช่วง': r['Period'], 'ผู้ขอยกเวร': r['From_Name'],
                    'เวรที่ขอยก': r['Duty'], 'เสนอให้รับแทน': r.get('To_Name', ''),
                    'สถานะ': r['Status'], 'ที่มา': r['Source']})
df_hand = pd.DataFrame(ho_rows, columns=['วันที่', 'เวลา', 'ช่วง', 'ผู้ขอยกเวร', 'เวรที่ขอยก',
                                         'เสนอให้รับแทน', 'สถานะ', 'ที่มา'])

df_open = pd.DataFrame({'เรื่องที่ยังค้าง ต้องมีคนตอบ': inp['meta'].get('open_questions', [])})

# ── ความเป็นธรรมเรื่องวันหยุด: วันติดกัน · เสาร์ชนอาทิตย์ · สองสุดสัปดาห์ติด ──
def _wkid(iso):
    d = datetime.date.fromisoformat(iso)
    if d.isoweekday() == 6: return d.isoformat()
    if d.isoweekday() == 7: return (d - datetime.timedelta(days=1)).isoformat()
    return None

_staff = [d for d in out['duties'] if d['role'] in ('คุมสอบ', 'จ่ายข้อสอบ', 'เปิดห้อง')]
_byp = collections.defaultdict(list)
for d in _staff:
    _byp[d['email']].append(d)

fair_rows = []
for e, ds in _byp.items():
    days = sorted({x['date'] for x in ds})
    dd = [datetime.date.fromisoformat(x) for x in days]
    allp = [(dd[i - 1], dd[i]) for i in range(1, len(dd)) if (dd[i] - dd[i - 1]).days == 1]
    ss = [p for p in allp if p[0].isoweekday() == 6 and p[1].isoweekday() == 7]
    wkd = [p for p in allp if p not in ss]
    wks = sorted({_wkid(x) for x in days if _wkid(x)})
    two = sum(1 for i in range(1, len(wks))
              if (datetime.date.fromisoformat(wks[i]) -
                  datetime.date.fromisoformat(wks[i - 1])).days <= 7)
    fair_rows.append({
        'ชื่อ': name_of(e), 'อีเมล': e, 'เวรทั้งหมด': len(ds),
        'วันที่ทำงาน': ', '.join(days),
        'วันธรรมดาติดกัน': len(wkd),
        'เสาร์ชนอาทิตย์': len(ss),
        '⚠️ สองสุดสัปดาห์ติด': two,
        'วันหยุดที่ทำ': sum(1 for x in dd if x.isoweekday() >= 6),
    })
df_fairwk = pd.DataFrame(fair_rows).sort_values(
    ['⚠️ สองสุดสัปดาห์ติด', 'เสาร์ชนอาทิตย์', 'วันธรรมดาติดกัน', 'เวรทั้งหมด'],
    ascending=False)

# ── ไปสอบที่ตึกคณะอื่น: ใครต้องไป และตึกนั้นมีคนจ่ายข้อสอบของตัวเอง ──
# ⚠️ เวร "จ่ายข้อสอบ" ไม่มีเลขห้อง จึงต้องอ่านจากคอลัมน์ Zone เท่านั้น
#    ถ้าเอาคนจ่ายข้อสอบทั้งวันมาแปะรวมกัน จะดูเหมือนทุกคนไปตึกเดียวกัน ซึ่งผิด
HOME_ZONE = 'PS'
away = [a for a in out['allocations'] if str(a.get('zone') or '') not in ('', HOME_ZONE)]
away_zones = {a['zone'] for a in away}

econ = []
for a in sorted(away, key=lambda x: (x['date'], x['start'], x['room'])):
    econ.append({'ประเภท': '🏛 ห้องที่ยืม', 'ตึก': a['zone'],
                 'วันเวลา': a['date'] + ' ' + a['start'] + '-' + a['end'],
                 'ห้อง': a['room'], 'ใคร/อะไร': a['course'] + ' ตอน ' + a['sec'],
                 'รายละเอียด': str(a['students']) + ' คน · ' +
                               ('อาจารย์เจ้าของวิชาอยู่ห้องนี้' if a['hasFaculty'] else 'ไม่มีอาจารย์ในห้อง') +
                               ' · ต้องมีพนักงานคุม ' + str(a['staffNeeded']) + ' คน',
                 'เวรรวมในรอบนี้': ''})
for d in sorted([x for x in out['duties'] if str(x.get('zone') or '') in away_zones],
                key=lambda x: (x['date'], x.get('start', ''), x['role'], x.get('room', ''))):
    econ.append({'ประเภท': '👤 ' + d['role'], 'ตึก': d.get('zone', ''),
                 'วันเวลา': d['date'] + ' ' + d.get('start', ''),
                 'ห้อง': d.get('room') or '— (เดินส่งทั้งตึก)',
                 'ใคร/อะไร': name_of(d['email']),
                 'รายละเอียด': (contacts.get(d['email'], {}) or {}).get('Unit', ''),
                 'เวรรวมในรอบนี้': out['perPersonLoad'].get(d['email'], '')})

# เทียบให้เห็นว่าคนจ่ายข้อสอบของแต่ละตึกในช่วงเดียวกัน เป็นคนละคนจริง
for dt, st_, en_ in sorted({(a['date'], a['start'], a['end']) for a in away}):
    same = [d for d in out['duties'] if d['role'] == 'จ่ายข้อสอบ' and
            d['date'] == dt and d.get('start') == st_]
    for d in same:
        econ.append({'ประเภท': '📦 จ่ายข้อสอบ ช่วงเดียวกัน',
                     'ตึก': d.get('zone') or HOME_ZONE,
                     'วันเวลา': dt + ' ' + st_ + '-' + en_, 'ห้อง': '',
                     'ใคร/อะไร': name_of(d['email']),
                     'รายละเอียด': 'ช่วงนี้ใช้คนจ่ายข้อสอบ ' + str(len(same)) +
                                   ' คน — ตึกละคน เดินข้ามคณะกลางคาบไม่ทัน',
                     'เวรรวมในรอบนี้': out['perPersonLoad'].get(d['email'], '')})
df_econ = pd.DataFrame(econ) if econ else pd.DataFrame(
    [{'ประเภท': 'ไม่มีตอนไหนไปสอบตึกคณะอื่นในรอบนี้'}])

# ── คนคุมสอบที่ยังว่างแต่ละวัน — ใช้ต่อรองวันกับคณะอื่นได้ ──
_elig = [e for e, st in settings.items()
         if str(st.get('Invig_Eligible')).upper() == 'TRUE'
         and str(st.get('Active', 'TRUE')).upper() != 'FALSE']
_busy = collections.defaultdict(set)
for d in _staff:
    _busy[d['date']].add(d['email'])
WDT = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
free_rows = []
for d in sorted({x['Exam_Date'] for x in inp['sections']}):
    wd = datetime.date.fromisoformat(d).isoweekday()
    used = len(_busy[d] & set(_elig))
    free_rows.append({'วันสอบ': d, 'วัน': WDT[wd - 1],
                      'วันหยุด': 'ใช่' if wd >= 6 else '',
                      'คนคุมสอบที่ใช้ไป': used,
                      'ยังว่าง': len(_elig) - used,
                      'ว่างเป็นใครบ้าง': ', '.join(sorted(name_of(e) for e in _elig
                                                          if e not in _busy[d]))[:900]})
df_free = pd.DataFrame(free_rows)

XLSX = 'ผล_optimize_1-2569-FINAL%s.xlsx' % (('_' + SCENARIO) if SCENARIO else '_ปัจจุบัน')
with pd.ExcelWriter(XLSX, engine='openpyxl') as w:
    df_summary.to_excel(w, sheet_name='สรุป', index=False)
    assumptions_note.to_excel(w, sheet_name='สรุป', index=False, startrow=len(df_summary) + 2)
    warn_note.to_excel(w, sheet_name='สรุป', index=False,
                        startrow=len(df_summary) + 2 + len(assumptions_note) + 3)
    personnel_note.to_excel(w, sheet_name='การเปลี่ยนแปลงบุคลากร', index=False)
    df_econ.to_excel(w, sheet_name='ไปสอบตึกคณะอื่น', index=False)
    df_free.to_excel(w, sheet_name='คนว่างรายวัน', index=False)
    df_fairwk.to_excel(w, sheet_name='ความเป็นธรรมวันหยุด', index=False)
    df_adminlog.to_excel(w, sheet_name='บันทึกสิ่งที่ผู้ดูแลกด', index=False)
    df_open.to_excel(w, sheet_name='บันทึกสิ่งที่ผู้ดูแลกด', index=False,
                     startrow=len(df_adminlog) + 3)
    df_hand.to_excel(w, sheet_name='คำขอยกเวร(ไม่เข้า optimize)', index=False)
    df_unavail.to_excel(w, sheet_name='วันไม่ว่าง-เวรระบบอื่น', index=False)
    df_extrisk.to_excel(w, sheet_name='วันไม่ว่าง-เวรระบบอื่น', index=False,
                        startrow=len(df_unavail) + 3)
    df_slotconf.to_excel(w, sheet_name='วันเวลาที่ไม่ตรงกัน', index=False)
    df_extras.to_excel(w, sheet_name='ตอนเพิ่ม-นอกทะเบียน', index=False)
    df_override.to_excel(w, sheet_name='วิชาที่ถูกเพิ่ม(assumption)', index=False)
    df_noschedule.to_excel(w, sheet_name='ตอนที่ยังไม่มีวันสอบ', index=False)
    df_borrowed.to_excel(w, sheet_name='ตอนที่ยืมวันจากพี่น้อง', index=False)
    df_facmerge.to_excel(w, sheet_name='ตอนที่รวมเพราะอาจารย์เดียวกัน', index=False)
    df_rooms.to_excel(w, sheet_name='ห้องสอบ', index=False)
    df_split.to_excel(w, sheet_name='ห้องที่แยกตามสัดส่วน', index=False)
    df_duties.to_excel(w, sheet_name='เวรคุมสอบ', index=False)
    df_load.to_excel(w, sheet_name='ภาระต่อคน', index=False)
    df_consec.to_excel(w, sheet_name='เวรวันติดกัน', index=False)
    df_daily_load.to_excel(w, sheet_name='ความต้องการคนต่อวัน', index=False)
    df_wk_repeat.to_excel(w, sheet_name='เสาร์อาทิตย์ติดกันข้ามสัปดาห์', index=False)
    df_problems.to_excel(w, sheet_name='ปัญหา', index=False)

    label_before = pd.DataFrame({'label': [
        'ก่อน optimize (สต๊อกเดิมของแต่ละคน ก่อนรอบนี้ — เหมือน stack_frequency.csv)']})
    label_before.to_excel(w, sheet_name='สแตครายวันต่อคน', index=False, header=False)
    df_stack_before.to_excel(w, sheet_name='สแตครายวันต่อคน', index=False, startrow=1)
    row_after_label = 1 + len(df_stack_before) + 3
    label_after = pd.DataFrame({'label': [
        'หลัง optimize (สต๊อกเดิม + เวรที่ได้รับในรอบนี้ — ไม่รวมอาจารย์คุมวิชาตนเอง)']})
    label_after.to_excel(w, sheet_name='สแตครายวันต่อคน', index=False, header=False,
                          startrow=row_after_label)
    df_stack_after.to_excel(w, sheet_name='สแตครายวันต่อคน', index=False, startrow=row_after_label + 1)

    # ปรับความกว้างคอลัมน์คร่าว ๆ
    for name, df in [('สรุป', df_summary), ('การเปลี่ยนแปลงบุคลากร', personnel_note),
                      ('วิชาที่ถูกเพิ่ม(assumption)', df_override),
                      ('ตอนที่ยังไม่มีวันสอบ', df_noschedule), ('ตอนที่ยืมวันจากพี่น้อง', df_borrowed),
                      ('ตอนที่รวมเพราะอาจารย์เดียวกัน', df_facmerge),
                      ('ห้องสอบ', df_rooms),
                      ('ห้องที่แยกตามสัดส่วน', df_split),
                      ('เวรคุมสอบ', df_duties), ('ภาระต่อคน', df_load),
                      ('เวรวันติดกัน', df_consec), ('ความต้องการคนต่อวัน', df_daily_load),
                      ('เสาร์อาทิตย์ติดกันข้ามสัปดาห์', df_wk_repeat),
                      ('ปัญหา', df_problems), ('สแตครายวันต่อคน', df_stack_after)]:
        ws = w.sheets[name]
        for i, col in enumerate(df.columns, start=1):
            maxlen = df[col].astype(str).str.len().max()
            maxlen = int(maxlen) if pd.notna(maxlen) else 10
            width = max(12, min(60, maxlen + 4, len(str(col)) + 4))
            ws.column_dimensions[ws.cell(row=1, column=i).column_letter].width = width

print('wrote ' + XLSX)
print(df_summary.to_string(index=False))
