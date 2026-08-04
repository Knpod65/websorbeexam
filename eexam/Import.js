/**
 * Import.gs
 * On-demand ETL pull from E-overloadpay into this project's OWN sheets.
 * READ-ONLY against the source: never call setValue/appendRow/clear etc.
 * on anything opened from SOURCE_SPREADSHEET_ID.
 *
 * Architecture: 'pull on command' (Option C), not a live view and not an
 * automatic sync. An admin triggers a pull (menu item below) whenever
 * E-overloadpay's data for a session should be re-imported. Each pull is
 * a full snapshot for that Session_ID, tagged with an Import_Batch_ID and
 * Pulled_At timestamp so past calculations stay auditable.
 */

// This is a STANDALONE Apps Script project (no bound Sheet/Doc/Form), so
// SpreadsheetApp.getUi() is not available here -- there is no host UI to
// attach a menu to. The admin-facing entry point is therefore a plain
// function, run directly from the Apps Script editor (Run > runPullForSession)
// or later from a simple HTML form / time-driven trigger.

/**
 * Admin entry point: run this directly from the Apps Script editor.
 * Edit the sessionId below (or wire it to a UI later) and click Run.
 */
function runPullForSession(sessionId, actorEmail) {
  var selectedSessionId = sessionId || getDefaultSourceSessionId_();
  var result = pullFromEOverloadpay(selectedSessionId, actorEmail);
  Logger.log(buildPullSummaryMessage_(result));
  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

/** Uses the active source session, falling back to the newest row in Sessions. */
function getDefaultSourceSessionId_() {
  var sourceSS = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
  var sheet = sourceSS.getSheetByName(SOURCE_SHEETS.SESSIONS);
  if (!sheet) throw new Error('ไม่พบชีต Sessions ในข้อมูลต้นทาง');
  var rows = readSheetAsObjects_(sheet, SOURCE_SCHEMAS.Sessions);
  if (!rows.length) throw new Error('ยังไม่มี Session ในข้อมูลต้นทาง');
  var active = rows.filter(function (row) {
    return String(row.Status || '').trim().toLowerCase() === 'active';
  });
  return String((active.length ? active[active.length - 1] : rows[rows.length - 1]).Session_ID).trim();
}

/**
 * Main ETL entry point. Pulls Courses/Registrations/Contacts from
 * E-overloadpay filtered by sessionId, resolves instructor identity
 * against this project's own Contacts sheet, and writes a timestamped
 * snapshot into this project's own sheets. Read-only against the source.
 *
 * @param {string} sessionId e.g. '1/2569'
 * @return {Object} summary
 */
function pullFromEOverloadpay(sessionId, actorEmail) {
  if (!sessionId) throw new Error('sessionId is required');

  var lock = LockService.getScriptLock();
  lock.waitLock(30 * 1000);
  try {
    // STEP 1 -- Extract (read-only)
    var sourceSS = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
    var coursesSheet = sourceSS.getSheetByName(SOURCE_SHEETS.COURSES);
    var regSheet = sourceSS.getSheetByName(SOURCE_SHEETS.REGISTRATIONS);
    var contactsSheet = sourceSS.getSheetByName(SOURCE_SHEETS.CONTACTS);
    if (!coursesSheet || !regSheet || !contactsSheet) {
      throw new Error('ไม่พบชีต Courses/Registrations/Contacts ในสเปรดชีตต้นทาง E-overloadpay -- ตรวจสอบสิทธิ์การเข้าถึงหรือโครงสร้างชีต');
    }

    var coursesRaw = readSheetAsObjects_(coursesSheet, SOURCE_SCHEMAS.Courses);
    var regRaw = readSheetAsObjects_(regSheet, SOURCE_SCHEMAS.Registrations);
    var contactsRawSource = readSheetAsObjects_(contactsSheet, SOURCE_SCHEMAS.Contacts);

    // STEP 2 -- Filter by Session_ID
    var courses = coursesRaw.filter(function (r) { return String(r.Session_ID).trim() === String(sessionId).trim(); });
    var regs = regRaw.filter(function (r) { return String(r.Session_ID).trim() === String(sessionId).trim(); });

    if (courses.length === 0) {
      throw new Error(
        'ไม่พบข้อมูล Session_ID = \'' + sessionId + '\' ในชีต Courses ของ E-overloadpay -- ' +
        'ตรวจสอบว่า E-overloadpay นำเข้าข้อมูลเทอมนี้แล้วหรือยัง หรือสะกด Session_ID ถูกต้องหรือไม่'
      );
    }

    // STEP 3 -- Build Contacts directory.
    // Prefer THIS project's own Contacts sheet (admin-maintained) over the
    // source's Contacts sheet, but merge in the source's Contacts too so a
    // first-time pull still has something to resolve names against.
    var ownContactsSheet = getOrCreateTargetSheet_(TARGET_SHEETS.CONTACTS, TARGET_SCHEMAS.Contacts);
    var ownContactsRaw = readSheetAsObjects_(ownContactsSheet, TARGET_SCHEMAS.Contacts);
    var contactsAddedCount = seedMissingSourceContacts_(ownContactsSheet, ownContactsRaw, contactsRawSource);
    if (contactsAddedCount) ownContactsRaw = readSheetAsObjects_(ownContactsSheet, TARGET_SCHEMAS.Contacts);
    var mergedContactsRaw = mergeContactsSources_(ownContactsRaw, contactsRawSource);

    var aliasSheet = getOrCreateTargetSheet_(TARGET_SHEETS.INSTRUCTOR_ALIASES, TARGET_SCHEMAS.Instructor_Aliases);
    var aliasRows = readSheetAsObjects_(aliasSheet, TARGET_SCHEMAS.Instructor_Aliases);
    var aliasMap = buildAliasMap_(aliasRows);

    var contactsDir = buildContactsDirectory_(mergedContactsRaw);

    // STEP 4 -- Transform: join Registrations with Contacts
    var batchId = Utilities.getUuid();
    var pulledAt = new Date();
    var resolvedRegs = [];
    var unmatched = [];

    regs.forEach(function (row) {
      var rawKey = String(row.Instructor_Key || '').trim();
      var rawName = String(row.Instructor_Name || '').trim();
      var isEmail = EMAIL_REGEX.test(rawKey);

      var person = null;
      var matchMethod = '';

      if (isEmail) {
        person = contactsDir.byEmail[rawKey.toLowerCase()] || null;
        matchMethod = person ? 'email_key' : 'email_key_not_in_contacts';
      } else {
        var resolved = resolveAgainstContacts_(rawName, contactsDir, aliasMap);
        person = resolved.person;
        matchMethod = resolved.method;
      }

      if (!person) {
        unmatched.push({
          Session_ID: row.Session_ID,
          Course_Code: row.Course_Code,
          Sec: normalizeSectionPart_(row.Sec),
          Lab: normalizeSectionPart_(row.Lab),
          Instructor_Name_Raw: rawName || rawKey,
          Reason: isEmail ? 'อีเมลไม่พบใน Contacts' : 'ไม่พบชื่อที่ตรงกันใน Contacts (ตรวจสอบการสะกด/เพิ่ม alias)',
          Import_Batch_ID: batchId,
          Pulled_At: pulledAt
        });
      }

      resolvedRegs.push({
        Session_ID: row.Session_ID,
        Course_Code: row.Course_Code,
        Sec: normalizeSectionPart_(row.Sec),
        Lab: normalizeSectionPart_(row.Lab),
        Instructor_Key_Raw: rawKey,
        Instructor_Name_Raw: rawName,
        Students_Count: row.Students_Count,
        Co_Teach_Fraction: row.Co_Teach_Fraction,
        Source_Role: row.Source_Role,
        Course_Tag: row.Course_Tag,
        Resolved_Email: person ? person.email : '',
        Resolved_Unit: person ? person.unit : '',
        Resolved_Type: person ? person.type : '',
        Match_Method: matchMethod,
        Import_Batch_ID: batchId,
        Pulled_At: pulledAt
      });
    });

    var coursesOut = courses.map(function (c) {
      return {
        Session_ID: c.Session_ID,
        Course_Code: c.Course_Code,
        Sec: normalizeSectionPart_(c.Sec),
        Lab: normalizeSectionPart_(c.Lab),
        Course_Type: c.Course_Type,
        Credits: c.Credits,
        Students: c.Students,
        Lecturer_Raw: c.Lecturer,
        Coinstructors_Raw: c.Coinstructors,
        Course_Title: c.Course_Title,
        Course_Tag: c.Course_Tag,
        Import_Batch_ID: batchId,
        Pulled_At: pulledAt
      };
    });

    // STEP 5 -- Load: write snapshot into THIS project's own sheets only
    writeSnapshotRows_(TARGET_SHEETS.COURSES_IMPORT, TARGET_SCHEMAS.Courses_Import, coursesOut, { sessionId: sessionId });
    writeSnapshotRows_(TARGET_SHEETS.REGISTRATIONS_IMPORT, TARGET_SCHEMAS.Registrations_Import, resolvedRegs, { sessionId: sessionId });
    writeSnapshotRows_(TARGET_SHEETS.UNMATCHED_INSTRUCTORS, TARGET_SCHEMAS.Unmatched_Instructors, unmatched, { sessionId: sessionId });

    // STEP 6 -- Log the batch for audit
    appendImportLog_({
      Import_Batch_ID: batchId,
      Session_ID: sessionId,
      Pulled_At: pulledAt,
      Pulled_By: normalizeEmail_(actorEmail) ||
        ((Session.getActiveUser() && Session.getActiveUser().getEmail()) || 'unknown'),
      Courses_Count: coursesOut.length,
      Registrations_Count: resolvedRegs.length,
      Matched_Count: resolvedRegs.length - unmatched.length,
      Unmatched_Count: unmatched.length,
      Status: unmatched.length > 0 ? 'COMPLETED_WITH_UNMATCHED' : 'COMPLETED',
      Notes: ''
    });

    return {
      batchId: batchId,
      sessionId: sessionId,
      coursesCount: coursesOut.length,
      registrationsCount: resolvedRegs.length,
      matchedCount: resolvedRegs.length - unmatched.length,
      unmatchedCount: unmatched.length,
      contactsAddedCount: contactsAddedCount,
      unmatched: unmatched
    };
  } finally {
    lock.releaseLock();
  }
}

/** Copies only missing source contacts into the target directory; never overwrites local edits. */
function seedMissingSourceContacts_(targetSheet, existingRows, sourceRows) {
  var known = {};
  existingRows.forEach(function (row) {
    var email = String(row.Email || '').trim().toLowerCase();
    if (email) known[email] = true;
  });
  var additions = [];
  sourceRows.forEach(function (row) {
    var email = String(row.Email || '').trim().toLowerCase();
    if (!email || known[email]) return;
    known[email] = true;
    additions.push([
      email,
      row.Name || '',
      row.Unit || '',
      row.Mobile || '',
      row.Type || ''
    ]);
  });
  if (additions.length) {
    targetSheet.getRange(targetSheet.getLastRow() + 1, 1, additions.length, TARGET_SCHEMAS.Contacts.length)
      .setValues(additions);
  }
  return additions.length;
}

function buildPullSummaryMessage_(result) {
  var msg = 'Session_ID: ' + result.sessionId + '\n' +
    'จำนวนวิชาที่ดึงมาได้: ' + result.coursesCount + '\n' +
    'จำนวนแถวผู้สอน (Registrations): ' + result.registrationsCount + '\n' +
    'จับคู่กับ Contacts สำเร็จ: ' + result.matchedCount + '\n' +
    'ไม่พบผู้สอนที่ตรงกัน: ' + result.unmatchedCount + '\n';
  if (result.unmatchedCount > 0) {
    msg += '\nดูรายชื่อที่ไม่ตรงกันได้ที่ชีต \'' + TARGET_SHEETS.UNMATCHED_INSTRUCTORS + '\' ' +
      'กรุณาเพิ่ม/แก้ไขชื่อใน Contacts แล้วดึงข้อมูลใหม่อีกครั้ง';
  }
  return msg;
}

/**
 * Reads a sheet's data range into an array of plain objects keyed by the
 * given expected header order. Throws if the actual header row doesn't
 * match what's expected, so silent column drift on the source is caught
 * instead of misreading data by position.
 */
function readSheetAsObjects_(sheet, expectedHeaders) {
  var values = sheet.getDataRange().getValues();
  if (values.length === 0) return [];
  var headers = values[0].map(function (h) { return String(h).trim(); });
  expectedHeaders.forEach(function (h, i) {
    if (headers[i] !== h) {
      throw new Error(
        'โครงสร้างชีต \'' + sheet.getName() + '\' เปลี่ยนไปจากที่คาดไว้ ' +
        '(คอลัมน์ที่ ' + (i + 1) + ' คาดว่าเป็น \'' + h + '\' แต่พบ \'' + headers[i] + '\') -- ' +
        'ตรวจสอบว่า E-overloadpay แก้โครงสร้างชีตหรือไม่ก่อนดึงข้อมูลใหม่'
      );
    }
  });
  var rows = values.slice(1).filter(function (row) {
    return row.some(function (cell) { return cell !== '' && cell !== null; });
  });
  return rows.map(function (row) {
    var obj = {};
    headers.forEach(function (h, i) { obj[h] = row[i]; });
    return obj;
  });
}

/**
 * Merges THIS project's own Contacts (priority) with the source's Contacts
 * sheet (fallback), deduped by lowercase email. Used only in-memory to
 * build the resolution directory -- never written back anywhere.
 */
function mergeContactsSources_(ownRows, sourceRows) {
  var byEmail = {};
  sourceRows.forEach(function (r) {
    var email = String(r.Email || '').trim().toLowerCase();
    if (email) byEmail[email] = r;
  });
  ownRows.forEach(function (r) {
    var email = String(r.Email || '').trim().toLowerCase();
    if (email) byEmail[email] = r; // own Contacts wins on conflict
  });
  return Object.keys(byEmail).map(function (k) { return byEmail[k]; });
}

/**
 * Builds a normalized alias map: normalized alias name -> normalized canonical name.
 */
function buildAliasMap_(aliasRows) {
  var map = {};
  aliasRows.forEach(function (r) {
    var alias = normalizeNameForMatch_(r.Alias_Name);
    var canonical = normalizeNameForMatch_(r.Canonical_Name);
    if (alias && canonical) map[alias] = canonical;
  });
  return map;
}

/**
 * NFC-normalizes and collapses whitespace/case for name matching.
 * Thai sara am (U+0E33) can appear as a single precomposed codepoint or as
 * nikhahit + sara aa (U+0E4D + U+0E32) -- visually identical but different
 * strings. NFC normalization must happen BEFORE lowercasing/trimming, or
 * name matches silently fail for some Thai names.
 */
function normalizeNameForMatch_(name) {
  if (!name) return '';
  var normalized = String(name)
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  var previous = '';
  var titlePattern = /^(?:ศ\.|รศ\.|ผศ\.|อ\.|ดร\.|ศาสตราจารย์|รองศาสตราจารย์|ผู้ช่วยศาสตราจารย์|อาจารย์|prof(?:essor)?\.?|assoc\.?\s*prof\.?|asst\.?\s*prof\.?|dr\.?)\s*/i;
  while (normalized && normalized !== previous) {
    previous = normalized;
    normalized = normalized.replace(titlePattern, '').trim();
  }
  return normalized;
}

/**
 * Builds a directory over the merged Contacts rows:
 *  - byEmail: lowercase email -> {email, name, unit, type}
 *  - byNormalizedName: normalized name -> {email, name, unit, type}
 */
function buildContactsDirectory_(contactsRows) {
  var byEmail = {};
  var byNormalizedName = {};
  contactsRows.forEach(function (r) {
    var email = String(r.Email || '').trim();
    var name = String(r.Name || '').trim();
    var person = { email: email, name: name, unit: r.Unit || '', type: r.Type || '' };
    if (email) byEmail[email.toLowerCase()] = person;
    if (name) byNormalizedName[normalizeNameForMatch_(name)] = person;
  });
  return { byEmail: byEmail, byNormalizedName: byNormalizedName };
}

/**
 * Resolves an instructor name against the Contacts directory: exact
 * normalized match first, then the alias table, else unmatched. Never
 * silently creates a new person without an email.
 */
function resolveAgainstContacts_(rawName, contactsDir, aliasMap) {
  var normalized = normalizeNameForMatch_(rawName);
  if (!normalized) return { person: null, method: 'empty_name' };

  if (contactsDir.byNormalizedName[normalized]) {
    return { person: contactsDir.byNormalizedName[normalized], method: 'exact_name_match' };
  }

  var canonical = aliasMap[normalized];
  if (canonical && contactsDir.byNormalizedName[canonical]) {
    return { person: contactsDir.byNormalizedName[canonical], method: 'alias_match' };
  }

  return { person: null, method: 'unmatched' };
}

/**
 * Gets (or lazily creates with a header row) a sheet in THIS project.
 */
function getOrCreateTargetSheet_(name, headers) {
  var ss = getTargetSpreadsheet_();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  } else if (headers && headers.length) {
    var lastColumn = Math.max(1, sheet.getLastColumn());
    var existingHeaders = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0]
      .map(function (value) { return String(value || '').trim(); });
    var missingHeaders = headers.filter(function (header) {
      return existingHeaders.indexOf(header) === -1;
    });
    if (missingHeaders.length) {
      sheet.getRange(1, lastColumn + 1, 1, missingHeaders.length).setValues([missingHeaders]);
    }
  }
  return sheet;
}

