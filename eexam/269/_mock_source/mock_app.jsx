
const INK = '#1B2A4A';
const PER = [
  { id: 'P1', time: '08:00–11:00', t1: '08:00', t2: '11:00', c: '#D98A2B', bg: '#FBF0DF' },
  { id: 'P2', time: '12:00–15:00', t1: '12:00', t2: '15:00', c: '#2E8C86', bg: '#E4F1EF' },
  { id: 'P3', time: '15:30–18:30', t1: '15:30', t2: '18:30', c: '#6B5BA6', bg: '#ECE8F6' }
];
const DAYS = [
  { day: '21', wd: 'พ.', we: false }, { day: '22', wd: 'พฤ.', we: false },
  { day: '23', wd: 'ศ.', we: false }, { day: '24', wd: 'ส.', we: true },
  { day: '25', wd: 'อา.', we: true }, { day: '26', wd: 'จ.', we: false },
  { day: '27', wd: 'อ.', we: false }, { day: '28', wd: 'พ.', we: false }
];
const ROOMS = {
  'PSB 1101': { building: 'อาคารรัฐศาสตร์ ชั้น 1', site: 'PS', borrowed: false, owner: 'คณะรัฐศาสตร์ฯ', exam: 80 },
  'PSB 1102': { building: 'อาคารรัฐศาสตร์ ชั้น 1', site: 'PS', borrowed: false, owner: 'คณะรัฐศาสตร์ฯ', exam: 80 },
  'ห้องประชุมใหญ่': { building: 'อาคาร 50 ปี ชั้น 2', site: 'PS', borrowed: false, owner: 'คณะรัฐศาสตร์ฯ', exam: 150 },
  'ECB.2201': { building: 'อาคารเศรษฐศาสตร์ ชั้น 2', site: 'EC', borrowed: true, owner: 'คณะเศรษฐศาสตร์', exam: 70 },
  'ECB.2301': { building: 'อาคารเศรษฐศาสตร์ ชั้น 3', site: 'EC', borrowed: true, owner: 'คณะเศรษฐศาสตร์', exam: 25 },
  'ECB.2302': { building: 'อาคารเศรษฐศาสตร์ ชั้น 3', site: 'EC', borrowed: true, owner: 'คณะเศรษฐศาสตร์', exam: 25 },
  'ห้องสัมมนาชั้น 2': { building: 'อาคารเศรษฐศาสตร์ ชั้น 2', site: 'EC', borrowed: true, owner: 'คณะเศรษฐศาสตร์', exam: 35 },
  'ห้องพักเจ้าหน้าที่': { building: 'อาคารรัฐศาสตร์ ชั้น 1', site: 'PS', borrowed: false, owner: 'คณะรัฐศาสตร์ฯ', exam: 0 },
  'อาคารรัฐศาสตร์': { building: 'ทุกห้องของวันนั้น', site: 'PS', borrowed: false, owner: 'คณะรัฐศาสตร์ฯ', exam: 0 }
};
const ME = 'kamolchanok';
const PEOPLE = {
  kamolchanok: { name: 'นางสาว กมลชนก ใจแก้ว', short: 'กมลชนก', ini: 'กม', unit: 'งานบริการการศึกษา', type: 'support', typeTh: 'พนักงาน', invig: true, pool: true, opener: false, color: '#D98A2B' },
  thanakrit: { name: 'นาย ธนกฤต อินทวงศ์', short: 'ธนกฤต', ini: 'ธน', unit: 'งานบริการการศึกษา', type: 'support', typeTh: 'พนักงาน', invig: true, pool: true, opener: true, color: '#2E8C86' },
  surachai: { name: 'นาย สุรชัย พรหมเมือง', short: 'สุรชัย', ini: 'สร', unit: 'งานอาคารสถานที่', type: 'support', typeTh: 'พนักงาน', invig: false, pool: false, opener: true, color: '#6B5BA6', flag: 'เปิดห้องได้อย่างเดียว — คุมสอบไม่ได้ และไม่นับ stack คุมสอบ จึงแลกเวรคุมสอบกับคนนี้ไม่ได้' },
  chalita: { name: 'นางสาว ชลิตา วงศ์คำ', short: 'ชลิตา', ini: 'ชล', unit: 'งานบริการการศึกษา', type: 'support', typeTh: 'พนักงาน', invig: true, pool: true, opener: false, color: '#8FA0C0', flag: 'พนักงานใหม่ (เริ่ม 1 ก.ย. 2569) — stack เริ่มจาก 0' },
  methawee: { name: 'ผศ.ดร. เมธาวี บุญรอด', short: 'เมธาวี', ini: 'มธ', unit: 'สำนักวิชาการเมืองการปกครอง', type: 'faculty', typeTh: 'อาจารย์', invig: true, pool: false, opener: false, color: '#C2452D', flag: 'อาจารย์ — ระบบไม่ assign ให้ คุมวิชาของตนเองเท่านั้น' }
};
const CP_ORDER = ['thanakrit', 'chalita', 'surachai', 'methawee'];

function mk(id, email, day, per, role, section, subject, room, status) {
  return { id: 'DTY-1/2569-FINAL-' + id, sid: id, email, day, per, role, section, subject, room, status };
}
const DUTIES = [
  mk('000104', ME, '22', 'P1', 'คุมสอบ', '127101-001', 'Introduction to Political Science', 'PSB 1101', 'ยืนยันแล้ว'),
  mk('000118', ME, '23', 'P2', 'จ่ายข้อสอบ', '—', 'จ่ายข้อสอบทุกห้อง ช่วง P2', 'ห้องพักเจ้าหน้าที่', 'ยืนยันแล้ว'),
  mk('000123', ME, '25', 'P1', 'คุมสอบ', '127312-001', 'Modern Thai State and Political Dynamics', 'ECB.2201', 'ยืนยันแล้ว'),
  mk('000140', ME, '26', 'P3', 'คุมสอบ', '127210-002', 'Public Policy Process', 'ห้องประชุมใหญ่', 'รอยืนยัน'),
  mk('000151', ME, '27', 'P2', 'คุมสอบ', '127101-003', 'Introduction to Political Science', 'PSB 1101', 'รอยืนยัน'),
  mk('000097', 'thanakrit', '21', 'P2', 'คุมสอบ', '127101-002', 'Introduction to Political Science', 'PSB 1102', 'ยืนยันแล้ว'),
  mk('000105', 'thanakrit', '22', 'P1', 'คุมสอบ', '127105-001', 'Thai Politics and Government', 'PSB 1101', 'ยืนยันแล้ว'),
  mk('000112', 'thanakrit', '24', 'P1', 'เปิดห้อง', '—', 'เปิด-ปิดห้องสอบทั้งวัน', 'อาคารรัฐศาสตร์', 'ยืนยันแล้ว'),
  mk('000131', 'thanakrit', '25', 'P3', 'คุมสอบ', '127410-001', 'Comparative Politics', 'PSB 1101', 'ประกาศแลก'),
  mk('000145', 'thanakrit', '26', 'P1', 'จ่ายข้อสอบ', '—', 'จ่ายข้อสอบทุกห้อง ช่วง P1', 'ห้องพักเจ้าหน้าที่', 'ยืนยันแล้ว'),
  mk('000158', 'thanakrit', '27', 'P3', 'คุมสอบ', '127312-003', 'Modern Thai State and Political Dynamics', 'ECB.2301', 'ยืนยันแล้ว'),
  mk('000166', 'thanakrit', '28', 'P2', 'คุมสอบ', '127101-005', 'Introduction to Political Science', 'PSB 1102', 'ยืนยันแล้ว'),
  mk('000201', 'chalita', '21', 'P2', 'คุมสอบ', '127101-004', 'Introduction to Political Science', 'ECB.2201', 'ยืนยันแล้ว'),
  mk('000208', 'chalita', '24', 'P2', 'คุมสอบ', '127312-002', 'Modern Thai State and Political Dynamics', 'ECB.2302', 'ประกาศแลก'),
  mk('000215', 'chalita', '27', 'P1', 'คุมสอบ', '127105-002', 'Thai Politics and Government', 'PSB 1102', 'ยืนยันแล้ว'),
  mk('000301', 'surachai', '21', 'P1', 'เปิดห้อง', '—', 'เปิด-ปิดห้องสอบทั้งวัน', 'อาคารรัฐศาสตร์', 'ยืนยันแล้ว'),
  mk('000308', 'surachai', '23', 'P1', 'เปิดห้อง', '—', 'เปิด-ปิดห้องสอบทั้งวัน', 'อาคารรัฐศาสตร์', 'ยืนยันแล้ว'),
  mk('000315', 'surachai', '25', 'P1', 'เปิดห้อง', '—', 'เปิด-ปิดห้องสอบทั้งวัน', 'อาคารรัฐศาสตร์', 'ยืนยันแล้ว'),
  mk('000401', 'methawee', '23', 'P1', 'อาจารย์คุมวิชาตนเอง', '127312-004', 'Modern Thai State and Political Dynamics', 'ECB.2301', 'ยืนยันแล้ว'),
  mk('000408', 'methawee', '26', 'P2', 'อาจารย์คุมวิชาตนเอง', '127410-002', 'Comparative Politics', 'PSB 1101', 'ยืนยันแล้ว')
];
const ROLE_ABBR = { 'คุมสอบ': 'คุม', 'จ่ายข้อสอบ': 'จ่าย', 'เปิดห้อง': 'เปิด', 'อาจารย์คุมวิชาตนเอง': 'อจ.' };
const STATUS_STYLE = {
  'ยืนยันแล้ว': { bg: '#EAF3EE', fg: '#2F7A4F' },
  'รอยืนยัน': { bg: '#FBF0DF', fg: '#8A5A1A' },
  'ประกาศแลก': { bg: '#FCE9E5', fg: '#C2452D' },
  'รอคู่แลกตอบ': { bg: '#ECE8F6', fg: '#514189' },
  'รอ Admin อนุมัติ': { bg: '#ECE8F6', fg: '#514189' },
  'แจ้งติดขัด': { bg: '#FCE9E5', fg: '#C2452D' },
  'แลกสำเร็จ': { bg: '#EAF3EE', fg: '#2F7A4F' }
};
const STAFF_TABS = [
  { id: 'my', label: 'เวรของฉัน', en: 'My Duties' },
  { id: 'confirm', label: 'ยืนยันร่าง', en: 'Confirm Draft' },
  { id: 'swap', label: 'แลกเวร', en: 'Compare & Swap' },
  { id: 'report', label: 'รายงานของฉัน', en: 'My Reports' },
  { id: 'history', label: 'ประวัติ', en: 'Duty History' }
];
const ADMIN_TABS = [
  { id: 'board', label: 'ตารางรอบสอบ', en: 'Session Board' },
  { id: 'queue', label: 'คิวอนุมัติแลก', en: 'Approvals' },
  { id: 'stack', label: 'Stack ความเป็นธรรม', en: 'Fairness' },
  { id: 'areport', label: 'รายงาน', en: 'Reports' },
  { id: 'rooms', label: 'จัดการห้อง', en: 'Rooms' },
  { id: 'people', label: 'จัดการคน', en: 'People' },
  { id: 'settings', label: 'ตั้งค่ารอบ', en: 'Session' }
];
const HEAT = [
  [2, 3, 1, 1, 2, 0, 0],
  [3, 2, 2, 1, 1, 1, 0],
  [1, 2, 3, 0, 1, 0, 0]
];
const HEAT_BG = ['#F4F1E8', '#D8DEE9', '#9FB0C9', '#5D739A', '#2C426E', '#1B2A4A'];
const B = (subs, stu, have, need, rooms, own, dist, opener, ok, tot, pending, swaps) =>
  ({ subs, stu, have, need, rooms, own, dist, opener, ok, tot, pending: pending || 0, swaps: swaps || 0 });
