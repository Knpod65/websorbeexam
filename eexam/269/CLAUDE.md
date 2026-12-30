# คู่มือสำหรับ Claude — exchangeExam (_output pipeline)

> ไฟล์นี้บอก **ความเชื่อมโยง**: แก้ตรงไหนแล้วกระทบอะไร ต้องรันอะไรต่อเป็นทอด ๆ
> ภาพรวมของแอพบน Apps Script อยู่ที่ [SYSTEM.md](SYSTEM.md) · ตรรกะการจัดร่างอยู่ที่ [OPTIMIZE-LOGIC.md](OPTIMIZE-LOGIC.md)
> ปรับปรุง 30 ธ.ค. 2569

โฟลเดอร์ทำงานคือ `_output/` ข้อมูลตั้งต้นที่คนตัดสินเองอยู่ `_data/`

---

## 0. กฎห้าม — ผิดข้อเหล่านี้แล้วกู้ยาก

| ห้าม | เพราะ |
|---|---|
| เขียนอะไรกลับไปที่ `SOURCE_SPREADSHEET_ID = 1rpgjd8CTOzerFx7sTkOTYl65m7VAbEaw4sI8DJOMFfE` | เป็นแฟ้มของสำนักทะเบียน เราอ่านอย่างเดียวทางเดียว |
| รัน `prepare_data_mid.py` / optimizer ทับรอบที่ล็อกแล้ว | ร่างที่ล็อกคือบันทึกถาวร การ optimize ใหม่จะสลับคนทั้งรอบ ใช้เลเยอร์หลังล็อกแทน (ข้อ 2) |
| `git add -A` หรือ `git add .` จากโฟลเดอร์บ้าน | root ของ repo คือ `/Users/kinompungpound` จะกวาดทุกโครงงานเข้ามา — ระบุ path รายไฟล์เสมอ |
| แก้ `Active` ใน `_data/rooms.csv` เพื่อปิดห้องเฉพาะรอบ | ทะเบียนห้องใช้ร่วมทุกรอบ ใช้ `_data/room_blocks_2-2569.json` แทน |
| commit ไฟล์ `.docx` / `.xlsx` ที่ build ออกมา | เป็นผลลัพธ์ ไม่ใช่ต้นฉบับ (ยกเว้น `_web_mid.html` ที่ commit) |
| สร้างกฎการจัดคนขึ้นใหม่เอง | กฎโควตาผู้คุมตกลงกันไว้แล้ว (ข้อ 4) ถ้าไม่พอให้ถาม อย่าคิดเพิ่ม |
| ลอกอัตราค่าคุมสอบจากรอบ 1/2569 | รอบนั้นตั้งตายตัว 120 เพราะไม่มีวันหยุด รอบที่มีเสาร์อาทิตย์ต้อง 120/200 |

---

## 1. สถานะรอบ

| รอบ | สถานะ | สคริปต์ |
|---|---|---|
| `1/2569-FINAL` | ปิดแล้ว ห้ามแตะ ห้ามรันซ้ำ | ชื่อไม่มี `_mid` (`build_frozen.py`, `build_web.py`) |
| `2/2569-MID` | เปิดอยู่ ล็อกร่างแล้ว 23 ธ.ค. 2569 | ชื่อลงท้าย `_mid` |

ร่างที่ล็อกอยู่ที่ `_output/locked_mid.json` เก็บเวรรายใบพร้อม id และสแตคของทุกคน
สคริปต์สองตัวจะ **ฟ้องและหยุด** ถ้าสแตคขยับโดยไม่ได้ตั้งใจ คือ `apply_handovers_mid.py` กับ `build_web_mid.py`

---

## 2. โซ่ความเชื่อมโยง — ตารางผลกระทบรายไฟล์

อ่านแนวนอน: แก้ไฟล์ในคอลัมน์แรก ต้องรันคอลัมน์กลางตามลำดับ แล้วผลจะไปโผล่ที่คอลัมน์ขวา

### ก. ข้อมูลตั้งต้นที่คนตัดสิน (`_data/`)

