# -*- coding: utf-8 -*-
"""ตารางจริงหลังแลก = ร่างที่ล็อก + ใบยกเวร + ย้ายห้องที่ผู้ดูแลสั่ง

อ่าน  locked_mid.json (ร่างทางการ) + handovers_mid.json (ชั้นแลกเวร)
เขียน final_duties_mid.json      ตารางจริง ใช้ดูและใช้ตรวจ
      opt_output_MID.final.json  รูปร่างเดียวกับผลจัดร่าง แต่เจ้าของใบเป็นคนหลังแลก
                                 ตัวสร้างหน้าเว็บและใบคำสั่งหยิบแฟ้มนี้ถ้ามี

⛔ ไม่แตะสแตค — สแตคของรอบนี้อยู่ใน locked_mid.json ที่เดียว
   ท้ายงานมีการตรวจซ้ำว่าจำนวนเวรต่อคน "ตามร่างที่ล็อก" ไม่ขยับแม้แต่คนเดียว

กติกาที่ด่านนี้บังคับ (ตามหลักที่ตกลงไว้ในบรีฟแอพแลกเวร)
  • ผู้รับต้องไม่มีเวรอื่นในช่วงเดียวกัน เว้นแต่ผู้ดูแลสั่ง Allow_Overlap
  • เวรคุมสอบยกให้คนที่คุมสอบไม่ได้ไม่ได้ (ชนะชล เปิดห้องอย่างเดียว)
  • เวรจ่ายข้อสอบควรอยู่ใน pool เดิม เว้นแต่ผู้ดูแลสั่ง Allow_Outside_Pool
  • ใบที่ยังไม่ 'ตกลงแล้ว' ไม่ย้ายเวร แต่รายงานไว้ว่าค้างอยู่กี่ใบ

รัน: python3 apply_handovers_mid.py
"""
import json, io, os, re, copy, datetime, collections

ROUND = '2/2569-MID'
LOCK = json.load(io.open('locked_mid.json', encoding='utf-8'))
HAND = json.load(io.open('handovers_mid.json', encoding='utf-8'))
if LOCK['round'] != ROUND or HAND.get('round') != ROUND:
    raise SystemExit('คนละรอบกัน: ล็อก %s · ใบยกเวร %s' % (LOCK['round'], HAND.get('round')))

STACK = {s['email']: s for s in LOCK['stack']}
NAME = {s['email']: s['name'] for s in LOCK['stack']}
# อาจารย์ไม่ได้อยู่ในตารางสแตค แต่ยกเวรวิชาตัวเองได้ จึงเก็บชื่อจากใบเวรด้วย
for d in LOCK['duties']:
    NAME.setdefault(d['email'], d['name'])
BY_NAME = collections.defaultdict(list)
for em, n in NAME.items():
    BY_NAME[n].append(em)

duties = [dict(d, owner=d['email'], swapped=False, fromEmail='', fromName='')
          for d in LOCK['duties']]
BY_ID = {d['id']: d for d in duties}

# ช่วงที่แต่ละคน "ติดอยู่แล้ว" — ใช้กันรับซ้อน ขยับตามทุกครั้งที่ย้ายเวรสำเร็จ
busy = collections.defaultdict(set)
for d in duties:
    busy[(d['owner'], d['date'])].add(d['period'])


def find_email(h, field_email, field_name):
    em = str(h.get(field_email) or '').strip()
    if em:
        return em, ''
    n = str(h.get(field_name) or '').strip()
    if not n:
        return '', 'ไม่ได้บอกว่าใคร'
    short = n.split()[0]
    hit = BY_NAME.get(short, [])
    if len(hit) == 1:
        return hit[0], ''
    return '', ('ไม่รู้จักชื่อ %s' % short if not hit
                else 'ชื่อ %s ซ้ำกัน %d คน ต้องใส่อีเมล' % (short, len(hit)))


