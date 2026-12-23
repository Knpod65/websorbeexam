/**
 * Optimizer.js — กติกาการจัดห้องและจัดคนคุมสอบ (อ้างอิง EMS v17 + ที่ตกลงเพิ่มเติม)
 *
 * ไฟล์นี้เก็บ "กฎ" ไว้เป็นค่าคงที่และฟังก์ชันบริสุทธิ์ก่อน ยังไม่ใช่ตัวจัดร่างเต็ม
 * เพื่อให้กฎมีที่อยู่ถาวรในโค้ด ไม่ต้องไปงมในบทสนทนา
 *
 * เป้าหมาย 2 อย่างพร้อมกัน
 *   1. ใช้ห้องน้อยที่สุดเท่าที่จำเป็น
 *   2. เรียกพนักงานมาคุมน้อยที่สุด
 */

/* ══════════════════════════════════════════════════════════════
   A) ค่าคงที่ของกติกา
   ══════════════════════════════════════════════════════════════ */

/**
 * ธงเตือน "สัดส่วนเบ้" ขึ้นเมื่อช่องที่เบ้ที่สุดต่างจากไม้บรรทัดเกินกี่ใบ
 * ⚠️ ใช้กับ "พนักงาน" เท่านั้น (ผู้ดูแลยืนยัน 2026-12-11) — อาจารย์มีแต่เวรคุมวิชาตัวเอง 1–2 ใบ
 *    รูปร่างของสัดส่วน 7 วัน × 3 ช่วงจึงไม่มีความหมาย และระบบไม่เคยจ่ายเวรเพิ่มให้อาจารย์
 *    ติดธงไปก็ไม่มีอะไรให้แก้ · ตัวกรองอยู่ที่ Api.js (skewWatched / skewFlag) ที่เดียว
 */
const OPT_SKEW_FLAG_GAP = 1.5;

const OPT = {
  /**
   * เผื่อที่นั่งว่างต่อห้อง — หักออกจาก Exam_Capacity ตรง ๆ
   *
   * ⭐ เป็น "ที่เผื่อ" ไม่ใช่เพดานจริงของห้อง
   * เพดานจริงคือ Exam_Capacity ห้ามเกินเด็ดขาดไม่ว่ากรณีใด
   * ที่เผื่อ 2 มีไว้กันเหตุหน้างาน (โต๊ะเสีย · ย้ายที่นั่งกะทันหัน · นักศึกษาเพิ่ม)
   *
   * มติผู้ดูแล 25 ก.ย. 69: **ถ้าจำเป็นจริง ๆ ยอมกินที่เผื่อได้ ขอแค่ไม่เกินความจุห้อง**
   * ใช้เป็น "ทางสำรองชั้นสุดท้าย" เท่านั้น — ลองแบบมีที่เผื่อครบให้หมดก่อนเสมอ
   * ทุกครั้งที่ต้องกินที่เผื่อ จะถูกบันทึกไว้ให้เห็นว่าห้องไหน กินไปกี่ที่
   */
  SEAT_BUFFER: 2,

  /**
   * ⭐ ความเป็นธรรมของคนใหม่
   * ปัญหา: คนเพิ่งเข้ามามี stack = 0 ถ้าจัดเวรโดยเรียง "ใครสะสมน้อยสุดได้ก่อน"
   *        คนใหม่จะโดนเทงานทั้งรอบจนกว่าจะไล่ทันคนเก่า ซึ่งไม่ยุติธรรมกับเขา
   *        แต่ถ้าเว้นให้คนใหม่ ก็ไม่ยุติธรรมกับคนเก่าอีก
   * วิธีแก้: ไม่ตัดสินด้วย "ยอดสะสมดิบ" แต่ตัดสินด้วย "อัตราต่อรอบ"
   *        และให้คนที่ยังมีข้อมูลน้อย ถ่วงเข้าหาค่ากลางของทีมก่อน
   *        คนใหม่เอี่ยมจึงเริ่มต้นที่ "เท่าค่ากลางพอดี" ไม่ใช่ศูนย์
   *        พอผ่านไปหลายรอบ ข้อมูลจริงของเขาจะกลบค่ากลางไปเอง
   */
  NEWCOMER_PRIOR_ROUNDS: 2,

  /** กี่รอบแรกที่ถือว่ายังใหม่ — ใช้ติดป้ายในรายงานเท่านั้น ไม่ใช่เพดานอีกแล้ว */
  NEWCOMER_GRACE_ROUNDS: 2,

  /**
   * ⭐ คนใหม่ไม่มีเพดานพิเศษแล้ว
   * เดิม: คนใหม่ห้ามเกินเพดานพื้นฐาน (คนเก่าเกินได้ 1 ใบ) — เป็นกฎแข็งที่กำหนดว่า
   *       คนใหม่ "ต้องได้เท่าไหร่" ซึ่งไปขวางเงื่อนไขอื่นและทำให้บางช่วงจัดคนไม่ครบ
   * ตอนนี้: คนใหม่เดินตามเงื่อนไขเดียวกับทุกคน จะได้กี่ใบก็ได้ตามที่เงื่อนไขพาไป
   *       ความเป็นธรรมของเขามาจาก NEWCOMER_PRIOR_ROUNDS (เริ่มที่ค่ากลางทีม ไม่ใช่ศูนย์)
   *       ไม่ใช่จากการล็อกตัวเลข
   * ช่วงนี้คือ "ช่วงที่จากการศึกษาข้อมูลจริงแล้วออกมาโอเค" ไว้ใช้อ่านผลเฉย ๆ
   * ไม่ได้บังคับ ไม่ได้เตือน ออกนอกช่วงนี้ไม่ถือว่าผิด
   */
  NEWCOMER_OK_RANGE: { min: 2, max: 4 },

  /**
   * น้ำหนักของแต่ละแกนตอนเลือกคน — ทุกแกนอยู่ในหน่วย "จำนวนใบ" เท่ากันแล้ว
   * ตัวเลขนี้จึงเป็น "ลำดับความสำคัญ" ล้วน ๆ ไม่ใช่การแปลงหน่วย
   *
   *   cell    ช่อง วันในสัปดาห์ × ช่วงเวลา — ละเอียดที่สุด ให้น้ำหนักสูงสุด
   *   weekday วันในสัปดาห์
   *   period  ช่วงเวลา
   *   total   ภาพรวมทั้งหมด — ต้องมีน้ำหนักพอจะพลิกผลได้
   *           ถ้าตั้งต่ำไป คนที่งานล้นแล้วจะยังได้เวรอีก เพราะบังเอิญมีช่องที่เขาว่าง
   *
   * ค่าที่ใช้อยู่ผ่านชุดทดสอบใน _tests/fairness.test.js แล้ว
   * ถ้าปรับ ต้องรันเทสต์ซ้ำเสมอ
   */
  FAIR_WEIGHT: { cell: 40, weekday: 12, period: 8, total: 10 },

  /**
   * ⭐ ส่วนผสมของแต่ละคน "ภายในรอบนี้" — คนละเรื่องกับ FAIR_WEIGHT
   *
   * FAIR_WEIGHT เทียบคนกับไม้บรรทัดของทีมข้ามรอบ ตอบคำถามว่า
   * "เขาได้มากหรือน้อยกว่าที่ควร" — ตอบได้ดี แต่ตอบอีกคำถามไม่ได้เลยคือ
   * "ของที่เขาได้ กระจุกอยู่ที่เดิมหรือเปล่า"
   *
   * คนที่ได้ 5 ใบ เป็นเย็น 4 ใบ กับคนที่ได้ 5 ใบ กระจาย P1/P2/P3
   * มียอดรวมเท่ากัน ส่วนต่างภาพรวมเท่ากัน แต่ชีวิตไม่เหมือนกันเลย
   * และคนแรกคือคนที่จะมาบ่นทีหลัง
   *
   * SPREAD จึงวัด "ส่วนผสมของเขาเอง" เทียบกับ "ส่วนผสมของงานที่มีจริงในรอบนี้"
   *   งานรอบนี้เป็นเย็น 30% → ของเขาก็ควรเป็นเย็นราว 30%
   *   เกินเท่าไหร่ = โทษ · ยังไม่ถึง = แต้มบวก (ดึงให้ไปเติมช่องที่เขายังไม่มี)
   *
   * น้ำหนัก period สูงสุดในสามแกน เพราะ "เวลาในวัน" คือสิ่งที่คนรู้สึกที่สุด
   * เช้า/บ่าย/เย็น กระทบการเดินทาง มื้ออาหาร และเรื่องที่บ้านคนละแบบกัน
   * ส่วน weekday/cell ตามมา เพื่อไม่ให้กระจายเวลาได้แต่ไปกระจุกที่วันเดิม
   */
  SPREAD: { period: 30, weekday: 16, cell: 12, CAP: 2.3, OTHER: 0.5 },
  // เพดานรวมของสามแกน = 2.3 x (30+16+12) = 133 ตั้งใจให้ต่ำกว่า WEEKEND_NEW_BLOCK (140)
  // เพื่อรักษาลำดับที่ตกลงกันไว้: เรื่องวันหยุดสำคัญกว่าเรื่องส่วนผสมเสมอ
  // ไม่ว่าส่วนผสมจะเบ้แค่ไหน ก็ห้ามดันให้ใครไปเสียสุดสัปดาห์เพิ่ม

  /**
   * 1 ตอน = 1 ห้อง เป็นค่าเริ่มต้น
   * ไม่รวมหลายตอนของวิชาเดียวกันไว้ห้องเดียว แม้จะพอดีก็ตาม
   * (EMS v17 ยอมให้รวมได้ แต่ที่นี่ตั้งใจไม่รวม เพราะคุมง่ายกว่าและแยกข้อสอบชัดกว่า)
   */
  MERGE_SECTIONS_OF_SAME_COURSE: false,

  /** รวม 2 วิชาในห้องเดียว ทำได้เฉพาะที่ Admin สั่งเป็นราย ๆ เท่านั้น */
  ALLOW_CROSS_COURSE_MERGE: 'manual-only',

  /** ตอน optimize: 1 คน = 1 งานต่อวัน เป็นกฎแข็ง */
  MAX_DUTIES_PER_DAY_OPTIMIZE: 1,

  /**
   * ตอนยกเวร: ไม่บังคับกฎของ optimizer
   * เพราะเป็นความสมัครใจ ผู้รับประเมินเองว่าไหว และมีคนอนุมัติอีกชั้น
   * ม็อคอัพเตือนเหลืองเมื่อจะครบ 3 ช่วงในวันเดียว แต่ไม่ห้าม
   */
  MAX_DUTIES_PER_DAY_SWAP: 3,

  /**
   * ระยะห่างของงาน — soft ทั้งหมด ยกเว้นได้เมื่อไม่เหลือใครจริง ๆ
   *
   * หน่วยเทียบกับ FAIR_WEIGHT.cell = 40 (= ความเหลื่อม 1 ใบในช่องเดียวกัน)
   *
   * ลำดับที่ต้องการ (มติล่าสุด) เรียงจากแย่สุด:
   *   1. เสาร์ชนอาทิตย์ในก้อนเดียวกัน   140 + 260 = 400  ⟵ หนักสุด
   *   2. เสียวันหยุดสองสุดสัปดาห์      140 + 140 + 60 = 340
   *   3. เย็นแล้วเช้าวันถัดไป           80 + 120 = 200
   *   4. วันธรรมดาติดกันเฉย ๆ                     80
   *
   * ⚠️ ข้อ 1 ต้องแพงกว่าข้อ 2 "เมื่อคิดยอดรวมของคนคนนั้น" ไม่ใช่เทียบแต้มเดี่ยว ๆ
   *    เพราะคนที่โดนสองสุดสัปดาห์จ่าย WEEKEND_NEW_BLOCK สองครั้ง
   *    สูตร: NEW + SAME > NEW + NEW + CONSECUTIVE_WEEKEND
   *          → SAME > NEW + CONSECUTIVE_WEEKEND (260 > 140 + 60 ✓)
   */
  PENALTY: {
    ADJACENT_PERIOD_SAME_DAY: 100,   // สองช่วงในวันเดียวกัน — ตอน optimize เป็นกฎแข็งอยู่แล้ว
                                     // ที่ MAX_DUTIES_PER_DAY_OPTIMIZE = 1 ค่านี้จึงมีผลกับการยกเวร
    CONSECUTIVE_DAY: 80,             // ทำงานสองวันติด (ทุกกรณี)
    EVENING_TO_MORNING: 120,         // เมื่อวานได้เย็น แล้ววันนี้ได้เช้า — บวกทับ CONSECUTIVE_DAY
                                     // เลิกงาน 18:30 แล้วต้องมาเปิดงาน 08:00 เหลือพักไม่ถึง 14 ชม.
                                     // ถ้าเลี่ยงวันติดกันไม่ได้จริง ๆ อย่างน้อยอย่าให้เป็นคู่นี้
    WEEKEND_NEW_BLOCK: 140,          // วันแรกของสุดสัปดาห์ที่ยังไม่เคยเสีย
    WEEKEND_SAME_BLOCK: 260,         // อีกวันของสุดสัปดาห์เดิม = เสาร์ชนอาทิตย์ — หนักสุดตามมติ
    WEEKEND_SAME_BLOCK_OVER_CAP: 500,// เกินโควตาคนที่ยอมให้ได้เสาร์ชนอาทิตย์แล้ว
    WEEKEND_HEAVY: 40,               // สัดส่วนเสาร์-อาทิตย์ ≥ 40% ของประวัติสะสม
    WEEKEND_OVER_QUOTA: 600,         // เกินโควตาวันหยุดต่อคนของรอบนี้ — แพงกว่าทุกเคส
                                     // กันคนที่โดนวันหยุด 3 จาก 4 วัน ทั้งที่ยังมีคนอื่นว่างอยู่
    CONSECUTIVE_WEEKEND: 60,         // เปิดสุดสัปดาห์ก้อนที่สอง — บวกทับ WEEKEND_NEW_BLOCK
    // เกินโควตาเวร "เฉพาะบทบาท" ของรอบนี้ (ตอนนี้ใช้กับจ่ายข้อสอบ)
    // กลุ่มจ่ายข้อสอบเล็กมาก (9 คน / 22 ใบ) ถ้าปล่อยให้แกนส่วนต่างตัดสินอย่างเดียว
    // คนที่บังเอิญว่างช่วงแรก ๆ จะกวาดไปก่อน จนคนท้ายแถวเหลือ 0 ใบ
    // ราคานี้แรงพอจะดันให้คนที่ยังไม่ครบโควตาได้ก่อนเสมอ แต่ไม่ถึงขั้นห้าม
    // ถ้าไม่เหลือใครจริง ๆ ก็ยังรับเกินได้ ดีกว่าปล่อยให้ไม่มีคนส่งข้อสอบ
    ROLE_EACH: 80,
    ROLE_BALANCE_MAX: 240,
    // ⭐ กันคิวไว้ให้คนที่ตามหลังใน "กลุ่มเฉพาะบทบาท" (ตอนนี้ใช้กับจ่ายข้อสอบ)
    // ปัญหาที่เจอจริงรอบ 2/2569: พนักงานใหม่สองคนตามหลังกลุ่มจ่ายข้อสอบอยู่มาก
    // คะแนนตอนเลือกคนจ่ายก็ชนะอยู่แล้ว แต่ไม่เคยได้คิว เพราะชั้นคุมสอบของวันก่อนหน้า
    // ดึงเขาไปจนเต็มเพดานเวรของรอบ พอถึงใบจ่ายวันหลังก็ไม่เหลือช่องให้รับ
    // ค่านี้ทำให้ตอนเลือก "คนคุมสอบ" ถอยคนกลุ่มนี้ไว้ก่อน เพื่อเก็บช่องไว้รับใบจ่าย
    // ⚠️ เป็นแค่ลำดับการเลือก ไม่ใช่การห้าม และไม่แตะกติกาการนับเวรใด ๆ
    //    เวรรวมต่อคนยังคิดด้วยไม้บรรทัดเดิม เปลี่ยนแค่ "ส่วนผสม" ของเวรที่ได้
    //    ถ้าไม่เหลือใครคุมสอบจริง ๆ เขาก็ยังถูกเลือกได้ ดีกว่าปล่อยห้องว่าง
    ROLE_RESERVE: 40,
    ROLE_RESERVE_MAX: 120
  },
  WEEKEND_HEAVY_THRESHOLD: 0.40,

  /**
   * ⭐ จุดสมดุลระหว่าง "เสาร์ชนอาทิตย์" กับ "เสียสองสุดสัปดาห์"
   *
   * เลี่ยงทั้งสองอย่างพร้อมกันไม่ได้ เป็นข้อจำกัดเชิงจำนวนล้วน ๆ:
   * วันหยุดมีไม่กี่วันแต่ต้องใช้เวรเยอะ คนจำนวนหนึ่งต้องรับวันหยุด 2 วันแน่นอน
   * เหลือแค่ให้เลือกว่า 2 วันนั้นจะอยู่ "ก้อนเดียวกัน" หรือ "คนละก้อน"
   *
   * ค่านี้คือสัดส่วนคนที่ยอมให้รับเสาร์ชนอาทิตย์ได้ เทียบกับคนที่คุมสอบได้ทั้งหมด
   * เกินจากนั้นระบบจะพลิกไปใช้วิธีกระจายคนละสุดสัปดาห์แทน
   *   0    = ไม่ยอมให้มีเสาร์ชนอาทิตย์เลย → ไปโผล่เป็นเสียสองสุดสัปดาห์แทนหมด
   *   1    = ยอมได้ทุกคน → เสียสองสุดสัปดาห์เป็น 0 แต่เสาร์ชนอาทิตย์พุ่ง
   * ปรับค่านี้ค่าเดียวก็เลื่อนจุดสมดุลได้ ไม่ต้องไปยุ่งกับแต้มโทษ
   */
  WEEKEND_PAIR_CAP_RATIO: 0.35,

  /**
   * ⛔ คนเปิดห้องอยู่ประจำตึกที่ตัวเองเปิดในวันนั้น
   *
   * true  = ห้ามดึงไปคุมสอบที่ตึกอื่นในวันเดียวกัน แม้จะคนละช่วงเวลาก็ตาม
   *         ถ้าขาดคนก็ให้ฟ้อง STAFF_SHORT ตรง ๆ จะได้รู้ว่าต้องขอคนเพิ่มจากที่ไหน
   * false = ดึงข้ามตึกได้ ขอแค่ไม่ชนเวลากัน
   *
   * ⚠️ "ชนเวลาเดียวกัน" เป็นกฎแข็งเสมอ ไม่เกี่ยวกับค่านี้ — อยู่สองที่พร้อมกันไม่ได้
   */
  OPENER_STAYS_IN_OWN_BUILDING: true,

  /** คนที่ยังไม่เคยได้ช่วงเช้าเลย ต้องได้ก่อนเสมอจนกว่าจะได้อย่างน้อย 1 ครั้ง */
  MORNING_FIRST_PERIOD: 'P1',

  /**
   * อาจารย์: นับ stack ให้ แต่ไม่เอามาใช้ถ่วงน้ำหนักตอนเลือกคน
   * เพราะอาจารย์ไม่ใช่กำลังหลักของการคุมสอบในรอบนี้
   */
  FACULTY_COUNTS_STACK: true,
  FACULTY_IN_FAIRNESS: false,

  /** กฎ 1 งาน/วัน ใช้กับพนักงานเท่านั้น อาจารย์ไม่ถูกจำกัด เพราะมาด้วยความเต็มใจ */
  DAY_CAP_APPLIES_TO_FACULTY: false,

  /** วันลา/ติดสอน เป็นกฎแข็ง ห้ามจัดเด็ดขาด */
  UNAVAILABILITY_IS_HARD: true,

  /** การแยกห้องของตอนเดียวกัน ต้องอยู่โซนอาคารเดียวกัน */
  SPLIT_WITHIN_ZONE_ONLY: true,

  /** ผู้จ่ายข้อสอบ 1 คนต่อ (ช่วงเวลา × โซนอาคาร) ไม่ใช่ต่อสล็อตรวม */
  DISTRIBUTOR_PER_ZONE: true
};