| แก้ไฟล์นี้ | ต้องรัน | กระทบ |
|---|---|---|
| `room_moves_after_lock_2-2569.json` ย้ายห้องในช่วงเดิม | `apply_room_moves_mid.py --write` → `apply_handovers_mid.py` → ③ | ผังห้อง + ใบเวรที่ผูกกับห้องนั้น **ต้องรันคู่กันเสมอ** ถ้ารันแค่ตัวแรก `build_web_mid.py` จะฟ้องว่าผังกับใบเวรไม่ตรง |
| `extra_seats_2-2569.json` กลุ่มย้ายไปนั่งรวมห้องที่มีสอบอยู่แล้ว | `build_web_mid.py --optimized` → ③ | เฉพาะหน้าเว็บและเอกสาร ไม่แตะผังตั้งต้น ไม่แตะใบเวร ไม่แตะสแตค |
| `extra_duties_2-2569.json` เวรที่เพิ่มหลังล็อก | `apply_extra_duties_mid.py --write` → `apply_handovers_mid.py` → ③ → `freeze_mid.py --relock` | **สแตคขยับ +1 จริง** จึงต้องล็อกใหม่ ต่างจากใบยกเวรที่ไม่ขยับ |
| `guest_sections_2-2569.json` ตอนที่ขอใช้ห้องอย่างเดียว | `build_web_mid.py --optimized` → ③ | การ์ดห้อง ใบขอใช้สถานที่ ใบคำสั่ง (ถ้า `ourStaff`) |
| `room_blocks_2-2569.json` ห้องที่ใช้ไม่ได้เฉพาะรอบ | `build_web_mid.py --optimized` → ③ | ตัวตรวจจะฟ้องถ้ามีตอนไหนยังอยู่ในห้องที่ถูกกัน |
| `instructors_2-2569.json` ชื่อวิชา ผู้สอน จำนวนลงทะเบียน | `build_web_mid.py --optimized` → ③ | ชื่อวิชาและชื่ออาจารย์ทุกที่ |
| `people_titles.json` คำนำหน้า | `build_proctor_sheet_mid.py` · `build_eexam_sync_mid.py` | ใบเซ็นชื่อหน้าห้อง ชุดซิงก์กลับต้นทาง |
| `name_aliases.json` | `build_order_docx_mid.py` | ใบคำสั่ง |
| `rooms.csv` ที่นั่งสอบของห้อง | ถ้าเป็นรอบที่ล็อกแล้ว **อย่าแตะ** — ใช้ `room_blocks` หรือ `room_moves` แทน | ความจุห้องของทุกรอบ |

### ข. ไฟล์กลางใน `_output/`

| ไฟล์ | ใครเขียน | ใครอ่านต่อ |
|---|---|---|
| `opt_output_MID.json` ผังตั้งต้น | `apply_room_moves_mid.py` · `apply_extra_duties_mid.py` | `apply_handovers_mid.py` · `build_web_mid.py` · `build_schedule_xlsx_mid.py` |
| `opt_output_MID.final.json` + `final_duties_mid.json` ตารางจริงหลังแลก | `apply_handovers_mid.py` | `build_web_mid.py` · `build_order_docx_mid.py` |
| `handovers_mid.json` ใบยกเวร | แก้มือ (เฉพาะ `Status: ตกลงแล้ว` ถึงจะย้าย) | `apply_handovers_mid.py` |
| `web_data_mid.json` | `build_web_mid.py --optimized` | `inject_web_data_mid.py` · `build_proctor_sheet_mid.py` · `build_eexam_sync_mid.py` · `build_schedule_xlsx_mid.py` · `build_room_request_mid.py` |
| `_web_mid.html` หน้าเว็บ | `inject_web_data_mid.py` (เทมเพลตคือไฟล์เดียวกัน แก้ JS ในที่) | เผยแพร่เป็น artifact |
| `eexam_sync_mid.json` | `build_eexam_sync_mid.py` | นำกลับเข้า e-EXAM Data |
| `locked_mid.json` | `freeze_mid.py --relock` | ตัวตรวจสแตคของทุกสคริปต์ |

**⚠️ `.final.json` ถูกสร้างใหม่ทุกครั้งที่รัน `apply_handovers_mid.py`** ฉะนั้นการแก้ผังต้องลงที่ `opt_output_MID.json` เท่านั้น แก้ที่ `.final` แล้วหายแน่นอน

### ค. ③ = ชุดท้ายน้ำ รันหลังทุกครั้งที่ `web_data_mid.json` เปลี่ยน

```
python3 -I build_web_mid.py --optimized   # ผัง + ใบเวร → web_data_mid.json
python3 -I inject_web_data_mid.py         # ยัดข้อมูลลงหน้าเว็บ  ← ลืมบ่อยที่สุด
python3 -I build_eexam_sync_mid.py        # ชุดส่งกลับต้นทาง
python3 -I build_proctor_sheet_mid.py     # ใบเซ็นชื่อหน้าห้อง
python3 -I build_schedule_xlsx_mid.py     # ตารางสอบและเวร
python3 -I build_order_docx_mid.py        # ใบคำสั่ง
python3 -I build_claim_docx_mid.py        # ใบเบิก
python3 -I build_cash_docx_mid.py         # สรุปเงินสดรายวัน
python3 -I build_room_request_mid.py      # ใบขอใช้สถานที่
```

ใบเบิกกับสรุปเงินสด `exec` ครึ่งบนของ `build_order_docx_mid.py` มาใช้ จึงแปลงเวร → ห้องด้วยโค้ดชุดเดียวกันเป๊ะ ไม่ต้องรันใบคำสั่งก่อน แต่ถ้าแก้ตรรกะในใบคำสั่ง ทั้งสามใบเปลี่ยนตามทันที ส่วนไฟล์ `คำสั่ง...ปลายภาค1-2569_ฉบับจัดทำ.docx` ที่ทั้งสองอ่าน เป็นแค่เทมเพลตรูปแบบ ไม่ใช่ข้อมูล