const BOARD = [
  [B(3, 210, 230, 210, 4, 2, 'ปวีณา', 'สุรชัย', 8, 8), B(4, 265, 290, 265, 5, 3, 'อรพรรณ', 'ธนกฤต', 9, 10, 1), null,
   B(2, 96, 115, 96, 2, 2, 'กมลชนก', 'สุรชัย', 4, 4), B(5, 320, 290, 320, 6, 3, 'ณัฐพงษ์', 'สุรชัย', 10, 12, 2),
   B(3, 180, 195, 180, 3, 2, 'ธนกฤต', 'ธนกฤต', 7, 7), B(2, 128, 150, 128, 2, 1, 'วรินทร', 'สุรชัย', 5, 5), B(3, 172, 195, 172, 3, 2, 'พีรพัฒน์', 'ธนกฤต', 6, 6)],
  [B(4, 240, 265, 240, 5, 3, 'ธนกฤต', 'สุรชัย', 9, 9, 0, 2), B(2, 110, 150, 110, 2, 1, 'ชลิตา', 'ธนกฤต', 4, 4), B(3, 190, 195, 190, 3, 2, 'กมลชนก', 'สุรชัย', 7, 8, 1),
   B(3, 165, 185, 165, 3, 2, 'อรพรรณ', 'สุรชัย', 6, 6, 0, 1), null,
   B(2, 84, 115, 84, 2, 2, 'ปวีณา', 'ธนกฤต', 3, 3), B(4, 248, 265, 248, 5, 3, 'ณัฐพงษ์', 'สุรชัย', 9, 9), B(2, 120, 150, 120, 2, 1, 'วรินทร', 'ธนกฤต', 5, 5)],
  [B(2, 130, 150, 130, 2, 1, 'พีรพัฒน์', 'สุรชัย', 5, 5), B(3, 176, 195, 176, 3, 2, 'วรินทร', 'ธนกฤต', 6, 7, 1), null,
   null, B(2, 105, 115, 105, 2, 2, 'ธนกฤต', 'สุรชัย', 4, 4), B(3, 185, 195, 185, 3, 2, 'ชลิตา', 'ธนกฤต', 7, 7), null, B(2, 92, 115, 92, 2, 2, 'อรพรรณ', 'ธนกฤต', 4, 4)]
];
const PAPER_R1 = [
  { date: 'พฤ. 22 ต.ค.', per: 'P1', role: 'คุมสอบ', section: '127101-001', subject: 'Introduction to Political Science', room: 'PSB 1101', mates: 'ธนกฤต, ชลิตา', dist: 'อรพรรณ', opener: 'ธนกฤต', origin: 'ยืนยันแล้ว' },
  { date: 'ศ. 23 ต.ค.', per: 'P2', role: 'จ่ายข้อสอบ', section: '—', subject: 'จ่ายข้อสอบทุกห้อง ช่วง P2', room: 'ห้องพักเจ้าหน้าที่', mates: 'อรพรรณ', dist: 'กมลชนก', opener: 'สุรชัย', origin: 'ยืนยันแล้ว' },
  { date: 'อา. 25 ต.ค.', per: 'P1', role: 'คุมสอบ', section: '127312-001', subject: 'Modern Thai State and Political Dynamics', room: 'ECB.2201', mates: 'ชลิตา, วรินทร', dist: 'ณัฐพงษ์', opener: 'สุรชัย', origin: 'ยืนยันแล้ว' },
  { date: 'จ. 26 ต.ค.', per: 'P3', role: 'คุมสอบ', section: '127210-002', subject: 'Public Policy Process', room: 'ห้องประชุมใหญ่', mates: 'พีรพัฒน์, ชลิตา', dist: 'ปวีณา', opener: 'ธนกฤต', origin: 'ยืนยันแล้ว' },
  { date: 'อ. 27 ต.ค.', per: 'P2', role: 'คุมสอบ', section: '127101-003', subject: 'Introduction to Political Science', room: 'PSB 1101', mates: 'วรินทร, อรพรรณ', dist: 'วรินทร', opener: 'สุรชัย', origin: 'ยืนยันแล้ว' }
];
const PAPER_R2 = [
  { date: 'พ. 21 ต.ค.', per: 'P2', role: 'คุมสอบ', section: '127101-002', subject: 'Introduction to Political Science', room: 'PSB 1102', mates: 'ชลิตา, ปวีณา', dist: 'ธนกฤต', opener: 'สุรชัย', origin: 'แลกเข้า (จาก ธนกฤต อินทวงศ์)' },
  { date: 'พฤ. 22 ต.ค.', per: 'P1', role: 'คุมสอบ', section: '127101-001', subject: 'Introduction to Political Science', room: 'PSB 1101', mates: 'ธนกฤต, ชลิตา', dist: 'อรพรรณ', opener: 'ธนกฤต', origin: 'ตามร่าง' },
  { date: 'ศ. 23 ต.ค.', per: 'P2', role: 'จ่ายข้อสอบ', section: '—', subject: 'จ่ายข้อสอบทุกห้อง ช่วง P2', room: 'ห้องพักเจ้าหน้าที่', mates: 'อรพรรณ', dist: 'กมลชนก', opener: 'สุรชัย', origin: 'ตามร่าง' },
  { date: 'อา. 25 ต.ค.', per: 'P1', role: 'คุมสอบ', section: '127312-001', subject: 'Modern Thai State and Political Dynamics', room: 'ECB.2201', mates: 'ชลิตา, วรินทร', dist: 'ณัฐพงษ์', opener: 'สุรชัย', origin: 'แลกออก (ให้ ธนกฤต อินทวงศ์)' },
  { date: 'จ. 26 ต.ค.', per: 'P3', role: 'คุมสอบ', section: '127210-002', subject: 'Public Policy Process', room: 'ห้องประชุมใหญ่', mates: 'พีรพัฒน์, ชลิตา', dist: 'ปวีณา', opener: 'ธนกฤต', origin: 'ตามร่าง' },
  { date: 'อ. 27 ต.ค.', per: 'P2', role: 'คุมสอบ', section: '127101-003', subject: 'Introduction to Political Science', room: 'PSB 1101', mates: 'วรินทร, อรพรรณ', dist: 'วรินทร', opener: 'สุรชัย', origin: 'ตามร่าง' }
];
const HISTORY = [
  { s: '1/2569-FINAL', r: '21 ต.ค. – 2 พ.ย. 2569', i: [
    { d: 'พ. 21 ต.ค.', per: 'P2', role: 'คุมสอบ', sec: '127101-002', sub: 'Introduction to Political Science', room: 'PSB 1102', id: 'DTY-1/2569-FINAL-000097', o: 'แลกเข้า (จาก ธนกฤต)' },
    { d: 'พฤ. 22 ต.ค.', per: 'P1', role: 'คุมสอบ', sec: '127101-001', sub: 'Introduction to Political Science', room: 'PSB 1101', id: 'DTY-1/2569-FINAL-000104', o: 'ตามร่าง' },
    { d: 'ศ. 23 ต.ค.', per: 'P2', role: 'จ่ายข้อสอบ', sec: '—', sub: 'จ่ายข้อสอบทุกห้อง', room: 'ห้องพักเจ้าหน้าที่', id: 'DTY-1/2569-FINAL-000118', o: 'ตามร่าง' },
    { d: 'จ. 26 ต.ค.', per: 'P3', role: 'คุมสอบ', sec: '127210-002', sub: 'Public Policy Process', room: 'ห้องประชุมใหญ่', id: 'DTY-1/2569-FINAL-000140', o: 'ตามร่าง' },
    { d: 'อ. 27 ต.ค.', per: 'P2', role: 'คุมสอบ', sec: '127101-003', sub: 'Introduction to Political Science', room: 'PSB 1101', id: 'DTY-1/2569-FINAL-000151', o: 'ตามร่าง' }
  ] },
  { s: '1/2569-MID', r: '18 – 24 ส.ค. 2569', i: [
    { d: 'อ. 18 ส.ค.', per: 'P1', role: 'คุมสอบ', sec: '127312-002', sub: 'Modern Thai State and Political Dynamics', room: 'ECB.2301', id: 'DTY-1/2569-MID-000061', o: 'ตามร่าง' },
    { d: 'พฤ. 20 ส.ค.', per: 'P3', role: 'คุมสอบ', sec: '127410-001', sub: 'Comparative Politics', room: 'PSB 1101', id: 'DTY-1/2569-MID-000078', o: 'รับแทน (จาก ปวีณา)' },
    { d: 'ส. 22 ส.ค.', per: 'P2', role: 'จ่ายข้อสอบ', sec: '—', sub: 'จ่ายข้อสอบทุกห้อง', room: 'ห้องพักเจ้าหน้าที่', id: 'DTY-1/2569-MID-000090', o: 'ตามร่าง' }
  ] },
  { s: '2/2568-FINAL', r: '4 – 15 มี.ค. 2569', i: [
    { d: 'พ. 4 มี.ค.', per: 'P1', role: 'คุมสอบ', sec: '127101-004', sub: 'Introduction to Political Science', room: 'PSB 1102', id: 'DTY-2/2568-FINAL-000014', o: 'ตามร่าง' },
    { d: 'ศ. 6 มี.ค.', per: 'P2', role: 'คุมสอบ', sec: '127210-001', sub: 'Public Policy Process', room: 'ห้องประชุมใหญ่', id: 'DTY-2/2568-FINAL-000037', o: 'ตามร่าง' },
    { d: 'อา. 8 มี.ค.', per: 'P3', role: 'คุมสอบ', sec: '127410-002', sub: 'Comparative Politics', room: 'ECB.2201', id: 'DTY-2/2568-FINAL-000052', o: 'แลกเข้า (จาก อรพรรณ)' }
  ] }
];
const ROOM_LIST = [
  { c: 'PSB 1101', n: 'ห้องบรรยาย 1101', b: 'อาคารรัฐศาสตร์ · ชั้น 1', o: 'คณะรัฐศาสตร์ฯ (ของเรา)', cap: 120, ex: 80, bw: false, act: true },
  { c: 'PSB 1102', n: 'ห้องบรรยาย 1102', b: 'อาคารรัฐศาสตร์ · ชั้น 1', o: 'คณะรัฐศาสตร์ฯ (ของเรา)', cap: 120, ex: 80, bw: false, act: true },
  { c: 'PSB-HALL', n: 'ห้องประชุมใหญ่ อาคาร 50 ปี', b: 'อาคาร 50 ปี · ชั้น 2', o: 'คณะรัฐศาสตร์ฯ (ของเรา)', cap: 220, ex: 150, bw: false, act: true },
  { c: 'ECB.2201', n: 'ห้องบรรยาย 2201', b: 'อาคารเศรษฐศาสตร์ · ชั้น 2', o: 'ยืม: คณะเศรษฐศาสตร์', cap: 100, ex: 70, bw: true, act: true, ct: 'คุณสมหญิง (ประสานงาน) 08x-xxx-1122', ref: 'ที่ ศศ.1194/2569', bs: 'ยืนยันแล้ว' },
  { c: 'ECB.2301', n: 'ห้องบรรยาย 2301', b: 'อาคารเศรษฐศาสตร์ · ชั้น 3', o: 'ยืม: คณะเศรษฐศาสตร์', cap: 40, ex: 25, bw: true, act: true, ct: 'คุณสมหญิง 08x-xxx-1122', ref: 'ที่ ศศ.1194/2569', bs: 'ยืนยันแล้ว' },
  { c: 'ECB.2302', n: 'ห้องบรรยาย 2302', b: 'อาคารเศรษฐศาสตร์ · ชั้น 3', o: 'ยืม: คณะเศรษฐศาสตร์', cap: 40, ex: 25, bw: true, act: true, ct: 'คุณสมหญิง 08x-xxx-1122', ref: 'ที่ ศศ.1194/2569', bs: 'ขอยืมแล้ว' },
  { c: 'ECB-SEM2', n: 'ห้องสัมมนาชั้น 2', b: 'อาคารเศรษฐศาสตร์ · ชั้น 2', o: 'ยืม: คณะเศรษฐศาสตร์', cap: 50, ex: 35, bw: true, act: true, ct: 'คุณสมหญิง 08x-xxx-1122', ref: 'ที่ ศศ.1194/2569', bs: 'ขอยืมแล้ว' },
  { c: 'PSB 2204', n: 'ห้องบรรยาย 2204 (ปรับปรุง)', b: 'อาคารรัฐศาสตร์ · ชั้น 2', o: 'คณะรัฐศาสตร์ฯ (ของเรา)', cap: 60, ex: 40, bw: false, act: false }
];
const AVAIL = [
  [[1,1,1],[1,1,1],[1,1,0],[1,1,0],[1,1,1],[1,1,1],[1,1,0],[1,1,1]],
  [[1,1,0],[1,1,1],[1,1,1],[1,1,0],[1,1,1],[1,1,1],[1,1,0],[1,1,1]],
  [[1,1,1],[1,1,1],[0,0,0],[0,1,0],[1,1,1],[1,1,1],[1,1,0],[1,1,1]],
  [[1,1,0],[1,1,1],[1,0,0],[1,1,0],[1,1,1],[1,1,0],[1,1,0],[1,1,0]],
  [[0,1,0],[1,1,1],[1,0,0],[1,1,0],[1,1,0],[1,1,0],[1,0,0],[1,1,0]],
  [[0,1,0],[1,1,0],[0,0,0],[1,1,0],[1,1,0],[0,1,0],[1,0,0],[1,1,0]],
  [[0,0,0],[0,1,0],[0,0,0],[0,1,0],[1,1,0],[0,1,0],[0,0,0],[0,1,0]]
];
const PEOPLE_LIST = [
  { n: 'นางสาว ปวีณา ศรีวิชัย', e: 'paweena.s@cmu.ac.th', u: 'หน่วยบริหารงานบุคคล', i: 'ปว', c: '#D98A2B', m: '08x-xxx-3401', t: 'support', iv: true, pl: true, op: false },
  { n: 'นาย ธนกฤต อินทวงศ์', e: 'thanakrit.i@cmu.ac.th', u: 'งานบริการการศึกษา', i: 'ธน', c: '#2E8C86', m: '08x-xxx-7712', t: 'support', iv: true, pl: true, op: true, tag: 'ผู้เปิดห้องสลับวัน' },
  { n: 'นาย สุรชัย พรหมเมือง', e: 'surachai.p@cmu.ac.th', u: 'งานอาคารสถานที่', i: 'สร', c: '#6B5BA6', m: '08x-xxx-2280', t: 'support', iv: false, pl: false, op: true, tag: 'เปิดห้องอย่างเดียว · คุมสอบไม่ได้' },
  { n: 'นางสาว กมลชนก ใจแก้ว', e: 'kamolchanok.j@cmu.ac.th', u: 'งานบริการการศึกษา', i: 'กม', c: '#D98A2B', m: '08x-xxx-9903', t: 'support', iv: true, pl: true, op: false },
  { n: 'นาย ณัฐพงษ์ ตันประเสริฐ', e: 'nattapong.t@cmu.ac.th', u: 'งานการเงิน', i: 'ณฐ', c: '#8FA0C0', m: '08x-xxx-5518', t: 'support', iv: true, pl: true, op: false },
  { n: 'นางสาว ชลิตา วงศ์คำ', e: 'chalita.w@cmu.ac.th', u: 'งานบริการการศึกษา', i: 'ชล', c: '#8FA0C0', m: '08x-xxx-6674', t: 'support', iv: true, pl: true, op: false, tag: 'ใหม่ · เริ่ม 1 ก.ย. 2569 · stack 0' },
  { n: 'นาย พีรพัฒน์ สุขเกษม', e: 'peerapat.s@cmu.ac.th', u: 'งานนโยบายและแผน', i: 'พร', c: '#2E8C86', m: '08x-xxx-4436', t: 'support', iv: true, pl: true, op: false },
  { n: 'นางสาว อรพรรณ มณีรัตน์', e: 'orapan.m@cmu.ac.th', u: 'งานบริการการศึกษา', i: 'อร', c: '#D98A2B', m: '08x-xxx-1190', t: 'support', iv: true, pl: true, op: false },
  { n: 'นาย วรินทร ชัยเดช', e: 'warinthorn.c@cmu.ac.th', u: 'งานพัสดุ', i: 'วร', c: '#6B5BA6', m: '08x-xxx-8827', t: 'support', iv: true, pl: true, op: false },
  { n: 'ผศ.ดร. เมธาวี บุญรอด', e: 'methawee.b@cmu.ac.th', u: 'สำนักวิชาการเมืองการปกครอง', i: 'มธ', c: '#C2452D', m: '08x-xxx-3052', t: 'faculty', iv: true, pl: false, op: false, tag: 'อาจารย์ · ระบบไม่ assign ให้' },
  { n: 'อ.ดร. ชยพล ธีรวัฒน์', e: 'chayapol.t@cmu.ac.th', u: 'สำนักวิชารัฐประศาสนศาสตร์', i: 'ชย', c: '#C2452D', m: '08x-xxx-7719', t: 'faculty', iv: true, pl: false, op: false, tag: 'อาจารย์ · ระบบไม่ assign ให้' },
  { n: 'นาย อัครเดช ปิ่นทอง', e: '(ไม่มีอีเมลกลาง)', u: 'ผู้ช่วยชั่วคราว', i: 'อค', c: '#C2452D', m: '08x-xxx-0045', t: 'extra', iv: true, pl: false, op: false, tag: 'ไม่อยู่ในฐานรายชื่อกลาง (Contacts)' }
];
const UNAVAIL = [
  ['', '', 'ติดสอน', '', '', '', '', ''],
  ['', '', 'ติดสอน', 'ลา', '', '', '', ''],
  ['', '', '', 'ลา', '', '', '', '']
];
const STACK = [
  { n: 'นางสาว ปวีณา ศรีวิชัย', u: 'หน่วยบริหารงานบุคคล', g: 'pool จ่ายข้อสอบ', t: 21, i: 14, d: 7, o: 0, we: 24, ev: 29, so: 1, si: 0, src: 'baseline + ล็อก 1/2569-FINAL', h: [3, 2, 3, 2, 3, 4, 4], f: '' },
  { n: 'นาย ธนกฤต อินทวงศ์', u: 'งานบริการการศึกษา', g: 'pool + ผู้เปิดห้อง', t: 23, i: 13, d: 6, o: 4, we: 41, ev: 22, so: 2, si: 1, src: 'baseline + ล็อก 1/2569-FINAL', h: [3, 3, 4, 3, 3, 4, 3], f: 'ควรเลี่ยงวันหยุด (≥40%)' },
  { n: 'นาย สุรชัย พรหมเมือง', u: 'งานอาคารสถานที่', g: 'ผู้เปิดห้อง', t: 12, i: 0, d: 0, o: 12, we: 33, ev: 100, so: 0, si: 0, src: 'ล็อก 1/2569-FINAL', h: [2, 2, 2, 2, 2, 1, 1], f: 'คุมสอบไม่ได้ · นับที่ช่วงสุดท้ายของวัน' },
  { n: 'นางสาว กมลชนก ใจแก้ว', u: 'งานบริการการศึกษา', g: 'pool จ่ายข้อสอบ', t: 18, i: 13, d: 5, o: 0, we: 22, ev: 28, so: 1, si: 1, src: 'baseline + ล็อก 1/2569-FINAL', h: [2, 3, 1, 1, 2, 4, 5], f: '' },
  { n: 'นาย ณัฐพงษ์ ตันประเสริฐ', u: 'งานการเงิน', g: 'pool จ่ายข้อสอบ', t: 19, i: 12, d: 7, o: 0, we: 26, ev: 31, so: 0, si: 2, src: 'baseline + ล็อก 1/2569-FINAL', h: [3, 2, 2, 3, 3, 3, 3], f: '' },
  { n: 'นางสาว ชลิตา วงศ์คำ', u: 'งานบริการการศึกษา', g: 'pool จ่ายข้อสอบ', t: 6, i: 5, d: 1, o: 0, we: 17, ev: 17, so: 0, si: 1, src: 'ล็อก 1/2569-FINAL (ไม่มี baseline)', h: [1, 1, 1, 1, 1, 1, 0], f: 'ใหม่ · เริ่ม stack จาก 0' },
  { n: 'นาย พีรพัฒน์ สุขเกษม', u: 'งานนโยบายและแผน', g: 'pool จ่ายข้อสอบ', t: 17, i: 11, d: 6, o: 0, we: 29, ev: 24, so: 1, si: 0, src: 'baseline + ล็อก 1/2569-FINAL', h: [2, 3, 2, 2, 3, 3, 2], f: '' },
  { n: 'นางสาว อรพรรณ มณีรัตน์', u: 'งานบริการการศึกษา', g: 'pool จ่ายข้อสอบ', t: 20, i: 13, d: 7, o: 0, we: 35, ev: 30, so: 2, si: 1, src: 'baseline + ล็อก 1/2569-FINAL', h: [3, 3, 2, 3, 2, 4, 3], f: '' },
  { n: 'นาย วรินทร ชัยเดช', u: 'งานพัสดุ', g: 'pool จ่ายข้อสอบ', t: 16, i: 10, d: 6, o: 0, we: 25, ev: 25, so: 0, si: 0, src: 'baseline + ล็อก 1/2569-FINAL', h: [2, 2, 2, 3, 2, 3, 2], f: '' },
  { n: 'นาย อัครเดช ปิ่นทอง', u: 'ผู้ช่วยชั่วคราว', g: 'ทั่วไป', t: 4, i: 4, d: 0, o: 0, we: 50, ev: 25, so: 0, si: 0, src: 'ล็อก 1/2569-FINAL', h: [1, 0, 1, 0, 0, 1, 1], f: 'ไม่อยู่ในฐานรายชื่อกลาง (Contacts)' }
];