def pick(h, frm):
    """หาใบเวรที่ใบยกเวรนี้พูดถึง"""
    if h.get('Duty_ID'):
        d = BY_ID.get(h['Duty_ID'])
        if not d:
            return None, 'ไม่มีรหัสใบเวร %s' % h['Duty_ID']
        if d['owner'] != frm:
            return None, 'ใบ %s ตอนนี้เป็นของ %s ไม่ใช่ %s' % (
                h['Duty_ID'], NAME.get(d['owner'], d['owner']), NAME.get(frm, frm))
        return d, ''
    txt = str(h.get('Duty') or '')
    cand = [d for d in duties if d['owner'] == frm and d['date'] == h.get('Exam_Date')
            and d['period'] == h.get('Period')]
    want = re.search(r'(\d{6})/(\d{3})', txt)
    if want:
        cand = [d for d in cand if d['course'] == want.group(1) and d['sec'] == want.group(2)]
    elif 'จ่ายข้อสอบ' in txt:
        cand = [d for d in cand if d['role'] == 'จ่ายข้อสอบ']
    elif 'เปิดห้อง' in txt:
        cand = [d for d in cand if d['role'] == 'เปิดห้อง']
    if not cand:
        return None, 'หาใบเวรนี้ในร่างที่ล็อกไม่เจอ'
    if len(cand) > 1:
        return None, 'ตรงกับใบเวร %d ใบ ต้องระบุ Duty_ID' % len(cand)
    return cand[0], ''


DONE = ('ตกลงแล้ว', 'แลกสำเร็จ', 'รับแทนสำเร็จ')
applied, refused, waiting = [], [], []
pending = [h for h in HAND['handovers']]
for h in list(pending):
    if str(h.get('Status') or '').strip() not in DONE:
        waiting.append(h)
        pending.remove(h)

# ── สลับหน้าที่กันในช่วงเดียวกัน ──
# การยกทางเดียวทำไม่ได้ เพราะตอนตรวจทีละใบ อีกฝ่ายยังถือเวรเดิมอยู่ จึงชนกันเองเสมอ
# คู่ที่อ้าง Swap_With หากันจึงต้องย้ายพร้อมกันทีเดียว แล้วค่อยตรวจว่าปลายทางถูกต้อง
# ต้องลองใหม่ทุกรอบของการยกทอด เพราะเจ้าของใบอาจเพิ่งเปลี่ยนมือในรอบก่อนหน้า
# สแตคไม่ขยับอยู่แล้ว เพราะนับจากเจ้าของตามร่างที่ล็อก ไม่ใช่เจ้าของหลังแลก
swapped_pairs = []

def try_swaps():
    by_did = {d['id']: d for d in duties}
    n = 0
    for h in list(pending):
        other_id = h.get('Swap_With')
        if not other_id or h not in pending:
            continue
        mate = next((x for x in pending if x.get('Duty_ID') == other_id
                     and x.get('Swap_With') == h.get('Duty_ID')), None)
        if not mate:
            continue
        dA, dB = by_did.get(h['Duty_ID']), by_did.get(other_id)
        if not dA or not dB:
            continue
        aFrm, _ = find_email(h, 'From_Email', 'From_Name')
        aTo, _ = find_email(h, 'To_Email', 'To_Name')
        bFrm, _ = find_email(mate, 'From_Email', 'From_Name')
        bTo, _ = find_email(mate, 'To_Email', 'To_Name')
        if not (aFrm and aTo and bFrm and bTo):
            continue
        if (dA['date'], dA['period']) != (dB['date'], dB['period']):
            continue
        if dA['owner'] != aFrm or dB['owner'] != bFrm:
            continue          # ทอดก่อนหน้ายังไม่ลง รอบถัดไปค่อยลองใหม่
        if aTo != bFrm or bTo != aFrm:
            continue
        ok = True
        for d, to in ((dA, aTo), (dB, bTo)):
            st = STACK.get(to)
            if d['role'] == 'คุมสอบ' and st and not st['canProctor']:
                ok = False
            if d['role'] == 'จ่ายข้อสอบ' and st and not st['inDistPool'] \
               and not h.get('Allow_Outside_Pool'):
                ok = False
        if not ok:
            continue          # ปล่อยให้วนรอบปกติปฏิเสธพร้อมเหตุผลที่อ่านออก
        for d, to in ((dA, aTo), (dB, bTo)):
            # ต้องอ้างเจ้าของ "ตามร่างที่ล็อก" ไม่ใช่คนที่ถืออยู่ระหว่างทาง
            # เพราะสแตคถูกนับเข้าที่ fromEmail ถ้าชี้ผิด สแตคจะย้ายไปอยู่กับคนกลาง
            d['fromEmail'] = d['email']
            d['fromName'] = NAME.get(d['email'], '')
            d['owner'] = to
            d['swapped'] = True
        applied.append((h, dA))
        applied.append((mate, dB))
        swapped_pairs.append((h, mate))
        pending.remove(h)
        pending.remove(mate)
        n += 1
    return n

