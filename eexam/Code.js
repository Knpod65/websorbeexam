/** Entry point for the authenticated e-EXAM web application. */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('ระบบบริหารจัดการสอบ e‑EXAM')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Course-code prefixes used to derive the owning program from synced data. */
var COURSE_PREFIX_TO_PROGRAM_ = [
  { prefix: '126', code: 'IA' },
  { prefix: '127', code: 'GOV' },
  { prefix: '128', code: 'PA' },
  { prefix: '131', code: 'STB' },
  { prefix: '140', code: 'STB' }
];