/**
 * Writes rows into a target sheet. Replaces any existing rows for the
 * same Session_ID first (so re-pulling a session overwrites its prior
 * snapshot instead of duplicating it) while leaving rows for OTHER
 * sessions untouched.
 */
function writeSnapshotRows_(sheetName, headers, rows, opts) {
  var sheet = getOrCreateTargetSheet_(sheetName, headers);
  opts = opts || {};

  if (opts.sessionId) {
    var existing = sheet.getDataRange().getValues();
    if (existing.length > 1) {
      var sessionColIdx = headers.indexOf('Session_ID');
      var keepRows = existing.slice(1).filter(function (r) {
        return String(r[sessionColIdx]) !== String(opts.sessionId);
      });
      sheet.clearContents();
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      if (keepRows.length > 0) {
        setIdentifierFormats_(sheet, headers, 2, keepRows.length);
        sheet.getRange(2, 1, keepRows.length, headers.length).setValues(keepRows);
      }
    }
  }

  if (rows.length === 0) return;

  var startRow = sheet.getLastRow() + 1;
  var values = rows.map(function (obj) {
    return headers.map(function (h) { return obj[h] === undefined ? '' : obj[h]; });
  });
  setIdentifierFormats_(sheet, headers, startRow, values.length);
  sheet.getRange(startRow, 1, values.length, headers.length).setValues(values);
}

