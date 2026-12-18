/**
 * Api.js — จุดเชื่อมระหว่างหน้าเว็บกับฝั่งสคริปต์
 *
 * หลักที่ยึด (บรีฟข้อ 7)
 *   - หน้าเว็บโหลดข้อมูลรอบเดียวด้วย apiGetState() แล้วคำนวณต่อฝั่ง browser
 *   - ทุก endpoint คืนรูปแบบเดียวกัน { ok, data|error } หน้าเว็บจะได้จัดการ error ทางเดียว
 */

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('exchangeExam · ระบบแลกเวรตารางสอบ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** ให้ Index.html ดึง Style/App เข้ามาได้ */
function include(file) {
  return HtmlService.createHtmlOutputFromFile(file).getContent();
}

function ok_(data)  { return { ok: true,  data: data }; }
function err_(e)    { return { ok: false, error: String(e && e.message ? e.message : e) }; }

/**
 * ═══ ด่านความปลอดภัยกลาง — ปฏิเสธไว้ก่อนเป็นค่าเริ่มต้น ═══
 *
 * ทุก endpoint ต้องผ่านตรงนี้ ไม่มีข้อยกเว้น ยกเว้น apiWhoAmI ตัวเดียว
 * ที่ต้องตอบได้แม้คนนั้นยังไม่มีสิทธิ์ เพื่อให้หน้าเว็บขึ้นข้อความว่า "ยังไม่มีสิทธิ์เข้าใช้"
 *
 * เหตุผลที่ต้องมี: ฝั่ง browser ซ่อนปุ่มได้ก็จริง แต่ใครก็เรียก
 * google.script.run.apiLock() จาก console ได้ ถ้าไม่กันที่ฝั่ง server
 */

/** ต้องเป็นคนที่ระบบรู้จักจริง — ไม่ใช่แค่ "เปิดหน้าเว็บได้" */
function requireUser_() {
  const me = identity_();
  if (!me.email) {
    throw new Error('ระบบไม่ทราบว่าคุณเป็นใคร\n' +
      'ถ้าเปิดจากลิงก์สาธารณะ ให้ผู้ดูแล deploy web app แบบที่ต้องล็อกอินก่อน');
  }
  if (!me.isStaffOrFaculty && !me.roles.length) {
    throw new Error('อีเมล ' + me.email + ' ยังไม่อยู่ในรายชื่อของคณะ\n' +
      'ติดต่องานบริการการศึกษาเพื่อเพิ่มสิทธิ์');
  }
  return me;
}

/** ต้องมีสิทธิ์ผู้ดูแลด้านที่ระบุ */
function requireCap_(cap) {
  const me = requireUser_();
  const okMap = {
    admin:   me.isAdmin,
    rooms:   me.canRooms,
    etl:     me.canEtl,
    approve: me.canApprove,
    user:    true
  };
  if (!okMap[cap]) {
    const th = { admin: 'ผู้ดูแลระบบ', rooms: 'ผู้ดูแลห้องสอบ',
                 etl: 'ผู้ดูแลการนำเข้าข้อมูล', approve: 'ผู้อนุมัติการยกเวร' };
    throw new Error('ต้องมีสิทธิ์ "' + (th[cap] || cap) + '" ถึงจะทำสิ่งนี้ได้\n' +
      'สิทธิ์ที่คุณมีตอนนี้: ' + (me.roles.length ? me.roles.join(', ') : 'ไม่มีสิทธิ์ผู้ดูแล'));
  }
  return me;
}

/** ตัดข้อความยาวเกินจริง กัน payload บวมและกันข้อความขยะ */
function clean_(v, max) {
  const t = String(v === null || v === undefined ? '' : v).trim();
  return t.length > (max || 500) ? t.slice(0, max || 500) : t;
}

/**
 * ห่อ endpoint: ตรวจสิทธิ์ก่อน แล้วค่อยทำงาน error ไม่หลุดเป็น exception
 * @param {string} cap สิทธิ์ที่ต้องมี: user | admin | rooms | etl | approve
 */
function guardCap_(cap, fn) {
  try {
    const me = requireCap_(cap);
    return ok_(fn(me));
  } catch (e) {
    Logger.log('API error [' + cap + ']: ' + (e.stack || e.message));
    return err_(e);
  }
}

/** ค่าเริ่มต้น: ต้องเป็นคนที่ระบบรู้จัก */
function guard_(fn) { return guardCap_('user', fn); }

/** เฉพาะ apiWhoAmI — ต้องตอบได้แม้ยังไม่มีสิทธิ์ */
function guardAnon_(fn) {
  try { return ok_(fn()); }
  catch (e) { Logger.log('API error [anon]: ' + (e.stack || e.message)); return err_(e); }
}

/* ── อ่านสถานะทั้งหมดในครั้งเดียว ── */

function apiGetState(sessionId) {
  return guardCap_('etl', function () {
    const session = sessionId || DEFAULT_SESSION;
    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
    // บันไดโควตาของรอบนี้ — อ่านครั้งเดียว ไม่ใช่อ่านซ้ำทุกแถว
    const stateRules = optRules_(session);

    const runs = readSheet_(dst, 'ETL_Runs').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    });
    const last = runs.length ? runs[runs.length - 1] : null;

    const decisions = readSheet_(dst, 'ETL_Course_Decisions')
      .filter(function (r) { return String(r.Session_ID).trim() === session; });
    const sections = readSheet_(dst, 'ETL_Sections')
      .filter(function (r) { return String(r.Session_ID).trim() === session; });
    const comments = readSheet_(dst, 'ETL_Other_Comments')
      .filter(function (r) { return String(r.Session_ID).trim() === session; });
    const extras = readSheet_(dst, 'ETL_Extra_Sections')
      .filter(function (r) { return String(r.Session_ID).trim() === session; });
    const slots = readSheet_(dst, 'ETL_Slots')
      .filter(function (r) { return String(r.Session_ID).trim() === session; });
    // วันเวลาที่ทะเบียนกับที่อาจารย์กรอกไม่ตรงกัน — ต้องให้คนตัดสิน ไม่ใช่ระบบเงียบ
    let slotConflicts = [];
    try {
      slotConflicts = readSheet_(dst, 'ETL_Slot_Conflicts')
        .filter(function (r) { return String(r.Session_ID).trim() === session; });
    } catch (e) { slotConflicts = []; }
    const clashes = readSheet_(dst, 'ETL_Student_Clashes')
      .filter(function (r) { return String(r.Session_ID).trim() === session; });

    /* การ์ดที่ต้องให้ผู้ดูแลเลือก — ไม่ใช่แค่ Needs_Choice
       เพิ่มอีกสองกลุ่ม ไม่งั้นผู้ดูแลจะไม่มีปุ่มให้กดเลยในเคสที่ต้องกดจริง ๆ
         • วิชาที่ "ไม่มีใครตอบเลยสักตอน" — ไม่เข้าเงื่อนไขอัตโนมัติทางไหน
           และ Needs_Choice เป็น FALSE เพราะไม่มีตอนไหนตอบ central
           (127303 ยืนยันความรับผิดชอบแล้วแต่ไม่ได้ตอบ Exam_Mode)
         • วิชาที่เคยถูกตัดสินไว้แล้ว — ต้องเห็นเพื่อกลับคำได้ ไม่ใช่หายไปจากหน้าจอ */
    const needsChoice = decisions.filter(function (r) {
      if (String(r.Needs_Choice).toUpperCase() === 'TRUE') return true;
      if (String(r.Choice || '').trim()) return true;
      const n = Number(r.Sections || 0);
      return n > 0 && Number(r.Blank_Sections || 0) === n;
    });
    const mustChoose = needsChoice.filter(function (r) {
      return String(r.Needs_Choice).toUpperCase() === 'TRUE' ||
             Number(r.Blank_Sections || 0) === Number(r.Sections || 0);
    });
    const decided = mustChoose.filter(function (r) { return String(r.Choice || '').trim(); });
    const pendingAction = comments.filter(function (r) { return !String(r.Action || '').trim(); });
    const pendingSlot = slotConflicts.filter(function (r) { return !String(r.Decision || '').trim(); });
    const extraIncomplete = extras.filter(function (r) {
      return String(r.Active).toUpperCase() === 'TRUE' &&
             (!Number(r.Students_Onsite) || !String(r.Exam_Date).trim());
    });

    return {
      session: session,
      user: Session.getActiveUser().getEmail() || '',
      contacts: contactsStatus_(),
      run: last ? {
        batchId: String(last.Batch_ID), runAt: String(last.Run_At), runBy: String(last.Run_By),
        status: String(last.Status), lockedBy: String(last.Locked_By || ''),
        lockedAt: String(last.Locked_At || ''),
        sections: Number(last.Sections || 0), courses: Number(last.Courses || 0)
      } : null,
      locked: !!last && String(last.Status).trim() === 'Locked',
      summary: {
        sections: sections.length,
        courses: decisions.length,
        auto: decisions.filter(function (r) { return String(r.Verdict) === 'รับเข้าอัตโนมัติ'; }).length,
        needsChoice: mustChoose.length,
        decided: decided.length,
        noCentral: decisions.filter(function (r) { return String(r.Verdict) === 'ไม่มีสอบกลาง'; }).length,
        included: sections.filter(function (r) { return String(r.Include).toUpperCase() === 'TRUE'; }).length,
        assumed: sections.filter(function (r) { return String(r.Assumed).toUpperCase() === 'TRUE'; }).length,
        overridden: sections.filter(function (r) { return String(r.Override || '').trim(); }).length,
        students: sections.reduce(function (a, r) {
          return a + (String(r.Include).toUpperCase() === 'TRUE' ? Number(r.Students || 0) : 0);
        }, 0),
        comments: comments.length,
        pendingAction: pendingAction.length,
        slotConflicts: slotConflicts.length,
        pendingSlot: pendingSlot.length,
        extras: extras.length,
        extraIncomplete: extraIncomplete.length,
        slots: slots.length,
        clashes: clashes.length,
        seats: sections.reduce(function (a, r) {
          return a + (String(r.Include).toUpperCase() === 'TRUE' ? Number(r.Students || 0) : 0);
        }, 0)
      },
      clashes: clashes.slice(0, 50).map(function (r) {
        return { id: String(r.Student_ID), name: String(r.Name), date: ymd_(r.Exam_Date),
                 period: String(r.Period), exams: Number(r.Exams || 0),
                 sections: String(r.Section_Keys || '') };
      }),
      choices: needsChoice.map(function (r) {
        return {
          code: String(r.Course_Code), title: String(r.Course_Title),
          sections: Number(r.Sections || 0),
          nCentral: Number(r.Central_Sections || 0),
          nOther: Number(r.Other_Sections || 0),
          nBlank: Number(r.Blank_Sections || 0),
          // ตอนที่ไม่ได้ตอบ แต่ทะเบียนจัดลงช่องมาตรฐานให้แล้ว
          nRegular: Number(r.Regular_Sections || 0),
          // ตอนที่ตอบว่าจัดสอบเอง แต่ทะเบียนจัดช่องเดียวกับตอนที่สอบกลาง
          nSameSlot: Number(r.SameSlot_Sections || 0),
          answers: String(r.Answers_Found || ''),
          otherComments: String(r.Other_Comments || ''),
          suggested: String(r.Suggested_Choice || ''),
          choice: String(r.Choice || ''),
          decidedBy: String(r.Decided_By || ''),
          // รายตอนของวิชานี้ — ให้ผู้ดูแลเลือกทับรายตอนได้เมื่อผลระดับวิชาไม่ตรงความจริง
          rows: sections.filter(function (x) {
            return code_(x.Course_Code) === code_(r.Course_Code);
          }).map(function (x) {
            return {
              key: String(x.Section_Key), sec: String(x.Sec || ''), lab: String(x.Lab || ''),
              mode: String(x.Exam_Mode || ''), students: Number(x.Students || 0),
              date: ymd_(x.Exam_Date), start: hm_(x.Start_Time), end: hm_(x.End_Time),
              dateSource: String(x.Date_Source || ''),
              include: String(x.Include).toUpperCase() === 'TRUE',
              override: String(x.Override || ''),
              assumed: String(x.Assumed).toUpperCase() === 'TRUE'
            };
          }).sort(function (a, b) { return a.sec.localeCompare(b.sec); })
        };
      }),
      // ตอนที่เข้าสอบกลางแต่ไม่มีอาจารย์ผู้รับผิดชอบเลย
      // ถ้าปล่อยไว้ optimize ต้องหาพนักงานมาคุมเต็มโควตา ทั้งที่จริงมีอาจารย์อยู่
      missingInstructor: sections.filter(function (r) {
        return String(r.Include).toUpperCase() === 'TRUE' &&
               !String(r.Responsible_Email || '').trim();
      }).map(function (r) {
        return { key: String(r.Section_Key), code: String(r.Course_Code),
                 sec: String(r.Sec), title: String(r.Course_Title || ''),
                 students: Number(r.Students || 0), date: ymd_(r.Exam_Date),
                 start: hm_(r.Start_Time), end: hm_(r.End_Time),
                 need: quotaFor_(Number(r.Students || 0), stateRules.quotaTiers) };
      }),
      slotConflicts: slotConflicts.map(function (r) {
        return {
          key: String(r.Section_Key), code: String(r.Course_Code), sec: String(r.Sec),
          title: String(r.Course_Title || ''), mode: String(r.Exam_Mode || ''),
          confirmed: String(r.Schedule_Confirmed || ''),
          registrar: String(r.Registrar_Slot || ''),
          instructor: String(r.Instructor_Slot || ''),
          used: String(r.Used_Slot || ''), usedSource: String(r.Used_Source || ''),
          why: String(r.Why || ''), email: String(r.Responsible_Email || ''),
          students: Number(r.Students || 0),
          decision: String(r.Decision || ''), decidedBy: String(r.Decided_By || '')
        };
      }),
      comments: comments.map(function (r) {
        return {
          key: String(r.Section_Key), code: String(r.Course_Code), sec: String(r.Sec),
          title: String(r.Course_Title), mode: String(r.Exam_Mode),
          students: Number(r.Students || 0),
          date: String(r.Exam_Date || ''), start: String(r.Start_Time || ''),
          flag: String(r.Flag || ''), text: String(r.Comments || ''),
          action: String(r.Action || ''), actionBy: String(r.Action_By || '')
        };
      }),
      extras: extras.map(function (r) {
        return {
          id: String(r.Extra_ID), source: String(r.Source_Section_Key || ''),
          code: String(r.Course_Code), sec: String(r.Sec), lab: String(r.Lab || '000'),
          title: String(r.Course_Title || ''),
          end: String(r.End_Time || ''), roomType: String(r.Room_Type || ''),
          roomPref: String(r.Room_Preference || ''),
          email: String(r.Responsible_Email || ''),
          instructorName: String(r.Instructor_Name || ''),
          kind: String(r.Kind), date: String(r.Exam_Date || ''),
          start: String(r.Start_Time || ''), period: String(r.Period || ''),
          students: Number(r.Students_Onsite || 0),
          countsAsCentral: String(r.Counts_As_Central).toUpperCase() === 'TRUE',
          // ขอคนคุม กับ ขอคนเดินส่งข้อสอบ แยกกัน — เว้นว่าง = ตาม Counts_As_Central
          needsInvigilator: String(r.Needs_Invigilator || r.Counts_As_Central).toUpperCase() === 'TRUE',
          needsDistributor: String(r.Needs_Distributor || r.Counts_As_Central).toUpperCase() === 'TRUE',
          active: String(r.Active).toUpperCase() === 'TRUE',
          reason: String(r.Reason || '')
        };
      }),
      slots: slots.map(function (r) {
        return {
          date: String(r.Exam_Date), period: String(r.Period), time: String(r.Time || ''),
          sections: Number(r.Sections_Central || 0),
          students: Number(r.Students_Total || 0),
          extras: Number(r.Extra_Sections || 0),
          needsInvig: Number(r.Needs_Invigilation || 0)
        };
      }),
      urls: {
        db: getDb_().getUrl(),
        contacts: ssById_('DEST_CONTACTS_ID', DEST.CONTACTS).getUrl(),
        staging: dst.getUrl()
      }
    };
  });
}

