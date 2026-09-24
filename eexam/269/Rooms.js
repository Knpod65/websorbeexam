/**
 * Rooms.js — คลังห้อง · ห้องของรอบ · ตารางว่างละเอียดครึ่งชั่วโมง
 *
 * ทั้งหมดนี้อยู่ใน "ด่านแรก" ก่อนเข้าขั้น optimize
 * เพราะ optimizer ต้องรู้ว่าแต่ละช่วงเวลามีห้องไหนว่าง และรวมแล้วกี่ที่นั่ง
 *
 * โครง 3 ชั้น
 *   Rooms              คลังกลาง ใช้ได้ทุกรอบ — ลบไม่ได้ถ้าเคยใช้ ให้ปิดใช้งานแทน
 *   Session_Rooms      ห้องที่เอาเข้ารอบนี้ — ชื่อและจำนวนที่นั่งแก้ทับได้เฉพาะรอบ
 *   Session_Room_Slots ตารางว่าง 1 แถว = 1 ห้อง × 1 วัน มี 22 ช่องครึ่งชั่วโมง
 */

/** วันสอบของรอบนี้ — เอาจากผล ETL ถ้ามี ไม่งั้นใช้ช่วงวันที่ใน Sessions */
function examDatesOf_(session) {
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);
  const seen = {};
  readSheet_(dst, 'ETL_Slots').forEach(function (r) {
    if (String(r.Session_ID).trim() === session) {
      const d = ymd_(r.Exam_Date);
      if (d) seen[d] = true;
    }
  });
  let dates = Object.keys(seen).sort();
  if (!dates.length) {
    const s = readSheet_(getDb_(), 'Sessions').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    })[0];
    if (s && s.Exam_Start && s.Exam_End) dates = examDates_(ymd_(s.Exam_Start), ymd_(s.Exam_End));
  }
  return dates;
}

function weekdayOfIso_(iso) {
  const d = new Date(iso + 'T00:00:00+07:00');
  return d.getDay() === 0 ? 7 : d.getDay();
}

/** ห้องของรอบนี้ รวมค่าที่แก้ทับแล้ว */
function sessionRooms_(session) {
  const db = getDb_();
  const cat = {};
  readSheet_(db, 'Rooms').forEach(function (r) { cat[String(r.Room_Code).trim()] = r; });

  return readSheet_(db, 'Session_Rooms')
    .filter(function (r) {
      return String(r.Session_ID).trim() === session &&
             String(r.Active).toUpperCase() !== 'FALSE';
    })
    .map(function (r) {
      const code = String(r.Room_Code).trim();
      const base = cat[code] || {};
      return {
        code: code,
        name: String(r.Room_Name || base.Room_Name || code),
        building: String(r.Building || base.Building || ''),
        owner: String(r.Owner_Faculty || base.Owner_Faculty || ''),
        borrowed: String(r.Is_Borrowed || base.Is_Borrowed || '').toUpperCase() === 'TRUE',
        capacity: Number(r.Exam_Capacity || base.Exam_Capacity || 0),
        baseCapacity: Number(base.Exam_Capacity || 0),
        borrowStatus: String(r.Borrow_Status || ''),
        temporary: String(r.Is_Temporary).toUpperCase() === 'TRUE',
        note: String(r.Note || '')
      };
    });
}

/**
 * สร้างแถวตารางว่างให้ครบทุกห้อง × ทุกวันสอบ
 * ค่าเริ่มต้น: ว่างทุกช่อง 08:00–18:30 แล้วค่อยมาติ๊กปิดเฉพาะช่วงที่ติดจริง
 * รันซ้ำได้ ไม่ทับแถวที่มีอยู่แล้ว
 */