/* ══════════════════════════════════════════════════════════════
   B) ห้องและที่นั่ง
   ══════════════════════════════════════════════════════════════ */

/** ที่นั่งที่ใช้ได้จริงของห้อง — หักที่เผื่อว่างออกแล้ว */
function usableSeats_(examCapacity) {
  return Math.max(0, Number(examCapacity || 0) - OPT.SEAT_BUFFER);
}

/**
 * เพดานจริงของห้อง — ไม่หักที่เผื่อ ห้ามเกินค่านี้ไม่ว่ากรณีใด
 * ใช้เฉพาะทางสำรองชั้นสุดท้าย เมื่อหาห้องแบบมีที่เผื่อครบไม่ได้จริง ๆ
 */
function maxSeats_(examCapacity) {
  return Math.max(0, Number(examCapacity || 0));
}

/**
 * ห้องนี้ต้องกินที่เผื่อไปกี่ที่ ถ้าให้คนจำนวนนี้นั่ง
 *   0  = ที่เผื่อยังครบ ไม่ได้กินเลย
 *   >0 = กินที่เผื่อไปเท่านี้ (มากสุดได้ SEAT_BUFFER)
 *   -1 = เกินความจุห้อง ใช้ไม่ได้เด็ดขาด
 */
function seatSqueeze_(students, examCapacity) {
  const n = Number(students || 0);
  if (n > maxSeats_(examCapacity)) return -1;
  return Math.max(0, n - usableSeats_(examCapacity));
}

/**
 * เลือกชุดห้องที่ "พอดีที่สุด" ให้กับ 1 ตอน
 * ไม่ใช่เลือกห้องใหญ่สุดเสมอ — เลือกชุดที่เหลือที่นั่งว่างน้อยที่สุด
 * และให้ความสำคัญกับห้องที่อยู่ใกล้กัน (อาคารเดียวกันก่อน แล้วค่อยชั้นเดียวกัน)
 *
 * @param {number} students จำนวนนักศึกษาของตอนนั้น
 * @param {Array}  rooms    [{code, seats, building, floor}] ที่ยังว่างในช่วงนั้น
 * @return {Array|null} ชุดห้องที่เลือก เรียงตามลำดับที่จะใส่นักศึกษา
 */
