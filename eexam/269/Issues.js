/**
 * Issues.js — ภาษากลางของ "ความเสี่ยงและปัญหา" ทั้งระบบ
 *
 * ทุกขั้นตอนพูดภาษาเดียวกัน: ETL · ห้อง · คน · จัดร่าง · ยืนยัน · ล็อก · ยกเวร · ปิดตาราง
 * ไม่มีข้อความเตือนลอย ๆ กระจัดกระจายอีก ทุกอย่างลง System_Issues
 *
 * 3 ระดับเท่านั้น ใช้เหมือนกันหมด
 *   BLOCK  ไปต่อไม่ได้ ต้องแก้ก่อน (หรือ Admin กดรับทราบเพื่อยอมให้ผ่านเป็นราย ๆ)
 *   WARN   ไปต่อได้ แต่ต้องรู้และควรดู
 *   INFO   บอกให้ทราบเฉย ๆ
 */

const SEV = { BLOCK: 'BLOCK', WARN: 'WARN', INFO: 'INFO' };

/**
 * รหัสปัญหามาตรฐาน — เพิ่มได้ แต่ห้ามเปลี่ยนความหมายของรหัสเดิม
 * แต่ละตัวบอกชัดว่า "อะไรไม่พอ/อะไรผิด" และ "ทำยังไงต่อ"
 */