function buildRoomSlots(sessionId) {
  const session = sessionId || DEFAULT_SESSION;
  const db = getDb_();
  const sh = db.getSheetByName('Session_Room_Slots');
  if (!sh) throw new Error('ยังไม่มีชีต Session_Room_Slots — รัน setupSheets() ก่อน');

  const rooms = sessionRooms_(session);
  if (!rooms.length) throw new Error('ยังไม่มีห้องในรอบ ' + session + ' — เพิ่มห้องเข้ารอบก่อน');
  const dates = examDatesOf_(session);
  if (!dates.length) throw new Error('ยังไม่รู้ว่ารอบนี้สอบวันไหนบ้าง — ดึง ETL หรือกรอก Exam_Start/Exam_End ใน Sessions ก่อน');

  const have = {};
  readSheet_(db, 'Session_Room_Slots').forEach(function (r) {
    if (String(r.Session_ID).trim() === session) {
      have[String(r.Room_Code).trim() + '|' + ymd_(r.Exam_Date)] = true;
    }
  });

  const who = me_() || 'script';
  const stamp = now_();
  const add = [];
  rooms.forEach(function (rm) {
    dates.forEach(function (d) {
      if (have[rm.code + '|' + d]) return;
      const row = [session, rm.code, d, weekdayOfIso_(d)];
      TIME_SLOTS.forEach(function () { row.push('TRUE'); });   // เริ่มต้นว่างทุกช่อง
      row.push('', who, stamp);
      add.push(row);
    });
  });

  if (add.length) {
    sh.getRange(sh.getLastRow() + 1, 1, add.length, add[0].length).setValues(add);
    // ให้รหัสห้องกับวันที่เป็นข้อความ ไม่ให้ Sheets แปลง
    sh.getRange(2, 2, sh.getMaxRows() - 1, 2).setNumberFormat('@');
  }
  const msg = '✅ สร้างตารางว่างแล้ว ' + add.length + ' แถว (' + rooms.length + ' ห้อง × ' +
    dates.length + ' วัน × ' + TIME_SLOTS.length + ' ช่วง)\n' +
    'ตั้งค่าเริ่มต้นเป็น "ว่างทุกช่อง" — ติ๊กปิดเฉพาะช่วงที่ห้องไม่ว่างจริง' +
    (add.length < rooms.length * dates.length ? '\nแถวที่มีอยู่แล้วไม่ถูกแตะ' : '');
  Logger.log(msg);
  return msg;
}

/** อ่านตารางว่างเป็น bitstring 22 ตัว เพื่อให้ส่งข้าม google.script.run ได้เบา */
function roomSlotMap_(session) {
  const map = {};
  readSheet_(getDb_(), 'Session_Room_Slots').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    let bits = '';
    TIME_SLOTS.forEach(function (t) {
      bits += String(r[t]).toUpperCase() === 'TRUE' ? '1' : '0';
    });
    map[String(r.Room_Code).trim() + '|' + ymd_(r.Exam_Date)] = {
      bits: bits, note: String(r.Note || '')
    };
  });
  return map;
}

/* ══════════ endpoints ══════════ */

function apiGetRooms(viewAs, sessionId) {
  return guardCap_('rooms', function () {
    const session = sessionId || DEFAULT_SESSION;
    const db = getDb_();

    const inSession = {};
    readSheet_(db, 'Session_Rooms').forEach(function (r) {
      if (String(r.Session_ID).trim() === session &&
          String(r.Active).toUpperCase() !== 'FALSE') {
        inSession[String(r.Room_Code).trim()] = true;
      }
    });

    return {
      session: session,
      slots: TIME_SLOTS,
      slotPeriods: TIME_SLOTS.map(slotPeriod_),
      dates: examDatesOf_(session).map(function (d) {
        return { date: d, weekday: weekdayOfIso_(d) };
      }),
      catalog: readSheet_(db, 'Rooms').map(function (r) {
        const code = String(r.Room_Code).trim();
        return {
          code: code, name: String(r.Room_Name || ''), building: String(r.Building || ''),
          floor: String(r.Floor || ''), owner: String(r.Owner_Faculty || ''),
          borrowed: String(r.Is_Borrowed).toUpperCase() === 'TRUE',
          capacity: Number(r.Capacity || 0), examCapacity: Number(r.Exam_Capacity || 0),
          active: String(r.Active).toUpperCase() !== 'FALSE',
          inSession: !!inSession[code]
        };
      }),
      rooms: sessionRooms_(session),
      slotMap: roomSlotMap_(session),
      windows: readSheet_(ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE), 'ETL_Slots')
        .filter(function (r) { return String(r.Session_ID).trim() === session; })
        .map(function (r) {
          return { date: ymd_(r.Exam_Date), start: hm_(r.Start_Time), end: hm_(r.End_Time),
                   period: String(r.Period || ''), students: Number(r.Students_Total || 0) };
        })
        .filter(function (w) { return w.date && w.start && w.end; })
    };
  });
}