function pickRooms_(students, rooms) {
  const need = Number(students || 0);
  if (!need) return [];

  const avail = rooms.slice().filter(function (r) { return usableSeats_(r.seats) > 0; });

  /* 1) ห้องเดียวพอไหม — เลือกใบที่เหลือว่างน้อยสุด เสมอกันเอาชั้นต่ำก่อน
     ชั้นมาทีหลังที่นั่ง ไม่ใช่มาก่อน ชั้น 1 มีห้องเดียวคือ PSB1101 ที่จุ 150 คน
     ถ้าให้ชั้นนำหน้า ตอนที่มีนักศึกษาสิบกว่าคนจะคว้าห้องนั้นไปทั้งใบ
     แล้วตอนใหญ่ ๆ ที่เหลือต้องขึ้นไปแยกห้องบนชั้น 3 แทน
     เสมอกันจริงมีอยู่หลายคู่ 44 ที่นั่ง (1205/1206 ชั้น 2 กับ 1308/1309 ชั้น 3)
     25 ที่นั่ง (1207/1208 กับ 1311/1312) และ 150 ที่นั่ง (PSB1101 ชั้น 1 กับ AUD50 ชั้น 3) */
  const single = avail.filter(function (r) { return usableSeats_(r.seats) >= need; })
    .sort(function (a, b) {
      const d = usableSeats_(a.seats) - usableSeats_(b.seats);
      return d !== 0 ? d : roomOrder_(a, b);     // roomOrder_ = ชั้นต่ำก่อน แล้วรหัสห้อง
    });
  if (single.length) return [single[0]];

  /* 2) ต้องแยกห้อง — ห้องที่แยกต้องเดินถึงกันได้จริง
     ⚠️ ห้ามจัดกลุ่มตาม "โซน" โซน PS รวมอาคารรัฐศาสตร์กับอาคาร 50 ปีไว้ด้วยกัน
        (ตั้งใจ เพราะกติกาคนเดินส่งข้อสอบนับเป็นรายโซน) ถ้าใช้โซนมาจัดห้อง
        จะได้ชุดห้องที่โค้ดคิดว่าติดกันโดยไม่สนว่าคนต้องเดินไกลแค่ไหน

     ลำดับความอยากได้
       1) จำนวนห้องน้อยที่สุดที่ที่นั่งพอ — ยิ่งแยกห้อง ยิ่งต้องใช้กรรมการคุมเพิ่ม
       2) ในจำนวนห้องเท่ากัน เอาชุดที่ "เดินถึงกันใกล้ที่สุด" (ชั้นเดียวกัน → คนละชั้น → ข้ามทางเชื่อม)
       3) เสมอกันอีก เอาชุดที่ห้องเรียงติดกันตามตำแหน่งจริง ไม่มีห้องอื่นคั่นกลาง
          (ชั้นเดียวกันก็ยังมีใกล้-ไกลตามทางเดิน ห้องถัดกันย่อมใกล้กว่าห้องหัวท้ายระเบียง)
       4) เสมอกันอีก เอาชุดที่เหลือที่นั่งว่างน้อยที่สุด
       5) เสมอกันอีก เอาชุดที่อยู่ชั้นต่ำกว่า — คนไม่ต้องขึ้นบันไดถ้าไม่จำเป็น
     ห้องที่เดินไม่ถึงกันเลย (ต้องออกไปข้างนอก) ไม่จับคู่ให้เอง */
  const seatsOf = function (r) { return usableSeats_(r.seats); };
  const order = avail.slice().sort(roomOrder_);          // ตำแหน่งจริง: ชั้น → รหัส/Sort_Key
  const bySeats = avail.slice().sort(function (a, b) { return seatsOf(b) - seatsOf(a); });

  /* จำนวนห้องน้อยที่สุดที่เป็นไปได้ = หยิบห้องใหญ่สุดไล่ลงมาจนพอ
     (ชุดห้องใหญ่สุด k ห้องนั้นที่นั่งพอเสมอ จึงเป็นจำนวนที่ทำได้จริง ไม่ใช่แค่ขอบล่าง) */
  let kMin = 0, acc = 0;
  while (kMin < bySeats.length && acc < need) { acc += seatsOf(bySeats[kMin]); kMin++; }
  if (acc < need) return null;                 // ที่นั่งทั้งหมดที่เหลือยังไม่พอ

  // ที่นั่งรวมของห้องใหญ่สุด i ห้องถัดไป — ใช้ตัดกิ่งตอนไล่ชุดห้อง
  const suffix = [];
  for (let i = bySeats.length - 1, t = 0; i >= 0; i--) { t += seatsOf(bySeats[i]); suffix[i] = t; }

  const spreadOf = function (pick) {
    let m = 0;
    for (let i = 0; i < pick.length; i++) {
      for (let j = i + 1; j < pick.length; j++) m = Math.max(m, walkCost_(pick[i], pick[j]));
    }
    return m;
  };
  /* ห้องอื่นที่ถูกคั่นกลาง — 0 = ชุดห้องเรียงติดกันตามตำแหน่งจริง
     นับ "ห้องจริงบนระเบียง" ไม่ใช่ "ห้องว่างในรายการ" เพราะคนเดินต้องเดินผ่าน
     ห้องที่มีคนสอบอยู่และห้องที่ปิดใช้งานเหมือนกัน — ดู roomPos_
     แยกนับทีละอาคาร-ชั้น แล้วบวกกัน ห้องคนละชั้นไม่ได้อยู่บนระเบียงเดียวกัน
     จึงเอาเลขมาลบกันตรง ๆ ไม่ได้ (ส่วนความต่างของชั้นมี spread ดูแลอยู่แล้ว) */
  const gapOfPick = function (pick) {
    const byCorridor = {};
    let unknown = false;
    pick.forEach(function (r) {
      const pos = roomPos_(r);
      if (pos === null) { unknown = true; return; }
      const k = String(r.building || r.zone || '') + '|' + floorNum_(r);
      (byCorridor[k] = byCorridor[k] || []).push(pos);
    });
    if (unknown) {                       // รหัสไม่มีเลขให้วัด ถอยไปนับลำดับในรายการ
      const idx = pick.map(function (r) { return order.indexOf(r); })
        .sort(function (a, b) { return a - b; });
      return (idx[idx.length - 1] - idx[0]) - (idx.length - 1);
    }
    let g = 0;
    Object.keys(byCorridor).forEach(function (k) {
      const v = byCorridor[k].sort(function (a, b) { return a - b; });
      g += (v[v.length - 1] - v[0]) - (v.length - 1);
    });
    return g;
  };
  const better = function (a, b) {              // a ดีกว่า b ไหม (จำนวนห้องเท่ากันแล้ว)
    if (!b) return true;
    if (a.spread !== b.spread) return a.spread < b.spread;
    if (a.gap !== b.gap) return a.gap < b.gap;
    if (a.waste !== b.waste) return a.waste < b.waste;
    /* เสมอกันหมด เอาชุดที่อยู่ชั้นต่ำกว่า — roomOrder_ เรียงชั้นก่อนรหัสห้อง
       และ pick เรียงด้วย roomOrder_ มาแล้ว pick[0] จึงเป็นห้องชั้นต่ำสุดของชุด
       ผลพลอยได้คือกันผลแกว่ง ชุดที่เสมอกันจะได้คำตอบเดิมทุกครั้งที่รัน */
    return roomOrder_(a.pick[0], b.pick[0]) < 0;
  };

  /* ไล่ชุดห้องขนาด k ทั้งหมด (k เริ่มจากน้อยที่สุด) ตัดกิ่งด้วยที่นั่งที่เหลือ
     จำนวนห้องว่างในหนึ่งช่วงสอบมีไม่มาก ชุดที่ต้องไล่จริงจึงน้อย */
  const searchK = function (k) {
    let best = null;
    const idx = [];
    const walk = function (from, sum) {
      if (idx.length === k) {
        if (sum < need) return;
        const pick = idx.map(function (i) { return bySeats[i]; });
        const sp = spreadOf(pick);
        if (sp === Infinity) return;            // มีคู่ที่เดินไม่ถึงกัน
        const got = { pick: pick.slice().sort(roomOrder_), waste: sum - need, spread: sp };
        got.gap = gapOfPick(got.pick);
        if (better(got, best)) best = got;
        return;
      }
      for (let i = from; i < bySeats.length; i++) {
        const left = k - idx.length;
        if (bySeats.length - i < left) break;
        if (sum + (suffix[i] || 0) < need) break;        // ต่อให้หยิบที่เหลือทั้งหมดก็ไม่พอ
        idx.push(i);
        walk(i + 1, sum + seatsOf(bySeats[i]));
        idx.pop();
      }
    };
    walk(0, 0);
    return best;
  };

  /* ปกติได้ตั้งแต่ k = kMin แต่ถ้าชุดขนาดนั้นมีแต่ห้องที่เดินไม่ถึงกัน
     ยอมเพิ่มห้องได้อีกไม่เกิน 2 ห้องเพื่อให้ได้ชุดที่เดินถึงกันจริง */
  for (let k = Math.max(2, kMin); k <= Math.min(bySeats.length, kMin + 2); k++) {
    const got = searchK(k);
    if (got) return got.pick;
  }
  // ไม่มีชุดห้องที่เดินถึงกันได้และที่นั่งพอ — ไม่จัดข้ามไปอาคารที่เดินไม่ถึง ต้องให้คนตัดสินใจ
  return null;
}

/**
 * ทางเชื่อมระหว่างอาคาร — ข้อเท็จจริงทางกายภาพของคณะ ตามแผนผังอาคาร
 * อาคาร 50 ปี คือกลุ่ม PSB2 (AUD50 = PSB2301) และเชื่อมกับอาคารรัฐศาสตร์ (PSB1)
 * ที่ "ชั้น 2" เดินถึงกันได้จริงโดยไม่ต้องออกไปข้างนอก แต่ต้องขึ้น/ลงมาที่ชั้น 2 ก่อน
 * จึงคิดเป็น "ระยะเดิน" ไม่ใช่กำแพงห้ามข้าม
 */
const BUILDING_LINKS_ = [
  // cross = ค่าเดินข้ามทางเชื่อม คิดเท่ากับขึ้นบันได 1 ชั้น
  { a: 'อาคารรัฐศาสตร์', b: 'อาคาร 50 ปี', floor: 2, cross: 1 }
];

/** ชั้นเป็นตัวเลข ไม่ระบุ = 9999 (ไปอยู่ท้ายสุดเสมอ) */
function floorNum_(r) {
  const f = Number(String(r && r.floor || '').replace(/[^0-9.-]/g, ''));
  return isNaN(f) ? 9999 : f;
}

/**
 * ระยะเดินระหว่างสองห้อง คิดเป็น "จำนวนชั้นบันได"
 * อาคารเดียวกัน   = ผลต่างชั้น (ชั้นเดียวกัน = 0)
 * ข้ามทางเชื่อม   = ลงมาชั้นทางเชื่อม + เดินข้าม + ขึ้นไปอีกฝั่ง
 * เดินไม่ถึงกัน   = Infinity (ต้องออกไปข้างนอก — ไม่จัดให้เอง)
 */
function walkCost_(x, y) {
  const bx = String(x && x.building || x && x.zone || '');
  const by = String(y && y.building || y && y.zone || '');
  const fx = floorNum_(x), fy = floorNum_(y);
  if (bx === by) return Math.abs(fx - fy);
  let best = Infinity;
  BUILDING_LINKS_.forEach(function (L) {
    if (!((L.a === bx && L.b === by) || (L.b === bx && L.a === by))) return;
    const c = Math.abs(fx - L.floor) + Math.abs(fy - L.floor) + Number(L.cross || 0);
    if (c < best) best = c;
  });
  return best;
}

