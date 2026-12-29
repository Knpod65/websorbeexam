# -*- coding: utf-8 -*-
"""ตารางสอบ + เวรคุมสอบ รอบกลางภาค 2/2569 เป็นไฟล์ Excel

อ่านจาก web_data_mid.json ชุดเดียวกับหน้าเว็บ จึงไม่มีทางเพี้ยนกันเอง
รันหลัง build_web_mid.py --optimized แล้วเท่านั้น

เทียบกับที่ผู้ดูแลจัดมาเองด้วย ถ้ามีแฟ้มฐานอยู่ (admin_baseline_mid.json)
"""
import json, collections, datetime, io, os
import pandas as pd

web = json.load(io.open('web_data_mid.json', encoding='utf-8'))
# วิชาที่สอบออนไลน์ทั้งวิชา — ไม่อยู่ในผังห้องของผู้ดูแล จึงอ่านจากผล optimizer ตรง ๆ
# (กติกาอยู่ที่ _data/online_courses_2-2569.json · ตัวเลขมาจากทะเบียนของเรา)
_opt = 'opt_output_MID.json'
ONLINE = json.load(io.open(_opt, encoding='utf-8')).get('online_courses', []) \
    if os.path.exists(_opt) else []
BASE = 'admin_baseline_mid.json'
adm = json.load(io.open(BASE, encoding='utf-8')) if os.path.exists(BASE) else None

DAY = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']
MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
       'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
PER = {'P1': 'เช้า', 'P2': 'บ่าย', 'P3': 'เย็น'}
ROLE = {'proctor': 'คุมสอบ', 'dist': 'จ่ายข้อสอบ', 'opener': 'เปิดห้อง'}
ROOM = {'AUD50': 'ห้องประชุมใหญ่ อาคาร 50 ปีฯ'}
def dtext(iso):
    d = datetime.date.fromisoformat(iso)
    return '%s %d %s %d' % (DAY[d.weekday()], d.day, MON[d.month - 1], d.year + 543)
def rm(c): return ROOM.get(c, c or '')
def period_of(time):
    """ช่วงตัดสินจาก "เวลาเริ่มสอบ" อย่างเดียว เหมือนกติกาในระบบ (periodOfStart_)
    09:00-12:00 และ 10:00-12:00 จึงเป็นเช้า · 12:00-14:00 เป็นบ่าย"""
    t = str(time or '').split('-')[0].strip()[:5]
    if len(t) != 5:
        return ''
    return 'P1' if t < '12:00' else ('P2' if t < '15:30' else 'P3')
nm = {p['id']: p['name'] for p in web['people']}
duties = web['duties']

