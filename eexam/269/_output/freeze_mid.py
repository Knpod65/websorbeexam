# -*- coding: utf-8 -*-
"""ล็อกร่างรอบ 2/2569-MID — ตรึงร่างที่ประกาศไปแล้ว ให้เป็นฐานของชั้นแลกเวร

ความจริงของรอบถูกตัดสิน "ตอนกดล็อก" ไม่ใช่คำนวณสดทีหลัง (ยืนยัน 9 ธ.ค. 69)
แฟ้มที่ได้ locked_mid.json คือร่างทางการของรอบนี้ ประกอบด้วย

  • ใบเวรทุกใบ พร้อมรหัสประจำใบ (DTY-2/2569-MID-xxxxxx)
    ชั้นแลกเวรอ้างถึงใบด้วยรหัสนี้ ไม่ใช่ชื่อ-วัน-ช่วง ซึ่งซ้ำกันได้
  • ตัวเลขสแตคของทุกคน ณ เวลาที่ล็อก — ตัวเลขชุดนี้คือตัวที่ใช้จัดเวรรอบถัดไป

⛔ การแลกเวรหลังล็อก "ไม่แตะ" ตัวเลขในแฟ้มนี้
   ใครยกออกก็ยังนับเป็นของคนเดิม ใครรับเข้าก็ไม่ได้นับเพิ่ม (ผู้ดูแลยืนยัน 23 ธ.ค. 69)
   ใบคำสั่ง ใบเบิก และหน้าเว็บจะเดินตาม "ตารางจริงหลังแลก" แต่สแตคอยู่ที่นี่ที่เดียว

⛔ ไม่ optimize ทับหลังล็อก — ร่างประกาศไปแล้ว ทุกคนรู้เวรตัวเองแล้ว
   ล็อกซ้ำต้องใส่ --relock และของเดิมจะถูกเก็บเป็น locked_mid.<เวลา>.json ไว้เทียบ

รัน: python3 freeze_mid.py [--relock]
"""
import json, io, os, sys, hashlib, datetime, shutil

ROUND = '2/2569-MID'
ACTOR = 'pungpoundpound@gmail.com'
OUTF  = 'locked_mid.json'
RELOCK = '--relock' in sys.argv

SRC = ['opt_output_MID.json', 'web_data_mid.json', 'opt_input_MID.json',
       'admin_snapshot_mid.json']

if os.path.exists(OUTF) and not RELOCK:
    d = json.load(io.open(OUTF, encoding='utf-8'))
    raise SystemExit('รอบนี้ล็อกไว้แล้วเมื่อ %s (เวร %d ใบ · คน %d)\n'
                     'ถ้าจะล็อกใหม่จากร่างปัจจุบัน ใส่ --relock\n'
                     '⚠️ ล็อกใหม่แปลว่าสแตคของรอบนี้ถูกคำนวณใหม่ '
                     'ใบที่ยกเวรกันไปแล้วจะอ้างรหัสเดิมไม่ได้'
                     % (d['locked_at'], len(d['duties']), len(d['stack'])))


def sha(p):
    return hashlib.sha256(io.open(p, 'rb').read()).hexdigest()


missing = [p for p in SRC if not os.path.exists(p)]
if missing:
    raise SystemExit('ขาดแฟ้มต้นทาง: %s' % ', '.join(missing))

OUT = json.load(io.open('opt_output_MID.json', encoding='utf-8'))
WEB = json.load(io.open('web_data_mid.json', encoding='utf-8'))
INP = json.load(io.open('opt_input_MID.json', encoding='utf-8'))

if OUT['meta']['session'] != ROUND or WEB['round'] != ROUND:
    raise SystemExit('คนละรอบกัน: ผลจัดร่าง %s · หน้าเว็บ %s'
                     % (OUT['meta']['session'], WEB['round']))

# หน้าเว็บที่เผยแพร่ต้องตรงกับร่างที่กำลังจะล็อก ไม่งั้นคนเห็นคนละอย่างกับที่ตรึง
page = io.open('_web_mid.html', encoding='utf-8').read()
want = 'const DATA = ' + json.dumps(WEB, ensure_ascii=False)
if want not in page and want + ';' not in page:
    raise SystemExit('หน้าเว็บ _web_mid.html ไม่ตรงกับ web_data_mid.json — '
                     'รัน inject_web_data_mid.py ก่อนล็อก')

# ── ชื่อสั้นต่ออีเมล ใช้ชุดเดียวกับหน้าเว็บ ──
_PRE = ('นางสาว', 'นาง', 'นาย', 'ผศ.ดร.', 'รศ.ดร.', 'อ.ดร.', 'ผศ.', 'รศ.', 'อ.', 'ดร.')
_ALIAS = {'พีชชา': 'พิชชา'}


