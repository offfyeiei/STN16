# STN16 พยากรณ์ราคารายสัปดาห์

เว็บแสดงค่าพยากรณ์ราคาปิดรายสัปดาห์ของ **ทองคำ**, **S&P 500** และ **บิตคอยน์** จากตัวแบบในโครงงานพิเศษกลุ่ม STN16
สาขาวิชาคณิตศาสตร์และสถิติ คณะวิทยาศาสตร์และเทคโนโลยี มหาวิทยาลัยธรรมศาสตร์

> ค่าพยากรณ์มาจากงานวิจัยเพื่อการศึกษา ไม่ใช่คำแนะนำการลงทุน

## การทำงาน

| งาน | เวลา | ทำอะไร |
|---|---|---|
| `.github/workflows/weekly.yml` | ทุกวันอาทิตย์ 08:00 น. | ดึงราคาปิดรายสัปดาห์ 10 ตัวแปรจาก Yahoo Finance, ฝึก 16 ตัวแบบ × 3 สินทรัพย์ (R), บันทึก `site/data/forecasts.json` และ `history.json` |
| `.github/workflows/deploy.yml` | ทุก 30 นาที | ดึงราคาล่าสุด แล้วเผยแพร่โฟลเดอร์ `site/` ไปที่ branch `gh-pages` (GitHub Pages) |

ครั้งแรกที่รัน `weekly.yml` ระบบจะพยากรณ์ย้อนหลังทุกสัปดาห์ตั้งแต่ 4 ม.ค. 2569 (ใช้ข้อมูลถึงสัปดาห์ก่อนหน้าเท่านั้น) เพื่อสร้างหน้าผลย้อนหลัง

## ไฟล์

- `R/stn16.R` ตัวแบบ: ARIMAX, Random Forest, XGBoost และตัวแบบผสมผสาน 5 รูปแบบ ทั้งแบบ All และ FS (เหมือนสคริปต์ *_fixed.R ในเล่ม)
- `R/run_weekly.R` พยากรณ์ทุกสัปดาห์ที่ยังไม่มีผล แล้วเขียน JSON
- `scripts/fetch_data.py` ดึงราคาจาก Yahoo Finance (ข้อมูลดิบไม่ถูกเก็บใน repo)
- `tests/reproduce_thesis.R` ตรวจว่าโค้ดให้ MAPE ตรงกับเล่มเมื่อใช้ ProjectDATA.csv
- `site/` หน้าเว็บ (HTML/CSS/JS ล้วน)

## รันเองในเครื่อง

```bash
pip install yfinance pandas
python scripts/fetch_data.py weekly
Rscript R/run_weekly.R data/weekly.csv
python -m http.server -d site 8000   # เปิด http://localhost:8000
```