const ISSUE = {
  /* ── ด่านแรก · ETL ── */
  ETL_NO_SCHEDULE:      { sev: SEV.BLOCK, stage: 'etl',   title: 'ตอนนี้ไม่มีวันเวลาสอบ',
    fix: 'ให้ทะเบียนกำหนดวันเวลา หรือให้อาจารย์ระบุใน e-EXAM แล้วดึงข้อมูลใหม่' },
  ETL_CHOICE_PENDING:   { sev: SEV.BLOCK, stage: 'etl',   title: 'วิชาที่ตอบไม่ตรงกันยังไม่ได้เลือก',
    fix: 'เลือกว่าจะยึดกลุ่ม central หรือ other ในหน้าด่านแรก ขั้นที่ ③' },
  ETL_EXTRA_INCOMPLETE: { sev: SEV.BLOCK, stage: 'etl',   title: 'ตอนเพิ่มยังกรอกไม่ครบ',
    fix: 'กรอกวันสอบและจำนวนคนนั่ง onsite ให้ครบใน ETL_Extra_Sections' },
  ETL_DATE_OUT_OF_WINDOW: { sev: SEV.WARN, stage: 'etl',  title: 'วันสอบอยู่นอกช่วงสอบทางการ',
    fix: 'ยืนยันกับทะเบียนว่าจะจัดวันนี้จริงไหม ถ้าจริงให้ขยายช่วงสอบของรอบนี้' },
  ETL_STUDENT_CLASH:    { sev: SEV.BLOCK, stage: 'etl',   title: 'นักศึกษามีสอบซ้อนกัน',
    fix: 'ย้ายวันสอบของวิชาใดวิชาหนึ่ง หรือจัดสอบชดเชยให้นักศึกษาคนนั้น' },
  ETL_STUDENTS_MISSING: { sev: SEV.WARN, stage: 'etl',    title: 'ตอนนี้ไม่มีจำนวนนักศึกษา',
    fix: 'ตรวจว่าทะเบียนส่งข้อมูลครบไหม ถ้าไม่มีคนสอบจริงให้คัดตอนนี้ออก' },
  ETL_STALE_SOURCE:     { sev: SEV.WARN, stage: 'etl',    title: 'ต้นทางเปลี่ยนหลังจากเราตัดสินใจไปแล้ว',
    fix: 'ดูว่าที่เปลี่ยนกระทบคำตัดสินเดิมไหม ถ้ากระทบให้ทบทวนใหม่' },

  /* ── ห้องสอบ ── */
  ROOM_SEATS_SHORT:     { sev: SEV.BLOCK, stage: 'rooms', title: 'ที่นั่งไม่พอในช่วงเวลานี้',
    fix: 'เพิ่มห้อง ยืมห้องคณะอื่น หรือย้ายบางตอนไปช่วงอื่น' },
  ROOM_COUNT_SHORT:     { sev: SEV.BLOCK, stage: 'rooms', title: 'จำนวนห้องไม่พอ',
    fix: 'ที่นั่งรวมอาจพอ แต่ห้องไม่พอเพราะ 1 ตอน = 1 ห้อง — ต้องเพิ่มห้องหรือย้ายตอนไปช่วงอื่น' },
  ROOM_SPLIT_CROSS_ZONE:{ sev: SEV.BLOCK, stage: 'rooms', title: 'ต้องแยกห้องข้ามโซนอาคาร',
    fix: 'หาห้องเพิ่มในโซนเดียวกัน หรือยืนยันว่ายอมให้เดินข้ามโซน' },
  ROOM_NO_AVAILABILITY: { sev: SEV.WARN, stage: 'rooms',  title: 'ห้องนี้ยังไม่มีตารางว่าง',
    fix: 'กด "สร้าง/เติมตารางว่าง" แล้วติ๊กช่วงที่ใช้ได้' },
  ROOM_NO_CAPACITY:     { sev: SEV.BLOCK, stage: 'rooms', title: 'ห้องนี้ยังไม่ได้ใส่จำนวนที่นั่งสอบ',
    fix: 'กรอก Exam_Capacity (ที่นั่งแบบเว้นที่) ให้ห้องนี้' },

  /* ── คนและสิทธิ์ ── */
  STAFF_SHORT:          { sev: SEV.BLOCK, stage: 'optimize', title: 'พนักงานคุมสอบไม่พอในช่วงนี้',
    fix: 'ขอให้อาจารย์มาช่วยคุม ลดจำนวนห้องโดยย้ายตอนไปช่วงอื่น หรือเพิ่มคนเข้ารอบ' },
  DIST_POOL_SHORT:      { sev: SEV.BLOCK, stage: 'optimize', title: 'ผู้จ่ายข้อสอบไม่พอ',
    fix: 'pool มี 8 คนและทำได้วันละ 1 งาน — เพิ่มคนเข้า pool หรือลดจำนวนช่วงสอบต่อวัน' },
  FACULTY_DOUBLE_BOOKED: { sev: SEV.WARN, stage: 'optimize',
    title: 'อาจารย์คนเดียวมีวิชาสอบพร้อมกันหลายห้อง',
    fix: 'อาจารย์อยู่ได้ห้องเดียว ระบบจึงเติมพนักงานคุมแทนในห้องที่เหลือ\n' +
         'ถ้าไม่ถูกต้อง ให้แก้ผู้รับผิดชอบวิชา หรือย้ายตอนใดตอนหนึ่งไปช่วงอื่น' },
  OPENER_NOT_SET:       { sev: SEV.WARN, stage: 'people',   title: 'ยังไม่ได้ตั้งผู้เปิดห้อง',
    fix: 'ตั้งผู้เปิดห้องหมุนเวียน 2 คนในหน้าจัดการคน' },
  PEOPLE_SETTINGS_EMPTY:{ sev: SEV.BLOCK, stage: 'people',  title: 'ยังไม่ได้ตั้งค่ารายคน',
    fix: 'รัน "ตั้งค่ารายคนเริ่มต้น" เพื่อกำหนดว่าใครคุมสอบได้ ใครอยู่ pool จ่ายข้อสอบ' },
  STACK_BASELINE_EMPTY: { sev: SEV.WARN, stage: 'people',   title: 'ยังไม่มีประวัติ stack',
    fix: 'วางตารางความถี่ลง Stack_Frequency_Input แล้วกดแปลง — ไม่งั้นการกระจายงานจะไม่เป็นธรรม' },
  UNAVAILABLE_CONFLICT: { sev: SEV.BLOCK, stage: 'optimize', title: 'จัดเวรให้คนที่แจ้งไม่ว่าง',
    fix: 'เปลี่ยนคน หรือให้เจ้าตัวยืนยันว่ามาได้จริง' },

  /* ── จัดร่างและเวร ── */
  DUTY_ORPHANED:        { sev: SEV.BLOCK, stage: 'optimize', title: 'มีเวรที่ชี้ไปยังตารางสอบที่ไม่มีแล้ว',
    fix: 'จัดร่างใหม่เพื่อให้เวรตรงกับตารางสอบปัจจุบัน — เวรเดิมจะถูกตีตราแทนที่ ไม่ถูกลบ' },
  DUTY_OVER_DAY_CAP:    { sev: SEV.WARN, stage: 'optimize', title: 'มีคนได้เวรเกิน 1 งานในวันเดียว',
    fix: 'กฎคือ 1 งาน/วัน — ถ้าจำเป็นจริงให้กดรับทราบเป็นราย ๆ' },
  DUTY_ADJACENT:        { sev: SEV.INFO, stage: 'optimize',  title: 'มีเวรติดกันหรือวันติดกัน',
    fix: 'เป็นแค่ข้อสังเกต ระบบพยายามเลี่ยงให้แล้ว' },
  SCHEDULE_CHANGED:     { sev: SEV.BLOCK, stage: 'optimize', title: 'ตารางสอบเปลี่ยนหลังจัดร่างแล้ว',
    fix: 'จัดร่างใหม่ — เวรที่ไม่กระทบจะคงเดิม เวรที่กระทบจะถูกแทนที่และแจ้งเจ้าตัว' },

  /* ── ยืนยันและล็อก ── */
  CONFIRM_PENDING:      { sev: SEV.WARN, stage: 'lock',   title: 'ยังมีคนไม่ยืนยันตารางร่าง',
    fix: 'ติดตามคนที่ยังไม่ยืนยัน หรือล็อกไปเลยถ้าถึงเส้นตายแล้ว' },
  FLAG_PENDING:         { sev: SEV.BLOCK, stage: 'lock',  title: 'ยังมีคนแจ้งติดขัดค้างอยู่',
    fix: 'แก้ร่างให้คนที่แจ้งติดขัดก่อนล็อก' }
};