# ยกต่อกันเป็นทอด ๆ: ใบที่สองหาเวรไม่เจอถ้าทำรอบเดียว จึงวนจนกว่าจะไม่มีอะไรขยับ
for _ in range(6):
    try_swaps()
    again = []
    for h in pending:
        frm, why = find_email(h, 'From_Email', 'From_Name')
        if not frm:
            again.append((h, 'ผู้ยกเวร: ' + why)); continue
        to, why = find_email(h, 'To_Email', 'To_Name')
        if not to:
            again.append((h, 'ผู้รับ: ' + why)); continue
        d, why = pick(h, frm)
        if not d:
            again.append((h, why)); continue
        if to == frm:
            again.append((h, 'ผู้ยกกับผู้รับเป็นคนเดียวกัน')); continue
        st = STACK.get(to)
        if d['role'] == 'คุมสอบ' and st and not st['canProctor']:
            again.append((h, '%s คุมสอบไม่ได้ (เปิดห้องอย่างเดียว)' % NAME.get(to, to))); continue
        if d['role'] == 'จ่ายข้อสอบ' and st and not st['inDistPool'] \
           and not h.get('Allow_Outside_Pool'):
            again.append((h, '%s ไม่ได้อยู่ใน pool จ่ายข้อสอบ' % NAME.get(to, to))); continue
        if d['period'] in busy[(to, d['date'])] and not h.get('Allow_Overlap'):
            again.append((h, '%s ติดเวรอื่นในช่วงเดียวกัน' % NAME.get(to, to))); continue
        d['owner'] = to
        d['swapped'] = True
        d['fromEmail'] = d['email']
        d['fromName'] = NAME.get(d['email'], '')
        busy[(to, d['date'])].add(d['period'])
        if not any(x['owner'] == frm and x['date'] == d['date'] and x['period'] == d['period']
                   for x in duties):
            busy[(frm, d['date'])].discard(d['period'])
        applied.append((h, d))
    if len(again) == len(pending):
        refused = again
        break
    pending = [h for h, _ in again]
    refused = again

