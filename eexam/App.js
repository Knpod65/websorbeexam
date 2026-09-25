/**
 * App.gs -- server-side data functions for the e-EXAM Sheet-backed system.
 
 * Every exported function here takes (callerEmail, ...args) because it is
 * always invoked through Auth.gs's apiCall(token, fnName, args) dispatcher,
 * which resolves the session token to callerEmail and prepends it. Never
 * trust a role/scope claim from the client -- always re-derive it here via
 * getUserRole(email) / getUserProfile(email) from Auth.gs.
 *
 * Data model (THIS project's own sheets, snapshot-style, see Config.gs):
 *   Courses_Import / Registrations_Import  -- written by Import.gs's ETL pull
 *                                              from E-overloadpay (read-only
 *                                              source of section + instructor
 *                                              truth).
 *   Exam_Responses                          -- one row per Section_Key, this
 *                                              system's own workflow state
 *                                              (responsibility, draft/submit,
 *                                              current instructor submission).
 *   Notifications                           -- simple per-user inbox.
 *   Users                                     -- Layer-2 access control.
 */
function normalizeSectionPart_(value) {
  var text = String(value === null || value === undefined ? '' : value).trim();
  if (!text || /^0+$/.test(text)) return '000';
  if (/^\d+$/.test(text)) {
    var numberText = String(parseInt(text, 10));
    return numberText.length >= 3 ? numberText : ('000' + numberText).slice(-3);
  }
  return text;
}

function sectionLabel_(sec, lab) {
  return normalizeSectionPart_(sec) + '-' + normalizeSectionPart_(lab);
}

function sectionKey_(sessionId, courseCode, sec, lab) {
  return [sessionId, courseCode, normalizeSectionPart_(sec), normalizeSectionPart_(lab)].map(function (value) {
    return String(value === null || value === undefined ? '' : value).trim();
  }).join('|');
}

/**
 * Google Sheets silently auto-converts plain 'YYYY-MM-DD' strings (from
 * opencourse import and the instructor's <input type=date>) into real Date
 * cells. Reading those back gives a JS Date anchored to local midnight;
 * round-tripping that through google.script.run's UTC serialization shifts
 * it back a calendar day for any reader east of UTC (e.g. Asia/Bangkok).
 * Reformat explicitly so the client always sees the intended calendar date.
 */
function normalizeDateOnly_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone() || 'Asia/Bangkok', 'yyyy-MM-dd');
  }
  return value || '';
}

/**
 * Same problem as normalizeDateOnly_ but for time-only cells (e.g. '12:00').
 * Sheets stores these as a Date anchored to its epoch (1899-12-30) with the
 * intended wall-clock hour/minute -- reformatting with the script timezone
 * recovers 'HH:mm' without disturbing the hour, since that's the same
 * timezone Sheets used to build the Date on read.
 */
function normalizeTimeOnly_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone() || 'Asia/Bangkok', 'HH:mm');
  }
  return value || '';
}

/** Preserve ids such as 1/2569 when Google Sheets auto-formats them as dates. */
function normalizeTermId_(value, examSessionId) {
  var sessionText = String(examSessionId || '').trim();
  var sessionMatch = sessionText.match(/^(.+)-(?:MID|FINAL)$/i);
  if (sessionMatch) return sessionMatch[1];
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone() || 'Asia/Bangkok', 'M/yyyy');
  }
  return String(value === null || value === undefined ? '' : value).trim();
}

function requireRole_(email, allowedRoles) {
  var roles = getUserRoles(email);
  var matched = null;
  roles.some(function (role) {
    if (allowedRoles.indexOf(role) !== -1) {
      matched = role;
      return true;
    }
    return false;
  });
  if (!matched) {
    throw new Error('คุณไม่มีสิทธิ์ทำรายการนี้');
  }
  return matched;
}

function programCodeForCourse_(courseCode, explicitTag) {
  if (explicitTag) return String(explicitTag).trim().toUpperCase();
  var code = String(courseCode || '');
  var matched = (typeof COURSE_PREFIX_TO_PROGRAM_ !== 'undefined' ? COURSE_PREFIX_TO_PROGRAM_ : [])
    .filter(function (item) { return code.indexOf(String(item.prefix)) === 0; })[0];
  return matched ? matched.code : '';
}

/** CMU course numbers use the first digit after the 3-digit subject prefix as the level. */
function educationLevelForCourse_(courseCode) {
  var digits = String(courseCode || '').replace(/\D/g, '');
  if (digits.length < 4) return '';
  var levelDigit = Number(digits.charAt(3));
  if (!isFinite(levelDigit)) return '';
  return levelDigit >= 5 ? 'graduate' : 'undergraduate';
}

function programStaffScopeChecker_(email) {
  if (getUserRoles(email).indexOf('admin') !== -1) return function () { return true; };
  var sheet = getOrCreateTargetSheet_(
    TARGET_SHEETS.PROGRAM_STAFF_ASSIGNMENT,
    TARGET_SCHEMAS.Program_Staff_Assignment
  );
  var now = new Date().getTime();
  var norm = normalizeEmail_(email);
  var assignments = sheetRowsAsObjects_(sheet).filter(function (row) {
    if (normalizeEmail_(row.Email) !== norm) return false;
    if (String(row.Status || '').toLowerCase() !== 'active') return false;
    if (row.Start_Date && new Date(row.Start_Date).getTime() > now) return false;
    if (row.End_Date && new Date(row.End_Date).getTime() < now) return false;
    return true;
  });
  return function (section) {
    return assignments.some(function (row) {
      var programMatch = !row.Program_Code ||
        String(row.Program_Code).toUpperCase() === String(section.programCode || '').toUpperCase();
      var assignedLevel = String(row.Education_Level || 'all').trim().toLowerCase();
      var levelMatch = !assignedLevel || assignedLevel === 'all' ||
        assignedLevel === String(section.educationLevel || '').toLowerCase();
      var prefixes = String(row.Course_Prefixes || '').split(',').map(function (v) { return v.trim(); }).filter(String);
      var prefixMatch = !prefixes.length || prefixes.some(function (prefix) {
        return String(section.courseCode || '').indexOf(prefix) === 0;
      });
      return programMatch && levelMatch && prefixMatch;
    });
  };
}

function programStaffCanAccess_(email, section) {
  return programStaffScopeChecker_(email)(section);
}

function addNotification_(targetEmail, title, detail, entityKey) {
  if (!targetEmail) return;
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.NOTIFICATIONS, TARGET_SCHEMAS.Notifications);
  sheet.appendRow([Utilities.getUuid(), targetEmail, title, detail || '', entityKey || '', new Date().toISOString(), false]);
}

function activeSectionExclusions_() {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.SECTION_EXCLUSIONS, TARGET_SCHEMAS.Section_Exclusions);
  var out = {};
  sheetRowsAsObjects_(sheet).forEach(function (row) {
    var active = row.Active === true || String(row.Active).toLowerCase() === 'true';
    if (active && row.Section_Key) out[row.Section_Key] = row;
  });
  return out;
}

function getActiveExamSessionContext_() {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_SESSIONS, TARGET_SCHEMAS.Exam_Sessions);
  var rows = sheetRowsAsObjects_(sheet);
  var activeId = PropertiesService.getScriptProperties().getProperty(ACTIVE_EXAM_SESSION_ID_PROPERTY);
  var selected = null;
  if (activeId) {
    rows.some(function (row) {
      if (String(row.Session_ID) === String(activeId)) { selected = row; return true; }
      return false;
    });
  }
  if (!selected) {
    var openRows = rows.filter(function (row) {
      return ['open', 'active'].indexOf(String(row.Status || '').toLowerCase()) !== -1;
    });
    selected = openRows.length ? openRows[openRows.length - 1] : null;
  }
  if (selected) {
    return {
      sessionId: String(selected.Session_ID || '').trim(),
      termId: normalizeTermId_(selected.Term_ID, selected.Session_ID),
      sessionType: selected.Session_Type || '',
      name: selected.Name || selected.Session_ID,
      openAt: clientDateTimeValue_(selected.Open_At),
      closeAt: clientDateTimeValue_(selected.Close_At),
      status: selected.Status || '',
      legacy: false
    };
  }

  // Backward-compatible view before the first exam session is created.
  var courseSheet = getOrCreateTargetSheet_(TARGET_SHEETS.COURSES_IMPORT, TARGET_SCHEMAS.Courses_Import);
  var courseRows = sheetRowsAsObjects_(courseSheet);
  var latestTerm = courseRows.length ? String(courseRows[courseRows.length - 1].Session_ID || '').trim() : '';
  return {
    sessionId: latestTerm,
    termId: latestTerm,
    sessionType: '',
    name: latestTerm ? 'ข้อมูลภาคการศึกษา ' + latestTerm + ' (ยังไม่ได้สร้างรอบสอบ)' : 'ยังไม่มีรอบสอบ',
    openAt: '',
    closeAt: '',
    status: 'legacy',
    legacy: true
  };
}

function requireActiveExamSession_() {
  var context = getActiveExamSessionContext_();
  if (!context || context.legacy || !context.sessionId) {
    throw new Error('ยังไม่มีรอบสอบที่เปิดใช้งาน กรุณาให้ Admin สร้างและเปิดรอบสอบก่อน');
  }
  return context;
}

function clientDateTimeValue_(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? '' : value.toISOString();
  }
  return String(value);
}

/** Build the active exam-session section list from one term-level ETL snapshot. */
function buildSectionIndex_(includeExcluded, contextOverride) {
  var courseSheet = getOrCreateTargetSheet_(TARGET_SHEETS.COURSES_IMPORT, TARGET_SCHEMAS.Courses_Import);
  var regSheet = getOrCreateTargetSheet_(TARGET_SHEETS.REGISTRATIONS_IMPORT, TARGET_SCHEMAS.Registrations_Import);
  var courses = sheetRowsAsObjects_(courseSheet);
  var regs = sheetRowsAsObjects_(regSheet);
  var context = contextOverride || getActiveExamSessionContext_();

  var byKey = {};
  courses.forEach(function (c) {
    if (context.termId && String(c.Session_ID) !== String(context.termId)) return;
    var sec = normalizeSectionPart_(c.Sec);
    var lab = normalizeSectionPart_(c.Lab);
    var key = sectionKey_(context.sessionId || c.Session_ID, c.Course_Code, sec, lab);
    byKey[key] = {
      sectionKey: key,
      sessionId: context.sessionId || c.Session_ID,
      termId: c.Session_ID,
      courseCode: c.Course_Code,
      sec: sec,
      lab: lab,
      sectionLabel: sectionLabel_(sec, lab),
      courseTitle: c.Course_Title,
      programCode: programCodeForCourse_(c.Course_Code, c.Course_Tag),
      educationLevel: educationLevelForCourse_(c.Course_Code),
      students: Number(c.Students) || 0,
      instructorEmails: [],
      instructorNames: []
    };
  });
  regs.forEach(function (r) {
    if (context.termId && String(r.Session_ID) !== String(context.termId)) return;
    var key = sectionKey_(context.sessionId || r.Session_ID, r.Course_Code, r.Sec, r.Lab);
    if (!byKey[key]) return;
    var em = normalizeEmail_(r.Resolved_Email);
    if (em && byKey[key].instructorEmails.indexOf(em) === -1) byKey[key].instructorEmails.push(em);
    var instructorName = String(r.Instructor_Name_Raw || '').trim();
    if (instructorName && byKey[key].instructorNames.indexOf(instructorName) === -1) {
      byKey[key].instructorNames.push(instructorName);
    }
  });
  // Join real exam schedule (Schedules sheet, keyed by Section_Key) once populated.
  var scheduleSheet = getOrCreateTargetSheet_(TARGET_SHEETS.SCHEDULES, TARGET_SCHEMAS.Schedules);
  sheetRowsAsObjects_(scheduleSheet).forEach(function (s) {
    var scheduleKey = String(s.Section_Key || '').trim();
    if (scheduleKey && byKey[scheduleKey]) {
      byKey[scheduleKey].examDate = normalizeDateOnly_(s.Exam_Date);
      byKey[scheduleKey].startTime = normalizeTimeOnly_(s.Start_Time);
      byKey[scheduleKey].endTime = normalizeTimeOnly_(s.End_Time);
      byKey[scheduleKey].scheduleStatus = s.Status || '';
      
    }
  })
  if (!includeExcluded) {
    // Contacts is the master directory for faculty personnel. Sections with
    // no resolved internal instructor are handled outside this exam workflow.
    Object.keys(byKey).forEach(function (key) {
      if (!byKey[key].instructorEmails.length) delete byKey[key];
    });
    var excluded = activeSectionExclusions_();
    Object.keys(excluded).forEach(function (key) { delete byKey[key]; });
  }
  return byKey;
}