/* ── ปุ่มต่างๆ ── */

/* ทุกตัวในกลุ่มนี้เขียนข้อมูล → ต้องผ่าน assertCanAct_ ก่อนเสมอ
   ถ้ากำลังดูแทนคนอื่นอยู่จะถูกปฏิเสธและบันทึกลง Admin_Audit */
function apiImportContacts(viewAs)  { return guardCap_('etl', function () { assertCanAct_(viewAs,'importContacts');   return importContacts(); }); }
function apiSyncContacts(viewAs)    { return guardCap_('etl', function () { assertCanAct_(viewAs,'syncContacts');      return syncContactsToSystem(); }); }
function apiRunEtl(viewAs, s)       { return guardCap_('etl', function () { assertCanAct_(viewAs,'runExamEtl');        return runExamEtl(s); }); }
function apiApplyChoices(viewAs, s) { return guardCap_('etl', function () { assertCanAct_(viewAs,'applyChoices');      return applyChoices(s); }); }
function apiApplyActions(viewAs, s) { return guardCap_('etl', function () { assertCanAct_(viewAs,'applyOtherActions'); return applyOtherActions(s); }); }
function apiLock(viewAs, s)         { return guardCap_('etl', function () { assertCanAct_(viewAs,'lockEtlBatch');      return lockEtlBatch(s); }); }
function apiUnlock(viewAs, s)       { return guardCap_('etl', function () { assertCanAct_(viewAs,'unlockEtlBatch');    return unlockEtlBatch(s); }); }