# ── เลิกใช้ห้องทั้งช่วง — ทุกใบเวรในห้องนั้นย้ายตามผังไปพร้อมกัน ──
# ไฟล์เดียวกับที่ apply_room_moves_mid.py ใช้ย้ายผังห้อง ต้องอ่านจากที่เดียวกัน
# ไม่งั้นผังชี้ห้องหนึ่ง ใบเวรชี้อีกห้องหนึ่ง แล้ว build_web_mid.py จะฟ้อง
# ร่างที่ล็อกไม่ถูกแก้ ที่เปลี่ยนคือตารางจริง เหมือนการยกเวรทุกประการ
_RM = '../_data/room_moves_after_lock_2-2569.json'
slot_moved = []
if os.path.exists(_RM):
    for mv in json.load(io.open(_RM, encoding='utf-8'))['moves']:
        hit = [d for d in duties if d['date'] == mv['date']
               and d['start'] == mv['start'] and d['room'] == mv['from']]
        if not hit:
            # ร่างที่ล็อกถูกเขียนใหม่หลังย้ายไปแล้ว — ปลายทางถือใบเวรอยู่ ถือว่าเสร็จ
            if any(d['date'] == mv['date'] and d['start'] == mv['start']
                   and d['room'] == mv['to'] for d in duties):
                continue
            raise SystemExit('เลิกใช้ห้อง: หาใบเวรใน %s %s %s ไม่เจอ'
                             % (mv['date'], mv['start'], mv['from']))
        for d in hit:
            d['movedFrom'] = d['room']
            d['room'] = mv['to']
        slot_moved.append((mv, len(hit)))
    for mv, n in slot_moved:
        print('   เลิกใช้ห้อง %s %s %s → %s (%d ใบ)'
              % (mv['date'], mv['start'], mv['from'], mv['to'], n))

# ── ยกทั้งตอนไปวันหรือเวลาอื่น — ใบเวรของห้องนั้นไปด้วยทั้งหมด ──
# ผังห้องถูกยกไปแล้วโดย apply_room_moves_mid.py ใบเวรต้องตามไปวันเดียวกัน
# ไม่งั้นจะมีคนไปยืนเฝ้าห้องในวันที่ไม่มีการสอบ และวันใหม่จะไม่มีใครคุม
# ร่างที่ล็อกยังเก็บวันเดิมไว้ ผู้ดูแลจะไปแก้ร่างตารางสอบทีหลังเอง
slot_moved = []
if os.path.exists(_RM):
    for mv in json.load(io.open(_RM, encoding='utf-8')).get('slot_moves', []):
        f, t = mv['from'], mv['to']
        hit = [d for d in duties if d['date'] == f['date']
               and d['start'] == f['start'] and d['room'] == f['room']]
        if not hit:
            if any(d['date'] == t['date'] and d['start'] == t['start']
                   and d['room'] == t['room'] for d in duties):
                continue
            raise SystemExit('ยกตอนสอบ: หาใบเวรใน %s %s %s ไม่เจอ'
                             % (f['date'], f['start'], f['room']))
        wd = datetime.date.fromisoformat(t['date']).isoweekday()
        per = 'P1' if t['start'] < '12:00' else ('P2' if t['start'] < '15:30' else 'P3')
        for d in hit:
            # วันใหม่คนเดิมต้องว่าง กติกาหนึ่งเวรต่อวันยังใช้อยู่
            clash = [o for o in duties if o is not d and o['owner'] == d['owner']
                     and o['date'] == t['date']]
            if clash and not mv.get('Allow_Overlap'):
                raise SystemExit('ยกตอนสอบ: %s มีเวรวันที่ %s อยู่แล้ว (%s %s)'
                                 % (NAME.get(d['owner'], d['owner']), t['date'],
                                    clash[0]['start'], clash[0]['role']))
            d['movedFromSlot'] = '%s %s %s' % (d['date'], d['start'], d['room'])
            d.update(date=t['date'], start=t['start'], end=t['end'],
                     period=per, weekday=wd, room=t['room'])
        slot_moved.append((mv, len(hit)))
    for mv, n in slot_moved:
        print('   ยกทั้งตอน %s/%s %s %s → %s %s (%d ใบ)'
              % (mv['course'], mv['sec'], mv['from']['date'], mv['from']['start'],
                 mv['to']['date'], mv['to']['start'], n))

