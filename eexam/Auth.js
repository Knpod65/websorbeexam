/**
 * Auth.gs -- OTP + opaque session-token authentication for the e-EXAM
 * standalone Apps Script system.
 *
 * Design (per project decision, NOT Google OAuth):
 *  - Many CMU instructors do not have a working @cmu.ac.th Google Workspace
 *    login, so we cannot rely on Session.getActiveUser() or OAuth sign-in.
 *  - Instead: user enters email -> we email a 6-digit OTP -> user enters the
 *    OTP -> server issues an opaque session token -> client stores the token
 *    and sends it with every apiCall().
 *  - SECURITY: plaintext OTPs and plaintext session tokens are NEVER stored.
 *    Only sha256 hashes are persisted (Auth_Sessions.Token_Hash). OTPs live
 *    only in CacheService (short-lived by design), hashed the same way.
 *
 * Two-layer authorization:
 *   Layer 1 (identity exists)   -> Contacts sheet (shared with/pulled from
 *                                   E-overloadpay via Import.gs).
 *   Layer 2 (has access to THIS system + role) -> Users sheet, seeded from
 *                                   Contacts but independently editable by
 *                                   an e-EXAM admin. A person can exist in
 *                                   Contacts (Layer 1 passes) yet still be
 *                                   denied here if they have no Users row or
 *                                   Active = false (Layer 2 fails).
 *
 * MAIL DELIVERY (changed back to GmailApp — see below):
 *   OTP mail is sent via GmailApp with an explicit `from: 'polsci.ecwp@gmail.com'`,
 *   mirroring e-Overloadpay's Auth.gs, so recipients see a recognizable
 *   sender instead of MailApp's default (the deploying account's own
 *   address), which was landing in junk.
 *   REQUIREMENT: 'polsci.ecwp@gmail.com' must be a verified "Send mail as"
 *   alias under whichever Google account this script is deployed/authorized
 *   as (Setup > Send mail as, in that account's Gmail settings) -- exactly
 *   as it already is for the e-Overloadpay deployment. Without that alias,
 *   GmailApp.sendEmail throws "Invalid from address".
 *   GmailApp also needs the full Gmail OAuth scope, which this project's
 *   authorization previously did NOT include (see git history 2026-07-30:
 *   this exact switch once broke OTP delivery with "The script does not
 *   have permission to perform that action"). Before/after deploying this
 *   change, run authorizeMailSend() once from the Apps Script editor and
 *   approve the broader permission prompt, THEN create a new web app
 *   deployment version -- otherwise every OTP send will fail for every user
 *   until that's done.
 */

// ---- Tunables ----
var SESSION_TTL_MS = 8 * 60 * 60 * 1000;  // 8 hours
var OTP_TTL_SEC = 10 * 60;                 // 10 minutes
var OTP_MAX_TRIES = 5;
var OTP_RESEND_COOLDOWN_SEC = 60;
var OTP_MAX_PER_HOUR = 8;
var SESSION_CACHE_MAX_SEC = 6 * 60 * 60;
var SESSION_LAST_SEEN_WRITE_INTERVAL_MS = 5 * 60 * 1000;

// Function names that must NEVER be reachable through the apiCall() dispatcher.
var AUTH_DISPATCH_BLOCKLIST = [
  'apiCall', 'requestLoginOtp', 'verifyLoginOtp', 'logout',
  'issueSession_', 'resolveSessionEmail_', 'getAuthSheet_', 'sha256_',
  'findContact_', 'doGet'
];

