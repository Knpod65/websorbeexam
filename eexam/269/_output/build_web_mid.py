# -*- coding: utf-8 -*-
"""หน้าเว็บ "เวรคุมสอบของฉัน" รอบกลางภาค 2/2569 — สร้างจากไฟล์สรุปที่ผู้ดูแลส่งมา

ใช้หน้าเดิมของรอบ 1/2569 เป็นแม่แบบ เปลี่ยนแค่ข้อมูล
รอบนี้ยังไม่มีการยกเวร ไม่มีตอนที่เพิ่มหลังประกาศ และไม่มีตารางของหน่วยงานอื่น
ช่องเหล่านั้นจึงว่าง หน้าเว็บซ่อนส่วนที่ไม่มีข้อมูลเอง

⚠️ ไฟล์สรุปมีสแตคสะสมเป็น "ยอดรวมต่อคน" เท่านั้น ไม่มีรายละเอียดรายวัน–ช่วง
   สแตคสะสมรายช่องมาจาก _data/stack_all_rounds.xlsx ชีต "รวมทุกรอบ" ของผู้ดูแล
   ตรวจทุกคนว่าผลรวม 21 ช่องเท่ากับคอลัมน์รวม และเท่ากับสแตครวมก่อนในหน้าภาระรายคน

ถ้าแฟ้มสรุปไม่อยู่ในเครื่อง โหมด --optimized ยังทำงานได้ โดยอ่านผังห้องและวันเวลา
จาก opt_output_MID.json ตรง ๆ และอ่านทะเบียนคนจากสแน็ปช็อต admin_snapshot_mid.json
ซึ่งสคริปต์นี้เขียนทับให้เองทุกครั้งที่ยังอ่านแฟ้มจริงได้ — ดูหัวข้อ "แฟ้มของผู้ดูแลหายไป"
"""
import openpyxl, json, collections, datetime, re, csv, io, os, sys

# สองรอบการสร้าง:
#   รอบแรก  python3 build_web_mid.py            → หน้าเว็บตามที่ผู้ดูแลจัดเอง + เขียน mid_room_plan.json
#   รอบสอง  python3 build_web_mid.py --optimized → หน้าเว็บจากผลของ optimizer (opt_output_MID.json)
# ต้องรันรอบแรกก่อนเสมอ เพราะ optimizer ใช้ผังห้องจากรอบแรก
# แล้วรัน inject_web_data_mid.py ต่อ เพื่อวางข้อมูลลงในบรรทัด const DATA ของหน้าเว็บ
OPTIMIZED = '--optimized' in sys.argv

SRC = '/Users/kinompungpound/Downloads/สรุปตารางเวรคุมสอบกลางภาค_2-69_รวม_v3.xlsx'
ROUND = '2/2569-MID'   # ข้อมูลจากแฟ้มสรุป v3 (มีสถานะคนใหม่ สแตคจ่ายข้อสอบ และสถิติรวม)
# ── ร่างที่ล็อกแล้ว + ชั้นแลกเวร ──
# หลังล็อกร่าง ตารางจริงอยู่ใน opt_output_MID.final.json (ร่างที่ล็อก + ใบยกเวร)
# หน้าเว็บต้องขึ้นชื่อคนที่ทำเวรจริง ส่วนสแตคยังเป็นของเจ้าของเดิมตาม locked_mid.json
# ซึ่งไม่ขยับตามการแลก — ตัวเลขสแตคในหน้านี้จึงอ่านจากทะเบียนคนเหมือนเดิม
OPT_OUT = ('opt_output_MID.final.json'
           if os.path.exists('opt_output_MID.final.json') else 'opt_output_MID.json')

SNAP_SRC = 'admin_snapshot_mid.json'
HAVE_SRC = os.path.exists(SRC)

# ── แฟ้มของผู้ดูแลหายไป ──
# สิ่งที่ต้องใช้จากแฟ้มนั้นมีสามอย่าง: ทะเบียนคน (ชื่อ · สแตคก่อน · คนใหม่ · กลุ่มจ่ายข้อสอบ)
# หน้าสมมติฐาน และบันทึกการรวมห้อง ทั้งสามอย่างไม่เปลี่ยนตามการจัดร่าง จึงเก็บสแน็ปช็อตไว้
# ส่วนผังห้อง วันเวลา และใครได้เวรไหน อ่านจาก opt_output_MID.json ได้ครบอยู่แล้ว
#
# ⚠️ โหมดแรก (ไม่ใส่ --optimized) ยังต้องใช้แฟ้มจริงเสมอ เพราะโหมดนั้นคือการอ่าน
#    "ผังที่ผู้ดูแลจัดมาเอง" เพื่อส่งให้ตัวจัดร่าง ไม่มีอะไรในเครื่องแทนผังนั้นได้
#    ถ้ายอมให้รันต่อ มันจะเขียน mid_room_plan.json เปล่า ๆ ทับของเดิมเงียบ ๆ
if HAVE_SRC:
    wb = openpyxl.load_workbook(SRC, data_only=True)

    def rows(t):
        ws = wb[t]; it = ws.iter_rows(values_only=True)
        head = [str(x).strip() if x is not None else '' for x in next(it)]
        return [dict(zip(head, r)) for r in it if any(x is not None for x in r)]

    place   = rows('จัดห้อง (ตามตอน)')
    proctor = rows('ผู้คุมสอบ (ตามห้อง)')
    dist    = rows('จ่ายข้อสอบ')
    opener  = rows('เปิดห้อง')
    load    = rows('ภาระรายคน')
    notes   = [c[0].value for c in wb['สมมติฐานและการตรวจ'].iter_rows() if c[0].value]
    snap_merged = None