function loadExamResponse_(sectionKey) {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses);
  var rows = sheetRowsAsObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].Section_Key === sectionKey) return { row: rows[i], rowIndex: i + 2, sheet: sheet };
  }
  return { row: null, rowIndex: -1, sheet: sheet };
}

/** Human-friendly personnel label for workflow screens. Email remains the
 * stable identifier in storage, while ordinary screens show the person's
 * name so users do not have to translate account addresses mentally. */
var PERSON_NAME_CACHE_ = null;
function personNameForEmail_(email) {
  var norm = normalizeEmail_(email);
  if (!norm) return '';
  if (!PERSON_NAME_CACHE_) {
    PERSON_NAME_CACHE_ = {};
    sheetRowsAsObjects_(getAuthSheet_('CONTACTS')).forEach(function (row) {
      var key = normalizeEmail_(row.Email);
      if (key && row.Name) PERSON_NAME_CACHE_[key] = String(row.Name).trim();
    });
    sheetRowsAsObjects_(getAuthSheet_('USERS')).forEach(function (row) {
      var key = normalizeEmail_(row.Email);
      if (key && row.Name) PERSON_NAME_CACHE_[key] = String(row.Name).trim();
    });
  }
  return PERSON_NAME_CACHE_[norm] || norm;
}

function writeExamResponseFields_(sheet, rowIndex, fields) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  // Read and write the response row once. The previous implementation made
  // one Sheets API write per field (30+ round trips), which frequently left
  // mobile clients waiting at “กำลังบันทึก” even though the data eventually
  // arrived. A single row write is materially faster and atomic from the
  // user's point of view.
  var range = sheet.getRange(rowIndex, 1, 1, headers.length);
  var row = range.getValues()[0];
  Object.keys(fields).forEach(function (k) {
    var col = headers.indexOf(k);
    if (col === -1) return;
    row[col] = fields[k];
  });
  try {
    range.setValues([row]);
  } catch (err) {
    throw new Error('บันทึกไม่สำเร็จ: ข้อมูลบางช่องถูกปฏิเสธโดยกฎตรวจสอบข้อมูลเก่าในชีต กรุณาแจ้งผู้ดูแลระบบ');
  }
}

function appendExamResponseRow_(sheet, section, fields) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var base = {
    Section_Key: section.sectionKey, Session_ID: section.sessionId, Course_Code: section.courseCode,
    Sec: section.sec, Lab: section.lab, Course_Title: section.courseTitle, Status: 'draft',
    Updated_At: new Date().toISOString()
  };
  var merged = Object.assign({}, base, fields);
  var row = headers.map(function (h) { return merged.hasOwnProperty(h) ? merged[h] : ''; });
  sheet.appendRow(row);
}

function assertSectionAccess_(email, section, allowRoles) {
  var roles = getUserRoles(email);
  if (roles.indexOf('admin') !== -1 && allowRoles.indexOf('admin') !== -1) return 'admin';
  if (roles.indexOf('program_staff') !== -1 &&
      allowRoles.indexOf('program_staff') !== -1 &&
      programStaffCanAccess_(email, section)) return 'program_staff';
  if (roles.indexOf('instructor') !== -1 &&
      allowRoles.indexOf('instructor') !== -1 &&
      section.instructorEmails.indexOf(normalizeEmail_(email)) !== -1) return 'instructor';
  throw new Error('คุณไม่มีสิทธิ์เข้าถึงวิชา-ตอนนี้');
}

/** instructor dashboard: sections where I teach, with my current Exam_Responses status. */
function listMySections(email) {
  requireRole_(email, ['instructor', 'admin']);
  var norm = normalizeEmail_(email);
  var index = buildSectionIndex_();
  var responsesSheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses);
  var responses = sheetRowsAsObjects_(responsesSheet);
  var byKey = {};
  responses.forEach(function (r) { byKey[r.Section_Key] = r; });

  var out = [];
  Object.keys(index).forEach(function (key) {
    var s = index[key];
    if (s.instructorEmails.indexOf(norm) === -1) return;
    var resp = byKey[key];
    out.push({
      sectionKey: key, courseCode: s.courseCode, sec: s.sec, lab: s.lab, sectionLabel: s.sectionLabel,
      courseTitle: s.courseTitle, students: s.students, programCode: s.programCode,
      instructorEmails: s.instructorEmails, instructorNames: s.instructorNames,
      status: resp ? resp.Status : 'not_started',
      responsibleEmail: resp ? resp.Responsible_Email : null,
      responsibleName: resp ? personNameForEmail_(resp.Responsible_Email) : '',
      updatedAt: resp ? resp.Updated_At : null
    });
  });
  return out;
}

/** program_staff / admin: instructor submissions are final and read-only for staff. */
function listFinalSubmissions(email) {
  var role = requireRole_(email, ['program_staff', 'admin']);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses);
  var rows = sheetRowsAsObjects_(sheet);
  var index = buildSectionIndex_();
  var canAccess = role === 'admin' ? function () { return true; } : programStaffScopeChecker_(email);
  return rows.filter(function (r) {
    if (['submitted', 'approved', 'locked'].indexOf(String(r.Status)) === -1) return false;
    if (!index[r.Section_Key]) return false;
    return canAccess(index[r.Section_Key]);
  }).map(function (r) {
    return {
      sectionKey: r.Section_Key, courseCode: r.Course_Code, sec: normalizeSectionPart_(r.Sec), lab: normalizeSectionPart_(r.Lab),
      sectionLabel: sectionLabel_(r.Sec, r.Lab),
      courseTitle: r.Course_Title, responsibleEmail: r.Responsible_Email,
      responsibleName: personNameForEmail_(r.Responsible_Email), submittedAt: r.Submitted_At
    };
  });
}

/** admin: every internal instructor with at least one section this session, for the drill-down directory. */
function listInstructorsForAdmin(email) {
  requireRole_(email, ['admin']);
  var index = buildSectionIndex_();
  var respByKey = {};
  sheetRowsAsObjects_(getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses))
    .forEach(function (r) { respByKey[r.Section_Key] = r; });

  var byInstructor = {};
  Object.keys(index).forEach(function (key) {
    var s = index[key];
    var resp = respByKey[key];
    s.instructorEmails.forEach(function (em, i) {
      if (!byInstructor[em]) {
        byInstructor[em] = { email: em, name: s.instructorNames[i] || '', sectionCount: 0, submittedCount: 0 };
      }
      byInstructor[em].sectionCount++;
      if (resp && ['submitted', 'approved', 'locked'].indexOf(String(resp.Status)) !== -1) {
        byInstructor[em].submittedCount++;
      }
    });
  });
  return Object.keys(byInstructor).map(function (em) {
    var it = byInstructor[em];
    return {
      email: it.email,
      name: it.name || personNameForEmail_(it.email),
      sectionCount: it.sectionCount,
      submittedCount: it.submittedCount
    };
  }).sort(function (a, b) { return String(a.name || a.email).localeCompare(String(b.name || b.email), 'th'); });
}

/** admin: every section a given instructor is on, for the drill-down directory (any status, not just final). */
function getInstructorSectionsForAdmin(email, instructorEmail) {
  requireRole_(email, ['admin']);
  var norm = normalizeEmail_(instructorEmail);
  var index = buildSectionIndex_();
  var respByKey = {};
  sheetRowsAsObjects_(getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses))
    .forEach(function (r) { respByKey[r.Section_Key] = r; });

  var out = [];
  Object.keys(index).forEach(function (key) {
    var s = index[key];
    if (s.instructorEmails.indexOf(norm) === -1) return;
    var resp = respByKey[key];
    out.push({
      sectionKey: key, courseCode: s.courseCode, sec: s.sec, lab: s.lab, sectionLabel: s.sectionLabel,
      courseTitle: s.courseTitle, students: s.students,
      status: resp ? resp.Status : 'not_started',
      responsibleEmail: resp ? resp.Responsible_Email : null,
      responsibleName: resp ? personNameForEmail_(resp.Responsible_Email) : '',
      completeness: computeCompleteness_(resp),
      updatedAt: resp ? resp.Updated_At : null
    });
  });
  return out;
}

function getSectionDetail(email, sectionKey) {
  var index = buildSectionIndex_();
  var section = index[sectionKey];
  if (!section) throw new Error('ไม่พบวิชา-ตอนนี้');
  assertSectionAccess_(email, section, ['instructor', 'program_staff', 'admin']);
  var found = loadExamResponse_(sectionKey);
  var students = getSectionStudents_(section.termId || section.sessionId, section.courseCode, section.sec, section.lab);
  var materials = sheetRowsAsObjects_(
    getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_MATERIALS, TARGET_SCHEMAS.Exam_Materials)
  ).filter(function (row) {
    return String(row.Section_Key) === String(sectionKey) && activeExamMaterial_(row);
  }).sort(function (a, b) {
    return Number(b.Version || 0) - Number(a.Version || 0);
  });
  var audit = sheetRowsAsObjects_(
    getOrCreateTargetSheet_(TARGET_SHEETS.AUDIT_LOG, TARGET_SCHEMAS.Audit_Log)
  ).filter(function (row) {
    return String(row.Entity_Key) === String(sectionKey);
  }).sort(function (a, b) {
    return new Date(b.Created_At) - new Date(a.Created_At);
  }).slice(0, 20).map(function (row) {
    return Object.assign({}, row, { Actor_Name: personNameForEmail_(row.Actor_Email) });
  });
  var responseForClient = found.row ? Object.assign({}, found.row, {
    Responsible_Name: personNameForEmail_(found.row.Responsible_Email),
    Requested_Exam_Date: normalizeDateOnly_(found.row.Requested_Exam_Date),
    Requested_Start_Time: normalizeTimeOnly_(found.row.Requested_Start_Time),
    Requested_End_Time: normalizeTimeOnly_(found.row.Requested_End_Time)
  }) : null;
  return {
    section: section,
    response: responseForClient,
    students: students,
    materials: materials,
    latestMaterial: materials[0] || null,
    audit: audit
  };
}