/** บันทึกปัญหาหนึ่งเรื่อง — ถ้าเรื่องเดิมยังค้างอยู่จะอัปเดตแทนการสร้างซ้ำ */
function raiseIssue_(session, code, entityType, entityKey, detail) {
  const spec = ISSUE[code];
  if (!spec) throw new Error('ไม่รู้จักรหัสปัญหา: ' + code);
  const db = getDb_();
  const sh = db.getSheetByName('System_Issues');
  if (!sh) return null;

  const v = sh.getDataRange().getValues();
  const h = v[0].map(String);
  const col = {};
  h.forEach(function (n, i) { col[n] = i; });

  for (let i = 1; i < v.length; i++) {
    if (String(v[i][col.Session_ID]).trim() !== session) continue;
    if (String(v[i][col.Code]).trim() !== code) continue;
    if (String(v[i][col.Entity_Key]).trim() !== String(entityKey || '')) continue;
    if (String(v[i][col.Status]).trim() === 'resolved') continue;
    sh.getRange(i + 1, col.Detail + 1).setValue(detail || '');
    sh.getRange(i + 1, col.Detected_At + 1).setValue(now_());
    return String(v[i][col.Issue_ID]);
  }

  const id = 'ISS-' + Utilities.getUuid().slice(0, 8);
  sh.appendRow([id, session, spec.stage, spec.sev, code, spec.title, detail || '',
    entityType || '', String(entityKey || ''), spec.fix, 'open', now_(), '', '', '']);
  return id;
}