else:
    if not OPTIMIZED:
        raise SystemExit(
            'ไม่พบแฟ้มสรุปของผู้ดูแล: %s\n'
            'โหมดแรกอ่านผังห้องที่ผู้ดูแลจัดมาเอง จึงต้องมีแฟ้มนั้น ไม่มีอะไรแทนได้\n'
            'ถ้าจะสร้างหน้าเว็บจากผลการจัดร่างที่มีอยู่แล้ว ใส่ --optimized' % SRC)
    if not os.path.exists(SNAP_SRC):
        raise SystemExit('ไม่พบทั้งแฟ้มสรุปของผู้ดูแลและสแน็ปช็อต %s — '
                         'สร้างสแน็ปช็อตด้วย seed_admin_snapshot_mid.py ก่อน' % SNAP_SRC)
    _snap = json.load(io.open(SNAP_SRC, encoding='utf-8'))
    if _snap.get('round') != ROUND:
        raise SystemExit('สแน็ปช็อตเป็นของรอบ %s ไม่ใช่ %s' % (_snap.get('round'), ROUND))
    _out0 = json.load(io.open(OPT_OUT, encoding='utf-8'))
    if not (_out0.get('meta') or {}).get('replanned_rooms'):
        raise SystemExit(
            'ไม่พบแฟ้มสรุปของผู้ดูแล และผลการจัดร่างที่มีอยู่ยังเป็นผังห้องของผู้ดูแล\n'
            'โหมดนั้นต้องเทียบการ์ดทีละห้องกับแฟ้มจริง จึงขาดแฟ้มไม่ได้\n'
            'ทางออก: จัดห้องใหม่ด้วย --replan-rooms หรือหาแฟ้มสรุปกลับมา')
    # ผังห้องและวันเวลาสร้างจากผลการจัดร่าง ให้มีคอลัมน์เท่าที่โค้ดข้างล่างใช้จริง
    # อาคารมาจากทะเบียนห้อง ไม่ใช่จากแฟ้มสรุป (ทะเบียนเป็นแหล่งเดียวกับที่ตัวจัดร่างใช้)
    _BLDG0 = {r['Room_Code']: (r.get('Building') or '')
              for r in csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig'))}
    # ช่วงตัดสินจากเวลาเริ่มสอบอย่างเดียว ตามกติกาเดิมของรอบนี้
    # แถวที่นั่ง on-site ของวิชาออนไลน์ไม่มีช่อง period ติดมา จึงคิดเองจากเวลาเริ่ม
    def _per(a):
        return a.get('period') or ('P1' if a['start'] < '12:00'
                                   else 'P2' if a['start'] < '15:30' else 'P3')
    place = [{'วันที่': a['date'], 'เวลา': a['start'] + '-' + a['end'],
              'ช่วง': _per(a), 'ห้อง': a['room'],
              'อาคาร': _BLDG0.get(a['room'], ''),
              'รหัสวิชา': a['course'], 'ตอน': a['sec'],
              'นศ.ในห้อง': a.get('students') or 0, '% ใช้ที่นั่ง': 0}
             for a in _out0['allocations']]
    # เวรทุกใบถูกสร้างใหม่จากผลการจัดร่างในบล็อก --optimized อยู่แล้ว
    # สามชีตนี้จึงไม่ต้องมี ปล่อยว่างไว้ ลูปที่วนมันกลายเป็นไม่ทำอะไร
    proctor, dist, opener = [], [], []
    load = _snap['load']
    notes = _snap['notes']
    snap_merged = _snap['merged_notes']
    print('⚠️ ไม่มีแฟ้มสรุปของผู้ดูแล — ใช้ทะเบียนคนจาก %s และผังห้องจาก opt_output_MID.json'
          % SNAP_SRC)

STACK_IDX = [1, 2, 3, 4, 5, 6, 7]                 # จันทร์→อาทิตย์
def cell(date, period):
    wd = datetime.date.fromisoformat(date).isoweekday()
    return (wd - 1) * 3 + int(str(period)[1]) - 1

# ── คน ──
# แถวท้ายแฟ้มเป็นสถิติรวม ไม่ใช่คน — แยกออกมาเก็บไว้ต่างหาก
STATS_ROWS = ('เวรรอบนี้', 'สแตครวมก่อน', 'สแตครวมหลัง', 'สแตคจ่ายก่อน', 'สแตคจ่ายหลัง')
def num(x):
    try: return float(re.sub(r'[^0-9.\-]', '', str(x)))
    except Exception: return None
teamStats, persons = {}, []
for r in load:
    n = str(r['ชื่อ'] or '').strip()
    if not n: continue
    if n.startswith(STATS_ROWS):
        teamStats[n] = {'min': num(r['รวมเวรรอบนี้']), 'max': num(r['สแตครวมก่อน']),
                        'median': num(r['สแตครวมหลัง']), 'mean': num(r['เพิ่ม']),
                        'sd': num(r['สแตคจ่ายข้อสอบก่อน (3 รอบ)'])}
    else: persons.append(r)
load = persons

pid, people = {}, []
for i, r in enumerate(load):
    name = str(r['ชื่อ']).strip()
    pid[name] = 'p%d' % i
    people.append({'id': pid[name], 'name': name, 'kind': 'staff',
                   'canProctor': (r['คุมสอบ'] or 0) > 0 or name != 'ชนะชล',
                   'inDistPool': r['สแตคจ่ายข้อสอบก่อน (3 รอบ)'] is not None
                                 or (r['จ่ายข้อสอบ'] or 0) > 0,
                   'before': [0] * 21, 'after': [0] * 21,
                   'isNew': str(r['สถานะ'] or '').strip() == 'คนใหม่',
                   'stackBefore': r['สแตครวมก่อน'], 'stackAfter': r['สแตครวมหลัง'],
                   'distBefore': r['สแตคจ่ายข้อสอบก่อน (3 รอบ)'],
                   'distAfter': r['สแตคจ่ายข้อสอบหลัง'],
                   'roundProctor': r['คุมสอบ'] or 0, 'roundDist': r['จ่ายข้อสอบ'] or 0,
                   'roundOpener': r['เปิดห้อง'] or 0, 'roundTotal': r['รวมเวรรอบนี้'] or 0})
byname = {p['name']: p for p in people}

# ── สถิติรวมของทีม ──
# ⚠️ แถวสรุปท้ายแฟ้ม Downloads เป็นตัวเลขที่พิมพ์ไว้ตอนทำแฟ้ม ไม่เดินตามผล
#    optimize รอบล่าสุด เคยค้างมาแล้ว: หน้าเว็บขึ้น "สแตครวมหลัง 7–21 ค่ากลาง 15"
#    ซึ่งเป็นของผังเก่า ส่วนกราฟจุดด้านล่างคิดจากคนจริงได้ 8–21 ค่ากลาง 14
#    จึงโชว์ค่ากลางคนละตัวในหน้าเดียวกัน
#    กติกา: คิดจาก people ทุกครั้ง ทับค่าที่อ่านมาจากแฟ้มให้หมด
#    (คงชื่อแถวเดิมไว้ เพราะหน้าเว็บหาด้วย startsWith)
def _stat(vals):
    v = sorted(x for x in vals if x is not None)
    if not v: return None
    n = len(v)
    med = v[n // 2] if n % 2 else (v[n // 2 - 1] + v[n // 2]) / 2
    mean = sum(v) / n
    sd = (sum((x - mean) ** 2 for x in v) / n) ** 0.5
    return {'min': float(v[0]), 'max': float(v[-1]), 'median': float(med),
            'mean': round(mean, 2), 'sd': round(sd, 2), 'n': n}

_FIELD = {'เวรรอบนี้': 'roundTotal', 'สแตครวมก่อน': 'stackBefore',
          'สแตครวมหลัง': 'stackAfter', 'สแตคจ่ายก่อน': 'distBefore',
          'สแตคจ่ายหลัง': 'distAfter'}
def refresh_team_stats():
    """เรียกท้ายสุดเท่านั้น — เส้นทาง --optimized เขียนทับ stackAfter/distAfter
       ของทุกคนทีหลัง ถ้าคิดสถิติก่อนหน้านั้นจะได้ตัวเลขของผังเก่า"""
    for name in list(teamStats):
        f = next((v for k, v in _FIELD.items() if name.startswith(k)), None)
        st_ = _stat([pp.get(f) for pp in people]) if f else None
        if st_: teamStats[name] = st_
    miss = [k for k in _FIELD if not any(n.startswith(k) for n in teamStats)]
    if miss:
        print('⚠️ แฟ้มต้นทางไม่มีแถวสรุปของ: %s — หน้าเว็บจะไม่มีเส้นค่ากลางของชุดนั้น'
              % ', '.join(miss))

# ── สแตคสะสมรายช่อง (วัน × ช่วงเวลา) ของแต่ละคน "ก่อนถึงรอบนี้" ──
# แหล่งเดียว เชื่อถือได้: แฟ้มสแตคของผู้ดูแล _data/stack_all_rounds.xlsx
# ชีต "รวมทุกรอบ" รวมร่างทุกรอบไว้แล้ว — ปลาย 2/68 · กลาง 1/69 · ปลาย 1/69
#   · อังกฤษ กลาง 1/69 · อังกฤษ ปลาย 1/69  (ยังไม่รวมอังกฤษ กลาง/ปลาย 2/69)
# เลิกประกอบเองจาก CSV + final_duties.json แล้ว เพราะนับได้ไม่ตรงแฟ้มถึง 27 คน
STACK_SRC = '../_data/stack_all_rounds.xlsx'
swb = openpyxl.load_workbook(STACK_SRC, data_only=True)
srows = [list(r) for r in swb['รวมทุกรอบ'].iter_rows(values_only=True)]
stack_xl = {}
for r in srows[4:]:
    if not r[0]:
        continue
    stack_xl[str(r[0]).strip()] = ([int(x or 0) for x in r[1:22]], int(r[22] or 0))

for pp in people:
    row = stack_xl.get(pp['name'])
    if row is None:
        raise SystemExit('ไม่มีสแตคของ %s ในแฟ้ม %s' % (pp['name'], STACK_SRC))
    cells, tot = row
    if sum(cells) != tot:
        raise SystemExit('สแตคของ %s ในแฟ้มไม่สมดุล: ช่องรวม %d แต่คอลัมน์รวม %d'
                         % (pp['name'], sum(cells), tot))
    if tot != (pp['stackBefore'] or 0):
        raise SystemExit('สแตคของ %s ไม่ตรงหน้าภาระรายคน: แฟ้มสแตค %d · ภาระรายคน %s'
                         % (pp['name'], tot, pp['stackBefore']))
    pp['before'] = cells

for pp in people:
    pp['beforeCovered'] = sum(pp['before'])   # เท่ากับ stackBefore เสมอ ตรวจไว้ข้างบนแล้ว


# ── เวร ──
# stackGot นับ "ใบที่นับสแตค" ต่อคน ซึ่งอิงเจ้าของตามร่างที่ล็อก ไม่ใช่คนที่ทำเวรจริง
duties = []
stackGot = collections.Counter()
def add(name, date, time, period, role, room, code='', sec='', swap=None, stackName=None,
        slotFrom=None):
    # name = คนที่ทำเวรจริง (ขึ้นบนการ์ด) · stackName = คนที่นับสแตค (เจ้าของตามร่างที่ล็อก)
    # สองค่านี้ต่างกันเฉพาะใบที่แลกกัน — การแลกไม่ย้ายตัวเลขสแตคไปไหน
    name = str(name).strip()
    if not name: return
    if name not in pid: raise SystemExit('ไม่รู้จักชื่อ: ' + name)
    row = {'pid': pid[name], 'date': date, 'time': time, 'p': period,
           'role': role, 'room': room or None, 'count': 1,
           'course': code, 'sec': sec}
    # ใส่ช่องเพิ่มเฉพาะใบที่แลกจริง หน้าที่ยังไม่มีการแลกจะได้เหมือนเดิมทุกไบต์
    if swap:
        row['swapped'] = True
        row['fromName'] = swap
    duties.append(row)
    # ช่องสแตครายวัน-ช่วงเป็นของ "ร่างที่ล็อก" ไม่ใช่ของตารางจริง
    # ตอนสอบที่ถูกยกไปวันอื่นหลังล็อก ช่องจึงยังอยู่วันเดิมตามร่าง
    # (ผู้ดูแลจะไปแก้ร่างตารางสอบทีหลัง แล้วค่อยล็อกใหม่ทั้งชุด)
    _cd, _cp = slotFrom or (date, period)
    byname[stackName or name]['after'][cell(_cd, _cp)] += 1
    stackGot[(stackName or name, role)] += 1

for r in proctor:
    for who in re.split(r'[,·]', str(r['ผู้คุมสอบ (พนักงาน)'] or '')):
        add(who, str(r['วันที่']), str(r['เวลา']), str(r['ช่วง']), 'proctor',
            r['ห้อง'], str(r['รหัสวิชา']), str(r['ตอน']))
PERIOD_TIME = {}
for r in place: PERIOD_TIME.setdefault((str(r['วันที่']), str(r['ช่วง'])), str(r['เวลา']))
for r in dist:
    d, p = str(r['วันที่']), str(r['ช่วง'])
    add(r['ผู้จ่ายข้อสอบ'], d, PERIOD_TIME.get((d, p), ''), p, 'dist', None)
# ผู้เปิดห้องนับวันละ 1 เวร ลงไว้ที่ช่วงแรกของวันนั้น
for r in opener:
    d = str(r['วันที่'])
    ps = sorted({str(x['ช่วง']) for x in place if str(x['วันที่']) == d})
    add(r['ผู้เปิดห้อง'], d, PERIOD_TIME.get((d, ps[0]), ''), ps[0], 'opener', None)

# ── ชื่อวิชาและอาจารย์ประจำวิชา (จากระบบทะเบียน เทอม 2/2569) ──
# กติกาที่ผู้ดูแลให้ไว้: ตอนที่มีอาจารย์คนเดียว คนนั้นคือผู้คุมของตอนนั้นเลย
# ตอนที่มีหลายคน ต้องรอยืนยันว่าใครมาคุม จึงเว้นชื่อไว้ แล้วลิสต์ออกมาให้ไปถาม
# อีเมล → ชื่อเรียกสั้น ใช้ตอนอ่านผลจาก optimizer กลับเข้าหน้าเว็บ
_PRE = ('นางสาว', 'นาง', 'นาย', 'ผศ.ดร.', 'ผศ.', 'รศ.ดร.', 'รศ.', 'อ.ดร.', 'ดร.', 'อ.', 'ว่าที่ ร.ต.')
_ALIAS = {'พีชชา': 'พิชชา'}
def _fn(n):
    n = str(n or '').strip()
    for q in _PRE:
        if n.startswith(q):
            n = n[len(q):].strip(); break
    return n.split()[0] if n.split() else ''
byemail_src = {}
for _em, _c in json.load(io.open('opt_input_D.json', encoding='utf-8'))['contacts'].items():
    _n = _ALIAS.get(_fn(_c.get('Name')), _fn(_c.get('Name')))
    if _n in pid:
        byemail_src[_em.strip()] = _n

REG = json.load(open('../_data/instructors_2-2569.json', encoding='utf-8'))
REG_TERM, REG_SEC = REG['term'], REG['sections']
need_ask = []

# ── ห้องสอบ ──
# การ์ดชุดนี้เป็นผังของผู้ดูแล โหมด --optimized --replan-rooms ทิ้งทั้งชุดแล้วสร้างใหม่
# จาก opt_output_MID.json จึงไม่ต้องสร้างเมื่อไม่มีแฟ้มสรุป (ชีตต้นทางก็ไม่มีให้อ่าน)
rooms = collections.defaultdict(list)
need = {(str(r['วันที่']), str(r['เวลา']), r['ห้อง'], str(r['รหัสวิชา']), str(r['ตอน'])): r
        for r in proctor}
for r in (place if HAVE_SRC else []):
    k = '%s|%s|%s' % (str(r['วันที่']), str(r['เวลา']), r['ห้อง'])
    pr = need.get((str(r['วันที่']), str(r['เวลา']), r['ห้อง'], str(r['รหัสวิชา']), str(r['ตอน'])), {})
    code, sec = str(r['รหัสวิชา']), str(r['ตอน']).zfill(3)
    reg = REG_SEC.get(code + '|' + sec, {})
    lecs = reg.get('lecturers') or []
    if len(lecs) > 1 and (code, sec) not in [x[0] for x in need_ask]:
        need_ask.append([(code, sec), str(r['วันที่']), str(r['เวลา']), r['ห้อง'],
                         reg.get('title', ''), lecs])
    rooms[k].append({'code': code, 'sec': str(r['ตอน']),
                     'name': reg.get('title') or '',
                     'room': r['ห้อง'], 'n': r['นศ.ในห้อง'], 'full': r['% ใช้ที่นั่ง'],
                     'teacher': lecs[0] if len(lecs) == 1 else '',
                     'teacherOptions': lecs if len(lecs) > 1 else None,
                     'need': pr.get('พนักงานที่ต้องการ', 0),
                     'distHelp': None, 'range': '(ไม่มีรายชื่อจริง)', 'squeeze': 0,
                     'added': False, 'key': '%s/%s' % (r['รหัสวิชา'], r['ตอน'])})

slots = sorted({(str(r['วันที่']), str(r['เวลา']), str(r['ช่วง'])) for r in place})
slots = [{'date': a, 'time': b, 'p': c} for a, b, c in slots]
days = sorted({s['date'] for s in slots})
d0, d1 = datetime.date.fromisoformat(days[0]), datetime.date.fromisoformat(days[-1])
days = [(d0 + datetime.timedelta(days=n)).isoformat() for n in range((d1 - d0).days + 1)]

# ── วันไม่ว่าง ที่ระบุไว้ในหน้าสมมติฐาน ──
unavail = ([{'pid': pid['ธนภัทร'], 'date': d, 'reason': 'ไม่ปฏิบัติงานเสาร์–อาทิตย์'}
            for d in ('2027-01-23', '2027-01-24')] +
           [{'pid': pid['ณภัคสุรางค์'], 'date': d, 'reason': 'แจ้งไม่ว่าง 22–24 ม.ค.'}
            for d in ('2027-01-22', '2027-01-23', '2027-01-24')])

# ══════════════════════════════════════════════════════════════
#  การตัดสินใจของผู้ดูแล — เก็บเป็นข้อมูล ไม่ฝังลงในตรรกะ
# ══════════════════════════════════════════════════════════════

# ① ตอนที่มีอาจารย์หลายคน ผู้ดูแลยืนยันแล้วว่าใครมาคุม
CONFIRMED = {('127314', '001'): 'สุพิชฌาย์ ปัญญา',
             ('127100', '001'): 'พรชนก เรืองวีรยุทธ'}
for k, cs in rooms.items():
    for c in cs:
        who = CONFIRMED.get((c['code'], str(c['sec']).zfill(3)))
        if who and c['teacherOptions']:
            c['teacher'], c['teacherOptions'] = who, None
need_ask = [x for x in need_ask if x[0] not in CONFIRMED]

# ② อาจารย์คนเดียวกันสอบหลายตอนในวันเวลาเดียวกัน → รวมเป็นห้องเดียว
#    (กติกาเดียวกับ mergeFacultySections_ ใน Optimizer.js — ที่นี่ทำกับร่างที่ประกาศไปแล้ว)
#    'into' คือห้องปลายทาง · 'rooms' คือห้องที่ถูกยุบรวมเข้าไป (รวมห้องเดิมของตอนใหญ่ด้วย)
CAPS = {r['Room_Code']: int(r['Exam_Capacity'] or 0)
        for r in csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig'))}
SEAT_BUFFER = 2
MERGE = [
  {'date': '2027-01-18', 'time': '08:00-11:00', 'rooms': ['PSB1204', 'PSB1303'], 'into': 'PSB1204',
   'why': 'MATTHEW ROBSON คุม 126326/001 และ 126326/701 พร้อมกัน'},
  {'date': '2027-01-22', 'time': '08:00-11:00', 'rooms': ['PSB1307', 'PSB1303'], 'into': 'PSB1205',
   'why': 'MATTHEW ROBSON คุม 126436/001 และ 126436/701 พร้อมกัน '
          '(รวมแล้ว 31 คน เกินที่ใช้ได้ของ PSB1307 ไป 1 ที่ จึงย้ายไป PSB1205)'},
  {'date': '2027-01-22', 'time': '15:30-18:30', 'rooms': ['PSB1303', 'PSB1306'], 'into': 'PSB1303',
   'why': 'LEE KIAN CHENG คุม 126445/001 และ 126445/701 พร้อมกัน'},
]
def quota(n):
    return 1 if n <= 10 else 2 if n <= 70 else 3 if n <= 150 else 4
# ไม่มีแฟ้มสรุป = ไม่มีผังเดิมให้รวม บันทึกการรวมห้องจึงมาจากสแน็ปช็อต
# (ตัวจัดร่างรวมห้องเองด้วยกติกาเดียวกัน การ์ดของมันมีช่อง merged ของตัวเองอยู่แล้ว)
merged_notes = [] if HAVE_SRC else list(snap_merged)
for m in (MERGE if HAVE_SRC else []):
    keys = ['%s|%s|%s' % (m['date'], m['time'], r) for r in m['rooms']]
    group = [c for k in keys for c in rooms.get(k, [])]
    if not group: raise SystemExit('รวมห้องไม่สำเร็จ ไม่พบ: ' + ', '.join(keys))
    tot = sum(c['n'] for c in group)
    usable = CAPS[m['into']] - SEAT_BUFFER
    if tot > usable: raise SystemExit('รวมแล้วเกินที่นั่ง %s: %d > %d' % (m['into'], tot, usable))
    for k in keys: rooms.pop(k, None)
    newkey = '%s|%s|%s' % (m['date'], m['time'], m['into'])
    for c in group:
        c['room'] = m['into']
        c['n'] = c['n'] if len(group) == 1 else c['n']
        c['full'] = round(tot / usable * 100)
        c['need'] = 0                      # ใส่ที่ตอนแรกตอนเดียว ด้านล่าง
        c['merged'] = m['why']
    group[0]['need'] = max(0, quota(tot) - 1)   # อาจารย์อยู่ในห้องรวมนี้ จึงหักหนึ่ง
    rooms[newkey] = group
    # เวรของพนักงานที่อยู่ในห้องที่ถูกยุบ ต้องย้ายตามไปห้องปลายทาง
    for d in duties:
        if d['date'] == m['date'] and d['time'] == m['time'] and d['room'] in m['rooms']:
            d['room'] = m['into']
    merged_notes.append('รวมห้อง %s %s: %s → %s (%d คน) — %s'
                        % (m['date'], m['time'], ' + '.join(m['rooms']), m['into'], tot, m['why']))

# ③ ผู้ดูแลตัดสินใจ: อ.พรชนก เรืองวีรยุทธ ไปคุม 127100/001 ที่ PSB1310
#    ห้อง PSB1207 (127100/701) จึงไม่มีอาจารย์อยู่ ต้องใช้พนักงานเต็มโควตา (นศ. 16 คน → 2 คน)
#    เดิมมี วชิราวุธ 1 คน จึงเติมอีก 1 คน
FACULTY_ELSEWHERE = {('2027-01-23', '08:00-10:00', 'PSB1207', '127100/701'): 'PSB1310'}

# ④ อาจารย์แจ้งไม่สะดวกมาคุมวิชาตนเอง และตกลงคนแทนไว้ตั้งแต่ตอนทำร่าง
#    ต่างจาก FACULTY_ELSEWHERE ตรงที่ท่านไม่ได้ไปคุมห้องอื่น คือไม่มาเลย
#    คนแทนจึงเป็นส่วนหนึ่งของร่าง ไม่ใช่การยกเวร — และต้องเก็บสแตคตามปกติ
#    (ยกเวรไม่นับสแตค แต่อันนี้อยู่ในร่างตั้งแต่ต้น จึงนับ)
#    ผศ.ดร.อัจฉรียา สายศิลป์ แจ้งไม่สะดวก 21 ม.ค. ให้ มาธวี คุมแทน 126347/001
FACULTY_ABSENT = {('2027-01-21', '15:30-18:30', 'PSB1207', '126347/001'):
                  'ผศ.ดร.อัจฉรียา สายศิลป์ ไม่สะดวกมาคุมวิชาตนเอง มาธวีคุมแทนตั้งแต่ในร่าง'}
EXTRA_NEED = {('2027-01-23', '08:00-10:00', 'PSB1207', '127100/701'): 2,
              ('2027-01-21', '15:30-18:30', 'PSB1207', '126347/001'): 2}
# เลือก วริชา: ในรอบนี้ได้น้อยที่สุด (2 ใบ) สแตคสะสมต่ำสุดในกลุ่มที่ว่าง (12)
# ยังไม่มีเวรวันที่ 23 ม.ค. ยังไม่เคยได้ช่อง เสาร์-เช้า และยังไม่มีเวรวันหยุดเลยทั้งรอบ
# (อีกสองคนที่ได้ 2 ใบเท่ากันคือ รุ่งทิวา กับ สัพพัญญู แต่ทั้งคู่มีเวรวันอาทิตย์ที่ 24 แล้ว
#  ให้เสาร์ต่ออีกวันจะเสียสุดสัปดาห์ทั้งก้อน ซึ่งระบบคิดราคาแพงกว่าการได้เวรสองวันติด)
EXTRA_PROCTOR = [] if OPTIMIZED else \
    [('วริชา', '2027-01-23', '08:00-10:00', 'P1', 'PSB1207', '127100', '701')]
for who, dt, tm, per, rm, code, sec in EXTRA_PROCTOR:
    add(who, dt, tm, per, 'proctor', rm, code, sec)
    q = byname[who]
    q['roundProctor'] += 1; q['roundTotal'] += 1; q['stackAfter'] += 1
for k, cs in rooms.items():
    date, time, rm = k.split('|')
    for c in cs:
        kk = (date, time, rm, c['key'])
        if kk in EXTRA_NEED: c['need'] = EXTRA_NEED[kk]

# ④ ใครอยู่ห้องไหนจริง
#    - อาจารย์แยกร่างไม่ได้ ตอนที่แยกหลายห้องจึงมีอาจารย์อยู่ห้องเดียว = ห้องที่ นศ. มากที่สุด
#      (ตรวจกับโควตาผู้คุมในแฟ้มแล้ว ตรงกันทั้ง 5 ตอนที่แยกห้อง) ห้องที่เหลือ "ไม่มีอาจารย์คุม"
#      ต้องขึ้นให้เห็น ไม่ใช่เขียนชื่ออาจารย์ไว้ทุกห้องจนเข้าใจผิดว่าท่านอยู่ครบทุกห้อง
#    - ช่วงที่มีห้องสอบห้องเดียว ผู้จ่ายข้อสอบลงไปช่วยคุมด้วย (เห็นได้จากโควตาที่ถูกหักไปอีก 1)
#      ต้องมีชื่อในช่องผู้คุม เพื่อให้รู้ว่ามีคนคุม แต่ไม่นับเวรเพิ่ม — เวรของเขาคือใบจ่ายข้อสอบใบเดิม
def quota_(n):
    return 1 if n <= 10 else 2 if n <= 70 else 3 if n <= 150 else 4
big = {}
for k, cs in rooms.items():
    date, time, rm = k.split('|')
    for c in cs:
        kk = (date, time, c['key'])
        if kk not in big or c['n'] > big[kk][1]: big[kk] = (rm, c['n'])
rooms_per_slot = collections.Counter(tuple(k.split('|')[:2]) for k in rooms)
dist_at = collections.defaultdict(list)
for x in duties:
    if x['role'] == 'dist': dist_at[(x['date'], x['time'])].append(x['pid'])
pname = {p['id']: p['name'] for p in people}
pname2 = pname
for k, cs in rooms.items():
    date, time, rm = k.split('|')
    tot = sum(c['n'] for c in cs)
    for c in cs:
        elsewhere = FACULTY_ELSEWHERE.get((date, time, rm, c['key']))
        absent = FACULTY_ABSENT.get((date, time, rm, c['key']))
        here = (big[(date, time, c['key'])][0] == rm) and not elsewhere and not absent
        c['facultyHere'] = bool(c['teacher']) and here
        c['facultyRoom'] = None if absent else (
            (elsewhere or big[(date, time, c['key'])][0])
            if c['teacher'] and not here else None)
    fac = any(c['facultyHere'] for c in cs)
    ds = dist_at.get((date, time), [])
    # โควตาที่ถูกหักไปเกินกว่าอาจารย์ 1 คน = ผู้จ่ายข้อสอบถูกนับเป็นคนช่วยคุมห้องนี้
    gap = quota_(tot) - (1 if fac else 0) - sum(c['need'] or 0 for c in cs)
    if rooms_per_slot[(date, time)] == 1 and ds and gap >= 1:
        cs[0]['distHelp'] = ' , '.join(pname[i] for i in ds)

# ── ผังห้องสำหรับป้อน optimizer (ไม่เกี่ยวกับหน้าเว็บ) ──
# ผังนี้คือผลหลังรวมห้อง หลังยืนยันอาจารย์ และหลังคำสั่งเติมคนของผู้ดูแลแล้ว
# optimizer รอบ 2/2569 ไม่จัดห้องเอง ใช้ผังของผู้ดูแลตามนี้ แล้วจัดเฉพาะ "ใครไปห้องไหน"
BLDG = {}
for r in place: BLDG[r['ห้อง']] = str(r['อาคาร'] or '')
# โซนมาจากทะเบียนห้อง ไม่ใช่ชื่ออาคาร — AUD50 อยู่คนละอาคารแต่โซนเดียวกับ PSB
# (กติกาคนเดินส่งข้อสอบนับเป็นรายโซน ถ้าใช้ชื่ออาคารจะกลายเป็นต้องเดินสองสาย)
ZONE = {}
for r in csv.DictReader(io.open('../_data/rooms.csv', encoding='utf-8-sig')):
    ZONE[r['Room_Code']] = r.get('Zone') or ''
plan = []
for k, cs in sorted(rooms.items()):
    date, time, rm = k.split('|')
    st, en_ = time.split('-')
    per = next((str(x['ช่วง']) for x in place
                if str(x['วันที่']) == date and str(x['เวลา']) == time), '')
    for c in cs:
        plan.append({
            'sectionKey': '%s|%s|%s|000' % (ROUND, c['code'], str(c['sec']).zfill(3)),
            'course': c['code'], 'sec': str(c['sec']).zfill(3), 'lab': '000',
            'room': rm, 'zone': ZONE.get(rm, 'PS'), 'building': BLDG.get(rm, ''),
            'date': date, 'start': st, 'end': en_, 'period': per,
            'students': int(c['n'] or 0), 'staffNeeded': int(c['need'] or 0),
            # ห้องที่ถูกรวม อาจารย์ยืนคุมอยู่คนเดียวครอบทุกตอนในห้องนั้น
            # ติดป้าย "มีอาจารย์" เฉพาะตอนที่ถือโควตาไว้ ไม่งั้น optimizer จะเห็น
            # อาจารย์คนเดียวกันซ้ำในช่วงเดียวแล้วนึกว่าท่านสอบชนกัน
            'hasFaculty': bool(c['facultyHere']) and not (c.get('merged') and not c['need']),
            'facultyEmail': ('reg:' + c['teacher']) if c['facultyHere'] else '',
            'facultyName': c['teacher'] if c['facultyHere'] else '',
            'merged': c.get('merged') or '', 'distHelp': c.get('distHelp') or '',
        })
if not OPTIMIZED:
  json.dump({'round': ROUND, 'rooms': [{'code': r, 'seats': CAPS[r],
                                      'zone': BLDG.get(r, ''), 'building': BLDG.get(r, '')}
                                     for r in sorted(CAPS)],
           'allocations': plan,
           'unavail': [{'name': pname2[u['pid']], 'date': u['date'], 'reason': u['reason']}
                       for u in unavail]},
          io.open('mid_room_plan.json', 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
  print('ผังห้องสำหรับ optimizer %d ห้อง-ตอน · ต้องการพนักงาน %d คน-ช่วง'
        % (len(plan), sum(x['staffNeeded'] for x in plan)))

# ── โหมด optimizer: เปลี่ยนเฉพาะ "ใครได้เวรไหน" ผังห้องยังเป็นของผู้ดูแล ──
if OPTIMIZED:
    OUT_PEEK = json.load(io.open('opt_output_MID.json', encoding='utf-8'))
    REPLANNED = bool((OUT_PEEK.get('meta') or {}).get('replanned_rooms'))

    if REPLANNED:
        # ── ผังห้องมาจากตัวจัดร่าง ไม่ใช่แฟ้มสรุปของผู้ดูแล ──
        #
        # โหมดนี้ทิ้ง rooms ที่สร้างจากชีต "จัดห้อง (ตามตอน)" ทั้งหมด แล้วสร้างใหม่
        # จาก allocations เพราะเลขห้องคนละชุดกันแล้ว จะเทียบทีละห้องไม่ได้
        #
        # การตัดสินใจที่ผูกกับเลขห้องเดิม (MERGE / FACULTY_ELSEWHERE / EXTRA_NEED)
        # ไม่ถูกใช้ในโหมดนี้ เพราะตัวจัดร่างรวมห้องและคิดจำนวนคนคุมให้เองอยู่แล้ว
        # ด้วยกติกาเดียวกัน — ดูการ์ดที่ถูกรวมได้จากช่อง merged ของมันเอง
        rooms = collections.defaultdict(list)
        # ตอนที่ไม่อยู่ในทะเบียน (ที่นั่ง on-site ของวิชาออนไลน์) ไม่มีชื่อวิชาให้ดึง
        ONSITE_TITLE = {}
        for oc in (OUT_PEEK.get('online_courses') or []):
            o = oc.get('onsite')
            if o:
                base = (oc['sections'][0]['title'] if oc.get('sections') else '')
                ONSITE_TITLE[(oc['code'], str(o['sec']))] = base + ' (ที่นั่ง on-site)'
        # ห้องที่อาจารย์ของตอนนั้นนั่งอยู่ — ใช้บอกห้องอื่นของตอนเดียวกันว่าท่านอยู่ไหน
        fac_room = {}
        for a in OUT_PEEK['allocations']:
            if a.get('hasFaculty'):
                fac_room[a['sectionKey']] = a['room']
        for a in OUT_PEEK['allocations']:
            time = a['start'] + '-' + a['end']
            k = '%s|%s|%s' % (a['date'], time, a['room'])
            subs = list(zip(str(a['course']).split('+'), str(a['sec']).split('+')))
            cap = CAPS.get(a['room'], 0)
            usable = max(0, cap - SEAT_BUFFER)
            for i, (code, sec) in enumerate(subs):
                sec3 = str(sec).zfill(3)
                reg = REG_SEC.get(code + '|' + sec3, {})
                lecs = reg.get('lecturers') or []
                who = CONFIRMED.get((code, sec3))
                teacher = who or (lecs[0] if len(lecs) == 1 else '')
                opts = None if (who or len(lecs) <= 1) else lecs
                # ตอนที่ถูกรวม: จำนวนคนของแต่ละตอนย่อยอ่านจากทะเบียน
                # ตอนเดี่ยว: ใช้จำนวนในห้องนั้นจริง (ตอนที่แยกห้องจะไม่เท่ากับทั้งตอน)
                # ⚠️ ทะเบียนเก็บจำนวนผู้ลงทะเบียนไว้ในช่อง 'regist' (เป็นสตริง)
                #    ไม่ใช่ 'students' — ถ้าหยิบผิดช่องจะได้ 0 คนทุกตอนที่ถูกรวม
                n = (int(str(reg.get('regist') or 0).strip() or 0) if len(subs) > 1
                     else int(a['students'] or 0))
                # ผังห้องที่เก็บไว้เขียนตั้งแต่รอบแรก จึงยังไม่รู้จักคำตัดสินที่มาทีหลัง
                # ต้องเช็กซ้ำที่นี่ ไม่งั้นใบเซ็นชื่อจะขึ้นชื่ออาจารย์ที่ไม่ได้มา
                here = bool(a.get('hasFaculty')) and (
                    not a.get('facultyEmail')
                    or str(a['facultyEmail']).lower() == ('reg:' + teacher).lower()
                ) and not FACULTY_ABSENT.get((a['date'], time, a['room'], code + '/' + sec3))
                rooms[k].append({
                    'code': code, 'sec': str(sec),
                    # ที่นั่ง on-site: คณะกันห้องให้เฉย ๆ ไม่ได้ส่งใครไปคุมหรือจ่ายข้อสอบ
                    # ถ้าไม่ติดธงนี้ ช่องกรรมการจะว่างเปล่าแล้วอ่านเหมือนยังหาคนไม่ได้
                    'selfRun': (code, str(sec)) in ONSITE_TITLE,
                    'name': (reg.get('title')
                             or ONSITE_TITLE.get((code, str(sec)), '')),
                    'room': a['room'], 'n': n,
                    'full': round(a['students'] / usable * 100) if usable else 0,
                    'teacher': teacher, 'teacherOptions': opts,
                    'facultyHere': here and bool(teacher),
                    'facultyRoom': (fac_room.get(a['sectionKey'])
                                    if not a.get('hasFaculty') else None),
                    'need': int(a.get('staffNeeded') or 0) if i == 0 else 0,
                    'distHelp': None, 'range': '(ไม่มีรายชื่อจริง)',
                    'squeeze': int(a.get('squeeze') or 0),
                    'added': bool(a.get('isExtra')),
                    'merged': ('อาจารย์ท่านเดียวกันคุมหลายตอนในเวลาเดียวกัน'
                               if len(subs) > 1 else ''),
                    'key': '%s/%s' % (code, sec),
                })
        # ตอนที่มีอาจารย์หลายคนและยังไม่ยืนยัน ต้องเก็บจากการ์ดชุดใหม่
        # (ชุดเดิมมาจากชีตของผู้ดูแล ซึ่งถูกทิ้งไปทั้งชุดแล้ว)
        need_ask = []
        for _k, _cs in rooms.items():
            _d, _t, _rm = _k.split('|')
            for _c in _cs:
                if _c['teacherOptions'] and (_c['code'], str(_c['sec']).zfill(3)) \
                        not in [x[0] for x in need_ask]:
                    need_ask.append([(_c['code'], str(_c['sec']).zfill(3)), _d, _t, _rm,
                                     _c['name'], _c['teacherOptions']])
        print('ผังห้องจากตัวจัดร่าง: ห้อง-ตอน %d · ห้องที่ใช้ %d'
              % (len(OUT_PEEK['allocations']),
                 len({a['room'] for a in OUT_PEEK['allocations']})))
        # เวรที่ผูกกับห้อง ต้องมาจากผลลัพธ์ชุดเดียวกัน ไม่ใช่ชีตเดิม
        duties = []

    # ย้ายห้องตามที่ผู้ดูแลสั่ง — ต้องทำก่อนเทียบกับผล optimizer
    # เพราะ rooms ที่สร้างไว้ข้างบนมาจากผังเดิม ส่วนผล optimizer เป็นผังหลังย้าย
    # ⚠️ ทำเฉพาะในโหมด --optimized เท่านั้น
    #    โหมดปกติเป็นคนเขียน mid_room_plan.json ถ้าย้ายตรงนั้นด้วย
    #    รอบหน้า prepare_data_mid.py จะหาห้องต้นทางไม่เจอ แล้วฟ้องทันที
    _ov = json.load(io.open('../_data/room_overrides_2-2569.json', encoding='utf-8'))
    _pending = []
    for mv in ([] if REPLANNED else _ov['moves']):
        t = '%s-%s' % (mv['start'], mv.get('end', ''))
        for k in list(rooms):
            d, tm, rm_ = k.split('|')
            if d != mv['date'] or not tm.startswith(mv['start'] + '-') or rm_ != mv['from']:
                continue
            if not any(str(c['code']) == mv['course'] and str(c['sec']) == mv['sec']
                       for c in rooms[k]):
                continue
            _pending.append((k, '%s|%s|%s' % (d, tm, mv['to'])))
    if not REPLANNED and len(_pending) != len(_ov['moves']):
        raise SystemExit('ย้ายห้อง: จับคู่กับผังได้ %d แถว จากที่สั่งไว้ %d แถว'
                         % (len(_pending), len(_ov['moves'])))
    _buf = {}
    for k, _ in _pending:
        _buf[k] = rooms.pop(k)
    for (k, nk), (_, _2) in zip(_pending, _pending):
        if nk in rooms:
            raise SystemExit('ย้ายห้อง: ปลายทาง %s มีตอนสอบอยู่แล้ว' % nk)
        for c in _buf[k]:
            c['room'] = nk.split('|')[2]
        rooms[nk] = _buf[k]
    # หมายเหตุ "อาจารย์อยู่ห้อง ..." คิดไว้ตั้งแต่ก่อนย้าย ต้องตามไปแก้ด้วย
    # ไม่งั้นหน้าเว็บจะชี้ไปห้องเดิมที่ตอนนี้เป็นของวิชาอื่นไปแล้ว
    # โหมดจัดห้องใหม่ไม่ได้ย้ายห้องตามไฟล์ จึงห้ามเปลี่ยนชื่อห้องตามไปด้วย
    # ไม่งั้นหมายเหตุ "อาจารย์อยู่ห้อง ..." จะถูกเปลี่ยนไปชี้ห้องที่ไม่เกี่ยวกันเลย
    _rename = {} if REPLANNED else {mv['from']: mv['to'] for mv in _ov['moves']}
    for cards in rooms.values():
        for c in cards:
            if c.get('facultyRoom') in _rename:
                c['facultyRoom'] = _rename[c['facultyRoom']]
    if _pending:
        print('ย้ายห้องตามที่ผู้ดูแลสั่ง %d แถว' % len(_pending))

    OUT = json.load(io.open(OPT_OUT, encoding='utf-8'))

    # อาจารย์ยกเวรวิชาตนเองให้คนอื่นไปคุมแทน — ใบเซ็นชื่อกับใบคำสั่งต้องขึ้นชื่อคนที่ไปจริง
    # ไม่งั้นห้องนั้นจะเขียนชื่ออาจารย์ที่ไม่ได้มา แล้วหน้างานจะหาคนไม่เจอ
    # (ใบแบบนี้ยังเป็นการยกเวร ไม่นับสแตคให้คนแทน เหมือนใบยกเวรทุกใบ)
    for _d in OUT['duties']:
        if _d['role'] != 'อาจารย์คุมวิชาตนเอง' or not _d.get('swapped'):
            continue
        _k = '%s|%s-%s|%s' % (_d['date'], _d['start'], _d['end'], _d['room'])
        _kk = str(_d.get('sectionKey') or '').split('|')
        for _c in rooms.get(_k, []):
            if len(_kk) > 2 and str(_c['code']) == _kk[1] \
               and str(_c['sec']).zfill(3) == _kk[2]:
                _c['facultyStandIn'] = byemail_src.get(_d['email'], _d['email'])
                _c['facultyGone'] = _d.get('fromName') or _c.get('teacher') or ''

    email2name = {}
    for em, c in byemail_src.items():
        email2name[em] = c
    ROLE = {'คุมสอบ': 'proctor', 'จ่ายข้อสอบ': 'dist'}
    duties.clear()
    stackGot.clear()   # โหมดนี้ทิ้งเวรของผู้ดูแลทั้งชุด ตัวนับสแตคต้องล้างตามด้วย
    for q in people:
        q['after'] = [0] * 21
        q['roundProctor'] = q['roundDist'] = q['roundOpener'] = q['roundTotal'] = 0
    def _slot_origin(d):
        # movedFromSlot = "วันเดิม เวลาเดิม ห้องเดิม" ที่ apply_handovers_mid.py เขียนไว้
        v = str(d.get('movedFromSlot') or '').split()
        if len(v) < 2:
            return None
        return (v[0], 'P1' if v[1] < '12:00' else ('P2' if v[1] < '15:30' else 'P3'))
    for d in OUT['duties']:
        if d['role'] not in ROLE:
            continue           # อาจารย์คุมวิชาตนเอง ไม่ใช่เวรพนักงาน
        who = email2name.get(d['email'])
        if not who:
            raise SystemExit('ไม่รู้จักอีเมลในผล optimizer: ' + d['email'])
        # รหัสวิชา/ตอน อยู่ใน sectionKey = รอบ|รหัส|ตอน|แล็บ
        kk = str(d.get('sectionKey') or '').split('|')
        add(who, d['date'], d['start'] + '-' + d['end'], d['period'], ROLE[d['role']],
            d.get('room'), kk[1] if len(kk) > 2 else '', kk[2] if len(kk) > 2 else '',
            swap=d.get('fromName'),
            stackName=email2name.get(d['fromEmail']) if d.get('fromEmail') else None,
            slotFrom=_slot_origin(d))
    # เปิดห้องนับวันละ 1 ใบ ลงที่ช่วงแรกของวัน เหมือนโหมดผู้ดูแล
    _opswap = {(x['date'], x['email']): x.get('fromName')
               for x in OUT['duties'] if x['role'] == 'เปิดห้อง' and x.get('swapped')}
    for o in OUT['openers']:
        ems = o.get('emails') or ([o['email']] if o.get('email') else [])
        ps = sorted({str(x['ช่วง']) for x in place if str(x['วันที่']) == o['date']})
        for em in [e for e in ems if e]:
            who = email2name.get(em)
            if not who:
                raise SystemExit('ไม่รู้จักคนเปิดห้อง: ' + em)
            _sw = _opswap.get((o['date'], em))
            add(who, o['date'], PERIOD_TIME.get((o['date'], ps[0]), ''), ps[0], 'opener', None,
                swap=_sw, stackName=_sw or None)
    for q in people:
        n = q['name']
        # ⛔ นับจาก stackGot (เจ้าของตามร่างที่ล็อก) ไม่ใช่จาก duties ที่เป็นคนทำจริง
        #    ไม่งั้นคนรับแลกจะสแตคเพิ่ม และคนยกออกจะสแตคลด ซึ่งผิดกติกาของรอบนี้
        q['roundProctor'] = stackGot[(n, 'proctor')]
        q['roundDist'] = stackGot[(n, 'dist')]
        q['roundOpener'] = stackGot[(n, 'opener')]
        q['roundTotal'] = q['roundProctor'] + q['roundDist'] + q['roundOpener']
        q['stackAfter'] = (q['stackBefore'] or 0) + q['roundTotal']
        q['distAfter'] = (q['distBefore'] or 0) + q['roundDist'] \
                         if q['distBefore'] is not None else None
    # ── จำนวนคนที่ห้องต้องการ และคนจ่ายข้อสอบที่ลงไปช่วยคุม ──
    # ⚠️ เอาจากผล optimizer ตรง ๆ ไม่คิดเองซ้ำ
    #    optimizer คิดโควตาจาก "คนทั้งห้อง" (ห้องที่รวมสองตอนไว้ก็ยังเป็นห้องเดียว)
    #    ถ้าหน้าเว็บคิดเองจากตัวเลขของผู้ดูแล ห้องที่คนจ่ายลงไปคุมแล้วจะกลายเป็น
    #    "ยังไม่มีผู้คุม" ทั้งที่มีคนอยู่จริง
    OPT_ALLOC = {}
    for a in OUT['allocations']:
        # ตอนที่ถูกรวมเก็บเป็น course "A+B" sec "001+701" ในแถวเดียว
        # แตกเป็นรายตอนย่อยด้วย ไม่งั้นหน้าเว็บหาแถวของตอนย่อยไม่เจอ
        # (ใช้เพื่อดึงชื่อคนเดินส่งข้อสอบเป็นหลัก ส่วน need ดูหมายเหตุด้านล่าง)
        pairs = list(zip(str(a['course']).split('+'), str(a['sec']).split('+')))
        for code, sec in pairs:
            OPT_ALLOC[(a['date'], a['start'] + '-' + a['end'], a['room'],
                       str(code), str(sec).zfill(3))] = a
    miss = []
    for k, cs in rooms.items():
        date, time, rm = k.split('|')
        for c in cs:
            c['distHelp'] = None
            a = OPT_ALLOC.get((date, time, rm, str(c['code']), str(c['sec']).zfill(3)))
            if a is None:
                miss.append((date, time, rm, c['code'], c['sec']))
                continue
            # โหมดจัดห้องใหม่ตั้ง need ไว้แล้วตอนสร้างการ์ด และตั้งไว้ที่ตอนแรกตอนเดียว
            # ถ้าเขียนทับตรงนี้ ห้องที่รวมหลายตอนจะนับคนคุมซ้ำตามจำนวนตอน
            if not REPLANNED:
                c['need'] = int(a.get('staffNeeded') or 0)
            h = a.get('distHelps')
            if h:
                c['distHelp'] = email2name.get(h) or h
    if miss:
        raise SystemExit('หาตอนสอบในผล optimizer ไม่เจอ: %s' % (miss[:5],))
    # ── วิชาที่สอบออนไลน์ทั้งวิชา ──
    #
    # ไม่อยู่ในผังห้องของผู้ดูแล (ไม่ใช้ห้องจริง) จึงเติมเข้า rooms ตรงนี้
    # หลังการเช็คกับผล optimizer แล้ว ไม่งั้นจะถูกฟ้องว่า "หาตอนในผล optimizer ไม่เจอ"
    #
    # คีย์ห้องเป็น online#<ตอน> เพื่อให้แต่ละตอนเป็นแถวของตัวเองในตาราง
    # ถ้าใช้ online เฉย ๆ ทุกตอนจะถูกยุบรวมเป็นแถวเดียวเหมือนห้องสอบจริง
    # แล้วจะอ่านไม่ออกว่าตอนไหนเป็นของอาจารย์คนไหน และใครไปช่วยคุมให้ใคร
    n_online = 0
    for oc in OUT.get('online_courses', []):
        time = oc['start'] + '-' + oc['end']
        lbl = oc.get('room_label', 'online')
        for x in oc['sections']:
            rooms['%s|%s|%s#%s' % (oc['date'], time, lbl, x['sec'])] = [{
                'code': oc['code'], 'sec': x['sec'], 'name': x['title'],
                'room': lbl, 'n': x['students'], 'full': 0,
                'teacher': x['lecturer'], 'teacherOptions': None,
                'facultyHere': bool(x['lecturer']), 'facultyRoom': None,
                'need': 0, 'distHelp': None, 'helper': x['helper'] or None,
                'online': True, 'range': '(สอบออนไลน์)', 'squeeze': 0, 'added': False,
                'key': '%s/%s' % (oc['code'], x['sec']),
            }]
            n_online += 1
        o = oc.get('onsite')
        # แถว on-site ใช้ห้องจริง และอยู่ในผล optimizer แล้ว (staffNeeded 0)
        # คนเปิดห้องของวันนั้นยังดูแลให้ตามปกติ จึงไม่ติดธง online
        # ถ้าไม่มีห้องเดียวที่รับไหว จะถูกแยกเป็นหลายห้อง — ออกเป็นแถวละห้อง
        for o_ in (o.get('placed') or []) if o else []:
            rooms['%s|%s|%s' % (oc['date'], time, o_['room'])] = [{
                'code': oc['code'], 'sec': o['sec'],
                'name': (oc['sections'][0]['title'] if oc['sections'] else '') + ' (ที่นั่ง on-site)',
                'room': o_['room'], 'n': o_['students'], 'full': 0,
                'teacher': '', 'teacherOptions': None,
                'facultyHere': False, 'facultyRoom': None,
                'need': 0, 'distHelp': None, 'helper': None, 'online': False,
                # selfRun = ห้องที่คณะกันให้เฉย ๆ อาจารย์ดูแลเอง ไม่ใช่ห้องที่ยังหาคนคุมไม่ได้
                # ⚠️ ห้ามใช้ช่อง merged มาเขียนหมายเหตุ เพราะหน้าเว็บผูกข้อความ
                #    "รวมห้อง: อาจารย์ท่านเดียวกันคุมหลายตอน" ไว้กับช่องนั้นตายตัว
                'selfRun': True,
                'range': '(ที่นั่งสำรอง)', 'squeeze': 0, 'added': True,
                'key': '%s/%s' % (oc['code'], o['sec']),
            }]
            n_online += 1
    if n_online:
        print('วิชาที่สอบออนไลน์: เพิ่ม %d แถว (ไม่มีใบเวร ไม่เข้าสแตค)' % n_online)

    # ── ตอนที่ขอใช้ห้องของคณะอย่างเดียว ──
    # ไม่ได้อยู่ในร่าง ไม่มีกรรมการของเรา แต่กินห้องจริง จึงต้องขึ้นในผังห้อง
    # ไม่งั้นรอบหน้าที่หาห้องให้ใครสักคน เราจะจัดซ้อนห้องที่มีคนสอบอยู่แล้ว
    _G = '../_data/guest_sections_2-2569.json'
    _g = json.load(io.open(_G, encoding='utf-8'))['sections'] if os.path.exists(_G) else []
    _gblk = json.load(io.open('../_data/room_blocks_2-2569.json',
                              encoding='utf-8')).get('blocked_windows', [])
    for g in _g:
        _t = '%s-%s' % (g['start'], g['end'])
        _key = '%s|%s|%s' % (g['date'], _t, g['room'])
        # ห้องต้องว่างจริงในเวลาที่คาบเกี่ยวกัน ไม่ใช่แค่ช่วงที่สะกดเหมือนกัน
        for k in rooms:
            _d, _tt, _r = k.split('|')
            if _d != g['date'] or _r != g['room']:
                continue
            _s, _e = _tt.split('-')
            if _s < g['end'] and g['start'] < _e:
                raise SystemExit('ขอใช้ห้อง %s/%s: %s ไม่ว่าง %s %s'
                                 % (g['code'], g['sec'], g['room'], g['date'], _tt))
        if CAPS.get(g['room'], 0) < g['students']:
            raise SystemExit('ขอใช้ห้อง %s/%s: %s รับ %d ที่ แต่มี %d คน'
                             % (g['code'], g['sec'], g['room'],
                                CAPS.get(g['room'], 0), g['students']))
        for b in _gblk:
            if b['room'] == g['room'] and b['date'] == g['date'] \
               and g['start'] < b['to'] and b['from'] < g['end']:
                raise SystemExit('ขอใช้ห้อง %s/%s: %s ถูกกันไว้ — %s'
                                 % (g['code'], g['sec'], g['room'], b['reason']))
        rooms[_key] = [{
            'code': g['code'], 'sec': g['sec'], 'name': g.get('title', ''),
            'room': g['room'], 'n': g['students'], 'full': 0,
            # facultyProctor = อาจารย์ประจำวิชาคุมเอง จึงขึ้นชื่อในช่องผู้คุมจริง ๆ
            'teacher': ' , '.join(g.get('teachers') or
                                  ([g['teacher']] if g.get('teacher') else [])),
            'teacherOptions': None,
            # อาจารย์ยืนพื้นที่รู้ชื่อแล้ว ก็อยู่ในห้องนั้นจริงเหมือนกัน
            'facultyHere': bool(g.get('facultyProctor')) or bool(
                g.get('facultyBase') and (g.get('teachers') or g.get('teacher'))),
            'facultyRoom': None,
            # ourStaff = คณะจัดกรรมการให้ ทั้งที่ตอนนี้ไม่ได้อยู่ในร่าง
            # ใบเวรของคนพวกนี้อยู่ใน opt_output_MID.json แล้ว (apply_extra_duties_mid.py)
            # จึงนับเข้าภาระรายคนและสแตคเองตามปกติ ที่นี่บอกแค่โควตาของห้อง
            # facultyBase = อาจารย์ประจำวิชายืนพื้นในห้องนั้นหนึ่งคน จึงหักออกจากโควตา
            'ourStaff': bool(g.get('ourStaff')),
            'facultyBase': bool(g.get('facultyBase')),
            'facultyPending': bool(g.get('facultyBase')) and not (
                g.get('teachers') or g.get('teacher')),
            'need': (max(0, int(g.get('staffNeeded') or 0)
                         - (1 if g.get('facultyBase') else 0))
                     if g.get('ourStaff') else 0),
            'distHelp': None, 'helper': None, 'online': False,
            # ownPapers = นำข้อสอบมาเอง จึงไม่ใช้คนจ่ายข้อสอบของช่วงนั้น
            # ไม่ใช่ selfRun เพราะ selfRun หมายถึงห้องที่คณะกันให้วิชาออนไลน์
            'guest': True, 'ownPapers': bool(g.get('ownPapers')),
            'range': '(ขอใช้ห้อง)', 'squeeze': 0, 'added': True,
            'key': '%s/%s' % (g['code'], g['sec']),
        }]
    # ⑤ กลุ่มที่ย้ายไปนั่งสอบรวมกับห้องที่มีการสอบของเราอยู่แล้ว
    # ตรงข้ามกับ guest_sections ที่ต้องการห้องว่าง อันนี้ต้องการห้องที่ "ไม่ว่าง"
    # เพราะอาศัยผู้คุมชุดเดิมของห้องนั้น ไม่ได้ขอคนเพิ่ม
    _X = '../_data/extra_seats_2-2569.json'
    _x = json.load(io.open(_X, encoding='utf-8'))['groups'] if os.path.exists(_X) else []
    for x in _x:
        _src = x['from']; _dst = x['to']
        _skey = [k for k in rooms if k.startswith('%s|%s-' % (_src['date'], _src['start']))
                 and k.endswith('|' + _src['room'])]
        if len(_skey) != 1:
            raise SystemExit('ที่นั่งย้ายช่วง %s/%s: หาห้องต้นทาง %s %s %s ไม่เจอ'
                             % (x['course'], x['sec'], _src['room'], _src['date'], _src['start']))
        _sc = [c for c in rooms[_skey[0]]
               if str(c['code']) == str(x['course']) and str(c['sec']).zfill(3) == str(x['sec']).zfill(3)]
        if len(_sc) != 1:
            raise SystemExit('ที่นั่งย้ายช่วง %s/%s: ห้องต้นทาง %s ไม่มีตอนนี้'
                             % (x['course'], x['sec'], _src['room']))
        if _sc[0]['n'] < x['students']:
            raise SystemExit('ที่นั่งย้ายช่วง %s/%s: ห้องต้นทาง %s มี %d คน หักออก %d ไม่ได้'
                             % (x['course'], x['sec'], _src['room'], _sc[0]['n'], x['students']))
        _dkey = '%s|%s-%s|%s' % (_dst['date'], _dst['start'], _dst['end'], _dst['room'])
        if _dkey not in rooms:
            raise SystemExit('ที่นั่งย้ายช่วง %s/%s: ห้องปลายทาง %s %s %s ไม่มีการสอบของเรา '
                             '— ถ้าห้องว่างให้ใช้ guest_sections แทน'
                             % (x['course'], x['sec'], _dst['room'], _dst['date'], _dst['start']))
        _tot = sum(c['n'] for c in rooms[_dkey]) + x['students']
        if CAPS.get(_dst['room'], 0) < _tot:
            raise SystemExit('ที่นั่งย้ายช่วง %s/%s: %s รับ %d ที่ แต่รวมแล้ว %d คน'
                             % (x['course'], x['sec'], _dst['room'],
                                CAPS.get(_dst['room'], 0), _tot))
        _sc[0]['n'] -= x['students']
        _sc[0]['movedOut'] = x['students']
        _sc[0]['movedTo'] = '%s น. ห้อง %s' % (_dst['start'], _dst['room'])
        _host = rooms[_dkey][0]
        rooms[_dkey].append({
            'code': x['course'], 'sec': str(x['sec']).zfill(3), 'name': x.get('title', ''),
            'room': _dst['room'], 'n': x['students'], 'full': 0,
            'teacher': x.get('teacher', ''), 'teacherOptions': None,
            # คนคุมของห้องนี้ดูแลทั้งสองวิชา จึงไม่มีโควตาของตัวเองและไม่ต้องขอคนเพิ่ม
            'facultyHere': bool(x.get('teacher')) and bool(_host.get('facultyHere')),
            'facultyRoom': None, 'need': 0, 'distHelp': None, 'helper': None,
            'online': False, 'guest': False, 'coSeat': True,
            'ownPapers': bool(x.get('ownPapers')),
            'movedFrom': '%s น. ห้อง %s' % (_src['start'], _src['room']),
            'range': '(มาสมทบ)', 'squeeze': 0, 'added': True,
            'key': '%s/%s' % (x['course'], str(x['sec']).zfill(3)),
        })
    if _x:
        print('กลุ่มที่ย้ายไปนั่งรวมช่วงอื่น: %d กลุ่ม (ใช้ผู้คุมชุดเดิมของห้องนั้น ไม่เพิ่มเวร)'
              % len(_x))

    if _g:
        _ours = sum(1 for g in _g if g.get('ourStaff'))
        print('ตอนที่ขอใช้ห้อง: เพิ่ม %d แถว (คณะจัดกรรมการให้ %d แถว · '
              'ที่เหลือไม่มีกรรมการของเรา ไม่เข้าสแตค)' % (len(_g), _ours))

    print('ใช้ผลจาก optimizer: เวร %d ใบ (คุมสอบ %d · จ่ายข้อสอบ %d · เปิดห้อง %d)'
          % (len(duties), sum(1 for d in duties if d['role'] == 'proctor'),
             sum(1 for d in duties if d['role'] == 'dist'),
             sum(1 for d in duties if d['role'] == 'opener')))

# ⑤ เวรสอบภาษาอังกฤษพื้นฐาน 2/2569 ที่ตกในสัปดาห์สอบรอบนี้
#    กลางภาคตรงกับวันจันทร์ที่ 18 ม.ค. 2570 ซึ่งเป็นวันแรกของรอบนี้พอดี
#    ยังไม่อยู่ในแฟ้มสแตค (แฟ้มนั้นเป็นยอด "ก่อน" สอบอังกฤษ 2/69) จึงเช็คการชนเอง
#    ⚠️ ไม่ใช่เวรของรอบนี้ ไม่นับสแตค ไม่เข้าใบคำสั่ง ไม่เข้าใบเบิก — ใช้เตือนการชนอย่างเดียว
#
#    รายชื่อชุดเดิมที่เคยอยู่ตรงนี้ "ถูกต้องแล้ว" ตามร่างที่คณะมนุษยศาสตร์ส่งมาตอนนั้น
#    เราไม่ได้ใส่ผิด — ฝั่งเขาเปลี่ยนตัวคนเองทีหลัง ตอนออกเป็นคำสั่งจริง
#    ชุดที่ใช้ตอนนี้จึงเป็น "ฉบับคำสั่ง" ไม่ใช่การแก้ความผิดพลาดของเรา (23 ธ.ค. 69)
#      • คำสั่งคณะมนุษยศาสตร์ ที่ 634/2569 — ภาคปกติ ทั้งสองช่วง
#      • คำสั่งคณะมนุษยศาสตร์ ที่ 633/2569 — ภาคพิเศษ 001102/803 ห้อง PSB1101 ช่วงบ่าย
#    ร่างเดิม → คำสั่งจริง: บ่าย ถอน ณัฐธยาน์/วชิราวุธ เติม ธนภัทร/อิสรีย์
#                           เย็น ถอน กชกานต์/พรชนก เติม พิชชารีย์/ณัฐธยาน์
#    พิชชารีย์ถูกเรียกทั้งบ่ายและเย็น เป็นของคณะมนุษยศาสตร์เอง เราไม่ได้สั่ง
ENG_2569 = [
    # (ชื่อย่อในระบบเรา, ช่วง, คาบ, ห้องตามคำสั่ง, [วิชา/ตอน])
    ('สิรินภัทร',   '12:00-15:00', 'P2', 'PSB1204', ['001102/071']),
    ('พิชชารีย์',   '12:00-15:00', 'P2', 'PSB1201', ['001102/015']),
    ('ธนภัทร',      '12:00-15:00', 'P2', 'PSB1201', ['001102/015']),
    ('ณภัคสุรางค์', '12:00-15:00', 'P2', 'PSB1205', ['001102/043']),
    ('ภัทรลภา',     '12:00-15:00', 'P2', 'PSB1206', ['001102/120']),
    ('อิสรีย์',     '12:00-15:00', 'P2', 'PSB1101',
     ['001102/034', '001102/087', '001102/803']),
    # วชิรวิทย์ไม่ได้อยู่ในคำสั่ง 634 แต่อยู่ในตารางภาคพิเศษที่แนบคำสั่ง 633
    ('วชิรวิทย์',   '12:00-15:00', 'P2', 'PSB1101', ['001102/803']),
    ('ชัยตรี',      '15:30-18:30', 'P3', 'PSB1310', ['001201/146']),
    ('ณัฐธยาน์',    '15:30-18:30', 'P3', 'PSB1309', ['001201/151']),
    ('พิชชารีย์',   '15:30-18:30', 'P3', 'PSB1308', ['001201/178']),
    ('วรินทร',      '15:30-18:30', 'P3', 'PSB1302', ['001201/059', '001201/173']),
    ('วีรภัทร์',    '15:30-18:30', 'P3', 'PSB1204', ['001201/026']),
    ('สิริมา',      '15:30-18:30', 'P3', 'PSB1101',
     ['001201/065', '001201/095', '001201/125']),
]
# ห้อง PSB1101 ปิดใช้งานทั้งภาคการศึกษา — แจ้งคณะมนุษยศาสตร์ให้ย้ายแล้ว
# ตารางข้างบนยังเขียนห้องเดิม เพราะนั่นคือสิ่งที่คำสั่งของเขาเขียนไว้จริง
ENG_CLOSED_ROOM = 'PSB1101'
# ห้องที่เราจัดให้แทน — ห้องที่จะเปิดจริงในวันนั้น
# ทุกไฟล์ต้องอ่านคู่นี้จากที่เดียวกัน ไม่งั้นใบหนึ่งพาไปห้องหนึ่ง คนละห้องกับอีกใบ
# ห้องเดิมยังเก็บไว้ในช่อง orderRoom เพื่ออ้างกลับไปที่คำสั่งเขาได้
ENG_MOVE = {'PSB1101': 'AUD50'}
# ใบคำสั่งต้นทาง — ส่วนใหญ่มาจาก 634/2569 ยกเว้นภาคพิเศษที่แนบคำสั่ง 633/2569
ENG_ORDER = {'วชิรวิทย์': '633/2569'}
eng_duties, eng_clash = [], []
mine_by_day = {}
for d in duties:
    mine_by_day.setdefault((d['pid'], d['date']), []).append(d)
ENG_DATE = '2027-01-18'
for n, time, per, room, secs in ENG_2569:
    if n not in pid:
        raise SystemExit('เวรอังกฤษ: ไม่รู้จักชื่อ ' + n)
    date = ENG_DATE
    eng_duties.append({'pid': pid[n], 'date': date, 'time': time, 'p': per,
                       'code': secs[0].split('/')[0],
                       'room': ENG_MOVE.get(room, room), 'orderRoom': room,
                       'secs': secs,
                       'order': ENG_ORDER.get(n, '634/2569'),
                       'closed': room == ENG_CLOSED_ROOM})
    if True:
        for d in mine_by_day.get((pid[n], date), []):
            eng_clash.append({'name': n, 'date': date, 'engTime': time, 'engPeriod': per,
                              'engCode': secs[0], 'time': d['time'], 'period': d['p'],
                              'role': d['role'], 'room': d.get('room', ''),
                              'same': d['p'] == per})
if eng_clash:
    print('⚠️ ชนกับเวรสอบอังกฤษ 2/2569 %d ราย (ช่วงเดียวกัน %d)'
          % (len(eng_clash), sum(1 for c in eng_clash if c['same'])))
    for c in eng_clash:
        print('   %-12s อังกฤษ %s %s · ของเรา %s %s' % (c['name'], c['engPeriod'], c['engTime'],
                                                        c['period'], c['time']))

# ห้องที่มีชื่อเรียกจริงของตัวเอง — ทั้งหน้าเว็บและข้อความบนหน้าต้องเรียกเหมือนกัน
# ใบคำสั่งกับตารางสอบเรียกห้องนี้ว่าห้องประชุมใหญ่มาตั้งแต่ต้น
# ถ้าหน้าเว็บยังขึ้น AUD50 คนจะนึกว่าเป็นคนละห้องกัน
ROOM_NAMES = {'AUD50': {'th': 'ห้องประชุมใหญ่ อาคาร 50 ปีฯ',
                        'en': 'Grand Auditorium, 50th Anniversary Building'}}
def rm_name(code):
    return (ROOM_NAMES.get(code) or {}).get('th', code or '')

# ⑥ ประกาศ/บันทึกการตัดสินใจ — แสดงบนหน้าเว็บ ไม่เงียบไว้
_psb1207 = ' , '.join(sorted({pname[d['pid']] for d in duties
                               if d['date'] == '2027-01-23' and d['time'] == '08:00-10:00'
                               and d['room'] == 'PSB1207'}))
# ห้องที่ท่านไปคุมจริงต้องอ่านจากผัง ไม่ใช่เขียนเลขห้องทับไว้
# เพราะผังย้ายห้องมาหลายรอบแล้ว ประโยคที่เขียนเลขห้องตายตัวจะค้างอยู่กับผังเก่า
_pornchanok = sorted({c['room'] for k, cs in rooms.items() for c in cs
                      if k.startswith('2027-01-23|08:00-11:00|')
                      and c['key'] == '127100/001' and c.get('facultyHere')})
OPEN_CLASH = ['23 ม.ค. เช้า: อ.พรชนก เรืองวีรยุทธ คุม 127100/001 ที่ %s '
              'ห้อง PSB1207 (127100/701) จึงไม่มีอาจารย์ ใช้พนักงานเต็มโควตา 2 คน คือ %s'
              % (' , '.join(rm_name(r) for r in _pornchanok) or '(ไม่พบในผัง)', _psb1207)]

# ── เก็บสิ่งที่มาจากแฟ้มของผู้ดูแลไว้ใช้วันที่แฟ้มไม่อยู่ ──
# เขียนทับทุกครั้งที่ยังอ่านแฟ้มจริงได้ เก็บเฉพาะสามอย่างที่สร้างจากที่อื่นไม่ได้
# ตัวเลขเวรรอบนี้ในทะเบียนคนเป็นของผู้ดูแล ไม่ใช่ของตัวจัดร่าง — load ไม่เคยถูกแก้
if HAVE_SRC:
    _COLS = ['ชื่อ', 'สถานะ', 'คุมสอบ', 'จ่ายข้อสอบ', 'เปิดห้อง', 'รวมเวรรอบนี้',
             'สแตครวมก่อน', 'สแตครวมหลัง', 'สแตคจ่ายข้อสอบก่อน (3 รอบ)',
             'สแตคจ่ายข้อสอบหลัง', 'เพิ่ม']
    _snap_load = [{c: r.get(c) for c in _COLS} for r in load]
    _snap_load += [dict({c: None for c in _COLS}, **{'ชื่อ': n}) for n in teamStats]
    json.dump({'round': ROUND,
               'source': 'อ่านจาก %s เมื่อ %s' % (os.path.basename(SRC),
                                                   datetime.date.today().isoformat()),
               'load': _snap_load, 'notes': notes, 'merged_notes': merged_notes},
              io.open(SNAP_SRC, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

refresh_team_stats()
# ── ข้อความบนหน้าเว็บต้องพูดถึงผังปัจจุบัน ไม่ใช่ผังตอนที่สแน็ปช็อตถูกเก็บ ──
# สแน็ปช็อตของผู้ดูแลเป็นบันทึกย้อนหลัง แก้ไม่ได้ แต่เอามาขึ้นหน้าเว็บดิบ ๆ ไม่ได้เหมือนกัน
# เพราะหลังจากนั้นเราย้ายห้องไปหลายรอบ คนอ่านจะเจอเลขห้องที่ไม่ตรงกับตารางข้างล่าง
if not HAVE_SRC:
    # ① บันทึกการรวมห้อง — อ่านจากห้องที่ถือตอนสอบอยู่จริงตอนนี้
    #    ไม่เขียนห้องต้นทางอีกแล้ว เพราะห้องต้นทางเป็นของผังผู้ดูแล ไม่ใช่ของเรา
    _m = []
    for _k in sorted(rooms):
        _d, _t, _r = _k.split('|')
        if not any(c.get('merged') for c in rooms[_k]):
            continue
        # เขียนชื่ออาจารย์กับตอนที่ถูกรวมให้ครบ ข้อความ merged ในการ์ดเป็นประโยคกลาง ๆ
        _tch = sorted({str(c.get('teacher') or '') for c in rooms[_k]} - {''})
        _sec = ' และ '.join('%s/%s' % (c['code'], c['sec']) for c in rooms[_k])
        _m.append('รวมห้อง %s %s: %s (%d คน) — %sคุม %s พร้อมกัน'
                  % (_d, _t, rm_name(_r), sum(c['n'] for c in rooms[_k]),
                     (', '.join(_tch) + ' ') if _tch else 'อาจารย์ท่านเดียวกัน',
                     _sec))
    merged_notes = _m

    # ② ห้องที่กันไว้ — เดิมเขียนว่าไม่มีข้อมูลห้องว่างรายครึ่งชั่วโมง ตอนนี้มีแล้วบางส่วน
    _blk = json.load(io.open('../_data/room_blocks_2-2569.json', encoding='utf-8'))
    _win = ' · '.join('%s %s %s-%s' % (w['room'], w['date'], w['from'], w['to'])
                      for w in _blk.get('blocked_windows', []))
    _fix = []
    for _n in notes:
        if 'ห้องว่างทั้งวัน' in _n:
            _n = _n.replace(
                'ไม่มีข้อมูลตารางห้อง/ห้องว่างรายครึ่งชั่วโมง จึงถือว่าห้องว่างทั้งวัน',
                'ถือว่าห้องว่างทั้งวัน ยกเว้นช่วงที่ผู้ดูแลแจ้งว่าใช้ไม่ได้' +
                (' (%s)' % _win if _win else ''))
        if _n.startswith('ห้อง:'):
            _used = sorted({a.split('|')[2] for a in rooms if not a.split('|')[2].startswith('online')})
            _n = ('ห้อง: ใช้จริงรอบนี้ %d ห้อง ทั้งหมดอยู่โซน PS · '
                  'ไม่ใช้ PSB1101 (ปิดทั้งภาคการศึกษา) · ไม่ใช้ PSB1301 (ที่นั่งสอบยังไม่ยืนยัน) · '
                  'ไม่ใช้ห้องคณะเศรษฐศาสตร์ทั้ง 4 ห้อง · เผื่อเว้นห้องละ 2 ที่' % len(_used))
        if _n.startswith('สรุป:'):
            continue        # ตัวเลขของผังผู้ดูแล ไม่ใช่ของผังนี้ — หน้าเว็บมีตัวเลขจริงอยู่แล้ว
        _fix.append(_n)
    notes = _fix

# ชื่อคนช่วยคุมของผู้จ่ายข้อสอบ ต้องเป็นคนที่ "มาจริง" ไม่ใช่เจ้าของใบตามร่างที่ล็อก
# กติกาว่าห้องไหนได้คนช่วย (โควตาคน - อาจารย์ - พนักงานที่จัดให้ และช่วงนั้นมีห้องเดียว)
# คำนวณไว้ตั้งแต่ก่อนรู้ผล optimizer จึงยังถูกอยู่ แต่ "ชื่อ" ตอนนั้นมาจากใบก่อนแลกเวร
# ถ้าไม่ตามมาแก้ ใบเซ็นชื่อหน้างานกับเมลถึงอาจารย์จะขึ้นชื่อคนที่ไม่ได้มา
_dist_now = collections.defaultdict(list)
for _d in duties:
    if _d['role'] == 'dist':
        _dist_now[(_d['date'], _d['time'])].append(pname[_d['pid']])
for _k, _cs in rooms.items():
    _date, _time, _rm = _k.split('|')
    for _c in _cs:
        if _c.get('distHelp') and _dist_now.get((_date, _time)):
            _c['distHelp'] = ' , '.join(sorted(set(_dist_now[(_date, _time)])))

DATA = {'round': ROUND, 'generated': datetime.date.today().isoformat(),
        'cellHistory': True,
        'summary': {'rooms': len(rooms), 'slots': len(slots), 'duties': len(duties),
                    'counted': len(duties), 'cap': 3,
                    'swaps': sum(1 for d in duties if d.get('swapped')),
                    'added': 0, 'ext': 0},
        'addedSections': [], 'days': days, 'slots': slots,
        'stackCols': ['จ.-P1','จ.-P2','จ.-P3','อ.-P1','อ.-P2','อ.-P3','พ.-P1','พ.-P2','พ.-P3',
                      'พฤ.-P1','พฤ.-P2','พฤ.-P3','ศ.-P1','ศ.-P2','ศ.-P3','ส.-P1','ส.-P2','ส.-P3',
                      'อา.-P1','อา.-P2','อา.-P3'],
        'people': sorted(people, key=lambda p: p['name']),
        'duties': duties, 'rooms': rooms,
        'problems': [n for n in notes if n.startswith('ไม่รวม')] + merged_notes + OPEN_CLASH,
        'roomBldg': {}, 'distBldg': {}, 'unavail': unavail,
        # ห้องที่มีชื่อเรียกจริงของตัวเอง — หน้าเว็บขึ้นชื่อแทนรหัสภายใน
        # ใบคำสั่งกับตารางสอบเรียกห้องนี้ว่าห้องประชุมใหญ่มาตั้งแต่ต้น
        # ถ้าหน้าเว็บยังขึ้น AUD50 คนจะนึกว่าเป็นคนละห้องกัน
        'roomNames': ROOM_NAMES,
        'swaps': [{'name': pname[d['pid']], 'from': d['fromName'], 'date': d['date'],
                   'time': d['time'], 'role': d['role']}
                  for d in duties if d.get('swapped')],
        'clash': [], 'extRooms': [],
        'engDuties': eng_duties, 'engClash': eng_clash,
        'notices': merged_notes + OPEN_CLASH, 'assumptions': notes + merged_notes,
        'teamStats': teamStats, 'teacherFrom': REG_TERM}
json.dump(DATA, open('web_data_mid.json', 'w', encoding='utf-8'), ensure_ascii=False)

# ── ตรวจกับร่างที่ล็อกไว้ ──
# ถ้ารอบนี้ล็อกแล้ว ตัวเลขสแตคบนหน้าเว็บต้องเท่ากับที่ตรึงไว้ทุกช่อง ไม่ว่าจะแลกกันไปกี่ใบ
if os.path.exists('locked_mid.json'):
    _L = json.load(io.open('locked_mid.json', encoding='utf-8'))
    if _L['round'] == ROUND:
        _bn = {p['name']: p for p in people}
        # เวรที่เพิ่มหลังล็อกเป็นงานใหม่จริง ไม่ใช่การแลก จึงต้องขยับสแตคได้
        # แต่ขยับได้ "เท่าจำนวนใบที่เพิ่ม" เท่านั้น ส่วนเกินกว่านั้นยังเป็นข้อผิดพลาด
        # ช่องรายวัน-ช่วงก็ขยับได้เฉพาะช่องของใบที่เพิ่ม ช่องอื่นต้องนิ่งสนิท
        _CELL = {'P1': 0, 'P2': 1, 'P3': 2}
        _plus = collections.Counter()
        _pcell = collections.defaultdict(collections.Counter)
        _inlock = {(_x['email'], _x['date'], _x['start'], _x.get('room') or '')
                   for _x in _L['duties']}
        for _d in (OUT['duties'] if OPTIMIZED else []):
            if not _d.get('addedAfterLock'):
                continue
            if (_d['email'], _d['date'], _d['start'],
                    _d.get('room') or '') in _inlock:
                continue               # ล็อกใหม่ไปแล้ว ตัวเลขที่ตรึงไว้รวมใบนี้อยู่แล้ว
            _nm = email2name.get(_d['email'], '')
            _plus[_nm] += 1
            _wd = datetime.date.fromisoformat(_d['date']).weekday()
            _pcell[_nm][_wd * 3 + _CELL[_d['period']]] += 1
        _off = []
        for _s in _L['stack']:
            _p = _bn.get(_s['name'])
            if not _p:
                _off.append('%s: ไม่มีในหน้าเว็บ' % _s['name']); continue
            _n = _plus.get(_s['name'], 0)
            for _f in ('roundProctor', 'roundDist', 'roundOpener', 'roundTotal', 'stackAfter'):
                _want = (_s[_f] or 0) + (_n if _f in ('roundProctor', 'roundTotal',
                                                      'stackAfter') else 0)
                if (_p[_f] or 0) != _want:
                    _off.append('%s %s: ล็อกไว้ %s%s ≠ หน้าเว็บ %s'
                                % (_s['name'], _f, _s[_f],
                                   ' (+%d ใบที่เพิ่มหลังล็อก)' % _n if _n and _want != _s[_f] else '',
                                   _p[_f]))
            _wantc = list(_s['cells']['after'])
            for _i, _c in _pcell.get(_s['name'], {}).items():
                _wantc[_i] += _c
            if _p['after'] != _wantc:
                _off.append('%s: ช่องสแตครายวัน-ช่วงไม่ตรงกับที่ล็อก' % _s['name'])
        if _off:
            raise SystemExit('สแตคบนหน้าเว็บไม่ตรงกับร่างที่ล็อก — การแลกเวรต้องไม่ขยับสแตค:\n  '
                             + '\n  '.join(_off))
        print('สแตคตรงกับร่างที่ล็อกเมื่อ %s ทุกช่อง (%d คน)' % (_L['locked_at'], len(_L['stack'])))

# ── ตรวจกับหน้า "ภาระรายคน" ──
got = collections.Counter()
for (n_, role_), v in stackGot.items(): got[(pid[n_], role_)] = v
bad = []
for r in load:
    n = str(r['ชื่อ']).strip()
    for role, col in (('proctor', 'คุมสอบ'), ('dist', 'จ่ายข้อสอบ'), ('opener', 'เปิดห้อง')):
        plus = sum(1 for w, *_ in EXTRA_PROCTOR if w == n and role == 'proctor')
        if got[(pid[n], role)] != (r[col] or 0) + plus:
            bad.append('%s %s: แฟ้ม %s ≠ นับได้ %d' % (n, col, r[col], got[(pid[n], role)]))
have = {(c['code'], c['sec']) for v in rooms.values() for c in v if c['teacher']}
allsec = {(c['code'], c['sec']) for v in rooms.values() for c in v}
print('ชื่อวิชา %d/%d ตอน · อาจารย์คนเดียวลงชื่อได้เลย %d · ต้องถามก่อน %d'
      % (len({(c['code'], c['sec']) for v in rooms.values() for c in v if c['name']}),
         len(allsec), len(have), len(need_ask)))
for k, d, t, rm, ti, ls in need_ask:
    print('   %s/%s  %s %s %-8s %s → %s' % (k[0], k[1], d, t, rm, ti[:34], ' · '.join(ls)))
print('คน %d · เวร %d · ห้อง %d · ช่วงสอบ %d · วัน %d'
      % (len(people), len(duties), len(place), len(slots),
         len({s['date'] for s in slots})))
if OPTIMIZED: bad = []        # โหมด optimizer ตั้งใจให้ต่างจากแฟ้ม จึงไม่เทียบ
print('ตรงกับหน้าภาระรายคน' if not bad else 'ไม่ตรง:\n  ' + '\n  '.join(bad))