function appendImportLog_(entry) {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.IMPORT_LOG, TARGET_SCHEMAS.Import_Log);
  var row = TARGET_SCHEMAS.Import_Log.map(function (h) { return entry[h] === undefined ? '' : entry[h]; });
  sheet.appendRow(row);
  var sessionColumn = TARGET_SCHEMAS.Import_Log.indexOf('Session_ID') + 1;
  sheet.getRange(sheet.getLastRow(), sessionColumn).setNumberFormat('@').setValue(String(entry.Session_ID || ''));
}

/**
 * Returns this project's own data spreadsheet, creating it on first use
 * and remembering its ID in Script Properties so later runs reuse the
 * same file instead of creating a new one every time.
 */
function getTargetSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(TARGET_SPREADSHEET_ID_PROPERTY);
  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (e) {
      // stored ID no longer valid (deleted/moved) -- fall through and recreate
    }
  }
  var ss = SpreadsheetApp.create(TARGET_SPREADSHEET_NAME);
  props.setProperty(TARGET_SPREADSHEET_ID_PROPERTY, ss.getId());
  Logger.log('Created new target spreadsheet: ' + ss.getUrl());
  return ss;
}

/* ===================================================================
 * Exam-date import (Schedules), directly from an uploaded opencourse.xls
 * export. Independent of pullFromEOverloadpay above -- E-overloadpay's own
 * Courses sheet does not carry MID_DAY/MID_TIME/FIN_DAY/FIN_TIME (only
 * Day/BTime/FTime, i.e. class time, flow through that pull), so this reads
 * the same opencourse file a second time, on this side, for the exam-date
 * columns only.
 * =================================================================== */