/** ปิดปัญหาที่แก้แล้ว — ใช้ตอนคำนวณใหม่แล้วพบว่าหายไปแล้ว */
function resolveIssues_(session, code, keepKeys) {
  const sh = getDb_().getSheetByName('System_Issues');
  if (!sh || sh.getLastRow() < 2) return 0;
  const v = sh.getDataRange().getValues();
  const h = v[0].map(String);
  const col = {};
  h.forEach(function (n, i) { col[n] = i; });
  const keep = {};
  (keepKeys || []).forEach(function (k) { keep[String(k)] = true; });

  let n = 0;
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][col.Session_ID]).trim() !== session) continue;
    if (String(v[i][col.Code]).trim() !== code) continue;
    if (String(v[i][col.Status]).trim() !== 'open') continue;
    if (keep[String(v[i][col.Entity_Key]).trim()]) continue;
    sh.getRange(i + 1, col.Status + 1).setValue('resolved');
    sh.getRange(i + 1, col.Resolved_By + 1).setValue('system');
    sh.getRange(i + 1, col.Resolved_At + 1).setValue(now_());
    sh.getRange(i + 1, col.Resolve_Note + 1).setValue('คำนวณใหม่แล้วไม่พบปัญหานี้อีก');
    n++;
  }
  return n;
}

/** ปัญหาที่ยังค้างของรอบนี้ */
function openIssues_(session, stage) {
  return readSheet_(getDb_(), 'System_Issues').filter(function (r) {
    return String(r.Session_ID).trim() === session &&
           String(r.Status).trim() === 'open' &&
           (!stage || String(r.Stage).trim() === stage);
  });
}

/**
 * ด่านกั้น — ใช้ก่อนทุกปุ่มที่ "ไปต่อ" เช่น ล็อก ETL, จัดร่าง, ล็อกร่าง
 * ถ้ามี BLOCK ค้างอยู่จะไม่ให้ผ่าน พร้อมบอกว่าติดอะไรและแก้ยังไง
 */
function assertNoBlockers_(session, stage) {
  const blockers = openIssues_(session, stage).filter(function (r) {
    return String(r.Severity).trim() === 'BLOCK';
  });
  if (!blockers.length) return true;
  const lines = blockers.slice(0, 8).map(function (r) {
    return '• ' + r.Title + (r.Entity_Key ? ' [' + r.Entity_Key + ']' : '') +
           '\n    ' + (r.Detail || '') + '\n    ทางแก้: ' + r.Suggested_Action;
  });
  throw new Error('ไปต่อไม่ได้ — มีเรื่องที่ต้องแก้ก่อน ' + blockers.length + ' เรื่อง\n\n' +
    lines.join('\n') +
    (blockers.length > 8 ? '\n… และอีก ' + (blockers.length - 8) + ' เรื่อง' : '') +
    '\n\nถ้าจำเป็นต้องข้ามจริง ๆ ให้กดรับทราบเป็นราย ๆ ในหน้าตรวจสอบ');
}

/* ── endpoints ── */

function apiGetIssues(viewAs, sessionId, stage) {
  return guard_(function (me) {
    if (!me.roles.length) throw new Error('เฉพาะผู้ดูแล');
    const session = sessionId || DEFAULT_SESSION;
    const all = readSheet_(getDb_(), 'System_Issues').filter(function (r) {
      return String(r.Session_ID).trim() === session && (!stage || String(r.Stage).trim() === stage);
    });
    const map = function (r) {
      return { id: String(r.Issue_ID), stage: String(r.Stage), sev: String(r.Severity),
               code: String(r.Code), title: String(r.Title), detail: String(r.Detail || ''),
               entityType: String(r.Entity_Type || ''), entityKey: String(r.Entity_Key || ''),
               fix: String(r.Suggested_Action || ''), status: String(r.Status),
               at: String(r.Detected_At || '') };
    };
    const open = all.filter(function (r) { return String(r.Status) === 'open'; });
    return {
      open: open.map(map),
      acknowledged: all.filter(function (r) { return String(r.Status) === 'acknowledged'; }).map(map),
      counts: {
        block: open.filter(function (r) { return String(r.Severity) === 'BLOCK'; }).length,
        warn: open.filter(function (r) { return String(r.Severity) === 'WARN'; }).length,
        info: open.filter(function (r) { return String(r.Severity) === 'INFO'; }).length
      }
    };
  });
}