/** เพิ่ม/แก้ห้องในคลังกลาง */
function apiSaveRoom(viewAs, room) {
  return guardCap_('rooms', function () {
    assertCanRooms_(viewAs, 'saveRoom ' + (room && room.code));
    const db = getDb_();
    const sh = db.getSheetByName('Rooms');
    const code = clean_(room.code, 40);
    if (!code) throw new Error('ต้องมีรหัสห้อง');
    if (!/^[A-Za-z0-9ก-๙ .\-_]+$/.test(code)) throw new Error('รหัสห้องมีอักขระที่ใช้ไม่ได้');
    const cap = Number(room.capacity || 0), exam = Number(room.examCapacity || 0);
    if (!(cap >= 0 && cap <= 5000) || !(exam >= 0 && exam <= 5000)) {
      throw new Error('จำนวนที่นั่งต้องเป็นตัวเลข 0–5000');
    }
    if (exam > cap && cap > 0) throw new Error('ที่นั่งสอบมากกว่าความจุปกติไม่ได้');

    const v = sh.getDataRange().getValues();
    const h = v[0].map(String);
    const put = function (rowIdx) {
      const set = function (col, val) {
        const i = h.indexOf(col);
        if (i !== -1) sh.getRange(rowIdx, i + 1).setValue(val);
      };
      set('Room_Code', code); set('Room_Name', String(room.name || ''));
      set('Building', String(room.building || '')); set('Floor', String(room.floor || ''));
      set('Owner_Faculty', String(room.owner || ''));
      set('Is_Borrowed', room.borrowed ? 'TRUE' : 'FALSE');
      set('Capacity', Number(room.capacity || 0));
      set('Exam_Capacity', Number(room.examCapacity || 0));
      set('Active', room.active === false ? 'FALSE' : 'TRUE');
    };

    for (let i = 1; i < v.length; i++) {
      if (String(v[i][h.indexOf('Room_Code')]).trim() === code) { put(i + 1); return 'แก้ไขห้อง ' + code + ' แล้ว'; }
    }
    sh.appendRow([code, room.name || '', room.building || '', room.floor || '',
      room.owner || '', room.borrowed ? 'TRUE' : 'FALSE',
      Number(room.capacity || 0), Number(room.examCapacity || 0),
      '', '', 'ours', '', 'TRUE']);
    sh.getRange(2, 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
    return 'เพิ่มห้อง ' + code + ' เข้าคลังแล้ว';
  });
}

/** เอาห้องเข้า/ออกจากรอบนี้ */
function apiToggleSessionRoom(viewAs, sessionId, roomCode, include) {
  return guardCap_('rooms', function () {
    assertCanRooms_(viewAs, 'toggleSessionRoom ' + roomCode);
    const session = sessionId || DEFAULT_SESSION;
    const db = getDb_();
    const sh = db.getSheetByName('Session_Rooms');
    const code = String(roomCode).trim();
    const v = sh.getDataRange().getValues();
    const h = v[0].map(String);
    const iS = h.indexOf('Session_ID'), iR = h.indexOf('Room_Code'), iA = h.indexOf('Active');

    for (let i = 1; i < v.length; i++) {
      if (String(v[i][iS]).trim() === session && String(v[i][iR]).trim() === code) {
        sh.getRange(i + 1, iA + 1).setValue(include ? 'TRUE' : 'FALSE');
        return include ? 'เอา ' + code + ' เข้ารอบแล้ว' : 'นำ ' + code + ' ออกจากรอบแล้ว';
      }
    }
    if (!include) return 'ห้องนี้ไม่ได้อยู่ในรอบอยู่แล้ว';

    const base = readSheet_(db, 'Rooms').filter(function (r) {
      return String(r.Room_Code).trim() === code;
    })[0];
    if (!base) throw new Error('ไม่พบห้อง ' + code + ' ในคลัง');
    sh.appendRow([session, code, String(base.Room_Name || ''), String(base.Building || ''),
      String(base.Owner_Faculty || ''), String(base.Is_Borrowed || 'FALSE'),
      Number(base.Exam_Capacity || 0), '', '', 'FALSE', 'TRUE', '', me_(), now_()]);
    sh.getRange(2, 2, sh.getMaxRows() - 1, 1).setNumberFormat('@');
    return 'เอา ' + code + ' เข้ารอบแล้ว';
  });
}

/** แก้ชื่อห้อง / จำนวนที่นั่ง เฉพาะรอบนี้ */
function apiUpdateSessionRoom(viewAs, sessionId, roomCode, patch) {
  return guardCap_('rooms', function () {
    assertCanRooms_(viewAs, 'updateSessionRoom ' + roomCode);
    const session = sessionId || DEFAULT_SESSION;
    const sh = getDb_().getSheetByName('Session_Rooms');
    const code = String(roomCode).trim();
    const v = sh.getDataRange().getValues();
    const h = v[0].map(String);
    const iS = h.indexOf('Session_ID'), iR = h.indexOf('Room_Code');

    for (let i = 1; i < v.length; i++) {
      if (String(v[i][iS]).trim() !== session || String(v[i][iR]).trim() !== code) continue;
      const set = function (col, val) {
        const j = h.indexOf(col);
        if (j !== -1 && val !== undefined && val !== null) sh.getRange(i + 1, j + 1).setValue(val);
      };
      if (patch.name !== undefined) set('Room_Name', String(patch.name));
      if (patch.capacity !== undefined) {
        const cap = Number(patch.capacity);
        if (!(cap >= 0)) throw new Error('จำนวนที่นั่งต้องเป็นตัวเลข');
        set('Exam_Capacity', cap);
      }
      if (patch.borrowStatus !== undefined) set('Borrow_Status', String(patch.borrowStatus));
      if (patch.note !== undefined) set('Note', String(patch.note));
      set('Updated_By', me_()); set('Updated_At', now_());
      return 'บันทึกแล้ว';
    }
    throw new Error('ไม่พบห้อง ' + code + ' ในรอบนี้');
  });
}

/**
 * ติ๊กช่องว่างของห้อง
 * slots = array ของเวลา เช่น ['09:00','09:30'] — ส่งทีเดียวหลายช่องได้เพื่อลดรอบการเรียก
 */
function apiSetRoomSlots(viewAs, sessionId, roomCode, date, slots, value) {
  return guardCap_('rooms', function () {
    assertCanRooms_(viewAs, 'setRoomSlots ' + roomCode + ' ' + date);
    const session = sessionId || DEFAULT_SESSION;
    const sh = getDb_().getSheetByName('Session_Room_Slots');
    const code = String(roomCode).trim(), d = ymd_(date);
    const v = sh.getDataRange().getValues();
    const h = v[0].map(String);
    const iS = h.indexOf('Session_ID'), iR = h.indexOf('Room_Code'), iD = h.indexOf('Exam_Date');

    for (let i = 1; i < v.length; i++) {
      if (String(v[i][iS]).trim() !== session) continue;
      if (String(v[i][iR]).trim() !== code || ymd_(v[i][iD]) !== d) continue;
      slots.forEach(function (t) {
        const j = h.indexOf(t);
        if (j !== -1) sh.getRange(i + 1, j + 1).setValue(value ? 'TRUE' : 'FALSE');
      });
      const ub = h.indexOf('Updated_By'), ua = h.indexOf('Updated_At');
      if (ub !== -1) sh.getRange(i + 1, ub + 1).setValue(me_());
      if (ua !== -1) sh.getRange(i + 1, ua + 1).setValue(now_());
      return 'อัปเดต ' + slots.length + ' ช่วง';
    }
    throw new Error('ไม่พบแถวของ ' + code + ' วันที่ ' + d + ' — กด "สร้างตารางว่าง" ก่อน');
  });
}

function apiBuildRoomSlots(viewAs, sessionId) {
  return guardCap_('rooms', function () {
    assertCanRooms_(viewAs, 'buildRoomSlots');
    return buildRoomSlots(sessionId);
  });
}

/** ช่องครึ่งชั่วโมงที่ครอบคลุมช่วง [start, end) — ใช้เช็คว่าห้องว่างตลอดการสอบไหม */
function slotsCovering_(start, end) {
  if (!start || !end) return [];
  const idx = [];
  for (let i = 0; i < TIME_SLOTS.length; i++) {
    const t = TIME_SLOTS[i];
    if (t >= start && t < end) idx.push(i);
  }
  return idx;
}

/**
 * ที่นั่งที่ใช้ได้จริงต่อ "ช่วงสอบจริง" ที่อาจารย์แจ้งมา
 * ห้องจะนับก็ต่อเมื่อว่างครบทุกช่องครึ่งชั่วโมงตั้งแต่เวลาเริ่มถึงเวลาจบ
 * ไม่ยึดกรอบ P1/P2/P3 เพราะเวลาสอบจริงอาจไม่ตรงกรอบ
 */
function apiGetCapacityByWindow(viewAs, sessionId) {
  return guardCap_('rooms', function () {
    const session = sessionId || DEFAULT_SESSION;
    const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);

    const rooms = {};
    sessionRooms_(session).forEach(function (r) { rooms[r.code] = r; });
    const map = roomSlotMap_(session);

    // ช่วงสอบจริงทั้งหมดของรอบนี้
    const windows = readSheet_(dst, 'ETL_Slots')
      .filter(function (r) { return String(r.Session_ID).trim() === session; })
      .map(function (r) {
        return { date: ymd_(r.Exam_Date), start: hm_(r.Start_Time), end: hm_(r.End_Time),
                 period: String(r.Period || '') };
      })
      .filter(function (w) { return w.date && w.start && w.end; });

    return windows.map(function (w) {
      const idx = slotsCovering_(w.start, w.end);
      let seats = 0, nRooms = 0, partial = 0;
      Object.keys(rooms).forEach(function (code) {
        const cell = map[code + '|' + w.date];
        if (!cell) return;
        const full = idx.length && idx.every(function (i) { return cell.bits.charAt(i) === '1'; });
        const some = idx.some(function (i) { return cell.bits.charAt(i) === '1'; });
        if (full) { seats += rooms[code].capacity; nRooms++; }
        else if (some) partial++;
      });
      return { date: w.date, start: w.start, end: w.end, period: w.period,
               seats: seats, rooms: nRooms, partialRooms: partial };
    });
  });
}