/**
 * ตำแหน่งของห้องตามแนวทางเดิน = เลขท้ายของรหัสห้อง (หรือ Sort_Key ถ้ามี)
 *
 * เลขห้องของคณะเรียงตามบานประตูจริง PSB1201 ถึง PSB1208 ไล่ไปตามระเบียงชั้น 2
 * จึงใช้ผลต่างของเลขวัด "ต้องเดินผ่านกี่ห้อง" ได้ตรงกว่าการนับลำดับในรายการห้องว่าง
 *
 * ⚠️ ห้ามนับจากรายการห้องว่าง ห้องที่มีคนสอบอยู่กับห้องที่ปิดใช้งานจะล่องหน
 *    (PSB1202 กับ PSB1203 ปิดอยู่) แล้ว PSB1201 กับ PSB1204 จะดูเหมือนติดกัน
 *    ทั้งที่ห่างกันสามบาน คนเดินต้องเดินผ่านมันอยู่ดีไม่ว่าห้องนั้นจะมีสอบหรือไม่
 *
 * คืน null ถ้ารหัสไม่มีตัวเลขเลย (MR1 STRAT) ผู้เรียกต้องถอยไปใช้วิธีอื่น
 */
function roomPos_(r) {
  const key = String((r && r.sortKey) || (r && r.code) || '');
  const m = key.match(/(\d+)\s*$/);
  return m ? Number(m[1]) : null;
}

/**
 * ลำดับห้องตาม "ตำแหน่งจริง" ในอาคาร: ชั้น (ตัวเลข) → รหัสห้อง
 * ⚠️ ชั้นต้องเทียบแบบตัวเลข ไม่ใช่ตัวอักษร ไม่งั้นชั้น 10 จะมาก่อนชั้น 2
 * ห้องที่ชื่อไม่ได้เรียงตามตำแหน่ง (เช่น AUD50 ที่จริงอยู่กลุ่ม PSB2xxx)
 * ใส่ Sort_Key ในทะเบียนห้องได้ ให้ใช้ค่านั้นแทนรหัสห้อง
 */
function roomOrder_(x, y) {
  const nx = floorNum_(x), ny = floorNum_(y);
  if (nx !== ny) return nx - ny;
  const kx = String(x.sortKey || x.code), ky = String(y.sortKey || y.code);
  return kx.localeCompare(ky);
}

/**
 * แบ่งนักศึกษาลงห้องที่เลือกไว้
 * เรียงตามรหัสนักศึกษาจากน้อยไปมาก แล้วตัดเข้าห้องตามสัดส่วนความจุของแต่ละห้อง
 * (ไม่ใช่ไล่เติมห้องแรกจนเต็มก่อนค่อยไปห้องถัดไป) — ห้องเดียวพอ = ได้ทุกคนพอดีเหมือนเดิม
 * ต้องแยกหลายห้อง = แบ่งคนตามสัดส่วนที่นั่ง (ห้องใหญ่ได้เยอะกว่าห้องเล็กตามส่วน) ให้ทุกห้อง
 * เต็มใกล้เคียงกันเป็นเปอร์เซ็นต์ แทนที่จะยัดห้องแรกแน่น ๆ แล้วห้องท้ายว่างโหรง
 * ยังคงเรียงลำดับห้องตามที่ picked ส่งมา (ชั้น → รหัส) เด็กรหัสน้อยจึงยังอยู่ห้องแรกเสมอ
 */
function splitStudents_(students, picked) {
  const sorted = students.slice().sort(function (a, b) {
    return String(a.id).localeCompare(String(b.id));
  });
  const need = sorted.length;
  const caps = picked.map(function (r) { return usableSeats_(r.seats); });
  const totalCap = caps.reduce(function (a, b) { return a + b; }, 0);

  // ส่วนเต็มตามสัดส่วนก่อน แล้วแจกเศษที่เหลือทีละคนให้ห้องที่มีเศษเหลือมากที่สุดก่อน (largest remainder)
  // วิธีมาตรฐานสำหรับแบ่งจำนวนเต็มตามสัดส่วนให้รวมได้พอดีเป๊ะ ไม่มีใครตกหล่นหรือเกินที่นั่ง
  const exact = caps.map(function (c) { return totalCap ? need * c / totalCap : 0; });
  const counts = exact.map(Math.floor);
  let remain = need - counts.reduce(function (a, b) { return a + b; }, 0);
  const order = caps.map(function (_, i) { return i; })
    .sort(function (a, b) { return (exact[b] - counts[b]) - (exact[a] - counts[a]); });
  let oi = 0;
  while (remain > 0 && oi < order.length * 2) {
    const idx = order[oi % order.length];
    if (counts[idx] < caps[idx]) { counts[idx]++; remain--; }
    oi++;
  }

  const out = [];
  let i = 0;
  picked.forEach(function (room, idx) {
    const n = counts[idx];
    out.push({ room: room, students: sorted.slice(i, i + n) });
    i += n;
  });
  return out;
}

/**
 * ห้องที่อาจารย์เจ้าของวิชาจะไปคุม
 * เลือกจาก "ห้องที่มีนักศึกษามากที่สุด" ไม่ใช่ห้องที่จุได้มากที่สุด
 * เพราะควรให้เจ้าของวิชาดูแลกลุ่มที่ใหญ่ที่สุด
 * อาจารย์แยกร่างไม่ได้ ห้องที่เหลือจึงใช้พนักงานเต็มโควตาของห้องนั้น
 */
function facultyRoomIndex_(allocation) {
  let best = -1, max = -1;
  allocation.forEach(function (a, i) {
    if (a.students.length > max) { max = a.students.length; best = i; }
  });
  return best;
}

/**
 * รวมหลายตอน (คนละวิชาก็ได้) ที่อาจารย์คนเดียวกันเป็นเจ้าของและสอบวันเวลาเดียวกัน
 * ให้เป็น "ตอนรวม" ตอนเดียว ถ้ามีห้องที่นั่งพอสำหรับทุกคนรวมกัน
 *
 * เหตุผล: อาจารย์อยู่คุมได้ห้องเดียวเท่านั้น ถ้าปล่อยแยกห้องตามปกติ ห้องที่สองจะขาดคนคุม
 * ทันที (⚠️ FACULTY_DOUBLE_BOOKED) แถมอาจารย์เองก็อยากอยู่ห้องเดียวเพื่อคุมทุกวิชาของตัวเอง
 * พร้อมกัน — ควบคุมง่ายกว่า เดินสองห้องไม่ทัน
 *
 * ทำเป็นขั้นเตรียมข้อมูล "ก่อน" ส่งเข้า planRooms_ เท่านั้น ไม่แตะ pickRooms_/splitStudents_
 * เลย เพราะแค่ทำให้ planRooms_ เห็นเป็น "ตอนเดียวจำนวนคนรวม" ก็พอ กฎห้ามจองซ้อนเวลาเดิมยังคุ้มครองอยู่ครบ
 *
 * @param {Array} sections ตอนสอบทั้งหมด (Include=TRUE)
 * @param {Array} rooms ห้องที่ใช้ได้ทั้งหมดของรอบนี้ — ใช้หาเพดานที่นั่งห้องใหญ่สุดคร่าว ๆ ก่อน
 *   planRooms_ จะเลือกห้องจริงอีกที (ถ้าตอนรวมนี้สุดท้ายหาห้องไม่ได้จริง จะไปเป็นปัญหา ROOM_SEATS_SHORT ตามปกติ)
 * @return {{sections: Array, mergeMap: Object}} ตอนหลังรวม + แผนที่ Section_Key ใหม่ -> ตอนเดิมที่ถูกรวม
 */
function mergeFacultySections_(sections, rooms) {
  const maxUsable = (rooms || []).reduce(function (m, r) { return Math.max(m, usableSeats_(r.seats)); }, 0);
  const groups = {};
  (sections || []).forEach(function (s) {
    const owner = String(s.Responsible_Email || '').trim().toLowerCase();
    if (!owner) return;
    const k = owner + '|' + String(s.Exam_Date) + '|' + String(s.Start_Time) + '|' + String(s.End_Time);
    (groups[k] = groups[k] || []).push(s);
  });

  const merged = [], mergeMap = {}, usedKeys = {};
  Object.keys(groups).forEach(function (k) {
    const list = groups[k];
    if (list.length < 2) return;                      // ไม่มีอะไรให้รวม
    const total = list.reduce(function (n, s) { return n + Number(s.Students || 0); }, 0);
    if (total > maxUsable) return;                     // ห้องเดียวในรอบนี้ไม่พอรวมทั้งหมด ปล่อยแยกห้องตามปกติ
    list.forEach(function (s) { usedKeys[String(s.Section_Key)] = true; });
    const mergedKey = list.map(function (s) { return String(s.Section_Key); }).join('+');
    merged.push({
      Section_Key: mergedKey,
      Course_Code: list.map(function (s) { return s.Course_Code; }).join('+'),
      Sec: list.map(function (s) { return s.Sec; }).join('+'),
      Lab: '000',
      Course_Title: list.map(function (s) { return s.Course_Title; }).join(' + '),
      Exam_Date: list[0].Exam_Date, Start_Time: list[0].Start_Time, End_Time: list[0].End_Time,
      Students: total, Responsible_Email: list[0].Responsible_Email, Include: 'TRUE',
      // ธงของตอนเพิ่มต้องไม่หายตอนรวม ไม่งั้นตอนที่ "กันห้องให้เฉย ๆ"
      // จะกลับมากินเวรของคณะเงียบ ๆ
      // เป็นตอนเพิ่ม ก็ต่อเมื่อทุกตอนที่รวมกันเป็นตอนเพิ่ม
      Is_Extra: list.every(function (s2) { return String(s2.Is_Extra) === 'TRUE'; }) ? 'TRUE' : '',
      Extra_Kind: String(list[0].Extra_Kind || ''),
      // ต้องมีคนคุม ถ้ามีตอนใดตอนหนึ่งต้องการ — ฝั่งที่ปลอดภัยกว่าคือไม่ตัดเวรทิ้ง
      Needs_Invigilation: list.some(function (s2) {
        return String(s2.Is_Extra) !== 'TRUE' ||
               String(s2.Needs_Invigilation).toUpperCase() === 'TRUE';
      }) ? 'TRUE' : 'FALSE',
      Needs_Distributor: list.some(function (s2) {
        return String(s2.Is_Extra) !== 'TRUE' ||
               String(s2.Needs_Distributor).toUpperCase() === 'TRUE';
      }) ? 'TRUE' : 'FALSE'
    });
    mergeMap[mergedKey] = list.map(function (s) { return String(s.Section_Key); });
  });

  const rest = (sections || []).filter(function (s) { return !usedKeys[String(s.Section_Key)]; });
  return { sections: rest.concat(merged), mergeMap: mergeMap };
}

/* ══════════════════════════════════════════════════════════════
   C) จำนวนผู้คุมสอบ
   ══════════════════════════════════════════════════════════════ */

/**
 * โควตาผู้คุมรวมของห้องหนึ่ง — นับจาก "จำนวนคนในห้อง" (นักศึกษาในห้องนั้น)
 * ใช้ quotaFor_() จาก Schema.js — บันไดตั้งต้น ≤10→1  ≤70→2  ≤150→3  151+→4
 * บันไดนี้แอดมินแก้ได้จากหน้าตั้งค่า (ชีต Opt_Settings · คีย์ quota.tiers)
 * ส่ง tiers เข้ามา = ใช้บันไดของรอบนั้น · ไม่ส่ง = ใช้บันไดมาตรฐาน
 *
 * อาจารย์เจ้าของวิชานับเข้าโควตาได้เฉพาะห้องที่เขาอยู่จริงเท่านั้น
 * ห้องที่แยกออกไปไม่มีอาจารย์ จึงต้องใช้พนักงานเต็มโควตาของห้องนั้น
 * (อาจารย์แยกร่างไม่ได้ — คุมได้ห้องเดียว)
 *
 * @param {number} studentsInRoom จำนวนนักศึกษาในห้องนี้
 * @param {number} nTeachers      อาจารย์ที่อยู่ในห้องนี้จริง ๆ (0 หรือ 1 ตามปกติ)
 * @param {number} nDistHelping   ผู้จ่ายข้อสอบที่นับเป็นผู้คุมในห้องนี้ได้ (0 หรือ 1)
 * @param {Array}  [tiers]        บันไดโควตาของรอบนี้ — เว้นไว้ = บันไดมาตรฐาน
 */