# ── 1. ตารางสอบรายห้อง ──
# ช่อง placed มีเฉพาะตอนที่ผู้ดูแลเป็นคนวางห้องให้ที่นั่ง on-site เอง
ONSITE_PLACED = any((oc.get('onsite') or {}).get('placed') for oc in (ONLINE or []))
rows = []
for k, cards in sorted(web['rooms'].items()):
    date, time, room = k.split('|')
    # ตอนที่สอบออนไลน์ออกเป็นแถวของตัวเองด้านล่าง (ข้อ 1ข) ไม่ให้ผ่านทางนี้
    # ไม่งั้นจะได้สองแถวต่อหนึ่งตอน
    if any(c.get('online') for c in cards):
        continue
    # ⚠️ ที่นั่ง on-site ข้ามได้ "ก็ต่อเมื่อ" ด้านล่างจะเติมกลับให้จริง
    #    โหมดจัดห้องใหม่ ตัวจัดร่างเป็นคนวางห้องให้ ช่อง placed จึงว่าง
    #    ถ้าข้ามทิ้งไปเฉย ๆ แถว on-site จะหายจากตารางไปทั้งแถว
    if ONSITE_PLACED and cards and all(c.get('selfRun') for c in cards):
        continue
    here = [d for d in duties if d['date'] == date and d['time'] == time and d['room'] == room]
    slot = [d for d in duties if d['date'] == date and d['time'] == time]
    # ที่นั่ง on-site: คณะกันห้องให้เฉย ๆ ไม่ได้ส่งคนคุมหรือคนจ่ายข้อสอบไป
    # คนจ่ายข้อสอบของช่วงนั้นมีอยู่จริง แต่ไม่ได้เดินข้อสอบมาที่ห้องนี้
    # ถ้าปล่อยให้ชื่อเขาขึ้นในแถวนี้ จะอ่านเหมือนคณะส่งคนมาดูแลห้องนี้ด้วย
    SELF_RUN = bool(cards) and all(c.get('selfRun') for c in cards)
    # ตอนที่ขอใช้ห้องอย่างเดียว — ใบนี้ต้องพูดตรงกับหน้าเผยแพร่
    # นำข้อสอบมาเอง = คนจ่ายข้อสอบของช่วงนั้นไม่ได้เดินมาห้องนี้
    GUEST = bool(cards) and all(c.get('guest') for c in cards)
    OWNP = GUEST and all(c.get('ownPapers') for c in cards)
    # ตอนที่ขอใช้ห้อง แต่ผู้ดูแลให้คณะจัดกรรมการให้ — เข้าใบคำสั่งและใบเบิกตามปกติ
    OURS = GUEST and all(c.get('ourStaff') for c in cards)
    # ธงอาจารย์ยืนพื้นเป็นของห้อง ไม่ใช่ของตอน — ตอนที่แยกห้องมีอาจารย์ได้ห้องเดียว
    FACBASE = OURS and any(c.get('facultyBase') for c in cards)
    FACPEND = OURS and any(c.get('facultyPending') for c in cards)
    teach = sorted({c['teacher'] for c in cards if c.get('facultyHere') and c['teacher']})
    away = sorted({'%s (ไปคุมที่ %s)' % (c['teacher'], c['facultyRoom'])
                   for c in cards if c['teacher'] and c.get('facultyRoom')})
    rows.append({
        'วันที่': date, 'วัน': dtext(date), 'เวลา': time,
        'ช่วง': PER.get(period_of(time), ''),
        'ห้องสอบ': rm(room),
        'กระบวนวิชา': ', '.join(sorted({c['code'] for c in cards})),
        'ตอน': ', '.join(str(c['sec']) for c in cards),
        'ชื่อวิชา': ' + '.join(sorted({c['name'] for c in cards if c['name']})),
        'นศ.': sum(c['n'] or 0 for c in cards),
        'พนักงานที่ต้องการ': sum(c['need'] or 0 for c in cards),
        'อาจารย์ประจำวิชา': ', '.join(teach),
        'อาจารย์ที่ไม่ได้อยู่ห้องนี้': ', '.join(away),
        'กรรมการคุมสอบ': ', '.join(sorted(nm[d['pid']] for d in here if d['role'] == 'proctor')),
        'ผู้จ่ายข้อสอบมาช่วยคุม': ', '.join(sorted({c['distHelp'] for c in cards if c.get('distHelp')})),
        'ผู้จ่ายข้อสอบ': ('' if (SELF_RUN or OWNP) else
                        ', '.join(sorted({nm[d['pid']] for d in slot if d['role'] == 'dist'}))),
        'ผู้เปิดห้อง': ', '.join(sorted({nm[d['pid']] for d in duties
                                       if d['date'] == date and d['role'] == 'opener'})),
        'หมายเหตุ': ('คณะกันห้องให้ ไม่จัดคนคุมและคนจ่ายข้อสอบ อาจารย์ดูแลเอง' if SELF_RUN
                    else ((('ขอใช้ห้อง คณะจัดกรรมการให้ อาจารย์ประจำวิชายืนพื้นด้วยหนึ่งคน'
                            if FACBASE else 'ขอใช้ห้อง คณะจัดกรรมการให้เต็มโควตา')
                           if OURS else 'ขอใช้ห้องอย่างเดียว ไม่เข้าใบคำสั่งและใบเบิก')
                          + (' · นำข้อสอบมาเอง' if OWNP else '')
                          + (' · ยังไม่ได้ชื่ออาจารย์ประจำวิชา' if FACPEND else '')
                          + (' · อาจารย์ประจำวิชาคุมเอง'
                             if not OURS and all(c.get('facultyHere') for c in cards)
                             else '')) if GUEST
                    else ' · '.join(sorted({c['merged'] for c in cards if c.get('merged')}))),
    })