// Only functions intentionally exposed to the Web App may be dispatched.
// This prevents newly added maintenance/diagnostic functions from becoming
// remotely callable by accident.
var AUTH_DISPATCH_ALLOWLIST = [
  'getUserProfile',
  'listMySections', 'listMySectionsWithCompleteness', 'getSectionDetail',
  'confirmResponsibility', 'saveExamResponse',
  'listFinalSubmissions', 'listInstructorsForAdmin', 'getInstructorSectionsForAdmin',
  'listNotifications', 'markNotificationsRead',
  'listUsers', 'upsertUser', 'syncUsersFromEOverloadContacts',
  'triggerEtlPull',
  'getOverviewCounts', 'listTracking', 'listExternalSections',
  'reconcileActiveSessionResponsibilities', 'listChangeRequests', 'resolveChangeRequest',
  'requestChange',
  'getProgramReports', 'listSessions', 'createExamSession', 'activateExamSession', 'getActiveExamSession',
  'listImportLog', 'listUnmatchedInstructors',
  'listSourceSessions', 'importStudents', 'listStudentImportSessions', 'listCollectionStatus',
  'importExamSchedule',
  'excludeSection', 'restoreSection', 'listExcludedSections',
  'listMaterialsStatus', 'getExamStorageInfo', 'getAuditLog',
  'getSheetsSummary', 'getSecuritySettings', 'getStatusReference',
  'listProgramAssignments', 'upsertProgramAssignment', 'endProgramAssignment',
  'uploadExamFile', 'downloadExamFile', 'deleteExamFile'
];

/** sha256_(str) -> lowercase hex digest. Used for BOTH OTP codes and session tokens. */
function sha256_(str) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(str), Utilities.Charset.UTF_8);
  return raw.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

/** Get (creating if needed) one of THIS project's auth-related sheets, with the right header row. */
function getAuthSheet_(sheetKey) {
  if (sheetKey === 'AUTH_SESSIONS') return getOrCreateTargetSheet_(TARGET_SHEETS.AUTH_SESSIONS, TARGET_SCHEMAS.Auth_Sessions);
  if (sheetKey === 'USERS') return getOrCreateTargetSheet_(TARGET_SHEETS.USERS, TARGET_SCHEMAS.Users);
  if (sheetKey === 'CONTACTS') return getOrCreateTargetSheet_(TARGET_SHEETS.CONTACTS, TARGET_SCHEMAS.Contacts);
  throw new Error('getAuthSheet_: unknown sheetKey ' + sheetKey);
}

function normalizeEmail_(email) {
  return String(email || '').trim().toLowerCase();
}

/** Layer 1: does this email exist at all (in the Contacts directory shared with E-overloadpay)? */
function findContact_(email) {
  var norm = normalizeEmail_(email);
  if (!norm) return null;
  var sheet = getAuthSheet_('CONTACTS');
  var rows = sheetRowsAsObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (normalizeEmail_(rows[i].Email) === norm) return rows[i];
  }
  return null;
}

/** Layer 2: does this email have an active role in THIS system? Returns the Users row or null. */
function findUserRow_(email) {
  var norm = normalizeEmail_(email);
  if (!norm) return null;
  var sheet = getAuthSheet_('USERS');
  var rows = sheetRowsAsObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (normalizeEmail_(rows[i].Email) === norm) return rows[i];
  }
  return null;
}

function getUserRole(email) {
  var roles = getUserRoles(email);
  return roles.length ? roles[0] : null;
}

function parseRoles_(value) {
  var valid = ['instructor', 'program_staff', 'admin'];
  var source = Array.isArray(value) ? value : String(value || '').split(/[,\s;|]+/);
  var roles = [];
  source.forEach(function (role) {
    var normalized = String(role || '').trim().toLowerCase();
    if (valid.indexOf(normalized) !== -1 && roles.indexOf(normalized) === -1) roles.push(normalized);
  });
  return roles;
}

function getUserRoles(email) {
  var row = findUserRow_(email);
  if (!row) return [];
  if (String(row.Active).toUpperCase() === 'FALSE' || row.Active === false) return [];
  return parseRoles_(row.Role);
}

function getUserProfile(email) {
  var norm = normalizeEmail_(email);
  var userRow = findUserRow_(norm);
  var contact = findContact_(norm);
  var active = userRow ? !(String(userRow.Active).toUpperCase() === 'FALSE' || userRow.Active === false) : false;
  var roles = active && userRow ? parseRoles_(userRow.Role) : [];
  return {
    email: norm,
    name: (userRow && userRow.Name) || (contact && contact.Name) || norm,
    role: roles.length ? roles[0] : null,
    roles: roles,
    active: active,
    unit: contact ? contact.Unit : null,
    hasContactRecord: !!contact,
    hasUserRecord: !!userRow
  };
}