def fn(n):
    n = str(n or '').strip()
    for q in _PRE:
        if n.startswith(q):
            n = n[len(q):].strip()
            break
    return n.split()[0] if n.split() else ''


name_of, full_of, kind_of = {}, {}, {}
for em, c in INP['contacts'].items():
    em = em.strip()
    name_of[em] = _ALIAS.get(fn(c.get('Name')), fn(c.get('Name')))
    full_of[em] = str(c.get('Name') or '').strip()
    kind_of[em] = 'faculty' if c.get('Type') == 'faculty' else 'staff'

# ── ① ใบเวรทุกใบ พร้อมรหัสประจำใบ ──
# seq = ลำดับเดิมในผลจัดร่าง เก็บไว้เพื่อให้ตารางหลังแลกเรียงเหมือนเดิมได้
# (ถ้าเรียงตามรหัสใบ ลำดับเวรบนหน้าเว็บจะสลับไปทั้งหน้าทั้งที่ไม่มีใครแลกอะไรเลย)
_seq = {id(d): i for i, d in enumerate(OUT['duties'])}
# เรียงด้วยคีย์ที่ไม่ขึ้นกับลำดับในแฟ้มผลจัดร่าง เพื่อให้รหัสเดิมได้รหัสเดิมเสมอ
# ใบที่เพิ่มหลังล็อกต่อท้ายเสมอ ไม่งั้นมันจะแทรกกลางแล้วรหัสใบที่ตามมาเลื่อนทั้งแถบ
# ชั้นแลกเวรอ้างใบด้วยรหัส ใบยกเวรที่ตกลงกันไปแล้วจะชี้ผิดใบทันที
# ใบที่เพิ่มหลังล็อกเรียงตามลำดับที่ถูกเพิ่มเข้ามา (seq) ไม่ใช่ตามวัน-ห้อง-อีเมล
# ไม่งั้นใบที่เพิ่มทีหลังจะแทรกหน้าใบที่เพิ่มก่อน แล้วรหัสของใบก่อนก็เลื่อนอีก
def key(d):
    if d.get('addedAfterLock'):
        return (1, '', '', '', '', '', '', _seq[id(d)])
    return (0, d['date'], d['start'], d['role'], str(d.get('room') or ''),
            str(d.get('sectionKey') or ''), d['email'], 0)


duties = []
for i, d in enumerate(sorted(OUT['duties'], key=key), 1):
    kk = str(d.get('sectionKey') or '').split('|')
    duties.append({
        'id': 'DTY-%s-%06d' % (ROUND, i), 'seq': _seq[id(d)],
        'email': d['email'], 'name': name_of.get(d['email'], ''),
        'kind': kind_of.get(d['email'], ''),
        'date': d['date'], 'start': d['start'], 'end': d['end'],
        'period': d['period'], 'weekday': d['weekday'],
        'role': d['role'], 'room': d.get('room') or '', 'zone': d.get('zone') or '',
        'sectionKey': d.get('sectionKey') or '',
        'course': kk[1] if len(kk) > 2 else '', 'sec': kk[2] if len(kk) > 2 else ''})

unknown = sorted({d['email'] for d in duties if not d['name']})
if unknown:
    raise SystemExit('ไม่รู้จักอีเมลในผลจัดร่าง: %s' % ', '.join(unknown))

# ── ② สแตค ณ เวลาที่ล็อก ──
# ตัวเลขเอาจากหน้าเว็บที่ประกาศไปแล้ว (ตัวเดียวกับที่ทุกคนเห็น) แล้วเติมอีเมลให้
# หน้าเว็บตั้งใจไม่มีอีเมล เพราะเป็นหน้าสาธารณะ แฟ้มล็อกอยู่ในเครื่องจึงเก็บได้
email_of = {}
for em, n in name_of.items():
    if kind_of[em] == 'staff' and n:
        email_of.setdefault(n, []).append(em)

stack = []
for p in WEB['people']:
    hit = email_of.get(p['name'], [])
    if len(hit) != 1:
        raise SystemExit('หาอีเมลของ %s ไม่ได้แบบชัดเจน (เจอ %d รายการ)'
                         % (p['name'], len(hit)))
    stack.append({
        'email': hit[0], 'name': p['name'], 'fullName': full_of[hit[0]],
        'isNew': p['isNew'], 'canProctor': p['canProctor'], 'inDistPool': p['inDistPool'],
        'stackBefore': p['stackBefore'], 'stackAfter': p['stackAfter'],
        'distBefore': p['distBefore'], 'distAfter': p['distAfter'],
        'roundProctor': p['roundProctor'], 'roundDist': p['roundDist'],
        'roundOpener': p['roundOpener'], 'roundTotal': p['roundTotal'],
        'cells': {'before': p['before'], 'after': p['after']}})

