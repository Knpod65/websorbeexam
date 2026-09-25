/**
 * Schema.js — นิยามตารางข้อมูลทั้งหมดของ exchangeExam (ระบบแลกเวรตารางสอบ)
 *
 * หมายเหตุชื่อระบบ: exchangeExam คือระบบนี้
 * ส่วน e-EXAM เป็นระบบจัดสอบเดิมของคณะ ที่เราไปดึงข้อมูลมาเป็นต้นทางเท่านั้น
 *
 * อ้างอิง: brief_ui_mock_แลกเวรสอบ.md → ภาคผนวก "ร่าง data model"
 *
 * หลักการสำคัญ (ห้ามแก้โดยไม่คุยกันก่อน):
 *   - Duty_ID 1 ค่า = 1 เวร (1 คน × 1 slot × 1 บทบาท)
 *   - การเปลี่ยนแปลงทุกอย่างเขียนลง Duty_Events แบบ append-only ไม่ลบไม่ทับ
 *   - Stack = Stack_Baseline + นับจาก Locked_Snapshot เท่านั้น
 *     ไม่อ่านจาก Duties ปัจจุบัน และไม่อ่านจาก Final_Snapshot
 *   - ผู้เปิดห้องนับ stack ที่ "ช่วงแรกของวันนั้น" (เวลาเริ่มของรอบแรก) วันละ 1 ใบ — ดู Optimize.js assignDuties_
 */

const PERIODS = ['P1', 'P2', 'P3'];