/**
 * requestLoginOtp(email) -> { ok: true } or { ok: false, error }
 * Layer-1 gated: only sends an OTP if the email exists in Contacts. We do NOT
 * reveal whether the email exists to avoid enumeration -- both 'unknown email'
 * and 'rate limited' return the same generic ok:true-shaped response where
 * reasonable, except validation errors (bad email format) which are safe to
 * surface since they carry no information about who is/isn't in the system.
 */
function requestLoginOtp(email) {
  var norm = normalizeEmail_(email);
  if (!norm || !EMAIL_REGEX.test(norm)) {
    return { ok: false, error: 'อีเมลไม่ถูกต้อง' };
  }

  var cache = CacheService.getScriptCache();
  var issuedAt = Date.now();
  var cooldownKey = 'otp_resend:' + norm;
  var hourKey = 'otp_hourly:' + norm;
  var contact = findContact_(norm);
  var code = '';
  var requestId = Utilities.getUuid();
  var otpKey = 'otp:' + norm;

  // CacheService's get/put operations are not atomic. Without a lock, several
  // requests arriving together can all observe an empty cooldown and each send
  // a different OTP. Reserve the cooldown and OTP while holding one script-wide
  // lock; the comparatively slow mail delivery happens after releasing it.
  var issueLock = LockService.getScriptLock();
  if (!issueLock.tryLock(10000)) {
    return { ok: false, error: 'ระบบกำลังประมวลผลคำขออื่น กรุณารอสักครู่แล้วลองใหม่' };
  }
  try {
    if (cache.get(cooldownKey)) {
      return { ok: false, error: 'กรุณารอสักครู่ก่อนขอรหัสใหม่ (60 วินาที)' };
    }

    var hourCount = Number(cache.get(hourKey) || 0);
    if (hourCount >= OTP_MAX_PER_HOUR) {
      return { ok: false, error: 'ขอรหัสบ่อยเกินไป กรุณาลองใหม่ภายหลัง' };
    }

    // Store an owner token instead of a shared "1" so a failed older request
    // can never remove the cooldown or OTP belonging to a newer request.
    cache.put(cooldownKey, requestId, OTP_RESEND_COOLDOWN_SEC);
    if (!contact) {
      // Do not reveal identity existence via timing/response shape; behave as if sent.
      return otpRequestMeta_(norm, issuedAt);
    }

    code = String(Math.floor(100000 + Math.random() * 900000));
    var record = JSON.stringify({
      hash: sha256_(code),
      tries: 0,
      issuedAt: issuedAt,
      requestId: requestId
    });
    cache.put(otpKey, record, OTP_TTL_SEC);
    cache.put(hourKey, String(hourCount + 1), 3600);
  } finally {
    issueLock.releaseLock();
  }

  // GmailApp + explicit from: so recipients see polsci.ecwp@gmail.com as the
  // sender (not the deploying account's own address, which was going to junk).
  // Requires GmailApp's broader OAuth scope -- see authorizeMailSend() below.
  // Send a real plain-text alternative together with a lightweight branded
  // HTML body; both versions deliberately contain no external images or
  // tracking links.
  var otpMinutes = Math.round(OTP_TTL_SEC / 60);
  var mailSubject = '[e-EXAM] รหัสยืนยันเข้าสู่ระบบ';
  var plainBody =
    'เรียน ผู้ใช้งานระบบ e-EXAM\n\n' +
    'รหัสยืนยัน (OTP) ของท่านคือ ' + code + '\n\n' +
    'รหัสนี้ใช้ได้ ' + otpMinutes + ' นาที และใช้ได้ครั้งเดียว\n' +
    'หากท่านไม่ได้ร้องขอรหัสนี้ กรุณาเพิกเฉยต่ออีเมลฉบับนี้\n\n' +
    'ระบบบริหารจัดการสอบ e-EXAM\n' +
    'งานบริการการศึกษา\n' +
    'คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มหาวิทยาลัยเชียงใหม่';
  var htmlBody =
    '<div style="font-family:Arial,Helvetica,\'Noto Sans Thai\',sans-serif;max-width:560px;margin:0 auto;color:#2f2934;line-height:1.65">' +
      '<div style="padding:18px 20px;border-bottom:3px solid #765080">' +
        '<strong style="font-size:22px;color:#4d3158">e-EXAM</strong>' +
        '<div style="font-size:12px;color:#766e79">ระบบบริหารจัดการสอบ · คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มช.</div>' +
      '</div>' +
      '<div style="padding:24px 20px">' +
        '<p style="margin:0 0 14px">เรียน ผู้ใช้งานระบบ e-EXAM</p>' +
        '<p style="margin:0 0 12px">รหัสยืนยันตัวตน (OTP) ของท่านคือ</p>' +
        '<div style="padding:18px;border:1px solid #e8dce9;border-radius:12px;background:#faf6fa;text-align:center;font-size:34px;font-weight:800;letter-spacing:7px;color:#4d3158">' + code + '</div>' +
        '<p style="margin:14px 0 0;font-size:13px;color:#766e79">รหัสนี้ใช้ได้ ' + otpMinutes + ' นาที และใช้ได้ครั้งเดียว</p>' +
        '<p style="margin:18px 0 0;font-size:13px;color:#766e79">หากท่านไม่ได้ร้องขอรหัสนี้ กรุณาเพิกเฉยต่ออีเมลฉบับนี้</p>' +
      '</div>' +
      '<div style="padding:16px 20px;border-top:1px solid #e7dfe6;font-size:12px;color:#766e79">' +
        'งานบริการการศึกษา<br>คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มหาวิทยาลัยเชียงใหม่' +
      '</div>' +
    '</div>';
  var replyTo = PropertiesService.getScriptProperties().getProperty('OTP_REPLY_TO_EMAIL') || 'polsci.ecwp@gmail.com';
  var fromAddress = PropertiesService.getScriptProperties().getProperty('OTP_FROM_EMAIL') || 'polsci.ecwp@gmail.com';
  try {
    GmailApp.sendEmail(norm, mailSubject, plainBody, {
      htmlBody: htmlBody,
      name: 'e-EXAM · คณะรัฐศาสตร์ฯ มช.',
      from: fromAddress,
      replyTo: replyTo
    });
  } catch (err) {
    // The user never received this code. Roll back only state owned by this
    // request; ownership checks prevent deleting a newer request's valid OTP.
    var cleanupLock = LockService.getScriptLock();
    if (cleanupLock.tryLock(10000)) {
      try {
        if (cache.get(cooldownKey) === requestId) {
          var currentOtp = cache.get(otpKey);
          var currentRecord = null;
          try { currentRecord = currentOtp ? JSON.parse(currentOtp) : null; } catch (ignored) {}
          if (currentRecord && currentRecord.requestId === requestId) cache.remove(otpKey);
          cache.remove(cooldownKey);
          var failedHourCount = Number(cache.get(hourKey) || 0);
          if (failedHourCount > 1) cache.put(hourKey, String(failedHourCount - 1), 3600);
          else cache.remove(hourKey);
        }
      } finally {
        cleanupLock.releaseLock();
      }
    }
    return { ok: false, error: 'ส่งอีเมลไม่สำเร็จ: ' + String(err && err.message ? err.message : err) };
  }

  return otpRequestMeta_(norm, issuedAt);
}

