#!/usr/bin/env python3
"""สร้างไฟล์พรีวิวจากไฟล์จริง — Index + Style + App + ตัวปลอมของ google.script.run

รันจากโฟลเดอร์ _preview:  python3 build.py
ได้ผลเป็น app.html เปิดในเบราว์เซอร์ได้เลย ไม่ต้องมี Google Sheets

ข้อมูลเป็นของสมมุติ แต่เอาวัน/ช่วงเวลาจริงจากผลการนำเข้ามาใช้ เพื่อให้หน้าจอ
เจอสภาพเดียวกับของจริง (วันเว้นวัน ช่วงบ่ายเยอะ ฯลฯ)
"""
import io, json, os, re, random

HERE = os.path.dirname(os.path.abspath(__file__))
SRC  = os.path.dirname(HERE)

def read(name):
    return io.open(os.path.join(SRC, name), encoding='utf-8').read()

stub = json.load(io.open(os.path.join(HERE, 'stub.json'), encoding='utf-8'))

# ── ปั้นเวรตัวอย่างให้ "ฉัน" และให้คนอื่น ────────────────────────────────
ME      = stub['my']['subject']['email']
PEOPLE  = stub['people']
SLOTS   = stub['etl']['slots']
SECTIONS = ['127101-001', '127105-002', '127210-002', '127312-001',
            '128401-001', '126101-004', '127410-001', '127101-003']
ROOMS   = ['PSB1101', 'PSB1102', 'PSB1301', 'AUD50', 'ECB2201', 'ECB2301']
# เวลาสอบจริง — ตั้งใจใส่ให้มีคาบที่ "เริ่มในช่วงหนึ่งแต่ลากข้ามไปอีกช่วง"
# เพื่อพิสูจน์ว่าการเช็คว่าง ใช้เวลาจริง ไม่ใช่ตัวช่วง
REAL_TIME = {
    'P1': [('08:00', '11:00'), ('09:00', '12:00')],
    'P2': [('12:00', '15:00'), ('13:00', '16:00')],
    'P3': [('15:30', '18:30'), ('16:00', '18:00')],
}

random.seed(7)

def wd_of(iso):
    import datetime
    y, m, d = [int(x) for x in iso.split('-')]
    return datetime.date(y, m, d).isoweekday()

duties, seq = [], 0
def mk(email, slot, role, status, section=None, room=None, timeidx=0):
    global seq
    seq += 1
    s, e = REAL_TIME[slot['period']][timeidx % len(REAL_TIME[slot['period']])]
    return {
        'id': 'DTY-1/2569-FINAL-%06d' % (100 + seq),
        'date': slot['date'], 'period': slot['period'],
        'start': s, 'end': e,
        'periodText': {'P1': 'เช้า', 'P2': 'บ่าย', 'P3': 'เย็น'}[slot['period']] + ' ' + s + '–' + e,
        'weekday': wd_of(slot['date']), 'role': role,
        'section': section if section is not None else random.choice(SECTIONS),
        'room': room if room is not None else random.choice(ROOMS),
        'status': status, 'source': 'draft', 'owner': email,
    }

# เวรของฉัน — ครบทุกสภาพที่หน้าจอต้องรับมือ
mine_plan = [
    (0, 'คุมสอบ',      'ยืนยันแล้ว'),      # ยกให้ไม่ได้จนกว่าจะถอนคำยืนยัน
    (1, 'คุมสอบ',      'รอยืนยัน'),        # ยกให้ได้
    (3, 'จ่ายข้อสอบ',  'รอยืนยัน'),        # ยกให้ได้เฉพาะคนใน pool
    (4, 'คุมสอบ',      'รอคู่แลกตอบ'),     # มีคำขอค้าง
    (5, 'คุมสอบ',      'รอยืนยัน'),        # เย็นวันจันทร์
    (6, 'เปิดห้อง',    'รอยืนยัน'),        # ยกได้เฉพาะผู้เปิดห้อง ทั้งวัน
]
for idx, role, st in mine_plan:
    sl = SLOTS[idx % len(SLOTS)]
    duties.append(mk(ME, sl, role, st,
                     section='—' if role != 'คุมสอบ' else None,
                     room='ห้องพักเจ้าหน้าที่' if role == 'จ่ายข้อสอบ' else
                          ('อาคารรัฐศาสตร์' if role == 'เปิดห้อง' else None)))