/** ช่องเวลาละเอียดครึ่งชั่วโมง 08:00–18:30 (22 ช่อง) — ใช้ตีตารางว่างของห้อง */
const TIME_SLOTS = (function () {
  const out = [];
  for (let m = 8 * 60; m <= 18 * 60 + 30; m += 30) {
    out.push(('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2));
  }
  return out;
})();

/**
 * ช่องครึ่งชั่วโมงนี้ตกอยู่ในช่วงสอบตามระเบียบช่วงไหน
 * ⚠️ ใช้ระบายสีแถบหัวตารางห้องเท่านั้น
 * การตัดสินว่าเวรใบหนึ่ง "นับเข้าช่วงไหน" ให้ใช้ periodOfStart_() ใน Swap.js
 * ซึ่งดูที่ "เวลาเริ่มสอบ" และครอบคลุมทุกเวลาโดยไม่มีรู
 */
function slotPeriod_(t) {
  if (t >= '08:00' && t < '11:00') return 'P1';
  if (t >= '12:00' && t < '15:00') return 'P2';
  if (t >= '15:30' && t <= '18:30') return 'P3';
  return '';
}
const PERIOD_TIME = { P1: '08:00-11:00', P2: '12:00-15:00', P3: '15:30-18:30' };
const ROLES = ['คุมสอบ', 'จ่ายข้อสอบ', 'เปิดห้อง', 'อาจารย์คุมวิชาตนเอง'];

const DUTY_STATUS = [
  'รอยืนยัน', 'ยืนยันแล้ว', 'แจ้งติดขัด', 'ประกาศแลก',
  'มีคำขอเข้ามา', 'รอคู่แลกตอบ', 'รอAdminอนุมัติ',
  'แลกสำเร็จ', 'รับแทนสำเร็จ', 'ปฏิเสธ',
  'ยกเลิก'        // ถูกแทนที่ด้วยการจัดร่างใหม่ — ไม่ลบแถว เก็บไว้เป็นร่องรอย
];
const SESSION_STATUS = ['Setup', 'Draft', 'Confirming', 'Locked', 'Swap', 'Final', 'Closed'];
const SWAP_STATUS = ['รอคู่แลกตอบ', 'รอAdminอนุมัติ', 'อนุมัติแล้ว', 'ปฏิเสธ', 'ยกเลิก'];
/** สถานะของผู้อาสารับเวรที่ถูกประกาศ — เจ้าของเวรเป็นคนตัดสิน */
const OFFER_STATUS = ['รอเจ้าของเลือก', 'ได้รับเลือก', 'ไม่ได้รับเลือก', 'ถอนตัว'];

/**
 * นิยามทุกชีต: headers + คำอธิบายรายคอลัมน์ (ใส่เป็น note บนหัวตาราง)
 * enums = ชุดค่าที่อนุญาต จะกลายเป็น data validation ทั้งคอลัมน์
 */
const SCHEMA = {

  // ── อ้างอิงจากระบบกลาง (อ่านอย่างเดียว ซิงค์เข้ามา ห้ามแก้ในแอพ) ──
  Contacts: {
    note: 'ฐานรายชื่อกลางของคณะ — ซิงค์เข้ามาอย่างเดียว ห้ามแก้ในแอพนี้',
    headers: ['Email', 'Name', 'Unit', 'Mobile', 'Type'],
    desc: {
      Email: 'อีเมล @cmu.ac.th — เป็น key เชื่อมทุกตาราง',
      Name: 'ชื่อพร้อมคำนำหน้า เช่น ผศ.ดร.สมชาย ใจดี',
      Unit: 'หน่วยงาน/สำนักวิชา',
      Mobile: 'เบอร์มือถือ — แสดงเฉพาะ Admin และคู่แลกที่มีคำขอกันอยู่',
      Type: 'faculty = อาจารย์ / support = พนักงาน'
    },
    enums: { Type: ['faculty', 'support'] }
  },

  // ── ⭐ เพิ่มใหม่ (ภาคผนวกเดิมไม่มี แต่ข้อ 4 ต้องใช้) ──
  Sessions: {
    note: '⭐ เพิ่มใหม่ — รอบสอบและสถานะตามวงจรข้อ 4 ของบรีฟ',
    headers: ['Session_ID', 'Name', 'Status', 'Exam_Start', 'Exam_End',
              'Confirm_Deadline', 'Swap_Deadline', 'Locked_At', 'Finalized_At', 'Closed_At'],
    desc: {
      Session_ID: 'เช่น 1/2569-FINAL, 1/2569-MID',
      Status: 'Setup → Draft → Confirming → Locked → Swap → Final → Closed',
      Confirm_Deadline: 'เส้นตายยืนยันตารางร่าง',
      Swap_Deadline: 'เส้นตายขอแลกเวร',
      Locked_At: 'เวลาที่ล็อกร่าง — ตอนนี้ Locked_Snapshot ถูกเขียน และ stack ถูกตรึง',
      Finalized_At: 'เวลาที่ปิดตาราง — ตอนนี้ Final_Snapshot ถูกเขียน'
    },
    enums: { Status: SESSION_STATUS }
  },

  // ── ⭐ เพิ่มใหม่ (Section_Key ถูกอ้างถึงหลายที่ แต่ไม่มีตารางนิยาม) ──
  Sections: {
    note: '⭐ เพิ่มใหม่ — วิชา-ตอนที่สอบในรอบนี้ ใช้คำนวณ "ที่นั่งที่ต้องใช้" ในหน้า 5.4',
    headers: ['Session_ID', 'Section_Key', 'Course_Code', 'Section', 'Course_Name',
              'Students', 'Exam_Date', 'Period', 'Owner_Email', 'Is_Central'],
    desc: {
      Section_Key: 'เช่น 127101-001 — key ที่ Duties อ้างถึง',
      Students: 'จำนวนนักศึกษาที่ต้องสอบ ใช้เทียบกับที่นั่งที่มี',
      Owner_Email: 'อาจารย์ผู้รับผิดชอบวิชา (Type=faculty)',
      Is_Central: 'TRUE = สอบรวม central ที่คณะจัดให้'
    },
    enums: { Period: PERIODS, Is_Central: ['TRUE', 'FALSE'] }
  },

  // ── ตั้งค่ารายคน (ของแอพเอง ไม่แตะ Contacts) ──
  People_Settings: {
    note: 'ตั้งค่ารายคนของแอพ โยงกับ Contacts ด้วย Email',
    headers: ['Email', 'Invig_Eligible', 'Distributor_Pool', 'Opener_Rotation',
              'Active', 'Start_Date', 'Is_Extra', 'Extra_Name', 'Extra_Unit', 'Extra_Mobile'],
    desc: {
      Invig_Eligible: 'TRUE = คุมสอบได้ (บางคนเปิดห้องได้อย่างเดียว → FALSE)',
      Distributor_Pool: 'TRUE = อยู่ใน pool จ่ายข้อสอบ 8 คน',
      Opener_Rotation: 'TRUE = เป็นผู้เปิดห้องสลับวัน',
      Start_Date: 'วันเริ่มงาน — ใช้ติดป้าย "ใหม่" และเริ่ม stack จาก 0',
      Is_Extra: 'TRUE = บุคคลเพิ่มเติมที่ไม่อยู่ในฐานรายชื่อกลาง',
      Extra_Name: 'ใช้เฉพาะเมื่อ Is_Extra = TRUE'
    },
    enums: {
      Invig_Eligible: ['TRUE', 'FALSE'], Distributor_Pool: ['TRUE', 'FALSE'],
      Opener_Rotation: ['TRUE', 'FALSE'], Active: ['TRUE', 'FALSE'], Is_Extra: ['TRUE', 'FALSE']
    }
  },

  Session_Roster: {
    note: 'ใครอยู่ในรอบสอบนี้บ้าง — นำออกจากรอบไม่ลบประวัติ',
    headers: ['Session_ID', 'Email', 'Included', 'Added_By', 'Added_At'],
    desc: { Included: 'FALSE = ถูกนำออกจากรอบ แต่ยังเก็บแถวไว้' },
    enums: { Included: ['TRUE', 'FALSE'] }
  },

  Unavailability: {
    note: 'วันไม่ว่าง/ลา รายคนต่อรอบ — ใช้ตอนจัดร่างและตอนกรอง "คนที่ว่าง" ในหน้า 5.3',
    headers: ['Session_ID', 'Email', 'Exam_Date', 'Period', 'Reason', 'Created_At'],
    desc: { Period: 'เว้นว่าง = ไม่ว่างทั้งวัน' },
    enums: { Period: PERIODS.concat(['']) }
  },

  // ── ห้องสอบ ──
  Rooms: {
    note: 'คลังห้องที่ใช้ได้ทุกรอบ — ห้ามลบถ้าเคยถูกใช้ ให้ตั้ง Active = FALSE แทน',
    headers: ['Room_Code', 'Room_Name', 'Building', 'Floor', 'Zone', 'Owner_Faculty', 'Is_Borrowed',
              'Capacity', 'Exam_Capacity', 'Contact_Name', 'Contact_Phone',
              'Opener_Side', 'Notes', 'Active'],
    desc: {
      Zone: 'แท็กโซนอาคาร — ใช้ตัดสินว่าห้องไหนเดินถึงกันได้\n' +
            'เช่น PS = ตึกคณะรัฐศาสตร์ฯ · EC = ตึกคณะเศรษฐศาสตร์\n' +
            'เพิ่มคณะอื่นได้ตามต้องการ ไม่ได้จำกัดไว้\n' +
            'ใช้ 2 ที่: การแยกห้องของตอนเดียวกันต้องอยู่โซนเดียวกัน และผู้จ่ายข้อสอบแยกตามโซน',
      Owner_Faculty: 'คณะเจ้าของห้อง เช่น รัฐศาสตร์ฯ / เศรษฐศาสตร์',
      Is_Borrowed: 'TRUE = ยืมจากคณะอื่น → UI ต้องติดป้ายขอบประ + ชื่อคณะ',
      Capacity: 'ความจุปกติ',
      Exam_Capacity: 'ความจุตอนสอบ (นั่งเว้นที่) — ตัวที่ใช้คำนวณจริง',
      Opener_Side: 'ours = คนของเราเปิด / theirs = เจ้าหน้าที่คณะนั้นเปิด',
      Notes: 'ปลั๊ก โปรเจกเตอร์ คืนกุญแจที่ไหน ฯลฯ'
    },
    enums: { Is_Borrowed: ['TRUE', 'FALSE'], Active: ['TRUE', 'FALSE'], Opener_Side: ['ours', 'theirs'] }
  },

  Session_Rooms: {
    note: 'ห้องที่เอาเข้ารอบนี้ — 1 แถว = 1 ห้อง\n' +
          'ชื่อห้องและจำนวนที่นั่งแก้ทับได้เฉพาะรอบนี้ โดยไม่กระทบคลังห้องกลาง',
    headers: ['Session_ID', 'Room_Code', 'Room_Name', 'Building', 'Zone', 'Owner_Faculty', 'Is_Borrowed',
              'Exam_Capacity', 'Borrow_Status', 'Borrow_Ref', 'Is_Temporary', 'Active',
              'Note', 'Updated_By', 'Updated_At'],
    desc: {
      Room_Name: 'แก้ได้ — ถ้าเว้นว่างจะใช้ชื่อจากคลังห้อง',
      Exam_Capacity: 'จำนวนที่นั่งสอบของรอบนี้ แก้ได้ — ถ้าเว้นว่างจะใช้ค่าจากคลังห้อง',
      Is_Temporary: 'TRUE = ห้องชั่วคราวเฉพาะรอบนี้ ไม่เข้าคลังกลาง',
      Active: 'FALSE = เอาออกจากรอบนี้ แต่ยังเก็บแถวไว้'
    },
    enums: {
      Is_Borrowed: ['TRUE', 'FALSE'], Is_Temporary: ['TRUE', 'FALSE'], Active: ['TRUE', 'FALSE'],
      Borrow_Status: ['', 'ขอยืมแล้ว', 'ยืนยันแล้ว', 'ยกเลิก']
    }
  },

  // ── ⭐ ตารางว่างของห้อง ละเอียดครึ่งชั่วโมง ──
  Session_Room_Slots: {
    note: '⭐ ตารางว่างของห้อง 1 แถว = 1 ห้อง × 1 วัน\n' +
          'คอลัมน์ 08:00–18:30 คือช่องเวลาครึ่งชั่วโมง ติ๊ก TRUE = ห้องว่างใช้สอบได้\n' +
          'optimizer จะอ่านตารางนี้เพื่อรู้ว่าแต่ละช่วงมีที่นั่งเท่าไหร่',
    headers: ['Session_ID', 'Room_Code', 'Exam_Date', 'Weekday'].concat(TIME_SLOTS)
             .concat(['Note', 'Updated_By', 'Updated_At']),
    desc: {
      Exam_Date: 'วันสอบ yyyy-MM-dd',
      Weekday: '1=จันทร์ … 7=อาทิตย์',
      Note: 'เช่น "คณะอื่นใช้ช่วงบ่าย" หรือ "ต้องคืนกุญแจ 17:00"'
    }
  },

  // ── เวรและ log ──
  Duties: {
    note: 'สถานะเวร "ปัจจุบัน" — เปลี่ยนได้ตามการแลก ห้ามใช้คำนวณ stack\n\n' +
          '⛔ ห้ามลบแถวในตารางนี้เด็ดขาด\n' +
          'การจัดร่างใหม่จะไม่ลบของเดิม แต่ตีตรา Status = ยกเลิก และชี้ Superseded_By ไปยังเวรใบใหม่\n' +
          'เพราะการยืนยันของคนและคำขอยกเวรอ้างถึง Duty_ID — ถ้าลบทิ้งทุกอย่างพังหมด',
    headers: ['Duty_ID', 'Session_ID', 'Exam_Date', 'Start_Time', 'End_Time', 'Period', 'Weekday',
              'Role', 'Section_Key', 'Room_Code', 'Zone', 'Email', 'Status', 'Source',
              'Draft_Version', 'Superseded_By', 'Cancel_Reason', 'Updated_At'],
    desc: {
      Duty_ID: 'เช่น DTY-1/2569-FINAL-000123 — ไม่เปลี่ยนตลอดอายุเวร แม้จะแลกมือ',
      Weekday: '1=จันทร์ … 7=อาทิตย์ (ใช้ทำ heatmap 7×3)',
      Zone: 'ตึกที่ต้องไปทำเวรใบนี้ เช่น PS = ตึกคณะรัฐศาสตร์ฯ · EC = ตึกคณะเศรษฐศาสตร์\n' +
            'จำเป็นกับเวร "จ่ายข้อสอบ" เป็นพิเศษ เพราะใบนั้นไม่มี Room_Code\n' +
            'ถ้าไม่มีช่องนี้ จะไม่มีใครรู้ว่าคนจ่ายข้อสอบต้องไปส่งที่ตึกไหน',
      Email: 'เจ้าของเวร "ตอนนี้" — เปลี่ยนได้เมื่อแลกสำเร็จ',
      Source: 'draft = มาจากร่าง / swap = ได้จากการแลก / manual = Admin ใส่เอง',
      Draft_Version: 'รอบที่เท่าไหร่ของการจัดร่าง เริ่มที่ 1 — จัดใหม่ทีก็ +1',
      Superseded_By: 'ถ้าถูกแทนที่ด้วยเวรใบใหม่ ใส่ Duty_ID ของใบใหม่ไว้ที่นี่',
      Cancel_Reason: 'เหตุผลที่ถูกยกเลิก เช่น "ตารางสอบเปลี่ยน" หรือ "จัดร่างใหม่"'
    },
    enums: { Period: PERIODS, Role: ROLES, Status: DUTY_STATUS, Source: ['draft', 'swap', 'manual'] }
  },

  Duty_Events: {
    note: 'log แบบ append-only — ห้ามแก้ ห้ามลบแถวเก่า',
    headers: ['Event_ID', 'Duty_ID', 'Action', 'Actor', 'From_Email', 'To_Email',
              'Swap_ID', 'Note', 'Created_At'],
    desc: { Action: 'assign = จ่ายเวรครั้งแรก · reassign = จัดร่างใหม่แล้วเปลี่ยนคน/ห้อง\n' +
                    'confirm = เจ้าตัวยืนยัน · flag = แจ้งติดขัด · reopen = ขอแก้หลังยืนยัน\n' +
                    'lock = ล็อกร่าง · swap_out/swap_in = ยกเวร · supersede = ถูกแทนที่ด้วยใบใหม่\n' +
                    'cancel = ยกเลิก · final = ปิดตาราง' },
    enums: { Action: ['assign', 'reassign', 'confirm', 'flag', 'reopen', 'lock',
                      'swap_out', 'swap_in', 'supersede', 'cancel', 'final'] }
  },

  Swap_Requests: {
    note: 'คำขอยกเวรให้ — ระบบนี้เป็นการยกให้ทางเดียวเท่านั้น ไม่มีการแลก 1:1\n' +
          'Duty_B จึงว่างเสมอ เก็บคอลัมน์ไว้เพื่อไม่ให้ข้อมูลเก่าเลื่อน\n' +
          'Counterpart ว่าง = ประกาศหาคนรับบนกระดาน ใครที่รับได้กดรับก่อนได้ก่อน',
    headers: ['Swap_ID', 'Session_ID', 'Duty_A', 'Duty_B', 'Requester', 'Counterpart',
              'Status', 'Message', 'Counterpart_At', 'Approved_By', 'Approved_At',
              'Reason', 'Created_At', 'By_Admin'],
    desc: {
      Duty_A: 'เวรของผู้ขอ (ที่จะยกให้คนอื่น)',
      Duty_B: '⛔ ไม่ใช้แล้ว — เว้นว่างเสมอ เพราะไม่มีการเอาเวรของอีกฝ่ายกลับมา',
      Counterpart: 'ผู้รับ — เว้นว่าง = ประกาศบนกระดานยังไม่เจาะจงตัวคน',
      Message: 'ข้อความถึงอีกฝ่าย',
      Reason: 'เหตุผลตอนปฏิเสธหรือตอนยกเลิก',
      By_Admin: 'TRUE = ผู้ดูแลเป็นคนย้ายเวรให้ ไม่ใช่เจ้าตัวขอเอง — แสดงป้าย "โดยแอดมิน"'
    },
    enums: { Status: SWAP_STATUS, By_Admin: ['TRUE', 'FALSE'] }
  },

  Swap_Offers: {
    note: 'ผู้อาสารับเวรที่ถูกประกาศไว้ — หนึ่งประกาศมีผู้อาสาได้หลายคน\n' +
          '⭐ เจ้าของเวรเป็นคนเลือกเองว่าจะยกให้ใคร ไม่ใช่ใครกดก่อนได้ก่อน\n' +
          'ระหว่างที่ยังไม่เลือก เวรยังเป็นของเจ้าของเดิมอยู่ทุกประการ',
    headers: ['Offer_ID', 'Swap_ID', 'Session_ID', 'Duty_ID', 'Email',
              'Message', 'Status', 'Created_At', 'Decided_At'],
    desc: {
      Email: 'คนที่อาสาจะรับเวรนี้แทน',
      Status: 'รอเจ้าของเลือก → ได้รับเลือก / ไม่ได้รับเลือก / ถอนตัว',
      Decided_At: 'เวลาที่เจ้าของเวรตัดสินใจ'
    },
    enums: { Status: OFFER_STATUS }
  },

  // ── snapshot 2 ชุด แยกกันเด็ดขาด ──
  Locked_Snapshot: {
    note: '🔒 ตรึงตอนล็อกร่าง — ใช้คำนวณ stack และรายงานรอบที่ 1 เท่านั้น ห้ามแก้ย้อนหลัง',
    headers: ['Session_ID', 'Duty_ID', 'Email', 'Exam_Date', 'Period', 'Weekday',
              'Role', 'Section_Key', 'Room_Code', 'Locked_At'],
    desc: { Email: 'เจ้าของเวร ณ ตอนล็อก — การแลกทีหลังไม่แก้ค่านี้' },
    enums: { Period: PERIODS, Role: ROLES }
  },

  Final_Snapshot: {
    note: '🏁 ตรึงตอนปิดตาราง — ใช้ทำรายงานรอบที่ 2 และประวัติคุมจริง ไม่เกี่ยวกับ stack',
    headers: ['Session_ID', 'Duty_ID', 'Email', 'Exam_Date', 'Period', 'Weekday', 'Role',
              'Section_Key', 'Room_Code', 'Origin', 'Origin_Email', 'Finalized_At'],
    desc: {
      Origin: 'ที่มาของเวรนี้ — ใช้ติดป้ายในรายงานรอบที่ 2',
      Origin_Email: 'ถ้าแลกเข้า/รับแทน = อีเมลเจ้าของเดิม'
    },
    enums: { Period: PERIODS, Role: ROLES, Origin: ['ตามร่าง', 'แลกเข้า', 'แลกออก', 'รับแทน'] }
  },

  Stack_Baseline: {
    note: 'stack ตั้งต้นที่นำเข้าจาก workbook เดิมครั้งเดียว',
    headers: ['Email', 'Weekday', 'Period', 'Role', 'Count', 'Source_File', 'Imported_At'],
    desc: { Weekday: '1=จันทร์ … 7=อาทิตย์' },
    enums: { Period: PERIODS, Role: ROLES }
  },


  // ── ⭐ สิทธิ์ผู้ใช้ระบบ ──
  System_Users: {
    note: '⭐ สิทธิ์ผู้ดูแล — 1 แถว = 1 สิทธิ์ที่ให้ 1 คน\n' +
          'คนหนึ่งมีหลายสิทธิ์ได้ (หลายแถว) เพราะทุกคนเป็นพนักงานหรืออาจารย์อยู่แล้ว\n' +
          'สิทธิ์ผู้ดูแลเป็นของที่ "เพิ่มให้" ทีหลัง ไม่ใช่ประเภทของคน\n' +
          'ประเภทของคน (พนักงาน/อาจารย์) อยู่ที่ Contacts.Type',
    headers: ['Email', 'Role', 'Active', 'Note', 'Added_By', 'Added_At'],
    desc: {
      Role: 'Admin = จัดตาราง ล็อกร่าง อนุมัติแลก ดูแทนคนอื่น (ได้สิทธิ์ของทุกส่วนโดยอัตโนมัติ)\n' +
            'RoomAdmin = ดูแลคลังห้อง ห้องของรอบ และตารางว่างของห้อง\n' +
            'ETLAdmin = ดึงข้อมูลจากระบบต้นทางและล็อก batch\n' +
            'Approver = อนุมัติคำขอยกเวรอย่างเดียว',
      Note: 'เช่น "งานบริการการศึกษา" หรือเหตุผลที่ให้สิทธิ์'
    },
    enums: { Role: ['Admin', 'RoomAdmin', 'ETLAdmin', 'Approver'], Active: ['TRUE', 'FALSE'] }
  },

  // ── ⭐ log การดูแทน (โปร่งใส ตรวจสอบย้อนหลังได้) ──
  Admin_Audit: {
    note: '⭐ บันทึกทุกครั้งที่ Admin เข้าดูมุมมองของคนอื่น และทุกครั้งที่พยายามทำแอคชันแทน\n' +
          'การดูแทนเป็นแบบอ่านอย่างเดียวเสมอ — แอคชันจริงต้องมาจากเจ้าตัวเท่านั้น',
    headers: ['Audit_ID', 'Actor_Email', 'Action', 'Target_Email', 'View_ID', 'Detail', 'Created_At'],
    desc: {
      Actor_Email: 'Admin ที่เป็นคนกด',
      Action: 'VIEW_AS_START = เริ่มดูแทน / VIEW_AS_END = ออกจากโหมด / BLOCKED_WRITE = พยายามทำแอคชันแทนแล้วถูกปฏิเสธ',
      Target_Email: 'คนที่ถูกดูแทน',
      View_ID: 'อยู่หน้าไหนตอนนั้น'
    },
    enums: { Action: ['VIEW_AS_START', 'VIEW_AS_END', 'BLOCKED_WRITE'] }
  },


  // ── ⭐ ผลการจัดห้อง (เฟส optimize) ──
  Room_Assignments: {
    note: '⭐ ผลการจัดห้องของแต่ละตอน — 1 แถว = 1 ตอน × 1 ห้อง\n' +
          'ตอนที่แยกหลายห้องจะมีหลายแถว เรียงตาม Seq\n' +
          'อาจารย์เจ้าของวิชาอยู่ได้ห้องเดียว คือห้องที่มีนักศึกษามากที่สุด',
    headers: ['Session_ID', 'Section_Key', 'Course_Code', 'Sec', 'Lab', 'Room_Code', 'Zone',
              'Seq', 'Exam_Date', 'Start_Time', 'End_Time', 'Students_Count',
              'Student_ID_From', 'Student_ID_To', 'Has_Faculty', 'Staff_Needed',
              'Created_By', 'Created_At'],
    desc: {
      Seq: 'ลำดับห้องของตอนนี้ 1, 2, 3 … เรียงตามรหัสนักศึกษาจากน้อยไปมาก',
      Student_ID_From: 'รหัสนักศึกษาคนแรกในห้องนี้ — ใช้ติดป้ายหน้าห้อง',
      Has_Faculty: 'TRUE = ห้องนี้มีอาจารย์เจ้าของวิชาคุม (ห้องที่นักศึกษาเยอะที่สุด)',
      Staff_Needed: 'พนักงานที่ต้องส่งมาเพิ่ม หลังหักอาจารย์และผู้จ่ายข้อสอบแล้ว'
    },
    enums: { Has_Faculty: ['TRUE', 'FALSE'] }
  },

  // ── ⭐ ผังที่นั่งรายคน — ส่งต่อให้ระบบอื่นใช้ ──
  Seat_Assignments: {
    note: '⭐ นักศึกษาคนไหนนั่งห้องไหน — เก็บรายคนเพราะจะส่งต่อให้อีกระบบใช้\n' +
          'เรียงตามรหัสนักศึกษาจากน้อยไปมากภายในตอนเดียวกัน',
    headers: ['Session_ID', 'Section_Key', 'Course_Code', 'Sec', 'Room_Code', 'Seat_Seq',
              'Student_ID', 'Name', 'SName', 'Exam_Date', 'Start_Time', 'Created_At'],
    desc: { Seat_Seq: 'ลำดับที่นั่งในห้องนั้น เริ่มที่ 1' }
  },

  // ── ⭐ ผู้เปิดห้อง — อยู่นอกขอบเขต optimizer ──
  Room_Openers: {
    note: '⭐ ผู้เปิด-ปิดห้องรายวัน สลับกัน 2 คน\n' +
          'ไม่ได้อยู่ในขอบเขต optimizer — Admin กำหนดเอง ระบบเสนอรอบสลับให้แล้วแก้ได้\n\n' +
          '⚠️ วิธีนับ ≠ เวลาทำงานจริง\n' +
          '  นับ stack: 1 วัน = 1 งาน ลงที่ "ช่วงแรก" ของวันนั้น — เป็นกติกาการนับเท่านั้น\n' +
          '  ทำงานจริง: เขาเปิดห้องให้ทุกช่วงของวันนั้น จึงประจำอยู่ที่ตึกของเราทั้งวัน\n' +
          '  ดังนั้นห้ามจ่ายเวรที่ "ตึกคณะอื่น" ให้เขาในวันเดียวกัน แม้เวลาจะไม่ทับกับช่วงแรกก็ตาม\n' +
          '  (เคยพลาดมาแล้ว: เปิดตึกเราเช้า แล้วถูกส่งไปคุมที่คณะอื่นตอนบ่าย\n' +
          '   ช่วงบ่ายจึงไม่มีคนเปิดห้องให้ตึกเรา และไม่มี error อะไรขึ้นเลย)',
    headers: ['Session_ID', 'Exam_Date', 'Weekday', 'Email', 'Zone', 'Note',
              'Assigned_By', 'Assigned_At'],
    desc: { Zone: 'ถ้าแยกคนเปิดตามโซนอาคาร ให้ระบุ — เว้นว่าง = ดูแลทุกโซน' }
  },

  // ── ⭐ บันทึกตอนที่ถูกรวมเพราะอาจารย์คนเดียวกัน — ใช้ตอนออกรายงาน/ดาวน์โหลด ──
  Section_Merges: {
    note: '⭐ ตอนที่ mergeFacultySections_() รวมเข้าด้วยกัน (อาจารย์คนเดียวสอบพร้อมกันหลายตอน)\n' +
          'เก็บไว้เฉพาะให้แยกกลับเป็นรายวิชาได้ตอนออกรายงาน/ดาวน์โหลดร่างตาราง\n' +
          'ไม่ใช้คำนวณเวรใด ๆ — Duties/Room_Assignments ยังคงอ้าง Merged_Key (คั่นด้วย +) เหมือนเดิม',
    headers: ['Session_ID', 'Merged_Key', 'Sub_Key', 'Sub_Course', 'Sub_Sec', 'Sub_Title',
              'Sub_Students', 'Draft_Version', 'Created_At'],
    desc: {
      Merged_Key: 'Section_Key แบบรวม (คั่นด้วย +) ตามที่ปรากฏจริงใน Room_Assignments/Duties',
      Sub_Key: 'Section_Key ดั้งเดิมของตอนย่อยก่อนถูกรวม',
      Sub_Students: 'จำนวนนักศึกษาของตอนย่อยนี้เพียงตอนเดียว (ไม่ใช่รวมทั้งกลุ่ม)'
    }
  },

  // ── ⭐ ทะเบียนปัญหากลาง — ทุกส่วนของระบบพูดภาษาเดียวกัน ──
  System_Issues: {
    note: '⭐ ทุกความเสี่ยง/ปัญหาของทุกขั้นตอน ลงที่ตารางเดียวนี้\n' +
          'ไม่ว่าจะเป็น ETL ห้องไม่พอ คนไม่พอ นักศึกษาชนเวลา หรือวันลาชนกัน\n' +
          'ใช้รหัสและระดับเดียวกันทั้งระบบ เพื่อให้หน้าจอทุกหน้าแสดงผลแบบเดียวกัน\n\n' +
          'ระดับ: BLOCK = ไปต่อไม่ได้ · WARN = ไปต่อได้แต่ต้องรู้ · INFO = บอกให้ทราบ',
    headers: ['Issue_ID', 'Session_ID', 'Stage', 'Severity', 'Code', 'Title', 'Detail',
              'Entity_Type', 'Entity_Key', 'Suggested_Action', 'Status',
              'Detected_At', 'Resolved_By', 'Resolved_At', 'Resolve_Note'],
    desc: {
      Stage: 'etl / rooms / people / optimize / confirm / lock / swap / final',
      Code: 'รหัสมาตรฐาน ดูรายการทั้งหมดใน Issues.js',
      Entity_Type: 'สิ่งที่มีปัญหา: slot / section / room / person / duty / student',
      Entity_Key: 'คีย์ของสิ่งนั้น เช่น 2026-11-01|15:30 หรือ 127101-001',
      Suggested_Action: 'ทางออกที่ระบบแนะนำ เขียนเป็นภาษาคน',
      Status: 'open = ยังค้าง · acknowledged = รับทราบแล้วยอมให้ผ่าน · resolved = แก้แล้ว · ignored = ไม่สนใจ'
    },
    enums: {
      Severity: ['BLOCK', 'WARN', 'INFO'],
      Stage: ['etl', 'rooms', 'people', 'optimize', 'confirm', 'lock', 'swap', 'final'],
      Entity_Type: ['slot', 'section', 'room', 'person', 'duty', 'student', 'session'],
      Status: ['open', 'acknowledged', 'resolved', 'ignored']
    }
  },

  // ── ⭐ เพิ่มใหม่ (รองรับหัวข้อ 5.0 ทัวร์แนะนำ) ──
  Tour_Seen: {
    note: '⭐ เพิ่มใหม่ — จำว่าใครดูทัวร์แนะนำหน้าไหนไปแล้ว (เก็บที่ชีต ไม่ใช่ localStorage เพราะผู้ใช้สลับเครื่อง)',
    headers: ['Email', 'View_ID', 'Version', 'Seen_At', 'Skipped'],
    desc: {
      View_ID: 'ชื่อ view ใน SPA เช่น my_duties, swap, session_board',
      Version: 'bump เลขนี้เมื่อแก้ UI หน้านั้นครั้งใหญ่ ทัวร์จะเด้งใหม่รอบเดียว',
      Skipped: 'TRUE = ผู้ใช้กดข้าม (ไม่ได้ดูจนจบ)'
    },
    enums: { Skipped: ['TRUE', 'FALSE'] }
  }
};

/**
 * โควตาผู้คุมสอบต่อห้อง — มาตรฐานที่ยืนยันแล้วจาก EMS v17
 * นับจาก "จำนวนนักศึกษาในห้องนั้น" และเป็นยอด "ผู้คุมรวม" ที่ต้องมี
 * แล้วค่อยหักอาจารย์เจ้าของวิชาและผู้จ่ายข้อสอบที่ช่วยคุมออก
 *   staff_needed = max(0, quota − n_teachers − n_dist_helping)
 */
const STAFF_QUOTA = [
  { upTo: 10,       quota: 1 },
  { upTo: 70,       quota: 2 },
  { upTo: 150,      quota: 3 },
  { upTo: Infinity, quota: 4 }
];
function quotaFor_(students) {
  const n = Number(students || 0);
  for (let i = 0; i < STAFF_QUOTA.length; i++) if (n <= STAFF_QUOTA[i].upTo) return STAFF_QUOTA[i].quota;
  return 4;
}

const HEADER_BG = '#1e3a5f';   // faculty navy
const HEADER_FG = '#ffffff';
const PROP_SS_ID = 'DB_SPREADSHEET_ID';
const DB_FILE_NAME = 'exchangeExam — ฐานข้อมูล';
const DB_OLD_NAMES = ['e-EXAM แลกเวรสอบ — ฐานข้อมูล'];

/** หา spreadsheet ที่ใช้เป็นฐานข้อมูล — bound → property → สร้างใหม่ */
function getDb_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;

  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(PROP_SS_ID);
  if (id) return SpreadsheetApp.openById(id);

  const ss = SpreadsheetApp.create(DB_FILE_NAME);
  props.setProperty(PROP_SS_ID, ss.getId());
  Logger.log('สร้าง spreadsheet ใหม่: ' + ss.getUrl());
  return ss;
}

/**
 * สร้างชีตทั้งหมดตาม SCHEMA — รันซ้ำได้ ไม่ทับข้อมูลเดิม
 * ชีตที่มีอยู่แล้วจะถูกเติมเฉพาะคอลัมน์ที่ขาด (ต่อท้าย ไม่สลับตำแหน่ง)
 */
function setupSheets() {
  const ss = getDb_();
  const report = [];

  Object.keys(SCHEMA).forEach(function (name) {
    const def = SCHEMA[name];
    let sh = ss.getSheetByName(name);

    if (!sh) {
      sh = ss.insertSheet(name);
      writeHeaders_(sh, def);
      report.push('สร้างใหม่: ' + name + ' (' + def.headers.length + ' คอลัมน์)');
      return;
    }

    const existing = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1))
                       .getValues()[0].map(String);
    const missing = def.headers.filter(function (h) { return existing.indexOf(h) === -1; });
    if (missing.length) {
      sh.getRange(1, existing.length + 1, 1, missing.length).setValues([missing]);
      report.push('เติมคอลัมน์ที่ขาดใน ' + name + ': ' + missing.join(', '));
    } else {
      report.push('ครบแล้ว: ' + name);
    }
    styleHeaders_(sh, def);
  });

  // เปลี่ยนชื่อไฟล์ที่ระบบเคยสร้างไว้ด้วยชื่อเก่า ให้ตรงกับชื่อระบบจริง
  if (DB_OLD_NAMES.indexOf(ss.getName()) !== -1) {
    ss.rename(DB_FILE_NAME);
    report.push('เปลี่ยนชื่อไฟล์ฐานข้อมูลเป็น "' + DB_FILE_NAME + '"');
  }

  // คนที่รัน setup ครั้งแรกคือ Admin คนแรก ไม่งั้นจะไม่มีใครเข้าระบบได้เลย
  const su = ss.getSheetByName('System_Users');
  if (su && su.getLastRow() < 2) {
    const me = (Session.getActiveUser().getEmail() || '').toLowerCase();
    if (me) {
      su.appendRow([me, 'Admin', 'TRUE', 'ผู้ติดตั้งระบบ', 'setupSheets', 
        Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss')]);
      report.push('ตั้ง ' + me + ' เป็น Admin คนแรก');
    }
  }

  const blank = ss.getSheetByName('Sheet1') || ss.getSheetByName('ชีต1');
  if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);

  const msg = report.join('\n') + '\n\nไฟล์: ' + ss.getUrl();
  Logger.log(msg);
  return msg;
}