function staffNeeded_(studentsInRoom, nTeachers, nDistHelping, tiers) {
  const quota = quotaFor_(studentsInRoom, tiers);
  return Math.max(0, quota - Number(nTeachers || 0) - Number(nDistHelping || 0));
}

/**
 * ผู้จ่ายข้อสอบต้องมีกี่คนในช่วงเวลานี้
 * 1 คนต่อ 1 โซนอาคาร เพราะเดินข้ามคณะไม่ทัน
 * @param {Object} roomsByZone เช่น { PS: 3, EC: 2 } → ต้องใช้ 2 คน
 */
function distributorsNeeded_(roomsByZone) {
  return Object.keys(roomsByZone).filter(function (z) { return roomsByZone[z] > 0; }).length;
}

/**
 * จำนวน "ห้องที่ไม่ซ้ำ" ในรายการจอง
 * ตอนสอบหลายตอนที่ถูกจัดลงห้องเดียวกัน (อาจารย์คุมพร้อมกัน) นับเป็นห้องเดียว
 * เพราะคนเดินส่งข้อสอบเดินไปห้องเดียว ไม่ได้เดินตามจำนวนตอน
 */
function distinctRooms_(allocs) {
  const seen = {};
  (allocs || []).forEach(function (a) { seen[String(a && a.room || '')] = true; });
  return Object.keys(seen).length;
}

/**
 * ผู้จ่ายข้อสอบของโซนนี้ นับเป็นผู้คุมสอบไปในตัวได้ไหม
 * ได้เฉพาะเมื่อโซนนั้นใช้ห้องเดียวจริง ๆ ในช่วงเวลานั้น (นับห้อง ไม่ใช่นับตอนสอบ)
 * ตอนที่ถูกแยกมากกว่า 1 ห้อง แม้จะเป็นตอนสอบเดียวกัน ก็ยังไม่เข้าเงื่อนไขนี้ — เขาต้องเดินส่ง
 * มากกว่า 1 ห้อง จึงไม่ถือว่า "ส่งจบแล้วว่าง" ต้องมีคนคุมแยกให้ครบทุกห้องตามปกติ
 */
function distCanInvigilate_(roomsInThisZone) {
  return Number(roomsInThisZone || 0) === 1;
}

/* ══════════════════════════════════════════════════════════════
   D) เวลาและการชนกัน
   ══════════════════════════════════════════════════════════════ */

/**
 * ตรวจการชนเวลาจากเวลาจริง ไม่ใช่จากป้ายช่วง
 * 08:00-11:00 กับ 08:30-11:30 ถือว่าชนกัน เพราะคาบเกี่ยว 30 นาที
 */
function overlaps_(aStart, aEnd, bStart, bEnd) {
  const m = function (t) {
    const p = String(t || '').split(':');
    return Number(p[0] || 0) * 60 + Number(p[1] || 0);
  };
  return m(aStart) < m(bEnd) && m(bStart) < m(aEnd);
}

/** ช่วงเวลาสองช่วงอยู่ติดกันในวันเดียวกันไหม (จบปุ๊บเริ่มปั๊บ หรือห่างไม่เกิน 60 นาที) */
function adjacentPeriods_(aEnd, bStart) {
  const m = function (t) {
    const p = String(t || '').split(':');
    return Number(p[0] || 0) * 60 + Number(p[1] || 0);
  };
  const gap = m(bStart) - m(aEnd);
  return gap >= 0 && gap <= 60;
}


/* ══════════════════════════════════════════════════════════════
   E) ความเป็นธรรมตอนจ่ายเวร
   ══════════════════════════════════════════════════════════════ */

/**
 * ช่วงภาระที่ยอมรับได้ของรอบหนึ่ง — "ไม่มีใครได้มากหรือน้อยเกินไป"
 *
 * หาค่ากลางก่อน แล้วค่อยกางปีกข้างละ 1 ใบ
 *   ค่ากลาง = ปัดค่าเฉลี่ย (เวรทั้งหมด ÷ จำนวนคน) เป็นจำนวนเต็มใกล้สุด
 *   พื้น    = ค่ากลาง − 1   (ต่ำกว่านี้ถือว่าได้น้อยเกินไป ต้องเกลี่ยขึ้นมา)
 *   เพดาน  = ค่ากลาง + 1   (สูงกว่านี้ถือว่าได้มากเกินไป)
 * ความต่างที่เหลือ "ภายในช่วง" ต้องอธิบายได้ด้วยสแตคสะสม ไม่ใช่เกิดลอย ๆ
 *
 * ⚠️ ห้ามผูกพื้นไว้กับ Math.floor(ค่าเฉลี่ย) − 1
 *    มันกระโดดทั้งใบเมื่อค่าเฉลี่ยขยับนิดเดียว แล้วอธิบายให้ใครฟังไม่ขึ้น
 *    รอบ 2/2569 เจอมาแล้ว: 96 ใบ/32 คน (เฉลี่ย 3.00) ได้ช่วง 2–3
 *    แต่ 95 ใบ/32 คน (เฉลี่ย 2.97) กลับได้ช่วง 1–3 แล้วคนที่ได้ 1 ใบ
 *    ถูกนับว่า "อยู่ในช่วงแล้ว" ตัวเกลี่ยจึงไม่แตะเลย ทั้งที่ควรได้ 2
 *    ปัดเป็นค่ากลางก่อน ทำให้สองกรณีนี้ได้ 2–4 เหมือนกัน
 *
 * พื้นไม่เคยสูงเกินกว่าที่จะแจกได้จริง เพราะค่ากลาง ≤ ค่าเฉลี่ย + 0.5 เสมอ
 * ดังนั้น พื้น = ค่ากลาง − 1 ≤ ค่าเฉลี่ย − 0.5 < ค่าเฉลี่ย
 */
function dutyBand_(total, heads) {
  const n = Number(heads || 0);
  if (!n) return { avg: 0, mid: 0, floor: 0, ceil: 0 };
  const avg = Number(total || 0) / n;
  const mid = Math.round(avg);
  return { avg: avg, mid: mid, floor: Math.max(1, mid - 1), ceil: mid + 1 };
}

/**
 * เพดานงานต่อคนต่อรอบ — คำนวณจากค่าเฉลี่ยที่พนักงานจะได้
 * ใช้เป็น max ไม่ใช่เป้า เพื่อไม่ให้คนที่ stack ต่ำ (เช่นคนใหม่) โดนยัดงานหนักในรอบเดียว
 */
function perPersonCap_(totalDuties, availableStaff) {
  const n = Number(availableStaff || 0);
  if (!n) return 0;
  return Math.ceil(Number(totalDuties || 0) / n);
}

/** คีย์ของช่อง "วันในสัปดาห์ × ช่วงเวลา" — 7×3 = 21 ช่อง */
function cellKey_(weekday, period) {
  return String(weekday) + '|' + String(period);
}

/** บวก/ลบวัน (delta ติดลบได้) จากวันที่ ISO 'YYYY-MM-DD' คืนวันที่ ISO เหมือนกัน — ใช้เช็กวันติดกัน */
function addDays_(isoDate, delta) {
  const t = new Date(String(isoDate) + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + Number(delta || 0));
  return t.toISOString().slice(0, 10);
}

/**
 * ⭐ สัดส่วนงานที่มีจริงของแต่ละช่อง — ตัวตั้งต้นของการ normalize
 *
 * เหตุผลที่ต้องมี: 21 ช่องไม่ได้มีงานเท่ากันเลย จากข้อมูลจริงของคณะ
 * มีงานแค่ 8 ช่อง และหนักต่างกันมาก (อาทิตย์-เช้า 21% แต่ เสาร์-บ่าย 2%)
 * ถ้าเทียบด้วย "จำนวนดิบ" คนที่ได้ เสาร์-บ่าย 1 ครั้ง จะดูเหมือนได้น้อยกว่า
 * คนที่ได้ อาทิตย์-เช้า 3 ครั้ง ทั้งที่ความจริงคนแรกได้ไปแล้ว 100% ของช่องนั้น
 * ส่วนคนหลังได้ไปแค่ส่วนหนึ่งของช่องที่มีงานเยอะ
 *
 * จึงต้องเทียบกับ "สิ่งที่ควรได้ถ้าแบ่งกันตามสัดส่วนงานที่มีจริง"
 */
function supplyShares_(rows) {
  const cell = {}, wd = {}, per = {};
  let total = 0;
  (rows || []).forEach(function (r) {
    const w = Number(r.weekday || 0), p = String(r.period || '');
    const n = Number(r.count || 0);
    if (!w || !p || !n) return;
    const k = cellKey_(w, p);
    cell[k] = (cell[k] || 0) + n;
    wd[w] = (wd[w] || 0) + n;
    per[p] = (per[p] || 0) + n;
    total += n;
  });
  const norm = function (o) {
    const out = {};
    Object.keys(o).forEach(function (k) { out[k] = total ? o[k] / total : 0; });
    return out;
  };
  return { cell: norm(cell), wd: norm(wd), per: norm(per),
           cellRaw: cell, total: total,
           activeCells: Object.keys(cell).length };
}

/**
 * ⭐ ไม้บรรทัดเดียวของทั้งระบบ: "คนทั่วไปที่อายุงานเท่ากัน ควรมีเท่าไหร่"
 *
 *   ที่ควรมีทั้งหมด   ref(p) = อัตราต่อรอบค่ากลางทีม x จำนวนรอบที่ p ผ่านมา
 *   ที่ควรมีในช่อง c   ref(p) x สัดส่วนงานของช่อง c
 *
 * แล้ววัดทุกแกนด้วยส่วนต่างจากไม้บรรทัดนี้ หน่วยเดียวกันหมดคือ "จำนวนใบ"
 *   ติดลบ = ยังได้น้อยกว่าที่ควร -> ควรได้ก่อน
 *   เป็นบวก = ได้เกินไปแล้ว -> ควรรอ
 *
 * ข้อดีที่ทำให้เลือกวิธีนี้
 *   - เทียบข้ามช่องที่มีงานไม่เท่ากันได้ เพราะคูณด้วยสัดส่วนงานจริงไปแล้ว
 *   - เทียบข้ามคนที่ยอดรวมต่างกันได้ เพราะไม้บรรทัดไม่ได้อิงยอดของตัวเขาเอง
 *   - ภาพรวมกับรายช่องอยู่ในหน่วยเดียวกัน จึงเอามาชั่งน้ำหนักกันได้ตรง ๆ
 *   - คนใหม่ (0 รอบ) -> ref = 0 และยังไม่มีเวร -> ส่วนต่างเป็น 0 ทุกแกน
 *     คือยืน "กลางพอดี" ไม่ถูกเท และไม่ถูกเว้น โดยไม่ต้องตั้งกฎพิเศษให้เขาเลย
 */
function gapOf_(actual, ref, share) {
  return Number(actual || 0) - Number(ref || 0) * Number(share || 0);
}