# ── ย้ายห้องรายคน — คนเดิม ช่วงเดิม เปลี่ยนแค่ห้อง ไม่ใช่การยกเวร ──
moved = []
for mv in HAND.get('room_moves', []):
    em, why = find_email(mv, 'Email', 'Name')
    if not em:
        raise SystemExit('ย้ายห้อง: ' + why)
    hit = [d for d in duties if d['owner'] == em and d['date'] == mv['Exam_Date']
           and d['start'] == mv['Start_Time'] and d['room'] == mv['From_Room']
           and d['role'] == 'คุมสอบ']
    if len(hit) != 1:
        raise SystemExit('ย้ายห้อง %s %s %s: เจอใบเวรที่ตรง %d ใบ'
                         % (mv.get('Name'), mv['Exam_Date'], mv['From_Room'], len(hit)))
    d = hit[0]
    d['movedFrom'] = d['room']
    d['room'] = mv['To_Room']
    moved.append(mv)

# ── เวรที่เพิ่มขึ้นใหม่หลังล็อก — ไม่ใช่การแลก แต่เป็นงานที่เพิ่งเกิด ──
# อยู่ในร่างฐาน (apply_extra_duties_mid.py เขียนไว้) แต่ไม่มีในร่างที่ล็อก
# ถ้าไม่หยิบมาด้วย ตารางจริงจะไม่มีใบพวกนี้ แล้วห้องนั้นจะไม่มีใครคุม
# ใบพวกนี้ "ขยับสแตค +1 จริง" จึงไม่เข้าด่านตรวจว่าสแตคไม่ขยับด้านล่าง
# สแตคชุดใหม่จะถูกตรึงตอน freeze_mid.py --relock ไม่ใช่ที่นี่
_BASE = json.load(io.open('opt_output_MID.json', encoding='utf-8'))
_maxseq = max([d.get('seq', 0) for d in duties] or [0])
extra = []
for i, d in enumerate(x for x in _BASE['duties'] if x.get('addedAfterLock')):
    if any(o['email'] == d['email'] and o['date'] == d['date']
           and o['start'] == d['start'] and o.get('room') == d.get('room')
           for o in duties):
        continue                       # ล็อกใหม่ไปแล้ว ใบนี้อยู่ในร่างที่ล็อกเรียบร้อย
    row = dict(d, owner=d['email'], swapped=False, fromEmail='', fromName='',
               id='DTY-%s-EXT%03d' % (ROUND, i + 1), seq=_maxseq + i + 1,
               name=NAME.get(d['email'], ''))
    duties.append(row)
    extra.append(row)

# ── ด่านสุดท้าย: สแตคต้องไม่ขยับ ──
# นับจาก "เจ้าของเดิมตามร่างที่ล็อก" ไม่ใช่เจ้าของหลังแลก
ROLE = {'คุมสอบ': 'roundProctor', 'จ่ายข้อสอบ': 'roundDist', 'เปิดห้อง': 'roundOpener'}
got = collections.Counter()
for d in duties:
    if d.get('addedAfterLock'):
        continue                       # งานที่เพิ่งเพิ่ม ไม่ได้อยู่ในตัวเลขที่ล็อกไว้
    f = ROLE.get(d['role'])
    if f:
        got[(d['email'], f)] += 1
bad = ['%s %s: ล็อกไว้ %s ≠ นับได้ %d' % (s['name'], f, s[f], got[(s['email'], f)])
       for s in LOCK['stack'] for f in ('roundProctor', 'roundDist', 'roundOpener')
       if got[(s['email'], f)] != (s[f] or 0)]
if bad:
    raise SystemExit('สแตคขยับ — ต้องไม่เกิดขึ้น:\n  ' + '\n  '.join(bad))

now = datetime.datetime.now().replace(microsecond=0).isoformat()
io.open('final_duties_mid.json', 'w', encoding='utf-8').write(json.dumps({
    'round': ROUND,
    'generated': now,
    'lockedAt': LOCK['locked_at'],
    'note': ['ตารางจริงหลังแลก — สแตคไม่เปลี่ยนตามแฟ้มนี้ อยู่ที่ locked_mid.json',
             'email = เจ้าของตามร่างที่ล็อก (ตัวนับสแตค) · owner = คนที่ทำเวรจริง'],
    'summary': {'duties': len(duties), 'swapped': len(applied),
                'waiting': len(waiting), 'refused': len(refused), 'roomMoves': len(moved),
                'addedAfterLock': len(extra)},
    'duties': duties,
    'waiting': waiting,
    'refused': [{'h': h, 'why': w} for h, w in refused]},
    ensure_ascii=False, indent=1))

