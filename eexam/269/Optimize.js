/**
 * Optimize.js — ตัวสั่งงาน ที่เรียกกฎทั้งหมดใน Optimizer.js มาทำงานจริง
 * ────────────────────────────────────────────────────────────────────────
 * Optimizer.js เก็บ "กฎ" เป็นฟังก์ชันบริสุทธิ์ ไม่แตะชีตเลย
 * ไฟล์นี้คือคนที่อ่านชีต เรียกกฎตามลำดับ แล้วเขียนผลกลับลงชีต
 *
 * ลำดับงาน
 *   A. จัดห้อง      แต่ละตอน → เลือกห้องแบบพอดีที่สุดในโซนเดียวกัน → แบ่งช่วงรหัส นศ.
 *   B. กระจายข้อสอบ  แต่ละช่วงสอบ นับโซนที่มีห้อง → 1 โซน = 1 คนกระจาย
 *   C. จ่ายเวรคุมสอบ  เรียงคนด้วยกฎความเป็นธรรม 4 แกน แล้วจ่ายทีละที่นั่ง
 *   D. เปิดห้อง      สลับวันตามรอบหมุนเวียน
 *   E. เขียนผล      ไม่ลบของเดิม ตีตราแทนที่ แล้วออกใบใหม่
 *
 * ⛔ กฎเหล็กที่ต้องไม่พังไม่ว่าอะไรจะเกิดขึ้น
 *   • ห้ามลบแถวใน Duties — จัดร่างใหม่ = supersedeDuties_() ตีตราของเดิมว่ายกเลิก
 *   • ห้ามจ่ายเวรทับช่วงที่คนแจ้งไม่ว่างไว้ (hard constraint)
 *   • ห้ามจ่ายเวรให้อาจารย์นอกจากวิชาของตัวเอง — optimize ไม่เพิ่มงานให้อาจารย์
 *   • จัดคนไม่ครบ ต้องขึ้นเป็นปัญหาในทะเบียน ไม่ใช่เงียบแล้วปล่อยผ่าน
 */

/** อ่านทุกอย่างที่ต้องใช้จัดร่าง ครั้งเดียว — Apps Script ช้าที่สุดตรงการอ่านชีตซ้ำ */
function optimizeContext_(session) {
  const db = getDb_();
  const dst = ssById_('DEST_SCHEDULE_ID', DEST.SCHEDULE);

  const sections = readSheet_(dst, 'ETL_Sections').filter(function (r) {
    return String(r.Session_ID).trim() === session &&
           String(r.Include).toUpperCase() === 'TRUE';
  // ตอนเพิ่มต้องเดินเข้าท่อเดียวกับตอนปกติ ไม่งั้น "ขอให้จัดห้องให้ด้วย"
  // จะจบลงที่ชีตอย่างเดียวและไม่มีใครได้ห้องจริง
  }).concat(extraSections_(dst, session));

  let rooms = sessionRooms_(session).filter(function (r) { return r.active !== false; });
  const slotMap = roomSlotMap_(session);

  // เก็บข้อมูลตอนย่อยไว้ก่อนถูกรวม — ใช้แยกกลับเป็นรายวิชาตอนออกรายงาน/ดาวน์โหลดร่างตาราง
  // (mergeFacultySections_ จะรวมตอนเหล่านี้เข้าด้วยกัน ข้อมูลเดิมของตอนย่อยจะหายไปจาก sections)
  const origSectionInfo = {};
  sections.forEach(function (s) {
    origSectionInfo[String(s.Section_Key)] = {
      course: String(s.Course_Code || ''), sec: String(s.Sec || ''),
      title: String(s.Course_Title || ''), students: Number(s.Students || 0)
    };
  });

  // อาจารย์คนเดียวกันสอบหลายวิชาพร้อมกัน + ห้องพอรวม -> รวมเป็นตอนเดียว กันขาดคนคุมห้องที่สอง
  const facMerge = mergeFacultySections_(sections, rooms);
  const mergedSections = facMerge.sections;
  const facultyMergeMap = facMerge.mergeMap;

  const settings = {};
  readSheet_(db, 'People_Settings').forEach(function (r) {
    if (String(r.Active).toUpperCase() === 'FALSE') return;
    settings[String(r.Email).toLowerCase()] = r;
  });
  const contacts = {};
  readSheet_(db, 'Contacts').forEach(function (r) {
    contacts[String(r.Email).toLowerCase()] = r;
  });

  const unavail = {};
  readSheet_(db, 'Unavailability').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    const k = String(r.Email).toLowerCase() + '|' + ymd_(r.Exam_Date);
    (unavail[k] = unavail[k] || []).push(String(r.Period || ''));
  });

  // รายชื่อนักศึกษาจริงรายตอน — ใช้แบ่งช่วงรหัสเข้าห้อง (เรียงตามรหัสจากน้อยไปมาก)
  const roster = {};
  readSheet_(dst, 'ETL_Students').forEach(function (r) {
    if (String(r.Session_ID).trim() !== session) return;
    const k = String(r.Section_Key);
    (roster[k] = roster[k] || []).push({
      id: String(r.Student_ID), name: String(r.Name || ''), sname: String(r.SName || '')
    });
  });
  // ตอนที่ถูกรวมเพราะอาจารย์คนเดียวกัน — รวมรายชื่อนักศึกษาของทุกตอนย่อยเข้าด้วยกันด้วย
  Object.keys(facultyMergeMap).forEach(function (mergedKey) {
    const combined = [];
    facultyMergeMap[mergedKey].forEach(function (origKey) {
      (roster[origKey] || []).forEach(function (st) { combined.push(st); });
    });
    if (combined.length) roster[mergedKey] = combined;
  });

  const stacks = buildStacks_(session);
  // สต๊อก "ชั้นที่ 2" เฉพาะบทบาทจ่ายข้อสอบ — กันไม่ให้คนจ่ายข้อสอบได้ช่องเดิมซ้ำ ๆ
  // แยกจากภาพรวม แต่ยังพับกลับเข้าสต๊อกภาพรวมทุกครั้งที่จ่าย (ดู assignDuties_)
  const distStacks = buildStacks_(session, 'จ่ายข้อสอบ');
  const byEmail = {};
  stacks.people.forEach(function (p) { byEmail[p.email] = p; });

  return { db: db, dst: dst, session: session, sections: mergedSections, rooms: rooms,
           slotMap: slotMap, settings: settings, contacts: contacts,
           unavail: unavail, roster: roster, stacks: stacks, distStacks: distStacks,
           facultyMergeMap: facultyMergeMap, origSectionInfo: origSectionInfo,
           stackOf: byEmail };
}

/** ห้องนี้ว่างตลอดช่วงเวลาจริงของการสอบไหม — ครึ่งชั่วโมงเดียวไม่ว่างก็ใช้ไม่ได้ */
function roomFreeFor_(ctx, roomCode, date, start, end) {
  const rec = ctx.slotMap[roomCode + '|' + date];
  if (!rec) return true;                 // ยังไม่เคยตั้งตารางห้อง = ถือว่าว่างทั้งวัน
  const idx = slotsCovering_(start, end);
  if (!idx.length) return true;
  for (let i = 0; i < idx.length; i++) {
    if (rec.bits.charAt(idx[i]) !== '1') return false;
  }
  return true;
}

/* ══════════════════════════════════════════════════════════════
   A) จัดห้อง
   ══════════════════════════════════════════════════════════════ */
/**
 * แต่ละตอนได้ห้องอะไรบ้าง และเด็กรหัสไหนอยู่ห้องไหน
 * ห้องถูกจองแบบกันชนกัน — ห้องที่ถูกใช้ในช่วงเวลาที่ทับกันแล้ว จะไม่ถูกเลือกซ้ำ
 */
