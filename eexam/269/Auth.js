/**
 * Auth.js — ตัวตน สิทธิ์ และโหมด "ดูแทน" (View As)
 *
 * กฎเหล็กของ View As
 *   1. เฉพาะ Admin เท่านั้นที่เข้าโหมดนี้ได้
 *   2. เป็น "อ่านอย่างเดียว" เสมอ — ทุก endpoint ที่เขียนข้อมูลจะถูกปฏิเสธ
 *      เพราะแอคชันทุกอย่างต้องมาจากเจ้าตัวเท่านั้น
 *   3. ยกเว้นกรณีเดียว: Admin ดูแทน "ตัวเอง" (viewAs == อีเมลตัวเอง) ทำได้ปกติ
 *   4. ทุกครั้งที่เข้า/ออก/ถูกปฏิเสธ จะถูกบันทึกลง Admin_Audit
 */

function me_() {
  return (Session.getActiveUser().getEmail() || '').toLowerCase();
}

/** ตัวตนของคนที่กำลังใช้งานจริง (ไม่ใช่คนที่ถูกดูแทน) */
function identity_() {
  const email = me_();
  const db = getDb_();

  // สิทธิ์ผู้ดูแลเป็นของที่ "เพิ่มให้" คนหนึ่งมีได้หลายสิทธิ์
  const roles = {};
  readSheet_(db, 'System_Users').forEach(function (r) {
    if (String(r.Email).toLowerCase() !== email) return;
    if (String(r.Active).toUpperCase() === 'FALSE') return;
    const g = String(r.Role).trim();
    if (g) roles[g] = true;
  });
  const isAdmin = !!roles.Admin;
  if (isAdmin) { roles.RoomAdmin = true; roles.ETLAdmin = true; roles.Approver = true; }

  // ประเภทของคนมาจากฐานรายชื่อกลางเสมอ ไม่ใช่จากตารางสิทธิ์
  const c = findContact_(email);
  const baseType = c ? String(c.Type).toLowerCase() : '';
  const base = baseType === 'faculty' ? 'Faculty' : (baseType ? 'Staff' : 'Guest');

  return {
    email: email,
    name: c ? String(c.Name) : email,
    unit: c ? String(c.Unit) : '',
    type: baseType,
    base: base,                                   // พนักงาน / อาจารย์ — ติดตัวเสมอ
    roles: Object.keys(roles),                    // สิทธิ์ผู้ดูแลที่ได้เพิ่ม
    role: base + (Object.keys(roles).length ? ' · ' + Object.keys(roles).join(' · ') : ''),
    isAdmin: isAdmin,
    canRooms: !!roles.RoomAdmin,
    canEtl: !!roles.ETLAdmin,
    canApprove: !!roles.Approver,
    isStaffOrFaculty: base !== 'Guest'
  };
}

function findContact_(email) {
  const rows = readSheet_(getDb_(), 'Contacts');
  const e = String(email).toLowerCase();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].Email).toLowerCase() === e) return rows[i];
  }
  return null;
}

/**
 * แปลง viewAs ที่ client ส่งมาให้เป็นตัวตนที่ใช้อ่านข้อมูล
 * คืน { actor, subject, impersonating }
 *   actor   = คนที่กดจริง
 *   subject = คนที่ข้อมูลบนหน้าจอเป็นของเขา
 */
function resolveView_(viewAs) {
  const actor = identity_();
  const target = String(viewAs || '').toLowerCase().trim();
  if (!target || target === actor.email) {
    return { actor: actor, subject: actor, impersonating: false };
  }
  if (!actor.isAdmin) throw new Error('เฉพาะ Admin เท่านั้นที่ดูมุมมองของคนอื่นได้');

  const c = findContact_(target);
  if (!c) throw new Error('ไม่พบ ' + target + ' ในรายชื่อกลาง');
  return {
    actor: actor,
    subject: {
      email: target, name: String(c.Name), unit: String(c.Unit),
      type: String(c.Type),
      base: String(c.Type).toLowerCase() === 'faculty' ? 'Faculty' : 'Staff',
      role: String(c.Type).toLowerCase() === 'faculty' ? 'Faculty' : 'Staff',
      roles: [], isAdmin: false, canRooms: false, canEtl: false, canApprove: false,
      isStaffOrFaculty: true
    },
    impersonating: true
  };
}