class Component extends DCLogic {
  state = {
    role: 'staff', tab: 'my', loading: true, demo: 'normal',
    me: ME, admin: false,
    fromId: null, toEmail: 'thanakrit', toId: '',
    cpIdx: 0, side: 'requester', sel: null, target: null, msg: '',
    drag: null, dx: 0, dy: 0, w: 1200, mobileSide: 'mine',
    dialog: null, toast: '', statuses: {}, sent: false,
    rpt: 'r1', hist: 'time', drawer: null, roomOff: {}, roomEdit: null,
    roomDraft: null, roomOv: {}
  };

  componentDidMount() {
    const r = this.props.startRole, d = this.props.startState;
    if (r === 'admin') this.setState({ admin: true, tab: 'board' });
    if (d && d !== 'normal') this.setState({ demo: d });
    this._t = setTimeout(() => this.setState({ loading: false }), 950);
    this._r = () => this.setState({ w: window.innerWidth });
    window.addEventListener('resize', this._r);
    this._r();
  }
  componentWillUnmount() {
    clearTimeout(this._t); clearTimeout(this._tt);
    window.removeEventListener('resize', this._r);
  }

  st(d) { return this.state.statuses[d.id] || d.status; }
  duty(id) { return DUTIES.find(d => d.id === id); }
  at(email, day, per) { return DUTIES.find(d => d.email === email && d.day === day && d.per === per); }
  cp() { return this.state.toEmail; }
  myDuties() { return DUTIES.filter(d => d.email === this.state.me); }
  pickMineDirect(id) {
    const d = this.duty(id);
    if (!d || this.st(d) !== 'ยืนยันแล้ว') { this.flash('เลือกเวรนี้ไม่ได้ — ต้องยืนยันแล้วและอยู่ในช่วงเปิดแลกเวร'); return; }
    this.setState({ fromId: id, toId: '' });
  }
  targetOptions() {
    const sel = this.state.fromId ? this.duty(this.state.fromId) : null;
    if (!sel) return [];
    const cpKey = this.state.toEmail;
    const MARK = { green: '✓ ', yellow: '⚠ ', gray: '✕ ', takeover: '→ ', none: '✕ ', idle: '' };
    const out = DUTIES.filter(d => d.email === cpKey).map(d => {
      const v = this.verdict(d.day, d.per);
      return { value: d.id, label: MARK[v.s] + this.optLabel(d) + (v.s === 'gray' ? ' — ' + v.r : '') };
    });
    const tv = this.verdict(sel.day, sel.per);
    if (tv.s === 'takeover') out.unshift({ value: 'TAKEOVER', label: '→ ให้รับแทน · ' + this.dl(sel.day) + ' ' + sel.per + ' (' + PEOPLE[cpKey].short + ' ว่างช่วงนี้)' });
    return out;
  }
  optLabel(d) {
    return this.dl(d.day) + ' · ' + d.per + ' ' + this.per(d.per).time + ' · ' + d.role +
      (d.section !== '—' ? ' ' + d.section : '') + (d.role === 'เปิดห้อง' ? ' (ทั้งวัน)' : '');
  }

  flash(msg) {
    clearTimeout(this._tt);
    this.setState({ toast: msg });
    this._tt = setTimeout(() => this.setState({ toast: '' }), 3200);
  }
  pickMine(id) {
    const d = this.duty(id);
    if (!d || this.st(d) !== 'ยืนยันแล้ว') { this.flash('เลือกเวรนี้ไม่ได้ — ต้องยืนยันแล้วและอยู่ในช่วงเปิดแลกเวร'); return; }
    this.setState({ fromId: id === this.state.fromId ? null : id, toId: '' });
  }
  dropOn(cellId) {
    const parts = cellId.split('|');
    const v = this.verdict(parts[1], parts[2]);
    if (v.s === 'green' || v.s === 'yellow' || v.s === 'takeover') this.setState({ target: parts[1] + '|' + parts[2] });
    else if (v.s === 'gray') this.flash('แลกไม่ได้ — ' + v.r);
    else this.flash('การ์ดเด้งกลับที่เดิม — ต้องวางบนการ์ดที่แลกได้ หรือช่องว่างช่วงเดียวกับเวรที่เลือก');
  }