function planRooms_(ctx) {
  const out = [], problems = [];
  const busy = {};   // roomCode|date → [{from,to}] ช่วงที่ถูกจองไปแล้ว

  const taken = function (code, date, w) {
    const list = busy[code + '|' + date] || [];
    for (let i = 0; i < list.length; i++) {
      if (timeOverlap_(w.from, w.to, list[i].from, list[i].to)) return true;
    }
    return false;
  };

  // ตอนที่นักศึกษาเยอะกว่าได้เลือกห้องก่อน ไม่งั้นตอนใหญ่จะหาห้องพอดีไม่ได้
  const ordered = ctx.sections.slice().sort(function (a, b) {
    return Number(b.Students || 0) - Number(a.Students || 0);
  });

  ordered.forEach(function (sec) {
    const date = ymd_(sec.Exam_Date);
    const start = hm_(sec.Start_Time), end = hm_(sec.End_Time);
    const w = { from: mins_(start), to: mins_(end) };
    const students = Number(sec.Students || 0);
    const key = String(sec.Section_Key);

    if (!date || !start || !end) {
      problems.push({ code: 'ETL_NO_SCHEDULE', key: key,
        detail: 'ตอน ' + key + ' ยังไม่มีวันหรือเวลาสอบ จึงจัดห้องให้ไม่ได้' });
      return;
    }
    if (!students) {
      problems.push({ code: 'ETL_STUDENTS_MISSING', key: key,
        detail: (String(sec.Is_Extra) === 'TRUE'
          ? 'ตอนเพิ่ม ' + key + ' ยังไม่ได้กรอกจำนวนคนที่นั่ง onsite'
          : 'ตอน ' + key + ' ไม่มีจำนวนนักศึกษา จึงคำนวณห้องและคนคุมไม่ได้') });
      return;
    }

    /* ⭐ ตอนที่ถูกกำหนดให้ไปสอบที่ตึกคณะอื่น ใช้ได้เฉพาะห้องในโซนนั้น
       และห้องที่ยืมมาจากคณะอื่น (borrowed) ก็ใช้ได้เฉพาะตอนที่ถูกกำหนดมาให้
       ไม่งั้นตอนอื่นจะไหลไปนั่งห้องที่เรายืมมาเพื่อวิชาหนึ่งโดยเฉพาะ
       โซนยังมีผลกับ "คนจ่ายข้อสอบ" ด้วย — คนละตึกต้องมีคนเดินส่งของตัวเอง */
    const lockZone = String(sec.Room_Zone || '').trim();
    const free = ctx.rooms.filter(function (r) {
      if (lockZone) { if (String(r.zone || '') !== lockZone) return false; }
      else if (r.borrowed) return false;
      return roomFreeFor_(ctx, r.code, date, start, end) && !taken(r.code, date, w);
    });
    if (lockZone && !free.length) {
      problems.push({ code: 'ROOM_SEATS_SHORT', key: key,
        detail: 'ตอน ' + key + ' ถูกกำหนดให้สอบที่โซน ' + lockZone +
                ' แต่ยังไม่มีห้องในโซนนั้นที่ว่าง ' + date + ' ' + start + '–' + end });
      return;
    }
    let picked = pickRooms_(students, free);
    let squeezed = 0;          // ที่เผื่อที่ต้องกินไป (0 = ที่เผื่อยังครบ)

    /* ⭐ ผู้ดูแลล็อกห้องให้ตอนนี้ไว้เอง — ใช้ตามนั้น ไม่ให้ระบบเลือกใหม่
       มีไว้เพราะคนรู้เรื่องที่ระบบไม่รู้ เช่น ห้องที่ประกาศไปแล้วและไม่อยากให้ขยับ
       หรือการแลกห้องกันของสองตอนที่ตัวเลขออกมาเท่า ๆ กันจนระบบตัดสินแทนไม่ได้
       ⚠️ ล็อกแล้วไม่ใช่ว่าเชื่อตาบอด — ยังเช็กว่าห้องว่างจริงและที่นั่งพอ
          ไม่พอเมื่อไหร่ต้องยกขึ้นทะเบียนปัญหา ไม่ใช่เงียบแล้วให้คนไปเจอหน้างาน */
    const lockRooms = (ctx.roomLocks || {})[key];
    if (lockRooms && lockRooms.length) {
      const byCode = {};
      ctx.rooms.forEach(function (r) { byCode[r.code] = r; });
      const want = [], missing = [];
      lockRooms.forEach(function (code) {
        const r = byCode[code];
        if (!r) { missing.push(code + ' (ไม่มีห้องนี้ในรอบ)'); return; }
        if (!roomFreeFor_(ctx, r.code, date, start, end) || taken(r.code, date, w)) {
          missing.push(code + ' (ไม่ว่างช่วงนั้น)'); return;
        }
        want.push(r);
      });
      const cap = want.reduce(function (n, r) { return n + maxSeats_(r.seats); }, 0);
      if (missing.length || cap < students) {
        problems.push({ code: 'ROOM_LOCK_UNUSABLE', key: key,
          detail: 'ผู้ดูแลล็อกห้อง ' + lockRooms.join(' + ') + ' ให้ตอน ' + key +
                  ' (' + students + ' คน) ' + date + ' ' + start + '–' + end +
                  ' แต่ใช้ไม่ได้: ' +
                  (missing.length ? missing.join(' · ') : 'ที่นั่งรวมได้แค่ ' + cap + ' คน') });
        return;
      }
      picked = want;
      squeezed = want.reduce(function (m, r) {
        return Math.max(m, Math.max(0, usableSeats_(r.seats) ? 0 : 0));
      }, 0);
    }

    /* ⭐ ตอนที่ "ไม่ขอคนคุม" = อาจารย์ดูแลเองคนเดียว จึงต้องอยู่ห้องเดียวเท่านั้น
       ถ้าปล่อยให้แยกห้อง ห้องที่สองจะไม่มีใครอยู่เลย เพราะคนคนเดียวอยู่สองห้องไม่ได้
       ไม่ใช่กฎใหม่ที่ตั้งขึ้นมา แต่เป็นผลที่ตามมาจากธง Needs_Invigilator = ไม่
       (เช่น 213362 ตอน 701+702 ที่ ผศ.ดร.ภูมิศร์ คุมเอง · 140104 ที่อาจารย์ดูแลเอง)
       หาห้องเดียวที่พอไม่ได้ ต้องยกขึ้นทะเบียนปัญหาให้คนตัดสิน
       ไม่ใช่แยกห้องเงียบ ๆ แล้วได้ตารางที่ดูครบแต่ของจริงไม่มีคนเฝ้า */
    const mustBeOneRoom = !(lockRooms && lockRooms.length) &&
      String(sec.Is_Extra) === 'TRUE' &&
      String(sec.Needs_Invigilation).toUpperCase() !== 'TRUE';
    if (mustBeOneRoom && picked && picked.length > 1) {
      const fits = free.filter(function (r) { return usableSeats_(r.seats) >= students; })
                       .sort(function (a, b) { return usableSeats_(a.seats) - usableSeats_(b.seats); });
      if (fits.length) {
        picked = [fits[0]];
      } else {
        /* ทางสำรองชั้นสุดท้าย — ยอมกินที่เผื่อ แต่ห้ามเกินความจุห้อง
           ใช้ต่อเมื่อไม่มีห้องไหนพอแบบมีที่เผื่อครบแล้วจริง ๆ เท่านั้น
           เลือกห้องที่กินที่เผื่อน้อยที่สุดก่อน แล้วค่อยดูห้องที่เล็กที่สุด
           เพื่อไม่ไปกินห้องใหญ่ที่ตอนอื่นยังต้องใช้ */
        const tight = free.map(function (r) {
          return { room: r, squeeze: seatSqueeze_(students, r.seats) };
        }).filter(function (x) { return x.squeeze >= 0; })
          .sort(function (a, b) {
            if (a.squeeze !== b.squeeze) return a.squeeze - b.squeeze;
            return maxSeats_(a.room.seats) - maxSeats_(b.room.seats);
          });
        if (tight.length) {
          picked = [tight[0].room];
          squeezed = tight[0].squeeze;
        } else {
          const best = free.reduce(function (m, r) {
            return Math.max(m, maxSeats_(r.seats));
          }, 0);
          problems.push({ code: 'EXTRA_NEEDS_ONE_ROOM', key: key,
            detail: 'ตอน ' + key + ' (' + students + ' คน) ' + date + ' ' + start + '–' + end +
                    ' ไม่ขอคนคุม อาจารย์ดูแลเอง จึงต้องอยู่ห้องเดียว ' +
                    'แต่ห้องว่างที่ใหญ่สุดตอนนั้นจุได้ ' + best + ' คน (นับเต็มความจุแล้ว) ' +
                    'ขาดอีก ' + (students - best) + ' ที่นั่ง — ต้องย้ายเวลา เพิ่มห้อง หรือขอคนคุมเพิ่ม' });
          return;
        }
      }
    }

    if (!picked || !picked.length) {
      problems.push({ code: 'ROOM_SEATS_SHORT', key: key,
        detail: 'ตอน ' + key + ' (' + students + ' คน) ' + date + ' ' + start + '–' + end +
                ' หาห้องที่นั่งพอในโซนเดียวกันไม่ได้' });
      return;
    }

    // splitStudents_ ต้องการ "รายชื่อ" ไม่ใช่ "จำนวน"
    // ถ้ายังไม่มีรายชื่อจริง (ทะเบียนยังไม่ส่งมา) ใช้ตัวแทนเพื่อให้จำนวนต่อห้องถูกต้อง
    // แต่จะไม่มีช่วงรหัสจริงให้แสดง ซึ่งดีกว่าเดาเลขรหัสขึ้นมาเอง
    const list = (ctx.roster && ctx.roster[key]) ? ctx.roster[key] : null;
    const hasRealIds = !!(list && list.length >= students);
    const roll = hasRealIds ? list.slice(0, students) : [];
    if (!hasRealIds) for (let i = 0; i < students; i++) roll.push({ id: '', placeholder: true });

    const split = splitStudents_(roll, picked);
    const facIdx = facultyRoomIndex_(split);
    const owner = String(sec.Responsible_Email || '').toLowerCase();
    const ownerIsFaculty = owner &&
      String((ctx.contacts[owner] || {}).Type || '') === 'faculty';

    picked.forEach(function (room, i) {
      const n = (split[i] && split[i].students) ? split[i].students.length : 0;
      if (!n) return;               // ห้องที่ไม่มีคนนั่ง ไม่ต้องจองและไม่ต้องหาคนคุม
      busy[room.code + '|' + date] = (busy[room.code + '|' + date] || []).concat([w]);
      const seatList = (split[i] && split[i].students) ? split[i].students : [];
      const inRoom = seatList.length;
      const hasFaculty = ownerIsFaculty && i === facIdx;
      // จองห้องให้ แต่ไม่นับเป็นภาระคุมสอบของคณะ (อาจารย์ภายนอก/อาจารย์ชั่วคราว)
      const isExtra = String(sec.Is_Extra) === 'TRUE';
      // ขอคนคุม กับ ขอคนเดินส่งข้อสอบ เป็นคนละคำขอ — มีเคสที่กันห้องให้เฉย ๆ
      // แล้วอาจารย์ดูแลเองทั้งสองอย่าง (เช่น วิชาที่สอบออนไลน์แต่ขอห้องเผื่อคนมาสอบ)
      const noDuty = isExtra && String(sec.Needs_Invigilation).toUpperCase() !== 'TRUE';
      // ไม่ได้ระบุมา = ใช้ค่าเดียวกับคนคุม เพื่อให้ข้อมูลเก่าที่มีแต่ Counts_As_Central
      // ยังทำงานเหมือนเดิม ไม่ใช่กลายเป็น "ไม่ขอคนจ่ายข้อสอบ" ไปเงียบ ๆ
      const distFlag = String(sec.Needs_Distributor || '').toUpperCase();
      const noDist = isExtra && (distFlag ? distFlag !== 'TRUE' : noDuty);
      out.push({
        sectionKey: key, course: String(sec.Course_Code), sec: String(sec.Sec || ''),
        lab: String(sec.Lab || ''), room: room.code, zone: room.zone || room.building || '',
        ownerFaculty: String(room.ownerFaculty || ''),
        seq: i + 1, date: date, start: start, end: end, window: w,
        period: periodOfStart_(start),
        students: inRoom,
        idFrom: hasRealIds && seatList.length ? String(seatList[0].id) : '',
        idTo: hasRealIds && seatList.length ? String(seatList[seatList.length - 1].id) : '',
        seats: seatList,
        hasFaculty: hasFaculty, facultyEmail: hasFaculty ? owner : '',
        hasRealIds: hasRealIds,
        borrowed: !!room.borrowed,
        // กินที่เผื่อไปกี่ที่ — ต้องเห็นในรายงาน ไม่ใช่หายไปเงียบ ๆ
        squeeze: squeezed, seatsMax: maxSeats_(room.seats),
        seatsUsable: usableSeats_(room.seats),
        isExtra: String(sec.Is_Extra) === 'TRUE',
        extraKind: String(sec.Extra_Kind || ''),
        noDuty: noDuty, noDist: noDist,
        // อาจารย์เจ้าของวิชานับเป็นคนคุม 1 คนในห้องที่เขาอยู่
        staffNeeded: noDuty ? 0 : staffNeeded_(inRoom, hasFaculty ? 1 : 0, 0)
      });
    });
  });

  out.forEach(function (a) {
    if (!a.squeeze) return;
    problems.push({ code: 'SEAT_BUFFER_USED', key: a.sectionKey + '@' + a.room,
      detail: 'ห้อง ' + a.room + ' ' + a.date + ' ' + a.start + '–' + a.end +
              ' นั่ง ' + a.students + ' คน จากความจุ ' + a.seatsMax +
              ' (ปกติใช้ ' + a.seatsUsable + ' เผื่อไว้ ' + OPT.SEAT_BUFFER + ')' +
              ' — กินที่เผื่อไป ' + a.squeeze + ' ที่ ตามมติผู้ดูแล ' +
              'เพราะไม่มีห้องอื่นที่พอในช่วงนั้น' });
  });

  return { allocations: out, problems: problems };
}