/** เก็บชื่อเดิมไว้ให้โค้ดที่เรียกอยู่ยังใช้ได้ */
function apiGetCapacityByPeriod(viewAs, sessionId) {
  return apiGetCapacityByWindow(viewAs, sessionId);
}


/* ══════════════════════════════════════════════════════════════
   คลังห้องตั้งต้น — จาก "จำนวนที่นั่งเรียนและสอบ (สิงหาคม 66)"
   ──────────────────────────────────────────────────────────────
   ที่นั่งสอบ = ครึ่งหนึ่งของที่นั่งปกติทุกห้อง (นั่งเว้นที่)
   ห้องของคณะเศรษฐศาสตร์ไม่ใส่ เพราะไม่ใช่ห้องหลัก ยืมเป็นครั้งคราวเท่านั้น
   ถ้าต้องยืมค่อยเพิ่มเป็นห้องชั่วคราวเฉพาะรอบ
   ══════════════════════════════════════════════════════════════ */

const ROOM_SEED = [
  // code,      ชื่อ,            อาคาร,           ชั้น, โซน, ปกติ, สอบ, หมายเหตุ
  ['PSB1101', 'PSB 1101',        'อาคารรัฐศาสตร์', '1', 'PS', 250, 150, 'เก้าอี้เลคเชอร์'],
  ['PSB1201', 'PSB 1201',        'อาคารรัฐศาสตร์', '2', 'PS', 100,  50, 'เก้าอี้เลคเชอร์'],
  ['PSB1204', 'PSB 1204',        'อาคารรัฐศาสตร์', '2', 'PS',  80,  40, 'เก้าอี้เลคเชอร์'],
  ['PSB1205', 'PSB 1205',        'อาคารรัฐศาสตร์', '2', 'PS',  88,  44, 'โต๊ะ-เก้าอี้'],
  ['PSB1206', 'PSB 1206',        'อาคารรัฐศาสตร์', '2', 'PS',  88,  44, 'โต๊ะ-เก้าอี้'],
  ['PSB1207', 'PSB 1207',        'อาคารรัฐศาสตร์', '2', 'PS',  50,  25, 'เก้าอี้เลคเชอร์'],
  ['PSB1208', 'PSB 1208',        'อาคารรัฐศาสตร์', '2', 'PS',  50,  25, 'เก้าอี้เลคเชอร์'],
  ['PSB1301', 'PSB 1301',        'อาคารรัฐศาสตร์', '3', 'PS',  80,  33, ''],
  ['PSB1302', 'PSB 1302',        'อาคารรัฐศาสตร์', '3', 'PS', 110,  55, 'เก้าอี้เลคเชอร์'],
  ['PSB1303', 'PSB 1303',        'อาคารรัฐศาสตร์', '3', 'PS',  20,  10, 'โต๊ะ-เก้าอี้'],
  ['PSB1306', 'PSB 1306',        'อาคารรัฐศาสตร์', '3', 'PS',  20,  10, 'โต๊ะ-เก้าอี้'],
  ['PSB1307', 'PSB 1307',        'อาคารรัฐศาสตร์', '3', 'PS',  64,  32, 'โต๊ะ-เก้าอี้'],
  ['PSB1308', 'PSB 1308',        'อาคารรัฐศาสตร์', '3', 'PS',  88,  44, 'โต๊ะ-เก้าอี้'],
  ['PSB1309', 'PSB 1309',        'อาคารรัฐศาสตร์', '3', 'PS',  88,  44, 'โต๊ะ-เก้าอี้'],
  ['PSB1310', 'PSB 1310',        'อาคารรัฐศาสตร์', '3', 'PS', 108,  54, 'โต๊ะ-เก้าอี้'],
  ['PSB1311', 'PSB 1311',        'อาคารรัฐศาสตร์', '3', 'PS',  50,  25, 'เก้าอี้เลคเชอร์'],
  ['PSB1312', 'PSB 1312',        'อาคารรัฐศาสตร์', '3', 'PS',  50,  25, 'เก้าอี้เลคเชอร์'],
  ['AUD50',   'ห้องประชุม 50 ปี', 'อาคาร 50 ปี',    '2', 'PS', 325, 175, 'เก้าอี้เลคเชอร์ · ห้องใหญ่ที่สุด']
];