/** ตั้งค่า Choice ของวิชา แล้วคำนวณ Include ใหม่ทันที */
function apiSetChoice(viewAs, sessionId, courseCode, value) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'setChoice ' + courseCode);
    const session = sessionId || DEFAULT_SESSION;
    if (['central', 'other', ''].indexOf(value) === -1) throw new Error('ค่าไม่ถูกต้อง: ' + value);
    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
    setCell_(dst, 'ETL_Course_Decisions', 'Course_Code', String(courseCode), 'Choice', value, session);
    if (value) {
      const who = Session.getActiveUser().getEmail() || 'web';
      setCell_(dst, 'ETL_Course_Decisions', 'Course_Code', String(courseCode), 'Decided_By', who, session);
      setCell_(dst, 'ETL_Course_Decisions', 'Course_Code', String(courseCode), 'Decided_At', now_(), session);
    }
    return applyChoices(session);
  });
}

/**
 * ตั้งค่าหลายวิชาพร้อมกัน — สำหรับกรณีอาจารย์ลืมตอบ
 *
 * ⭐ แยกสองกรณีนี้ออกจากกันเด็ดขาด ห้ามเหมารวม
 *   "ลืมตอบ"   บางตอนตอบ central ที่เหลือเว้นว่าง ไม่มีใครค้าน
 *              → เทให้เป็น central ได้ เพราะไม่ได้ขัดใจใคร
 *   "ค้านกันจริง" มีตอนที่ตอบ other/จัดสอบเอง มาชัด ๆ
 *              → คนละเรื่องกับการลืม ถ้าเหมารวมคือไปลบคำตอบของอาจารย์ท่านนั้น
 *
 * scope = 'blankOnly' ทำเฉพาะกลุ่มลืมตอบ (ค่าเริ่มต้น ปลอดภัย)
 * scope = 'all'       ทับคำตอบ other ด้วย — ต้องมีเหตุผลกำกับเสมอ
 */