function otpRequestMeta_(email, issuedAt) {
  var normalized = normalizeEmail_(email);
  var parts = normalized.split('@');
  var local = parts[0] || '';
  var masked = local.length <= 2 ? local.charAt(0) + '*' : local.slice(0, 2) + new Array(Math.min(6, local.length - 1)).join('*');
  return {
    ok: true,
    maskedEmail: masked + (parts[1] ? '@' + parts[1] : ''),
    serverNow: issuedAt,
    expiresAt: issuedAt + OTP_TTL_SEC * 1000,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_SEC
  };
}

/**
 * verifyLoginOtp(email, code) -> { ok: true, token, profile } or { ok: false, error }
 * On success, issues a new opaque session token (returned to the client ONCE;
 * only its hash is ever stored server-side).
 */
function verifyLoginOtp(email, code) {
  var norm = normalizeEmail_(email);
  if (!norm) return { ok: false, error: 'อีเมลไม่ถูกต้อง' };

  var cache = CacheService.getScriptCache();
  var key = 'otp:' + norm;
  var raw = cache.get(key);
  if (!raw) return { ok: false, error: 'รหัสหมดอายุหรือไม่ถูกต้อง กรุณาขอรหัสใหม่' };

  var record;
  try { record = JSON.parse(raw); } catch (e) { record = null; }
  if (!record) { cache.remove(key); return { ok: false, error: 'รหัสหมดอายุหรือไม่ถูกต้อง กรุณาขอรหัสใหม่' }; }

  if (record.tries >= OTP_MAX_TRIES) {
    cache.remove(key);
    return { ok: false, error: 'กรอกรหัสผิดเกินจำนวนที่กำหนด กรุณาขอรหัสใหม่' };
  }

  var candidateHash = sha256_(String(code || '').trim());
  if (candidateHash !== record.hash) {
    record.tries += 1;
    var remainingTtl = Math.max(1, OTP_TTL_SEC - Math.floor((Date.now() - record.issuedAt) / 1000));
    cache.put(key, JSON.stringify(record), remainingTtl);
    return { ok: false, error: 'รหัสไม่ถูกต้อง (เหลือ ' + (OTP_MAX_TRIES - record.tries) + ' ครั้ง)' };
  }

  cache.remove(key);
  var profile = getUserProfile(norm);
  if (!profile.active || !profile.roles || !profile.roles.length) {
    return { ok: false, error: 'บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งาน e-EXAM กรุณาติดต่อผู้ดูแลระบบ' };
  }
  var token = issueSession_(norm);
  return { ok: true, token: token, profile: profile };
}

