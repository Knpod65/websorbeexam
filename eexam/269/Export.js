/**
 * Export.js — ดาวน์โหลดผลจัดร่าง (ตอนที่รัน optimize เสร็จ)
 * ────────────────────────────────────────────────────────────────────────
 * อ่านจากชีตที่ runOptimizer() เขียนไว้แล้วเท่านั้น (Duties/Room_Assignments/
 * Room_Openers/Section_Merges) — ไม่คำนวณเวรใหม่ แค่จัดรูปแบบให้อ่าน/ดาวน์โหลดได้
 *
 * 2 แบบ
 *   apiExportDraftSchedule  ร่างตารางคุมสอบอ่านง่าย 1 ชีต แยกห้อง ไม่ merge เซลล์
 *   apiExportFullReport     รายงานดิบหลายชีต (สรุป/ห้องสอบ/เวรคุมสอบ/ตอนที่รวม/ปัญหา)
 *
 * ⚠️ ข้อจำกัดที่รู้อยู่: คนจ่ายข้อสอบที่ช่วยคุมห้องเดียวในโซน (nDistHelping)
 * ไม่มี Duty row เป็นของตัวเอง (Staff_Needed ถูกหักไปแล้วตอนคำนวณ แต่ไม่มีที่ไหน
 * บันทึกว่า "ใคร" เป็นคนคุมห้องนั้นจริง) ห้องแบบนี้จึงโชว์ผู้คุมน้อยกว่าตัวจริง 1 คน
 * ในทั้งสองรายงานนี้ — ไม่ได้เดาชื่อเติมให้ เพราะไม่มีที่มาที่ยืนยันได้จริง
 */

const ACAD_TITLES_ = ['ศ.ดร.', 'รศ.ดร.', 'ผศ.ดร.', 'อ.ดร.', 'ศ.', 'รศ.', 'ผศ.', 'อ.', 'ดร.'];
const STAFF_TITLES_ = ['นางสาว', 'นาง', 'นาย'];

/** ตัดชื่อเต็มให้สั้นสำหรับพิมพ์ในตารางคุมสอบ
 *  faculty: คำนำหน้า+ชื่อต้น (ตัดนามสกุล) — support: ชื่อต้นอย่างเดียว (ตัดคำนำหน้า+นามสกุล) */
function shortName_(fullName, type) {
  const name = String(fullName || '').replace(/\s*\(.*?\)\s*$/, '').trim();
  if (!name) return '';
  if (type === 'faculty') {
    for (let i = 0; i < ACAD_TITLES_.length; i++) {
      const t = ACAD_TITLES_[i];
      if (name.indexOf(t) === 0) return t + name.slice(t.length).trim().split(/\s+/)[0];
    }
    return name.split(/\s+/)[0];
  }
  for (let j = 0; j < STAFF_TITLES_.length; j++) {
    const t = STAFF_TITLES_[j];
    if (name.indexOf(t) === 0) return name.slice(t.length).trim().split(/\s+/)[0];
  }
  return name.split(/\s+/)[0];
}

/** เอาออกซ้ำ คงลำดับเดิม แล้วต่อด้วยจุลภาค */
function joinNames_(list) {
  const seen = {}, out = [];
  (list || []).forEach(function (s) {
    if (!s || seen[s]) return;
    seen[s] = true; out.push(s);
  });
  return out.join(', ');
}

/**
 * สร้างแถวร่างตารางคุมสอบ — 1 ห้อง = 1 แถว แยกซ้าย/ขวา ไม่ merge เซลล์
 * เรียง วัน → เวลา → วิชา → ตอน → ห้อง
 *
 * @param duties          Duties ของรอบนี้ (กรอง Status != 'ยกเลิก' มาแล้ว)
 * @param roomAssignments Room_Assignments ของรอบนี้
 * @param openers         Room_Openers ของรอบนี้
 * @param merges          Section_Merges ของรอบนี้ (ไม่มีก็ได้ — ส่ง [] มา)
 * @param nameOf          function(email) -> {name, type:'faculty'|'support'}
 */