/* ══════════════════════════════════════════════════════════════
   B) กระจายข้อสอบ
   ══════════════════════════════════════════════════════════════ */
/**
 * แต่ละช่วงสอบต้องมีคนกระจายข้อสอบกี่คน — 1 โซนที่มีห้อง = 1 คน
 * ถ้าโซนนั้นมีห้องเดียว คนกระจายคุมสอบห้องนั้นไปด้วยได้ นับเป็นงานเดียว
 */
function planDistributors_(allocations) {
  const slots = {};
  allocations.forEach(function (a) {
    // ⚠️ ห้องที่ไม่ขอคนส่งข้อสอบ "ยังต้องอยู่ในสายพาน" — มันยังต้องมีคนคุม
    //    และยังต้องบันทึกว่าอาจารย์เจ้าของวิชาอยู่ห้องนั้น
    //    ที่ไม่นับคือนับเข้าโซนตอนหาคนเดินส่งข้อสอบเท่านั้น
    const k = a.date + '|' + a.start + '|' + a.end;
    if (!slots[k]) slots[k] = { date: a.date, start: a.start, end: a.end,
                                period: a.period, window: a.window, zones: {} };
    const z = a.zone || '(ไม่ระบุโซน)';
    (slots[k].zones[z] = slots[k].zones[z] || []).push(a);
  });

  Object.keys(slots).forEach(function (k) {
    const s = slots[k];
    const counts = {};
    Object.keys(s.zones).forEach(function (z) {
      // นับเฉพาะห้องที่ขอคนส่งข้อสอบจริง โซนที่ไม่มีเลยจะได้ 0 แล้วไม่ต้องหาคน
      counts[z] = s.zones[z].filter(function (r) { return !r.noDist; }).length;
    });
    s.distributorsNeeded = distributorsNeeded_(counts);
    s.zoneList = Object.keys(s.zones).map(function (z) {
      const needDist = s.zones[z].filter(function (r) { return !r.noDist; });
      return { zone: z, rooms: s.zones[z], distRooms: needDist,
               // โซนที่มีห้องเดียว (ที่ต้องส่งข้อสอบ) คนกระจายคุมห้องนั้นได้เลย
               canAlsoInvigilate: distCanInvigilate_(needDist.length) };
    });
  });
  return slots;
}

/* ══════════════════════════════════════════════════════════════
   C) จ่ายเวร
   ══════════════════════════════════════════════════════════════ */
/** คนนี้แจ้งไม่ว่างวันนี้ช่วงนี้ไว้ไหม — เป็นกฎแข็ง ห้ามฝ่าฝืนทุกกรณี */
function isBlocked_(ctx, email, date, period) {
  const rows = ctx.unavail[email + '|' + date];
  if (!rows) return false;
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i] || rows[i] === period) return true;
  }
  return false;
}

/**
 * จ่ายเวรทั้งรอบ
 * โครงคิด: ไล่ทีละช่วงสอบ · คนกระจายข้อสอบก่อน (ตัวเลือกน้อยกว่า) แล้วค่อยคนคุมสอบ
 * ทุกครั้งที่จ่าย จะอัปเดตสต๊อกของคนนั้นทันที รอบถัดไปจึงเห็นภาระล่าสุดเสมอ
 */
