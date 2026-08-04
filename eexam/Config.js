/**
 * Config.gs
 * Central configuration for the e-EXAM ETL layer.
 * Source of truth: E-overloadpay spreadsheet (READ-ONLY).
 * This project must NEVER write back to SOURCE_SPREADSHEET_ID.
 */

// ---- Source (E-overloadpay) ----
var SOURCE_SPREADSHEET_ID = '1rpgjd8CTOzerFx7sTkOTYl65m7VAbEaw4sI8DJOMFfE';

var SOURCE_SHEETS = {
  SESSIONS: 'Sessions',
  COURSES: 'Courses',
  REGISTRATIONS: 'Registrations',
  CONTACTS: 'Contacts'
};

// Column order per E-overloadpay's own SHEET_SCHEMAS (its Config.gs).
// Verified against the source project directly — keep this in sync if
// E-overloadpay ever changes its schema. readSheetAsObjects_() checks the
// actual header row against this on every pull, so drift is caught loudly
// instead of silently misreading columns by position.
var SOURCE_SCHEMAS = {
  Sessions: ['Session_ID', 'Semester', 'Academic_Year', 'Session_Name', 'Status', 'Created_At'],
  Courses: ['Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Type', 'Credits',
    'Students', 'Lecturer', 'Coinstructors', 'Course_Title', 'Course_Tag'],
  Registrations: ['Session_ID', 'Course_Code', 'Sec', 'Lab', 'Instructor_Key', 'Instructor_Name',
    'Students_Count', 'Co_Teach_Fraction', 'Source_Role', 'Course_Tag'],
  Contacts: ['Email', 'Name', 'Unit', 'Mobile', 'Type']
};

// ---- Target (THIS project's own sheets — snapshot storage) ----
var TARGET_SHEETS = {
  CONFIG: 'Config',
  ACADEMIC_TERMS: 'Academic_Terms',
  EXAM_SESSIONS: 'Exam_Sessions',
  COURSES_IMPORT: 'Courses_Import',
  REGISTRATIONS_IMPORT: 'Registrations_Import',
  UNMATCHED_INSTRUCTORS: 'Unmatched_Instructors',
  CONTACTS: 'Contacts',
  INSTRUCTOR_ALIASES: 'Instructor_Aliases',
  IMPORT_LOG: 'Import_Log',
  AUTH_SESSIONS: 'Auth_Sessions',
  USERS: 'Users',
  PROGRAM_STAFF_ASSIGNMENT: 'Program_Staff_Assignment',
  EXAM_RESPONSES: 'Exam_Responses',
  NOTIFICATIONS: 'Notifications',
  ROOMS: 'Rooms',
  INVIGILATORS: 'Invigilators',
  CHANGE_REQUESTS: 'Change_Requests',
  AUDIT_LOG: 'Audit_Log',
  STUDENTS_IMPORT: 'Students_Import',
  SECTION_EXCLUSIONS: 'Section_Exclusions',
  RESPONSIBILITY_CONFIRMATIONS: 'Responsibility_Confirmations',
  REVIEWS: 'Reviews',
  REVISION_ITEMS: 'Revision_Items',
  SCHEDULES: 'Schedules',
  ROOM_ASSIGNMENTS: 'Room_Assignments',
  INVIGILATOR_AVAILABILITY: 'Invigilator_Availability',
  EXAM_MATERIALS: 'Exam_Materials',
  PRINT_BATCHES: 'Print_Batches',
  HANDOVER_EVENTS: 'Handover_Events',
  DISTRIBUTION_EVENTS: 'Distribution_Events',
  INCIDENTS: 'Incidents',
  IMPORT_JOBS: 'Import_Jobs',
  IMPORT_ERRORS: 'Import_Errors'
};