/** Confirm 'I am the responsible instructor for this section's exam paperwork.' Single-owner. */
function confirmResponsibility(email, sectionKey) {
  requireRole_(email, ['instructor']);
  requireActiveExamSession_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var norm = normalizeEmail_(email);
    var index = buildSectionIndex_();
    var section = index[sectionKey];
    if (!section) throw new Error('ไม่พบวิชา-ตอนนี้');
    if (section.instructorEmails.indexOf(norm) === -1) throw new Error('คุณไม่ใช่ผู้สอนของวิชา-ตอนนี้นี้');

    var found = loadExamResponse_(sectionKey);
    var now = new Date().toISOString();
    if (!found.row) {
      appendExamResponseRow_(found.sheet, section, {
        Status: 'confirmed', Responsible_Email: norm, Confirmed_By: norm, Confirmed_At: now, Updated_At: now
      });
    } else {
      if (found.row.Responsible_Email && normalizeEmail_(found.row.Responsible_Email) !== norm) {
        throw new Error('วิชา-ตอนนี้นี้มีผู้รับผิดชอบแล้ว: ' + found.row.Responsible_Email);
      }
      writeExamResponseFields_(found.sheet, found.rowIndex, {
        Status: found.row.Status === 'not_started' || !found.row.Status ? 'confirmed' : found.row.Status,
        Responsible_Email: norm, Confirmed_By: norm, Confirmed_At: now, Updated_At: now
      });
    }
    logAudit_(email, 'RESPONSIBILITY_CONFIRMED', sectionKey, 'ยืนยันผู้รับผิดชอบหลัก', found.row || null, { Responsible_Email: norm });
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/**
 * saveExamResponse(email, sectionKey, payload, submit)
 * payload: { examFormat, specialInstructions, answerSheetsNeeded }
 * Once submitted, instructor edits remain the current final data immediately.
 * There is no program-staff approval or return-for-revision cycle.
 */
function saveExamResponse(email, sectionKey, payload, submit) {
  requireRole_(email, ['instructor']);
  requireActiveExamSession_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var norm = normalizeEmail_(email);
    var found = loadExamResponse_(sectionKey);
    if (!found.row || normalizeEmail_(found.row.Responsible_Email) !== norm) {
      throw new Error('กรุณายืนยันความรับผิดชอบก่อนบันทึกข้อมูล');
    }
    var now = new Date().toISOString();
    var fields = {
      Exam_Format: (payload && payload.examFormat) || found.row.Exam_Format || '',
      Special_Instructions: (payload && payload.specialInstructions) || '',
      Answer_Sheets_Needed: valueOrExisting_(payload, 'answerSheetsNeeded', found.row.Answer_Sheets_Needed),
      Spare_Percent: getSpareRatePercent(email),
      Exam_Mode: valueOrExisting_(payload, 'examMode', found.row.Exam_Mode),
      Schedule_Confirmed: valueOrExisting_(payload, 'scheduleConfirmed', found.row.Schedule_Confirmed),
      Requested_Exam_Date: valueOrExisting_(payload, 'requestedExamDate', found.row.Requested_Exam_Date),
      Requested_Start_Time: valueOrExisting_(payload, 'requestedStartTime', found.row.Requested_Start_Time),
      Requested_End_Time: valueOrExisting_(payload, 'requestedEndTime', found.row.Requested_End_Time),
      Schedule_Change_Reason: valueOrExisting_(payload, 'scheduleChangeReason', found.row.Schedule_Change_Reason),
      Student_List_Confirmed: valueOrExisting_(payload, 'studentListConfirmed', found.row.Student_List_Confirmed),
      Student_Notes: valueOrExisting_(payload, 'studentNotes', found.row.Student_Notes),
      Room_Type: valueOrExisting_(payload, 'roomType', found.row.Room_Type),
      Expected_Room_Count: valueOrExisting_(payload, 'expectedRoomCount', found.row.Expected_Room_Count),
      Special_Accommodations: valueOrExisting_(payload, 'specialAccommodations', found.row.Special_Accommodations),
      Material_Source: valueOrExisting_(payload, 'materialSource', found.row.Material_Source),
      Print_Sided: valueOrExisting_(payload, 'printSided', found.row.Print_Sided),
      Staple_Mode: valueOrExisting_(payload, 'stapleMode', found.row.Staple_Mode),
      Page_Ranges: valueOrExisting_(payload, 'pageRanges', found.row.Page_Ranges),
      Bluebooks_Per_Student: valueOrExisting_(payload, 'bluebooksPerStudent', found.row.Bluebooks_Per_Student),
      A4_Per_Student: valueOrExisting_(payload, 'a4PerStudent', found.row.A4_Per_Student),
      Answer_Sheet_Type: valueOrExisting_(payload, 'answerSheetType', found.row.Answer_Sheet_Type),
      Answer_Sheet_Send_For_Grading: valueOrExisting_(payload, 'answerSheetSendForGrading', found.row.Answer_Sheet_Send_For_Grading),
      Material_Notes: valueOrExisting_(payload, 'materialNotes', found.row.Material_Notes),
      Draft_Step: valueOrExisting_(payload, 'draftStep', found.row.Draft_Step),
      Wizard_Version: 2,
      Auto_Saved_At: now,
      Updated_At: now
    };
    if (submit) {
      validateExamSubmission_(Object.assign({}, found.row, fields));
      fields.Status = 'submitted';
      fields.Submitted_At = now;
    } else if (['submitted', 'approved', 'locked', 'revision'].indexOf(String(found.row.Status)) !== -1) {
      fields.Status = 'submitted';
      fields.Submitted_At = found.row.Submitted_At || now;
    } else if (!found.row.Status || found.row.Status === 'confirmed') {
      fields.Status = 'draft';
    }
    writeExamResponseFields_(found.sheet, found.rowIndex, fields);
    SpreadsheetApp.flush();
    var saved = loadExamResponse_(sectionKey).row || {};
    if (submit && String(saved.Status || '') !== 'submitted') {
      throw new Error('บันทึกข้อมูลแล้ว แต่ยังไม่สามารถยืนยันเป็นฉบับใช้งานได้ กรุณาลองกดยืนยันอีกครั้ง');
    }
    logAudit_(email, submit ? 'EXAM_RESPONSE_SUBMITTED' : 'EXAM_RESPONSE_SAVED', sectionKey, '', found.row, fields);
    return {
      ok: true,
      status: saved.Status || fields.Status || found.row.Status,
      submittedAt: saved.Submitted_At || fields.Submitted_At || ''
    };
  } finally {
    lock.releaseLock();
  }
}

function valueOrExisting_(payload, key, existingValue) {
  if (payload && Object.prototype.hasOwnProperty.call(payload, key)) {
    return payload[key] === null || payload[key] === undefined ? '' : payload[key];
  }
  return existingValue || '';
}

function validateExamSubmission_(row) {
  if (!row.Exam_Mode) throw new Error('กรุณาเลือกรูปแบบการจัดสอบ');
  // Only a central (registrar-scheduled) exam needs room/print/material
  // logistics -- every other mode (online, in-class, self-arranged, other,
  // no exam) is outside the exam-schedule table this workflow exists to
  // support, so nothing further is required once the mode itself is picked.
  if (row.Exam_Mode !== 'central') return;
  if (!row.Schedule_Confirmed) throw new Error('กรุณายืนยันวันและเวลาสอบ');
  if (String(row.Schedule_Confirmed) === 'no') {
    if (!row.Requested_Exam_Date || !row.Schedule_Change_Reason) {
      throw new Error('การขอเปลี่ยนวันสอบต้องระบุวันที่ใหม่และเหตุผล');
    }
  }
  if (!row.Student_List_Confirmed) throw new Error('กรุณาตรวจรายชื่อนักศึกษา');
  if (String(row.Student_List_Confirmed) === 'no' && !row.Student_Notes) {
    throw new Error('กรุณาระบุหมายเหตุเกี่ยวกับรายชื่อนักศึกษา');
  }
  var roomCount = Number(row.Expected_Room_Count);
  if (!row.Room_Type) throw new Error('กรุณาระบุประเภทห้องที่ต้องการ');
  if (row.Expected_Room_Count === '' || row.Expected_Room_Count === null || row.Expected_Room_Count === undefined ||
      !isFinite(roomCount) || roomCount < 1 || Math.floor(roomCount) !== roomCount) {
    throw new Error('กรุณาระบุจำนวนห้องโดยประมาณเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป');
  }
  if (!row.Material_Source) throw new Error('กรุณาระบุวิธีจัดเตรียมข้อสอบ');
  var bluebooks = Number(row.Bluebooks_Per_Student);
  var a4 = Number(row.A4_Per_Student);
  if (row.Bluebooks_Per_Student === '' || row.Bluebooks_Per_Student === null || row.Bluebooks_Per_Student === undefined ||
      !isFinite(bluebooks) || bluebooks < 0 || Math.floor(bluebooks) !== bluebooks) {
    throw new Error('กรุณาระบุสมุดเขียนตอบต่อคนเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป (ไม่ใช้ให้กรอก 0)');
  }
  if (row.A4_Per_Student === '' || row.A4_Per_Student === null || row.A4_Per_Student === undefined ||
      !isFinite(a4) || a4 < 0 || Math.floor(a4) !== a4) {
    throw new Error('กรุณาระบุกระดาษ A4 ต่อคนเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป (ไม่ใช้ให้กรอก 0)');
  }
  if (['use', 'not_use'].indexOf(String(row.Answer_Sheet_Type)) === -1) {
    throw new Error('กรุณาเลือกว่าจะใช้กระดาษคำตอบแบบฝนมาตรฐานหรือไม่');
  }
  if (row.Material_Source === 'upload') {
    if (!row.Exam_Format) throw new Error('กรุณาระบุประเภทข้อสอบ');
    if (!row.Print_Sided) throw new Error('กรุณาระบุวิธีพิมพ์ข้อสอบ');
    if (!row.Staple_Mode) throw new Error('กรุณาระบุวิธีจัดชุดหรือการเย็บข้อสอบ');
    if (!row.Page_Ranges) throw new Error('กรุณาระบุช่วงหน้าที่ต้องพิมพ์ หรือกรอก “ทั้งหมด”');
    var hasFile = sheetRowsAsObjects_(
      getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_MATERIALS, TARGET_SCHEMAS.Exam_Materials)
    ).some(function (material) {
      return String(material.Section_Key) === String(row.Section_Key) && activeExamMaterial_(material);
    });
    if (!hasFile) throw new Error('กรุณาอัปโหลดไฟล์ข้อสอบอย่างน้อย 1 ไฟล์');
  }
}

function listNotifications(email) {
  var norm = normalizeEmail_(email);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.NOTIFICATIONS, TARGET_SCHEMAS.Notifications);
  var rows = sheetRowsAsObjects_(sheet);
  return rows.filter(function (r) { return normalizeEmail_(r.Email) === norm; })
    .sort(function (a, b) { return new Date(b.Created_At) - new Date(a.Created_At); })
    .slice(0, 50);
}

function markNotificationsRead(email, id) {
  var norm = normalizeEmail_(email);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.NOTIFICATIONS, TARGET_SCHEMAS.Notifications);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return { ok: true };
  var headers = values[0];
  var col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  for (var r = 1; r < values.length; r++) {
    if (normalizeEmail_(values[r][col.Email]) !== norm) continue;
    if (id && id !== 'all' && values[r][col.Id] !== id) continue;
    sheet.getRange(r + 1, col.Read + 1).setValue(true);
  }
  return { ok: true };
}

function listUsers(email) {
  requireRole_(email, ['admin']);
  var sheet = getAuthSheet_('USERS');
  return sheetRowsAsObjects_(sheet)
    .filter(function (row) { return isCmuEmail_(row.Email); })
    .sort(function (a, b) {
      var order = { admin: 0, program_staff: 1, instructor: 2 };
      var ar = parseRoles_(a.Role);
      var br = parseRoles_(b.Role);
      var ao = ar.reduce(function (best, role) { return Math.min(best, order[role] === undefined ? 9 : order[role]); }, 9);
      var bo = br.reduce(function (best, role) { return Math.min(best, order[role] === undefined ? 9 : order[role]); }, 9);
      if (ao !== bo) return ao - bo;
      return String(a.Name || a.Email).localeCompare(String(b.Name || b.Email), 'th');
    });
}