**ห้ามรันพร้อมกัน** ทุกตัวข้างบนเขียนทับไฟล์กองเดียวกันตามลำดับ สองตัวรันพร้อมกันเมื่อไหร่ ผลลัพธ์พังเงียบ ๆ โดยไม่มี error ถ้าจะแยก subagent ให้แยกเฉพาะงานอ่านอย่างเดียว เช่น ไล่เทียบข้อมูล ตรวจเอกสาร สำรวจห้องว่าง

---

## 3. สองเลขของสแตค

ในเวรแต่ละใบ `email` = เจ้าของตามร่างที่ล็อก (คนที่นับสแตค) · `owner` = คนที่ทำเวรจริง
ใบยกเวรเปลี่ยนแค่ `owner` สแตคไม่ขยับ เวรที่เพิ่มหลังล็อกเท่านั้นที่ขยับสแตคจริง

---

## 4. กฎโควตาผู้คุมต่อห้อง — ตกลงกันไว้แล้ว อย่าคิดใหม่

```
ผู้เข้าสอบ ≤10 → 1 คน · ≤70 → 2 · ≤150 → 3 · มากกว่านั้น → 4
```

อาจารย์ประจำวิชาที่ยืนพื้นในห้องนั้นนับเป็น 1 คนในโควตา
ถ้าช่วงเวลานั้นมีห้องสอบห้องเดียวและยังขาดคน คนจ่ายข้อสอบมาช่วยคุม (`distHelp`)
อาจารย์ยืนพื้นได้ห้องเดียวต่อหนึ่งตอน ตอนที่แยกหลายห้อง ห้องที่เหลือใช้พนักงานเต็มโควตา

---

## 5. การเลือกคนมาทำเวร — ว่าง ไม่ได้แปลว่าไม่มีเวรวันนั้น

ต้องดู `unavail` และ `unavail_log` ใน `opt_input_MID.json` ด้วย
`apply_extra_duties_mid.py` ปฏิเสธชื่อที่ติดอยู่ในนั้น แต่ข้อเสนอที่คิดด้วยมือไม่มีใครกัน

---

## 6. ข้อจำกัดของเครื่องนี้

| เรื่อง | ต้องทำอย่างไร |
|---|---|
| `git` | sandbox เขียน `.git` ไม่ได้ ต้องผ่าน terminal panel แท็บ `c15` · คำสั่งต้องเป็น ASCII บรรทัดเดียว จึงเขียนเป็นไฟล์ `.sh` แล้วรัน `sh <path>` · ข้อความ commit ใช้ `git commit -F <file>` |
| `clasp` | รันใน terminal panel เท่านั้น (sandbox ออก `script.googleapis.com` ไม่ได้) · โครงงาน core ต้องใส่ `-u core` |
| `~/eexam-app/` | sandbox เขียนด้วย Bash/python ไม่ได้ ต้องใช้ Edit/Write tool |
| `python-docx` | ใช้ไม่ได้ (`lxml` พัง) ตัวสร้างเอกสารจึงเขียน XML เองผ่าน `ElementTree` + zip · `openpyxl` ใช้ได้ปกติ |
| `pdftoppm` | ไม่มี มีแต่ `pypdf` กับ `fitz` |
| เปิด port | sandbox ห้าม bind port ในเครื่อง |
| `clasp run` | ใช้ไม่ได้ (`appsscript.json` ไม่มี `executionApi`) ฟังก์ชันในแอพต้องให้ผู้ดูแลกดรันจากหน้า Apps Script เอง — รวมถึงการกดอนุมัติ OAuth |

---

## 7. ต้องถามก่อนลงมือ

- เผยแพร่หน้าเว็บรุ่นใหม่ (artifact สาธารณะ อาจารย์ทั้งคณะเห็น) — ทุกครั้งต้องส่ง `shared_live: "public"` และ `artifact_title: "เวรคุมสอบของฉัน 2/2569"`
- ส่งเมลถึงอาจารย์หรือเจ้าหน้าที่
- เขียนกลับเข้า e-EXAM Data — **ห้ามทับแถวของสำนักทะเบียน**
- ล็อกรอบใหม่ (`freeze_mid.py --relock`)
- อะไรก็ตามที่ทำให้สแตคของคนขยับ

สิ่งที่สคริปต์ตัดสินเองไม่ได้ ต้องให้ผู้ดูแลตัดสิน: จะเกลี่ยคนออกจากห้องไหน ใครมาแทนเวรที่ว่าง และวันเวลาที่ชีตต้นทางกับแผนของเราไม่ตรงกัน — รายงานไว้เฉย ๆ อย่าแก้ให้เอง