function assignDuties_(ctx, slots) {
  const teamRate = ctx.stacks.teamRate;
  const shares = ctx.stacks.shares;

  // ผู้เล่น: เฉพาะพนักงานเท่านั้น — optimize ไม่เพิ่มงานให้อาจารย์
  const pool = ctx.stacks.people.filter(function (p) {
    const st = ctx.settings[p.email];
    if (!st) return false;
    return String((ctx.contacts[p.email] || {}).Type || 'support') !== 'faculty';
  });
  const live = {};
  pool.forEach(function (p) {
    live[p.email] = JSON.parse(JSON.stringify(p));
    live[p.email].jobsToday = {};
    live[p.email].round = 0;
    live[p.email].datesWorked = {};   // ใช้เช็กวันติดกัน (CONSECUTIVE_DAY) ตอนให้คะแนน
    live[p.email].wkPair = false;     // เคยได้เสาร์ชนอาทิตย์ในก้อนเดียวกันแล้วหรือยัง
    live[p.email].windows = {};       // วันที่ → [{from,to}] ช่วงเวลาจริงที่ถูกจองแล้ว
    live[p.email].periodsWorked = {}; // วันที่ → { P1:true, ... } ใช้ดูว่าเย็นชนเช้าไหม
    // ส่วนผสมเฉพาะ "รอบนี้" แยกจาก byCell/byWeekday/byPeriod ซึ่งรวมของเก่ามาด้วย
    // ต้องแยก เพราะคำถามคนละข้อ: ของเก่าตอบ "เขาได้มากไปไหม"
    // ของรอบนี้ตอบ "รอบนี้เขาโดนกระจุกที่เดิมไหม" ซึ่งเป็นสิ่งที่เขารู้สึกจริง
    live[p.email].rTotal = 0;
    live[p.email].rPer = {};
    live[p.email].rWd = {};
    live[p.email].rCell = {};
  });

  /* ส่วนผสมของ "งานที่มีจริงในรอบนี้" — ไม้บรรทัดที่เอาไว้เทียบส่วนผสมรายคน
     ต้องนับตามจำนวนคนที่ต้องใช้ ไม่ใช่จำนวนช่วงสอบ เพราะช่วงที่มี 13 ห้อง
     กับช่วงที่มี 1 ห้อง กินแรงคนไม่เท่ากันเลย */
  const demandRows = [];
  Object.keys(slots).forEach(function (k) {
    const s = slots[k];
    let need = s.distributorsNeeded;
    s.zoneList.forEach(function (z) {
      z.rooms.forEach(function (r) { need += r.staffNeeded; });
    });
    if (need) demandRows.push({ weekday: weekdayOf_(s.date), period: s.period, count: need });
  });
  const roundShares = supplyShares_(demandRows);

  /* ไม้บรรทัดของ "ชั้นจ่ายข้อสอบ" ต่างหาก — ส่วนผสมของงานจ่ายข้อสอบไม่เหมือนงานคุมสอบ
     ช่วงที่มีห้องเยอะต้องใช้คนจ่ายหลายคน ช่วงที่มีห้องเดียวใช้คนเดียว */
  const distDemandRows = [];
  Object.keys(slots).forEach(function (k) {
    const s = slots[k];
    if (s.distributorsNeeded) {
      distDemandRows.push({ weekday: weekdayOf_(s.date), period: s.period,
                            count: s.distributorsNeeded });
    }
  });
  const distRoundShares = supplyShares_(distDemandRows);

  /* โควตาเวรจ่ายข้อสอบต่อคนในรอบนี้ — หลักเดียวกับโควตาวันหยุด
     งานจ่ายข้อสอบทั้งรอบ หารด้วยจำนวนคนในกลุ่ม ปัดขึ้น */
  const distNeed = distDemandRows.reduce(function (n, r) { return n + r.count; }, 0);
  const distPoolCount = Object.keys(live).filter(function (e) {
    return String((ctx.settings[e] || {}).Distributor_Pool).toUpperCase() === 'TRUE';
  }).length;
  const distQuota = distPoolCount ? Math.max(1, Math.ceil(distNeed / distPoolCount)) : 0;

  const keys = Object.keys(slots).sort();
  let totalNeed = 0;
  keys.forEach(function (k) {
    const s = slots[k];
    s.zoneList.forEach(function (z) {
      z.rooms.forEach(function (r) { totalNeed += r.staffNeeded; });
    });
    totalNeed += s.distributorsNeeded;
  });
  const baseCap = perPersonCap_(totalNeed, pool.length);

  const duties = [], shortages = [];

  /**
   * เวรเปิดห้อง — คนละเรื่องกับคุมสอบ/จ่ายข้อสอบ แต่ต้องนับเข้าสต๊อกเดียวกัน
   * เพื่อให้ความเป็นธรรมของรอบนี้และรอบถัดไปเห็นภาระของผู้เปิดห้องด้วย
   *   • 1 วัน = 1 เวร ไม่ว่าจะมีกี่ช่วงสอบในวันนั้น
   *   • ลงความถี่ (ช่อง วัน×ช่วง) ด้วยเวลา "เริ่มของรอบแรกของวันนั้น" เท่านั้น
   *   • คนเปิดห้อง (ถ้า Invig_Eligible=TRUE) รับคุมสอบเพิ่มได้เฉพาะตอนขาดคนจริง ๆ
   *     — ดู fallback ใน choose() ด้านล่าง คนที่คุมสอบไม่ได้ (Invig_Eligible=FALSE)
   *     จะไม่มีทางถูกเลือกเป็น fallback เลย แม้จะเป็นผู้เปิดห้องวันนั้นก็ตาม
   */
  const dayFirstSlot = {};
  Object.keys(slots).forEach(function (k) {
    const s = slots[k];
    const cur = dayFirstSlot[s.date];
    if (!cur || mins_(s.start) < mins_(cur.start)) {
      dayFirstSlot[s.date] = { start: s.start, end: s.end, period: s.period };
    }
  });
  const openerPlan = planOpeners_(ctx, slots);
  const openerOfDay = {};
  openerPlan.forEach(function (o) { openerOfDay[o.date] = o.email; });

  /**
   * สต๊อก "ชั้นที่ 2" เฉพาะบทบาทจ่ายข้อสอบ — แยกจากภาพรวมโดยสิ้นเชิง
   * เหตุผล: pool จ่ายข้อสอบมีคนน้อย (7-8 คน) ถ้าใช้สต๊อกภาพรวมปนกับคุมสอบ
   * คนที่คุมสอบน้อยพอดีจะโดนดันมาจ่ายข้อสอบซ้ำช่องเดิม ๆ เพราะคะแนนภาพรวมต่ำอยู่แล้ว
   * ชั้นนี้จึงมีสัดส่วนงาน (distShares) และค่ากลางทีม (distTeamRate) ของตัวเอง
   * เลือกคนจ่ายข้อสอบด้วยชั้นนี้ก่อน แล้วค่อยพับผลกลับเข้าสต๊อกภาพรวม (live) ตามปกติใน give()
   * เพื่อให้ชั้นคุมสอบที่ทำงานทีหลัง เห็นภาระรวมล่าสุดของทุกคนเหมือนเดิม
   */
  const distShares = ctx.distStacks.shares, distTeamRate = ctx.distStacks.teamRate;
  const liveDist = {};
  ctx.distStacks.people.forEach(function (p) {
    liveDist[p.email] = JSON.parse(JSON.stringify(p));
    // ส่วนผสมของ "เวรจ่ายข้อสอบ" โดยเฉพาะ แยกจากส่วนผสมรวมทุกบทบาท
    // คนกระจายก็ต้องได้กระจาย ไม่ใช่รับแต่เย็นวันเดิมทุกครั้งที่ถึงคิวจ่าย
    liveDist[p.email].rTotal = 0;
    liveDist[p.email].rPer = {};
    liveDist[p.email].rWd = {};
    liveDist[p.email].rCell = {};
  });

  /** เลือกคนที่ควรได้เวรนี้ที่สุด — คืน null ถ้าไม่เหลือใครที่รับได้จริง */
  /* โควตาคนที่ยอมให้ได้ "เสาร์ชนอาทิตย์" — เลื่อนจุดสมดุลระหว่างสองเรื่องที่เลี่ยงพร้อมกันไม่ได้
     นับจากคนที่คุมสอบได้จริงในรอบนี้ ไม่ใช่จากจำนวนคนทั้งหมด */
  const eligibleCount = ctx.stacks.people.filter(function (p) {
    const st = ctx.settings[p.email];
    return st && String(st.Invig_Eligible).toUpperCase() === 'TRUE';
  }).length;
  const pairsAllowed = Math.round(eligibleCount * OPT.WEEKEND_PAIR_CAP_RATIO);

  /* โควตาวันหยุดต่อคนของรอบนี้ — มาจากของจริง ไม่ใช่ตัวเลขตายตัว
     เวรวันหยุดที่ต้องใช้ทั้งหมด ÷ คนที่คุมสอบได้ แล้วปัดขึ้น
     ของรอบนี้ = 48 ใบ ÷ 32 คน → 2 วัน/คน ใครเกินจากนี้แปลว่างานไปกองที่เขาคนเดียว */
  let weekendNeed = 0;
  Object.keys(slots).forEach(function (k) {
    const s2 = slots[k];
    if (weekdayOf_(s2.date) < 6) return;
    weekendNeed += s2.distributorsNeeded || 0;
    (s2.zoneList || []).forEach(function (z) {
      z.rooms.forEach(function (r) { weekendNeed += r.staffNeeded || 0; });
    });
  });
  const weekendQuota = eligibleCount
    ? Math.max(1, Math.ceil(weekendNeed / eligibleCount)) : 0;
  const pairsUsed = function () {
    let n = 0;
    Object.keys(live).forEach(function (e) { if (live[e].wkPair) n++; });
    return n;
  };

  /**
   * ⛔ คนคนเดียวอยู่สองที่พร้อมกันไม่ได้ — ต้องวัดด้วย "เวลาจริง" ไม่ใช่ชื่อช่วง
   *
   * ctxSlot.busy กันได้แค่ภายในช่วงเดียวกัน แต่ตอนนี้มีช่วงที่คาบเกี่ยวกันจริง
   * เพราะอาจารย์เลือกเวลาเองได้ (22 ต.ค. มีทั้ง 12:00–15:00 และ 13:00–16:00)
   * และเวรเปิดห้องถูกจ่ายนอกลูปหลัก จึงไม่มีใครตีตรา busy ให้ในช่วงที่เขาเปิด
   */
  /**
   * ⛔ คนเปิดห้องของวันนั้น รับเวรอื่นในวันเดียวกันไม่ได้เลย
   *
   * หน้าที่ของเขาคือ "ดูความเรียบร้อยทั้งวัน" — เดินดูทุกห้อง รับของ แก้ปัญหาหน้างาน
   * และเปิดห้องให้ทุกช่วงของวันนั้น ไม่ใช่ยืนประจำห้องใดห้องหนึ่ง
   * ถ้าดึงเขาเข้าไปคุมห้องหนึ่ง ห้องที่เหลือทั้งตึกก็ไม่มีคนดูแล
   *
   * เวรเปิดห้องถูกนับเป็น 1 ใบที่ช่วงแรกของวัน ซึ่งเป็นแค่กติกาการนับ
   * ห้ามใช้เวลาในใบนั้นไปสรุปว่า "ช่วงอื่นเขาว่าง"
   */
  const isOpenerToday = function (email, date) {
    return openerOfDay[date] === email;
  };

  /* ข้อยกเว้นรายกรณีที่ผู้ดูแลอนุมัติ: วันนั้นคนเปิดห้อง "จ่ายข้อสอบ" ได้
     เป็นการยกเว้นให้เป็นกรณี ๆ ไม่ใช่การแก้กฎ — ต้องระบุทั้งคนและวันให้ชัด
     ที่ยอมได้เฉพาะจ่ายข้อสอบ เพราะเดินส่งของแล้วเดินต่อ ไม่ต้องยืนประจำห้อง
     จึงไม่ขัดกับหน้าที่ "ดูความเรียบร้อยทั้งตึก"
     ⛔ คุมสอบยังห้ามเด็ดขาด ไม่มีข้อยกเว้น */
  /* ⚠️ ต้องผูกกับ "ช่วงเวลา" ด้วย ไม่ใช่แค่วัน
     เหตุผลที่ผู้ดูแลยกเว้นให้มักผูกกับช่วงใดช่วงหนึ่ง (เช่น เช้ามีห้องเดียว งานเบา)
     ถ้าผูกแค่วัน คนเปิดห้องจะกวาดงานจ่ายข้อสอบของทุกช่วงในวันนั้นไปด้วย
     รวมช่วงที่มี 17 ห้อง ซึ่งขัดกับหน้าที่ "ดูความเรียบร้อยทั้งตึก" ของเขาเอง
     เว้น Start_Time ว่าง = ทั้งวัน (ต้องตั้งใจเว้นจริง ๆ) */
  const openerDistOk = {};
  (ctx.openerDistExceptions || []).forEach(function (x) {
    const e = String(x.Email).toLowerCase(), d = String(x.Exam_Date);
    const t = String(x.Start_Time || '').trim();
    openerDistOk[e + '|' + d + '|' + (t || '*')] = true;
  });
  const openerMayDist = function (email, date, start) {
    const e = String(email).toLowerCase();
    return !!(openerDistOk[e + '|' + date + '|' + String(start || '')] ||
              openerDistOk[e + '|' + date + '|*']);
  };

  const busyAt = function (email, date, start, end) {
    const list = (live[email] && live[email].windows[date]) || [];
    const from = mins_(start), to = mins_(end);
    for (let i = 0; i < list.length; i++) {
      if (timeOverlap_(from, to, list[i].from, list[i].to)) return true;
    }
    return false;
  };

  const choose = function (ctxSlot, need, where) {
    const cands = [];
    Object.keys(live).forEach(function (e) {
      const p = live[e], st = ctx.settings[e];
      if (need === 'invig' && String(st.Invig_Eligible).toUpperCase() === 'FALSE') return;
      /* ยกเว้นรายกรณีของคนเปิดห้อง ข้ามเงื่อนไข "ต้องอยู่ pool จ่ายข้อสอบ" ด้วย
         เพราะผู้ดูแลระบุตัวคนและวันมาชัดเจนแล้ว และคนเปิดห้องคือคนที่รู้ทางในตึกดีที่สุด
         ไม่ได้แปลว่าเขาเข้า pool ถาวร — ใช้ได้เฉพาะวันที่ระบุไว้เท่านั้น */
      if (need === 'dist' && String(st.Distributor_Pool).toUpperCase() !== 'TRUE' &&
          !(isOpenerToday(e, ctxSlot.date) && openerMayDist(e, ctxSlot.date, ctxSlot.start))) return;
      if (isBlocked_(ctx, e, ctxSlot.date, ctxSlot.period)) return;     // กฎแข็ง
      if (ctxSlot.busy[e]) return;                                      // ได้เวรในช่วงนี้ไปแล้ว
      if (busyAt(e, ctxSlot.date, ctxSlot.start, ctxSlot.end)) return;  // ชนเวลาจริงกับเวรใบอื่น
      // วันนี้เขาเป็นคนเปิดห้อง → รับเวรอื่นไม่ได้ ยกเว้นที่ผู้ดูแลอนุมัติให้จ่ายข้อสอบ
      const openerExempt = isOpenerToday(e, ctxSlot.date) &&
                           need === 'dist' && openerMayDist(e, ctxSlot.date, ctxSlot.start);
      if (isOpenerToday(e, ctxSlot.date) && !openerExempt) return;
      /* เพดาน 1 งาน/วัน — ข้ามให้เฉพาะคนเปิดห้องที่ได้รับยกเว้น
         เพราะใบ "เปิดห้อง" ของเขาเป็นแค่กติกาการนับ ไม่ใช่งานที่กินช่วงเวลาไปหนึ่งช่วง
         (ดูข้อ "เวรเปิดห้อง — วิธีนับ ≠ เวลาทำงานจริง") */
      if (!openerExempt &&
          !canTakeMoreToday_('support', p.jobsToday[ctxSlot.date] || 0, true)) return;
      if (p.round >= capFor_(p, baseCap)) return;
      cands.push(p);
    });
    if (cands.length) {
      // เวรวันติดกัน (เมื่อวาน/พรุ่งนี้เขามีเวรอยู่แล้วไหม) เป็นคุณสมบัติของ "คนคนนั้น" ไม่ใช่ของช่วงเวลา
      // เลยต้องคำนวณแยกทีละผู้สมัคร ไม่ใช่ค่าเดียวใช้ร่วมกันทั้งช่วงแบบ adjacentSameDay/isWeekend
      const prevDate = addDays_(ctxSlot.date, -1), nextDate = addDays_(ctxSlot.date, 1);
      const scoreOf = function (email, stockForScore) {
        const worked = live[email].datesWorked;
        const consecutiveDay = !!(worked[prevDate] || worked[nextDate]);

        /* เคยเสียสุดสัปดาห์ "ก้อนนี้" ไปแล้วหรือยัง
           ก้อน = เสาร์ + อาทิตย์ถัดไป ถ้าเสียไปแล้วการมาอีกวันไม่ได้เสียก้อนใหม่
           (แต่แลกมาด้วยเสาร์ชนอาทิตย์ ซึ่งคิดราคาไว้ต่างหาก) */
        /* เย็น → เช้า: เลิก 18:30 แล้วต้องมา 08:00 เหลือพักไม่ถึง 14 ชม.
           ดูทั้งสองทิศ เพราะเวรถูกจ่ายไม่เรียงวัน — วันนี้เช้าแล้วเมื่อวานเขาได้เย็น
           กับ วันนี้เย็นแล้วพรุ่งนี้เขามีเช้าอยู่แล้ว ถือว่าแย่เท่ากัน */
        const perDone = live[email].periodsWorked;
        const eveningToMorning =
          (ctxSlot.period === 'P1' && !!(perDone[prevDate] || {}).P3) ||
          (ctxSlot.period === 'P3' && !!(perDone[nextDate] || {}).P1);

        const weekendSameBlock = ctxSlot.isWeekend && (
          (weekdayOf_(ctxSlot.date) === 7 && !!worked[prevDate] && weekdayOf_(prevDate) === 6) ||
          (weekdayOf_(ctxSlot.date) === 6 && !!worked[nextDate] && weekdayOf_(nextDate) === 7));

        /* เสียสุดสัปดาห์สองสัปดาห์ติด — มองย้อนหาวันหยุดที่เคยได้เวร
           ⚠️ ต้องข้ามวันหยุดของ "ก้อนเดียวกัน" (เสาร์คู่กับอาทิตย์ถัดไป)
              ไม่งั้นเสาร์ชนอาทิตย์จะถูกนับเป็นสองสุดสัปดาห์ไปด้วย ซึ่งไม่จริง */
        let consecutiveWeekend = false;
        if (ctxSlot.isWeekend) {
          const wdNow = weekdayOf_(ctxSlot.date);
          // จุดเริ่มของสุดสัปดาห์ก้อนนี้: ถ้าวันนี้เป็นอาทิตย์ ก้อนเริ่มตั้งแต่เสาร์เมื่อวาน
          // ต้องย้อนให้ถึงทั้งเสาร์และอาทิตย์ของสุดสัปดาห์ก่อนหน้า
          //   เสาร์นี้  → เสาร์ที่แล้ว -7, อาทิตย์ที่แล้ว -6
          //   อาทิตย์นี้ → เสาร์ที่แล้ว -8, อาทิตย์ที่แล้ว -7 (ข้ามเสาร์เมื่อวานซึ่งเป็นก้อนเดียวกัน)
          const skip = wdNow === 7 ? 1 : 0;
          for (let back = skip + 1; back <= skip + 7; back++) {
            const d = addDays_(ctxSlot.date, -back);
            if (worked[d] && weekdayOf_(d) >= 6) { consecutiveWeekend = true; break; }
          }
        }
        const slotCtxForThis = Object.assign({}, ctxSlot, {
          pairsUsed: pairsUsed(), pairsAllowed: pairsAllowed,
          weekendQuota: weekendQuota,
          consecutiveDay: consecutiveDay,
          weekendSameBlock: !!weekendSameBlock,
          eveningToMorning: !!eveningToMorning,
          consecutiveWeekend: consecutiveWeekend,
          // ส่วนผสมรายคนใช้ของ live เสมอ แม้ตอนเลือกคนจ่ายข้อสอบ
          // เพราะ "รอบนี้ฉันโดนเย็นกี่ครั้ง" ไม่ได้แยกตามบทบาท
          // ชั้นหลักต้องเป็นชั้นเดียวกับสต๊อกที่ใช้ให้คะแนน ไม่งั้นสองส่วนจะขัดกันเอง
          mine: need === 'dist' ? liveDist[email] : live[email],
          roundShares: need === 'dist' ? distRoundShares : roundShares,
          mineOther: need === 'dist' ? live[email] : null,
          otherShares: need === 'dist' ? roundShares : null,
          roleQuota: need === 'dist' ? distQuota : 0,
          roleDone: need === 'dist' ? Number((liveDist[email] || {}).rTotal || 0) : 0
        });
        return pickScore_(stockForScore, slotCtxForThis);
      };
      if (need === 'dist') {
        // ให้คะแนนด้วยสต๊อกชั้นจ่ายข้อสอบโดยเฉพาะ ไม่ใช่ภาพรวม — กันได้ช่องเดิมซ้ำ ๆ
        cands.sort(function (a, b) {
          return scoreOf(a.email, liveDist[a.email]) - scoreOf(b.email, liveDist[b.email]);
        });
      } else {
        cands.sort(function (a, b) {
          return scoreOf(a.email, a) - scoreOf(b.email, b);
        });
      }
      return cands[0];
    }
    /* ⛔ ไม่มีทางสำรองแล้ว — คนเปิดห้องคุมสอบไม่ได้เด็ดขาด
     *
     * เดิมมีทางสำรอง: ถ้าหาคนคุมไม่ได้จริง ๆ ให้ดึงคนเปิดห้องของวันนั้นมาคุมแทน
     * ตัดออกตามมติ — หน้าที่ของเขาคือ "ดูความเรียบร้อยทั้งวัน" ไม่ใช่ยืนประจำห้องใดห้องหนึ่ง
     * ถ้าเขาเข้าไปคุมห้องหนึ่ง ก็จะไม่มีใครเดินดูห้องที่เหลือ รับของ แก้ปัญหาหน้างาน
     * หรือเปิดห้องให้ช่วงถัดไปของวันนั้น
     *
     * ขาดคนเมื่อไหร่ให้ยก STAFF_SHORT ขึ้นทะเบียนปัญหาตรง ๆ
     * ตัวเลขที่ครบเพราะดึงคนออกจากหน้าที่ ไม่ใช่ตัวเลขที่ใช้ได้จริง
     */
    return null;
  };

  /** บันทึกว่าคนนี้ได้เวรนี้ แล้วอัปเดตสต๊อกทันทีเพื่อให้รอบถัดไปเห็นของจริง */
  const give = function (p, slot, role, alloc, zone) {
    p.total += 1;
    p.round += 1;
    p.jobsToday[slot.date] = (p.jobsToday[slot.date] || 0) + 1;
    if (live[p.email]) {
      const lw = live[p.email];
      if (weekdayOf_(slot.date) >= 6 && !lw.datesWorked[slot.date]) {
        p.weekendThisRound = Number(p.weekendThisRound || 0) + 1;
        lw.weekendThisRound = p.weekendThisRound;
      }
      // เสาร์ชนอาทิตย์เกิดขึ้นจริงเมื่อไหร่ ค่อยตีตรา — ใช้คุมโควตาในรอบถัด ๆ ไป
      const wdNow = weekdayOf_(slot.date);
      if (wdNow === 6 && lw.datesWorked[addDays_(slot.date, 1)]) lw.wkPair = true;
      if (wdNow === 7 && lw.datesWorked[addDays_(slot.date, -1)]) lw.wkPair = true;
      lw.datesWorked[slot.date] = true;  // เผื่อ p เป็น liveDist/obj ชั่วคราว
      (lw.windows[slot.date] = lw.windows[slot.date] || [])
        .push({ from: mins_(slot.start), to: mins_(slot.end) });
      (lw.periodsWorked[slot.date] = lw.periodsWorked[slot.date] || {})[slot.period] = true;
    }
    const wd = weekdayOf_(slot.date);
    const ck = cellKey_(wd, slot.period);
    p.byCell[ck] = (p.byCell[ck] || 0) + 1;
    p.byWeekday[wd] = (p.byWeekday[wd] || 0) + 1;
    p.byPeriod[slot.period] = (p.byPeriod[slot.period] || 0) + 1;
    attachGaps_(p, shares, teamRate);
    if (live[p.email]) {
      const lm = live[p.email];
      lm.rTotal = Number(lm.rTotal || 0) + 1;
      lm.rPer[slot.period] = (lm.rPer[slot.period] || 0) + 1;
      lm.rWd[wd] = (lm.rWd[wd] || 0) + 1;
      lm.rCell[ck] = (lm.rCell[ck] || 0) + 1;
    }
    slot.busy[p.email] = true;
    duties.push({
      email: p.email, date: slot.date, start: slot.start, end: slot.end,
      period: slot.period, weekday: wd, role: role,
      sectionKey: alloc ? alloc.sectionKey : '',
      room: alloc ? alloc.room : '',
      // เวรจ่ายข้อสอบไม่มีห้อง ถ้าไม่บันทึกโซนไว้ จะไม่มีใครรู้ว่าต้องไปส่งตึกไหน
      zone: zone || (alloc ? (alloc.zone || '') : '')
    });
    // ชั้นที่ 2: จ่ายข้อสอบมีสต๊อกของตัวเองแยกต่างหาก อัปเดตคู่กันทุกครั้งที่จ่ายจริง
    // ไม่แตะ rounds/jobsToday ของชั้นนี้ — แค่ byCell/byWeekday/byPeriod/total ก็พอให้
    // gapCell/gapTotal ของเขาสูงขึ้นทันที ทำให้รอบจ่ายข้อสอบถัดไปในรอบเดียวกันเลือกคนอื่นก่อน
    if (role === 'จ่ายข้อสอบ' && liveDist[p.email]) {
      const dp = liveDist[p.email];
      dp.byCell[ck] = (dp.byCell[ck] || 0) + 1;
      dp.byWeekday[wd] = (dp.byWeekday[wd] || 0) + 1;
      dp.byPeriod[slot.period] = (dp.byPeriod[slot.period] || 0) + 1;
      dp.total += 1;
      dp.rTotal = Number(dp.rTotal || 0) + 1;
      dp.rPer[slot.period] = (dp.rPer[slot.period] || 0) + 1;
      dp.rWd[wd] = (dp.rWd[wd] || 0) + 1;
      dp.rCell[ck] = (dp.rCell[ck] || 0) + 1;
      attachGaps_(dp, distShares, distTeamRate);
    }
  };

  /* เวรเปิดห้องมาก่อนเวรอื่นของวันนั้นเสมอ — ให้ jobsToday ของผู้เปิดห้องถูกนับไว้ก่อน
     แล้ว canTakeMoreToday_ จะกันไม่ให้เขาถูกเลือกซ้ำแบบปกติในวันเดียวกันเองโดยไม่ต้องเขียนกฎเพิ่ม

     ⚠️ "1 ใบต่อวัน ลงที่ช่วงแรก" คือ *กติกาการนับ stack* เท่านั้น
        ไม่ได้แปลว่าเขาทำงานแค่ช่วงนั้น — ของจริงเขาเปิดห้องให้ทุกช่วงของวันนั้น
        เวลาใน duty ใบนี้จึงใช้ตอบไม่ได้ว่า "ช่วงอื่นเขาว่าง"
        กฎที่ตามมาอยู่ที่ isOpenerToday(): วันที่เขาเปิดห้อง รับเวรอื่นไม่ได้เลย */
  Object.keys(openerOfDay).forEach(function (date) {
    const email = openerOfDay[date];
    const p = live[email];
    const fp = dayFirstSlot[date];
    if (!p || !fp) return;
    give(p, { date: date, start: fp.start, end: fp.end, period: fp.period, busy: {} },
         'เปิดห้อง', null, fp.zone || '');
  });

  const facWindows = {};   // อีเมลอาจารย์|วันที่ → [{from,to}] ช่วงที่เขาถูกวางไว้แล้ว
  /** อาจารย์คนนี้ถูกวางไว้ที่ห้องอื่นในเวลาที่ทับกันแล้วหรือยัง */
  const facBusyAt_ = function (email, date, start, end) {
    const list = facWindows[email + '|' + date] || [];
    const from = mins_(start), to = mins_(end);
    for (let i = 0; i < list.length; i++) {
      if (timeOverlap_(from, to, list[i].from, list[i].to)) return true;
    }
    return false;
  };

  keys.forEach(function (k) {
    const s = slots[k];
    const wd = weekdayOf_(s.date);
    const slotCtx = {
      date: s.date, period: s.period, weekday: wd, teamRate: teamRate,
      // ⚠️ ต้องมีเวลาจริงติดมาด้วย ไม่ใช่แค่ป้ายช่วง P1/P2/P3
      //    เวรคุมสอบและจ่ายข้อสอบถูกสร้างจาก slotCtx ใบนี้โดยตรง
      //    ถ้าไม่ใส่ เวลาในใบเวรจะว่าง แล้ว dutyWindow_() ฝั่งยกเวรจะถอยไปใช้
      //    เวลามาตรฐานของช่วงแทน ซึ่งผิดทันทีกับวิชาที่อาจารย์เลือกเวลาเอง
      //    (เช่น 12:00–13:30 หรือ 13:00–16:00) และจะไม่มี error อะไรขึ้นเลย
      start: s.start, end: s.end,
      isWeekend: wd >= 6, adjacentSameDay: false, consecutiveDay: false,
      busy: {}
    };

    // ── C1) คนกระจายข้อสอบ — โซนละ 1 คน ──
    s.zoneList.forEach(function (z) {
      if (!z.distRooms.length) return;   // ทั้งโซนไม่มีห้องไหนขอคนส่งข้อสอบ
      /* ผู้ดูแลยกเว้นให้คนเปิดห้องจ่ายข้อสอบวันนี้ → ใช้เขาก่อน
         เพราะเหตุผลของการยกเว้นคือ "ประหยัดคนในวันที่คนไม่พอ"
         ถ้ายกเว้นแล้วไม่ได้ใช้ ก็ไม่ได้ช่วยอะไรเลย */
      const opener = openerOfDay[s.date];
      let p = null;
      /* เงื่อนไขที่ยังต้องผ่าน: ต้องว่างจริง ไม่ถูกจองในช่วงนี้ไปแล้ว และยังทำงานอยู่
         ⚠️ ไม่เช็ก Invig_Eligible เพราะ "จ่ายข้อสอบ" ไม่ใช่ "คุมสอบ" คนละหน้าที่กัน
            คนเปิดห้องบางคนถูกตั้งไว้ว่าคุมสอบไม่ได้ แต่เดินส่งข้อสอบได้ */
      if (opener && openerMayDist(opener, s.date, s.start) && live[opener] &&
          !slotCtx.busy[opener] && !isBlocked_(ctx, opener, s.date, s.period) &&
          String((ctx.settings[opener] || {}).Active).toUpperCase() !== 'FALSE') {
        p = live[opener];
      }
      if (!p) p = choose(slotCtx, 'dist',
        { zone: z.zone, borrowed: z.distRooms.some(function (r) { return r.borrowed; }) });
      if (!p) {
        shortages.push({ code: 'DIST_POOL_SHORT',
          key: s.date + ' ' + s.start + ' โซน ' + z.zone,
          detail: 'ไม่มีคนในกลุ่มจ่ายข้อสอบที่ว่าง ' + s.date + ' ' + s.start + '–' + s.end +
                  ' โซน ' + z.zone });
        return;
      }
      give(p, slotCtx, 'จ่ายข้อสอบ', null, z.zone);
      z.distributor = p.email;
      /* โซนห้องเดียว: คนกระจายส่งข้อสอบจบแล้วก็อยู่คุมห้องนั้นต่อได้เลย
         ⚠️ นับเป็น 1 เวรเท่านั้น — เขาได้ใบ "จ่ายข้อสอบ" ใบเดียว ไม่มีใบคุมสอบซ้อน
            เพราะเป็นงานต่อเนื่องในห้องเดียวกัน ไม่ใช่สองงาน
         ⚠️ ถ้านักศึกษาน้อยจนอาจารย์คนเดียวก็ครบโควตาแล้ว เขาไม่ได้ช่วยอะไรเลย
            (staffNeeded_ คืน 0 เท่ากันทั้งคู่) จึงห้ามติดป้ายว่าเขาช่วยคุม
            ไม่งั้นรายงานจะบอกว่ามีคนคุม 2 คน ทั้งที่จริงมีอาจารย์คนเดียว */
      if (z.canAlsoInvigilate && z.distRooms.length === 1) {
        const r0 = z.distRooms[0];
        const nFac = r0.hasFaculty ? 1 : 0;
        const withoutHim = staffNeeded_(r0.students, nFac, 0);
        const withHim = staffNeeded_(r0.students, nFac, 1);
        r0.staffNeeded = withHim;
        if (withHim < withoutHim) r0.distHelps = p.email;
      }
    });

    // ── C2) คนคุมสอบ ──
    const allRooms = [];
    s.zoneList.forEach(function (z) {
      z.rooms.forEach(function (r) { allRooms.push(r); });
    });

    // อาจารย์คนหนึ่งอยู่ได้ห้องเดียวต่อช่วง แม้จะเป็นเจ้าของหลายตอนที่สอบพร้อมกัน
    // ห้องที่เหลือของเขาต้องเปลี่ยนเป็นให้พนักงานคุมแทน ไม่ใช่นับว่ามีอาจารย์อยู่
    // ⚠️ ต้องดู "เวลาจริง" ทั้งวัน ไม่ใช่แค่ภายในช่วงเดียวกัน
    //    ตอนนี้มีช่วงที่คาบเกี่ยวกันได้ เพราะอาจารย์เลือกเวลาเองได้
    //    (22 ต.ค. มีทั้ง 12:00–15:00 และ 13:00–16:00 — คนละช่วง แต่เวลาทับกันจริง)
    allRooms.forEach(function (r) {
      if (!r.hasFaculty || !r.facultyEmail) return;
      if (facBusyAt_(r.facultyEmail, s.date, s.start, s.end)) {
        r.hasFaculty = false;
        r.staffNeeded = staffNeeded_(r.students, 0, r.distHelps ? 1 : 0);
        shortages.push({ code: 'FACULTY_DOUBLE_BOOKED', key: r.facultyEmail + '@' + s.date,
          detail: r.facultyEmail + ' เป็นเจ้าของหลายตอนที่สอบพร้อมกัน ' +
                  s.date + ' ' + s.start + '–' + s.end + ' · ห้อง ' + r.room +
                  ' (' + r.sectionKey + ') จึงต้องใช้พนักงานคุมแทน' });
        return;
      }
      (facWindows[r.facultyEmail + '|' + s.date] =
        facWindows[r.facultyEmail + '|' + s.date] || [])
        .push({ from: mins_(s.start), to: mins_(s.end) });
    });

    /**
     * ⭐ ห้องที่ "หาคนได้ยากกว่า" ต้องได้เลือกก่อน
     *
     * ห้องที่ตึกคณะอื่นมีคนที่รับได้น้อยกว่าห้องในตึกเรา — คนเปิดห้องของวันนั้นไปไม่ได้
     * ถ้าปล่อยให้จัดทีหลังตามจำนวนคนที่ต้องการ พอถึงคิวมันคนก็หมดพอดี แล้วฟ้องว่าขาดคน
     * ทั้งที่ถ้าสลับลำดับก็จัดได้ครบ (ของจริง 27 ต.ค. ต้องการ 32 มีคนพอดี 32
     *  แต่ 1 ในนั้นคือคนเปิดห้อง ซึ่งรับได้เฉพาะห้องในตึกเรา)
     *
     * เรียงห้องตึกอื่นก่อน แล้วค่อยเรียงตามจำนวนคนที่ต้องการเหมือนเดิม
     * ห้องในตึกเราจึงไปตกอยู่ท้ายแถว ซึ่งเป็นที่ที่ทางสำรอง "ดึงคนเปิดห้องมาช่วย"
     * ใช้ได้ถูกต้องตามกติกา
     */
    allRooms.sort(function (a, b) {
      const aw = (a.borrowed ? 0 : 1) - (b.borrowed ? 0 : 1);
      if (aw !== 0) return aw;
      return b.staffNeeded - a.staffNeeded;
    });

    /* ⭐ คนที่ผู้ดูแล "ตกลงไว้แล้ว" กับตอนนั้น — ต้องได้ลงตามนั้น ไม่ให้ระบบเลือกใหม่
       มีไว้เพราะบางครั้งมีการคุยกับเจ้าตัวไปแล้วนอกระบบ ถ้าระบบจ่ายให้คนอื่น
       คำที่ให้ไว้กับเขาจะเสียเปล่า และคนที่เตรียมใจไว้แล้วจะงง
       ⚠️ ล็อกคนไม่ลบกฎเหล็ก — ยังต้องว่างจริง ไม่ติดเวรอื่น ไม่ใช่คนเปิดห้องวันนั้น
          ติดข้อไหนต้องยกขึ้นทะเบียนปัญหา ไม่ใช่เงียบแล้วหาคนอื่นแทน */
    const lockLeft = {};
    Object.keys(ctx.staffLocks || {}).forEach(function (sk) {
      lockLeft[sk] = (ctx.staffLocks[sk] || []).slice();
    });
    const takeLocked = function (r) {
      const q = lockLeft[r.sectionKey];
      if (!q || !q.length) return null;
      while (q.length) {
        const email = String(q.shift()).toLowerCase();
        const p = live[email];
        const why = !p ? 'ไม่อยู่ในกลุ่มที่รับเวรได้'
          : isBlocked_(ctx, email, s.date, s.period) ? 'แจ้งไม่ว่างช่วงนี้ไว้'
          : slotCtx.busy[email] ? 'ได้เวรอื่นในช่วงนี้ไปแล้ว'
          : isOpenerToday(email, s.date) ? 'วันนี้เป็นคนเปิดห้อง'
          : busyAt(email, s.date, s.start, s.end) ? 'ชนเวลากับเวรใบอื่น'
          : String((ctx.settings[email] || {}).Invig_Eligible).toUpperCase() === 'FALSE'
            ? 'ไม่ได้อยู่ในกลุ่มคุมสอบ' : '';
        if (!why) return p;
        shortages.push({ code: 'STAFF_LOCK_UNUSABLE', key: r.sectionKey + '@' + email,
          detail: 'ผู้ดูแลล็อก ' + email + ' ไว้กับ ' + r.sectionKey + ' ' +
                  s.date + ' ' + s.start + '–' + s.end + ' แต่ลงให้ไม่ได้: ' + why });
      }
      return null;
    };

    allRooms.forEach(function (r) {
      for (let i = 0; i < r.staffNeeded; i++) {
        const p = takeLocked(r) ||
                  choose(slotCtx, 'invig', { zone: r.zone, borrowed: !!r.borrowed });
        if (!p) {
          shortages.push({ code: 'STAFF_SHORT',
            key: r.sectionKey + '@' + r.room,
            detail: 'คนคุมสอบไม่พอ ' + s.date + ' ' + s.start + '–' + s.end +
                    ' ห้อง ' + r.room + ' (' + r.sectionKey + ') ขาดอีก ' +
                    (r.staffNeeded - i) + ' คน' });
          break;
        }
        give(p, slotCtx, 'คุมสอบ', r);
      }
      // อาจารย์เจ้าของวิชาได้เวรของตัวเอง — ไม่ผ่าน optimizer และไม่นับเป็นภาระที่จัดให้
      if (r.hasFaculty && r.facultyEmail) {
        duties.push({
          email: r.facultyEmail, date: s.date, start: s.start, end: s.end,
          period: s.period, weekday: wd, role: 'อาจารย์คุมวิชาตนเอง',
          sectionKey: r.sectionKey, room: r.room, zone: r.zone || ''
        });
      }
    });
  });

  return { duties: duties, shortages: shortages, baseCap: baseCap, totalNeed: totalNeed };
}

