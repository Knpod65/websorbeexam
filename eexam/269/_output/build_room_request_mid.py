# -*- coding: utf-8 -*-
"""ใบขอใช้สถานที่จัดสอบ รอบกลางภาค 2/2569 — สรุปรายวันว่าใช้ห้องอะไรบ้าง

อ่าน web_data_mid.json ชุดเดียวกับหน้าเว็บและตารางสอบ จึงไม่มีทางเพี้ยนกันเอง
รันหลัง build_web_mid.py --optimized แล้วเท่านั้น

หนึ่งแถวคือ หนึ่งตอน ในหนึ่งห้อง ในหนึ่งช่วงเวลา
ตอนที่สอบออนไลน์ไม่อยู่ในใบนี้ เพราะไม่ได้ใช้สถานที่
เวรคุมสอบไม่อยู่ในใบนี้เช่นกัน ใบนี้ขอห้อง ไม่ได้ขอคน
"""
import json, io, datetime, collections
import pandas as pd

web = json.load(io.open('web_data_mid.json', encoding='utf-8'))

DAY = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']
MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
       'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
# ห้องที่มีชื่อเรียกจริงของตัวเอง — ใบขอสถานที่ต้องเรียกชื่อที่ฝ่ายอาคารรู้จัก
ROOM = dict((k, v['th']) for k, v in (web.get('roomNames') or {}).items())

def dtext(iso):
    d = datetime.date.fromisoformat(iso)
    return '%s %d %s %d' % (DAY[d.weekday()], d.day, MON[d.month - 1], d.year + 543)

def rm(c):
    return ROOM.get(c, c or '')

COLS = ['ความประสงค์', 'ห้อง', 'จำนวน นศ.', 'วัน', 'เวลาเริ่ม', 'เวลาสิ้นสุด']

rows = []
for key, secs in web['rooms'].items():
    date, time, room = key.split('|')
    if room.startswith('online'):
        continue                      # สอบออนไลน์ ไม่ได้ใช้สถานที่
    start, _, end = time.partition('-')
    for s in secs:
        if s.get('online'):
            continue
        teacher = (s.get('teacher') or '').strip() or '(ยังไม่ระบุ)'
        want = ('มีความประสงค์เพื่อใช้สถานที่เพื่อจัดการสอบกลางภาค '
                'วิชา %s ตอน %s ของ อ.%s' % (s['code'], s['sec'], teacher))
        rows.append({'ความประสงค์': want,
                     'ห้อง': rm(room),
                     'จำนวน นศ.': s.get('n'),
                     'วัน': dtext(date),
                     'เวลาเริ่ม': start.strip(),
                     'เวลาสิ้นสุด': end.strip(),
                     '_d': date, '_t': start.strip(), '_r': room})

rows.sort(key=lambda x: (x['_d'], x['_t'], x['_r'], x['ความประสงค์']))
days = sorted(set(r['_d'] for r in rows))

with pd.ExcelWriter('ขอใช้สถานที่จัดสอบ_กลางภาค_2-2569.xlsx', engine='openpyxl') as xw:
    def sheet(name, data):
        pd.DataFrame(data, columns=COLS).to_excel(xw, sheet_name=name, index=False)
        ws = xw.sheets[name]
        for col, width in zip('ABCDEF', (86, 26, 11, 20, 11, 13)):
            ws.column_dimensions[col].width = width
        ws.freeze_panes = 'A2'
        for r in ws.iter_rows(min_row=1, max_row=ws.max_row, max_col=6):
            for c in r:
                c.alignment = __import__('openpyxl').styles.Alignment(
                    wrap_text=(c.column == 1), vertical='center',
                    horizontal='center' if c.column in (3, 5, 6) else 'left')
        for c in ws[1]:
            c.font = __import__('openpyxl').styles.Font(bold=True)
        return ws

    sheet('รวมทุกวัน', rows)
    for d in days:
        dd = datetime.date.fromisoformat(d)
        sheet('%d %s' % (dd.day, MON[dd.month - 1]), [r for r in rows if r['_d'] == d])

    # กลุ่มวิชาภาษาอังกฤษ — ไม่ใช่ใบขอของเรา แต่กินห้องของเราในวันเดียวกัน
    # จำนวนนักศึกษาของเขา อ่านจากตารางสอบที่กลุ่มวิชาภาษาอังกฤษส่งมา
    # ตอน 803 เป็นภาคพิเศษ อยู่ในตารางแนบคำสั่งที่ 633/2569 คนละแผ่นกับตอนปกติ
    ENG_N = {('001102', '015'): 42, ('001102', '034'): 42, ('001102', '043'): 40,
             ('001102', '071'): 39, ('001102', '087'): 41, ('001102', '120'): 41,
             ('001102', '803'): 38,
             ('001201', '026'): 40, ('001201', '059'): 28, ('001201', '065'): 39,
             ('001201', '095'): 42, ('001201', '125'): 42, ('001201', '146'): 41,
             ('001201', '151'): 42, ('001201', '173'): 30, ('001201', '178'): 41}
    # ห้องเดียวกันอาจมาจากคำสั่งคนละฉบับ (ตอนปกติ 634 · ภาคพิเศษ 633) — อ้างให้ครบทั้งสอง
    ORD = collections.defaultdict(set)
    for x in web.get('engDuties', []):
        ORD[(x['date'], x['time'], x.get('room') or '', x['code'])].add(x.get('order') or '')
    eng = []
    for x in web.get('engDuties', []):
        start, _, end = x['time'].partition('-')
        n = sum(ENG_N.get(tuple(s.split('/')), 0) for s in x['secs']) or None
        eng.append({'ความประสงค์': 'คณะมนุษยศาสตร์ใช้สถานที่ จัดสอบวิชา %s ตอน %s '
                                   '(ตามคำสั่งที่ %s)'
                                   % (x['code'], ', '.join(s.split('/')[1] for s in x['secs']),
                                      ' และ '.join(sorted(o for o in ORD[(x['date'], x['time'],
                                                   x.get('room') or '', x['code'])] if o))),
                    'ห้อง': rm(x.get('room')),
                    'จำนวน นศ.': n,
                    'วัน': dtext(x['date']),
                    'เวลาเริ่ม': start.strip(), 'เวลาสิ้นสุด': end.strip(),
                    '_k': (x['date'], start, x.get('room') or '', x['code'])})
    seen, uniq = set(), []
    for e in sorted(eng, key=lambda x: x['_k']):
        if e['_k'] in seen:
            continue                  # หลายคนคุมห้องเดียวกัน แต่ห้องเดียว
        seen.add(e['_k'])
        uniq.append(e)
    if uniq:
        sheet('ภาษาอังกฤษ (ของเขา)', uniq)

print('ใบขอใช้สถานที่ · %d แถว · %d วัน · %d ห้อง-ช่วง'
      % (len(rows), len(days), len(set((r['_d'], r['_t'], r['_r']) for r in rows))))
print('นักศึกษารวม %d คน · แผ่นภาษาอังกฤษ %d แถว'
      % (sum(r['จำนวน นศ.'] or 0 for r in rows), len(uniq)))