function isCmuEmail_(email) {
  return /@cmu\.ac\.th$/i.test(normalizeEmail_(email));
}

function upsertUser(email, targetEmail, name, role, active) {
  requireRole_(email, ['admin']);
  var norm = normalizeEmail_(targetEmail);
  if (!norm || !EMAIL_REGEX.test(norm)) throw new Error('อีเมลไม่ถูกต้อง');
  if (!isCmuEmail_(norm)) throw new Error('ระบบนี้ใช้เฉพาะอีเมล @cmu.ac.th');
  var roles = parseRoles_(role);
  if (!roles.length) throw new Error('กรุณาเลือกอย่างน้อย 1 บทบาท');
  var roleValue = roles.join(',');

  var sheet = getAuthSheet_('USERS');
  var values = sheet.getDataRange().getValues();
  var headers = values.length ? values[0] : TARGET_SCHEMAS.Users;
  var now = new Date().toISOString();
  for (var r = 1; r < values.length; r++) {
    if (normalizeEmail_(values[r][headers.indexOf('Email')]) === norm) {
      var oldRow = {};
      headers.forEach(function (header, index) { oldRow[header] = values[r][index]; });
      sheet.getRange(r + 1, headers.indexOf('Name') + 1).setValue(name || '');
      sheet.getRange(r + 1, headers.indexOf('Role') + 1).setValue(roleValue);
      sheet.getRange(r + 1, headers.indexOf('Active') + 1).setValue(!!active);
      sheet.getRange(r + 1, headers.indexOf('Updated_At') + 1).setValue(now);
      logAudit_(email, 'USER_UPDATED', norm, '', oldRow, { Email: norm, Name: name || '', Role: roleValue, Active: !!active });
      return { ok: true, created: false };
    }
  }
  sheet.appendRow([norm, name || '', roleValue, !!active, now, now]);
  logAudit_(email, 'USER_CREATED', norm, '', null, { Email: norm, Name: name || '', Role: roleValue, Active: !!active });
  return { ok: true, created: true };
}

/**
 * One-way directory sync for the Users screen.
 * - E-overloadpay Contacts is authoritative for CMU names/contact details.
 * - Every faculty contact becomes an instructor user.
 * - Existing admin/program_staff roles and explicit inactive status are preserved.
 * - Non-CMU identities and blank checkbox rows are removed from Users.
 */
function syncUsersFromEOverloadContacts(email) {
  requireRole_(email, ['admin']);

  var source = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
  var sourceSheet = source.getSheetByName(SOURCE_SHEETS.CONTACTS);
  if (!sourceSheet) throw new Error('ไม่พบชีต Contacts ใน E-overloadpay');
  var sourceRows = readSheetAsObjects_(sourceSheet, SOURCE_SCHEMAS.Contacts)
    .filter(function (row) { return isCmuEmail_(row.Email); });

  var now = new Date().toISOString();
  var targetContacts = getOrCreateTargetSheet_(TARGET_SHEETS.CONTACTS, TARGET_SCHEMAS.Contacts);
  var localContacts = sheetRowsAsObjects_(targetContacts).filter(function (row) { return isCmuEmail_(row.Email); });
  var contactsByEmail = {};
  localContacts.forEach(function (row) { contactsByEmail[normalizeEmail_(row.Email)] = row; });
  sourceRows.forEach(function (row) {
    contactsByEmail[normalizeEmail_(row.Email)] = {
      Email: normalizeEmail_(row.Email), Name: row.Name || '', Unit: row.Unit || '',
      Mobile: row.Mobile || '', Type: row.Type || ''
    };
  });
  var mergedContacts = Object.keys(contactsByEmail).sort().map(function (key) { return contactsByEmail[key]; });
  if (targetContacts.getMaxRows() > 1) {
    targetContacts.getRange(2, 1, targetContacts.getMaxRows() - 1, TARGET_SCHEMAS.Contacts.length).clearContent();
  }
  if (mergedContacts.length) {
    targetContacts.getRange(2, 1, mergedContacts.length, TARGET_SCHEMAS.Contacts.length).setValues(
      mergedContacts.map(function (row) { return TARGET_SCHEMAS.Contacts.map(function (header) { return row[header] || ''; }); })
    );
  }

  var users = getAuthSheet_('USERS');
  var rawExistingUsers = sheetRowsAsObjects_(users).filter(function (row) { return normalizeEmail_(row.Email); });
  var removedNonCmuCount = rawExistingUsers.filter(function (row) { return !isCmuEmail_(row.Email); }).length;
  var existingUsers = rawExistingUsers.filter(function (row) { return isCmuEmail_(row.Email); });
  var usersByEmail = {};
  existingUsers.forEach(function (row) { usersByEmail[normalizeEmail_(row.Email)] = row; });
  var created = 0;
  var updated = 0;
  var facultyCount = 0;

  sourceRows.forEach(function (contact) {
    var targetEmail = normalizeEmail_(contact.Email);
    var type = String(contact.Type || '').trim().toLowerCase();
    var current = usersByEmail[targetEmail];
    if (type !== 'faculty' && !current) return;
    if (type === 'faculty') facultyCount++;

    if (!current) {
      usersByEmail[targetEmail] = {
        Email: targetEmail, Name: contact.Name || targetEmail, Role: 'instructor',
        Active: true, Created_At: now, Updated_At: now
      };
      created++;
      return;
    }

    var roles = parseRoles_(current.Role);
    if (type === 'faculty' && roles.indexOf('instructor') === -1) roles.push('instructor');
    var nextName = contact.Name || current.Name || targetEmail;
    if (nextName !== current.Name || roles.join(',') !== String(current.Role || '')) updated++;
    current.Email = targetEmail;
    current.Name = nextName;
    current.Role = roles.join(',');
    current.Active = !(String(current.Active).toUpperCase() === 'FALSE' || current.Active === false);
    current.Created_At = current.Created_At || now;
    current.Updated_At = now;
  });

  var roleOrder = { admin: 0, program_staff: 1, instructor: 2 };
  var finalUsers = Object.keys(usersByEmail).map(function (key) { return usersByEmail[key]; });
  finalUsers.sort(function (a, b) {
    var ar = parseRoles_(a.Role);
    var br = parseRoles_(b.Role);
    var ao = ar.reduce(function (best, role) { return Math.min(best, roleOrder[role] === undefined ? 9 : roleOrder[role]); }, 9);
    var bo = br.reduce(function (best, role) { return Math.min(best, roleOrder[role] === undefined ? 9 : roleOrder[role]); }, 9);
    if (ao !== bo) return ao - bo;
    return String(a.Name || a.Email).localeCompare(String(b.Name || b.Email), 'th');
  });

  if (users.getMaxRows() > 1) {
    users.getRange(2, 1, users.getMaxRows() - 1, TARGET_SCHEMAS.Users.length).clearContent();
  }
  if (finalUsers.length) {
    users.getRange(2, 1, finalUsers.length, TARGET_SCHEMAS.Users.length).setValues(
      finalUsers.map(function (row) {
        return TARGET_SCHEMAS.Users.map(function (header) {
          return row[header] === undefined || row[header] === null ? '' : row[header];
        });
      })
    );
  }

  logAudit_(email, 'USERS_SYNCED_FROM_EOVERLOAD_CONTACTS', '',
    finalUsers.length + ' users, ' + facultyCount + ' faculty, ' + created + ' created, ' + updated + ' updated');
  return {
    ok: true,
    usersCount: finalUsers.length,
    facultyCount: facultyCount,
    createdCount: created,
    updatedCount: updated,
    removedNonCmuCount: removedNonCmuCount
  };
}
/** One-time bootstrap: seed the first admin into Contacts + Users. Run manually from the Apps Script editor (select this function, click Run). Safe to re-run (idempotent). */
function bootstrapAdmin() {
  var email = "atikant.s@cmu.ac.th";
  var name = "อติกานต์ แสงวิลัย";
  var now = new Date();

  var contacts = getOrCreateTargetSheet_(TARGET_SHEETS.CONTACTS, TARGET_SCHEMAS.Contacts);
  var cRows = contacts.getDataRange().getValues();
  var cFound = false;
  for (var i = 1; i < cRows.length; i++) {
    if (String(cRows[i][0]).trim().toLowerCase() === email) { cFound = true; break; }
  }
  if (!cFound) { contacts.appendRow([email, name, "System", "-", "staff"]); }

  var users = getOrCreateTargetSheet_(TARGET_SHEETS.USERS, TARGET_SCHEMAS.Users);
  var uRows = users.getDataRange().getValues();
  var uFoundRow = -1;
  for (var j = 1; j < uRows.length; j++) {
    if (String(uRows[j][0]).trim().toLowerCase() === email) { uFoundRow = j + 1; break; }
  }
  if (uFoundRow === -1) {
    users.appendRow([email, name, "admin", true, now, now]);
  } else {
    users.getRange(uFoundRow, 3, 1, 4).setValues([["admin", true, uRows[uFoundRow - 1][4] || now, now]]);
  }

  Logger.log("bootstrapAdmin done for " + email);
  return "OK: " + email + " is now admin";
}

function getSpareRatePercent(email) {
  var v = PropertiesService.getScriptProperties().getProperty('SPARE_RATE_PERCENT');
  var n = Number(v);
  return isFinite(n) && n >= 0 ? n : 5;
}

function triggerEtlPull(email, sessionId) {
  requireRole_(email, ['admin']);
  var result = runPullForSession(sessionId, email);
  ensureAcademicTermFromSource_(email, result.sessionId);
  var access = provisionInstructorAccess_(email, result.sessionId);
  var active = getActiveExamSessionContext_();
  var assignment = active && !active.legacy && String(active.termId) === String(result.sessionId)
    ? autoAssignSingleInstructorSections_(email, active.sessionId, active.termId)
    : { assignedCount: 0, singleInstructorCount: 0 };
  result.instructorUsersCreated = access.createdCount;
  result.instructorUsersUpdated = access.updatedCount;
  result.autoAssignedCount = assignment.assignedCount;
  result.singleInstructorCount = assignment.singleInstructorCount;
  return result;
}

/**
 * Ensures resolved instructors can sign in. Existing roles are preserved,
 * and an explicitly inactive account is never reactivated automatically.
 */
function provisionInstructorAccess_(actorEmail, sessionId) {
  var index = buildSectionIndex_(true, { termId: sessionId, sessionId: sessionId });
  var instructorEmails = {};
  Object.keys(index).forEach(function (key) {
    var section = index[key];
    if (sessionId && String(section.sessionId) !== String(sessionId)) return;
    section.instructorEmails.forEach(function (email) { instructorEmails[email] = true; });
  });

  var contactsByEmail = {};
  sheetRowsAsObjects_(getOrCreateTargetSheet_(TARGET_SHEETS.CONTACTS, TARGET_SCHEMAS.Contacts))
    .forEach(function (row) { contactsByEmail[normalizeEmail_(row.Email)] = row; });

  var users = getOrCreateTargetSheet_(TARGET_SHEETS.USERS, TARGET_SCHEMAS.Users);
  var values = users.getDataRange().getValues();
  var headers = values[0];
  var rowByEmail = {};
  for (var i = 1; i < values.length; i++) {
    rowByEmail[normalizeEmail_(values[i][headers.indexOf('Email')])] = i + 1;
  }

  var created = 0;
  var updated = 0;
  var now = new Date().toISOString();
  Object.keys(instructorEmails).forEach(function (email) {
    var rowIndex = rowByEmail[email];
    var contact = contactsByEmail[email] || {};
    if (!rowIndex) {
      users.appendRow([email, contact.Name || email, 'instructor', true, now, now]);
      created++;
      return;
    }
    var currentRole = users.getRange(rowIndex, headers.indexOf('Role') + 1).getValue();
    var roles = parseRoles_(currentRole);
    if (roles.indexOf('instructor') !== -1) return;
    roles.push('instructor');
    users.getRange(rowIndex, headers.indexOf('Role') + 1).setValue(roles.join(','));
    users.getRange(rowIndex, headers.indexOf('Updated_At') + 1).setValue(now);
    updated++;
  });
  logAudit_(actorEmail, 'INSTRUCTOR_ACCESS_PROVISIONED', sessionId, created + ' created, ' + updated + ' updated');
  return { createdCount: created, updatedCount: updated };
}