/** Mint a brand-new opaque session token for email, persist only its hash, return the plaintext ONCE. */
function issueSession_(email) {
  var norm = normalizeEmail_(email);
  var token = Utilities.getUuid() + '.' + Utilities.getUuid().replace(/-/g, '');
  var tokenHash = sha256_(token);
  var now = Date.now();
  var sheet = getAuthSheet_('AUTH_SESSIONS');
  sheet.appendRow([norm, tokenHash, new Date(now).toISOString(), new Date(now + SESSION_TTL_MS).toISOString(), false, new Date(now).toISOString()]);
  CacheService.getScriptCache().put('auth_session:' + tokenHash, JSON.stringify({
    email: norm,
    expiresAt: now + SESSION_TTL_MS
  }), Math.min(SESSION_CACHE_MAX_SEC, Math.floor(SESSION_TTL_MS / 1000)));
  return token;
}

/** Resolve a client-presented token to an email, or null if missing/expired/revoked. Also bumps Last_Seen. */
function resolveSessionEmail_(token) {
  if (!token) return null;
  var tokenHash = sha256_(token);
  var cache = CacheService.getScriptCache();
  var cached = cache.get('auth_session:' + tokenHash);
  if (cached) {
    try {
      var cachedSession = JSON.parse(cached);
      if (cachedSession.email && Number(cachedSession.expiresAt) > Date.now()) return cachedSession.email;
    } catch (ignore) {}
    cache.remove('auth_session:' + tokenHash);
  }
  var sheet = getAuthSheet_('AUTH_SESSIONS');
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return null;
  var headers = values[0];
  var col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  var now = Date.now();
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (row[col.Token_Hash] !== tokenHash) continue;
    if (row[col.Revoked] === true || String(row[col.Revoked]).toUpperCase() === 'TRUE') return null;
    var expiresAt = new Date(row[col.Expires_At]).getTime();
    if (!expiresAt || expiresAt < now) return null;
    var lastSeen = new Date(row[col.Last_Seen]).getTime();
    if (!lastSeen || now - lastSeen >= SESSION_LAST_SEEN_WRITE_INTERVAL_MS) {
      sheet.getRange(r + 1, col.Last_Seen + 1).setValue(new Date(now).toISOString());
    }
    cache.put('auth_session:' + tokenHash, JSON.stringify({
      email: row[col.Email],
      expiresAt: expiresAt
    }), Math.min(SESSION_CACHE_MAX_SEC, Math.max(1, Math.floor((expiresAt - now) / 1000))));
    return row[col.Email];
  }
  return null;
}