# ── 1ข. วิชาที่สอบออนไลน์ทั้งวิชา — แถวละตอน ──
#
# ต่างจากห้องสอบปกติตรงที่ "ห้อง" ไม่ใช่ห้องจริง จึงยุบรวมเป็นแถวเดียวไม่ได้
# ตารางต้องอ่านได้ว่าตอนไหนเป็นของอาจารย์คนไหน และใครไปช่วยคุมให้ใคร
#   • ตอนออนไลน์: ไม่มีคนคุม ไม่มีคนจ่ายข้อสอบ ไม่มีคนเปิดห้อง
#   • ผู้ช่วยคุมขึ้นชื่อในตาราง แต่ไม่ใช่ใบเวร จึงไม่อยู่ในชีตเวรรายคน
#   • แถว on-site จองห้องจริง แต่ยังไม่ขอคนคุมและคนจ่ายข้อสอบ
online_rows = []
for oc in ONLINE:
    date, time = oc['date'], oc['start'] + '-' + oc['end']
    per = PER.get(oc['period'] if oc.get('period') else period_of(time), '')
    for x in oc['sections']:
        online_rows.append({
            'วันที่': date, 'วัน': dtext(date), 'เวลา': time, 'ช่วง': per,
            'ห้องสอบ': oc.get('room_label', 'online'),
            'กระบวนวิชา': oc['code'], 'ตอน': x['sec'], 'ชื่อวิชา': x['title'],
            'นศ.': x['students'], 'พนักงานที่ต้องการ': 0,
            'อาจารย์ประจำวิชา': x['lecturer'], 'อาจารย์ที่ไม่ได้อยู่ห้องนี้': '',
            'กรรมการคุมสอบ': x['helper'] or '',
            'ผู้จ่ายข้อสอบมาช่วยคุม': '', 'ผู้จ่ายข้อสอบ': '', 'ผู้เปิดห้อง': '',
            'หมายเหตุ': 'สอบออนไลน์ อาจารย์คุมเอง'
                        + (' · %s ไปช่วยคุม (ไม่นับเป็นเวร)' % x['helper'] if x['helper'] else ''),
        })
    o = oc.get('onsite')
    # ที่นั่ง on-site อาจกินหลายห้องถ้าไม่มีห้องเดียวที่รับไหว — แถวละห้อง
    for o_ in (o.get('placed') or []) if o else []:
        online_rows.append({
            'วันที่': date, 'วัน': dtext(date), 'เวลา': time, 'ช่วง': per,
            'ห้องสอบ': rm(o_['room']),
            'กระบวนวิชา': oc['code'], 'ตอน': o['sec'],
            'ชื่อวิชา': (oc['sections'][0]['title'] if oc['sections'] else '') + ' (ที่นั่ง on-site)',
            'นศ.': o_['students'], 'พนักงานที่ต้องการ': 0,
            'อาจารย์ประจำวิชา': '', 'อาจารย์ที่ไม่ได้อยู่ห้องนี้': '',
            'กรรมการคุมสอบ': '', 'ผู้จ่ายข้อสอบมาช่วยคุม': '', 'ผู้จ่ายข้อสอบ': '',
            'ผู้เปิดห้อง': ', '.join(sorted({nm[d['pid']] for d in duties
                                            if d['date'] == date and d['role'] == 'opener'})),
            'หมายเหตุ': 'คณะกันห้องให้ ไม่จัดคนคุมและคนจ่ายข้อสอบ อาจารย์ดูแลเอง'
                        + (' · แยก %s' % ' + '.join(x['room'] for x in o['placed'])
                           if len(o.get('placed') or []) > 1 else ''),
        })

df_rooms = pd.DataFrame(rows + online_rows).sort_values(['วันที่', 'เวลา', 'ห้องสอบ', 'ตอน'])

# ── 2. เวรรายคน ──
rows = []
for d in sorted(duties, key=lambda x: (nm[x['pid']], x['date'], x['time'])):
    rows.append({
        'ชื่อ': nm[d['pid']], 'วันที่': d['date'], 'วัน': dtext(d['date']),
        'เวลา': d['time'], 'ช่วง': PER.get(period_of(d['time']) or d['p'], ''),
        'หน้าที่': ROLE.get(d['role'], d['role']), 'ห้องสอบ': rm(d.get('room')),
        'กระบวนวิชา': d.get('course', ''), 'ตอน': d.get('sec', ''),
        'นับเป็นเวร': d.get('count', 1),
    })
df_duties = pd.DataFrame(rows)

# ── 3. ภาระเวรต่อคน ──
rows = []
for p in sorted(web['people'], key=lambda x: (-x['roundTotal'], x['name'])):
    mine = [d for d in duties if d['pid'] == p['id']]
    days = sorted({d['date'] for d in mine})
    we = [x for x in days if datetime.date.fromisoformat(x).isoweekday() >= 6]
    consec = sum(1 for i in range(1, len(days))
                 if (datetime.date.fromisoformat(days[i])
                     - datetime.date.fromisoformat(days[i - 1])).days == 1)
    byper = collections.Counter(PER.get(period_of(d['time']) or d['p'], '') for d in mine)
    rows.append({
        'ชื่อ': p['name'],
        'สแตครวมก่อนรอบนี้': p['stackBefore'], 'เวรรอบนี้': p['roundTotal'],
        'สแตครวมหลังรอบนี้': p['stackAfter'],
        'คุมสอบ': p['roundProctor'], 'จ่ายข้อสอบ': p['roundDist'], 'เปิดห้อง': p['roundOpener'],
        'เช้า': byper.get('เช้า', 0), 'บ่าย': byper.get('บ่าย', 0), 'เย็น': byper.get('เย็น', 0),
        'จำนวนวัน': len(days), 'เสาร์-อาทิตย์': len(we), 'วันติดกัน': consec,
        'สแตคจ่ายข้อสอบก่อน': p.get('distBefore'), 'สแตคจ่ายข้อสอบหลัง': p.get('distAfter'),
        'คนใหม่': 'ใช่' if p.get('isNew') else '',
    })