function ensureAcademicTermFromSource_(actorEmail, termId) {
  var source = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
  var sourceSheet = source.getSheetByName(SOURCE_SHEETS.SESSIONS);
  var sourceRows = readSheetAsObjects_(sourceSheet, SOURCE_SCHEMAS.Sessions);
  var sourceTerm = null;
  sourceRows.some(function (row) {
    if (normalizeTermId_(row.Session_ID, '') === String(termId)) { sourceTerm = row; return true; }
    return false;
  });
  // e-Overloadpay and e-EXAM have separate lifecycles.  The source term may be
  // archived for workload-payment purposes while its exam round is still open.
  // Therefore the target term status must follow e-EXAM's own open exam session,
  // never the source Sessions.Status value.
  var examSessionsSheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_SESSIONS, TARGET_SCHEMAS.Exam_Sessions);
  var hasOpenExamSession = sheetRowsAsObjects_(examSessionsSheet).some(function (row) {
    return normalizeTermId_(row.Term_ID, '') === String(termId) && String(row.Status || '').toLowerCase() === 'open';
  });
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.ACADEMIC_TERMS, TARGET_SCHEMAS.Academic_Terms);
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  for (var i = 1; i < values.length; i++) {
    if (normalizeTermId_(values[i][headers.indexOf('Term_ID')], '') !== String(termId)) continue;
    var existingStatus = values[i][headers.indexOf('Status')];
    writeExamResponseFields_(sheet, i + 1, {
      Academic_Year: sourceTerm ? sourceTerm.Academic_Year : '',
      Semester: sourceTerm ? sourceTerm.Semester : '',
      Status: hasOpenExamSession ? 'Active' : (existingStatus || 'Synced')
    });
    return;
  }
  var record = {
    Term_ID: termId,
    Academic_Year: sourceTerm ? sourceTerm.Academic_Year : '',
    Semester: sourceTerm ? sourceTerm.Semester : '',
    Start_Date: '',
    End_Date: '',
    Status: hasOpenExamSession ? 'Active' : 'Synced'
  };
  sheet.appendRow(headers.map(function (header) { return record[header] === undefined ? '' : record[header]; }));
  var createdRow = sheet.getLastRow();
  var termColumn = headers.indexOf('Term_ID') + 1;
  sheet.getRange(createdRow, termColumn).setNumberFormat('@').setValue(termId);
  logAudit_(actorEmail, 'ACADEMIC_TERM_SYNCED', termId, '');
}

function listSourceSessions(email) {
  requireRole_(email, ['admin']);
  var source = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
  var sheet = source.getSheetByName(SOURCE_SHEETS.SESSIONS);
  if (!sheet) throw new Error('ไม่พบชีต Sessions ในข้อมูลต้นทาง');
  return readSheetAsObjects_(sheet, SOURCE_SCHEMAS.Sessions).map(function (row) {
    return {
      sessionId: String(row.Session_ID || '').trim(),
      semester: row.Semester,
      academicYear: row.Academic_Year,
      name: row.Session_Name,
      status: row.Status
    };
  });
}

/**
 * Assign the sole resolved instructor as responsible after an ETL pull.
 * Existing responsibility/workflow rows are never overwritten.
 */
function autoAssignSingleInstructorSections_(actorEmail, sessionId, termId) {
  var active = getActiveExamSessionContext_();
  var resolvedTermId = termId || (active && active.termId) || '';
  var index = buildSectionIndex_(false, { sessionId: sessionId, termId: resolvedTermId });
  var responseSheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses);
  var headers = responseSheet.getRange(1, 1, 1, responseSheet.getLastColumn()).getValues()[0];
  var existing = {};
  var rowIndexByKey = {};
  sheetRowsAsObjects_(responseSheet).forEach(function (row, index) {
    existing[row.Section_Key] = row;
    rowIndexByKey[row.Section_Key] = index + 2;
  });
  var assigned = 0;
  var single = 0;
  var now = new Date().toISOString();
  var newRows = [];
  Object.keys(index).forEach(function (key) {
    var section = index[key];
    if (sessionId && String(section.sessionId) !== String(sessionId)) return;
    if (section.instructorEmails.length !== 1) return;
    single++;
    var current = existing[key];
    if (current && current.Responsible_Email) return;
    var responsible = section.instructorEmails[0];
    if (!current) {
      var record = {
        Section_Key: section.sectionKey,
        Session_ID: section.sessionId,
        Course_Code: section.courseCode,
        Sec: section.sec,
        Lab: section.lab,
        Course_Title: section.courseTitle,
        Status: 'confirmed',
        Responsible_Email: responsible,
        Confirmed_By: 'system:auto-single-instructor',
        Confirmed_At: now,
        Updated_At: now
      };
      newRows.push(headers.map(function (header) {
        return record[header] === undefined ? '' : record[header];
      }));
    } else {
      writeExamResponseFields_(responseSheet, rowIndexByKey[key], {
        Status: current.Status && current.Status !== 'not_started' ? current.Status : 'confirmed',
        Responsible_Email: responsible,
        Confirmed_By: 'system:auto-single-instructor',
        Confirmed_At: now,
        Updated_At: now
      });
    }
    assigned++;
  });
  if (newRows.length) {
    responseSheet.getRange(responseSheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
  }
  logAudit_(actorEmail, 'AUTO_ASSIGN_SINGLE_INSTRUCTOR', sessionId, assigned + ' sections assigned');
  return { assignedCount: assigned, singleInstructorCount: single };
}

/** Admin-safe idempotent backfill for the currently active exam session. */
function reconcileActiveSessionResponsibilities(email) {
  requireRole_(email, ['admin']);
  var active = getActiveExamSessionContext_();
  if (!active || active.legacy || !active.sessionId) throw new Error('ยังไม่มีรอบสอบที่เปิดใช้งาน');
  var assignment = autoAssignSingleInstructorSections_(email, active.sessionId, active.termId);
  var tracking = listTracking(email);
  var external = listExternalSections(email);
  return {
    ok: true,
    sessionId: active.sessionId,
    assignedCount: assignment.assignedCount,
    singleInstructorCount: assignment.singleInstructorCount,
    waitingForSelfConfirmation: tracking.filter(function (row) { return !row.responsibleEmail; }).length,
    externalSections: external.length,
    totalInternalSections: tracking.length
  };
}

/** Manual editor helper for a one-time production backfill. */
function backfillActiveSessionResponsibilities() {
  var email = (Session.getActiveUser() && Session.getActiveUser().getEmail()) ||
    (Session.getEffectiveUser() && Session.getEffectiveUser().getEmail()) || '';
  if (!email) throw new Error('ไม่สามารถระบุบัญชีผู้ดูแลระบบได้');
  return reconcileActiveSessionResponsibilities(email);
}

/** Shared overview, tracking, final-submission, reporting, and administration helpers. */

/** Completeness % (0-100) for one Exam_Responses row, used across overview/tracking/final-data UI. */
function computeCompleteness_(resp) {
  if (!resp) return 0;
  if (['submitted', 'approved', 'locked'].indexOf(String(resp.Status)) !== -1) return 100;
  var isCentral = resp.Exam_Mode === 'central';
  var checks = [
    !!resp.Responsible_Email,
    !!resp.Exam_Mode,
    !isCentral || !!resp.Schedule_Confirmed,
    !isCentral || !!resp.Student_List_Confirmed,
    !isCentral || !!resp.Material_Source,
    !isCentral || resp.Material_Source !== 'upload' || !!resp.Exam_Format,
    resp.Status === 'submitted' || resp.Status === 'approved' || resp.Status === 'locked'
  ];
  var complete = checks.filter(function (value) { return value; }).length;
  return Math.round((complete / checks.length) * 100);
}
/** instructor sections enriched with completeness % (used by richer overview/section list UI). */
function listMySectionsWithCompleteness(email) {
  var mine = listMySections(email);
  var respSheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses);
  var byKey = {};
  sheetRowsAsObjects_(respSheet).forEach(function (r) { byKey[r.Section_Key] = r; });
  return mine.map(function (s) {
    return Object.assign({}, s, { completeness: computeCompleteness_(byKey[s.sectionKey]) });
  });
}


function logAudit_(actorEmail, action, entityKey, detail, oldValue, newValue, reason) {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.AUDIT_LOG, TARGET_SCHEMAS.Audit_Log);
  sheet.appendRow([
    Utilities.getUuid(), normalizeEmail_(actorEmail), action, entityKey || '',
    detail || '', new Date().toISOString(),
    oldValue === undefined ? '' : JSON.stringify(oldValue),
    newValue === undefined ? '' : JSON.stringify(newValue),
    reason || ''
  ]);
}