/** Admin รับทราบปัญหาหนึ่งเรื่อง เพื่อยอมให้ผ่านทั้งที่ยังไม่แก้ */
function apiAcknowledgeIssue(viewAs, issueId, note) {
  return guardCap_('admin', function () {
    assertCanAct_(viewAs, 'acknowledgeIssue ' + issueId);
    note = clean_(note, 500);
    if (!note) throw new Error('ต้องเขียนเหตุผลที่ยอมให้ผ่าน');
    const sh = getDb_().getSheetByName('System_Issues');
    const vv = sh.getDataRange().getValues();
    const h = vv[0].map(String);
    const c = {};
    h.forEach(function (n, i) { c[n] = i; });
    for (let i = 1; i < vv.length; i++) {
      if (String(vv[i][c.Issue_ID]).trim() !== String(issueId)) continue;
      sh.getRange(i + 1, c.Status + 1).setValue('acknowledged');
      sh.getRange(i + 1, c.Resolved_By + 1).setValue(me_());
      sh.getRange(i + 1, c.Resolved_At + 1).setValue(now_());
      sh.getRange(i + 1, c.Resolve_Note + 1).setValue(String(note));
      return 'รับทราบแล้ว — บันทึกเหตุผลไว้ในทะเบียนปัญหา';
    }
    throw new Error('ไม่พบปัญหารหัส ' + issueId);
  });
}


/* ══════════════════════════════════════════════════════════════
   ตัวตรวจมาตรฐาน — ทุกขั้นเรียกตัวเดียวกัน ไม่มีการเช็คลอย ๆ นอกไฟล์นี้
   ══════════════════════════════════════════════════════════════ */