/**
 * แปะส่วนต่างทุกแกนให้คนคนหนึ่ง - ช่อง(วัน x ช่วง) / วัน / ช่วง / ภาพรวม
 * ทั้งสี่ต้องดูพร้อมกัน ไม่ใช่เลือกอันใดอันหนึ่ง
 *   ภาพรวมอย่างเดียว -> คนที่ยอดปกติแต่โดนเย็นวันอาทิตย์รัว ๆ จะมองไม่เห็น
 *   รายช่องอย่างเดียว -> คนที่ยอดรวมสูงมากจะยังได้เวรอีก ถ้าบังเอิญมีช่องที่เขาว่าง
 */
function attachGaps_(st, shares, teamRate) {
  const ref = Number(teamRate || 0) * Number(st.rounds || 0);
  st.ref = Math.round(ref * 100) / 100;

  st.gapCell = {};
  Object.keys(shares.cell).forEach(function (k) {
    st.gapCell[k] = gapOf_((st.byCell || {})[k], ref, shares.cell[k]);
  });
  st.gapWd = {};
  Object.keys(shares.wd).forEach(function (w) {
    st.gapWd[w] = gapOf_((st.byWeekday || {})[w], ref, shares.wd[w]);
  });
  st.gapPer = {};
  Object.keys(shares.per).forEach(function (pp) {
    st.gapPer[pp] = gapOf_((st.byPeriod || {})[pp], ref, shares.per[pp]);
  });
  st.gapTotal = Number(st.total || 0) - ref;

  // ความเบ้ของสัดส่วน - ยอดรวมปกติแต่ส่วนผสมเพี้ยน จะโผล่ที่ตัวเลขนี้
  // หักส่วนต่างของภาพรวมออกก่อน เพื่อวัด "รูปร่าง" ล้วน ๆ ไม่ปนกับ "ปริมาณ"
  const keys = Object.keys(st.gapCell);
  let sq = 0, worst = 0, worstCell = '';
  keys.forEach(function (k) {
    const shape = st.gapCell[k] - st.gapTotal * shares.cell[k];
    sq += shape * shape;
    if (Math.abs(shape) > Math.abs(worst)) { worst = shape; worstCell = k; }
  });
  st.skew = keys.length ? Math.round(Math.sqrt(sq / keys.length) * 100) / 100 : 0;
  st.worstGap = Math.round(worst * 100) / 100;
  st.worstCell = worstCell;
  return st;
}

/**
 * ⭐ ดัชนีความเป็นธรรมของคนหนึ่ง — ใช้แทน "ยอดสะสมดิบ"
 *
 * เหตุผลที่ไม่ใช้ยอดดิบ: คนที่เพิ่งเข้ามาทำงานรอบเดียว ยอดย่อมน้อยกว่าคนที่อยู่มา
 * สิบรอบเสมอ ถ้าเรียงด้วยยอดดิบ คนใหม่จะได้เวรทุกใบจนกว่าจะไล่ทัน ซึ่งโหดกับเขา
 *
 * ที่ใช้แทนคือ "อัตราต่อรอบ" แล้วถ่วงเข้าหาค่ากลางของทีมตามจำนวนรอบที่มีข้อมูลจริง
 *   คนใหม่เอี่ยม (0 รอบ)  → ได้ค่ากลางของทีมพอดี = ไม่ถูกเท และไม่ถูกเว้น
 *   ทำไป 2 รอบ            → ข้อมูลตัวเองมีน้ำหนักครึ่งหนึ่ง
 *   ทำไป 10 รอบ           → ค่ากลางแทบไม่มีผล ใช้ข้อมูลจริงล้วน
 *
 * @param {Object} st   { total, rounds }  รอบที่เคยมีสิทธิ์รับเวร ไม่ใช่รอบที่ได้เวร
 * @param {number} teamRate  อัตราต่อรอบที่เป็นค่ากลางของทีม
 * @return {number} ยิ่งน้อย = ควรได้เวรก่อน
 */
function fairIndex_(st, teamRate) {
  const prior = Number(OPT.NEWCOMER_PRIOR_ROUNDS || 0);
  const rounds = Number(st.rounds || 0);
  const total = Number(st.total || 0);
  if (rounds + prior <= 0) return Number(teamRate || 0);
  return (total + prior * Number(teamRate || 0)) / (rounds + prior);
}

/** อัตราต่อรอบที่เป็นค่ากลางของทีม — ใช้ median ไม่ใช่ mean เพราะคนสุดโต่งดึงค่าเฉลี่ยเพี้ยน */
function teamMedianRate_(people) {
  const rates = (people || [])
    .filter(function (p) { return Number(p.rounds || 0) > 0; })
    .map(function (p) { return Number(p.total || 0) / Number(p.rounds); })
    .sort(function (a, b) { return a - b; });
  if (!rates.length) return 0;
  const mid = Math.floor(rates.length / 2);
  return rates.length % 2 ? rates[mid] : (rates[mid - 1] + rates[mid]) / 2;
}

/**
 * เพดานของคนคนนี้ในรอบนี้ — เท่ากันทุกคน ไม่แยกคนใหม่คนเก่า
 * ยอมให้เกินเพดานพื้นฐานได้ 1 ใบ เมื่อจำเป็นจริง ๆ (ไม่งั้นบางช่วงจะจัดคนไม่ครบ)
 * คนใหม่ไม่ถูกล็อกตัวเลขไว้แล้ว เขาจะได้กี่ใบก็ได้ตามเงื่อนไขที่เหลือ
 * (ดู OPT.NEWCOMER_OK_RANGE — เป็นช่วงอ้างอิงจากข้อมูลจริง ไม่ใช่กฎ)
 */
function capFor_(st, baseCap) {
  return Number(baseCap || 0) + 1;
}

/**
 * ลำดับความสำคัญตอนเลือกคน — ตัวเลขน้อย = ได้ก่อน
 *
 * ⭐ ดู 4 ชั้นพร้อมกัน ไม่ใช่ชั้นใดชั้นหนึ่ง
 *   ชั้น 1  ช่อง วัน×ช่วง  — เทียบกับสัดส่วนงานที่มีจริงของช่องนั้น
 *   ชั้น 2  วันในสัปดาห์   — เทียบกับสัดส่วนงานของวันนั้น
 *   ชั้น 3  ช่วงเวลา       — เทียบกับสัดส่วนงานของช่วงนั้น
 *   ชั้น 4  ภาพรวม         — อัตราต่อรอบ ถ่วงเข้าหาค่ากลางของทีม
 *
 * ทุกชั้นเป็น "ส่วนต่างจากสิ่งที่ควรได้" หน่วยเดียวกันคือจำนวนใบ
 * จึงเทียบข้ามช่องที่มีงานไม่เท่ากันได้ โดยไม่ต้องตั้งน้ำหนักมั่ว ๆ
 *
 * ทำไมต้องครบสี่ชั้น
 *   ภาพรวมอย่างเดียว → คนที่ยอดปกติแต่โดนเย็นวันอาทิตย์รัว ๆ จะไม่ถูกมองเห็น
 *   ช่องอย่างเดียว   → คนที่ยอดรวมสูงมากจะยังได้เวรอีก ถ้าบังเอิญมีช่องที่เขาว่าง
 *
 * @param {Object} st  สต๊อกที่ผ่าน attachGaps_ มาแล้ว
 * @param {Object} ctx { weekday, period, isWeekend, adjacentSameDay, consecutiveDay,
 *                       weekendSameBlock, consecutiveWeekend, eveningToMorning,
 *                       pairsUsed, pairsAllowed,
 *                       teamRate }
 */
/**
 * ส่วนเกินของคนคนหนึ่งในแกนหนึ่ง "ถ้ารับใบนี้เพิ่ม" — หน่วยเดียวกับทุกแกนคือจำนวนใบ
 *
 *   own   ใบที่เขามีอยู่แล้วในค่านั้น (เช่น P3 3 ใบ)
 *   tot   ใบทั้งหมดของเขาในรอบนี้
 *   share สัดส่วนงานจริงของค่านั้นในรอบนี้ (เช่น P3 คิดเป็น 30% ของงานทั้งรอบ)
 *
 *   เกิน = (own + 1) − (tot + 1) × share
 *
 * บวก = รับใบนี้แล้วเขาจะกระจุกเกินส่วนผสมของงาน → โทษ
 * ลบ  = ยังไม่ถึงส่วนของตัวเอง → แต้มบวก ดึงให้ไปเติมช่องที่ยังว่าง
 *
 * ต้องตัดเพดานทั้งสองทาง เพราะช่องที่งานน้อยมาก (share ใกล้ 0) จะให้ค่าพุ่ง
 * จนกลบโทษเสาร์ชนอาทิตย์ได้ ซึ่งผิดลำดับความสำคัญที่ตกลงกันไว้
 */
function spreadExcess_(own, tot, share, cap) {
  const e = (Number(own || 0) + 1) - (Number(tot || 0) + 1) * Number(share || 0);
  const c = Number(cap || 0);
  return Math.max(-c, Math.min(c, e));
}

/**
 * รวมสามแกนของส่วนผสมรายคนในรอบนี้ ให้เป็นคะแนนเดียว
 * @param {Object} mine  { rTotal, rPer, rWd, rCell } ของคนคนนั้น เฉพาะรอบนี้
 * @param {Object} shares { per, wd, cell } สัดส่วนงานจริงของรอบนี้ (จาก supplyShares_)
 */
function spreadScore_(mine, shares, weekday, period) {
  if (!mine || !shares) return 0;
  const W = OPT.SPREAD, cap = W.CAP;
  const tot = Number(mine.rTotal || 0);
  const ck = cellKey_(weekday, period);
  return spreadExcess_((mine.rPer || {})[period], tot, (shares.per || {})[period], cap) * W.period
       + spreadExcess_((mine.rWd || {})[weekday], tot, (shares.wd || {})[weekday], cap) * W.weekday
       + spreadExcess_((mine.rCell || {})[ck], tot, (shares.cell || {})[ck], cap) * W.cell;
}