function apiSetChoicesBulk(viewAs, sessionId, scope, reason) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'setChoicesBulk ' + scope);
    const session = sessionId || DEFAULT_SESSION;
    const all = scope === 'all';
    const why = clean_(reason, 300);
    if (all && !why)
      throw new Error('การทับคำตอบของอาจารย์ที่ตอบ "จัดสอบเอง" ต้องบอกเหตุผลกำกับไว้เสมอ');

    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
    const rows = readSheet_(dst, 'ETL_Course_Decisions').filter(function (r) {
      return String(r.Session_ID).trim() === session &&
             String(r.Needs_Choice).toUpperCase() === 'TRUE' &&
             !String(r.Choice || '').trim();
    });

    const target = rows.filter(function (r) {
      return all || Number(r.Other_Sections || 0) === 0;
    });
    const skipped = rows.length - target.length;
    if (!target.length)
      throw new Error(rows.length
        ? 'อีก ' + rows.length + ' วิชาที่เหลือมีอาจารย์ตอบว่าจัดสอบเองไว้ ต้องตัดสินทีละวิชา'
        : 'ไม่มีวิชาที่ยังไม่ได้เลือก');

    const who = Session.getActiveUser().getEmail() || 'web';
    const stamp = now_();
    const note = all ? 'เหมาเป็นสอบกลาง (ทับคำตอบเดิม): ' + why
                     : 'เหมาเป็นสอบกลาง เฉพาะวิชาที่ไม่มีใครค้าน';
    target.forEach(function (r) {
      const code = String(r.Course_Code);
      setCell_(dst, 'ETL_Course_Decisions', 'Course_Code', code, 'Choice', CENTRAL, session);
      setCell_(dst, 'ETL_Course_Decisions', 'Course_Code', code, 'Decided_By', who, session);
      setCell_(dst, 'ETL_Course_Decisions', 'Course_Code', code, 'Decided_At', stamp, session);
    });
    audit_(who, 'setChoicesBulk', session, viewAs,
           note + ' · ' + target.length + ' วิชา: ' +
           target.map(function (r) { return String(r.Course_Code); }).join(', '));

    const res = applyChoices(session);
    res.bulk = { applied: target.length, skipped: skipped, scope: scope,
                 codes: target.map(function (r) { return String(r.Course_Code); }) };
    return res;
  });
}

/**
 * เลือกทับเป็น "รายตอน" — ใช้ตอนที่ผลระดับวิชาไม่ตรงกับความจริงของตอนนั้น
 *
 * ทำไมต้องมี: การตัดสินระดับวิชาเป็นแบบทั้งก้อน แต่ของจริงมีกรณีที่
 *   • ทั้งวิชาสอบกลาง แต่มีบางตอนตอบว่าจัดสอบเอง ทั้งที่ทะเบียนจัดช่องให้ทุกตอนเหมือนกัน
 *   • ทั้งวิชาไม่สอบกลาง แต่มีตอนเดียวที่สอบในตารางกลาง
 * สองกรณีนี้ใช้ปุ่มระดับวิชาแก้ไม่ได้ ต้องชี้เป็นรายตอน
 *
 * value: 'เอาเข้า' = ดึงตอนนี้เข้าสอบกลางแม้วิชาจะตัดสินเป็น other
 *        'ไม่เอา'  = ตัดตอนนี้ออกแม้วิชาจะตัดสินเป็น central
 *        ''        = ยกเลิกการทับ กลับไปใช้ผลระดับวิชา
 */
function apiSetSectionOverride(viewAs, sessionId, sectionKey, value) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'setSectionOverride ' + sectionKey);
    const session = sessionId || DEFAULT_SESSION;
    const key = clean_(sectionKey, 120);
    if (['เอาเข้า', 'ไม่เอา', ''].indexOf(value) === -1)
      throw new Error('ค่าไม่ถูกต้อง: ' + value);
    if (!key) throw new Error('ไม่ได้ระบุตอน');

    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
    setCell_(dst, 'ETL_Sections', 'Section_Key', key, 'Override', value, session);
    audit_(Session.getActiveUser().getEmail() || 'web', 'setSectionOverride', key, viewAs,
           value || '(ยกเลิกการทับ)');
    return applyChoices(session);
  });
}

/** ตั้งค่า Action ของคอมเมนต์กลุ่ม other (ยังไม่ลงมือ ต้องกดปุ่มทำตาม Action อีกที) */
function apiSetAction(viewAs, sessionId, sectionKey, value) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'setAction ' + sectionKey);
    const session = sessionId || DEFAULT_SESSION;
    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
    setCell_(dst, 'ETL_Other_Comments', 'Section_Key', String(sectionKey), 'Action', value, session);
    return 'บันทึกแล้ว: ' + (value || '(ล้างค่า)');
  });
}