# เวรของคนอื่น — ให้ฝั่งขวาของตารางเทียบมีของจริงให้ดู
others = {}
for i, p in enumerate(PEOPLE):
    if p['email'] == ME:
        continue
    picks = random.sample(range(len(SLOTS)), k=min(3, len(SLOTS)))
    rows = []
    for j, sidx in enumerate(picks):
        # เว้นให้บางคนว่างตรงกับเวรของฉันพอดี จะได้เห็นช่องเขียว
        if i % 3 == 0 and sidx == 1:
            continue
        rows.append(mk(p['email'], SLOTS[sidx], 'คุมสอบ', 'ยืนยันแล้ว', timeidx=j))
    others[p['email']] = rows

stub['my']['duties'] = duties
stub['my']['stack']['kind'] = 'draft'
stub['my']['stack']['label'] = 'stack ร่าง (ใช้จัดเวรรอบหน้า)'
stub['my']['actualLoad'] = {'total': len(duties), 'label': 'ตารางงานจริงตอนนี้'}
stub['my']['sessionStatus'] = 'Swap'
stub['_others'] = others
stub['_me'] = ME
stub['_stamp'] = '1'

# ── stack ตัวอย่าง: คนเก่า + คนใหม่ ให้เห็นส่วนต่างจากไม้บรรทัดทำงาน ──
_SUPPLY = {'7|P1': 11, '3|P2': 10, '7|P3': 8, '1|P3': 7,
           '4|P2': 6, '1|P1': 5, '6|P3': 4, '6|P2': 1}
_sup_total = sum(_SUPPLY.values())
_shares = {k: v / _sup_total for k, v in _SUPPLY.items()}
_median = sorted((16 + i * 2) / 6 for i in range(7))[3]

_stack = []
for i, p in enumerate(PEOPLE):
    if i < 7:
        rounds, total = 6, 16 + i * 2
    elif i < 9:
        rounds, total = 0, 0                      # คนใหม่เอี่ยม
    else:
        rounds, total = 4, 9 + i
    ref = _median * rounds
    # กระจายงานตามสัดส่วนจริง แล้วบิดให้บางคนเบ้ เพื่อให้เห็นคอลัมน์ "ความเบ้"
    byCell, left = {}, total
    for j, (k, sh) in enumerate(sorted(_shares.items(), key=lambda x: -x[1])):
        bias = 1.8 if (i in (2, 5) and k in ('7|P3', '6|P3')) else 1.0
        byCell[k] = min(left, int(round(total * sh * bias)))
        left -= byCell[k]
    if left > 0:
        byCell['7|P1'] = byCell.get('7|P1', 0) + left
    gapCell = {k: byCell.get(k, 0) - ref * _shares[k] for k in _shares}
    gapTotal = total - ref
    shape = [gapCell[k] - gapTotal * _shares[k] for k in _shares]
    skew = round((sum(x * x for x in shape) / len(shape)) ** 0.5, 2)
    worst = max(shape, key=abs)
    worstCell = [k for k in _shares if abs(gapCell[k] - gapTotal * _shares[k] - worst) < 1e-9][0]
    _stack.append({
        'email': p['email'], 'name': p['name'], 'unit': p['unit'],
        'total': total, 'rounds': rounds, 'ref': round(ref, 2),
        'gapTotal': round(gapTotal, 1), 'skew': skew,
        'worstGap': round(worst, 2), 'worstCell': worstCell,
        'fairIndex': round((total + 2 * _median) / (rounds + 2), 2),
        'isNew': rounds < 2, 'byCell': byCell, 'gapCell': gapCell,
        'weekendPct': (41 if i in (1, 4) else 22 + i % 9),
        'eveningPct': 25 + i % 7,
    })
_stack.sort(key=lambda r: r['gapTotal'])
stub['admin']['stack'] = _stack
# รายตอนในการ์ดตัดสินใจ — จำลองเคส 128403 ที่ต้องเลือกทับรายตอน
for ch in stub['etl']['choices']:
    if ch['code'] == '128403':
        ch['rows'] = [
            {'key':'1/2569-FINAL|128403|001|000','sec':'001','lab':'000','mode':'self_arranged',
             'students':38,'date':'2026-11-01','start':'15:30','end':'18:30',
             'dateSource':'Regular_Exam_Schedule','include':False,'override':'','assumed':False},
            {'key':'1/2569-FINAL|128403|002|000','sec':'002','lab':'000','mode':'central',
             'students':34,'date':'2026-11-01','start':'15:30','end':'18:30',
             'dateSource':'Regular_Exam_Schedule','include':True,'override':'','assumed':False}]
    else:
        ch.setdefault('rows', [])