df_load = pd.DataFrame(rows)

# ── 4. สแตคสะสมรายช่อง (วัน × ช่วงเวลา) ──
rows = []
for p in sorted(web['people'], key=lambda x: x['name']):
    r = {'ชื่อ': p['name']}
    for i, col in enumerate(web['stackCols']):
        r['ก่อน ' + col] = p['before'][i]
        r['รอบนี้ ' + col] = p['after'][i]
    r['รวมก่อน'] = sum(p['before']); r['รวมรอบนี้'] = sum(p['after'])
    rows.append(r)
df_stack = pd.DataFrame(rows)

# ── 5. วันที่แจ้งไม่ว่าง ──
df_un = pd.DataFrame([{'ชื่อ': nm[u['pid']], 'วันที่': u['date'],
                       'วัน': dtext(u['date']), 'เหตุผล': u['reason']}
                      for u in web['unavail']]).sort_values(['ชื่อ', 'วันที่'])

# ── 6. เวรสอบภาษาอังกฤษพื้นฐาน 2/2569 (ของอีกหน่วยงาน ไม่นับเป็นเวรรอบนี้) ──
clash = {(c['name'], c['date']) for c in web.get('engClash', [])}
df_eng = pd.DataFrame([{
    'วันที่': e['date'], 'วัน': dtext(e['date']), 'เวลา': e['time'],
    'ช่วง': PER.get(period_of(e['time']) or e['p'], ''), 'กระบวนวิชา': e['code'], 'ชื่อ': nm[e['pid']],
    'ชนกับเวรรอบนี้': 'ชน' if (nm[e['pid']], e['date']) in clash else '',
} for e in web.get('engDuties', [])]).sort_values(['วันที่', 'เวลา', 'ชื่อ'])

sheets = [('ตารางสอบรายห้อง', df_rooms), ('เวรรายคน', df_duties),
          ('ภาระเวรต่อคน', df_load), ('สแตคสะสมรายช่อง', df_stack),
          ('วันที่แจ้งไม่ว่าง', df_un), ('เวรสอบภาษาอังกฤษ', df_eng)]

# ── 7. ที่ต่างจากที่ผู้ดูแลจัดมา ──
if adm:
    an = {p['id']: p['name'] for p in adm['people']}
    A = collections.defaultdict(set); B = collections.defaultdict(set)
    for d in adm['duties']: A[(d['date'], d['time'], d['role'], d.get('room') or '')].add(an[d['pid']])
    for d in duties:        B[(d['date'], d['time'], d['role'], d.get('room') or '')].add(nm[d['pid']])
    rows = []
    for k in sorted(set(A) | set(B)):
        if A[k] == B[k]: continue
        rows.append({'วันที่': k[0], 'วัน': dtext(k[0]), 'เวลา': k[1],
                     'หน้าที่': ROLE.get(k[2], k[2]), 'ห้องสอบ': rm(k[3]),
                     'ผู้ดูแลจัดไว้': ', '.join(sorted(A[k])) or '— ไม่มี —',
                     'จัดใหม่': ', '.join(sorted(B[k])) or '— ไม่มี —'})
    sheets.append(('ที่ต่างจากผู้ดูแลจัด', pd.DataFrame(rows)))
    ac = collections.Counter(an[d['pid']] for d in adm['duties'])
    nc = collections.Counter(nm[d['pid']] for d in duties)
    sb = {p['name']: p['stackBefore'] for p in web['people']}
    sheets.append(('เทียบภาระรายคน', pd.DataFrame(
        [{'ชื่อ': n, 'สแตครวมก่อน': sb[n], 'ผู้ดูแลจัดไว้': ac[n], 'จัดใหม่': nc[n],
          'เปลี่ยน': nc[n] - ac[n]} for n in sorted(sb, key=lambda x: (-sb[x], x))])))

XLSX = 'ตารางสอบและเวรคุมสอบ_กลางภาค2-2569.xlsx'
with pd.ExcelWriter(XLSX, engine='openpyxl') as w:
    for title, df in sheets:
        df.to_excel(w, sheet_name=title, index=False)
    for ws in w.book.worksheets:
        ws.freeze_panes = 'B2'
        for col in ws.columns:
            width = max((len(str(c.value)) for c in col if c.value is not None), default=8)
            ws.column_dimensions[col[0].column_letter].width = min(44, max(9, width + 2))
print('%s · ชีต %d · ห้อง %d · เวร %d · คน %d'
      % (XLSX, len(sheets), len(df_rooms), len(df_duties), len(df_load)))