/** ตรวจด่านแรก: วันเวลา · คำตัดสินวิชา · ตอนเพิ่ม · นักศึกษาชนเวลา · จำนวนนักศึกษา */
function auditEtl_(session) {
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  const sec = readSheet_(dst, 'ETL_Sections').filter(function (r) {
    return String(r.Session_ID).trim() === session;
  });
  const inc = sec.filter(function (r) { return String(r.Include).toUpperCase() === 'TRUE'; });

  // วิชาที่ยังไม่เลือก
  const pending = readSheet_(dst, 'ETL_Course_Decisions').filter(function (r) {
    return String(r.Session_ID).trim() === session &&
           String(r.Needs_Choice).toUpperCase() === 'TRUE' && !String(r.Choice).trim();
  });
  pending.forEach(function (r) {
    raiseIssue_(session, 'ETL_CHOICE_PENDING', 'section', String(r.Course_Code),
      String(r.Course_Title) + ' — central ' + r.Central_Sections + ' ตอน, อื่น ๆ ' +
      r.Other_Sections + ' ตอน, ไม่ตอบ ' + r.Blank_Sections + ' ตอน');
  });
  resolveIssues_(session, 'ETL_CHOICE_PENDING', pending.map(function (r) { return String(r.Course_Code); }));

  // ตอนเพิ่มที่กรอกไม่ครบ
  const bad = readSheet_(dst, 'ETL_Extra_Sections').filter(function (r) {
    return String(r.Session_ID).trim() === session &&
           String(r.Active).toUpperCase() === 'TRUE' &&
           (!Number(r.Students_Onsite) || !ymd_(r.Exam_Date));
  });
  bad.forEach(function (r) {
    raiseIssue_(session, 'ETL_EXTRA_INCOMPLETE', 'section', String(r.Extra_ID),
      String(r.Course_Code) + ' ตอน ' + r.Sec + ' — ' +
      (!ymd_(r.Exam_Date) ? 'ยังไม่มีวันสอบ ' : '') +
      (!Number(r.Students_Onsite) ? 'ยังไม่ได้กรอกจำนวนคนนั่ง onsite' : ''));
  });
  resolveIssues_(session, 'ETL_EXTRA_INCOMPLETE', bad.map(function (r) { return String(r.Extra_ID); }));

  // ตอนที่ include แต่ไม่มีวันเวลา หรือไม่มีจำนวนนักศึกษา
  const noDate = inc.filter(function (r) { return !ymd_(r.Exam_Date); });
  noDate.forEach(function (r) {
    raiseIssue_(session, 'ETL_NO_SCHEDULE', 'section', String(r.Section_Key),
      String(r.Course_Code) + ' ตอน ' + r.Sec + ' ' + String(r.Course_Title));
  });
  resolveIssues_(session, 'ETL_NO_SCHEDULE', noDate.map(function (r) { return String(r.Section_Key); }));

  const noStu = inc.filter(function (r) { return !Number(r.Students); });
  noStu.forEach(function (r) {
    raiseIssue_(session, 'ETL_STUDENTS_MISSING', 'section', String(r.Section_Key),
      String(r.Course_Code) + ' ตอน ' + r.Sec + ' — ทั้งทะเบียนและรายชื่อไม่มีจำนวน');
  });
  resolveIssues_(session, 'ETL_STUDENTS_MISSING', noStu.map(function (r) { return String(r.Section_Key); }));

  // นักศึกษาชนเวลา
  const clash = readSheet_(dst, 'ETL_Student_Clashes').filter(function (r) {
    return String(r.Session_ID).trim() === session && !String(r.Resolution || '').trim();
  });
  clash.forEach(function (r) {
    raiseIssue_(session, 'ETL_STUDENT_CLASH', 'student', String(r.Student_ID),
      String(r.Name) + ' — ' + ymd_(r.Exam_Date) + ' ' + r.Period + ' มีสอบ ' + r.Exams +
      ' วิชาพร้อมกัน: ' + String(r.Section_Keys));
  });
  resolveIssues_(session, 'ETL_STUDENT_CLASH', clash.map(function (r) { return String(r.Student_ID); }));

  // วันสอบนอกช่วงสอบทางการ
  const ses = readSheet_(getDb_(), 'Sessions').filter(function (r) {
    return String(r.Session_ID).trim() === session;
  })[0];
  if (ses && ses.Exam_Start && ses.Exam_End) {
    const a = ymd_(ses.Exam_Start), b = ymd_(ses.Exam_End);
    const out = inc.filter(function (r) {
      const d = ymd_(r.Exam_Date);
      return d && (d < a || d > b);
    });
    out.forEach(function (r) {
      raiseIssue_(session, 'ETL_DATE_OUT_OF_WINDOW', 'section', String(r.Section_Key),
        String(r.Course_Code) + ' ตอน ' + r.Sec + ' สอบ ' + ymd_(r.Exam_Date) +
        ' แต่ช่วงสอบของรอบนี้คือ ' + a + ' ถึง ' + b);
    });
    resolveIssues_(session, 'ETL_DATE_OUT_OF_WINDOW', out.map(function (r) { return String(r.Section_Key); }));
  }
  return openIssues_(session, 'etl').length;
}