stub['admin']['sessionStatus'] = 'Swap'
stub['admin']['confirmDeadline'] = '2026-10-18 16:00'
stub['admin']['swapDeadline'] = '2026-10-24 23:59'
stub['admin']['counts']['duties'] = 0
stub['admin']['fairness'] = {
    'teamRate': round(_median, 2), 'graceRounds': 2,
    'weights': {'cell': 40, 'weekday': 12, 'period': 8, 'total': 10},
    'shares': _shares, 'activeCells': len(_SUPPLY), 'supplyTotal': _sup_total}

# วันไม่ว่างของบางคน — ให้เห็นช่องแดง "แจ้งไม่ว่าง" ในตารางฝั่งขวา
leave_owner = [p['email'] for p in PEOPLE if p['email'] != ME][1]
stub['_unavail'] = {leave_owner: [{'date': SLOTS[1]['date'], 'period': SLOTS[1]['period'],
                                   'reason': 'ติดสอน'}]}

# ── ตัวปลอมของ google.script.run ────────────────────────────────────────
# กฎฝั่งนี้เลียนแบบ giveCheck_ ใน Swap.js แบบย่อ พอให้กดดูได้ครบทุกทาง
SHIM = r'''
<script>
(function(){
  var PV = __PV__;
  var ME = PV._me, OTH = PV._others, UNAV = PV._unavail||{};
  var SET = {}; PV.people.forEach(function(p){ SET[p.email]=p; });

  function mins(t){ return Number(t.slice(0,2))*60+Number(t.slice(3,5)); }
  function dutyOf(id){ var r=null; PV.my.duties.forEach(function(d){ if(d.id===id) r=d; }); return r; }
  function theirs(e){ return OTH[e]||[]; }
  function leaveOf(e){ return UNAV[e]||[]; }

  function giveCheck(duty, email){
    var p=SET[email]; if(!p) return ['block','ไม่พบคนนี้ในรายชื่อ',''];
    if(email===duty.owner) return ['block','เป็นเวรของคนนี้อยู่แล้ว',''];
    var nm=p.name;
    if(duty.role==='เปิดห้อง'){
      if(!p.opener) return ['block',nm+' ไม่ได้อยู่ในรอบหมุนเวียนผู้เปิดห้อง',
        'เวรเปิดห้องยกให้ได้เฉพาะผู้เปิดห้องด้วยกันเท่านั้น'];
      var any=theirs(email).filter(function(d){return d.date===duty.date;});
      if(any.length) return ['block',nm+' ไม่ว่างทั้งวัน — มีเวรอยู่แล้ว '+any.length+' รายการ',
        'เวรเปิดห้องนับเป็นงานทั้งวัน จึงต้องยกให้คนที่ว่างทั้งวัน'];
      return ['ok','ยกเวรเปิดห้อง "ทั้งวัน" ให้ '+nm,''];
    }
    if(duty.role==='จ่ายข้อสอบ'&&!p.pool)
      return ['block',nm+' ไม่ได้อยู่ในกลุ่มผู้จ่ายข้อสอบ',
        'เวรจ่ายข้อสอบยกให้ได้เฉพาะคนในกลุ่มจ่ายข้อสอบเท่านั้น'];
    if(duty.role==='อาจารย์คุมวิชาตนเอง'&&p.type!=='faculty')
      return ['block',nm+' เป็นพนักงาน — รับเวรที่อาจารย์คุมวิชาของตนเองไม่ได้',
        'เวรแบบนี้ยกให้อาจารย์ท่านอื่นได้ทุกท่าน แต่ยกให้พนักงานไม่ได้'];
    if(duty.role==='คุมสอบ'&&p.type!=='faculty'&&!p.invig)
      return ['block',nm+' ไม่มีสิทธิ์คุมสอบ (ตั้งค่าไว้ว่าคุมสอบไม่ได้)',
        'บางคนรับหน้าที่เปิดห้องอย่างเดียว ให้เลือกคนอื่นที่คุมสอบได้'];
    var lv=leaveOf(email).filter(function(u){return u.date===duty.date&&(!u.period||u.period===duty.period);});
    if(lv.length) return ['block',nm+' แจ้งไม่ว่างวันนี้ไว้แล้ว ('+lv[0].reason+')',
      'เลือกคนอื่น หรือให้เจ้าตัวแก้วันไม่ว่างของตัวเองก่อน'];
    var a1=mins(duty.start), a2=mins(duty.end), clash=null;
    theirs(email).forEach(function(d){
      if(d.date!==duty.date) return;
      if(a1<mins(d.end)&&mins(d.start)<a2) clash=d;
    });
    if(clash) return ['block',nm+' ไม่ว่างช่วงนี้ — มีเวร '+clash.role+' '+clash.start+'–'+clash.end+' ซึ่งทับเวลากัน',
      'เวลาสอบจริงของสองรายการนี้ทับกัน จึงรับพร้อมกันไม่ได้'];
    var day=theirs(email).filter(function(d){return d.date===duty.date;});
    if(day.length+1>=3) return ['warn',nm+' จะมีเวรครบ 3 ช่วงในวันเดียว',
      'ยกให้ได้ เพราะการยกเวรเป็นความสมัครใจของผู้รับ แต่ถือว่าหนักสำหรับวันเดียว'];
    if(duty.weekday>=6) return ['warn',nm+' ว่างและรับได้ · เวรนี้เป็นวันเสาร์-อาทิตย์',
      'ยกให้ได้ แต่ระบบจะนับเข้าสัดส่วนวันหยุดของผู้รับในตารางงานจริง'];
    return ['ok',nm+' ว่างช่วงนี้และมีสิทธิ์รับเวร'+duty.role,''];
  }

  function canOffer(d){
    if(d.status==='ยืนยันแล้ว') return ['block',
      'ยืนยันแล้ว — การยืนยันคือการยอมรับเวรที่ได้รับมอบหมาย',
      'ถ้าจำเป็นต้องยกให้จริง กด "ถอนคำยืนยัน" ที่การ์ดใบนี้ก่อน แล้วจึงยกให้ได้'];
    if(d.status==='รอคู่แลกตอบ'||d.status==='ประกาศแลก'||d.status==='มีคำขอเข้ามา')
      return ['block','เวรใบนี้มีคำขอค้างอยู่แล้ว','รอให้คำขอเดิมจบ หรือกดยกเลิกคำขอเดิมก่อน'];
    return ['ok','',''];
  }

  var MAP={
    apiWhoAmI:function(){return PV.who;}, apiListSessions:function(){return PV.sessions;},
    apiGetState:function(){return PV.etl;}, apiGetMyData:function(){return PV.my;},
    apiGetAdminData:function(){return PV.admin;}, apiGetRooms:function(){return PV.rooms;},
    apiGetUnavailability:function(){return PV.leave;}, apiGetIssues:function(){return PV.issues;},
    apiListPeople:function(){return PV.people;}, apiGetTourSeen:function(){return PV.tour;},
    apiMarkTourSeen:function(){return true;}, apiGetAuditLog:function(){return [];},

    apiGetGiveCandidates:function(a){
      var d=dutyOf(a[2]); if(!d) throw new Error('ไม่พบเวร');
      var off=canOffer(d);
      var list=PV.people.filter(function(p){return p.email!==d.owner;}).map(function(p){
        var v=giveCheck(d,p.email);
        return {email:p.email,name:p.name,unit:p.unit,type:p.type,
          typeLabel:p.type==='faculty'?'อาจารย์':'พนักงาน',
          verdict:v[0],reason:v[1],fix:v[2],
          dutiesThatDay:theirs(p.email).filter(function(x){return x.date===d.date;}).length};
      });
      var rk={ok:0,warn:1,block:2};
      list.sort(function(x,y){ return rk[x.verdict]-rk[y.verdict]||x.dutiesThatDay-y.dutiesThatDay; });
      return {duty:d,canOffer:off[0]!=='block',offerReason:off[1],offerFix:off[2],
        candidates:list,
        countOk:list.filter(function(x){return x.verdict==='ok';}).length,
        countWarn:list.filter(function(x){return x.verdict==='warn';}).length,
        countBlock:list.filter(function(x){return x.verdict==='block';}).length};
    },
    apiGetPersonGrid:function(a){
      var email=a[2], d=dutyOf(a[3]), p=SET[email]||{};
      var v=d?giveCheck(d,email):['block','',''];
      return {email:email,name:p.name||email,type:p.type||'support',unit:p.unit||'',
        duties:theirs(email),unavailable:leaveOf(email),
        target:d?{date:d.date,period:d.period,verdict:v[0],reason:v[1],fix:v[2]}:null};
    },
    apiGetLiveStamp:function(){ return {stamp:String(PV._stamp||'1'), at:'2026-10-22 09:14:02'}; },
    apiGetExamBoard:function(){
      var slots={},all=[];
      PV.my.duties.forEach(function(d){ all.push(d); });
      Object.keys(OTH).forEach(function(e){ OTH[e].forEach(function(d){ all.push(d); }); });
      var FLY=['ประกาศแลก','รอคู่แลกตอบ','มีคำขอเข้ามา','รอAdminอนุมัติ'];
      var SHORT={'คุมสอบ':'คุม','จ่ายข้อสอบ':'จ่ายข้อสอบ','เปิดห้อง':'เปิดห้อง'};
      all.forEach(function(d){
        var k=d.date+'|'+d.start+'|'+d.end;
        if(!slots[k]) slots[k]={key:k,date:d.date,start:d.start,end:d.end,period:d.period,
          weekday:d.weekday,periodText:d.periodText,sections:{},rooms:{},people:[],inFlight:0};
        var s=slots[k];
        if(d.section&&d.section!=='—') s.sections[d.section]=1;
        if(d.room) s.rooms[d.room]=1;
        var fly=FLY.indexOf(d.status)>=0; if(fly) s.inFlight++;
        var p=SET[d.owner]||{};
        s.people.push({dutyId:d.id,role:d.role,roleShort:SHORT[d.role]||d.role,
          section:d.section,room:d.room,email:d.owner,name:(p.name||d.owner),
          settled:!fly,handingOver:fly,
          handoverNote:fly?'กำลังหาคนรับแทน — ยังเป็นเวรของเขาจนกว่าจะเลือกผู้รับ':'',
          volunteers:fly?2:0,
          status:d.status,confirmed:d.status==='ยืนยันแล้ว',
          mine:d.owner===ME});
      });
      var list=Object.keys(slots).map(function(k){
        var s=slots[k];
        s.sections=Object.keys(s.sections).sort(); s.rooms=Object.keys(s.rooms).sort();
        s.people.sort(function(a,b){ return (a.settled===b.settled)?0:(a.settled?-1:1); });
        s.settledCount=s.people.filter(function(p){return p.settled;}).length;
        s.confirmedCount=s.people.filter(function(p){return p.confirmed;}).length;
        s.handingOverCount=s.people.filter(function(p){return p.handingOver;}).length;
        return s;
      }).sort(function(a,b){ return a.date.localeCompare(b.date)||a.start.localeCompare(b.start); });
      return {session:PV.my.session,sessionStatus:'Swap',stamp:String(PV._stamp||'1'),
        builtAt:'2026-10-22 09:14:02',slots:list,
        totals:{slots:list.length,duties:all.length,
          settled:list.reduce(function(a,s){return a+s.settledCount;},0),
          confirmed:list.reduce(function(a,s){return a+s.confirmedCount;},0),
          handingOver:list.reduce(function(a,s){return a+s.handingOverCount;},0)},
        fromCache:false,me:ME};
    },
    apiPreviewOptimizer:function(){
      return {session:PV.my.session,dryRun:true,slots:10,allocations:60,duties:128,
        staffNeeded:78,perPersonCap:3,peopleUsed:30,minPerPerson:3,maxPerPerson:4,
        problems:[{code:'FACULTY_DOUBLE_BOOKED',key:'fac1@cmu.ac.th@2026-10-21',
          detail:'ผศ.ดร.ไพลิน ภูนิษาพันธุ์ เป็นเจ้าของหลายตอนที่สอบพร้อมกัน 2026-10-21 12:00–15:00 · ห้อง AUD50 จึงต้องใช้พนักงานคุมแทน'},
          {code:'FACULTY_DOUBLE_BOOKED',key:'fac2@cmu.ac.th@2026-10-25',
          detail:'อ.ดร.Matthew Robson เป็นเจ้าของหลายตอนที่สอบพร้อมกัน 2026-10-25 08:00–11:00 · ห้อง PSB1302 จึงต้องใช้พนักงานคุมแทน'}]};
    },
    apiGetSwapBoard:function(){
      var out=[];
      var other=PV.people.filter(function(p){return p.email!==ME;})[0];
      var sample=OTH[other.email]&&OTH[other.email][0];
      if(sample){
        var v=giveCheck(sample,ME);
        out.push({swapId:'SWP-DEMO01',dutyId:sample.id,from:other.email,fromName:other.name,
          isMine:false,date:sample.date,period:sample.period,periodText:sample.periodText,
          role:sample.role,section:sample.section,room:sample.room,
          message:'ติดงานราชการครับ ใครว่างช่วงนี้ช่วยรับแทนได้ไหมครับ',
          volunteerCount:2,iVolunteered:(PV._volunteered||false),volunteers:[],
          canTake:v[0]!=='block',verdict:v[0],reason:v[1],fix:v[2]});
      }
      // ประกาศของเราเอง — มีคนยกมือ 3 คน ให้เห็นหน้าจอ "เลือกผู้รับ"
      var mineDuty=PV.my.duties[3];
      if(mineDuty){
        var cands=PV.people.filter(function(p){return p.email!==ME;}).slice(0,3);
        out.push({swapId:'SWP-DEMO02',dutyId:mineDuty.id,from:ME,
          fromName:(SET[ME]||{}).name||ME,isMine:true,
          date:mineDuty.date,period:mineDuty.period,periodText:mineDuty.periodText,
          role:mineDuty.role,section:mineDuty.section,room:mineDuty.room,
          message:'ติดประชุมด่วนครับ ขอคนช่วยรับแทน',
          volunteerCount:cands.length,iVolunteered:false,
          volunteers:cands.map(function(p,i){
            var c=giveCheck(mineDuty,p.email);
            return {email:p.email,name:p.name,type:p.type,
              typeLabel:p.type==='faculty'?'อาจารย์':'พนักงาน',
              message:['ว่างครับ ยินดีช่วย','รับได้ค่ะ','ผมรับแทนได้ครับ'][i]||'',
              at:'2026-10-22 0'+(8+i)+':1'+i,
              verdict:c[0],reason:c[1],fix:c[2],
              dutiesThatDay:theirs(p.email).filter(function(x){return x.date===mineDuty.date;}).length};
          }),
          canTake:false,verdict:'block',reason:'เป็นประกาศของคุณเอง',fix:''});
      }
      return out;
    }
  };

  function runner(){
    var ok=null,fail=null,args=[];
    var o={withSuccessHandler:function(f){ok=f;return o;},withFailureHandler:function(f){fail=f;return o;}};
    Object.keys(MAP).forEach(function(nm){
      o[nm]=function(){
        var a=Array.prototype.slice.call(arguments);
        setTimeout(function(){
          try{ ok&&ok({ok:true,data:MAP[nm](a)}); }
          catch(e){ ok&&ok({ok:false,error:e.message}); }
        },80);
      };
    });
    return new Proxy(o,{get:function(t,k){ if(k in t) return t[k];
      return function(){ setTimeout(function(){
        ok&&ok({ok:false,error:'พรีวิว — ปุ่มนี้ต้องต่อกับ Google Sheets จริงถึงจะทำงาน'}); },80); }; }});
  }
  Object.defineProperty(window,'google',{get:function(){return {script:{get run(){return runner();}}};}});
})();
</script>
'''

index = read('Index.html')
style = read('Style.html')
app   = read('App.html')

html = index
html = html.replace("<?!= include('Style'); ?>", style)
html = html.replace("<?!= include('App'); ?>", SHIM.replace('__PV__', json.dumps(stub, ensure_ascii=False)) + app)
html = re.sub(r'<\?!?=?.*?\?>', '', html, flags=re.S)

# ป้ายบอกให้ชัดว่านี่คือพรีวิว ไม่ใช่ข้อมูลจริง
html = html.replace('<body>', '<body><div style="background:#1B2A4A;color:#fff;'
    'font:600 12px/1.6 Sarabun,sans-serif;text-align:center;padding:5px 10px">'
    'พรีวิว — ข้อมูลตัวอย่าง ไม่ใช่ข้อมูลจริง · ปุ่มที่เขียนข้อมูลจะขึ้นข้อความแจ้งแทน</div>', 1)

io.open(os.path.join(HERE, 'app.html'), 'w', encoding='utf-8').write(html)
print('เขียน app.html แล้ว %d bytes · เวรตัวอย่าง %d ใบ · คน %d คน'
      % (len(html), len(duties), len(PEOPLE)))
