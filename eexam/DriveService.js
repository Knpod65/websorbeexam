var ALLOWED_EXAM_MIME_TYPES_ = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
];

function getExamFilesFolder_() {
  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty(EXAM_FILES_FOLDER_ID_PROPERTY);
  if (folderId) return DriveApp.getFolderById(folderId);
  var folder = DriveApp.createFolder('e-EXAM Files');
  props.setProperty(EXAM_FILES_FOLDER_ID_PROPERTY, folder.getId());
  return folder;
}

function getExamStorageInfo(email) {
  requireRole_(email, ['admin']);
  var folder = getExamFilesFolder_();
  return {
    folderId: folder.getId(),
    folderName: folder.getName(),
    folderUrl: folder.getUrl(),
    locationLabel: 'Google Drive ของเจ้าของ Apps Script / ' + folder.getName()
  };
}

function getExamSectionFolder_(sectionKey) {
  var root = getExamFilesFolder_();
  var safeFolderName = String(sectionKey || 'unknown-section').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 180);
  var matches = root.getFoldersByName(safeFolderName);
  return matches.hasNext() ? matches.next() : root.createFolder(safeFolderName);
}

function activeExamMaterial_(row) {
  return String(row.Status || 'uploaded').toLowerCase() !== 'deleted';
}

function assertExamFileInStorage_(file, sectionKey) {
  var rootFolderId = getExamFilesFolder_().getId();
  var sectionFolderId = getExamSectionFolder_(sectionKey).getId();
  var parents = file.getParents();
  while (parents.hasNext()) {
    var parentId = parents.next().getId();
    if (parentId === rootFolderId || parentId === sectionFolderId) return;
  }
  throw new Error('ไฟล์อยู่นอกพื้นที่จัดเก็บที่อนุญาต');
}

function maxUploadBytes_() {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.CONFIG, TARGET_SCHEMAS.Config);
  var row = sheetRowsAsObjects_(sheet).filter(function (item) { return item.Key === 'MAX_UPLOAD_MB'; })[0];
  var mb = Number(row && row.Value);
  return (isFinite(mb) && mb > 0 ? mb : 10) * 1024 * 1024;
}

function maxFilesPerSection_() {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.CONFIG, TARGET_SCHEMAS.Config);
  var row = sheetRowsAsObjects_(sheet).filter(function (item) { return item.Key === 'MAX_FILES_PER_SECTION'; })[0];
  var count = Number(row && row.Value);
  return isFinite(count) && count > 0 ? Math.floor(count) : 20;
}

function assertMaterialAccess_(email, sectionKey) {
  requireActiveExamSession_();
  var section = buildSectionIndex_()[sectionKey];
  if (!section) throw new Error('ไม่พบวิชา-ตอนนี้');
  var accessRole = assertSectionAccess_(email, section, ['instructor', 'program_staff', 'admin']);
  if (accessRole === 'instructor') {
    var response = loadExamResponse_(sectionKey).row;
    if (!response || normalizeEmail_(response.Responsible_Email) !== normalizeEmail_(email)) {
      throw new Error('เฉพาะอาจารย์ผู้รับผิดชอบหลักของเซคนี้เท่านั้นที่จัดการไฟล์ข้อสอบได้');
    }
  }
  return accessRole;
}

/**
 * filePayload: {name, mimeType, base64}
 */