function pickScore_(st, ctx) {
  const ck = cellKey_(ctx.weekday, ctx.period);
  const gCell = Number((st.gapCell || {})[ck] || 0);
  const gWd = Number((st.gapWd || {})[ctx.weekday] || 0);
  const gPer = Number((st.gapPer || {})[ctx.period] || 0);
  const gTot = Number(st.gapTotal || 0);

  // ทั้งสี่แกนอยู่ในหน่วย "จำนวนใบ" เท่ากันแล้ว จึงชั่งน้ำหนักกันได้ตรง ๆ
  // ตัวเลขคือลำดับความสำคัญ ไม่ใช่การแปลงหน่วย
  const W = OPT.FAIR_WEIGHT;
  const score = gCell * W.cell + gWd * W.weekday + gPer * W.period + gTot * W.total
    // ส่วนผสมของเขาเองในรอบนี้ — กันคนที่ยอดรวมปกติแต่โดนเย็นรัว ๆ
    // ชั้นหลัก = ชั้นเดียวกับที่ใช้วัดส่วนต่างข้างบน
    //   เลือกคนคุมสอบ  → ส่วนผสมรวมทุกบทบาท
    //   เลือกคนจ่ายข้อสอบ → ส่วนผสมของเวร "จ่ายข้อสอบ" ของเขาเอง
    //     เพราะคนกระจายก็ต้องได้กระจาย ไม่ใช่ถึงคิวจ่ายทีไรได้เย็นวันเดิมทุกที
    + spreadScore_(ctx.mine, ctx.roundShares, ctx.weekday, ctx.period)
    // ชั้นรอง = อีกชั้นหนึ่ง คิดครึ่งเดียว ให้เห็นภาพรวมด้วยแต่ไม่กลบชั้นหลัก
    + spreadScore_(ctx.mineOther, ctx.otherShares, ctx.weekday, ctx.period) * OPT.SPREAD.OTHER;

  let penalty = 0;
  /* ctx.consecutiveDay = ข้อเท็จจริง (เมื่อวาน/พรุ่งนี้เขามีเวรไหม) · avoidConsecutiveDay = นโยบายของรอบ
     แยกกันไว้เพื่อให้ตัวเลขที่บันทึกยังจริงแม้ปิดค่าปรับ · ปิดได้ที่กติการอบ key penalty.consecutiveDay = FALSE
     ไม่ได้ส่งมา (เช่น เรียกตรงจากเทสต์เก่า) = เปิด ตามค่าตั้งต้น */
  const avoidConsec = ctx.avoidConsecutiveDay !== false;
  const consecDay = !!ctx.consecutiveDay && avoidConsec;
  if (ctx.adjacentSameDay) penalty += OPT.PENALTY.ADJACENT_PERIOD_SAME_DAY;
  // ครบโควตาบทบาทของรอบนี้แล้ว — ถอยไปให้คนที่ยังไม่ครบก่อน
  if (ctx.roleQuota) {
    penalty += Math.min(Number(ctx.roleDone || 0) * OPT.PENALTY.ROLE_EACH,
                        OPT.PENALTY.ROLE_BALANCE_MAX);
  }
  /* ⭐ ตามหลังในกลุ่มเฉพาะบทบาท → ถอยไว้ก่อนตอนเลือกบทบาท "อื่น"
     หน่วยของ reserveRole คือ "จำนวนใบที่ยังตามหลังค่ากลางของกลุ่มนั้น"
     ผู้เรียกเป็นคนตัดสินว่าใครเข้าข่ายและยังมีงานของบทบาทนั้นเหลืออยู่ไหม */
  if (ctx.reserveRole) {
    penalty += Math.min(Number(ctx.reserveRole) * OPT.PENALTY.ROLE_RESERVE,
                        OPT.PENALTY.ROLE_RESERVE_MAX);
  }
  if (ctx.isWeekend) {
    // เกินโควตาวันหยุดต่อคนของรอบนี้แล้ว — ถอยไปให้คนอื่นก่อนเสมอ
    if (ctx.weekendQuota && Number(st.weekendThisRound || 0) >= ctx.weekendQuota) {
      penalty += OPT.PENALTY.WEEKEND_OVER_QUOTA;
    }
    // เสียก้อนใหม่ หรือเติมอีกวันในก้อนที่เสียไปแล้ว — อย่างใดอย่างหนึ่งเสมอ
    if (ctx.weekendSameBlock) {
      // เต็มโควตาคนที่ยอมให้ได้เสาร์ชนอาทิตย์แล้วหรือยัง
      penalty += (ctx.pairsUsed >= ctx.pairsAllowed)
        ? OPT.PENALTY.WEEKEND_SAME_BLOCK_OVER_CAP
        : OPT.PENALTY.WEEKEND_SAME_BLOCK;
    } else {
      penalty += OPT.PENALTY.WEEKEND_NEW_BLOCK;
    }
    if (ctx.consecutiveWeekend) penalty += OPT.PENALTY.CONSECUTIVE_WEEKEND;
    // วันติดกันแบบข้ามเข้า/ออกวันหยุด (ศ.→ส. หรือ อา.→จ.) ยังคิดตามปกติ
    // แต่เสาร์ชนอาทิตย์ไม่คิดซ้ำ เพราะคิดไปแล้วที่ WEEKEND_SAME_BLOCK
    if (consecDay && !ctx.weekendSameBlock) penalty += OPT.PENALTY.CONSECUTIVE_DAY;
  } else if (consecDay) {
    penalty += OPT.PENALTY.CONSECUTIVE_DAY;
  }
  // เย็นเมื่อวาน → เช้าวันนี้ (หรือเย็นวันนี้ → เช้าพรุ่งนี้) พักไม่ถึง 14 ชม.
  // คิดเพิ่มจากโทษวันติดกันเสมอ ไม่ว่าจะเป็นวันธรรมดาหรือวันหยุด
  if (ctx.eveningToMorning) penalty += OPT.PENALTY.EVENING_TO_MORNING;
  if (ctx.isWeekend && Number(st.weekendRatio || 0) >= OPT.WEEKEND_HEAVY_THRESHOLD) {
    penalty += OPT.PENALTY.WEEKEND_HEAVY;
  }
  return score + penalty;
}

/**
 * ⭐ กฎนับ "ภาระเวร" — ใบเวรไหนนับเข้า stack บ้าง (ฟังก์ชันบริสุทธิ์ มีเทสต์คุม)
 *
 * เวรทุกใบยังอยู่ครบและยังแสดงผลครบ — ที่ทำตรงนี้คือทำเครื่องหมายว่าใบไหน "นับ"
 * ห้ามให้เวรหายเพื่อให้ตัวเลขสวย ใบที่ยุบต้องบอกได้ว่ายุบรวมกับใบไหน
 *
 * กติกา (ผู้ใช้ยืนยัน 2 ต.ค. 69 · ตรงกับ _output/build_frozen.py ขั้น ④):
 *   ก. เปิดห้อง = วันละ 1 เวร ไม่ว่าวันนั้นมีสอบกี่ช่วง — นับที่ใบของช่วงแรกสุดของวัน
 *   ข. ช่วงเดียวกันได้ทั้งจ่ายข้อสอบและคุมสอบ (ห้องเดียวในโซน) = ยังนับ 1 เวร
 *   ค. วันเดียวกันทั้งคุมสอบและเปิดห้อง = นับ 1 เวร (ใบเปิดห้องไม่นับเพิ่ม)
 *
 * เวร "อาจารย์คุมวิชาตนเอง" นับ 1 เหมือนกัน เพราะอาจารย์มี stack ของตัวเอง
 * (ผู้ใช้ยืนยัน 9 ธ.ค. 69) — แต่ค่าเฉลี่ย/ธงเตือนต้องคิดแยกกลุ่มจากพนักงาน
 * ⚠️ ต่างจาก build_frozen.py ที่ตั้งใบอาจารย์เป็น 0 เพราะกราฟนั้นเป็นกราฟภาระ "พนักงาน" ล้วน
 *
 * @param {Array} slips [{ key, email, date, start, role }] — key คืออะไรก็ได้ที่ไม่ซ้ำ
 * @return {Object} key → { count: 1|0, note: string }
 */
/** อ่านคอลัมน์ Count ของ snapshot — ว่าง = 1 (แถวที่เขียนไว้ก่อนมีคอลัมน์นี้) */
function snapCount_(v) {
  if (v === '' || v === null || v === undefined) return 1;
  return Number(v) ? 1 : 0;
}

function countDutyLoad_(slips) {
  const out = {};
  const byDay = {};
  (slips || []).forEach(function (s) {
    out[s.key] = { count: 1, note: '' };
    const k = String(s.email || '').toLowerCase() + '|' + String(s.date || '');
    (byDay[k] = byDay[k] || []).push(s);
  });

  Object.keys(byDay).forEach(function (dayKey) {
    const rows = byDay[dayKey];

    // ข. ช่วงเดียวกัน ถ้ามีใบจ่ายข้อสอบอยู่ ใบคุมสอบของช่วงนั้นไม่นับซ้ำ
    const bySlot = {};
    rows.forEach(function (s) {
      const k = String(s.start || '');
      (bySlot[k] = bySlot[k] || []).push(s);
    });
    Object.keys(bySlot).forEach(function (slotKey) {
      const slot = bySlot[slotKey];
      const hasDist = slot.some(function (s) { return s.role === 'จ่ายข้อสอบ'; });
      if (!hasDist) return;
      slot.forEach(function (s) {
        if (s.role !== 'คุมสอบ') return;
        out[s.key].count = 0;
        out[s.key].note = 'นับรวมเป็นเวรเดียวกับใบจ่ายข้อสอบช่วงเดียวกัน';
      });
    });

    // ก.+ค. เปิดห้องยุบเหลือวันละ 1 ใบ และถ้าวันนั้นมีเวรอื่นที่นับอยู่แล้ว ไม่นับเพิ่ม
    const openers = rows.filter(function (s) { return s.role === 'เปิดห้อง'; })
      .sort(function (a, b) { return String(a.start || '') < String(b.start || '') ? -1 : 1; });
    if (!openers.length) return;
    for (let i = 1; i < openers.length; i++) {
      out[openers[i].key].count = 0;
      out[openers[i].key].note = 'นับรวมเป็นเวรเดียวกับใบเปิดห้องใบแรกของวัน';
    }
    const otherCounted = rows.some(function (s) {
      return s.role !== 'เปิดห้อง' && out[s.key].count;
    });
    if (otherCounted) {
      out[openers[0].key].count = 0;
      out[openers[0].key].note = 'นับรวมเป็นเวรเดียวกับเวรอื่นในวันเดียวกัน';
    }
  });

  return out;
}


/**
 * อ่านสต๊อกของทุกคนจาก baseline + ร่างที่ล็อกแล้ว ให้อยู่ในรูปที่ pickScore_ ใช้ได้
 * นับ "รอบที่เคยมีสิทธิ์รับเวร" ไม่ใช่ "รอบที่ได้เวร" — คนที่มีสิทธิ์แต่ไม่ได้เวรเลย
 * ต้องนับว่าเขาผ่านรอบนั้นมาแล้ว ไม่งั้นอัตราต่อรอบจะเพี้ยน
 *
 * @param {string} [roleFilter] ถ้าระบุ (เช่น 'จ่ายข้อสอบ') จะนับเฉพาะแถวที่ Role ตรงกัน
 *   ใช้สร้างสต๊อก "ชั้นที่ 2" แยกเฉพาะบทบาทนั้น (ดู assignDuties_ ส่วนจ่ายข้อสอบ)
 *   ไม่ระบุ = พฤติกรรมเดิม นับรวมทุกบทบาท (ใช้กับคุมสอบ/เพดานวัน/ภาพรวม)
 *   ⚠️ Stack_Baseline ที่แปลงมาจาก Stack_Frequency_Input (convertFrequencyToBaseline)
 *   ใส่ Role='คุมสอบ' ให้ทุกแถวเสมอ (ข้อมูลกว้างไม่มีมิติบทบาท) สต๊อกแยกตามบทบาทอื่น ๆ
 *   จึงว่างจนกว่าจะมีรอบที่จัดร่างจริงถูกล็อก (Locked_Snapshot มี Role ถูกต้องจาก Duties จริง)
 */