/* ══════════════════════════════════════════════════════════════
   D+E) เปิดห้อง และเขียนผล
   ══════════════════════════════════════════════════════════════ */
function planOpeners_(ctx, slots) {
  const dates = {};
  Object.keys(slots).forEach(function (k) { dates[slots[k].date] = 1; });
  const openers = Object.keys(ctx.settings).filter(function (e) {
    return String(ctx.settings[e].Opener_Rotation).toUpperCase() === 'TRUE';
  }).sort();
  return proposeOpenerRotation_(Object.keys(dates).sort(), openers);
}

/**
 * จัดร่างตารางเวรทั้งรอบ
 * ปลอดภัยที่จะกดซ้ำ — ของเดิมไม่ถูกลบ แต่ถูกตีตราว่าถูกแทนที่ด้วยร่างรุ่นใหม่
 */
function runOptimizer(sessionId) {
  const session = sessionId || DEFAULT_SESSION;
  const who = Session.getActiveUser().getEmail() || 'web';
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const db = getDb_();
    const sess = readSheet_(db, 'Sessions').filter(function (r) {
      return String(r.Session_ID).trim() === session;
    })[0];
    if (!sess) throw new Error('ไม่พบรอบสอบ ' + session);
    const status = String(sess.Status || '');
    if (['Locked', 'Swap', 'Final', 'Closed'].indexOf(status) >= 0)
      throw new Error('รอบนี้ล็อกร่างไปแล้ว (สถานะ ' + status + ') จัดร่างใหม่ไม่ได้\n\n' +
                      'ถ้าต้องแก้จริง ต้องปลดล็อกก่อน ซึ่งจะทำให้ stack ของรอบนี้ถูกคำนวณใหม่');

    // ปัญหาระดับห้ามไปต่อ ต้องเคลียร์ก่อนเสมอ ไม่งั้นร่างที่ได้จะอิงข้อมูลผิด
    assertNoBlockers_(session);

    const ctx = optimizeContext_(session);
    if (!ctx.sections.length) throw new Error('ยังไม่มีตอนที่เข้าสอบกลางในรอบนี้ — ต้องผ่านด่านแรกก่อน');
    if (!ctx.rooms.length) throw new Error('รอบนี้ยังไม่มีห้องสอบ — ไปตั้งที่หน้าจัดการห้องก่อน');

    const roomPlan = planRooms_(ctx);
    const slots = planDistributors_(roomPlan.allocations);
    const assign = assignDuties_(ctx, slots);
    const openers = planOpeners_(ctx, slots);

    // ── เขียนผล ──
    const version = currentDraftVersion_(session) + 1;
    const old = readSheet_(db, 'Duties').filter(function (r) {
      return String(r.Session_ID).trim() === session && String(r.Status) !== 'ยกเลิก';
    }).map(function (r) { return String(r.Duty_ID); });
    if (old.length) supersedeDuties_(session, old, 'จัดร่างใหม่ รุ่นที่ ' + version, {});

    const stamp = now_();
    let seq = 0;
    const dutyRows = assign.duties.map(function (d) {
      seq++;
      return ['DTY-' + session + '-' + ('000000' + seq).slice(-6), session,
              d.date, d.start, d.end, d.period, d.weekday, d.role,
              d.sectionKey, d.room, d.zone || '', d.email, 'รอยืนยัน', 'draft',
              version, '', '', stamp];
    });
    if (dutyRows.length) {
      const sh = db.getSheetByName('Duties');
      sh.getRange(sh.getLastRow() + 1, 1, dutyRows.length, dutyRows[0].length)
        .setValues(dutyRows);
    }

    writeSessionSheet_(db, 'Room_Assignments', SCHEMA.Room_Assignments.headers,
      roomPlan.allocations.map(function (a) {
        return [session, a.sectionKey, a.course, a.sec, a.lab, a.room, a.zone,
                a.seq, a.date, a.start, a.end, a.students, a.idFrom, a.idTo,
                a.hasFaculty ? 'TRUE' : 'FALSE', a.staffNeeded, who, stamp];
      }), session, ['Student_ID_From', 'Student_ID_To', 'Start_Time', 'End_Time']);

    // ── ตอนที่ถูกรวมเพราะอาจารย์คนเดียวกัน — เก็บรายละเอียดตอนย่อยไว้เฉพาะออกรายงาน ──
    const mergeRows = [];
    Object.keys(ctx.facultyMergeMap || {}).forEach(function (mergedKey) {
      ctx.facultyMergeMap[mergedKey].forEach(function (subKey) {
        const info = ctx.origSectionInfo[subKey] || {};
        mergeRows.push([session, mergedKey, subKey, info.course || '', info.sec || '',
                        info.title || '', info.students || 0, version, stamp]);
      });
    });
    writeSessionSheet_(db, 'Section_Merges', SCHEMA.Section_Merges.headers,
      mergeRows, session, ['Merged_Key', 'Sub_Key', 'Sub_Course', 'Sub_Sec']);

    // ── ผังที่นั่งรายคน ──
    // เรียงรหัสนักศึกษาจากน้อยไปมากภายในตอน แล้วตัดเข้าห้องตามลำดับที่ splitStudents_ แบ่งไว้
    // (ห้องเรียงตามชั้น→รหัสห้อง เด็กรหัสติดกันจึงได้อยู่ห้องใกล้กัน)
    // เขียนเฉพาะตอนที่มีรายชื่อจริงจากทะเบียน — ตอนที่ใช้ตัวแทนจะข้าม ไม่เดาเลขรหัส
    const seatRows = [];
    let noRoster = 0;
    roomPlan.allocations.forEach(function (a) {
      if (!a.hasRealIds) { noRoster++; return; }
      a.seats.forEach(function (st, i) {
        seatRows.push([session, a.sectionKey, a.course, a.sec, a.room, i + 1,
                       String(st.id), String(st.name || ''), String(st.sname || ''),
                       a.date, a.start, stamp]);
      });
    });
    writeSessionSheet_(db, 'Seat_Assignments', SCHEMA.Seat_Assignments.headers,
      seatRows, session, ['Section_Key', 'Course_Code', 'Sec', 'Room_Code',
                          'Student_ID', 'Exam_Date', 'Start_Time']);

    writeSessionSheet_(db, 'Room_Openers', SCHEMA.Room_Openers.headers,
      openers.map(function (o) {
        return [session, o.date, weekdayOf_(o.date), o.email, '', 'สลับวันอัตโนมัติ', who, stamp];
      }), session, []);

    // ── ปัญหาที่เจอ ต้องขึ้นทะเบียน ไม่ใช่เงียบ ──
    // ปิดปัญหาเดิมของขั้นนี้ก่อน แล้วค่อยยกของรอบใหม่ขึ้น ไม่งั้นจะค้างสะสม
    // ใช้รหัสกลางที่ทะเบียนปัญหารู้จักอยู่แล้ว ไม่ตั้งรหัสใหม่เอง
    ['ROOM_SEATS_SHORT', 'STAFF_SHORT', 'DIST_POOL_SHORT', 'ETL_NO_SCHEDULE',
     'ETL_STUDENTS_MISSING', 'FACULTY_DOUBLE_BOOKED'].forEach(function (c) {
      try { resolveIssues_(session, c); } catch (e) { Logger.log('resolve ' + c + ': ' + e.message); }
    });
    const ENTITY = { ROOM_SEATS_SHORT: 'slot', STAFF_SHORT: 'slot',
                     DIST_POOL_SHORT: 'slot', ETL_NO_SCHEDULE: 'section',
                     ETL_STUDENTS_MISSING: 'section', FACULTY_DOUBLE_BOOKED: 'person' };
    roomPlan.problems.concat(assign.shortages).forEach(function (p) {
      try { raiseIssue_(session, p.code, ENTITY[p.code] || 'section', p.key, p.detail); }
      catch (e) { Logger.log('raiseIssue skipped ' + p.code + ': ' + e.message); }
    });

    bumpLiveStamp_('runOptimizer ' + session);
    audit_(who, 'runOptimizer', session, '',
           'ร่างรุ่นที่ ' + version + ' · เวร ' + dutyRows.length + ' ใบ · ห้อง ' +
           roomPlan.allocations.length + ' รายการ · ที่นั่ง ' + seatRows.length +
           ' คน · ปัญหา ' +
           (roomPlan.problems.length + assign.shortages.length) + ' เรื่อง');

    return {
      session: session, version: version,
      duties: dutyRows.length,
      allocations: roomPlan.allocations.length,
      seats: seatRows.length,
      seatsSkipped: noRoster,
      slots: Object.keys(slots).length,
      openers: openers.length,
      staffNeeded: assign.totalNeed,
      perPersonCap: assign.baseCap,
      problems: roomPlan.problems.concat(assign.shortages),
      supersededOld: old.length
    };
  } finally {
    lock.releaseLock();
  }
}