  giveCheck(email) {
    const sel = this.state.fromId ? this.duty(this.state.fromId) : null;
    if (!sel) return { s: 'idle', r: '' };
    if (email === this.state.me) return { s: 'gray', r: 'เป็นเวรของคุณเองอยู่แล้ว' };
    const p = PEOPLE[email];
    if (sel.role === 'เปิดห้อง') {
      if (!p.opener) return { s: 'gray', r: p.short + ' ไม่ใช่ผู้เปิดห้องหมุนเวียน — รับเวรเปิดห้องไม่ได้' };
      const busy = PER.filter(x => this.at(email, sel.day, x.id));
      if (busy.length) return { s: 'gray', r: p.short + ' ไม่ว่างทั้งวัน — มีเวร ' + busy.map(x => x.id).join(', ') + ' ใน ' + this.dl(sel.day) };
      return { s: 'green', r: 'ยกเวรเปิดห้อง “ทั้งวัน” ' + this.dl(sel.day) + ' ให้ ' + p.short + ' · เวรเปิดห้องนับ 1 วัน 1 งาน จึงต้องยกทั้งวัน' };
    }
    if (sel.role !== 'อาจารย์คุมวิชาตนเอง' && p.type === 'faculty')
      return { s: 'gray', r: 'อาจารย์ไม่รับเวรที่ระบบ assign — คุมเฉพาะวิชาของตนเอง' };
    if (sel.role === 'อาจารย์คุมวิชาตนเอง' && p.type !== 'faculty')
      return { s: 'gray', r: 'เวรอาจารย์คุมวิชาตนเอง ยกให้พนักงานไม่ได้ — ต้องเป็นอาจารย์ผู้รับผิดชอบวิชา ' + sel.section };
    if (sel.role === 'คุมสอบ' && !p.invig)
      return { s: 'gray', r: p.short + ' ไม่มีสิทธิ์คุมสอบ (ตั้งค่า “คุมสอบได้” = ✕)' };
    if (sel.role === 'จ่ายข้อสอบ' && !p.pool)
      return { s: 'gray', r: p.short + ' ไม่อยู่ใน pool ผู้จ่ายข้อสอบ 8 คน' };
    const busy = this.at(email, sel.day, sel.per);
    if (busy) return { s: 'gray', r: p.short + ' ไม่ว่างช่วงนี้ — มีเวร ' + busy.role + (busy.section !== '—' ? ' ' + busy.section : '') + ' อยู่แล้ว' };
    const pi = PER.findIndex(x => x.id === sel.per);
    const site = (ROOMS[sel.room] || {}).site;
    for (let k = -1; k <= 1; k += 2) {
      const nb = PER[pi + k];
      if (!nb) continue;
      const adj = this.at(email, sel.day, nb.id);
      if (adj && (ROOMS[adj.room] || {}).site !== site)
        return { s: 'yellow', r: p.short + ' ต้องย้ายตึกระหว่างช่วงติดกัน: ' + nb.id + ' ' + (ROOMS[adj.room] || {}).building + ' → ' + sel.per + ' ' + (ROOMS[sel.room] || {}).building };
    }
    const dayCount = DUTIES.filter(d => d.email === email && d.day === sel.day).length + 1;
    if (dayCount >= 3) return { s: 'yellow', r: p.short + ' จะมีเวรครบ 3 ช่วงในวันเดียว (' + this.dl(sel.day) + ')' };
    const weekend = (DAYS.find(x => x.day === sel.day) || {}).we;
    if (weekend) return { s: 'yellow', r: p.short + ' ว่างและรับได้ · เป็นเวรวันเสาร์-อาทิตย์ ระบบจะเตือนสัดส่วนวันหยุดของผู้รับ' };
    return { s: 'green', r: p.short + ' ว่างช่วงนี้ และมีสิทธิ์รับเวร' + sel.role + ' — ยกให้ได้' };
  }
  verdictOld(day, per) {
    const sel = this.state.fromId ? this.duty(this.state.fromId) : null;
    if (!sel) return { s: 'idle' };
    const cpKey = this.state.toEmail;
    const p = PEOPLE[cpKey];
    const td = this.at(cpKey, day, per);
    if (sel.role === 'เปิดห้อง') {
      if (!td || td.role !== 'เปิดห้อง') return { s: 'gray', r: 'เวรเปิดห้องต้องแลกทั้งวัน กับเวรเปิดห้องของผู้เปิดห้องอีกคนเท่านั้น' };
      if (!p.opener) return { s: 'gray', r: p.short + ' ไม่ใช่ผู้เปิดห้องหมุนเวียน' };
      return { s: 'green', r: 'แลกเวรเปิดห้อง “ทั้งวัน” ' + this.dl(sel.day) + ' ↔ ' + this.dl(day) + ' · นับ stack ที่ช่วงสุดท้ายของวันตามเดิม' };
    }
    if (td && td.role === 'เปิดห้อง') return { s: 'gray', r: 'เวรเปิดห้องแลกกับเวรคุมสอบ/จ่ายข้อสอบไม่ได้ — ต้องแลกทั้งวันกับผู้เปิดห้องอีกคน' };
    if (sel.role === 'อาจารย์คุมวิชาตนเอง' && (!td || td.role !== 'อาจารย์คุมวิชาตนเอง'))
      return { s: 'gray', r: 'เวรอาจารย์คุมวิชาตนเอง แลกได้กับอาจารย์ท่านอื่นที่คุมวิชาเดียวกันเท่านั้น' };
    if (td && td.role === 'อาจารย์คุมวิชาตนเอง' && sel.role !== 'อาจารย์คุมวิชาตนเอง')
      return { s: 'gray', r: 'เวรอาจารย์คุมวิชาของตนเอง คนอื่นรับแทนไม่ได้' };
    if (!td) {
      if (day === sel.day && per === sel.per) {
        if (sel.role === 'คุมสอบ' && !p.invig) return { s: 'gray', r: p.short + ' ไม่มีสิทธิ์คุมสอบ' };
        if (sel.role === 'จ่ายข้อสอบ' && !p.pool) return { s: 'gray', r: p.short + ' ไม่อยู่ใน pool ผู้จ่ายข้อสอบ' };
        return { s: 'takeover', r: 'ให้ ' + p.short + ' รับแทนเวรนี้ (เขาว่างช่วงนี้)' };
      }
      return { s: 'none' };
    }
    const mine = this.at(this.state.me, day, per);
    if (mine && mine.id !== sel.id) return { s: 'gray', r: 'ชนเวลากับเวรของคุณ ' + this.dl(day) + ' ' + per };
    if (td.role === 'เปิดห้อง' || sel.role === 'เปิดห้อง') return { s: 'gray', r: 'เวรเปิดห้องสลับวันต่อวัน แลกกับเวรคุมสอบไม่ได้' };
    if (td.role === 'อาจารย์คุมวิชาตนเอง') return { s: 'gray', r: 'เวรอาจารย์คุมวิชาของตนเอง แลกข้ามคนไม่ได้' };
    if (sel.role === 'คุมสอบ' && !p.invig) return { s: 'gray', r: p.short + ' ไม่มีสิทธิ์คุมสอบ' };
    if (td.role === 'จ่ายข้อสอบ' && !PEOPLE[this.state.me].pool) return { s: 'gray', r: 'คุณไม่อยู่ใน pool ผู้จ่ายข้อสอบ' };
    const theirClash = this.at(cpKey, sel.day, sel.per);
    if (theirClash && theirClash.id !== td.id) return { s: 'gray', r: p.short + ' มีเวรอยู่แล้วใน ' + this.dl(sel.day) + ' ' + sel.per };
    const pi = PER.findIndex(x => x.id === per);
    const site = (ROOMS[td.room] || {}).site;
    for (let k = -1; k <= 1; k += 2) {
      const nb = PER[pi + k];
      if (!nb) continue;
      const adj = this.at(this.state.me, day, nb.id);
      if (adj && adj.id !== sel.id && (ROOMS[adj.room] || {}).site !== site)
        return { s: 'yellow', r: 'ต้องย้ายตึกระหว่างช่วงติดกัน: ' + nb.id + ' ' + (ROOMS[adj.room] || {}).building + ' → ' + per + ' ' + (ROOMS[td.room] || {}).building };
    }
    const theirDay = DUTIES.filter(d => d.email === cpKey && d.day === sel.day).length + 1;
    if (theirDay >= 3) return { s: 'yellow', r: p.short + ' จะมีเวรครบ 3 ช่วงในวันเดียว (' + this.dl(sel.day) + ')' };
    return { s: 'green', r: 'แลก 1:1 ได้ ไม่ชนเวลาทั้งสองฝ่าย' };
  }

  verdict(day, per) {
    const sel = this.state.fromId ? this.duty(this.state.fromId) : null;
    if (!sel) return { s: 'idle' };
    if (day !== sel.day) return { s: 'none' };
    if (sel.role !== 'เปิดห้อง' && per !== sel.per) return { s: 'none' };
    const g = this.giveCheck(this.state.toEmail);
    return g.s === 'green' ? { s: 'takeover', r: g.r } : g;
  }
  dl(day) { const d = DAYS.find(x => x.day === day); return d ? d.wd + ' ' + d.day + ' ต.ค.' : day; }
  per(id) { return PER.find(p => p.id === id) || PER[0]; }

  dutyView(d) {
    const p = this.per(d.per);
    const r = ROOMS[d.room] || {};
    const s = this.st(d);
    const ss = STATUS_STYLE[s] || STATUS_STYLE['ยืนยันแล้ว'];
    const dd = DAYS.find(x => x.day === d.day) || {};
    return {
      id: d.id, day: d.day, wd: dd.wd, per: d.per, time: p.time, pc: p.c, pbg: p.bg,
      role: d.role, section: d.section, subject: d.subject, room: d.room,
      building: r.building, borrowed: !!r.borrowed, owner: r.owner,
      roomBd: r.borrowed ? 'dashed' : 'solid', status: s, stBg: ss.bg, stFg: ss.fg,
      rowBg: s === 'รอยืนยัน' ? '#FEFBF4' : '#fff',
      actionable: s === 'รอยืนยัน', done: s !== 'รอยืนยัน', doneAt: s === 'ยืนยันแล้ว' ? 'ยืนยัน 16 ต.ค. 14:22' : s,
      reopen: () => this.setState({ dialog: { kind: 'reopen', id: d.id } }),
      mates: d.role === 'คุมสอบ' ? 'ธนกฤต อินทวงศ์, ชลิตา วงศ์คำ' : 'จ่ายข้อสอบร่วมกับ อรพรรณ มณีรัตน์',
      confirm: () => this.setState({ dialog: { kind: 'one', id: d.id } }),
      flag: () => this.setState({ dialog: { kind: 'flag', id: d.id } })
    };
  }

  gridRows(email, isMine) {
    const sel = this.state.sel ? this.duty(this.state.sel) : null;
    return PER.map(p => ({
      period: p.id,
      cells: DAYS.map(dd => {
        const d = this.at(email, dd.day, p.id);
        const id = (isMine ? 'M|' : 'T|') + dd.day + '|' + p.id;
        if (isMine) {
          const s = d ? this.st(d) : null;
          const ss = d ? (STATUS_STYLE[s] || {}) : {};
          const drag = !!d && s === 'ยืนยันแล้ว' && !this.state.sent;
          const isSel = !!d && d.id === this.state.fromId;
          return {
            id, hasDuty: !!d, isEmpty: !d, pc: p.c,
            roleAbbr: d ? ROLE_ABBR[d.role] : '', section: d ? d.section : '', room: d ? d.room : '',
            roomBd: d && (ROOMS[d.room] || {}).borrowed ? 'dashed' : 'solid',
            statusShort: s || '', stFg: isSel ? '#8FD3A8' : (ss.fg || INK), locked: !!d && !drag,
            txtFg: isSel ? '#F4F1E8' : INK, subFg: isSel ? '#F4F1E8b3' : '#1B2A4A99',
            bg: d ? (isSel ? '#1B2A4A' : p.bg) : '#FAF9F5',
            border: isSel ? '2px solid #1B2A4A' : (d ? '1px solid ' + p.c + '66' : '1px dashed #1B2A4A22'),
            cursor: drag ? 'pointer' : 'default', opacity: d ? '1' : '1',
            shadow: isSel ? '4px 5px 0 #1B2A4A33' : 'none',
            transform: isSel ? 'translate(-2px,-3px)' : 'none',
            down: null,
            click: d ? () => this.pickMine(d.id) : null
          };
        }
        const v = this.verdict(dd.day, p.id);
        const isTarget = d ? this.state.toId === d.id : (this.state.toId === 'TAKEOVER' && v.s === 'takeover');
        const V = {
          green: { bg: '#EAF3EE', bd: '2px solid #2F7A4F', fg: '#2F7A4F', label: 'แลกได้' },
          yellow: { bg: '#FBF0DF', bd: '2px solid #D98A2B', fg: '#8A5A1A', label: 'แลกได้ · มีคำเตือน' },
          gray: { bg: '#FCE9E5', bd: '2px solid #C2452D', fg: '#C2452D', label: 'รับไม่ได้' },
          takeover: { bg: '#EAF3EE', bd: '2px dashed #2F7A4F', fg: '#2F7A4F', label: 'รับเวรนี้ได้' },
          none: { bg: d ? p.bg : '#FAF9F5', bd: d ? '1px solid ' + p.c + '66' : '1px dashed #1B2A4A22', fg: INK, label: '' },
          idle: { bg: d ? p.bg : '#FAF9F5', bd: d ? '1px solid ' + p.c + '66' : '1px dashed #1B2A4A22', fg: INK, label: '' }
        }[v.s];
        const s = d ? this.st(d) : null;
        return {
          id, hasDuty: !!d, isEmpty: !d, pc: p.c,
          roleAbbr: d ? ROLE_ABBR[d.role] : '', section: d ? d.section : '', room: d ? d.room : '',
          bg: V.bg, border: isTarget ? '3px solid #1B2A4A' : V.bd,
          cursor: (v.s === 'green' || v.s === 'yellow' || v.s === 'takeover') ? 'pointer' : 'default',
          opacity: v.s === 'gray' ? '.72' : '1',
          tip: v.r || (d ? d.role + ' · ' + d.subject : 'ว่าง'),
          verdictFg: V.fg, verdictLabel: v.s === 'none' || v.s === 'idle' ? (s === 'ประกาศแลก' ? 'ประกาศแลก' : s || '') : V.label,
          emptyFg: v.s === 'takeover' ? '#1B6E69' : '#1B2A4A3a',
          emptyLabel: v.s === 'takeover' ? '' : 'ว่าง',
          ghost: v.s === 'takeover',
          ghostLabel: sel ? 'รับแทน · ' + (sel.section !== '—' ? sel.section : sel.role) : 'รับแทน',
          click: (v.s === 'green' || v.s === 'yellow' || v.s === 'takeover')
            ? () => this.setState({ toId: d ? d.id : 'TAKEOVER' })
            : (v.s === 'gray' ? () => this.flash('แลกไม่ได้ — ' + v.r) : null)
        };
      })
    }));
  }