/** ตัดสินว่าจะยึดวันเวลาของทะเบียน หรือของที่อาจารย์กรอก */
/** ผู้ดูแลกรอกอาจารย์ผู้รับผิดชอบให้ตอนที่ต้นทางไม่มีชื่อมา */
function apiSetSectionInstructor(viewAs, sessionId, sectionKey, email) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'setSectionInstructor ' + sectionKey);
    const session = sessionId || DEFAULT_SESSION;
    const who = Session.getActiveUser().getEmail() || 'web';
    const msg = applyInstructorFill_(session, clean_(sectionKey, 120),
                                     clean_(email || '', 120), who);
    audit_(who, 'setSectionInstructor', String(sectionKey), viewAs, email || '(ล้างค่า)');
    return msg;
  });
}

function apiSetSlotDecision(viewAs, sessionId, sectionKey, value, custom) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'setSlotDecision ' + sectionKey);
    const session = sessionId || DEFAULT_SESSION;
    const who = Session.getActiveUser().getEmail() || 'web';
    const msg = applySlotDecision_(session, clean_(sectionKey, 120), String(value || ''),
                                   clean_(custom || '', 40), who);
    audit_(who, 'setSlotDecision', String(sectionKey), viewAs,
           (value || '(ล้างค่า)') + (custom ? ' → ' + custom : ''));
    return msg;
  });
}

/* ── ตอนเพิ่ม: สร้าง / แก้ / ปิด จากหน้าเว็บ ──
   เคสที่ต้องใช้จริง 3 แบบ และทั้งหมดเป็นการตัดสินใจของคน ไม่ใช่ของข้อมูล
     1) วิชาสอบออนไลน์ แต่ขอกันห้องเผื่อคนมาสอบที่คณะ
     2) วิชาของอาจารย์นอกคณะ/อาจารย์ชั่วคราว ที่ต้องกันห้องให้แต่ไม่ใช่ภาระคุมสอบของคณะ
     3) ตอนที่ไม่มีในระบบทะเบียน แต่ต้องจัดสอบจริง */
function apiAddExtraSection(viewAs, sessionId, patch) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'addExtraSection');
    const session = sessionId || DEFAULT_SESSION;
    const who = Session.getActiveUser().getEmail() || 'web';
    const id = createExtraSection(session, patch, who);
    audit_(who, 'addExtraSection', id, viewAs,
           String((patch || {}).Course_Code || '') + ' ตอน ' + String((patch || {}).Sec || ''));
    return { id: id, message: 'เพิ่มตอน ' + id + ' แล้ว' };
  });
}

function apiUpdateExtraSection(viewAs, sessionId, extraId, patch) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'updateExtraSection ' + extraId);
    const session = sessionId || DEFAULT_SESSION;
    updateExtraSection(session, clean_(extraId, 40), patch);
    audit_(Session.getActiveUser().getEmail() || 'web', 'updateExtraSection',
           String(extraId), viewAs, JSON.stringify(patch || {}).slice(0, 300));
    return 'บันทึกแล้ว';
  });
}

/** ปิดตอนเพิ่มโดยไม่ลบแถว — ประวัติต้องอยู่ครบเสมอ */
function apiSetExtraActive(viewAs, sessionId, extraId, active) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'setExtraActive ' + extraId);
    const session = sessionId || DEFAULT_SESSION;
    updateExtraSection(session, clean_(extraId, 40), { Active: !!active });
    audit_(Session.getActiveUser().getEmail() || 'web', 'setExtraActive',
           String(extraId), viewAs, active ? 'เปิด' : 'ปิด');
    return active ? 'เปิดใช้งานแล้ว' : 'ปิดแล้ว (แถวยังอยู่ ไม่ได้ลบ)';
  });
}

/** ตอนที่เคยจัดไว้ในรอบพี่น้องของภาคเรียนเดียวกัน แต่ยังไม่มีในรอบนี้ */
function apiGetSiblingSections(viewAs, sessionId) {
  return guardCap_('etl', function () {
    const session = sessionId || DEFAULT_SESSION;
    return { sessions: siblingSessions_(session), sections: sectionsFromSiblings_(session) };
  });
}

/** ดึงตอนจากรอบพี่น้องมาเป็น "ตอนเพิ่ม" ของรอบนี้ */
function apiImportFromSibling(viewAs, sessionId, fromSession, code, sec, lab) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'importFromSibling ' + code + '|' + sec);
    const session = sessionId || DEFAULT_SESSION;
    const want = code_(code) + '|' + pad3_(sec) + '|' + pad3_(lab);
    const found = sectionsFromSiblings_(session).filter(function (x) {
      return (x.code + '|' + x.sec + '|' + x.lab) === want &&
             (!fromSession || x.from === String(fromSession));
    })[0];
    if (!found) throw new Error('ไม่พบตอนนี้ในรอบก่อน หรือมีอยู่ในรอบนี้แล้ว');
    const who = Session.getActiveUser().getEmail() || 'web';
    const id = createExtraSection(session, {
      Course_Code: found.code, Sec: found.sec, Lab: found.lab,
      Course_Title: found.title, Kind: 'ตอนสร้างใหม่',
      Students_Onsite: found.students, Responsible_Email: found.email,
      Counts_As_Central: true,
      Source_Section_Key: found.from + '|' + found.code + '|' + found.sec + '|' + found.lab,
      // วันเวลาไม่ลอกมา — คนละรอบสอบ ต้องกรอกของรอบนี้เอง
      Reason: 'ดึงมาจาก ' + found.from + ' (กลางภาค/รอบก่อนของภาคเรียนเดียวกัน)'
    }, who);
    audit_(who, 'importFromSibling', id, viewAs, found.from + ' → ' + want);
    return { id: id,
             message: 'ดึง ' + found.code + ' ตอน ' + found.sec + ' มาแล้ว (' +
                      found.students + ' คน) — ต้องกรอกวันเวลาสอบของรอบนี้' };
  });
}

/** กรอกจำนวนคนที่นั่ง onsite ของตอนเพิ่ม */
function apiSetExtraStudents(viewAs, sessionId, extraId, n) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'setExtraStudents ' + extraId);
    const session = sessionId || DEFAULT_SESSION;
    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
    const v = Number(n);
    if (!(v >= 0)) throw new Error('จำนวนคนต้องเป็นตัวเลข');
    setCell_(dst, 'ETL_Extra_Sections', 'Extra_ID', String(extraId), 'Students_Onsite', v, session);
    rebuildSlots_(dst, session);
    return 'บันทึก ' + v + ' คน';
  });
}

