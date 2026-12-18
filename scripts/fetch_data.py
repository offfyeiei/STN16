"""ดึงราคาจาก Yahoo Finance

  python scripts/fetch_data.py weekly   -> data/weekly.csv  (ราคาปิดรายสัปดาห์ 10 ตัวแปร สำหรับ R)
  python scripts/fetch_data.py live     -> site/data/live.json (ราคาล่าสุดของ 3 สินทรัพย์)

สัปดาห์นับแบบเดียวกับ investing.com: เริ่มวันอาทิตย์ ราคาปิด = ราคาปิดวันสุดท้ายที่มีการซื้อขายในสัปดาห์
(หุ้น/ทองคำ = วันศุกร์, บิตคอยน์ = วันเสาร์) แถวสัปดาห์ที่ยังไม่จบจะไม่ถูกบันทึก
ข้อมูลดิบไม่ถูกเก็บใน repo (data/ อยู่ใน .gitignore)
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
TICKERS = {
    "SP500": "^GSPC",
    "DowJones": "^DJI",
    "VIX": "^VIX",
    "US10Y": "^TNX",
    "WTI": "CL=F",
    "USDollar": "DX-Y.NYB",
    "GOLD": "GC=F",
    "Nasdaq100": "^NDX",
    "BTC": "BTC-USD",
    "NasdaqComp": "^IXIC",
}
LIVE = ["GOLD", "SP500", "BTC"]


def download(tickers, **kw):
    for attempt in range(3):
        data = yf.download(list(tickers), auto_adjust=False, progress=False, threads=False, **kw)
        if not data.empty:
            return data
    raise SystemExit("Yahoo Finance returned no data")


def daily_close(symbol):
    """ราคาปิดรายวันของหลักทรัพย์เดียว โดยใช้วันที่ตามเขตเวลาของตลาดนั้นเอง
    (ดึงทีละตัว: ถ้าดึงรวมกัน yfinance จะแปลงเวลาของบิตคอยน์ (UTC) เป็นเวลานิวยอร์ก วันที่จะเลื่อนไป 1 วัน)"""
    for attempt in range(3):
        h = yf.Ticker(symbol).history(start="2015-12-01", interval="1d", auto_adjust=False)
        if not h.empty:
            break
    else:
        raise SystemExit(f"Yahoo Finance returned no data for {symbol}")
    s = h["Close"]
    s.index = pd.DatetimeIndex(s.index).tz_localize(None).normalize()
    return s[~s.index.duplicated(keep="last")]


def weekly():
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    close = pd.DataFrame({k: daily_close(v) for k, v in TICKERS.items()}).sort_index()
    close = close[close.index < today]      # ตัดแท่งของวันนี้ที่ยังไม่ปิด
    close = close.where(close > 0)          # กันราคาติดลบ/ศูนย์ (เช่น WTI เม.ย. 2563)
    week = close.index - pd.to_timedelta((close.index.weekday + 1) % 7, unit="D")
    wk = close.groupby(week).last()          # ค่าสุดท้ายที่ไม่ว่างของแต่ละตัวแปรในสัปดาห์ (อาทิตย์-เสาร์)
    wk.index.name = "Date"
    wk = wk[wk.index + pd.Timedelta(days=7) <= today]   # เฉพาะสัปดาห์ที่จบแล้ว
    wk = wk[wk.index >= "2016-01-03"][list(TICKERS)].ffill()
    if wk.isna().any().any():
        raise SystemExit("missing values:\n" + str(wk[wk.isna().any(axis=1)]))
    out = ROOT / "data" / "weekly.csv"
    out.parent.mkdir(exist_ok=True)
    wk.round(6).to_csv(out, date_format="%Y-%m-%d")
    print(f"weekly.csv: {len(wk)} weeks, {wk.index[0].date()} .. {wk.index[-1].date()}")
    print(wk[["GOLD", "SP500", "BTC"]].tail(3).round(2).to_string())


def live():
    syms = [TICKERS[a] for a in LIVE]
    data = download(syms, period="5d", interval="15m", prepost=False)
    daily = download(syms, period="10d", interval="1d")
    now = datetime.now(timezone.utc)
    out = {"updated": now.isoformat(timespec="seconds"), "assets": {}}
    for a in LIVE:
        s = data["Close"][TICKERS[a]].dropna()
        d = daily["Close"][TICKERS[a]].dropna()
        if s.empty:
            continue
        t = s.index[-1]
        t = t.tz_convert("UTC") if t.tzinfo else t.tz_localize("UTC")
        prev = float(d.iloc[-2]) if len(d) >= 2 else None
        out["assets"][a] = {
            "price": round(float(s.iloc[-1]), 4),
            "time": t.isoformat(timespec="minutes"),
            "prev_close": round(prev, 4) if prev else None,
        }
    path = ROOT / "site" / "data" / "live.json"
    path.write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    {"weekly": weekly, "live": live}[sys.argv[1]]()
