/**
 * Main.js — เมนูและจุดเริ่มต้นของระบบแลกเวรสอบ
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('⚙️ ระบบแลกเวรสอบ')
    .addItem('1. สร้าง/อัปเดตชีตทั้งหมด', 'menuSetup')
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu('ด่านแรก · ETL')
      .addItem('ซิงค์รายชื่อกลาง → allContacts', 'menuImportContacts')
      .addItem('allContacts → ระบบ (Contacts)', 'menuSyncContacts')
      .addItem('ตั้งค่ารายคนเริ่มต้น (People_Settings)', 'menuPeopleSettings')
      .addItem('ดึงตารางสอบ → schedulExam', 'menuRunEtl')
      .addItem('ยืนยันผลเลือกวิชา (applyChoices)', 'menuApplyChoices')
      .addItem('ทำตาม Action ของคอมเมนต์ other', 'menuApplyActions')
      .addItem('➕ เพิ่มตอนใหม่เอง', 'menuAddExtra')
      .addItem('🔒 ล็อก batch ETL', 'menuLockEtl')
      .addItem('🔓 ปลดล็อก batch ETL', 'menuUnlockEtl'))
    .addSubMenu(SpreadsheetApp.getUi().createMenu('ห้องสอบ')
      .addItem('เติมคลังห้องตั้งต้น 18 ห้อง', 'menuSeedRooms')
      .addItem('⚡ เริ่มต้น: เอาห้องทั้งหมดเข้ารอบ + ตั้งว่างทุกช่วง', 'menuInitRooms')
      .addItem('สร้าง/เติมตารางว่างของห้อง', 'menuBuildRoomSlots'))
    .addSubMenu(SpreadsheetApp.getUi().createMenu('ตารางความถี่ (stack ตั้งต้น)')
      .addItem('สร้างชีตสำหรับวางข้อมูล', 'menuBuildFreq')
      .addItem('แปลงเป็น Stack_Baseline', 'menuConvertFreq'))
    .addSeparator()
    .addItem('ใส่ข้อมูลตัวอย่าง (dev)', 'menuSeed')
    .addItem('ตรวจสอบโครงสร้างชีต', 'menuVerify')
    .addItem('⚠️ ล้างข้อมูลทั้งหมด (dev)', 'menuClear')
    .addToUi();
}

function menuSetup()          { run_(setupSheets); }
function menuSeed()           { run_(seedDemoData); }
function menuVerify()         { run_(verifySchema); }
function menuImportContacts() { run_(importContacts); }
function menuRunEtl()         { run_(function () { return runExamEtl(); }); }
function menuApplyChoices()   { run_(function () { return applyChoices(); }); }
function menuSyncContacts()   { run_(syncContactsToSystem); }
function menuPeopleSettings() { run_(ensurePeopleSettings); }
function menuApplyActions()   { run_(function () { return applyOtherActions(); }); }
function menuAddExtra()       { run_(function () { return addExtraSectionRow(); }); }
function menuLockEtl()        { run_(function () { return lockEtlBatch(); }); }
function menuUnlockEtl()      { run_(function () { return unlockEtlBatch(); }); }
function menuSeedRooms()      { run_(seedRooms); }
function menuInitRooms()      { run_(function () { return initRoomsForSession(); }); }
function menuBuildRoomSlots() { run_(function () { return buildRoomSlots(); }); }
function menuBuildFreq()      { run_(buildStackFrequencySheet); }
function menuConvertFreq()    { run_(convertFrequencyToBaseline); }

function menuClear() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.alert('ล้างข้อมูลทั้งหมด?',
    'ข้อมูลทุกชีตจะถูกลบ เหลือแค่หัวตาราง ย้อนกลับไม่ได้', ui.ButtonSet.YES_NO);
  if (res === ui.Button.YES) run_(clearAllData);
}

/** เรียกฟังก์ชันแล้วแสดงผล — error ก็โชว์ให้เห็น ไม่ใช่เงียบหาย */
function run_(fn) {
  let msg;
  try { msg = fn(); }
  catch (e) { msg = '❌ ' + e.message; }
  try { SpreadsheetApp.getUi().alert(String(msg)); }
  catch (e) { Logger.log(msg); }   // รันจาก editor ไม่มี UI → log แทน
  return msg;
}

/**
 * ด่านแรกทั้งหมดในคำสั่งเดียว — รันจาก editor ได้เลย
 * ถ้า script ยังไม่ผูกกับ spreadsheet จะสร้างฐานข้อมูลใหม่ให้ แล้วบอก URL ใน log
 */
function initAll() {
  const steps = [];
  steps.push(setupSheets());
  steps.push(buildStackFrequencySheet());
  steps.push(importContacts());
  steps.push(syncContactsToSystem());
  steps.push(ensurePeopleSettings());
  steps.push(runExamEtl());
  const msg = steps.join('\n\n────────────────\n\n');
  Logger.log(msg);
  return msg;
}