  dialogVals() {
    const dlg = this.state.dialog;
    if (!dlg) return { hasDialog: false };
    const C = { confirmAll: () => {
        const m = {}; DUTIES.filter(d => d.email === this.state.me).forEach(d => { m[d.id] = 'ยืนยันแล้ว'; });
        this.setState({ statuses: Object.assign({}, this.state.statuses, m), dialog: null });
        this.flash('ยืนยันตารางร่างครบทุกรายการแล้ว — Admin เห็นสถานะของคุณทันที');
      },
      one: () => {
        const m = {}; m[dlg.id] = 'ยืนยันแล้ว';
        this.setState({ statuses: Object.assign({}, this.state.statuses, m), dialog: null });
        this.flash('ยืนยันเวร ' + dlg.id.slice(-6) + ' แล้ว');
      },
      flag: () => {
        const m = {}; m[dlg.id] = 'แจ้งติดขัด';
        this.setState({ statuses: Object.assign({}, this.state.statuses, m), dialog: null });
        this.flash('ส่งเรื่องแจ้งติดขัดให้ Admin แล้ว — Admin จะแก้ร่างก่อนล็อก');
      },
      reopen: () => {
        const m = {}; m[dlg.id] = 'รอยืนยัน';
        this.setState({ statuses: Object.assign({}, this.state.statuses, m), dialog: null });
        this.flash('เปิดให้แก้เวร ' + dlg.id.slice(-6) + ' อีกครั้ง · Admin ได้รับแจ้งเหตุฉุกเฉินแล้ว');
      },
      send: () => {
        this.setState({ dialog: null, sent: true, fromId: null, toId: '', msg: '' });
        this.flash('ส่งคำขอแลกแล้ว · การ์ดทั้งสองใบขึ้นสถานะ “รอคู่แลกตอบ” และลากซ้ำไม่ได้จนคำขอจบ');
      },
      accept: () => {
        this.setState({ dialog: null });
        this.flash('ยอมรับคำขอแล้ว · สถานะเปลี่ยนเป็น “รอ Admin อนุมัติ”');
      },
      approve: () => { this.setState({ dialog: null }); this.flash('อนุมัติคำขอแลกแล้ว · ระบบย้ายเวรและบันทึก log (stack ไม่กระทบ)'); },
      lock: () => { this.setState({ dialog: null }); this.flash('ล็อกร่างแล้ว · บันทึก stack ของรอบนี้ + ออกรายงานรอบที่ 1'); },
      final: () => { this.setState({ dialog: null }); this.flash('ปิดตารางแล้ว · ออกรายงานรอบที่ 2 (ตารางปฏิบัติจริง)'); }
    }[dlg.kind];
    const D = {
      confirmAll: { t: 'ยืนยันตารางร่างทั้งหมด', tag: 'IRREVERSIBLE', ok: 'ยืนยันทั้งหมด',
        b: 'ระบบจะบันทึกว่าคุณยืนยันเวรทุกรายการในรอบ 1/2569-FINAL — หลังยืนยันแล้วต้องแจ้ง Admin ถ้าจะแก้',
        lines: [{ k: 'จำนวนเวรที่จะยืนยัน', v: String(DUTIES.filter(d => d.email === this.state.me).length), c: '#1B2A4A' }, { k: 'ที่ยังรอยืนยัน', v: String(this.pending().length), c: '#D98A2B' }, { k: 'เสาร์-อาทิตย์', v: '1 เวร', c: '#6B5BA6' }] },
      one: { t: 'ยืนยันเวรนี้', tag: 'IRREVERSIBLE', ok: 'ยืนยัน', b: 'ยืนยันว่าคุณรับเวรนี้ตามร่าง', lines: [] },
      reopen: { t: 'ขอแก้เวรที่ยืนยันแล้ว', tag: 'EMERGENCY', ok: 'ขอแก้ไข',
        b: 'ใช้เมื่อมีเหตุฉุกเฉินหลังยืนยัน — เวรจะกลับเป็น “รอยืนยัน” และ Admin ได้รับแจ้งทันที',
        lines: [{ k: 'เหตุผล', v: 'เหตุฉุกเฉิน', c: '#C2452D' }, { k: 'ทางเลือกอื่น', v: 'ป่วย / ลากิจด่วน / ชนงานราชการ', c: '#1B2A4A' }],
        warn: 'ถ้ารอบนี้ล็อกร่างแล้ว การแก้จะไม่เปลี่ยน stack — Admin จะจัดคนแทนหรือให้ใช้ช่องทางแลกเวรแทน' },
      flag: { t: 'แจ้งติดขัด', tag: 'TO ADMIN', ok: 'ส่งเรื่อง', b: 'เลือกเหตุผล แล้ว Admin จะใช้ข้อมูลนี้แก้ร่างก่อนล็อก',
        lines: [{ k: 'เหตุผล', v: 'ติดสอน', c: '#C2452D' }, { k: 'ทางเลือกอื่น', v: 'ลา / ชนเวลา / อื่นๆ', c: '#1B2A4A' }] },
      send: { t: 'ส่งคำขอยกเวรให้', tag: 'IRREVERSIBLE', ok: 'ส่งคำขอ',
        b: 'คำขอจะไปที่ผู้รับก่อน ถ้าเขากดรับแล้วจึงส่งต่อให้ Admin อนุมัติ',
        lines: [{ k: 'เวรที่คุณยกให้', v: this.selShort(), c: '#C2452D' }, { k: 'ผู้รับ', v: PEOPLE[this.state.toEmail].short, c: '#2F7A4F' }, { k: 'คุณได้เวรกลับมา', v: 'ไม่มี (ทางเดียว)', c: '#1B2A4A' }, { k: 'ผลต่อ stack', v: 'ไม่เปลี่ยนทั้งสองฝ่าย', c: '#1B2A4A' }],
        warn: 'ส่งแล้วเวรนี้ติดสถานะ “รอคู่แลกตอบ” และยกให้คนอื่นซ้ำไม่ได้จนกว่าคำขอจะจบ' },
      accept: { t: 'ยอมรับคำขอแลก', tag: 'IRREVERSIBLE', ok: 'ยอมรับ', b: 'หลังยอมรับ คำขอจะรอ Admin อนุมัติ แล้วระบบจะย้ายเวรให้อัตโนมัติ',
        lines: [{ k: 'คุณให้', v: 'พ. 21 ต.ค. P2 · 127101-002', c: '#C2452D' }, { k: 'คุณรับ', v: 'อา. 25 ต.ค. P1 · 127312-001', c: '#2F7A4F' }],
        warn: 'เวร อา. 25 ต.ค. อยู่ที่ห้องยืมคณะเศรษฐศาสตร์ (ECB.2201) ต้องรับกุญแจที่งานอาคาร' },
      approve: { t: 'อนุมัติคำขอแลก', tag: 'ADMIN · IRREVERSIBLE', ok: 'อนุมัติ', b: 'ระบบจะย้ายเวรทั้งสองรายการและบันทึก log',
        lines: [{ k: 'คำขอที่เลือก', v: '3 รายการ', c: '#1B2A4A' }, { k: 'มีคำเตือนภาระงาน', v: '1 รายการ', c: '#D98A2B' }],
        warn: 'การแลกไม่เปลี่ยน stack ของทั้งสองฝ่าย — ยอด stack อ้างอิงรายงานรอบที่ 1 เท่านั้น' },
      lock: { t: 'ล็อกร่าง', tag: 'IRREVERSIBLE', ok: 'ล็อกร่างและออกรายงานรอบที่ 1', b: 'ตรวจสรุปก่อนกด — หลังล็อกจะเปิดให้แลกเวรได้',
        lines: [{ k: 'เวรทั้งหมด', v: '248', c: '#1B2A4A' }, { k: 'ยังไม่ยืนยัน', v: '6 คน', c: '#D98A2B' }, { k: 'แจ้งติดขัดค้าง', v: '2 รายการ', c: '#C2452D' }],
        warn: 'หลังล็อก stack รอบนี้จะถูกบันทึกและไม่เปลี่ยนตามการแลก' },
      final: { t: 'ปิดตาราง', tag: 'IRREVERSIBLE', ok: 'ปิดตารางและออกรายงานรอบที่ 2', b: 'ตารางหลังแลกจะกลายเป็นตารางปฏิบัติจริง',
        lines: [{ k: 'แลกสำเร็จ', v: '11 ครั้ง', c: '#2F7A4F' }, { k: 'คำขอค้างในคิว', v: '3 รายการ', c: '#C2452D' }],
        warn: 'คำขอที่ยังค้างจะถูกยกเลิกทั้งหมด' }
    }[dlg.kind];
    return { hasDialog: true, dlgTitle: D.t, dlgTag: D.tag, dlgBody: D.b, dlgOk: D.ok, dlgLines: D.lines || [],
      dlgWarn: !!D.warn, dlgWarnText: D.warn || '', dlgConfirm: C };
  }

  setDraft(key) {
    if (!this._dh) this._dh = {};
    if (!this._dh[key]) this._dh[key] = (e) => {
      const v = e.target.value;
      this.setState(st => ({ roomDraft: Object.assign({}, st.roomDraft, { [key]: v }) }));
    };
    return this._dh[key];
  }
  roomList() {
    const ov = this.state.roomOv || {};
    const base = ROOM_LIST.map(r => Object.assign({}, r, ov[r.c] || {}));
    Object.keys(ov).forEach(k => { if (!ROOM_LIST.some(r => r.c === k)) base.push(Object.assign({ act: true }, ov[k])); });
    return base;
  }
  openRoomEdit(code) {
    const r = this.roomList().find(x => x.c === code) || {};
    this.setState({ roomEdit: code, roomDraft: Object.assign({ ct: '', ref: '', bs: '', opener: r.bw ? 'เจ้าหน้าที่คณะเศรษฐศาสตร์' : 'เจ้าหน้าที่ของเรา', notes: '' }, r) });
  }
  pending() { return DUTIES.filter(d => d.email === this.state.me && this.st(d) === 'รอยืนยัน'); }
  selShort() {
    const d = this.state.fromId ? this.duty(this.state.fromId) : null;
    return d ? this.dl(d.day) + ' ' + d.per + ' · ' + (d.section !== '—' ? d.section : d.role) + (d.role === 'เปิดห้อง' ? ' (ทั้งวัน)' : '') : '—';
  }
  tgtShort() {
    const t = this.state.toId;
    if (!t) return '—';
    if (t === 'TAKEOVER') return 'ให้ ' + PEOPLE[this.state.toEmail].short + ' รับแทน';
    const d = this.duty(t);
    return d ? this.dl(d.day) + ' ' + d.per + ' · ' + (d.section !== '—' ? d.section : d.role) + (d.role === 'เปิดห้อง' ? ' (ทั้งวัน)' : '') : '—';
  }