function buildDraftScheduleRows_(duties, roomAssignments, openers, merges, nameOf) {
  const invig = {};     // Section_Key|Room_Code -> {instr:[email], staff:[email]}
  const dist = {};      // Exam_Date|Start_Time|Zone -> [email]
  const openByDayZone = {}; // Exam_Date|Zone(''=ทุกโซน) -> [email]

  (duties || []).forEach(function (d) {
    const role = String(d.Role);
    if (role === 'อาจารย์คุมวิชาตนเอง' || role === 'คุมสอบ') {
      const k = String(d.Section_Key) + '|' + String(d.Room_Code);
      invig[k] = invig[k] || { instr: [], staff: [] };
      invig[k][role === 'อาจารย์คุมวิชาตนเอง' ? 'instr' : 'staff'].push(String(d.Email));
    } else if (role === 'จ่ายข้อสอบ') {
      const dk = String(d.Exam_Date) + '|' + String(d.Start_Time) + '|' + String(d.Zone || 'PS');
      (dist[dk] = dist[dk] || []).push(String(d.Email));
    }
  });
  (openers || []).forEach(function (o) {
    const k = String(o.Exam_Date) + '|' + String(o.Zone || '');
    (openByDayZone[k] = openByDayZone[k] || []).push(String(o.Email));
  });

  const mergeByKey = {};
  (merges || []).forEach(function (m) {
    const k = String(m.Merged_Key);
    (mergeByKey[k] = mergeByKey[k] || []).push(m);
  });

  function fmt(email) {
    const info = nameOf(email) || {};
    return shortName_(info.name || email, info.type);
  }

  const rows = [];
  (roomAssignments || []).forEach(function (a) {
    const key = String(a.Section_Key) + '|' + String(a.Room_Code);
    const inv = invig[key] || { instr: [], staff: [] };
    const leftParts = [];
    if (inv.instr.length) leftParts.push(joinNames_(inv.instr.map(fmt)));
    if (inv.staff.length) leftParts.push(joinNames_(inv.staff.map(fmt)));
    const left = leftParts.join(' - ');

    const zone = String(a.Zone || 'PS');
    const dk = String(a.Exam_Date) + '|' + String(a.Start_Time) + '|' + zone;
    const distEmails = dist[dk] || [];
    // ผู้เปิดห้อง: หาแบบเจาะโซนก่อน ถ้าไม่มีค่อย fallback ไปแถวที่ดูแลทุกโซน (Zone='')
    const openEmails = openByDayZone[String(a.Exam_Date) + '|' + zone] ||
                        openByDayZone[String(a.Exam_Date) + '|'] || [];
    const rightParts = [];
    if (distEmails.length) rightParts.push(joinNames_(distEmails.map(fmt)));
    if (openEmails.length) rightParts.push(joinNames_(openEmails.map(fmt)));
    const right = rightParts.join(' - ');

    const subs = mergeByKey[String(a.Section_Key)];
    if (subs && subs.length) {
      subs.forEach(function (m) {
        rows.push({
          date: String(a.Exam_Date), start: String(a.Start_Time), end: String(a.End_Time),
          code: String(m.Sub_Course), sec: String(m.Sub_Sec), room: String(a.Room_Code),
          students: Number(m.Sub_Students || 0), left: left, right: right
        });
      });
    } else {
      rows.push({
        date: String(a.Exam_Date), start: String(a.Start_Time), end: String(a.End_Time),
        code: String(a.Course_Code), sec: String(a.Sec), room: String(a.Room_Code),
        students: Number(a.Students_Count || 0), left: left, right: right
      });
    }
  });

  rows.sort(function (x, y) {
    const kx = x.date + '|' + x.start + '|' + x.code + '|' + x.sec + '|' + x.room;
    const ky = y.date + '|' + y.start + '|' + y.code + '|' + y.sec + '|' + y.room;
    return kx < ky ? -1 : (kx > ky ? 1 : 0);
  });
  return rows;
}

/**
 * สร้างชุดชีตของรายงานดิบ (สรุป/ห้องสอบ/เวรคุมสอบ/ตอนที่รวม/ปัญหา)
 * แต่ละชีตคืนเป็น {name, headers, rows} — rows เป็น array ของ array ตามลำดับ headers
 */
