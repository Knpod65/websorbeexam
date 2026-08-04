/**
 * Creates or upgrades the e-EXAM workbook without deleting existing data.
 * Safe to run more than once.
 */
function setupSystem() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getTargetSpreadsheet_();
    var created = [];
    var upgraded = [];

    Object.keys(TARGET_SCHEMAS).forEach(function (schemaName) {
      var sheetName = TARGET_SHEETS[schemaKeyForName_(schemaName)] || schemaName;
      var sheet = ss.getSheetByName(sheetName);
      if (!sheet) {
        sheet = ss.insertSheet(sheetName);
        created.push(sheetName);
      }
      if (ensureSheetSchema_(sheet, TARGET_SCHEMAS[schemaName])) upgraded.push(sheetName);
      styleSystemSheet_(sheet, TARGET_SCHEMAS[schemaName].length);
      normalizeIdentifierColumns_(sheet, TARGET_SCHEMAS[schemaName]);
    });

    seedConfig_();
    seedProgramAssignments_();
    applySystemValidations_();
    PropertiesService.getScriptProperties().setProperty(TARGET_SPREADSHEET_ID_PROPERTY, ss.getId());

    return {
      ok: true,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      createdSheets: created,
      upgradedSheets: upgraded
    };
  } finally {
    lock.releaseLock();
  }
}

function schemaKeyForName_(schemaName) {
  var special = {
    Courses_Import: 'COURSES_IMPORT',
    Registrations_Import: 'REGISTRATIONS_IMPORT',
    Unmatched_Instructors: 'UNMATCHED_INSTRUCTORS',
    Instructor_Aliases: 'INSTRUCTOR_ALIASES',
    Import_Log: 'IMPORT_LOG',
    Auth_Sessions: 'AUTH_SESSIONS',
    Program_Staff_Assignment: 'PROGRAM_STAFF_ASSIGNMENT',
    Exam_Responses: 'EXAM_RESPONSES',
    Change_Requests: 'CHANGE_REQUESTS',
    Audit_Log: 'AUDIT_LOG',
    Students_Import: 'STUDENTS_IMPORT',
    Responsibility_Confirmations: 'RESPONSIBILITY_CONFIRMATIONS',
    Revision_Items: 'REVISION_ITEMS',
    Room_Assignments: 'ROOM_ASSIGNMENTS',
    Invigilator_Availability: 'INVIGILATOR_AVAILABILITY',
    Exam_Materials: 'EXAM_MATERIALS',
    Print_Batches: 'PRINT_BATCHES',
    Handover_Events: 'HANDOVER_EVENTS',
    Distribution_Events: 'DISTRIBUTION_EVENTS',
    Import_Jobs: 'IMPORT_JOBS',
    Import_Errors: 'IMPORT_ERRORS',
    Academic_Terms: 'ACADEMIC_TERMS',
    Exam_Sessions: 'EXAM_SESSIONS'
  };
  if (special[schemaName]) return special[schemaName];
  return String(schemaName).replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
}

function ensureSheetSchema_(sheet, headers) {
  if (!headers || !headers.length) return false;
  var lastColumn = Math.max(sheet.getLastColumn(), 1);
  var existing = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  var changed = false;

  headers.forEach(function (header) {
    if (existing.indexOf(header) !== -1) return;
    existing.push(header);
    changed = true;
  });

  if (changed || sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, existing.length).setValues([existing]);
  }
  return changed;
}

function styleSystemSheet_(sheet, headerCount) {
  if (!headerCount) return;
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headerCount)
    .setBackground('#173f5f')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 32);
}

function isIdentifierHeader_(header) {
  return /(^Id$|_ID$|^Section_Key$|^Course_Code$|^Sec$|^Lab$|^Room_Code$|^Email$)/.test(String(header));
}

function setIdentifierFormats_(sheet, headers, startRow, rowCount) {
  if (!rowCount) return;
  headers.forEach(function (header, index) {
    if (!isIdentifierHeader_(header)) return;
    sheet.getRange(startRow, index + 1, rowCount, 1).setNumberFormat('@');
  });
}