/** เขียนค่าลงเซลล์เดียว โดยหาแถวจากคอลัมน์ key */
function setCell_(ss, sheetName, keyCol, keyVal, targetCol, value, session) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error('ไม่พบชีต ' + sheetName);
  const v = sh.getDataRange().getValues();
  const h = v[0].map(String);
  const ik = h.indexOf(keyCol), it = h.indexOf(targetCol), is = h.indexOf('Session_ID');
  if (ik === -1 || it === -1) throw new Error('ไม่พบคอลัมน์ ' + keyCol + ' หรือ ' + targetCol);
  for (let i = 1; i < v.length; i++) {
    if (session && is !== -1 && String(v[i][is]).trim() !== session) continue;
    if (String(v[i][ik]).trim() === keyVal) { sh.getRange(i + 1, it + 1).setValue(value); return true; }
  }
  throw new Error('ไม่พบแถว ' + keyCol + ' = ' + keyVal + ' ใน ' + sheetName);
}

/* ── ทัวร์แนะนำครั้งแรก (บรีฟ 5.0) ── */

function apiGetTourSeen(viewId) {
  return guard_(function () {
    const email = (Session.getActiveUser().getEmail() || '').toLowerCase();
    const rows = readSheet_(getDb_(), 'Tour_Seen');
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i].Email).toLowerCase() === email && String(rows[i].View_ID) === viewId) {
        return { seen: true, version: Number(rows[i].Version || 0) };
      }
    }
    return { seen: false, version: 0 };
  });
}

function apiMarkTourSeen(viewId, version, skipped) {
  return guard_(function () {
    const db = getDb_();
    const sh = db.getSheetByName('Tour_Seen');
    const email = me_();   // ทัวร์เป็นของคนที่กดจริง ไม่ผูกกับคนที่ถูกดูแทน
    sh.appendRow([email, viewId, Number(version || 1), now_(), skipped ? 'TRUE' : 'FALSE']);
    return true;
  });
}


/* ══════════════════════════════════════════════════════════════
   ข้อมูลรายบุคคล — ใช้ร่วมกันทั้งหน้า 5.1 / 5.2 / 5.3 / 5.6 / 5.8
   subject = คนที่ข้อมูลเป็นของเขา (อาจไม่ใช่คนที่กด ถ้า Admin ดูแทนอยู่)
   ══════════════════════════════════════════════════════════════ */

/**
 * ภาระงาน "หลังแลก" ของคนหนึ่งในรอบหนึ่ง — ต้องติดป้ายให้ชัดว่าเป็นตัวจริงหรือตัวชั่วคราว
 * ปิดตารางแล้ว = อ่านจาก Final_Snapshot ซึ่งตรึงไว้ตอนกดปุ่ม (นับตามกฎยุบเวรซ้อน)
 * ยังไม่ปิด = นับใบที่ถืออยู่ตอนนี้ ซึ่งยังเปลี่ยนได้ทุกวันจนปิดตาราง
 */
/**
 * อีเมล → กลุ่มของคน ('faculty' = อาจารย์ · 'support' = พนักงาน)
 * ประเภทของคนอยู่ที่ Contacts.Type ซึ่งเป็นฐานกลางอ่านอย่างเดียว
 * ไม่รู้จัก = 'support' เพราะคนที่ได้รับเวรจากระบบคือพนักงาน
 */
function groupOf_(db) {
  const out = {};
  readSheet_(db, 'Contacts').forEach(function (r) {
    const e = String(r.Email || '').toLowerCase();
    if (e) out[e] = String(r.Type || '').toLowerCase() === 'faculty' ? 'faculty' : 'support';
  });
  return out;
}

function actualLoad_(db, session, email, myDuties) {
  const rows = readSheet_(db, 'Final_Snapshot').filter(function (r) {
    return String(r.Session_ID).trim() === session &&
           String(r.Email).toLowerCase() === email;
  });
  if (rows.length) {
    let counted = 0;
    rows.forEach(function (r) { counted += snapCount_(r.Count); });
    return { total: counted, slips: rows.length, kind: 'final', frozen: true,
             label: 'หลังแลก (จริง · ตรึงตอนปิดตาราง)' };
  }
  const live = (myDuties || []).filter(function (d) { return String(d.Status) !== 'ยกเลิก'; });
  return { total: live.length, slips: live.length, kind: 'live', frozen: false,
           label: 'หลังแลก (ยังไม่ปิดตาราง — ตัวเลขยังเปลี่ยนได้)' };
}