function writeHeaders_(sh, def) {
  sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
  styleHeaders_(sh, def);
}

function styleHeaders_(sh, def) {
  const n = def.headers.length;
  const head = sh.getRange(1, 1, 1, n);
  head.setBackground(HEADER_BG).setFontColor(HEADER_FG).setFontWeight('bold')
      .setVerticalAlignment('middle').setWrap(true);
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 34);

  // คำอธิบายรายคอลัมน์ฝังเป็น note บนหัวตาราง
  if (def.desc) {
    def.headers.forEach(function (h, i) {
      if (def.desc[h]) sh.getRange(1, i + 1).setNote(def.desc[h]);
    });
  }
  if (def.note) sh.getRange(1, 1).setNote(def.note + '\n\n' + (def.desc && def.desc[def.headers[0]] || ''));

  // data validation จาก enums
  if (def.enums) {
    const maxRows = Math.max(sh.getMaxRows() - 1, 1);
    Object.keys(def.enums).forEach(function (col) {
      const idx = def.headers.indexOf(col);
      if (idx === -1) return;
      const rule = SpreadsheetApp.newDataValidation()
        .requireValueInList(def.enums[col], true).setAllowInvalid(true).build();
      sh.getRange(2, idx + 1, maxRows, 1).setDataValidation(rule);
    });
  }
  sh.autoResizeColumns(1, n);
}

/** ตรวจว่าชีตครบและคอลัมน์ตรงสเปกไหม โดยไม่แก้อะไร */
function verifySchema() {
  const ss = getDb_();
  const problems = [];
  Object.keys(SCHEMA).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh) { problems.push('❌ ไม่มีชีต ' + name); return; }
    const existing = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
    SCHEMA[name].headers.forEach(function (h) {
      if (existing.indexOf(h) === -1) problems.push('⚠️ ' + name + ' ขาดคอลัมน์ ' + h);
    });
  });
  const msg = problems.length ? problems.join('\n') : '✅ ครบทุกชีตทุกคอลัมน์';
  Logger.log(msg);
  return msg;
}