/** overview: role-aware dashboard payload (stat cards, action items, today's queue). */
function getOverviewCounts(email, requestedRole) {
  var roles = getUserRoles(email);
  var allowedPreviewRoles = ['instructor', 'program_staff', 'admin'];
  var role = roles.indexOf(requestedRole) !== -1 ? requestedRole : getUserRole(email);
  if (roles.indexOf('admin') !== -1 && allowedPreviewRoles.indexOf(requestedRole) !== -1) {
    role = requestedRole;
  }
  var index = buildSectionIndex_();
  var respSheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses);
  var byKey = {};
  sheetRowsAsObjects_(respSheet).forEach(function (r) { byKey[r.Section_Key] = r; });

  if (role === 'instructor') {
    var instructorEmail = normalizeEmail_(email);
    var mine = roles.indexOf('instructor') !== -1 ? listMySections(email) : [];
    var pending = mine.filter(function (s) { return s.status === 'not_started'; }).length;
    var approved = mine.filter(function (s) { return ['submitted', 'approved', 'locked'].indexOf(s.status) !== -1; }).length;
    var inProgress = mine.filter(function (s) { return ['confirmed', 'draft', 'revision'].indexOf(s.status) !== -1; }).length;
    var actionItems = [];
    mine.filter(function (s) { return s.status === 'not_started'; }).forEach(function (s) {
      actionItems.push({ title: 'ยืนยันว่าฉันรับผิดชอบ ' + s.courseCode + ' ตอน ' + s.sectionLabel, detail: 'ยังไม่มีผู้รับผิดชอบ', sectionKey: s.sectionKey, action: 'confirm' });
    });
    mine.filter(function (s) {
      return s.status === 'confirmed' && normalizeEmail_(s.responsibleEmail) === instructorEmail;
    }).forEach(function (s) {
      actionItems.push({
        title: 'ตรวจรายชื่อนักศึกษาและกรอกข้อมูลสอบ ' + s.courseCode + ' ตอน ' + s.sectionLabel,
        detail: 'เซคนี้พร้อมดำเนินการ ไม่ต้องรอเซคอื่นหรือรอ Admin นำวิชาออก',
        sectionKey: s.sectionKey,
        action: 'open'
      });
    });
    mine.filter(function (s) {
      return s.status === 'draft' && normalizeEmail_(s.responsibleEmail) === instructorEmail;
    }).forEach(function (s) {
      var c = computeCompleteness_(byKey[s.sectionKey]);
      actionItems.push({ title: 'กรอกข้อมูลข้อสอบ ' + s.courseCode, detail: 'แบบร่างครบ ' + c + '%', sectionKey: s.sectionKey, action: 'open' });
    });
    var recentRows = mine.map(function (s) {
      var resp = byKey[s.sectionKey];
      return {
        sectionKey: s.sectionKey, courseCode: s.courseCode, sec: s.sec, lab: s.lab, sectionLabel: s.sectionLabel, courseTitle: s.courseTitle, status: s.status,
        completeness: computeCompleteness_(resp), responsibleEmail: resp ? resp.Responsible_Email : null,
        responsibleName: resp ? personNameForEmail_(resp.Responsible_Email) : '',
        updatedAt: resp ? resp.Updated_At : null, students: s.students, programCode: s.programCode,
        instructorNames: s.instructorNames || []
      };
    }).sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); });
    return {
      role: role, total: mine.length, pending: pending, approved: approved,
      inProgress: inProgress, revisionCount: 0,
      unownedSection: mine.filter(function (s) { return s.status === 'not_started'; })[0] || null,
      activeSession: getActiveExamSessionContext_(),
      actionItems: actionItems.slice(0, 5), recentRows: recentRows
    };
  }

  // program_staff / admin: readiness-by-step + backlog-by-owner + today's queue
  var overviewCanAccess = role === 'admin' ? function () { return true; } : programStaffScopeChecker_(email);
  var keys = Object.keys(index).filter(function (key) {
    return overviewCanAccess(index[key]);
  });
  var total = keys.length;
  var hasResponsible = 0, dataComplete = 0, filesComplete = 0, reviewed = 0;
  var backlogInstructor = 0, backlogProgram = 0, backlogAdmin = 0;
  var todayQueue = [];
  keys.forEach(function (key) {
    var resp = byKey[key];
    var s = index[key];
    var completeness = computeCompleteness_(resp);
    if (resp && resp.Responsible_Email) { hasResponsible++; } else { backlogInstructor++; }
    if (completeness >= 100) dataComplete++;
    if (resp && resp.Exam_Format) filesComplete++;
    if (resp && ['submitted', 'approved', 'locked'].indexOf(String(resp.Status)) !== -1) reviewed++;
    backlogProgram = 0;
    if (resp && resp.Status === 'revision') backlogInstructor++;
    todayQueue.push({
      sectionKey: key, courseCode: s.courseCode, sec: s.sec, lab: s.lab, sectionLabel: s.sectionLabel, courseTitle: s.courseTitle,
      status: resp ? resp.Status : 'not_started', completeness: completeness,
      responsibleEmail: resp ? resp.Responsible_Email : null,
      responsibleName: resp ? personNameForEmail_(resp.Responsible_Email) : ''
    });
  });
  todayQueue.sort(function (a, b) { return a.completeness - b.completeness; });
  // Unmatched source instructors are external identities under the Contacts-master
  // policy, not admin backlog. Actionable internal data issues are tracked elsewhere.
  backlogAdmin = 0;
  return {
    role: role, total: total,
    readiness: { hasResponsible: hasResponsible, dataComplete: dataComplete, filesComplete: filesComplete, reviewed: reviewed },
    backlogByOwner: { instructor: backlogInstructor, program: backlogProgram, admin: backlogAdmin },
    todayQueue: todayQueue.slice(0, 10)
  };
}

/** instructor: raise a change request against a section (e.g. wrong section data, need help). */
function requestChange(email, sectionKey, detail) {
  requireActiveExamSession_();
  if (!detail || !String(detail).trim()) throw new Error('กรุณาระบุรายละเอียดคำขอ');
  var section = buildSectionIndex_()[sectionKey];
  if (!section) throw new Error('ไม่พบวิชา-ตอนนี้');
  assertSectionAccess_(email, section, ['instructor', 'program_staff', 'admin']);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.CHANGE_REQUESTS, TARGET_SCHEMAS.Change_Requests);
  var id = Utilities.getUuid();
  sheet.appendRow([id, sectionKey || '', normalizeEmail_(email), String(detail).trim(), 'open', new Date().toISOString(), '', '', '']);
  logAudit_(email, 'CHANGE_REQUEST_CREATED', sectionKey, detail);
  return { ok: true, id: id };
}

/** program_staff / admin: open change requests. */
function listChangeRequests(email) {
  var role = requireRole_(email, ['program_staff', 'admin']);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.CHANGE_REQUESTS, TARGET_SCHEMAS.Change_Requests);
  var rows = sheetRowsAsObjects_(sheet);
  if (role === 'admin') return rows.map(function (row) {
    return Object.assign({}, row, { Requested_By_Name: personNameForEmail_(row.Requested_By) });
  });
  var index = buildSectionIndex_();
  var canAccess = programStaffScopeChecker_(email);
  return rows.filter(function (row) {
    return index[row.Section_Key] && canAccess(index[row.Section_Key]);
  }).map(function (row) {
    return Object.assign({}, row, { Requested_By_Name: personNameForEmail_(row.Requested_By) });
  });
}

function resolveChangeRequest(email, id, resolution, decision) {
  var role = requireRole_(email, ['program_staff', 'admin']);
  requireActiveExamSession_();
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.CHANGE_REQUESTS, TARGET_SCHEMAS.Change_Requests);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return { ok: true };
  var headers = values[0]; var col = {}; headers.forEach(function (h, i) { col[h] = i; });
  for (var r = 1; r < values.length; r++) {
    if (values[r][col.Id] === id) {
      if (role !== 'admin') {
        var index = buildSectionIndex_();
        var section = index[values[r][col.Section_Key]];
        if (!section || !programStaffCanAccess_(email, section)) throw new Error('คุณไม่มีสิทธิ์จัดการคำขอนี้');
      }
      var status = ['approved', 'more_info', 'rejected', 'resolved'].indexOf(String(decision || '')) !== -1
        ? String(decision) : 'resolved';
      sheet.getRange(r + 1, col.Status + 1).setValue(status);
      sheet.getRange(r + 1, col.Resolved_By + 1).setValue(normalizeEmail_(email));
      sheet.getRange(r + 1, col.Resolved_At + 1).setValue(new Date().toISOString());
      sheet.getRange(r + 1, col.Resolution + 1).setValue(resolution || '');
      break;
    }
  }
  logAudit_(email, 'CHANGE_REQUEST_' + String(decision || 'resolved').toUpperCase(), id, resolution);
  return { ok: true };
}

/** program_staff / admin: readiness tracking across all sections. */
function listTracking(email) {
  var role = requireRole_(email, ['program_staff', 'admin']);
  var index = buildSectionIndex_();
  var respSheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses);
  var byKey = {};
  sheetRowsAsObjects_(respSheet).forEach(function (r) { byKey[r.Section_Key] = r; });
  var canAccess = role === 'admin' ? function () { return true; } : programStaffScopeChecker_(email);
  return Object.keys(index).filter(function (key) {
    return canAccess(index[key]);
  }).map(function (key) {
    var s = index[key]; var resp = byKey[key];
    return {
      sectionKey: key, courseCode: s.courseCode, sec: s.sec, lab: s.lab, sectionLabel: s.sectionLabel, courseTitle: s.courseTitle,
      programCode: s.programCode, educationLevel: s.educationLevel,
      instructorCount: s.instructorEmails.length,
      instructorEmails: s.instructorEmails,
      instructorNames: s.instructorNames,
      responsibilityMode: s.instructorEmails.length === 1 ? 'automatic' : 'self_confirmation',
      status: resp ? resp.Status : 'not_started',
      responsibleEmail: resp ? resp.Responsible_Email : null,
      responsibleName: resp ? personNameForEmail_(resp.Responsible_Email) : '',
      completeness: computeCompleteness_(resp)
    };
  });
}

/** program_staff / admin: aggregate report by status. */
function getProgramReports(email) {
  requireRole_(email, ['program_staff', 'admin']);
  var tracking = listTracking(email);
  var byStatus = {};
  tracking.forEach(function (t) { byStatus[t.status] = (byStatus[t.status] || 0) + 1; });
  var ready = (byStatus.submitted || 0) + (byStatus.approved || 0) + (byStatus.locked || 0);
  return {
    totalSections: tracking.length,
    byStatus: byStatus,
    readinessPercent: tracking.length ? Math.round(ready / tracking.length * 100) : 0,
    pendingRows: tracking.filter(function (row) {
      return ['submitted', 'approved', 'locked'].indexOf(row.status) === -1;
    }),
    rows: tracking
  };
}

/** admin: exam sessions created under synced academic terms. */
function listSessions(email) {
  requireRole_(email, ['admin']);
  var sessionSheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_SESSIONS, TARGET_SCHEMAS.Exam_Sessions);
  var courseRows = sheetRowsAsObjects_(
    getOrCreateTargetSheet_(TARGET_SHEETS.COURSES_IMPORT, TARGET_SCHEMAS.Courses_Import)
  );
  var activeId = PropertiesService.getScriptProperties().getProperty(ACTIVE_EXAM_SESSION_ID_PROPERTY);
  return sheetRowsAsObjects_(sessionSheet).map(function (row) {
    return {
      sessionId: row.Session_ID,
      termId: normalizeTermId_(row.Term_ID, row.Session_ID),
      sessionType: row.Session_Type,
      name: row.Name,
      openAt: clientDateTimeValue_(row.Open_At),
      closeAt: clientDateTimeValue_(row.Close_At),
      status: row.Status,
      active: String(row.Session_ID) === String(activeId),
      courseRows: courseRows.filter(function (course) {
        return String(course.Session_ID) === normalizeTermId_(row.Term_ID, row.Session_ID);
      }).length
    };
  });
}

function createExamSession(email, payload) {
  requireRole_(email, ['admin']);
  payload = payload || {};
  var termId = String(payload.termId || '').trim();
  var type = String(payload.sessionType || '').trim().toUpperCase();
  if (!termId) throw new Error('กรุณาเลือกภาคการศึกษา');
  if (['MID', 'FINAL'].indexOf(type) === -1) throw new Error('กรุณาเลือกกลางภาคหรือปลายภาค');
  if (payload.openAt && payload.closeAt && new Date(payload.openAt) >= new Date(payload.closeAt)) {
    throw new Error('เวลาปิดรับข้อมูลต้องอยู่หลังเวลาเปิดรับข้อมูล');
  }
  var hasSyncedCourses = sheetRowsAsObjects_(
    getOrCreateTargetSheet_(TARGET_SHEETS.COURSES_IMPORT, TARGET_SCHEMAS.Courses_Import)
  ).some(function (row) { return String(row.Session_ID) === termId; });
  if (!hasSyncedCourses) throw new Error('ยังไม่มีข้อมูลวิชาของ ' + termId + ' กรุณาซิงก์ข้อมูลก่อนสร้างรอบสอบ');
  var sessionId = termId + '-' + type;
  var now = new Date().toISOString();
  var name = String(payload.name || '').trim() || ((type === 'MID' ? 'กลางภาค ' : 'ปลายภาค ') + termId);
  var record = {
    Session_ID: sessionId,
    Term_ID: termId,
    Session_Type: type,
    Name: name,
    Open_At: payload.openAt || '',
    Close_At: payload.closeAt || '',
    Status: payload.activate ? 'open' : 'draft',
    Created_At: now,
    Updated_At: now
  };
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_SESSIONS, TARGET_SCHEMAS.Exam_Sessions);
    var rows = sheetRowsAsObjects_(sheet);
    if (rows.some(function (row) { return String(row.Session_ID) === sessionId; })) {
      throw new Error('มีรอบ ' + sessionId + ' อยู่แล้ว');
    }
    sheet.appendRow(TARGET_SCHEMAS.Exam_Sessions.map(function (header) {
      return record[header] === undefined ? '' : record[header];
    }));
    var createdRow = sheet.getLastRow();
    var termColumn = TARGET_SCHEMAS.Exam_Sessions.indexOf('Term_ID') + 1;
    sheet.getRange(createdRow, termColumn).setNumberFormat('@').setValue(termId);
  } finally {
    lock.releaseLock();
  }
  logAudit_(email, 'EXAM_SESSION_CREATED', sessionId, name);
  if (payload.activate) activateExamSession(email, sessionId);
  return { ok: true, sessionId: sessionId };
}