function buildFullReportSheets_(session, duties, roomAssignments, openers, merges, issues, nameOf) {
  const sheets = [];

  const byRole = {};
  duties.forEach(function (d) { byRole[d.Role] = (byRole[d.Role] || 0) + 1; });
  const problems = (issues || []).filter(function (i) {
    return ['ROOM_SEATS_SHORT', 'STAFF_SHORT', 'DIST_POOL_SHORT',
            'FACULTY_DOUBLE_BOOKED'].indexOf(String(i.Code)) >= 0;
  });
  sheets.push({
    name: 'สรุป', headers: ['หัวข้อ', 'ค่า'],
    rows: [
      ['รอบ', session],
      ['ห้องที่ใช้ (1 ตอนอาจใช้หลายห้อง)', roomAssignments.length],
      ['เวรทั้งหมด (ไม่รวมเปิดห้อง)', duties.length],
      ['  - คุมสอบ (พนักงาน)', byRole['คุมสอบ'] || 0],
      ['  - จ่ายข้อสอบ (พนักงาน)', byRole['จ่ายข้อสอบ'] || 0],
      ['  - อาจารย์คุมวิชาตนเอง', byRole['อาจารย์คุมวิชาตนเอง'] || 0],
      ['เวรเปิดห้อง', openers.length],
      ['ตอนที่ถูกรวมเพราะอาจารย์คนเดียวกัน', (function () {
        const g = {}; merges.forEach(function (m) { g[m.Merged_Key] = 1; });
        return Object.keys(g).length;
      })()],
      ['ปัญหาที่ยังค้างอยู่', problems.length]
    ]
  });

  sheets.push({
    name: 'ห้องสอบ',
    headers: ['วันที่', 'เวลา', 'รหัสวิชา', 'ตอน', 'ห้อง', 'โซน', 'จำนวนคนในห้อง',
              'มีอาจารย์เจ้าของวิชาไหม', 'ต้องการพนักงานคุมเพิ่ม', 'Section_Key'],
    rows: roomAssignments.map(function (a) {
      return [String(a.Exam_Date), a.Start_Time + '-' + a.End_Time, String(a.Course_Code),
              String(a.Sec), String(a.Room_Code), String(a.Zone || ''),
              Number(a.Students_Count || 0), a.Has_Faculty === 'TRUE' ? 'มี' : 'ไม่มี',
              Number(a.Staff_Needed || 0), String(a.Section_Key)];
    })
  });

  sheets.push({
    name: 'เวรคุมสอบ',
    headers: ['วันที่', 'เวลา', 'บทบาท', 'ชื่อ', 'อีเมล', 'วิชา', 'ห้อง', 'โซน'],
    rows: duties.map(function (d) {
      const info = nameOf(d.Email) || {};
      return [String(d.Exam_Date), d.Start_Time + '-' + d.End_Time, String(d.Role),
              String(info.name || d.Email), String(d.Email), String(d.Section_Key),
              String(d.Room_Code || ''), String(d.Zone || '')];
    })
  });

  if (merges.length) {
    sheets.push({
      name: 'ตอนที่รวมเพราะอาจารย์เดียวกัน',
      headers: ['กลุ่มที่รวม', 'ตอนย่อย', 'รหัสวิชา', 'ตอน', 'ชื่อวิชา', 'จำนวน นศ. ตอนนี้'],
      rows: merges.map(function (m) {
        return [String(m.Merged_Key), String(m.Sub_Key), String(m.Sub_Course),
                String(m.Sub_Sec), String(m.Sub_Title), Number(m.Sub_Students || 0)];
      })
    });
  }

  sheets.push({
    name: 'ปัญหา', headers: ['ประเภท', 'รายละเอียด', 'วิธีแก้'],
    rows: problems.map(function (p) {
      return [String(p.Code) + ' — ' + String(p.Title || ''), String(p.Detail || ''), String(p.Fix || '')];
    })
  });

  return sheets;
}

/* ══════════════════════════════════════════════════════════════
   เปลือก Apps Script — อ่านชีตจริง, สร้าง xlsx, ส่งกลับเป็น base64
   ══════════════════════════════════════════════════════════════ */

function contactsNameMap_(db) {
  const m = {};
  readSheet_(db, 'Contacts').forEach(function (c) {
    m[String(c.Email).toLowerCase()] = { name: c.Name, type: c.Type };
  });
  return function (email) { return m[String(email).toLowerCase()] || { name: email, type: 'support' }; };
}

function sessionExportData_(session) {
  const db = getDb_();
  const duties = readSheet_(db, 'Duties').filter(function (d) {
    return String(d.Session_ID).trim() === session && String(d.Status) !== 'ยกเลิก';
  });
  const roomAssignments = readSheet_(db, 'Room_Assignments').filter(function (r) {
    return String(r.Session_ID).trim() === session;
  });
  const openers = readSheet_(db, 'Room_Openers').filter(function (r) {
    return String(r.Session_ID).trim() === session;
  });
  const merges = readSheet_(db, 'Section_Merges').filter(function (r) {
    return String(r.Session_ID).trim() === session;
  });
  return { db: db, duties: duties, roomAssignments: roomAssignments, openers: openers, merges: merges };
}