function buildStacks_(session, roleFilter) {
  const db = getDb_();
  const per = {};
  const touch = function (email) {
    const e = String(email).toLowerCase();
    if (!per[e]) per[e] = { email: e, byCell: {}, byWeekday: {}, byPeriod: {},
                            total: 0, weekend: 0, rounds: 0, sessions: {} };
    return per[e];
  };
  const add = function (email, wd, period, n, sessionId) {
    const p = touch(email);
    const k = cellKey_(wd, period);
    p.byCell[k] = (p.byCell[k] || 0) + n;
    p.byWeekday[wd] = (p.byWeekday[wd] || 0) + n;
    p.byPeriod[period] = (p.byPeriod[period] || 0) + n;
    p.total += n;
    if (Number(wd) >= 6) p.weekend += n;
    if (sessionId) p.sessions[sessionId] = 1;
  };

  readSheet_(db, 'Stack_Baseline').forEach(function (r) {
    if (roleFilter && String(r.Role || '') !== roleFilter) return;
    add(r.Email, Number(r.Weekday || 0), String(r.Period),
        Number(r.Count || 0), String(r.Session_ID || 'baseline'));
  });
  readSheet_(db, 'Locked_Snapshot').forEach(function (r) {
    if (roleFilter && String(r.Role || '') !== roleFilter) return;
    // Count = 0 คือใบที่ยุบรวมกับใบอื่นไปแล้ว (กฎภาระเวรใน countDutyLoad_) ยังอยู่ในชีตแต่ไม่นับ
    // ว่าง = 1 เพื่อรองรับแถวที่เขียนไว้ก่อนมีคอลัมน์นี้
    add(r.Email, Number(r.Weekday || 0), String(r.Period),
        snapCount_(r.Count), String(r.Session_ID || ''));
  });

  // ทุกคนที่ active อยู่ ต้องมีแถวของตัวเอง แม้ไม่เคยได้เวรเลย
  // ไม่งั้นคนใหม่จะหายไปจากการคำนวณ แล้วโผล่มาตอนจ่ายเวรโดยไม่มีสต๊อก
  const startOf = {};
  readSheet_(db, 'People_Settings').forEach(function (r) {
    const e = String(r.Email).toLowerCase();
    if (String(r.Active).toUpperCase() === 'FALSE') return;
    touch(e);
    startOf[e] = ymd_(r.Start_Date);
  });

  // รอบที่ "มีสิทธิ์รับเวร" = รอบที่ล็อกแล้วและเริ่มงานก่อนรอบนั้นเริ่ม
  const lockedSessions = readSheet_(db, 'Sessions').filter(function (r) {
    return ['Locked', 'Swap', 'Final', 'Closed'].indexOf(String(r.Status)) >= 0 &&
           String(r.Session_ID).trim() !== session;
  });
  Object.keys(per).forEach(function (e) {
    const start = startOf[e] || '';
    per[e].rounds = lockedSessions.filter(function (r) {
      return !start || ymd_(r.Exam_Start) >= start;
    }).length;
    per[e].weekendRatio = per[e].total ? per[e].weekend / per[e].total : 0;
    per[e].isNew = per[e].rounds < Number(OPT.NEWCOMER_GRACE_ROUNDS || 0);
  });

  /* ⭐ ไม้บรรทัดคิดจาก "พนักงาน" เท่านั้น (มติผู้ใช้ 9 ธ.ค. 69: คิดแยกกลุ่ม)
     ตั้งแต่ Locked_Snapshot เก็บเวรอาจารย์คุมวิชาตนเองด้วย อาจารย์จึงมีแถวใน per
     คนละ 1–2 ใบต่อรอบ ถ้าเอามาหาค่ากลางรวมกัน median ของทีมจะถูกถ่วงให้ต่ำลง
     แล้ว ref ของพนักงานทุกคนจะเพี้ยนไปทั้งระบบ — นี่กระทบการเลือกคนจริง ไม่ใช่แค่หน้าจอ
     (ไม่มีชีต Contacts / อ่านไม่ได้ = ถือเป็นพนักงานทั้งหมด = พฤติกรรมเดิมเป๊ะ) */
  const groupBy = {};
  try {
    readSheet_(db, 'Contacts').forEach(function (r) {
      const e = String(r.Email || '').toLowerCase();
      if (e) groupBy[e] = String(r.Type || '').toLowerCase() === 'faculty' ? 'faculty' : 'support';
    });
  } catch (e) { Logger.log('buildStacks_ อ่าน Contacts ไม่ได้ ถือว่าเป็นพนักงานทั้งหมด: ' + e.message); }

  const list = Object.keys(per).map(function (e) {
    per[e].group = groupBy[e] || 'support';
    return per[e];
  });
  const staff = list.filter(function (p) { return p.group !== 'faculty'; });
  const faculty = list.filter(function (p) { return p.group === 'faculty'; });
  const teamRate = teamMedianRate_(staff);
  const facultyRate = teamMedianRate_(faculty);

  // สัดส่วนงานที่มีจริงของแต่ละช่อง — รวมจากสต๊อกของพนักงาน
  // นี่คือ "โลกที่เกิดขึ้นจริง" ที่ใช้เป็นตัวตั้งของการ normalize
  // เวรอาจารย์คุมวิชาตนเองไม่ใช่งานที่ระบบเอามาจ่าย จึงไม่นับเป็นอุปทานของช่อง
  const supply = [];
  staff.forEach(function (p) {
    Object.keys(p.byCell).forEach(function (k) {
      const parts = k.split('|');
      supply.push({ weekday: Number(parts[0]), period: parts[1], count: p.byCell[k] });
    });
  });
  const shares = supplyShares_(supply);

  // อาจารย์วัดกับไม้บรรทัดของกลุ่มตัวเอง ไม่เอาไปเทียบกับพนักงาน
  list.forEach(function (p) {
    const rate = p.group === 'faculty' ? facultyRate : teamRate;
    attachGaps_(p, shares, rate);
    p.fairIndex = Math.round(fairIndex_(p, rate) * 100) / 100;
  });
  return { people: list, teamRate: Math.round(teamRate * 100) / 100,
           facultyRate: Math.round(facultyRate * 100) / 100,
           staffCount: staff.length, facultyCount: faculty.length,
           shares: shares };
}

/**
 * เสนอรอบสลับผู้เปิดห้อง — สลับวันเว้นวันตามลำดับวันสอบ
 * เป็นแค่ข้อเสนอ Admin แก้รายวันได้ เพราะอยู่นอกขอบเขต optimizer
 */
function proposeOpenerRotation_(examDates, openerEmails) {
  if (!openerEmails || openerEmails.length < 2) return [];
  const dates = (examDates || []).slice().sort();

  const isWeekend = function (d) { return weekdayOf_(d) >= 6; };
  /* เสาร์กับอาทิตย์ถัดไปคือสุดสัปดาห์ก้อนเดียวกัน ใช้วันเสาร์เป็นชื่อก้อน */
  const weekendKey = function (d) { return weekdayOf_(d) === 7 ? addDays_(d, -1) : d; };

  const wkDays = dates.filter(isWeekend);
  const plainDays = dates.filter(function (d) { return !isWeekend(d); });

  const opened = {};        // email → จำนวนวันที่เปิดไปแล้ว
  const wkDaysOf = {};      // email → จำนวนวันหยุดที่เปิดไปแล้ว
  const blockOf = {};       // email → { ชื่อก้อนสุดสัปดาห์: true }
  openerEmails.forEach(function (e) { opened[e] = 0; wkDaysOf[e] = 0; blockOf[e] = {}; });

  /**
   * ⭐ จัดวันหยุดก่อนเสมอ เพราะเป็นวันที่คนหวงที่สุดและมีน้อย
   *
   * เพดานวันหยุดต่อคน = เฉลี่ยขึ้น ถ้าคนพอ ทุกคนได้ไม่เกิน 1 วัน
   * แปลว่าไม่มีทั้งเสาร์ชนอาทิตย์และไม่มีใครเสียสองสุดสัปดาห์
   *
   * ถ้าคนไม่พอ (ของจริงคณะมีคนหมุนเปิดห้องแค่ 2 คน กับวันหยุด 4 วัน)
   * บางคนต้องรับ 2 วันแน่ ๆ — ตอนนั้นให้ "อยู่ก้อนเดียวกัน" ดีกว่าคนละก้อน
   * เพราะเสียสุดสัปดาห์เดียวจบ ยังเหลืออีกสุดสัปดาห์ว่างสนิท
   */
  const capPerPerson = Math.max(1, Math.ceil(wkDays.length / openerEmails.length));

  const out = [];
  wkDays.forEach(function (d) {
    const wk = weekendKey(d);
    const pick = openerEmails.slice().filter(function (e) {
      return wkDaysOf[e] < capPerPerson;
    }).sort(function (a2, b2) {
      // 1) คนที่อยู่ก้อนนี้อยู่แล้วและยังมีโควตาเหลือ — รับต่อให้จบก้อน
      const ia = blockOf[a2][wk] ? 0 : 1, ib = blockOf[b2][wk] ? 0 : 1;
      if (ia !== ib) return ia - ib;
      // 2) คนที่ยังไม่เคยแตะวันหยุดเลย มาก่อนคนที่เคยแตะก้อนอื่น
      const ta = Object.keys(blockOf[a2]).length, tb = Object.keys(blockOf[b2]).length;
      if (ta !== tb) return ta - tb;
      if (opened[a2] !== opened[b2]) return opened[a2] - opened[b2];
      return openerEmails.indexOf(a2) - openerEmails.indexOf(b2);
    });
    const e = pick.length ? pick[0] : openerEmails[0];
    opened[e]++; wkDaysOf[e]++; blockOf[e][wk] = true;
    out.push({ date: d, email: e });
  });

  // วันธรรมดา: หมุนตามคนที่เปิดไปน้อยที่สุด เพื่อให้ยอดรวมทั้งรอบยังเท่า ๆ กัน
  plainDays.forEach(function (d) {
    const e = openerEmails.slice().sort(function (a2, b2) {
      if (opened[a2] !== opened[b2]) return opened[a2] - opened[b2];
      return openerEmails.indexOf(a2) - openerEmails.indexOf(b2);
    })[0];
    opened[e]++;
    out.push({ date: d, email: e });
  });

  return out.sort(function (a2, b2) { return a2.date.localeCompare(b2.date); });
}

/* ══════════════════════════════════════════════════════════════
   F) การนับ "งาน" ต่อคนต่อวัน
   ══════════════════════════════════════════════════════════════ */

/**
 * จ่ายข้อสอบ + คุมสอบ ในช่วงเดียวกัน นับเป็น 1 งาน
 * ได้เฉพาะกรณีที่โซนซึ่งเขารับผิดชอบมี "ห้องเดียว" ในช่วงนั้น
 * ถ้ามีหลายห้อง เขาต้องเดินส่งหลายห้อง จึงคุมสอบไปด้วยไม่ได้ตั้งแต่แรก
 *
 * @param {Array} assigns งานของคนนี้ในช่วงเวลาเดียวกัน เช่น
 *                        [{role:'จ่ายข้อสอบ', zone:'PS', roomsInZone:1},
 *                         {role:'คุมสอบ',     zone:'PS', room:'PSB1101'}]
 * @return {number} จำนวนงานที่นับจริง
 */
function jobsInSlot_(assigns) {
  if (!assigns || !assigns.length) return 0;
  const dist = assigns.filter(function (a) { return a.role === 'จ่ายข้อสอบ'; })[0];
  const invig = assigns.filter(function (a) { return a.role === 'คุมสอบ'; });

  // จ่ายข้อสอบ + คุมสอบ ในโซนเดียวกันที่มีห้องเดียว = งานเดียว
  if (dist && invig.length === 1 &&
      invig[0].zone === dist.zone &&
      distCanInvigilate_(dist.roomsInZone)) {
    return assigns.length - 1;
  }
  return assigns.length;
}

/**
 * คนนี้รับงานนี้เพิ่มได้ไหมในวันนั้น
 * พนักงาน: 1 งาน/วัน เป็นกฎแข็งตอน optimize
 * อาจารย์: ไม่จำกัด เพราะต้องคุมวิชาตัวเองตามที่ตารางสอบกำหนด และมาด้วยความเต็มใจ
 */
function canTakeMoreToday_(personType, jobsToday, isOptimize) {
  if (personType === 'faculty' && !OPT.DAY_CAP_APPLIES_TO_FACULTY) return true;
  const cap = isOptimize ? OPT.MAX_DUTIES_PER_DAY_OPTIMIZE : OPT.MAX_DUTIES_PER_DAY_SWAP;
  return Number(jobsToday || 0) < cap;
}