/**
 * ด่านกันการเขียนข้อมูลขณะดูแทน — เรียกที่ต้น endpoint ทุกตัวที่เขียนข้อมูล
 * ถ้าอยู่ในโหมดดูแทนจะโยน error พร้อมบันทึก log ไว้
 */
function assertCanAct_(viewAs, actionName) {
  const v = resolveView_(viewAs);
  if (v.impersonating) {
    audit_(v.actor.email, 'BLOCKED_WRITE', v.subject.email, actionName,
      'พยายามทำแอคชันขณะดูแทน — ถูกปฏิเสธ');
    throw new Error('คุณกำลังดูมุมมองของ ' + v.subject.name + ' อยู่ ทำแทนไม่ได้\n' +
      'แอคชันทุกอย่างต้องทำในนามตัวเอง — ออกจากโหมดดูแทนก่อน');
  }
  return v;
}

/** ด่านเดียวกับ assertCanAct_ แต่ยอมให้ RoomAdmin ผ่านได้ในงานที่เกี่ยวกับห้อง */
function assertCanRooms_(viewAs, actionName) {
  const v = assertCanAct_(viewAs, actionName);
  if (!v.actor.canRooms) throw new Error('เฉพาะ Admin หรือ RoomAdmin เท่านั้นที่แก้ข้อมูลห้องได้');
  return v;
}

function audit_(actor, action, target, viewId, detail) {
  try {
    const sh = getDb_().getSheetByName('Admin_Audit');
    if (!sh) return;
    sh.appendRow([Utilities.getUuid().slice(0, 8), actor, action, target || '',
                  viewId || '', detail || '', now_()]);
  } catch (e) { Logger.log('audit failed: ' + e.message); }
}

/* ── endpoints ── */

function apiWhoAmI(viewAs) {
  return guardAnon_(function () {
    const v = resolveView_(viewAs);
    return { actor: v.actor, subject: v.subject, impersonating: v.impersonating };
  });
}

/** รายชื่อให้ Admin เลือกดูแทน */
function apiListPeople() {
  return guardCap_('admin', function () {
    const contacts = readSheet_(getDb_(), 'Contacts');
    const settings = {};
    readSheet_(getDb_(), 'People_Settings').forEach(function (r) {
      settings[String(r.Email).toLowerCase()] = r;
    });
    return contacts.map(function (r) {
      const e = String(r.Email).toLowerCase();
      const s = settings[e] || {};
      return {
        email: e, name: String(r.Name), unit: String(r.Unit),
        type: String(r.Type), mobile: String(r.Mobile || ''),
        invig: String(s.Invig_Eligible || '').toUpperCase() === 'TRUE',
        pool: String(s.Distributor_Pool || '').toUpperCase() === 'TRUE',
        opener: String(s.Opener_Rotation || '').toUpperCase() === 'TRUE'
      };
    });
  });
}

function apiStartViewAs(email, viewId) {
  return guardCap_('admin', function () {
    const actor = identity_();
    const target = String(email).toLowerCase().trim();
    const c = findContact_(target);
    if (!c) throw new Error('ไม่พบ ' + target + ' ในรายชื่อกลาง');
    audit_(actor.email, 'VIEW_AS_START', target, viewId || '',
      'เข้าดูมุมมองของ ' + c.Name);
    return { email: target, name: String(c.Name), unit: String(c.Unit), type: String(c.Type) };
  });
}

function apiEndViewAs(email, viewId) {
  return guard_(function () {
    const actor = identity_();
    audit_(actor.email, 'VIEW_AS_END', String(email || '').toLowerCase(), viewId || '', '');
    return true;
  });
}

/** log การดูแทนล่าสุด ไว้โชว์ในหน้าตั้งค่า/ตรวจสอบ */
function apiGetAuditLog(limit) {
  return guardCap_('admin', function () {
    const rows = readSheet_(getDb_(), 'Admin_Audit');
    const n = Math.min(Number(limit || 50), 200);
    return rows.slice(-n).reverse().map(function (r) {
      return {
        id: String(r.Audit_ID), actor: String(r.Actor_Email), action: String(r.Action),
        target: String(r.Target_Email || ''), view: String(r.View_ID || ''),
        detail: String(r.Detail || ''), at: String(r.Created_At)
      };
    });
  });
}