function normalizeIdentifierColumns_(sheet, headers) {
  var rowCount = Math.max(0, sheet.getLastRow() - 1);
  if (!rowCount) {
    setIdentifierFormats_(sheet, headers, 2, Math.max(1, sheet.getMaxRows() - 1));
    return;
  }
  headers.forEach(function (header, index) {
    if (!isIdentifierHeader_(header)) return;
    var range = sheet.getRange(2, index + 1, rowCount, 1);
    var displayed = range.getDisplayValues();
    range.setNumberFormat('@');
    range.setValues(displayed);
  });
}

function seedConfig_() {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.CONFIG, TARGET_SCHEMAS.Config);
  var existing = {};
  sheetRowsAsObjects_(sheet).forEach(function (row) { existing[String(row.Key)] = true; });
  var now = new Date().toISOString();
  var defaults = [
    ['SPARE_RATE_PERCENT', '5', 'อัตราสำรองเอกสารข้อสอบ (%)'],
    ['MAX_UPLOAD_MB', '10', 'ขนาดไฟล์ข้อสอบสูงสุดต่อไฟล์'],
    ['MAX_FILES_PER_SECTION', '20', 'จำนวนไฟล์ข้อสอบสูงสุดต่อวิชา–ตอน'],
    ['APP_NAME', 'e-EXAM', 'ชื่อระบบ'],
    ['SYSTEM_VERSION', '2.0', 'เลขเวอร์ชันโครงสร้างข้อมูล']
  ];
  defaults.forEach(function (row) {
    if (!existing[row[0]]) sheet.appendRow([row[0], row[1], row[2], now, 'setupSystem']);
  });
}

function seedProgramAssignments_() {
  var sheet = getOrCreateTargetSheet_(
    TARGET_SHEETS.PROGRAM_STAFF_ASSIGNMENT,
    TARGET_SCHEMAS.Program_Staff_Assignment
  );
  if (sheet.getLastRow() > 1) return;
  var now = new Date().toISOString();
  [
    ['pornchanok.s@cmu.ac.th', 'IA', 'all', '126'],
    ['pornchanok.s@cmu.ac.th', 'PA', 'undergraduate', '128'],
    ['phusanisa.sai@cmu.ac.th', 'GOV', 'all', '127'],
    ['napaporn.ph@cmu.ac.th', 'PA', 'graduate', '128'],
    ['pitcha.k@cmu.ac.th', 'STB', 'all', '131,140']
  ].forEach(function (row) {
    sheet.appendRow([
      Utilities.getUuid(), row[0], row[1], row[2], row[3],
      '', '', 'active', now, now
    ]);
  });
}

function applySystemValidations_() {
  var ss = getTargetSpreadsheet_();
  var users = ss.getSheetByName(TARGET_SHEETS.USERS);
  if (users) {
    var headers = users.getRange(1, 1, 1, users.getLastColumn()).getValues()[0];
    var activeCol = headers.indexOf('Active') + 1;
    if (activeCol > 0) {
      users.getRange(2, activeCol, Math.max(1, users.getMaxRows() - 1), 1)
        .setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
    }
  }

  var responses = ss.getSheetByName(TARGET_SHEETS.EXAM_RESPONSES);
  if (responses) {
    var responseHeaders = responses.getRange(1, 1, 1, responses.getLastColumn()).getValues()[0];
    var statusCol = responseHeaders.indexOf('Status') + 1;
    if (statusCol > 0) {
      responses.getRange(2, statusCol, Math.max(1, responses.getMaxRows() - 1), 1)
        .setDataValidation(
          SpreadsheetApp.newDataValidation()
            .requireValueInList(
              ['not_started', 'confirmed', 'draft', 'submitted', 'revision', 'approved', 'locked'],
              true
            )
            .setAllowInvalid(false)
            .build()
        );
    }
  }
}