/** ตรวจห้องและที่นั่งต่อช่วงเวลาจริง — ใช้ก่อนจัดร่างเสมอ */
function auditRooms_(session) {
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  const db = getDb_();

  // ห้องที่ยังไม่ใส่ความจุ
  const noCap = sessionRooms_(session).filter(function (r) { return !r.capacity; });
  noCap.forEach(function (r) {
    raiseIssue_(session, 'ROOM_NO_CAPACITY', 'room', r.code, r.name + ' ยังไม่มีจำนวนที่นั่งสอบ');
  });
  resolveIssues_(session, 'ROOM_NO_CAPACITY', noCap.map(function (r) { return r.code; }));

  // ที่นั่งและจำนวนห้องต่อช่วง
  const cap = {};
  try {
    apiGetCapacityByWindow('', session).data.forEach(function (r) {
      cap[r.date + '|' + r.start + '|' + r.end] = r;
    });
  } catch (e) { /* ยังไม่มีตารางว่าง */ }

  const sec = readSheet_(dst, 'ETL_Sections').filter(function (r) {
    return String(r.Session_ID).trim() === session && String(r.Include).toUpperCase() === 'TRUE';
  });
  const bySlot = {};
  sec.forEach(function (r) {
    const k = ymd_(r.Exam_Date) + '|' + hm_(r.Start_Time) + '|' + hm_(r.End_Time);
    (bySlot[k] = bySlot[k] || []).push(r);
  });

  const shortSeats = [], shortRooms = [];
  Object.keys(bySlot).forEach(function (k) {
    const list = bySlot[k];
    const need = list.reduce(function (a, r) { return a + Number(r.Students || 0); }, 0);
    const c = cap[k];
    const seats = c ? c.seats : 0;
    const rooms = c ? c.rooms : 0;
    const p = k.split('|');
    const label = p[0] + ' ' + p[1] + '-' + p[2];

    if (seats < need) {
      shortSeats.push(k);
      raiseIssue_(session, 'ROOM_SEATS_SHORT', 'slot', k,
        label + ' — ต้องใช้ ' + need + ' ที่ แต่ห้องที่ว่างตลอดช่วงรวมได้ ' + seats +
        ' ที่ ขาด ' + (need - seats) + ' ที่');
    }
    // 1 ตอน = 1 ห้อง จึงต้องมีห้องอย่างน้อยเท่าจำนวนตอน
    if (rooms < list.length) {
      shortRooms.push(k);
      raiseIssue_(session, 'ROOM_COUNT_SHORT', 'slot', k,
        label + ' — มี ' + list.length + ' ตอน ต้องใช้อย่างน้อย ' + list.length +
        ' ห้อง แต่ว่างตลอดช่วงแค่ ' + rooms + ' ห้อง (ห้ามรวมตอนไว้ห้องเดียว)');
    }
  });
  resolveIssues_(session, 'ROOM_SEATS_SHORT', shortSeats);
  resolveIssues_(session, 'ROOM_COUNT_SHORT', shortRooms);
  return openIssues_(session, 'rooms').length;
}

/** ตรวจคนและสิทธิ์ */
function auditPeople_(session) {
  const db = getDb_();
  const ps = readSheet_(db, 'People_Settings');
  if (!ps.length) {
    raiseIssue_(session, 'PEOPLE_SETTINGS_EMPTY', 'session', session, 'ยังไม่มีแถวใดใน People_Settings');
  } else {
    resolveIssues_(session, 'PEOPLE_SETTINGS_EMPTY', []);
  }
  const openers = ps.filter(function (r) { return String(r.Opener_Rotation).toUpperCase() === 'TRUE'; });
  if (openers.length !== 2) {
    raiseIssue_(session, 'OPENER_NOT_SET', 'session', session,
      'ตอนนี้ตั้งไว้ ' + openers.length + ' คน ควรเป็น 2 คนสลับกันวันเว้นวัน');
  } else {
    resolveIssues_(session, 'OPENER_NOT_SET', []);
  }
  const base = readSheet_(db, 'Stack_Baseline');
  if (!base.length) {
    raiseIssue_(session, 'STACK_BASELINE_EMPTY', 'session', session,
      'ยังไม่มีประวัติ stack — การกระจายงานจะอิงจากศูนย์ทุกคน ทำให้ไม่เป็นธรรม');
  } else {
    resolveIssues_(session, 'STACK_BASELINE_EMPTY', []);
  }
  return openIssues_(session, 'people').length;
}

/** ตรวจทุกด่านรวดเดียว — ใช้บนหน้าจอเพื่อแสดงสถานะรวม */
function apiRunAudit(viewAs, sessionId) {
  return guardCap_('admin', function () {
    const session = sessionId || DEFAULT_SESSION;
    auditEtl_(session);
    auditPeople_(session);
    try { auditRooms_(session); } catch (e) { Logger.log('auditRooms skipped: ' + e.message); }
    const open = openIssues_(session);
    return {
      session: session,
      block: open.filter(function (r) { return r.Severity === 'BLOCK'; }).length,
      warn: open.filter(function (r) { return r.Severity === 'WARN'; }).length,
      info: open.filter(function (r) { return r.Severity === 'INFO'; }).length,
      byStage: open.reduce(function (a, r) { a[r.Stage] = (a[r.Stage] || 0) + 1; return a; }, {})
    };
  });
}
