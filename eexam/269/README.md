# exchangeExam

ระบบจัดเวรคุมสอบและยกเวร · คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มช.
Google Apps Script + Google Sheets

## เอกสาร

| ไฟล์ | อ่านเมื่อ |
|---|---|
| [SYSTEM.md](SYSTEM.md) | อยากเห็นภาพรวมทั้งระบบ ความเชื่อมโยงและความต่อเนื่อง |
| [OPTIMIZE-LOGIC.md](OPTIMIZE-LOGIC.md) | อยากตรวจตรรกะการจัดร่างตารางเวรโดยละเอียด |
| [DESIGN.md](DESIGN.md) | จะเพิ่มหน้าใหม่ หรือส่งต่อให้คนอื่นทำต่อ |
| [_data/README.md](_data/README.md) | จะใช้ข้อมูลต้นฉบับทำงานต่อแบบ offline |

**โฟลเดอร์นี้ทำงานได้ครบโดยไม่ต้องต่อ Google Sheets** — มีทั้งโค้ด เอกสาร
ข้อมูลต้นฉบับใน `_data/` เทสต์ใน `_tests/` และพรีวิวหน้าจอใน `_preview/`

## คำสั่งที่ใช้บ่อย

```bash
node _tests/optimize.test.js     # ทดสอบการจัดร่าง 19 ข้อ
node _tests/fairness.test.js     # ทดสอบความเป็นธรรม 6 ข้อ
npx clasp push -f                # ส่งขึ้น Apps Script
cd _preview && python3 build.py  # สร้างพรีวิวจากไฟล์จริง
```

## ลำดับการรันครั้งแรกบนข้อมูลจริง

```
setupSheets → syncContactsToSystem → ensurePeopleSettings → seedRooms
→ วาง stack_frequency.csv → convertFrequencyToBaseline
→ runExamEtl → เลือกวิชาที่ตอบไม่ตรงกัน → lockEtlBatch
→ initRoomsForSession → ลองคำนวณ → จัดร่างจริง
```

## โครงไฟล์

```
_data/         ข้อมูลต้นฉบับ (e-EXAM · PDF ที่แกะแล้ว · บรีฟหน้าจอ)
Schema.js      นิยาม 23 ชีต
Etl.js         ด่านแรก ดึง-แปลง-ล็อก
Rooms.js       ห้อง + ตารางว่างครึ่งชั่วโมง
People.js      คน + วันไม่ว่าง
Optimizer.js   กฎการจัดร่าง (ฟังก์ชันบริสุทธิ์ ไม่แตะชีต)
Optimize.js    ตัวสั่งงาน (อ่านชีต เรียกกฎ เขียนผล)
Swap.js        ยกเวร · กระดาน · ผู้อาสา
Live.js        ตารางสอบรวม + เลขรุ่น
Issues.js      ทะเบียนปัญหากลาง
Auth.js        ตัวตน · บทบาท · ดูแทน
Api.js         ยาม + endpoint รวม
App/Style/Index.html   หน้าเว็บ
_tests/        ทดสอบฝั่งตรรกะ
_preview/      พรีวิวที่ไม่ต้องมี Sheets
```