/** Revoke a session (logout). Safe to call with an already-invalid token. */
function logout(token) {
  if (!token) return { ok: true };
  var tokenHash = sha256_(token);
  CacheService.getScriptCache().remove('auth_session:' + tokenHash);
  var sheet = getAuthSheet_('AUTH_SESSIONS');
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return { ok: true };
  var headers = values[0];
  var col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  for (var r = 1; r < values.length; r++) {
    if (values[r][col.Token_Hash] === tokenHash) {
      sheet.getRange(r + 1, col.Revoked + 1).setValue(true);
      break;
    }
  }
  return { ok: true };
}

/**
 * apiCall(token, fnName, args) -- the SOLE entry point client-side JS should use
 * (via google.script.run) for every authenticated server call. Resolves the
 * caller's email from the session token, then reflectively invokes fnName with
 * (callerEmail, ...args). Blocks auth-internal functions and any function name
 * ending in '_' (this project's private/internal-function convention).
 */
function apiCall(token, fnName, args) {
  var email = resolveSessionEmail_(token);
  if (!email) return { ok: false, error: 'UNAUTHENTICATED', code: 401 };

  if (!fnName || typeof fnName !== 'string') return { ok: false, error: 'INVALID_FUNCTION' };
  if (/_$/.test(fnName)) return { ok: false, error: 'FORBIDDEN_FUNCTION' };
  if (AUTH_DISPATCH_BLOCKLIST.indexOf(fnName) !== -1) return { ok: false, error: 'FORBIDDEN_FUNCTION' };
  if (AUTH_DISPATCH_ALLOWLIST.indexOf(fnName) === -1) return { ok: false, error: 'FORBIDDEN_FUNCTION' };

  var fn = this[fnName];
  if (typeof fn !== 'function') return { ok: false, error: 'UNKNOWN_FUNCTION' };

  try {
    var callArgs = [email].concat(args || []);
    var data = fn.apply(null, callArgs);
    return { ok: true, data: clientSafeValue_(data) };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

/**
 * google.script.run cannot transport Date objects. Sheets frequently returns
 * dates as native Date values, so normalize the complete RPC result once here
 * instead of requiring every list endpoint to remember to serialize them.
 */
function clientSafeValue_(value) {
  if (value === null || value === undefined) return value;
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? '' : value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(function (item) { return clientSafeValue_(item); });
  }
  if (typeof value === 'object') {
    var out = {};
    Object.keys(value).forEach(function (key) {
      out[key] = clientSafeValue_(value[key]);
    });
    return out;
  }
  return value;
}

/** HtmlService include helper, used by Index.html via <?!= include('Partial') ?> */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * One-time manual authorization helper. Select this function in the Apps
 * Script editor's function dropdown and click Run once, then approve the
 * permission prompt. This forces Google to grant the full Gmail OAuth scope
 * GmailApp.sendEmail needs (broader than MailApp's script.send_mail) to this
 * project's authorization -- required after switching MailApp -> GmailApp so
 * OTP mail can be sent with an explicit `from: 'polsci.ecwp@gmail.com'`.
 * Must be run (and a new deployment version created) BEFORE real users hit
 * OTP login again, or every send will fail with a permission error.
 * Safe to delete after running successfully once.
 */
function authorizeMailSend() {
  var me = Session.getEffectiveUser().getEmail() || 'atikant.s@cmu.ac.th';
  GmailApp.sendEmail(me, 'e-EXAM: ทดสอบสิทธิ์การส่งอีเมล', 'อีเมลทดสอบนี้ยืนยันว่าระบบ e-EXAM มีสิทธิ์ส่งอีเมล OTP แล้ว สามารถลบฟังก์ชันนี้ทิ้งได้หลังทดสอบผ่าน', {
    from: 'polsci.ecwp@gmail.com'
  });
  Logger.log('OK: mail sent to ' + me);
}