var TARGET_SCHEMAS = {
  Config: ['Key', 'Value', 'Description', 'Updated_At', 'Updated_By'],
  Academic_Terms: ['Term_ID', 'Academic_Year', 'Semester', 'Start_Date', 'End_Date', 'Status'],
  Exam_Sessions: ['Session_ID', 'Term_ID', 'Session_Type', 'Name', 'Open_At', 'Close_At', 'Status', 'Created_At', 'Updated_At'],
  Courses_Import: [
    'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Type', 'Credits', 'Students',
    'Lecturer_Raw', 'Coinstructors_Raw', 'Course_Title', 'Course_Tag',
    'Import_Batch_ID', 'Pulled_At'
  ],
  Registrations_Import: [
    'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Instructor_Key_Raw', 'Instructor_Name_Raw',
    'Students_Count', 'Co_Teach_Fraction', 'Source_Role', 'Course_Tag',
    'Resolved_Email', 'Resolved_Unit', 'Resolved_Type', 'Match_Method',
    'Import_Batch_ID', 'Pulled_At'
  ],
  Unmatched_Instructors: [
    'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Instructor_Name_Raw', 'Reason',
    'Import_Batch_ID', 'Pulled_At'
  ],
  Contacts: ['Email', 'Name', 'Unit', 'Mobile', 'Type'],
  Instructor_Aliases: ['Alias_Name', 'Canonical_Name', 'Note'],
  Import_Log: [
    'Import_Batch_ID', 'Session_ID', 'Pulled_At', 'Pulled_By',
    'Courses_Count', 'Registrations_Count', 'Matched_Count', 'Unmatched_Count',
    'Status', 'Notes'
  ],
  Auth_Sessions: ['Email', 'Token_Hash', 'Issued_At', 'Expires_At', 'Revoked', 'Last_Seen'],
  Users: ['Email', 'Name', 'Role', 'Active', 'Created_At', 'Updated_At'],
  Program_Staff_Assignment: [
    'Id', 'Email', 'Program_Code', 'Education_Level', 'Course_Prefixes',
    'Start_Date', 'End_Date', 'Status', 'Created_At', 'Updated_At'
  ],
  Exam_Responses: [
    'Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title', 'Status',
    'Responsible_Email', 'Confirmed_By', 'Confirmed_At', 'Answer_Sheets_Needed', 'Spare_Percent',
    'Exam_Format', 'Special_Instructions', 'Submitted_At', 'Reviewed_By', 'Reviewed_At',
    'Review_Reason', 'Updated_At',
    'Exam_Mode', 'Schedule_Confirmed', 'Requested_Exam_Date', 'Requested_Start_Time',
    'Requested_End_Time', 'Schedule_Change_Reason', 'Student_List_Confirmed', 'Student_Notes',
    'Room_Type', 'Expected_Room_Count', 'Special_Accommodations',
    'Material_Source', 'Print_Sided', 'Staple_Mode', 'Page_Ranges',
    'Bluebooks_Per_Student', 'A4_Per_Student', 'Answer_Sheet_Type',
    'Answer_Sheet_Send_For_Grading', 'Material_Notes', 'Draft_Step', 'Wizard_Version', 'Auto_Saved_At'
  ],
  Notifications: ['Id', 'Email', 'Title', 'Detail', 'Entity_Key', 'Created_At', 'Read'],
  Rooms: ['Room_Code', 'Building', 'Capacity', 'Notes'],
  Invigilators: ['Session_ID', 'Section_Key', 'Name', 'Email', 'Role', 'Notes'],
  Change_Requests: [
    'Id', 'Section_Key', 'Requested_By', 'Detail', 'Status', 'Created_At',
    'Resolved_By', 'Resolved_At', 'Resolution'
  ],
  Audit_Log: [
    'Id', 'Actor_Email', 'Action', 'Entity_Key', 'Detail', 'Created_At',
    'Old_Value', 'New_Value', 'Reason'
  ],
  Students_Import: ['Session_ID', 'Student_ID', 'Name', 'SName', 'Course_Code', 'Sec', 'Lab', 'Type_Regist', 'Major', 'Import_Batch_ID', 'Pulled_At'],
  Section_Exclusions: [
    'Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title',
    'Reason', 'Active', 'Excluded_By', 'Excluded_At', 'Restored_By', 'Restored_At'
  ],
  Responsibility_Confirmations: [
    'Id', 'Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab',
    'Responsible_Email', 'Confirmed_By', 'Confirmed_At', 'Active'
  ],
  Reviews: ['Id', 'Section_Key', 'Reviewer_Email', 'Decision', 'Reason', 'Created_At'],
  Revision_Items: ['Id', 'Section_Key', 'Review_ID', 'Topic', 'Detail', 'Status', 'Resolved_At'],
  Schedules: ['Id', 'Session_ID', 'Section_Key', 'Exam_Date', 'Start_Time', 'End_Time', 'Status', 'Locked_By', 'Locked_At'],
  Room_Assignments: ['Id', 'Schedule_ID', 'Room_Code', 'Student_Count', 'Notes'],
  Invigilator_Availability: ['Id', 'Email', 'Exam_Date', 'Start_Time', 'End_Time', 'Available', 'Notes'],
  Exam_Materials: [
    'Id', 'Section_Key', 'File_ID', 'File_Name', 'Mime_Type', 'Size_Bytes',
    'Version', 'Status', 'Uploaded_By', 'Uploaded_At'
  ],
  Print_Batches: ['Id', 'Session_ID', 'Section_Key', 'Copies', 'Status', 'Prepared_By', 'Prepared_At', 'Notes'],
  Handover_Events: ['Id', 'Section_Key', 'Event_Type', 'From_Email', 'To_Email', 'Evidence_File_ID', 'Created_At', 'Notes'],
  Distribution_Events: ['Id', 'Schedule_ID', 'Room_Code', 'Qr_Token_Hash', 'Received_By', 'Received_At', 'Status'],
  Incidents: ['Id', 'Schedule_ID', 'Room_Code', 'Type', 'Detail', 'Impact', 'Status', 'Reported_By', 'Reported_At', 'Resolved_By', 'Resolved_At'],
  Import_Jobs: ['Id', 'Session_ID', 'Import_Type', 'File_Name', 'Status', 'Rows_Total', 'Rows_Added', 'Rows_Updated', 'Rows_Skipped', 'Rows_Error', 'Created_By', 'Created_At'],
  Import_Errors: ['Id', 'Import_Job_ID', 'Row_Number', 'Field', 'Value', 'Error', 'Resolution', 'Resolved_At']
};

var EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * Registrar's "Regular Examination" fallback schedule -- used ONLY to fill in
 * a FINAL exam date/time when opencourse's own FIN_DAY/FIN_TIME is blank for
 * a section (most sections; only large shared-final courses like 126101 come
 * with an explicit FIN_DAY already). Source: registrar PDF "REGULAR
 * EXAMINATION FOR THE FIRST SEMESTER 2026". THIS TABLE IS TERM-SPECIFIC --
 * replace it (and bump REGULAR_EXAM_SCHEDULE_TERM) every semester from the
 * registrar's new PDF, or the fallback will silently apply the wrong term's
 * dates. Never used for MID (no registrar table is published for midterms --
 * midterm dates come only from opencourse's explicit MID_DAY/MID_TIME).
 *
 * Registrar notes (also enforced by resolveRegularExamSlot_ below):
 *  - Pattern TuF also includes Tu-only or Fr-only class days.
 *  - Pattern MTh also includes Mo-only or Th-only class days.
 *  - Does NOT apply to yearly-system (ระบบชั้นปี) courses.
 *  - DOES apply to international (70X) and special-program (80X) sections.
 *  - Non-standard teaching schedules (TBA, weekend-only, etc.) are not in
 *    this table at all -- those stay unscheduled until the instructor sets
 *    the exam date/time, exactly like unmatched rows already do.
 */
var REGULAR_EXAM_SCHEDULE_TERM = '1/2569';
var REGULAR_EXAM_SCHEDULE = [
  { pattern: 'MTh', beginTime: '0930', examDate: '2026-10-21', startTime: '12:00', endTime: '15:00' },
  { pattern: 'MTh', beginTime: '1100', examDate: '2026-10-22', startTime: '12:00', endTime: '15:00' },
  { pattern: 'TuF', beginTime: '1100', examDate: '2026-10-25', startTime: '08:00', endTime: '11:00' },
  { pattern: 'MTh', beginTime: '0800', examDate: '2026-10-25', startTime: '15:30', endTime: '18:30' },
  { pattern: 'MTh', beginTime: '1300', examDate: '2026-10-26', startTime: '08:00', endTime: '11:00' },
  { pattern: 'MTh', beginTime: '1430', examDate: '2026-10-26', startTime: '15:30', endTime: '18:30' },
  { pattern: 'TuF', beginTime: '1430', examDate: '2026-10-28', startTime: '12:00', endTime: '15:00' },
  { pattern: 'TuF', beginTime: '1600', examDate: '2026-10-29', startTime: '12:00', endTime: '15:00' },
  { pattern: 'MTh', beginTime: '1600', examDate: '2026-10-31', startTime: '08:00', endTime: '11:00' },
  { pattern: 'TuF', beginTime: '1300', examDate: '2026-10-31', startTime: '15:30', endTime: '18:30' },
  { pattern: 'TuF', beginTime: '0800', examDate: '2026-11-01', startTime: '08:00', endTime: '11:00' },
  { pattern: 'TuF', beginTime: '0930', examDate: '2026-11-01', startTime: '15:30', endTime: '18:30' },
  { pattern: 'We', beginTime: '0930', examDate: '2026-11-02', startTime: '08:00', endTime: '11:00' },
  { pattern: 'We', beginTime: '1300', examDate: '2026-11-02', startTime: '12:00', endTime: '15:00' },
  { pattern: 'We', beginTime: '1430', examDate: '2026-11-02', startTime: '15:30', endTime: '18:30' }
];

/**
 * Normalizes an opencourse DAY value ('Mo','Th','MTh','Tu','Fr','TuF','We', ...)
 * to the registrar table's pattern key, per the two Tu/Fr <-> TuF and Mo/Th
 * <-> MTh notes on the PDF. Returns '' for anything the registrar table
 * doesn't cover (Sa, Su, TBA, multi-day combos outside MTh/TuF) so callers
 * can leave those sections unscheduled instead of guessing.
 */
function normalizeExamDayPattern_(day) {
  var d = String(day || '').trim();
  if (d === 'Mo' || d === 'Th' || d === 'MTh') return 'MTh';
  if (d === 'Tu' || d === 'Fr' || d === 'TuF') return 'TuF';
  if (d === 'We') return 'We';
  return '';
}

/**
 * Looks up the registrar fallback slot for a FINAL exam given the section's
 * class DAY pattern and start time (BTIME, e.g. '1300'). Returns null when
 * uncovered (yearly-system exclusion is the CALLER's job -- see
 * resolveFinalExamSlot_ in Import.js -- this function only knows the
 * day/time table, not which courses are yearly-system).
 */
function lookupRegularExamSlot_(day, beginTime) {
  var pattern = normalizeExamDayPattern_(day);
  if (!pattern) return null;
  var bt = String(beginTime || '').trim();
  for (var i = 0; i < REGULAR_EXAM_SCHEDULE.length; i++) {
    var row = REGULAR_EXAM_SCHEDULE[i];
    if (row.pattern === pattern && row.beginTime === bt) {
      return { examDate: row.examDate, startTime: row.startTime, endTime: row.endTime };
    }
  }
  return null;
}

var TIMEZONE = Session.getScriptTimeZone() || 'Asia/Bangkok';

/**
 * Convert a sheet with a header row into plain row objects.
 *
 * This is the shared reader used by authentication, imports, dashboards,
 * file storage, and setup. Keep it in Config.js so every server file can use
 * the same implementation regardless of Apps Script file load order.
 */
function sheetRowsAsObjects_(sheet) {
  if (!sheet || typeof sheet.getDataRange !== 'function') {
    throw new Error('ไม่สามารถอ่านข้อมูลชีตได้');
  }
  var values = sheet.getDataRange().getValues();
  if (!values || values.length < 2) return [];
  var headers = values[0].map(function (header) { return String(header || '').trim(); });
  if (!headers.some(function (header) { return !!header; })) return [];
  return values.slice(1).filter(function (row) {
    return row.some(function (value) {
      return value !== '' && value !== null && typeof value !== 'undefined';
    });
  }).map(function (row) {
    var record = {};
    headers.forEach(function (header, index) {
      if (header) record[header] = typeof row[index] === 'undefined' ? '' : row[index];
    });
    return record;
  });
}

// ---- Target storage location ----
// This project is a STANDALONE script (no bound Sheet), so there is no
// SpreadsheetApp.getActiveSpreadsheet(). Instead we lazily create/reuse a
// dedicated spreadsheet and remember its ID in Script Properties.
var TARGET_SPREADSHEET_NAME = 'e-EXAM Data (ETL snapshots)';
var TARGET_SPREADSHEET_ID_PROPERTY = 'TARGET_SPREADSHEET_ID';
var EXAM_FILES_FOLDER_ID_PROPERTY = 'EXAM_FILES_FOLDER_ID';
var ACTIVE_EXAM_SESSION_ID_PROPERTY = 'ACTIVE_EXAM_SESSION_ID';