function activateExamSession(email, sessionId) {
  requireRole_(email, ['admin']);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var found = null;
  try {
    var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_SESSIONS, TARGET_SCHEMAS.Exam_Sessions);
    var values = sheet.getDataRange().getValues();
    var headers = values[0];
    var now = new Date().toISOString();
    for (var i = 1; i < values.length; i++) {
      var id = String(values[i][headers.indexOf('Session_ID')]);
      var status = String(values[i][headers.indexOf('Status')] || '').toLowerCase();
      if (id === String(sessionId)) {
        found = values[i];
        sheet.getRange(i + 1, headers.indexOf('Status') + 1).setValue('open');
        sheet.getRange(i + 1, headers.indexOf('Updated_At') + 1).setValue(now);
      } else if (status === 'open') {
        sheet.getRange(i + 1, headers.indexOf('Status') + 1).setValue('paused');
        sheet.getRange(i + 1, headers.indexOf('Updated_At') + 1).setValue(now);
      }
    }
    if (!found) throw new Error('ไม่พบรอบสอบที่เลือก');
    PropertiesService.getScriptProperties().setProperty(ACTIVE_EXAM_SESSION_ID_PROPERTY, String(sessionId));
  } finally {
    lock.releaseLock();
  }
  var assignment = autoAssignSingleInstructorSections_(
    email,
    sessionId,
    normalizeTermId_(found[headers.indexOf('Term_ID')], sessionId)
  );
  logAudit_(email, 'EXAM_SESSION_ACTIVATED', sessionId, assignment.assignedCount + ' auto-assigned');
  return { ok: true, autoAssignedCount: assignment.assignedCount };
}

function getActiveExamSession(email) {
  requireRole_(email, ['instructor', 'program_staff', 'admin']);
  return getActiveExamSessionContext_();
}

/** admin: raw Import_Log rows (ETL run history). */
function listImportLog(email) {
  requireRole_(email, ['admin']);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.IMPORT_LOG, TARGET_SCHEMAS.Import_Log);
  var rows = sheetRowsAsObjects_(sheet);
  return rows.sort(function (a, b) { return new Date(b.Pulled_At) - new Date(a.Pulled_At); }).slice(0, 30)
    .map(function (row) {
      row.Session_ID = normalizeTermId_(row.Session_ID, '');
      return row;
    });
}

/** admin: unmatched instructors from the last ETL pull, for data-quality triage. */
function listUnmatchedInstructors(email) {
  requireRole_(email, ['admin']);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.UNMATCHED_INSTRUCTORS, TARGET_SCHEMAS.Unmatched_Instructors);
  return sheetRowsAsObjects_(sheet);
}

/** admin: response/collection tracking -- identical data to program tracking, exposed for admin's own tab. */
function listCollectionStatus(email) {
  requireRole_(email, ['admin']);
  return listTracking(email);
}

function listExcludedSections(email) {
  requireRole_(email, ['admin']);
  var active = getActiveExamSessionContext_();
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.SECTION_EXCLUSIONS, TARGET_SCHEMAS.Section_Exclusions);
  return sheetRowsAsObjects_(sheet).filter(function (row) {
    var enabled = row.Active === true || String(row.Active).toLowerCase() === 'true';
    return enabled && (!active.sessionId || String(row.Session_ID) === String(active.sessionId));
  });
}

/** Sections taught only by identities outside the Contacts master directory. */
function listExternalSections(email) {
  var role = requireRole_(email, ['program_staff', 'admin']);
  var index = buildSectionIndex_(true);
  var canAccess = role === 'admin' ? function () { return true; } : programStaffScopeChecker_(email);
  return Object.keys(index).map(function (key) { return index[key]; }).filter(function (section) {
    return section.instructorEmails.length === 0 && canAccess(section);
  }).map(function (section) {
    return {
      sectionKey: section.sectionKey,
      courseCode: section.courseCode,
      sec: section.sec,
      lab: section.lab,
      sectionLabel: section.sectionLabel,
      courseTitle: section.courseTitle,
      instructorNames: section.instructorNames,
      reason: 'ไม่พบผู้สอนใน Contacts — จัดสอบภายนอกคณะ'
    };
  });
}

function excludeSection(email, sectionKey, reason) {
  requireRole_(email, ['admin']);
  requireActiveExamSession_();
  var section = buildSectionIndex_(true)[sectionKey];
  if (!section) throw new Error('ไม่พบวิชา-ตอนนี้');
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.SECTION_EXCLUSIONS, TARGET_SCHEMAS.Section_Exclusions);
  var rows = sheet.getDataRange().getValues();
  var headers = rows[0];
  var now = new Date().toISOString();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][headers.indexOf('Section_Key')]) !== String(sectionKey)) continue;
    writeExamResponseFields_(sheet, i + 1, {
      Reason: reason || '',
      Active: true,
      Excluded_By: normalizeEmail_(email),
      Excluded_At: now,
      Restored_By: '',
      Restored_At: ''
    });
    logAudit_(email, 'SECTION_EXCLUDED', sectionKey, reason || '');
    return { ok: true };
  }
  var record = {
    Section_Key: section.sectionKey, Session_ID: section.sessionId, Course_Code: section.courseCode,
    Sec: section.sec, Lab: section.lab, Course_Title: section.courseTitle,
    Reason: reason || '', Active: true, Excluded_By: normalizeEmail_(email), Excluded_At: now
  };
  sheet.appendRow(headers.map(function (header) { return record[header] === undefined ? '' : record[header]; }));
  logAudit_(email, 'SECTION_EXCLUDED', sectionKey, reason || '');
  return { ok: true };
}

function restoreSection(email, sectionKey) {
  requireRole_(email, ['admin']);
  requireActiveExamSession_();
  var section = buildSectionIndex_(true)[sectionKey];
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.SECTION_EXCLUSIONS, TARGET_SCHEMAS.Section_Exclusions);
  var rows = sheet.getDataRange().getValues();
  var headers = rows[0];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][headers.indexOf('Section_Key')]) !== String(sectionKey)) continue;
    writeExamResponseFields_(sheet, i + 1, {
      Active: false,
      Restored_By: normalizeEmail_(email),
      Restored_At: new Date().toISOString()
    });
    logAudit_(email, 'SECTION_RESTORED', sectionKey, '');
    if (section) autoAssignSingleInstructorSections_(email, section.sessionId, section.termId);
    return { ok: true };
  }
  throw new Error('ไม่พบรายการที่ไม่นำมาคิด');
}

/** admin: exam-file status per section. Printing/distribution is handled outside this app. */
function listMaterialsStatus(email) {
  requireRole_(email, ['admin']);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_RESPONSES, TARGET_SCHEMAS.Exam_Responses);
  var activeSections = buildSectionIndex_();
  var materialSheet = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_MATERIALS, TARGET_SCHEMAS.Exam_Materials);
  var filesBySection = {};
  sheetRowsAsObjects_(materialSheet).forEach(function (item) {
    if (!activeExamMaterial_(item)) return;
    var key = item.Section_Key;
    if (!filesBySection[key]) filesBySection[key] = [];
    filesBySection[key].push(item);
  });
  Object.keys(filesBySection).forEach(function (key) {
    filesBySection[key].sort(function (a, b) { return Number(b.Version || 0) - Number(a.Version || 0); });
  });
  return sheetRowsAsObjects_(sheet).filter(function (r) {
    return !!activeSections[r.Section_Key];
  }).map(function (r) {
    var files = filesBySection[r.Section_Key] || [];
    var latest = files[0] || null;
    return {
      sectionKey: r.Section_Key, courseCode: r.Course_Code, sec: r.Sec, lab: r.Lab,
      examFormat: r.Exam_Format || '', status: r.Status,
      responsibleEmail: r.Responsible_Email || '',
      responsibleName: personNameForEmail_(r.Responsible_Email),
      hasFile: !!latest,
      fileCount: files.length,
      files: files,
      latestFileId: latest ? latest.File_ID : '',
      latestFileName: latest ? latest.File_Name : '',
      latestVersion: latest ? latest.Version : ''
    };
  });
}

/** admin > system > reports & audit tab. */
function getAuditLog(email) {
  requireRole_(email, ['admin']);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.AUDIT_LOG, TARGET_SCHEMAS.Audit_Log);
  var rows = sheetRowsAsObjects_(sheet);
  return rows.sort(function (a, b) { return new Date(b.Created_At) - new Date(a.Created_At); }).slice(0, 100);
}

/** admin > system > sheets tab: raw counts of every ETL/system sheet, for data-quality visibility. */
function getSheetsSummary(email) {
  requireRole_(email, ['admin']);
  var ss = getTargetSpreadsheet_();
  return Object.keys(TARGET_SCHEMAS).map(function (schemaName) {
    var key = schemaKeyForName_(schemaName);
    var sheetName = TARGET_SHEETS[key] || schemaName;
    var sheet = ss.getSheetByName(sheetName);
    var rowCount = sheet ? Math.max(0, sheet.getLastRow() - 1) : 0;
    return { key: schemaName, sheetName: sheetName, exists: !!sheet, rowCount: rowCount };
  });
}

/** admin > system > security tab: read-only view of the current auth configuration. */
function getSecuritySettings(email) {
  requireRole_(email, ['admin']);
  return {
    sessionTtlHours: SESSION_TTL_MS / 3600000,
    otpTtlMinutes: OTP_TTL_SEC / 60,
    otpMaxTries: OTP_MAX_TRIES,
    otpResendCooldownSec: OTP_RESEND_COOLDOWN_SEC,
    otpMaxPerHour: OTP_MAX_PER_HOUR,
    otpMailMode: 'GmailApp · ข้อความล้วนและ HTML',
    otpFromEmail: PropertiesService.getScriptProperties().getProperty('OTP_FROM_EMAIL') || 'polsci.ecwp@gmail.com',
    otpReplyTo: PropertiesService.getScriptProperties().getProperty('OTP_REPLY_TO_EMAIL') || 'polsci.ecwp@gmail.com'
  };
}

/** admin > system > states tab: the canonical workflow-status reference. */
function getStatusReference(email) {
  requireRole_(email, ['admin']);
  return [
    { key: 'not_started', label: 'ยังไม่มีผู้รับผิดชอบ' },
    { key: 'confirmed', label: 'ยืนยันผู้รับผิดชอบแล้ว' },
    { key: 'draft', label: 'กำลังจัดทำข้อมูล (แบบร่าง)' },
    { key: 'submitted', label: 'ข้อมูลฉบับใช้งาน (อาจารย์แก้ไขได้)' },
    { key: 'revision', label: 'แบบร่างเดิม (อาจารย์แก้ไขได้)' },
    { key: 'approved', label: 'ข้อมูลฉบับใช้งานจากระบบเดิม' }
  ];
}