  renderVals() {
    const s = this.state;
    const isAdmin = s.admin;
    const tabs = (isAdmin ? STAFF_TABS.concat(ADMIN_TABS) : STAFF_TABS).map(t => ({
      id: t.id, label: t.label, en: t.en,
      bg: s.tab === t.id ? '#fff' : 'transparent',
      fg: s.tab === t.id ? INK : '#1B2A4A99',
      line: s.tab === t.id ? '#D98A2B' : 'transparent',
      go: () => this.setState({ tab: t.id })
    }));
    const demoList = [
      { id: 'normal', label: 'ปกติ' }, { id: 'loading', label: 'โหลด' },
      { id: 'empty', label: 'ว่าง' }, { id: 'closed', label: 'แลกปิดแล้ว' }, { id: 'error', label: 'error' }
    ];
    const mine = DUTIES.filter(d => d.email === this.state.me);
    const cpKey = this.cp(); const cp = PEOPLE[cpKey];
    const sel = s.fromId ? this.duty(s.fromId) : null;
    const tgtDuty = (s.toId && s.toId !== 'TAKEOVER') ? this.duty(s.toId) : null;
    const gv = sel ? this.giveCheck(s.toEmail) : { s: 'idle', r: '' };
    const canGive = !!sel && (gv.s === 'green' || gv.s === 'yellow');
    const target = sel ? [sel.day, sel.per] : null;
    const v = gv;
    const narrow = s.w < (this.props.mobileBreakpoint ?? 860);
    const dragDuty = s.drag ? this.duty(s.drag.dutyId) : null;
    const mkt = [
      { d: DUTIES.find(x => x.sid === '000131'), owner: 'ธนกฤต · หาคนรับแทน', k: 'thanakrit' },
      { d: DUTIES.find(x => x.sid === '000208'), owner: 'ชลิตา · หาคนรับแทน', k: 'chalita' },
      { d: DUTIES.find(x => x.sid === '000166'), owner: 'ธนกฤต · หาคนรับแทน', k: 'thanakrit' }
    ];

    return Object.assign({
      statusLabel: s.demo === 'closed' ? 'ปิดตาราง' : 'เปิดแลกเวร',
      meName: PEOPLE[this.state.me].name, meInitial: PEOPLE[this.state.me].ini,
      meRoleTag: (PEOPLE[s.me].type === 'faculty' ? 'FACULTY · อาจารย์' : 'STAFF · support') + (isAdmin ? ' + ADMIN' : ''),
      personas: [
        { k: 'kamolchanok', label: 'พนักงาน', sub: 'support' },
        { k: 'surachai', label: 'ผู้เปิดห้อง', sub: 'support' },
        { k: 'methawee', label: 'อาจารย์', sub: 'faculty' }
      ].map(p => ({
        label: p.label, sub: p.sub,
        bg: s.me === p.k ? '#F4F1E8' : 'transparent', fg: s.me === p.k ? INK : '#F4F1E8aa',
        go: () => this.setState({ me: p.k, tab: 'my', fromId: null, toId: '', toEmail: p.k === 'thanakrit' ? 'kamolchanok' : 'thanakrit' })
      })),
      adminBtnBg: isAdmin ? '#D98A2B' : 'transparent', adminBtnFg: isAdmin ? INK : '#F4F1E8aa',
      adminBtnBd: isAdmin ? '#D98A2B' : '#F4F1E844',
      toggleAdmin: () => this.setState({ admin: !s.admin, tab: s.admin ? 'my' : 'board' }),
      tabs,
      isLoading: s.loading || s.demo === 'loading',
      isError: s.demo === 'error',
      showBody: !(s.loading || s.demo === 'loading'),
      isEmpty: s.demo === 'empty',
      skeletons: [{ w: '38%', w2: '72%' }, { w: '52%', w2: '64%' }, { w: '30%', w2: '80%' }, { w: '46%', w2: '58%' }],
      retry: () => { this.setState({ demo: 'loading' }); setTimeout(() => this.setState({ demo: 'normal' }), 900); },
      demoChips: demoList.map(d => ({
        label: d.label, go: () => this.setState({ demo: d.id, loading: false }),
        bg: s.demo === d.id ? '#D98A2B' : 'transparent',
        fg: s.demo === d.id ? INK : '#F4F1E8cc',
        bd: s.demo === d.id ? '#D98A2B' : '#F4F1E844'
      })),
      tabMy: s.tab === 'my', tabConfirm: s.tab === 'confirm', tabSwap: s.tab === 'swap',
      tabReport: s.tab === 'report', tabHistory: s.tab === 'history',
      tabBoard: isAdmin && s.tab === 'board', tabQueue: isAdmin && s.tab === 'queue', tabStack: isAdmin && s.tab === 'stack',
      tabAReport: isAdmin && s.tab === 'areport', tabRooms: isAdmin && s.tab === 'rooms',
      tabPeople: isAdmin && s.tab === 'people', tabSettings: isAdmin && s.tab === 'settings',

      heroTitle: s.demo === 'closed' ? 'ปิดตารางแล้ว — ดูรายงานรอบที่ 2 ได้' : 'เปิดให้แลกเวรถึง 24 ต.ค. 23:59',
      heroSub: s.demo === 'closed' ? 'ตารางปฏิบัติจริงถูกบันทึกเรียบร้อย ประวัติการคุมจริงของคุณอัปเดตแล้ว' : 'รายงานรอบที่ 1 (ตารางที่ได้รับมอบหมาย) ออกแล้ว — stack ของรอบนี้ถูกบันทึกตอนล็อกร่าง',
      swapCountdown: '2 วัน 13 ชม.',
      lifecycle: ['เตรียมรอบ', 'ร่าง', 'เปิดยืนยัน', '🔒 ล็อกร่าง', 'เปิดแลกเวร', '🏁 ปิดตาราง', 'สอบเสร็จ'].map((l, i) => {
        const cur = s.demo === 'closed' ? 5 : 4;
        return { label: l, bg: i === cur ? '#D98A2B' : (i < cur ? '#F4F1E822' : 'transparent'), fg: i === cur ? INK : '#F4F1E8' + (i < cur ? 'dd' : '77'), bd: i <= cur ? 'solid' : 'dashed' };
      }),
      hasPending: this.pending().length > 0 && s.demo !== 'empty',
      pendingCount: this.pending().length,
      pendingDuties: this.pending().map(d => this.dutyView(d)),
      upcoming: (s.demo === 'empty' ? [] : mine).map(d => this.dutyView(d)),
      upcomingCount: s.demo === 'empty' ? 0 : mine.length,
      allMyDuties: mine.map(d => this.dutyView(d)),
      totalDuties: mine.length,
      confirmedCount: mine.filter(d => this.st(d) === 'ยืนยันแล้ว').length,
      askConfirmAll: () => this.setState({ dialog: { kind: 'confirmAll' } }),
      incoming: [
        { ini: 'ธน', color: '#2E8C86', from: 'นาย ธนกฤต อินทวงศ์', unit: 'งานบริการการศึกษา', give: 'เขายกให้: พ. 21 ต.ค. P2 · 127101-002 @ PSB 1102', want: 'คุณรับไปคุมแทน', msg: 'ติดประชุมเช้าวันพุธ ถ้าคุณว่างช่วง P2 ขอฝากคุมแทนได้ไหมครับ' },
        { ini: 'ชล', color: '#8FA0C0', from: 'นางสาว ชลิตา วงศ์คำ', unit: 'งานบริการการศึกษา', give: 'เขายกให้: ส. 24 ต.ค. P2 · 127312-002 @ ECB.2302', want: 'คุณรับไปคุมแทน', msg: 'ติดงานครอบครัวเสาร์นี้ รบกวนช่วยรับแทนได้ไหมคะ' }
      ],
      goSwapIn: () => this.setState({ tab: 'swap', side: 'receiver', toEmail: 'thanakrit' }),
      goReport: () => this.setState({ tab: 'report' }),
      noop: () => this.flash('mock — ปุ่มนี้จะทำงานจริงตอนต่อกับ Apps Script'),
      myStackTotal: 18, teamAvg: 16.4, weekendPct: '22%', eveningPct: '28%',
      periodRows: PER.map(p => ({ id: p.id, c: p.c, t1: p.t1, t2: p.t2, time: p.time })),
      weekdays: ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'].map((w, i) => ({ short: w, fg: i >= 5 ? '#6B5BA6' : '#1B2A4A99' })),
      myHeat: HEAT.map((row, ri) => ({ cells: row.map((n, ci) => ({ n: n || '·', bg: HEAT_BG[Math.min(n, 5)], fg: n >= 3 ? '#F4F1E8' : (n === 0 ? '#1B2A4A44' : INK), tip: PER[ri].id + ' · ' + n + ' เวร' })) })),
      days: DAYS.map(d => ({ day: d.day, wd: d.wd, headBg: d.we ? '#ECE8F6' : '#F4F1E8', headFg: d.we ? '#514189' : INK, headLine: d.we ? '#6B5BA6' : '#1B2A4A33' })),

      swapHint: sel ? 'จะยกให้: ' + this.selShort() + ' — ฝั่งขวาไฮไลต์ช่องที่เวรนี้จะไปอยู่ (เขียว = เขาว่างรับได้ · แดง = รับไม่ได้)' : 'ตารางใช้ “ดูเทียบกัน” ว่าใครว่างช่วงไหน · กรอกคำขอในฟอร์มใต้ตาราง — แลก = ยกเวรให้คนที่ว่างไปทำแทน ไม่ได้เอาเวรของเขากลับมา',
      swapClosed: s.demo === 'closed', swapOpen: s.demo !== 'closed',
      isNarrow: narrow,
      mineDisplay: narrow && s.mobileSide !== 'mine' ? 'none' : 'block',
      theirsDisplay: narrow && s.mobileSide !== 'theirs' ? 'none' : 'block',
      showMine: () => this.setState({ mobileSide: 'mine' }),
      showTheirs: () => this.setState({ mobileSide: 'theirs' }),
      mineTabBg: s.mobileSide === 'mine' ? '#F4F1E8' : 'transparent',
      mineTabFg: s.mobileSide === 'mine' ? INK : '#F4F1E8aa',
      theirTabBg: s.mobileSide === 'theirs' ? '#F4F1E8' : 'transparent',
      theirTabFg: s.mobileSide === 'theirs' ? INK : '#F4F1E8aa',
      theirTabLabel: 'ของ ' + cp.short,
      mySideTitle: 'ตารางของฉัน · ' + PEOPLE[this.state.me].short,
      myDutyCountLabel: mine.length + ' เวร · ยืนยันแล้ว ' + mine.filter(d => this.st(d) === 'ยืนยันแล้ว').length,
      myRows: this.gridRows(s.me, true), theirRows: this.gridRows(cpKey, false),
      cpTitle: 'ตารางของ ' + cp.name, cpShort: cp.short, cpUnit: cp.unit, cpType: cp.typeTh,
      cpInitial: cp.ini, cpColor: cp.color, cpFlag: !!cp.flag, cpFlagText: cp.flag || '',
      prevPerson: () => { const k = Object.keys(PEOPLE).filter(x => x !== s.me); const i = k.indexOf(s.toEmail); this.setState({ toEmail: k[(i + k.length - 1) % k.length], toId: '' }); },
      nextPerson: () => { const k = Object.keys(PEOPLE).filter(x => x !== s.me); const i = k.indexOf(s.toEmail); this.setState({ toEmail: k[(i + 1) % k.length], toId: '' }); },
      legend: [
        { label: 'ช่องที่เวรของคุณจะไปอยู่ (เขาว่าง · รับได้)', bg: '#EAF3EE', bd: '#2F7A4F' },
        { label: 'รับได้แต่มีคำเตือนภาระงาน', bg: '#FBF0DF', bd: '#D98A2B' },
        { label: 'รับไม่ได้ (ไม่ว่าง / ไม่มีสิทธิ์)', bg: '#FCE9E5', bd: '#C2452D' },
        { label: 'เวรเดิมของเขา (สีตามช่วง · ไม่เกี่ยวกับคำขอนี้)', bg: '#E4F1EF', bd: '#2E8C8666' },
        { label: 'ว่าง', bg: '#FAF9F5', bd: '#1B2A4A33' }
      ],
      marketplace: mkt.map(m => ({
        per: m.d.per, pc: this.per(m.d.per).c, wd: this.dl(m.d.day).split(' ')[0] + ' ' + m.d.day,
        day: '', section: m.d.section, owner: m.owner,
        bg: cpKey === m.k ? '#FBF0DF' : '#fff', bd: cpKey === m.k ? '#D98A2B' : '#1B2A4A28',
        pick: () => this.setState({ toEmail: m.k, toId: '' })
      })),
      fromOptions: mine.map(d => {
        const ok = this.st(d) === 'ยืนยันแล้ว';
        return { value: d.id, disabled: !ok, label: (ok ? '' : '✕ ' + this.st(d) + ' — ยกให้ไม่ได้ · ') + this.optLabel(d) };
      }),
      tgtLabelText: sel ? cp.name + (sel.role === 'เปิดห้อง' ? ' · รับทั้งวัน ' + this.dl(sel.day) : ' · รับ ' + this.dl(sel.day) + ' ' + sel.per) : '—',
      fromValue: s.fromId || '',
      setFrom: (e) => { const id = e.target.value; if (!id) { this.setState({ fromId: null, toId: '' }); return; } this.pickMineDirect(id); },
      toPeopleOptions: Object.keys(PEOPLE).filter(k => k !== s.me).map(k => {
        const g = sel ? this.giveCheck(k) : { s: 'idle' };
        const MARK = { green: '✓ ว่าง · ', yellow: '⚠ ว่าง (มีคำเตือน) · ', gray: '✕ ', takeover: '✓ ว่าง · ', idle: '', none: '' };
        return { value: k, label: MARK[g.s] + PEOPLE[k].name + ' · ' + PEOPLE[k].unit + ' (' + PEOPLE[k].typeTh + ')' + (g.s === 'gray' ? ' — ' + g.r : '') };
      }),
      toPeopleValue: s.toEmail,
      setToPerson: (e) => this.setState({ toEmail: e.target.value }),
      fromKindNote: sel ? (sel.role === 'เปิดห้อง'
        ? 'เวรเปิดห้อง = 1 วัน 1 งาน → ต้องยกให้ “ทั้งวัน” และผู้รับต้องเป็นผู้เปิดห้องหมุนเวียนที่ว่างทั้งวันนั้น'
        : 'เวร' + sel.role + ' ยกให้เป็น “ช่วงเวลา” (' + sel.per + ' ' + this.per(sel.per).time + ') ผู้รับต้องว่างช่วงนี้')
        : 'เลือกเวรของคุณก่อน — คุมสอบ/จ่ายข้อสอบยกให้เป็นช่วงเวลา · เปิดห้องยกให้ทั้งวัน',
      swapVerdictTitle: !sel ? 'ยังไม่เลือกเวรที่จะยกให้' : {
        green: cp.short + ' รับเวรนี้ได้', yellow: 'รับได้ · มีคำเตือนภาระงาน',
        gray: 'ยกให้คนนี้ไม่ได้', idle: '—', none: '—', takeover: cp.short + ' รับเวรนี้ได้'
      }[gv.s],
      swapVerdictBody: !sel ? 'เลือกจากรายการ “ยกเวรจาก” หรือแตะการ์ดในตารางของคุณด้านบน' : gv.r,
      swapVerdictFg: { green: '#2F7A4F', yellow: '#8A5A1A', gray: '#C2452D', takeover: '#2F7A4F', none: '#1B2A4A99', idle: '#1B2A4A99' }[gv.s],
      swapVerdictBg: { green: '#EAF3EE', yellow: '#FBF0DF', gray: '#FCE9E5', takeover: '#EAF3EE', none: '#F4F1E8', idle: '#F4F1E8' }[gv.s],
      swapVerdictIcon: { green: '✓', yellow: '⚠', gray: '✕', takeover: '✓', none: '·', idle: '·' }[gv.s],
      canSubmit: canGive,
      submitBg: canGive ? '#1B2A4A' : '#1B2A4A44',
      submitCursor: canGive ? 'pointer' : 'not-allowed',
      trySubmit: () => {
        if (!sel) { this.flash('เลือกเวรที่จะยกให้ก่อน'); return; }
        if (!canGive) { this.flash('ยกให้ไม่ได้ — ' + gv.r); return; }
        this.setState({ dialog: { kind: 'send' } });
      },
      clearSel: () => this.setState({ fromId: null, toId: '', msg: '' }),
      hasPreview: canGive,
      previewKind: sel && sel.role === 'เปิดห้อง' ? 'ยกให้รับแทน · ทั้งวัน' : 'ยกให้รับแทน · 1 ช่วง',
      myOut: sel ? this.selShort() : '', myIn: 'ไม่มีเวรนี้แล้ว (ยกให้)',
      myEffect: sel ? 'เวรรวมลดจาก ' + mine.length + ' เหลือ ' + (mine.length - 1) + ' เวร · ไม่ต้องมา ' + this.dl(sel.day) + (sel.role === 'เปิดห้อง' ? ' (ทั้งวัน)' : ' ช่วง ' + sel.per) : '',
      cpOut: sel ? 'ว่าง ' + this.dl(sel.day) + (sel.role === 'เปิดห้อง' ? ' ทั้งวัน' : ' ' + sel.per) : '',
      cpIn: sel ? this.selShort() : '',
      cpEffect: cp.short + ' จะมีเวรรวม ' + (DUTIES.filter(d => d.email === cpKey).length + 1) + ' เวร (เพิ่ม 1) · ต้องมา ' + (sel ? this.dl(sel.day) : ''),
      previewWarn: gv.s === 'yellow', previewWarnText: gv.r,
      msgValue: s.msg, setMsg: (e) => this.setState({ msg: e.target.value }),
      askSend: () => this.setState({ dialog: { kind: 'send' } }),
      cancelPreview: () => this.setState({ target: null }),
      isReceiver: s.side === 'receiver',
      setSideRequester: () => this.setState({ side: 'requester' }),
      setSideReceiver: () => this.setState({ side: 'receiver', toEmail: 'thanakrit' }),
      reqBtnBg: s.side === 'requester' ? '#1B2A4A' : 'transparent', reqBtnFg: s.side === 'requester' ? '#F4F1E8' : '#1B2A4A99',
      recBtnBg: s.side === 'receiver' ? '#1B2A4A' : 'transparent', recBtnFg: s.side === 'receiver' ? '#F4F1E8' : '#1B2A4A99',
      askAccept: () => this.setState({ dialog: { kind: 'accept' } }),
      reopenSwap: () => this.setState({ demo: 'normal' }),

      dragging: !!dragDuty, dragX: s.dx + 'px', dragY: s.dy + 'px',
      dragPer: dragDuty ? dragDuty.per : '', dragPc: dragDuty ? this.per(dragDuty.per).c : '#1B2A4A',
      dragSection: dragDuty ? dragDuty.section : '', dragRoom: dragDuty ? dragDuty.room : '',

      toast: !!s.toast, toastText: s.toast,
      closeDialog: () => this.setState({ dialog: null }),
      stop: (e) => e.stopPropagation(),
      showReport: s.tab === 'report' || (isAdmin && s.tab === 'areport'),
      reportHeading: isAdmin ? 'รายงาน · เลือกรอบรายงาน' : (s.rpt === 'r2' ? 'รายงานรอบที่ 2 · ตารางปฏิบัติจริง' : 'รายงานรอบที่ 1 · ตารางที่ได้รับมอบหมาย'),
      reportSub: s.rpt === 'r2'
        ? 'ตารางหลังแลก แต่ละแถวมีป้ายที่มา · ส่วนเทียบกับรอบที่ 1 อยู่ท้ายรายงาน · stack อ้างอิงรายงานรอบที่ 1 เท่านั้น'
        : 'ออกตอนล็อกร่าง (17 ต.ค. 2569 09:40) — ตัวเลข stack ในรายงานนี้คือสถิติทางการของรอบ',
      setR1: () => this.setState({ rpt: 'r1' }), setR2: () => this.setState({ rpt: 'r2' }),
      r1Bg: s.rpt === 'r2' ? 'transparent' : '#1B2A4A', r1Fg: s.rpt === 'r2' ? '#1B2A4A99' : '#F4F1E8',
      r2Bg: s.rpt === 'r2' ? '#1B2A4A' : 'transparent', r2Fg: s.rpt === 'r2' ? '#F4F1E8' : '#1B2A4A99',
      isR2: s.rpt === 'r2', r2NotReady: s.rpt === 'r2' && s.demo !== 'closed',
      paperTitle: s.rpt === 'r2' ? 'รายงานรอบที่ 2 — ตารางปฏิบัติจริง' : 'รายงานรอบที่ 1 — ตารางที่ได้รับมอบหมาย',
      paperRef: s.rpt === 'r2' ? 'RPT2-1/2569-FINAL-0004' : 'RPT1-1/2569-FINAL-0004',
      paperStamp: s.rpt === 'r2' ? 'ปิดตาราง 3 พ.ย. 2569 10:05' : 'ล็อกร่าง 17 ต.ค. 2569 09:40',
      originHeader: s.rpt === 'r2' ? 'ที่มาของเวร' : 'สถานะ',
      paperWeekend: s.rpt === 'r2' ? '0 วัน (เดิม 1 วัน)' : '1 วัน (อา. 25 ต.ค.)',
      paperNote: s.rpt === 'r2'
        ? 'หมายเหตุ: stack อ้างอิงรายงานรอบที่ 1 เท่านั้น — การแลกเวรในรายงานนี้ไม่เปลี่ยนตัวเลข stack ของทั้งสองฝ่าย'
        : 'หมายเหตุ: ตัวเลข stack ในรายงานนี้ถูกบันทึกตอนล็อกร่าง และไม่เปลี่ยนตามการแลกเวรที่เกิดขึ้นหลังจากนี้',
      paperRows: (s.rpt === 'r2' ? PAPER_R2 : PAPER_R1).map(r => {
        const p = this.per(r.per); const rm = ROOMS[r.room] || {};
        const O = {
          'ตามร่าง': { fg: '#1B2A4A', bg: '#F4F1E8', bd: 'solid' },
          'แลกเข้า': { fg: '#2F7A4F', bg: '#EAF3EE', bd: 'solid' },
          'แลกออก': { fg: '#C2452D', bg: '#FCE9E5', bd: 'dashed' },
          'รับแทน': { fg: '#514189', bg: '#ECE8F6', bd: 'solid' },
          'ยืนยันแล้ว': { fg: '#2F7A4F', bg: '#EAF3EE', bd: 'solid' }
        }[r.origin.split(' ')[0]] || { fg: '#1B2A4A', bg: '#F4F1E8', bd: 'solid' };
        return {
          date: r.date, per: r.per, time: p.time, pc: p.c, role: r.role,
          section: r.section, subject: r.subject, room: r.room, building: rm.building || '',
          ownerNote: rm.borrowed ? ' (ยืม ' + rm.owner + ')' : '',
          roomBd: rm.borrowed ? 'dashed' : 'solid',
          mates: r.mates, dist: r.dist, opener: r.opener, origin: r.origin,
          oFg: O.fg, oBg: O.bg, oBd: O.bd,
          bg: r.origin.indexOf('แลกออก') === 0 ? '#FEF7F5' : '#fff'
        };
      }),
      reportRows: STACK.map((r, i) => ({
        name: r.n, unit: r.u, duties: [5, 6, 4, 5, 5, 3, 4, 6, 4, 2][i],
        swaps: ['−1/+0', '−2/+1', '0', '−1/+1', '0/+2', '0/+1', '−1/+0', '−2/+1', '0', '0'][i],
        ack: i % 3 === 2 ? 'ยังไม่เปิดดู' : 'รับทราบแล้ว',
        ackFg: i % 3 === 2 ? '#8A5A1A' : '#2F7A4F', ackBg: i % 3 === 2 ? '#FBF0DF' : '#EAF3EE',
        rowBg: i % 3 === 2 ? '#FEFBF4' : '#fff'
      })),
      setHistTime: () => this.setState({ hist: 'time' }), setHistSubject: () => this.setState({ hist: 'subject' }),
      histTime: s.hist !== 'subject', histSubject: s.hist === 'subject',
      htBg: s.hist === 'subject' ? 'transparent' : '#1B2A4A', htFg: s.hist === 'subject' ? '#1B2A4A99' : '#F4F1E8',
      hsBg: s.hist === 'subject' ? '#1B2A4A' : 'transparent', hsFg: s.hist === 'subject' ? '#F4F1E8' : '#1B2A4A99',
      historyGroups: HISTORY.map(g => ({
        session: g.s, range: g.r, count: g.i.length,
        items: g.i.map(h => {
          const p = this.per(h.per);
          const O = {
            'ตามร่าง': { fg: '#1B2A4A', bg: '#F4F1E8', bd: 'solid' },
            'แลกเข้า': { fg: '#2F7A4F', bg: '#EAF3EE', bd: 'solid' },
            'รับแทน': { fg: '#514189', bg: '#ECE8F6', bd: 'solid' }
          }[h.o.split(' ')[0]] || { fg: '#1B2A4A', bg: '#F4F1E8', bd: 'solid' };
          return { date: h.d, per: h.per, time: p.time, pc: p.c, role: h.role, section: h.sec, subject: h.sub, room: h.room, id: h.id, origin: h.o, oFg: O.fg, oBg: O.bg, oBd: O.bd };
        })
      })),
      bySubject: [
        { code: '127101', name: 'Introduction to Political Science', n: 7, roles: 'คุมสอบ 6 · จ่ายข้อสอบ 1', sessions: '1/2568-MID · 1/2568-FINAL · 2/2568-FINAL · 1/2569-FINAL' },
        { code: '127312', name: 'Modern Thai State and Political Dynamics', n: 4, roles: 'คุมสอบ 4', sessions: '1/2568-FINAL · 2/2568-MID · 1/2569-FINAL' },
        { code: '127210', name: 'Public Policy Process', n: 3, roles: 'คุมสอบ 3', sessions: '2/2568-MID · 2/2568-FINAL · 1/2569-FINAL' },
        { code: '127410', name: 'Comparative Politics', n: 2, roles: 'คุมสอบ 1 · รับแทน 1', sessions: '2/2568-FINAL' },
        { code: '127105', name: 'Thai Politics and Government', n: 2, roles: 'คุมสอบ 2', sessions: '1/2568-MID · 2/2568-MID' }
      ],
      roomRows: this.roomList().map(r => Object.assign({
        act: s.roomOff[r.c] === undefined ? r.act : s.roomOff[r.c],
        edit: () => this.openRoomEdit(r.c),
        toggle: () => {
          const cur = s.roomOff[r.c] === undefined ? r.act : s.roomOff[r.c];
          const m = {}; m[r.c] = !cur;
          this.setState({ roomOff: Object.assign({}, s.roomOff, m) });
          this.flash(cur ? 'ปิดใช้งานห้อง ' + r.c + ' แล้ว — ประวัติเดิมยังอ้างถึงห้องนี้ได้' : 'เปิดใช้งานห้อง ' + r.c + ' แล้ว');
        },
        del: () => this.flash('ลบห้องที่เคยถูกใช้ไม่ได้ — ใช้ “ปิดใช้งาน” แทน เพื่อให้ประวัติและรายงานเดิมยังอ้างถึงห้องนี้ได้'),
        delTip: 'ลบไม่ได้: ห้องนี้ถูกอ้างถึงในรอบสอบที่ปิดแล้ว'
      }, {
        code: r.c, name: r.n, building: r.b, owner: r.o, cap: r.cap, exam: r.ex,
        borrowed: r.bw, bd: r.bw ? 'dashed' : 'solid',
        ownFg: r.bw ? '#8A5A1A' : INK, contact: r.ct || '', ref: r.ref || '',
        borrowStatus: r.bs || '', bsBg: r.bs === 'ยืนยันแล้ว' ? '#EAF3EE' : '#FBF0DF',
        bsFg: r.bs === 'ยืนยันแล้ว' ? '#2F7A4F' : '#8A5A1A',
        active: (s.roomOff[r.c] === undefined ? r.act : s.roomOff[r.c]) ? 'ใช้งานอยู่' : 'ปิดใช้งาน',
        actFg: (s.roomOff[r.c] === undefined ? r.act : s.roomOff[r.c]) ? '#2F7A4F' : '#C2452D',
        rowBg: (s.roomOff[r.c] === undefined ? r.act : s.roomOff[r.c]) ? '#fff' : '#FAF9F5',
        tgLabel: (s.roomOff[r.c] === undefined ? r.act : s.roomOff[r.c]) ? 'ปิดใช้งาน' : 'เปิดใช้งาน',
        tgFg: (s.roomOff[r.c] === undefined ? r.act : s.roomOff[r.c]) ? '#C2452D' : '#2F7A4F'
      })),
      roomEditOpen: !!s.roomEdit,
      roomEditTitle: s.roomEdit === 'new' ? 'เพิ่มห้องใหม่' : 'แก้ไขห้อง ' + (s.roomEdit || ''),
      roomEditBorrowed: !!(s.roomDraft || {}).bw,
      roomEditFields: [
        { key: 'c', k: 'รหัสห้อง', hint: 'ใช้อ้างอิงในทุกรอบ แก้แล้วประวัติเดิมยังผูกอยู่' },
        { key: 'n', k: 'ชื่อห้อง', hint: '' },
        { key: 'b', k: 'อาคาร / ชั้น', hint: '' },
        { key: 'o', k: 'คณะเจ้าของ', hint: 'ถ้าขึ้นต้นว่า “ยืม” ห้องจะมีขอบประทุกที่ในแอพ' },
        { key: 'cap', k: 'ความจุปกติ', hint: '' },
        { key: 'ex', k: 'ความจุสอบ (นั่งเว้นที่)', hint: 'ตัวเลขที่ใช้คำนวณที่นั่งใน Session Board' }
      ].map(f => ({ k: f.k, hint: f.hint, v: String((s.roomDraft || {})[f.key] ?? ''), set: this.setDraft(f.key) })),
      roomEditBorrowFields: [
        { key: 'ct', k: 'ผู้ประสานงาน / เบอร์ติดต่อ' },
        { key: 'ref', k: 'เลขที่หนังสือขอยืม' },
        { key: 'bs', k: 'สถานะการยืม (ขอยืมแล้ว / ยืนยันแล้ว / ยกเลิก)' },
        { key: 'opener', k: 'ใครเปิด-ปิดห้อง' },
        { key: 'notes', k: 'หมายเหตุ' }
      ].map(f => ({ k: f.k, v: String((s.roomDraft || {})[f.key] ?? ''), set: this.setDraft(f.key) })),
      closeRoomEdit: () => this.setState({ roomEdit: null, roomDraft: null }),
      saveRoomEdit: () => {
        const d = s.roomDraft || {};
        if (!d.c) { this.flash('ต้องกรอกรหัสห้องก่อนบันทึก'); return; }
        const ov = Object.assign({}, s.roomOv);
        ov[s.roomEdit === 'new' ? d.c : s.roomEdit] = Object.assign({}, d, { bw: /^ยืม/.test(d.o || '') });
        this.setState({ roomEdit: null, roomDraft: null, roomOv: ov });
        this.flash(s.roomEdit === 'new' ? 'เพิ่มห้อง ' + d.c + ' เข้าคลังแล้ว' : 'บันทึกข้อมูลห้อง ' + d.c + ' แล้ว');
      },
      newRoom: () => this.setState({
        roomEdit: 'new',
        roomDraft: { c: '', n: '', b: '', o: 'คณะรัฐศาสตร์ฯ (ของเรา)', cap: '', ex: '', bw: false, ct: '', ref: '', bs: '', opener: '', notes: '', act: true, isNew: true }
      }),
      availRows: this.roomList().filter(r => (s.roomOff[r.c] === undefined ? r.act : s.roomOff[r.c])).map((r, ri) => ({
        code: r.c, note: r.bw ? 'ยืม · ' + r.o : r.b, tick: r.bw ? '#D98A2B' : '#1B2A4A',
        rowBg: r.bw ? '#FEFBF4' : '#F4F1E8',
        slots: DAYS.map((dd, di) => ({
          p: PER.map((p, pi) => {
            const on = AVAIL[ri] && AVAIL[ri][di] && AVAIL[ri][di][pi];
            if (!on) return { m: '', bg: '#FAF9F5', bd: 'dashed', bc: '#1B2A4A33', fg: INK, tip: 'ไม่ใช้ห้องนี้' };
            if (r.bw) return { m: '✓', bg: '#FBF0DF', bd: 'dashed', bc: '#D98A2B', fg: '#8A5A1A', tip: 'ห้องยืม · ' + (r.bs || '') };
            return { m: '✓', bg: '#EAF3EE', bd: 'solid', bc: '#2F7A4F', fg: '#2F7A4F', tip: 'ใช้ได้ · ' + r.ex + ' ที่นั่ง' };
          })
        }))
      })),
      peopleRows: PEOPLE_LIST.map(p => ({
        name: p.n, email: p.e, unit: p.u, ini: p.i, color: p.c, mobile: p.m,
        type: p.t === 'faculty' ? 'อาจารย์' : (p.t === 'extra' ? 'เพิ่มเติม' : 'พนักงาน'),
        typeFg: p.t === 'faculty' ? '#C2452D' : (p.t === 'extra' ? '#8A5A1A' : '#2E8C86'),
        invig: p.iv ? '✓' : '✕', invigFg: p.iv ? '#2F7A4F' : '#C2452D',
        pool: p.pl ? '✓' : '✕', poolFg: p.pl ? '#2F7A4F' : '#1B2A4A33',
        open: p.op ? '✓' : '✕', openFg: p.op ? '#2F7A4F' : '#1B2A4A33',
        hasTag: !!p.tag, tag: p.tag || '',
        tagFg: p.t === 'extra' ? '#C2452D' : '#8A5A1A', tagBg: p.t === 'extra' ? '#FCE9E5' : '#FBF0DF',
        rowBg: p.t === 'extra' ? '#FEFBF4' : '#fff'
      })),
      unavailRows: PER.map((p, pi) => ({
        cells: DAYS.map((dd, di) => {
          const u = UNAVAIL[pi] && UNAVAIL[pi][di];
          if (!u) return { m: '', bg: '#fff', bd: 'solid', bc: '#1B2A4A1a', fg: INK, tip: 'ว่าง' };
          return { m: u, bg: '#FCE9E5', bd: 'solid', bc: '#C2452D', fg: '#C2452D', tip: 'ไม่ว่าง · ' + u };
        })
      })),
      checklist: [
        { label: 'ห้องครบทุกช่วง', detail: 'ขาด 30 ที่นั่งที่ อา. 25 ต.ค. P1', ok: false },
        { label: 'ทุกคนยืนยันร่างแล้ว', detail: 'ยังไม่ยืนยัน 6 คน (จาก 10)', ok: false },
        { label: 'ไม่มีแจ้งติดขัดค้าง', detail: 'ค้าง 2 รายการ — ติดสอน 1, ลา 1', ok: false },
        { label: 'ผู้จ่ายข้อสอบครบทุก slot', detail: 'ครบ 21/21 slot · pool 8 คน', ok: true },
        { label: 'ผู้เปิดห้องสลับวันครบ', detail: 'ครบ 11/11 วัน · ธนกฤต ↔ สุรชัย', ok: true }
      ].map(c => ({
        label: c.label, detail: c.detail, mark: c.ok ? '✓' : '!',
        fg: c.ok ? '#2F7A4F' : '#C2452D', bg: c.ok ? '#2F7A4F' : '#fff',
        mfg: c.ok ? '#fff' : '#C2452D'
      })),
      boardLegend: [
        { label: 'ครบ', bg: '#EAF3EE', bd: '#2F7A4F' },
        { label: 'ที่นั่งไม่พอ', bg: '#FCE9E5', bd: '#C2452D' },
        { label: 'มีคนยังไม่ยืนยัน', bg: '#FBF0DF', bd: '#D98A2B' },
        { label: 'มีคำขอแลกค้าง', bg: '#ECE8F6', bd: '#6B5BA6' },
        { label: 'ไม่มีสอบ', bg: '#FAF9F5', bd: '#1B2A4A33' }
      ],
      boardRows: PER.map((p, pi) => ({
        id: p.id, c: p.c, t1: p.t1, t2: p.t2,
        cells: DAYS.map((dd, di) => {
          const B = BOARD[pi][di];
          if (!B) return { empty: true, cursor: 'default', bg: '#FAF9F5', bd: '1px dashed #1B2A4A1f', label: 'ไม่มีสอบ', click: null, subjects: '', seatBar: '0%', seatBg: '#1B2A4A14', seatFg: INK, seats: '', rooms: '', dist: '', opener: '', invig: '', stBg: 'transparent', stFg: INK, stLabel: '', hasSt: false };
          const short = B.have < B.need;
          const tone = short ? { bg: '#FCE9E5', bd: '2px solid #C2452D', st: 'ที่นั่งไม่พอ', sf: '#C2452D' }
            : B.pending ? { bg: '#FBF0DF', bd: '1px solid #D98A2B', st: 'ยังไม่ยืนยัน ' + B.pending + ' คน', sf: '#8A5A1A' }
            : B.swaps ? { bg: '#ECE8F6', bd: '1px solid #6B5BA6', st: 'คำขอแลกค้าง ' + B.swaps, sf: '#514189' }
            : { bg: '#EAF3EE', bd: '1px solid #2F7A4F55', st: 'ครบ', sf: '#2F7A4F' };
          return {
            empty: false, cursor: 'pointer', bg: tone.bg, bd: tone.bd, label: '',
            subjects: B.subs + ' วิชา · ' + B.stu + ' คน',
            seats: B.have + ' / ' + B.need + ' ที่นั่ง',
            seatBar: Math.min(100, Math.round(B.have / B.need * 100)) + '%',
            seatBg: short ? '#C2452D' : '#2F7A4F', seatFg: short ? '#C2452D' : '#1B2A4A99',
            rooms: 'ห้อง ' + B.rooms + ' (คณะ ' + B.own + ' / ยืม ' + (B.rooms - B.own) + ')',
            dist: 'จ่าย: ' + B.dist, opener: 'เปิดห้อง: ' + B.opener,
            invig: 'คุมสอบ ' + B.ok + '/' + B.tot,
            hasSt: true, stBg: '#ffffffcc', stFg: tone.sf, stLabel: tone.st,
            click: () => this.setState({ drawer: p.id + '|' + DAYS[di].day })
          };
        })
      })),
      drawerRooms: [
        { room: 'PSB 1101', section: '127101-001', seats: '80 / 76 ที่', tick: '#1B2A4A', bd: 'solid',
          people: [{ name: 'กมลชนก ใจแก้ว (คุมสอบ)', status: 'ยืนยันแล้ว', fg: '#2F7A4F', bg: '#EAF3EE' }, { name: 'ธนกฤต อินทวงศ์ (คุมสอบ)', status: 'ยืนยันแล้ว', fg: '#2F7A4F', bg: '#EAF3EE' }] },
        { room: 'PSB 1102', section: '127101-002', seats: '80 / 78 ที่', tick: '#1B2A4A', bd: 'solid',
          people: [{ name: 'ชลิตา วงศ์คำ (คุมสอบ)', status: 'รอยืนยัน', fg: '#8A5A1A', bg: '#FBF0DF' }, { name: 'วรินทร ชัยเดช (คุมสอบ)', status: 'ยืนยันแล้ว', fg: '#2F7A4F', bg: '#EAF3EE' }] },
        { room: 'ECB.2201', section: '127312-001', seats: '70 / 68 ที่ · ยืมคณะเศรษฐศาสตร์', tick: '#D98A2B', bd: 'dashed',
          people: [{ name: 'อรพรรณ มณีรัตน์ (คุมสอบ)', status: 'แจ้งติดขัด', fg: '#C2452D', bg: '#FCE9E5' }, { name: 'พีรพัฒน์ สุขเกษม (คุมสอบ)', status: 'ยืนยันแล้ว', fg: '#2F7A4F', bg: '#EAF3EE' }] }
      ],
      drawerOpen: !!s.drawer,
      drawerTitle: s.drawer ? this.dl(s.drawer.split('|')[1]) + ' · ' + s.drawer.split('|')[0] + ' ' + this.per(s.drawer.split('|')[0]).time : '',
      closeDrawer: () => this.setState({ drawer: null }),
      stackRows: STACK.map(r => ({
        name: r.n, group: r.g, unit: r.u, total: r.t, invig: r.i, dist: r.d, open: r.o,
        we: r.we + '%', ev: r.ev + '%', flag: r.f || '', hasFlag: !!r.f,
        flagBg: r.f ? '#FBF0DF' : 'transparent', flagFg: r.f ? '#8A5A1A' : INK,
        barW: Math.round(r.t / 26 * 100) + '%',
        barBg: r.t > 20 ? '#C2452D' : (r.t < 10 ? '#D98A2B' : '#1B2A4A'),
        out: r.so, inn: r.si, src: r.src,
        cells: r.h.map(n => ({ n: n || '·', bg: HEAT_BG[Math.min(n, 5)], fg: n >= 3 ? '#F4F1E8' : (n === 0 ? '#1B2A4A44' : INK) }))
      })),
      askLock: () => this.setState({ dialog: { kind: 'lock' } }),
      askFinal: () => this.setState({ dialog: { kind: 'final' } }),
      askApprove: () => this.setState({ dialog: { kind: 'approve' } })
    }, this.dialogVals());
  }
}