var OPEN_COURSE_MONTHS_ = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };

/** '29 AUG 2026' -> '2026-08-29'. Returns '' for anything it can't parse (e.g. blank cells). */
function parseOpenCourseDate_(text) {
  var m = String(text || '').trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (!m) return '';
  var month = OPEN_COURSE_MONTHS_[m[2].toUpperCase()];
  if (!month) return '';
  return m[3] + '-' + month + '-' + ('0' + m[1]).slice(-2);
}

/** '12:00-15:00' -> {startTime:'12:00', endTime:'15:00'}. Returns nulls if not in that shape. */
function parseOpenCourseTimeRange_(text) {
  var m = String(text || '').trim().match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
  if (!m) return { startTime: '', endTime: '' };
  return { startTime: m[1], endTime: m[2] };
}

/** Strips tags/entities from one <th>/<td> inner HTML fragment down to plain text. */
function openCourseCellText_(innerHtml) {
  return String(innerHtml || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function openCourseExtractCells_(rowHtml, tag) {
  var re = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'gi');
  var cells = [];
  var m;
  while ((m = re.exec(rowHtml))) cells.push(openCourseCellText_(m[1]));
  return cells;
}

/**
 * Parses an opencourse.xls file's contents (it is actually an HTML table,
 * not a binary spreadsheet -- Excel's "Web Page" export format) into row
 * objects keyed by upper-cased header name (COURESNO, SECLEC, SECLAB, DAY,
 * BTIME, MID_DAY, MID_TIME, FIN_DAY, FIN_TIME, ...).
 */
function parseOpenCourseHtml_(fileText) {
  var text = String(fileText || '');
  var headMatch = text.match(/<thead>([\s\S]*?)<\/thead>/i);
  var headerRow = headMatch ? headMatch[0] : (text.match(/<tr>[\s\S]*?<\/tr>/i) || [''])[0];
  var headers = openCourseExtractCells_(headerRow, 'th').map(function (h) { return h.toUpperCase(); });
  if (!headers.length) throw new Error('ไม่พบหัวตารางในไฟล์ opencourse (คาดว่าเป็นไฟล์ส่งออกแบบ Web Page จากระบบเปิดวิชา)');

  var bodyMatch = text.match(/<tbody>([\s\S]*?)<\/tbody>/i);
  var bodyHtml = bodyMatch ? bodyMatch[1] : text;
  var rowHtmls = bodyHtml.match(/<tr>[\s\S]*?<\/tr>/gi) || [];

  var rows = [];
  rowHtmls.forEach(function (rowHtml) {
    var cells = openCourseExtractCells_(rowHtml, 'td');
    if (!cells.length) return;
    var obj = {};
    headers.forEach(function (h, i) { obj[h] = cells[i] !== undefined ? cells[i] : ''; });
    if (obj.COURESNO || obj.COURSENO || obj.COURSE_NO) rows.push(obj);
  });
  if (!rows.length) throw new Error('ไม่พบแถวข้อมูลรายวิชาในไฟล์ opencourse');
  return rows;
}

/**
 * admin: import exam date/time into the ACTIVE exam session's Schedules
 * sheet, from an uploaded opencourse.xls. Independent of E-overloadpay --
 * see file-header comment above for why.
 *
 * FINAL session: uses the row's own FIN_DAY/FIN_TIME when present (course-
 * level overrides such as a shared intro-course final), else falls back to
 * REGULAR_EXAM_SCHEDULE (Config.js) by class DAY + BTIME. Sections whose
 * DAY/BTIME the table doesn't cover (TBA, Sa, Su, ...) are left unscheduled.
 *
 * MID session: uses the row's own MID_DAY/MID_TIME when present. No
 * registrar fallback table exists for midterms, so uncovered sections stay
 * unscheduled.
 *
 * KNOWN GAP: opencourse.xls carries no yearly-system (ระบบชั้นปี) flag, and
 * the registrar's regular-exam table explicitly must NOT apply to those
 * courses. This function cannot detect that on its own, so it will propose
 * a regular-exam date for ANY FINAL section whose DAY/BTIME matches the
 * table -- yearly-system or not. `fallbackSections` in the return value
 * lists every section that got a table-based (not explicit FIN_DAY) date,
 * specifically so an admin can review and, for any yearly-system course
 * found in that list, clear it via Section_Exclusions or a manual Schedules
 * edit before this is shown to instructors.
 */
function importExamSchedule(email, fileText) {
  requireRole_(email, ['admin']);
  if (!fileText || !String(fileText).trim()) throw new Error('กรุณาอัปโหลดไฟล์ opencourse');

  var context = requireActiveExamSession_();
  var isMid = String(context.sessionType || '').toUpperCase() === 'MID';

  var openRows = parseOpenCourseHtml_(fileText);
  var scheduleRows = [];
  var fallbackSections = [];
  var explicitCount = 0;
  var fallbackCount = 0;
  var unscheduledCount = 0;

  openRows.forEach(function (row) {
    var courseCode = row.COURESNO || row.COURSENO || row.COURSE_NO || '';
    if (!courseCode) return;
    var sec = row.SECLEC || row.SEC || '';
    var lab = row.SECLAB || row.LAB || '';
    var key = sectionKey_(context.sessionId, courseCode, sec, lab);

    var slot = null;
    if (isMid) {
      var midDate = parseOpenCourseDate_(row.MID_DAY);
      if (midDate) {
        var midTimes = parseOpenCourseTimeRange_(row.MID_TIME);
        slot = { examDate: midDate, startTime: midTimes.startTime, endTime: midTimes.endTime, source: 'explicit' };
      }
    } else {
      var finDate = parseOpenCourseDate_(row.FIN_DAY);
      if (finDate) {
        var finTimes = parseOpenCourseTimeRange_(row.FIN_TIME);
        slot = { examDate: finDate, startTime: finTimes.startTime, endTime: finTimes.endTime, source: 'explicit' };
      } else {
        var fallback = lookupRegularExamSlot_(row.DAY, row.BTIME);
        if (fallback) slot = { examDate: fallback.examDate, startTime: fallback.startTime, endTime: fallback.endTime, source: 'fallback' };
      }
    }

    if (!slot) { unscheduledCount++; return; }
    if (slot.source === 'explicit') explicitCount++; else {
      fallbackCount++;
      fallbackSections.push({ courseCode: courseCode, sec: normalizeSectionPart_(sec), lab: normalizeSectionPart_(lab), day: row.DAY, beginTime: row.BTIME });
    }

    scheduleRows.push({
      Id: Utilities.getUuid(),
      Session_ID: context.sessionId,
      Section_Key: key,
      Exam_Date: slot.examDate,
      Start_Time: slot.startTime,
      End_Time: slot.endTime,
      Status: slot.source === 'explicit' ? 'confirmed_by_registrar' : 'proposed',
      Locked_By: '',
      Locked_At: ''
    });
  });

  if (!scheduleRows.length) {
    throw new Error('ไม่พบวันสอบที่นำเข้าได้เลยสำหรับรอบสอบนี้ (' + (isMid ? 'กลางภาค' : 'ปลายภาค') + ') -- ตรวจสอบว่าไฟล์ตรงกับภาค/ประเภทรอบสอบที่เลือกไว้');
  }

  writeSnapshotRows_(TARGET_SHEETS.SCHEDULES, TARGET_SCHEMAS.Schedules, scheduleRows, { sessionId: context.sessionId });
  logAudit_(email, 'EXAM_SCHEDULE_IMPORTED', context.sessionId,
    scheduleRows.length + ' sections (' + explicitCount + ' explicit, ' + fallbackCount + ' fallback), ' + unscheduledCount + ' unscheduled');

  return {
    ok: true,
    sessionId: context.sessionId,
    sessionType: context.sessionType,
    scheduledCount: scheduleRows.length,
    explicitCount: explicitCount,
    fallbackCount: fallbackCount,
    unscheduledCount: unscheduledCount,
    fallbackSections: fallbackSections
  };
}




