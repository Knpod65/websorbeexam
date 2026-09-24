/**
 * People.js — วันไม่ว่างของคน และการตั้งค่ารายคน
 *
 * วันไม่ว่างเป็น "กฎแข็ง" — optimizer ห้ามจัดเวรให้คนในช่วงที่ติ๊กไว้เด็ดขาด
 * Admin เป็นคนกรอกเอง (กรองมาจากที่คนแจ้งมาทางอื่น) ไม่ได้เปิดให้ทุกคนกรอกเอง
 * หน้าตาเหมือนตารางว่างของห้อง — เลือกวัน แล้วติ๊กเป็นตาราง
 */

const UNAVAIL_REASONS = ['ติดสอน', 'ลา', 'ชนเวลา', 'ประชุม', 'ไปราชการ', 'อื่นๆ'];

/** คนที่อยู่ในรอบนี้และคุมสอบได้ — แถวของตาราง */
function rosterForSession_(session) {
  const db = getDb_();
  const contacts = {};
  readSheet_(db, 'Contacts').forEach(function (r) {
    contacts[String(r.Email).toLowerCase()] = r;
  });

  const inRound = {};
  const roster = readSheet_(db, 'Session_Roster').filter(function (r) {
    return String(r.Session_ID).trim() === session &&
           String(r.Included).toUpperCase() !== 'FALSE';
  });
  roster.forEach(function (r) { inRound[String(r.Email).toLowerCase()] = true; });
  const useRoster = roster.length > 0;   // ถ้ายังไม่ได้คัดรายชื่อรอบ ให้ใช้ทุกคนที่ active

  return readSheet_(db, 'People_Settings')
    .filter(function (r) {
      const e = String(r.Email).toLowerCase();
      if (String(r.Active).toUpperCase() === 'FALSE') return false;
      if (useRoster && !inRound[e]) return false;
      return true;
    })
    .map(function (r) {
      const e = String(r.Email).toLowerCase();
      const c = contacts[e] || {};
      const isExtra = String(r.Is_Extra).toUpperCase() === 'TRUE';
      return {
        email: e,
        name: isExtra ? String(r.Extra_Name || e) : String(c.Name || e),
        unit: isExtra ? String(r.Extra_Unit || '') : String(c.Unit || ''),
        type: String(c.Type || (isExtra ? 'extra' : '')),
        invig: String(r.Invig_Eligible).toUpperCase() === 'TRUE',
        pool: String(r.Distributor_Pool).toUpperCase() === 'TRUE',
        opener: String(r.Opener_Rotation).toUpperCase() === 'TRUE',
        extra: isExtra
      };
    })
    .sort(function (a, b) {
      if (a.type !== b.type) return a.type === 'support' ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'th');
    });
}

/** map: email|date|period → เหตุผล */
function unavailMap_(session) {
  const out = {};
  readSheet_(getDb_(), 'Unavailability').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    const d = ymd_(r.Exam_Date);
    const p = String(r.Period || '').trim();
    const e = String(r.Email).toLowerCase();
    if (!d) return;
    if (p) out[e + '|' + d + '|' + p] = String(r.Reason || 'ไม่ว่าง');
    else PERIODS.forEach(function (x) { out[e + '|' + d + '|' + x] = String(r.Reason || 'ไม่ว่างทั้งวัน'); });
  });
  return out;
}

function apiGetUnavailability(viewAs, sessionId) {
  return guardCap_('admin', function () {
    const session = sessionId || DEFAULT_SESSION;
    const map = unavailMap_(session);
    const people = rosterForSession_(session);
    const count = {};
    Object.keys(map).forEach(function (k) {
      const e = k.split('|')[0];
      count[e] = (count[e] || 0) + 1;
    });
    return {
      session: session,
      reasons: UNAVAIL_REASONS,
      periods: PERIODS,
      periodTime: PERIOD_TIME,
      dates: examDatesOf_(session).map(function (d) {
        return { date: d, weekday: weekdayOfIso_(d) };
      }),
      people: people.map(function (p) {
        p.blocked = count[p.email] || 0;
        return p;
      }),
      map: map
    };
  });
}

/**
 * ติ๊กว่าไม่ว่าง หรือเอาออก
 * ส่งหลายช่วงพร้อมกันได้ เพื่อลดรอบการเรียก
 */