/** สร้าง Spreadsheet ชั่วคราว → export เป็น xlsx (ไฟล์จริง) → ลบทิ้ง → คืน Blob */
function exportSheetsAsXlsx_(title, sheetDefs) {
  const tmp = SpreadsheetApp.create('tmp-export-' + Utilities.getUuid());
  try {
    sheetDefs.forEach(function (def, i) {
      const sh = i === 0 ? tmp.getSheets()[0] : tmp.insertSheet();
      sh.setName(def.name.slice(0, 99));
      const banner = [title, ''].concat(new Array(Math.max(def.headers.length - 2, 0)).fill(''));
      const data = [banner, def.headers].concat(def.rows.map(function (r) {
        const row = r.slice();
        while (row.length < def.headers.length) row.push('');
        return row;
      }));
      sh.getRange(1, 1, data.length, def.headers.length).setValues(data);
      if (def.headers.length > 1) sh.getRange(1, 1, 1, def.headers.length).merge();
      sh.getRange(1, 1, 1, 1).setFontWeight('bold');
      sh.getRange(2, 1, 1, def.headers.length).setBackground('#dce6f1').setFontWeight('bold');
      sh.setFrozenRows(2);
      sh.autoResizeColumns(1, def.headers.length);
    });
    SpreadsheetApp.flush();
    const url = 'https://docs.google.com/spreadsheets/d/' + tmp.getId() + '/export?format=xlsx';
    const resp = UrlFetchApp.fetch(url, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) {
      throw new Error('ส่งออกไฟล์ xlsx ไม่สำเร็จ (HTTP ' + resp.getResponseCode() + ')');
    }
    return resp.getBlob();
  } finally {
    try { DriveApp.getFileById(tmp.getId()).setTrashed(true); } catch (e) { /* ทิ้งไว้ก็ไม่เป็นไร */ }
  }
}

/** ปุ่ม "ดาวน์โหลดร่างตารางคุมสอบ" — ร่างอ่านง่าย 1 ชีต แยกห้อง ไม่ merge เซลล์ */
function apiExportDraftSchedule(viewAs, sessionId) {
  return guardCap_('etl', function () {
    requireUser_();
    const session = sessionId || DEFAULT_SESSION;
    const d = sessionExportData_(session);
    if (!d.roomAssignments.length) throw new Error('รอบนี้ยังไม่มีร่างตาราง — ต้องกด "จัดร่างจริง" ก่อน');
    const nameOf = contactsNameMap_(d.db);
    const rows = buildDraftScheduleRows_(d.duties, d.roomAssignments, d.openers, d.merges, nameOf);

    const headers = ['วันที่', 'เวลา', 'วิชา', 'ตอน', 'ห้อง', 'นศ.',
                      'ผู้คุมสอบ (อาจารย์ - พนักงาน)', 'ผู้กระจายข้อสอบ - ผู้เปิดห้อง'];
    const sheetRows = rows.map(function (r) {
      return [r.date, r.start + '-' + r.end, r.code, r.sec, r.room, r.students, r.left, r.right];
    });
    const blob = exportSheetsAsXlsx_('(ร่าง) ตารางคุมสอบ ' + session,
      [{ name: 'ร่างตารางคุมสอบ', headers: headers, rows: sheetRows }]);
    return {
      filename: 'ร่างตารางคุมสอบ_' + session + '.xlsx',
      base64: Utilities.base64Encode(blob.getBytes())
    };
  });
}

/** ปุ่ม "ดาวน์โหลด Excel รายงานเต็ม" — สรุป/ห้องสอบ/เวรคุมสอบ/ตอนที่รวม/ปัญหา */
function apiExportFullReport(viewAs, sessionId) {
  return guardCap_('etl', function () {
    requireUser_();
    const session = sessionId || DEFAULT_SESSION;
    const d = sessionExportData_(session);
    if (!d.roomAssignments.length) throw new Error('รอบนี้ยังไม่มีร่างตาราง — ต้องกด "จัดร่างจริง" ก่อน');
    const nameOf = contactsNameMap_(d.db);
    const issues = openIssues_(session);
    const sheetDefs = buildFullReportSheets_(session, d.duties, d.roomAssignments,
      d.openers, d.merges, issues, nameOf);
    const blob = exportSheetsAsXlsx_('ผลจัดร่าง ' + session, sheetDefs);
    return {
      filename: 'ผล_optimize_' + session + '.xlsx',
      base64: Utilities.base64Encode(blob.getBytes())
    };
  });
}