# ใบเวรของพนักงานต้องรวมได้เท่ากับภาระรายคนบนหน้าเว็บ ไม่งั้นแปลว่าตรึงคนละชุดกัน
ROLE = {'คุมสอบ': 'roundProctor', 'จ่ายข้อสอบ': 'roundDist', 'เปิดห้อง': 'roundOpener'}
got = {}
for d in duties:
    f = ROLE.get(d['role'])
    if f:
        got[(d['email'], f)] = got.get((d['email'], f), 0) + 1
bad = []
for s in stack:
    for f in ('roundProctor', 'roundDist', 'roundOpener'):
        # เปิดห้องในผลจัดร่างลงไว้ช่วงเดียวต่อวันอยู่แล้ว จึงเทียบตรง ๆ ได้
        if got.get((s['email'], f), 0) != (s[f] or 0):
            bad.append('%s %s: หน้าเว็บ %s ≠ ใบเวร %d'
                       % (s['name'], f, s[f], got.get((s['email'], f), 0)))
if bad:
    raise SystemExit('ใบเวรกับภาระรายคนไม่ตรงกัน:\n  ' + '\n  '.join(bad))

now = datetime.datetime.now().replace(microsecond=0).isoformat()
if os.path.exists(OUTF):
    keep = 'locked_mid.%s.json' % json.load(io.open(OUTF, encoding='utf-8'))['locked_at'].replace(':', '')
    shutil.copy2(OUTF, keep)
    print('เก็บแฟ้มล็อกเดิมไว้ที่ %s' % keep)

doc = {
    'round': ROUND,
    'locked_at': now,
    'locked_by': ACTOR,
    'note': [
        'ร่างทางการของรอบนี้ — ตรึงตอนผู้ดูแลกดล็อก ไม่คำนวณสดทีหลัง',
        'การแลกเวรหลังล็อกไม่เปลี่ยนตัวเลขสแตคในแฟ้มนี้ ไม่ว่าจะยกกันเองหรือผู้ดูแลสั่ง',
        'ใบคำสั่ง ใบเบิก สรุปเงินสด และหน้าเว็บ เดินตามตารางจริงหลังแลก (final_duties_mid.json)',
        'สแตคของรอบถัดไปอ่านจาก stack ในแฟ้มนี้เท่านั้น',
        'ล็อกใหม่ด้วย --relock เท่ากับคำนวณสแตคของรอบนี้ใหม่ทั้งชุด'],
    'source': {p: sha(p) for p in SRC},
    'page': {'_web_mid.html': sha('_web_mid.html')},
    'summary': {
        'duties': len(duties),
        'staffDuties': sum(1 for d in duties if d['role'] in ROLE),
        'คุมสอบ': sum(1 for d in duties if d['role'] == 'คุมสอบ'),
        'จ่ายข้อสอบ': sum(1 for d in duties if d['role'] == 'จ่ายข้อสอบ'),
        'เปิดห้อง': sum(1 for d in duties if d['role'] == 'เปิดห้อง'),
        'อาจารย์คุมวิชาตนเอง': sum(1 for d in duties if d['role'] == 'อาจารย์คุมวิชาตนเอง'),
        'people': len(stack), 'rooms': len(OUT['allocations']), 'slots': len(OUT['slots'])},
    'duties': duties,
    'stack': stack,
    'teamStats': WEB['teamStats']}

io.open(OUTF, 'w', encoding='utf-8').write(
    json.dumps(doc, ensure_ascii=False, indent=1))

s = doc['summary']
print('🔒 ล็อกร่าง %s เมื่อ %s' % (ROUND, now))
print('   ใบเวร %d ใบ (คุมสอบ %d · จ่ายข้อสอบ %d · เปิดห้อง %d · อาจารย์คุมวิชาตนเอง %d)'
      % (s['duties'], s['คุมสอบ'], s['จ่ายข้อสอบ'], s['เปิดห้อง'], s['อาจารย์คุมวิชาตนเอง']))
print('   ตรึงสแตค %d คน · สแตครวมหลังล็อก %d–%d ใบ'
      % (s['people'], min(x['stackAfter'] for x in stack),
         max(x['stackAfter'] for x in stack)))
print('   รหัสใบเวร %s … %s' % (duties[0]['id'], duties[-1]['id']))
print('   เขียน %s' % OUTF)