/** Parse a pasted student-roster CSV (regist_student_faculty.csv format: ID,NAME,SNAME,COURSENO,SECLEC,SECLAB,...,TYPE_REGIST,TRM,SEMESTER,YEAR,MAJOR) into row objects. */
function parseStudentsCsv_(csvText) {
  var table = Utilities.parseCsv(csvText);
  if (!table || table.length < 2) return [];
  var headers = table[0].map(function (h) { return String(h).replace(/^\uFEFF/, '').trim().toUpperCase(); });
  var idx = {};
  headers.forEach(function (h, i) { idx[h] = i; });
  var required = ['ID', 'NAME', 'SNAME', 'COURSENO', 'SECLEC', 'SECLAB'];
  required.forEach(function (h) {
    if (idx[h] === undefined) throw new Error('ไฟล์ CSV ไม่มีคอลัมน์ที่จำเป็น: ' + h);
  });
  return table.slice(1)
    .filter(function (row) { return row.some(function (c) { return String(c).trim() !== ''; }); })
    .map(function (row) {
      return {
        Student_ID: String(row[idx.ID] || '').trim(),
        Name: String(row[idx.NAME] || '').trim(),
        SName: String(row[idx.SNAME] || '').trim(),
        Course_Code: String(row[idx.COURSENO] || '').trim(),
        Sec: normalizeSectionPart_(row[idx.SECLEC]),
        Lab: normalizeSectionPart_(row[idx.SECLAB]),
        Type_Regist: idx.TYPE_REGIST !== undefined ? String(row[idx.TYPE_REGIST] || '').trim() : '',
        Major: idx.MAJOR !== undefined ? String(row[idx.MAJOR] || '').trim() : '',
        Semester: idx.SEMESTER !== undefined ? String(row[idx.SEMESTER] || '').trim() : '',
        Year: idx.YEAR !== undefined ? String(row[idx.YEAR] || '').trim() : ''
      };
    });
}

/** admin: import a per-semester student roster CSV, tagged to sessionId (replaces prior snapshot for that session, like the Courses/Registrations ETL pull). */
function importStudents(email, sessionId, csvText) {
  requireRole_(email, ['admin']);
  if (!sessionId) throw new Error('กรุณาระบุ Session_ID');
  if (!csvText || !String(csvText).trim()) throw new Error('กรุณาวางข้อมูล CSV รายชื่อนักศึกษา');

  var parsed = parseStudentsCsv_(csvText);
  if (parsed.length === 0) throw new Error('ไม่พบข้อมูลนักศึกษาในไฟล์ที่วาง');

  var invalidRows = parsed.filter(function (row) {
    return !row.Student_ID || !row.Course_Code;
  });
  if (invalidRows.length) {
    throw new Error('พบข้อมูลนักศึกษาไม่ครบ ' + invalidRows.length + ' แถว กรุณาตรวจ Student ID และรหัสวิชา');
  }
  var fileTerms = {};
  parsed.forEach(function (row) {
    if (row.Semester && row.Year) fileTerms[row.Semester + '/' + row.Year] = true;
  });
  var detectedTerms = Object.keys(fileTerms);
  if (detectedTerms.length > 1) {
    throw new Error('ไฟล์มีข้อมูลมากกว่าหนึ่งภาคการศึกษา: ' + detectedTerms.join(', '));
  }
  if (detectedTerms.length === 1 && String(detectedTerms[0]) !== String(sessionId)) {
    throw new Error('ภาคในไฟล์คือ ' + detectedTerms[0] + ' แต่เลือก ' + sessionId + ' กรุณาเลือกให้ตรงกัน');
  }

  var batchId = Utilities.getUuid();
  var pulledAt = new Date();
  var rows = parsed.map(function (s) {
    return {
      Session_ID: sessionId, Student_ID: s.Student_ID, Name: s.Name, SName: s.SName,
      Course_Code: s.Course_Code, Sec: s.Sec, Lab: s.Lab,
      Type_Regist: s.Type_Regist, Major: s.Major,
      Import_Batch_ID: batchId, Pulled_At: pulledAt
    };
  });
  writeSnapshotRows_(TARGET_SHEETS.STUDENTS_IMPORT, TARGET_SCHEMAS.Students_Import, rows, { sessionId: sessionId });
  logAudit_(email, 'STUDENTS_IMPORTED', sessionId, rows.length + ' rows');
  return { ok: true, count: rows.length, sessionId: sessionId, batchId: batchId };
}

/** Students registered in one section (Session_ID + Course_Code + Sec + Lab), for the instructor roster view. */
function getSectionStudents_(sessionId, courseCode, sec, lab) {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.STUDENTS_IMPORT, TARGET_SCHEMAS.Students_Import);
  var rows = sheetRowsAsObjects_(sheet);
  return rows.filter(function (r) {
    return String(r.Session_ID) === String(sessionId) &&
      String(r.Course_Code) === String(courseCode) &&
      normalizeSectionPart_(r.Sec) === normalizeSectionPart_(sec) &&
      normalizeSectionPart_(r.Lab) === normalizeSectionPart_(lab);
  }).map(function (r) {
    return { studentId: r.Student_ID, name: r.Name, sname: r.SName, typeRegist: r.Type_Regist, major: r.Major };
  });
}

/** admin/program_staff: distinct sessions that currently have an imported student roster, with row counts. */
function listStudentImportSessions(email) {
  requireRole_(email, ['admin', 'program_staff']);
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.STUDENTS_IMPORT, TARGET_SCHEMAS.Students_Import);
  var rows = sheetRowsAsObjects_(sheet);
  var bySession = {};
  rows.forEach(function (r) {
    var sid = r.Session_ID || '(ไม่ระบุ)';
    bySession[sid] = (bySession[sid] || 0) + 1;
  });
  return Object.keys(bySession).map(function (sid) { return { sessionId: sid, studentRows: bySession[sid] }; });
}

function listProgramAssignments(email) {
  requireRole_(email, ['admin']);
  return sheetRowsAsObjects_(
    getOrCreateTargetSheet_(
      TARGET_SHEETS.PROGRAM_STAFF_ASSIGNMENT,
      TARGET_SCHEMAS.Program_Staff_Assignment
    )
  ).map(function (row) {
    return Object.assign({}, row, {
      Start_Date: normalizeDateOnly_(row.Start_Date),
      End_Date: normalizeDateOnly_(row.End_Date)
    });
  });
}

function upsertProgramAssignment(email, payload) {
  requireRole_(email, ['admin']);
  payload = payload || {};
  var targetEmail = normalizeEmail_(payload.email);
  if (!targetEmail || !EMAIL_REGEX.test(targetEmail)) throw new Error('อีเมลผู้ดูแลไม่ถูกต้อง');
  if (!payload.programCode) throw new Error('กรุณาระบุหลักสูตร');
  var targetUser = findUserRow_(targetEmail);
  if (!targetUser || getUserRoles(targetEmail).indexOf('program_staff') === -1) {
    throw new Error('ผู้ดูแลต้องเป็นบัญชีที่เปิดใช้งานและมีบทบาทเจ้าหน้าที่หลักสูตรก่อน');
  }
  var educationLevel = String(payload.educationLevel || 'all').trim().toLowerCase();
  if (['all', 'undergraduate', 'graduate'].indexOf(educationLevel) === -1) {
    throw new Error('ระดับการศึกษาต้องเป็น all, undergraduate หรือ graduate');
  }
  var programCode = String(payload.programCode).trim().toUpperCase();
  if (['IA', 'GOV', 'PA', 'STB'].indexOf(programCode) === -1) {
    throw new Error('รหัสหลักสูตรไม่ถูกต้อง');
  }
  var coursePrefixes = String(payload.coursePrefixes || '').split(',').map(function (prefix) {
    return String(prefix).trim();
  }).filter(Boolean);
  if (!coursePrefixes.length || coursePrefixes.some(function (prefix) { return !/^\d{3}$/.test(prefix); })) {
    throw new Error('กลุ่มรหัสวิชาต้องเป็นเลข 3 หลัก เช่น 126 หรือ 131,140');
  }
  coursePrefixes = coursePrefixes.filter(function (prefix, index) { return coursePrefixes.indexOf(prefix) === index; });
  if (payload.startDate && payload.endDate && new Date(payload.startDate) > new Date(payload.endDate)) {
    throw new Error('วันเริ่มมีผลต้องไม่อยู่หลังวันสิ้นสุด');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sheet = getOrCreateTargetSheet_(
      TARGET_SHEETS.PROGRAM_STAFF_ASSIGNMENT,
      TARGET_SCHEMAS.Program_Staff_Assignment
    );
    var values = sheet.getDataRange().getValues();
    var headers = values[0];
    var now = new Date().toISOString();
    var id = payload.id || Utilities.getUuid();
    var record = {
      Id: id,
      Email: targetEmail,
      Program_Code: programCode,
      Education_Level: educationLevel,
      Course_Prefixes: coursePrefixes.join(','),
      Start_Date: payload.startDate || '',
      End_Date: payload.endDate || '',
      Status: payload.status || 'active',
      Created_At: now,
      Updated_At: now
    };

    for (var r = 1; r < values.length; r++) {
      if (String(values[r][headers.indexOf('Id')]) !== String(id)) continue;
      record.Created_At = values[r][headers.indexOf('Created_At')] || now;
      sheet.getRange(r + 1, 1, 1, headers.length).setValues([
        headers.map(function (header) { return record[header] === undefined ? '' : record[header]; })
      ]);
      logAudit_(email, 'PROGRAM_ASSIGNMENT_UPDATED', id, '', null, record);
      return { ok: true, id: id, created: false };
    }

    var duplicate = sheetRowsAsObjects_(sheet).some(function (row) {
      return normalizeEmail_(row.Email) === targetEmail &&
        String(row.Program_Code).toUpperCase() === programCode &&
        String(row.Education_Level).toLowerCase() === educationLevel &&
        String(row.Course_Prefixes).replace(/\s/g, '') === coursePrefixes.join(',') &&
        String(row.Status).toLowerCase() === 'active';
    });
    if (duplicate) throw new Error('มีขอบเขตการดูแลนี้อยู่แล้ว');

    sheet.appendRow(headers.map(function (header) { return record[header] === undefined ? '' : record[header]; }));
    logAudit_(email, 'PROGRAM_ASSIGNMENT_CREATED', id, '', null, record);
    return { ok: true, id: id, created: true };
  } finally {
    lock.releaseLock();
  }
}

function endProgramAssignment(email, id) {
  requireRole_(email, ['admin']);
  if (!id) throw new Error('ไม่พบรหัสการมอบหมาย');
  var sheet = getOrCreateTargetSheet_(
    TARGET_SHEETS.PROGRAM_STAFF_ASSIGNMENT,
    TARGET_SCHEMAS.Program_Staff_Assignment
  );
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][headers.indexOf('Id')]) !== String(id)) continue;
    sheet.getRange(r + 1, headers.indexOf('Status') + 1).setValue('inactive');
    sheet.getRange(r + 1, headers.indexOf('End_Date') + 1).setValue(new Date());
    sheet.getRange(r + 1, headers.indexOf('Updated_At') + 1).setValue(new Date().toISOString());
    logAudit_(email, 'PROGRAM_ASSIGNMENT_ENDED', id, '', null, { Status: 'inactive' });
    return { ok: true };
  }
  throw new Error('ไม่พบการมอบหมาย');
}