# ── แฟ้มรูปร่างเดียวกับผลจัดร่าง แต่เจ้าของเป็นคนหลังแลก ──
OUT = json.load(io.open('opt_output_MID.json', encoding='utf-8'))
fin = copy.deepcopy(OUT)
fin['meta']['source'] = 'opt_output_MID.json + handovers_mid.json'
fin['meta']['locked_at'] = LOCK['locked_at']
fin['meta']['swaps_applied'] = len(applied)
key = lambda d: (d['date'], d['start'], d['role'], str(d.get('room') or ''),
                 str(d.get('sectionKey') or ''), d['email'])
fin['duties'] = []
for d in sorted(duties, key=lambda x: x.get('seq', 0)):
    row = {'email': d['owner'], 'date': d['date'], 'start': d['start'], 'end': d['end'],
           'period': d['period'], 'weekday': d['weekday'], 'role': d['role'],
           'sectionKey': d['sectionKey'], 'room': d['room'], 'zone': d['zone'],
           'dutyId': d['id']}
    if d['swapped']:
        row.update(swapped=True, fromEmail=d['fromEmail'], fromName=d['fromName'])
    if d.get('movedFrom'):
        row['movedFrom'] = d['movedFrom']
    if d.get('movedFromSlot'):
        row['movedFromSlot'] = d['movedFromSlot']
    if d.get('addedAfterLock'):
        row['addedAfterLock'] = True
        row['addedReason'] = d.get('addedReason', '')
    fin['duties'].append(row)
op = {d['date']: d['owner'] for d in duties if d['role'] == 'เปิดห้อง'}
fin['openers'] = [dict(o, email=op.get(o['date'], o['email'])) for o in OUT['openers']]
fin['perPersonLoad'] = dict(collections.Counter(
    d['owner'] for d in duties if d['role'] in ROLE))
io.open('opt_output_MID.final.json', 'w', encoding='utf-8').write(
    json.dumps(fin, ensure_ascii=False, indent=1))

s = json.load(io.open('final_duties_mid.json', encoding='utf-8'))['summary']
print('ตารางจริงหลังแลก: ใบเวร %d · ย้ายสำเร็จ %d · รอคู่รับ %d · ทำไม่ได้ %d · ย้ายห้อง %d'
      % (s['duties'], s['swapped'], s['waiting'], s['refused'], s['roomMoves']))
for h, w in refused:
    print('   ✗ %s %s %-10s %-22s → %-14s %s'
          % (h.get('Exam_Date', ''), h.get('Period', ''), h.get('From_Name', ''),
             h.get('Duty', h.get('Duty_ID', '')), h.get('To_Name', ''), w))
for h in waiting:
    print('   … %s %s %-10s %-22s → %-14s %s'
          % (h.get('Exam_Date', ''), h.get('Period', ''), h.get('From_Name', ''),
             h.get('Duty', h.get('Duty_ID', '')), h.get('To_Name', ''),
             h.get('Status', 'ยังไม่ตกลง')))
for d in extra:
    print('   + เวรเพิ่มหลังล็อก %s %s %s %s (สแตคขยับ +1 ต้องล็อกใหม่)'
          % (d['name'] or d['email'], d['date'], d['start'], d.get('room') or '-'))
print('   สแตคตามร่างที่ล็อกไม่ขยับ (ตรวจครบ %d คน)' % len(LOCK['stack']))
print('   เขียน final_duties_mid.json · opt_output_MID.final.json')