/** เติมคลังห้องจากรายการตั้งต้น — ห้องที่มีอยู่แล้วไม่ถูกแตะ */
function seedRooms() {
  const db = getDb_();
  const sh = db.getSheetByName('Rooms');
  if (!sh) throw new Error('ยังไม่มีชีต Rooms — รัน setupSheets() ก่อน');

  const have = {};
  readSheet_(db, 'Rooms').forEach(function (r) { have[String(r.Room_Code).trim()] = true; });

  const add = [];
  ROOM_SEED.forEach(function (r) {
    if (have[r[0]]) return;
    add.push([r[0], r[1], r[2], r[3], r[4], 'คณะรัฐศาสตร์ฯ', 'FALSE',
              r[5], r[6], '', '', 'ours', r[7], 'TRUE']);
  });

  if (add.length) {
    sh.getRange(sh.getLastRow() + 1, 1, add.length, add[0].length).setValues(add);
    sh.getRange(2, 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
  }

  const all = readSheet_(db, 'Rooms');
  const seats = all.reduce(function (a, r) { return a + Number(r.Exam_Capacity || 0); }, 0);
  const msg = '✅ คลังห้อง: เพิ่มใหม่ ' + add.length + ' ห้อง (มีอยู่แล้ว ' + Object.keys(have).length + ')\n' +
    'ห้องทั้งหมด ' + all.length + ' ห้อง · ที่นั่งสอบรวม ' + seats + ' ที่\n' +
    'หักที่เผื่อว่างห้องละ ' + OPT.SEAT_BUFFER + ' ที่แล้ว ใช้ได้จริง ' + (seats - all.length * OPT.SEAT_BUFFER) + ' ที่\n\n' +
    'ห้องคณะเศรษฐศาสตร์ไม่ได้ใส่ไว้ — ถ้าต้องยืมให้เพิ่มเป็นห้องชั่วคราวเฉพาะรอบ';
  Logger.log(msg);
  return msg;
}

function apiSeedRooms(viewAs) {
  return guardCap_('rooms', function () { assertCanRooms_(viewAs, 'seedRooms'); return seedRooms(); });
}