function apiGetMyData(viewAs, sessionId) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    const email = v.subject.email;
    const session = sessionId || DEFAULT_SESSION;
    const db = getDb_();

    const sess = readSheet_(db, 'Sessions').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    })[0] || null;

    const allDuties = readSheet_(db, 'Duties').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    });
    const mine = allDuties.filter(function (r) {
      return String(r.Email).toLowerCase() === email;
    });

    const swaps = readSheet_(db, 'Swap_Requests').filter(function (r) {
      return String(r.Session_ID).trim() === session &&
        (String(r.Requester).toLowerCase() === email ||
         String(r.Counterpart).toLowerCase() === email);
    });
    const dutyById = {};
    allDuties.forEach(function (d) { dutyById[String(d.Duty_ID)] = d; });

    // stack 7×3 จาก baseline + locked snapshot (ไม่อ่านจาก Duties ปัจจุบัน)
    const grid = {};
    let total = 0, weekend = 0, evening = 0;
    const add = function (wd, p, n) {
      const k = wd + '|' + p;
      grid[k] = (grid[k] || 0) + n;
      total += n;
      if (Number(wd) >= 6) weekend += n;
      if (p === 'P3') evening += n;
    };
    readSheet_(db, 'Stack_Baseline').forEach(function (r) {
      if (String(r.Email).toLowerCase() === email) add(r.Weekday, String(r.Period), Number(r.Count || 0));
    });
    readSheet_(db, 'Locked_Snapshot').forEach(function (r) {
      if (String(r.Email).toLowerCase() === email) add(r.Weekday, String(r.Period), snapCount_(r.Count));
    });

    // ค่าเฉลี่ยทีมจากแหล่งเดียวกัน
    const per = {};
    readSheet_(db, 'Stack_Baseline').forEach(function (r) {
      const e = String(r.Email).toLowerCase();
      per[e] = (per[e] || 0) + Number(r.Count || 0);
    });
    readSheet_(db, 'Locked_Snapshot').forEach(function (r) {
      const e = String(r.Email).toLowerCase();
      per[e] = (per[e] || 0) + snapCount_(r.Count);
    });
    /* ⭐ ค่าเฉลี่ยต้องคิด "แยกกลุ่ม" อาจารย์กับพนักงาน (มติผู้ใช้ 9 ธ.ค. 69)
       อาจารย์มี stack ของตัวเองเหมือนกัน แต่ระบบไม่เคยจ่ายเวรเพิ่มให้อาจารย์
       (มีแต่เวรคุมวิชาตัวเอง) ถ้าเอามาหารรวมกัน ค่าเฉลี่ยจะถูกถ่วงให้ต่ำกว่าความจริง
       แล้วพนักงานทุกคนดูเหมือนทำงานเกินเฉลี่ยทั้งทีม */
    const typeOf = groupOf_(db);
    const myGroup = typeOf[email] || 'support';
    const avgOf = function (group) {
      const list = Object.keys(per).filter(function (e) { return (typeOf[e] || 'support') === group; });
      if (!list.length) return 0;
      const sum = list.reduce(function (a, e) { return a + per[e]; }, 0);
      return Math.round(sum / list.length * 10) / 10;
    };
    const teamAvg = avgOf(myGroup);

    const mapDuty = function (d) {
      const w = dutyWindow_(d);
      return {
        id: String(d.Duty_ID), date: ymd_(d.Exam_Date), period: String(d.Period),
        start: w.start, end: w.end,
        periodText: periodText_(d.Period, w.start, w.end),
        weekday: Number(d.Weekday || 0), role: String(d.Role),
        section: String(d.Section_Key || ''), room: String(d.Room_Code || ''),
        status: String(d.Status), source: String(d.Source || ''),
        owner: String(d.Email || '').toLowerCase()
      };
    };

    return {
      session: session,
      sessionStatus: sess ? String(sess.Status) : '',
      confirmDeadline: sess ? String(sess.Confirm_Deadline || '') : '',
      swapDeadline: sess ? String(sess.Swap_Deadline || '') : '',
      subject: v.subject,
      actor: v.actor,
      impersonating: v.impersonating,
      duties: mine.map(mapDuty),
      incoming: swaps.filter(function (r) {
        return String(r.Counterpart).toLowerCase() === email &&
               String(r.Status) === 'รอคู่แลกตอบ';
      }).map(function (r) {
        return {
          id: String(r.Swap_ID), from: String(r.Requester),
          dutyA: dutyById[String(r.Duty_A)] ? mapDuty(dutyById[String(r.Duty_A)]) : null,
          dutyB: r.Duty_B && dutyById[String(r.Duty_B)] ? mapDuty(dutyById[String(r.Duty_B)]) : null,
          message: String(r.Message || ''),
          kind: 'ยกเวรให้',   // ระบบนี้มีทางเดียว ไม่มีการแลก 1:1
          byAdmin: String(r.By_Admin || '').toUpperCase() === 'TRUE'
        };
      }),
      outgoing: swaps.filter(function (r) {
        return String(r.Requester).toLowerCase() === email;
      }).map(function (r) {
        return { id: String(r.Swap_ID), to: String(r.Counterpart),
                 toName: String(r.Counterpart || '') || 'ประกาศบนกระดาน',
                 status: String(r.Status),
                 byAdmin: String(r.By_Admin || '').toUpperCase() === 'TRUE' };
      }),
      // stack ก่อนแลก — ตรึงตอนล็อก ใช้ optimize รอบหน้า การยกเวรไม่แตะตัวเลขชุดนี้
      stack: { grid: grid, total: total, weekend: weekend, evening: evening,
               teamAvg: teamAvg, kind: 'draft',
               group: myGroup,
               groupLabel: myGroup === 'faculty' ? 'อาจารย์' : 'พนักงาน',
               teamAvgNote: 'เฉลี่ยของกลุ่ม' +
                 (myGroup === 'faculty' ? 'อาจารย์' : 'พนักงาน') +
                 ' — คิดแยกกลุ่มเพราะระบบไม่จ่ายเวรเพิ่มให้อาจารย์',
               label: 'ก่อนแลก (ทางการ · ใช้จัดเวรรอบหน้า)' },
      // หลังแลก — ปิดตารางแล้วอ่านจาก Final_Snapshot · ยังไม่ปิดก็นับใบที่ถืออยู่ตอนนี้
      actualLoad: actualLoad_(db, session, email, mine)
    };
  });
}