function uploadExamFile(email, sectionKey, filePayload) {
  var role = assertMaterialAccess_(email, sectionKey);
  if (role === 'program_staff') throw new Error('เจ้าหน้าที่หลักสูตรดาวน์โหลดเพื่อตรวจได้ แต่ไม่สามารถเพิ่มหรือลบไฟล์แทนอาจารย์ได้');
  if (!filePayload || !filePayload.name || !filePayload.base64) throw new Error('ไม่พบไฟล์ที่อัปโหลด');

  var mimeType = String(filePayload.mimeType || '').toLowerCase();
  var extension = String(filePayload.name).split('.').pop().toLowerCase();
  if (!mimeType && extension === 'pdf') mimeType = 'application/pdf';
  if (!mimeType && extension === 'doc') mimeType = 'application/msword';
  if (!mimeType && extension === 'docx') {
    mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (ALLOWED_EXAM_MIME_TYPES_.indexOf(mimeType) === -1) {
    throw new Error('รองรับเฉพาะ PDF, DOC และ DOCX');
  }

  var bytes = Utilities.base64Decode(String(filePayload.base64));
  if (bytes.length > maxUploadBytes_()) throw new Error('ไฟล์มีขนาดใหญ่เกินกำหนด');
  var safeName = String(filePayload.name).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 180);

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var file = null;
  var materialRecorded = false;
  try {
    var materials = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_MATERIALS, TARGET_SCHEMAS.Exam_Materials);
    var existing = sheetRowsAsObjects_(materials).filter(function (row) {
      return String(row.Section_Key) === String(sectionKey);
    });
    var activeCount = existing.filter(activeExamMaterial_).length;
    if (activeCount >= maxFilesPerSection_()) throw new Error('วิชา–ตอนนี้มีไฟล์ครบจำนวนสูงสุดแล้ว กรุณาลบไฟล์ที่ไม่ใช้ก่อน');
    var nextVersion = existing.length + 1;
    var folder = getExamSectionFolder_(sectionKey);
    var blob = Utilities.newBlob(bytes, mimeType, safeName);
    file = folder.createFile(blob);
    file.setDescription('e-EXAM ' + sectionKey + ' uploaded by ' + normalizeEmail_(email));
    var now = new Date().toISOString();
    materials.appendRow([
      Utilities.getUuid(), sectionKey, file.getId(), safeName, mimeType, bytes.length,
      nextVersion, 'uploaded', normalizeEmail_(email), now
    ]);
    materialRecorded = true;
    var response = loadExamResponse_(sectionKey);
    if (response.row && ['approved', 'locked'].indexOf(String(response.row.Status)) !== -1) {
      writeExamResponseFields_(response.sheet, response.rowIndex, {
        Status: 'submitted',
        Submitted_At: now,
        Updated_At: now
      });
      addNotification_(response.row.Responsible_Email, 'อัปเดตไฟล์ข้อสอบฉบับใช้งานแล้ว',
        'ไฟล์ข้อสอบฉบับใหม่ถูกบันทึกเป็นข้อมูลล่าสุดของวิชา–ตอนนี้แล้ว', sectionKey);
    }
    logAudit_(email, 'EXAM_FILE_UPLOADED', sectionKey, safeName, null, {
      File_ID: file.getId(),
      Version: nextVersion,
      Size_Bytes: bytes.length
    });
    return {
      ok: true,
      fileId: file.getId(),
      name: safeName,
      version: nextVersion,
      material: {
        File_ID: file.getId(), File_Name: safeName, Mime_Type: mimeType,
        Size_Bytes: bytes.length, Version: nextVersion, Status: 'uploaded',
        Uploaded_By: normalizeEmail_(email), Uploaded_At: now
      }
    };
  } catch (err) {
    if (file && !materialRecorded) {
      try { file.setTrashed(true); } catch (cleanupError) {}
    }
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function downloadExamFile(email, fileId) {
  if (!fileId) throw new Error('ไม่พบรหัสไฟล์');
  var materials = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_MATERIALS, TARGET_SCHEMAS.Exam_Materials);
  var material = sheetRowsAsObjects_(materials).filter(function (row) {
    return String(row.File_ID) === String(fileId) && activeExamMaterial_(row);
  })[0];
  if (!material) throw new Error('ไม่พบไฟล์ในทะเบียนข้อสอบ');
  assertMaterialAccess_(email, material.Section_Key);

  var file = DriveApp.getFileById(fileId);
  assertExamFileInStorage_(file, material.Section_Key);

  var blob = file.getBlob();
  if (blob.getBytes().length > maxUploadBytes_()) throw new Error('ไฟล์มีขนาดใหญ่เกินกว่าจะดาวน์โหลดผ่าน Web App');
  logAudit_(email, 'EXAM_FILE_DOWNLOADED', material.Section_Key, material.File_Name, null, { File_ID: fileId });
  return {
    name: material.File_Name || file.getName(),
    mimeType: material.Mime_Type || blob.getContentType(),
    base64: Utilities.base64Encode(blob.getBytes())
  };
}

function deleteExamFile(email, fileId) {
  if (!fileId) throw new Error('ไม่พบรหัสไฟล์');
  var materials = getOrCreateTargetSheet_(TARGET_SHEETS.EXAM_MATERIALS, TARGET_SCHEMAS.Exam_Materials);
  var values = materials.getDataRange().getValues();
  if (values.length < 2) throw new Error('ไม่พบไฟล์ในทะเบียนข้อสอบ');
  var headers = values[0];
  var fileCol = headers.indexOf('File_ID');
  var statusCol = headers.indexOf('Status');
  var rowIndex = -1;
  var material = null;
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][fileCol]) !== String(fileId)) continue;
    material = {};
    headers.forEach(function (header, index) { material[header] = values[r][index]; });
    rowIndex = r + 1;
    break;
  }
  if (!material || rowIndex < 2 || !activeExamMaterial_(material)) throw new Error('ไม่พบไฟล์ที่สามารถลบได้');

  var role = assertMaterialAccess_(email, material.Section_Key);
  if (role === 'program_staff') throw new Error('เฉพาะอาจารย์ผู้รับผิดชอบหรือผู้ดูแลระบบเท่านั้นที่ลบไฟล์ได้');

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (String(materials.getRange(rowIndex, statusCol + 1).getValue()).toLowerCase() === 'deleted') {
      throw new Error('ไฟล์นี้ถูกลบไปแล้ว');
    }
    var file = DriveApp.getFileById(fileId);
    assertExamFileInStorage_(file, material.Section_Key);
    file.setTrashed(true);
    materials.getRange(rowIndex, statusCol + 1).setValue('deleted');
    var now = new Date().toISOString();
    var response = loadExamResponse_(material.Section_Key);
    if (response.row && ['submitted', 'approved', 'locked'].indexOf(String(response.row.Status)) !== -1) {
      writeExamResponseFields_(response.sheet, response.rowIndex, {
        Status: 'submitted', Submitted_At: response.row.Submitted_At || now, Updated_At: now
      });
      addNotification_(response.row.Responsible_Email, 'อัปเดตรายการไฟล์ข้อสอบแล้ว',
        'ไฟล์ที่เลือกถูกลบออกจากข้อมูลฉบับใช้งานแล้ว สามารถเพิ่มไฟล์ใหม่ได้ตลอดช่วงที่เปิดรับข้อมูล', material.Section_Key);
    }
    logAudit_(email, 'EXAM_FILE_DELETED', material.Section_Key, material.File_Name, null, {
      File_ID: fileId, Version: material.Version, Recoverable_From_Drive_Trash: true
    });
    return { ok: true, fileId: fileId, recoverable: true };
  } finally {
    lock.releaseLock();
  }
}