function apiSetUnavailability(viewAs, sessionId, email, date, periods, value, reason) {
  return guardCap_('admin', function () {
    assertCanAct_(viewAs, 'setUnavailability ' + email + ' ' + date);
    reason = clean_(reason, 120);
    if (!Array.isArray(periods) || !periods.length || periods.length > PERIODS.length) {
      throw new Error('ต้องระบุช่วงเวลาอย่างน้อย 1 ช่วง');
    }
    periods.forEach(function (p) {
      if (PERIODS.indexOf(String(p)) === -1) throw new Error('ช่วงเวลาไม่ถูกต้อง: ' + p);
    });
    const session = sessionId || DEFAULT_SESSION;
    const e = String(email).toLowerCase().trim();
    const d = ymd_(date);
    if (!e || !d) throw new Error('ต้องระบุคนและวันที่');

    const db = getDb_();
    const sh = db.getSheetByName('Unavailability');
    if (!sh) throw new Error('ยังไม่มีชีต Unavailability — รัน setupSheets() ก่อน');

    const want = {};
    (periods || []).forEach(function (p) { want[String(p)] = true; });

    // ลบแถวเดิมของ (คน × วัน × ช่วงที่ระบุ) ออกก่อน แล้วค่อยเขียนใหม่ถ้าติ๊ก
    const vv = sh.getDataRange().getValues();
    const h = vv[0].map(String);
    const c = {};
    h.forEach(function (n, i) { c[n] = i; });
    for (let i = vv.length - 1; i >= 1; i--) {
      if (String(vv[i][c.Session_ID]).trim() !== session) continue;
      if (String(vv[i][c.Email]).toLowerCase().trim() !== e) continue;
      if (ymd_(vv[i][c.Exam_Date]) !== d) continue;
      const p = String(vv[i][c.Period] || '').trim();
      if (p && !want[p]) continue;
      sh.deleteRow(i + 1);
    }

    if (value) {
      const stamp = now_();
      const add = (periods || []).map(function (p) {
        return [session, e, d, String(p), String(reason || 'ไม่ว่าง'), stamp];
      });
      if (add.length) {
        sh.getRange(sh.getLastRow() + 1, 1, add.length, add[0].length).setValues(add);
        sh.getRange(2, 3, sh.getMaxRows() - 1, 1).setNumberFormat('@');
      }
    }

    // ถ้าคนนี้มีเวรอยู่แล้วในช่วงที่เพิ่งติ๊กว่าไม่ว่าง ต้องยกธงทันที
    checkUnavailConflicts_(session);
    return (value ? 'ติ๊กไม่ว่าง ' : 'เอาออก ') + (periods || []).length + ' ช่วง';
  });
}

/** คนที่มีเวรอยู่ในช่วงที่แจ้งว่าไม่ว่าง — เป็น BLOCK เพราะวันลาเป็นกฎแข็ง */
function checkUnavailConflicts_(session) {
  const map = unavailMap_(session);
  const hit = [];
  readSheet_(getDb_(), 'Duties').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    if (String(r.Status).trim() === 'ยกเลิก') return;
    const k = String(r.Email).toLowerCase() + '|' + ymd_(r.Exam_Date) + '|' + String(r.Period);
    if (!map[k]) return;
    hit.push(String(r.Duty_ID));
    raiseIssue_(session, 'UNAVAILABLE_CONFLICT', 'duty', String(r.Duty_ID),
      String(r.Email) + ' มีเวร ' + ymd_(r.Exam_Date) + ' ' + r.Period +
      ' แต่แจ้งไม่ว่าง (' + map[k] + ')');
  });
  resolveIssues_(session, 'UNAVAILABLE_CONFLICT', hit);
  return hit.length;
}

/** ตั้งค่ารายคน: คุมสอบได้ / pool จ่ายข้อสอบ / ผู้เปิดห้อง */
function apiSetPersonFlag(viewAs, email, field, value) {
  return guardCap_('admin', function () {
    assertCanAct_(viewAs, 'setPersonFlag ' + email + '.' + field);
    const allow = ['Invig_Eligible', 'Distributor_Pool', 'Opener_Rotation', 'Active'];
    if (allow.indexOf(field) === -1) throw new Error('แก้ฟิลด์นี้ไม่ได้: ' + field);

    const sh = getDb_().getSheetByName('People_Settings');
    const vv = sh.getDataRange().getValues();
    const h = vv[0].map(String);
    const iE = h.indexOf('Email'), iF = h.indexOf(field);
    const e = String(email).toLowerCase().trim();
    for (let i = 1; i < vv.length; i++) {
      if (String(vv[i][iE]).toLowerCase().trim() !== e) continue;
      sh.getRange(i + 1, iF + 1).setValue(value ? 'TRUE' : 'FALSE');
      return 'บันทึกแล้ว';
    }
    throw new Error('ไม่พบ ' + email + ' ใน People_Settings');
  });
}