/** ปุ่มจัดร่างในหน้าเว็บ */
function apiRunOptimizer(viewAs, sessionId) {
  return guardCap_('etl', function () {
    assertCanAct_(viewAs, 'runOptimizer');
    return runOptimizer(sessionId);
  });
}

/** ดูผลก่อนกดจริง — คำนวณเหมือนกันทุกอย่าง แต่ไม่เขียนอะไรลงชีตเลย */
function apiPreviewOptimizer(viewAs, sessionId) {
  return guardCap_('etl', function () {
    requireUser_();
    const session = sessionId || DEFAULT_SESSION;
    const ctx = optimizeContext_(session);
    const roomPlan = planRooms_(ctx);
    const slots = planDistributors_(roomPlan.allocations);
    const assign = assignDuties_(ctx, slots);

    const byPerson = {};
    assign.duties.forEach(function (d) {
      if (d.role === 'อาจารย์คุมวิชาตนเอง') return;
      byPerson[d.email] = (byPerson[d.email] || 0) + 1;
    });
    const counts = Object.keys(byPerson).map(function (e) { return byPerson[e]; });

    let seatCount = 0, seatSkipped = 0;
    roomPlan.allocations.forEach(function (a) {
      if (a.hasRealIds) seatCount += a.seats.length; else seatSkipped++;
    });

    return {
      session: session, dryRun: true,
      slots: Object.keys(slots).length,
      allocations: roomPlan.allocations.length,
      seats: seatCount, seatsSkipped: seatSkipped,
      duties: assign.duties.length,
      staffNeeded: assign.totalNeed,
      perPersonCap: assign.baseCap,
      peopleUsed: Object.keys(byPerson).length,
      minPerPerson: counts.length ? Math.min.apply(null, counts) : 0,
      maxPerPerson: counts.length ? Math.max.apply(null, counts) : 0,
      problems: roomPlan.problems.concat(assign.shortages)
    };
  });
}