/** ข้อมูลรวมสำหรับหน้า Admin (ตารางรอบสอบ / stack ทั้งทีม / ห้อง / คน) */
function apiGetAdminData(viewAs, sessionId) {
  return guard_(function () {
    const v = resolveView_(viewAs);
    if (!v.actor.isAdmin) throw new Error('เฉพาะ Admin');
    const session = sessionId || DEFAULT_SESSION;
    const db = getDb_();
    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);

    const slots = readSheet_(dst, 'ETL_Slots').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    });
    const rooms = readSheet_(db, 'Rooms');

    // ความจุที่ใช้ได้จริง = ห้องที่ว่าง "ครบทุกช่องครึ่งชั่วโมง" ของช่วงนั้น
    const capBySlot = {};
    const roomCount = {};
    try {
      apiGetCapacityByWindow('', session).data.forEach(function (r) {
        const k = r.date + '|' + r.start + '|' + r.end;
        capBySlot[k] = r.seats;
        roomCount[k] = r.rooms;
      });
    } catch (e) { Logger.log('capacity calc skipped: ' + e.message); }

    const duties = readSheet_(db, 'Duties').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    });
    const dutyBySlot = {};
    duties.forEach(function (d) {
      const k = ymd_(d.Exam_Date) + '|' + String(d.Period);   // เวรยังผูกกับช่วง P ตามหลัก stack
      dutyBySlot[k] = dutyBySlot[k] || { total: 0, confirmed: 0 };
      dutyBySlot[k].total++;
      if (String(d.Status) === 'ยืนยันแล้ว') dutyBySlot[k].confirmed++;
    });

    // stack ทั้งทีม — ใช้ตัวเดียวกับที่ optimizer ใช้ตัดสิน จะได้ไม่มีสองความจริง
    const built = buildStacks_(session);

    const contacts = {};
    readSheet_(db, 'Contacts').forEach(function (r) { contacts[String(r.Email).toLowerCase()] = r; });

    const stackRows = built.people.map(function (s) {
      const c = contacts[s.email] || {};
      return {
        email: s.email, name: String(c.Name || s.email), unit: String(c.Unit || ''),
        // กลุ่มของคน — อาจารย์วัดกับไม้บรรทัดของกลุ่มตัวเอง ห้ามเอามาเทียบกับพนักงาน
        group: s.group || 'support',
        groupLabel: s.group === 'faculty' ? 'อาจารย์' : 'พนักงาน',
        total: s.total,
        rounds: s.rounds,
        // ไม้บรรทัด: คนทั่วไปที่อายุงานเท่ากันควรมีเท่าไหร่
        ref: s.ref,
        // ⭐ ตัวเลขที่ optimizer ใช้จริง ทุกแกนหน่วยเป็น "จำนวนใบ"
        gapTotal: Math.round(s.gapTotal * 10) / 10,   // ภาพรวม
        skew: s.skew,                                  // ความเบ้ของสัดส่วน วัน×ช่วง
        worstGap: s.worstGap, worstCell: s.worstCell,  // ช่องที่เบ้ที่สุด
        /* ธงความเบ้วัดเฉพาะพนักงาน (ผู้ดูแลยืนยัน 2026-12-11)
           อาจารย์มีแต่เวรคุมวิชาตัวเอง 1–2 ใบ "รูปร่าง" ของสัดส่วน 7×3 จึงไม่มีความหมาย
           และระบบไม่เคยจ่ายเวรเพิ่มให้อาจารย์อยู่แล้ว ติดธงไปก็ไม่มีอะไรให้แก้
           คิดที่เซิร์ฟเวอร์ ไม่ใช่ที่หน้าจอ — ไม่งั้นเกณฑ์จะมีสองที่แล้วเพี้ยนไม่พร้อมกัน */
        skewWatched: s.group !== 'faculty',
        skewFlag: s.group !== 'faculty' && Math.abs(s.worstGap || 0) >= OPT_SKEW_FLAG_GAP,
        fairIndex: s.fairIndex,
        isNew: s.isNew,
        byCell: s.byCell, gapCell: s.gapCell,          // 7×3 ใช้วาดตารางวัน×ช่วง
        weekendPct: s.total ? Math.round(s.weekend / s.total * 100) : 0,
        eveningPct: s.total ? Math.round((s.byPeriod.P3 || 0) / s.total * 100) : 0
      };
    }).sort(function (a, b) { return a.gapTotal - b.gapTotal; });

    const pendingSwaps = readSheet_(db, 'Swap_Requests').filter(function (r) {
      return String(r.Session_ID).trim() === session && String(r.Status) === 'รอAdminอนุมัติ';
    }).length;

    const sessRow = readSheet_(db, 'Sessions').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    })[0] || null;

    let optInput = null;
    try { optInput = optInputStatus_(session); }
    catch (e) { Logger.log('optInputStatus_ skipped: ' + e.message); }

    return {
      session: session,
      sessionStatus: sessRow ? String(sessRow.Status || '') : '',
      optInput: optInput,
      confirmDeadline: sessRow ? String(sessRow.Confirm_Deadline || '') : '',
      swapDeadline: sessRow ? String(sessRow.Swap_Deadline || '') : '',
      slots: slots.map(function (r) {
        const date = ymd_(r.Exam_Date);
        const st = hm_(r.Start_Time), en = hm_(r.End_Time);
        const k = date + '|' + st + '|' + en;
        const need = Number(r.Students_Total || 0);
        const cap = capBySlot[k] || 0;
        const d = dutyBySlot[date + '|' + String(r.Period)] || { total: 0, confirmed: 0 };
        return {
          date: date, period: String(r.Period),
          start: st, end: en, time: st && en ? st + '-' + en : '',
          sections: Number(r.Sections_Central || 0),
          extras: Number(r.Extra_Sections || 0),
          students: need, capacity: cap,
          roomsAvailable: roomCount[k] || 0,
          shortfall: Math.max(0, need - cap),
          duties: d.total, confirmed: d.confirmed
        };
      }),
      rooms: rooms.map(function (r) {
        return {
          code: String(r.Room_Code), name: String(r.Room_Name), building: String(r.Building),
          owner: String(r.Owner_Faculty), borrowed: String(r.Is_Borrowed).toUpperCase() === 'TRUE',
          capacity: Number(r.Capacity || 0), examCapacity: Number(r.Exam_Capacity || 0),
          active: String(r.Active).toUpperCase() !== 'FALSE'
        };
      }),
      stack: stackRows,
      fairness: {
        teamRate: built.teamRate,            // ไม้บรรทัดของพนักงาน — ตัวที่ optimizer ใช้
        facultyRate: built.facultyRate,      // ไม้บรรทัดของอาจารย์ คนละชุดกัน
        staffCount: built.staffCount,
        facultyCount: built.facultyCount,
        graceRounds: OPT.NEWCOMER_GRACE_ROUNDS,   // ใช้ติดป้ายคนใหม่เท่านั้น ไม่ใช่เพดาน
        newcomerOkRange: OPT.NEWCOMER_OK_RANGE,  // ช่วงอ้างอิงจากข้อมูลจริง ไม่ได้บังคับ
        weights: OPT.FAIR_WEIGHT,
        // สัดส่วนงานจริงของแต่ละช่อง — ตัวตั้งของการ normalize
        shares: built.shares.cell,
        activeCells: built.shares.activeCells,
        supplyTotal: built.shares.total
      },
      counts: {
        duties: duties.length,
        confirmed: duties.filter(function (d) { return String(d.Status) === 'ยืนยันแล้ว'; }).length,
        pendingSwaps: pendingSwaps,
        rooms: rooms.length,
        people: Object.keys(contacts).length
      }
    };
  });
}
