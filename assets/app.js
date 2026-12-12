/* STN16 weekly forecast site — reads data/*.json written by the R pipeline */
(() => {
  "use strict";
  const $app = document.getElementById("app");
  const ASSETS = ["GOLD", "SP500", "BTC"];
  const MODES = ["All", "FS"];
  const S = { thesis: null, fc: null, hist: null, live: null, btcLive: null, charts: [] };

  // ---------- helpers ----------
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (n, d = 2) => n == null || !isFinite(n) ? "–" :
    Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (n, d = 2) => n == null || !isFinite(n) ? "–" : (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(d) + "%";
  const cls = n => n > 0 ? "up" : n < 0 ? "down" : "";
  const arrow = n => n > 0 ? "▲" : n < 0 ? "▼" : "■";
  const D = iso => new Date(iso + "T00:00:00Z");
  const thDay = (d, opt) => d.toLocaleDateString("th-TH", Object.assign({ timeZone: "UTC" }, opt));
  const dateTH = iso => thDay(D(iso), { day: "numeric", month: "short", year: "numeric" });
  const addDays = (iso, k) => { const d = D(iso); d.setUTCDate(d.getUTCDate() + k); return d; };
  // สัปดาห์เริ่มวันอาทิตย์ (แบบเดียวกับข้อมูล) ปิดวันศุกร์ ส่วนบิตคอยน์ปิดวันเสาร์
  function weekLabel(sundayIso, asset) {
    const a = D(sundayIso), b = addDays(sundayIso, asset === "BTC" ? 6 : 5);
    const sameMonth = a.getUTCMonth() === b.getUTCMonth();
    const left = sameMonth ? thDay(a, { day: "numeric" }) : thDay(a, { day: "numeric", month: "short" });
    return `${left}–${thDay(b, { day: "numeric", month: "short", year: "numeric" })}`;
  }
  const timeTH = iso => new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }) + " น.";
  const dec = a => S.thesis.assets[a].decimals;
  const modelName = m => S.thesis.models[m];
  const varName = f => {
    const lag = f.match(/^LogRet_Lag(\d)_/); if (lag) return `ตัวเองย้อนหลัง ${lag[1]} สัปดาห์`;
    if (f.startsWith("MA4_")) return "ค่าเฉลี่ย 4 สัปดาห์ของตัวเอง";
    const v = f.replace("LogRet_", ""); return S.thesis.variables[v] || v;
  };

  async function getJSON(path, optional) {
    try {
      const r = await fetch(path + "?v=" + Date.now(), { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (e) { if (optional) return null; throw e; }
  }

  const recsOf = a => (S.fc ? S.fc.records : []).filter(r => r.asset === a).sort((x, y) => x.origin < y.origin ? -1 : 1);
  const current = a => { const r = recsOf(a); return r[r.length - 1]; };
  const best = a => S.thesis.assets[a].best;
  const predOf = (rec, mode, model) => rec[mode].pred[model];
  const bestPred = rec => { const b = best(rec.asset); return predOf(rec, b.mode, b.model); };
  const bestMape = a => { const b = best(a); return S.thesis.test_mape[a][b.mode][b.model]; };

  function livePrice(a) {
    if (a === "BTC" && S.btcLive) return S.btcLive;
    const l = S.live && S.live.assets && S.live.assets[a];
    if (l) return { price: l.price, time: l.time, prev: l.prev_close };
    const rec = current(a);
    return rec ? { price: rec.origin_close, time: null, prev: null, weekly: true } : null;
  }

  // ---------- page: this week ----------
  function gauge(a, rec, live) {
    const f = bestPred(rec), m = bestMape(a) / 100;
    const lo = f * (1 - m), hi = f * (1 + m), prev = rec.origin_close, now = live ? live.price : prev;
    let min = Math.min(lo, prev, now), max = Math.max(hi, prev, now);
    const pad = (max - min) * 0.12; min -= pad; max += pad;
    const x = v => ((v - min) / (max - min) * 100).toFixed(2) + "%";
    return `<div class="gauge" aria-hidden="true">
      <div class="track"></div>
      <div class="bandbar" style="left:${x(lo)};width:calc(${x(hi)} - ${x(lo)})"></div>
      <div class="mk prev" style="left:${x(prev)};top:16px"><i></i></div>
      <div class="mk fcst" style="left:${x(f)}"><i></i></div>
      <div class="mk live" data-live="${a}" style="left:${x(now)}"><span class="num">${fmt(now, dec(a))}</span><i></i></div>
    </div>`;
  }

  function pageHome() {
    const any = ASSETS.map(current).find(Boolean);
    if (!any) { $app.innerHTML = `<p>ยังไม่มีผลพยากรณ์ ระบบจะคำนวณครั้งแรกหลังตลาดปิดสัปดาห์นี้</p>`; return; }
    const rows = ASSETS.map(a => {
      const rec = current(a); if (!rec) return "";
      const live = livePrice(a), f = bestPred(rec), chg = (f / rec.origin_close - 1) * 100;
      const dayChg = live && live.prev ? (live.price / live.prev - 1) * 100 : null;
      const gap = live ? (live.price / f - 1) * 100 : null;
      const b = best(a);
      return `<a class="row" href="#/a/${a}" aria-label="${esc(S.thesis.assets[a].name)}: ดูรายละเอียด">
        <div>
          <div class="name">${esc(S.thesis.assets[a].name)}</div>
          <div class="price num" data-price="${a}">${fmt(live.price, dec(a))}</div>
          <div class="when" data-when="${a}">${live.weekly ? "ราคาปิดสัปดาห์ล่าสุด" : (dayChg != null ? `<span class="${cls(dayChg)}">${pct(dayChg)}</span> วันนี้ · ` : "") + "อัปเดต " + timeTH(live.time)}</div>
        </div>
        ${gauge(a, rec, live)}
        <div class="fc">
          <div class="lbl">ค่าพยากรณ์ราคาปิด ${weekLabel(rec.target_week, a)}</div>
          <div class="val num">${fmt(f, dec(a))}</div>
          <div class="chg ${cls(chg)}">${arrow(chg)} ${pct(chg)} จากสัปดาห์ก่อน</div>
          <div class="band">${modelName(b.model)}${b.mode === "FS" ? " (FS)" : ""} คลาดเคลื่อนปกติ ±${bestMape(a).toFixed(2)}%</div>
          ${gap != null && !live.weekly ? `<div class="band" data-gap="${a}">ราคาตอนนี้ ${gap >= 0 ? "สูงกว่า" : "ต่ำกว่า"}ค่าพยากรณ์ ${Math.abs(gap).toFixed(2)}%</div>` : ""}
        </div>
      </a>`;
    }).join("");
    const done = ASSETS.map(current).filter(r => r && r.actual != null).length;
    $app.innerHTML = `
      <div class="lede">
        <div>
          <h1>ราคาปิดสัปดาห์นี้ ตัวแบบคาดว่าจะอยู่ตรงไหน</h1>
          <p>ค่าพยากรณ์คำนวณใหม่ทุกสัปดาห์หลังตลาดปิด จากราคาและปัจจัยมหภาค 10 ตัวแปร ด้วยตัวแบบที่แม่นยำที่สุดของแต่ละสินทรัพย์ในงานวิจัย ส่วนราคาล่าสุดอัปเดตระหว่างสัปดาห์</p>
        </div>
      </div>
      <div class="board">${rows}</div>
      <div class="legend" aria-hidden="true">
        <span><i class="l-prev"></i>ราคาปิดสัปดาห์ก่อน</span>
        <span><i class="l-band"></i>ช่วงความคลาดเคลื่อนปกติ (±MAPE ในงานวิจัย)</span>
        <span><i class="l-fc"></i>ค่าพยากรณ์</span>
        <span><i class="l-live"></i>ราคาล่าสุด</span>
      </div>
      ${done ? `<p class="note">สัปดาห์นี้จบแล้ว ค่าพยากรณ์ของสัปดาห์ใหม่จะขึ้นหลังระบบคำนวณเสร็จในเช้าวันอาทิตย์</p>` : ""}
      <p class="note"><b>อ่านอย่างไร:</b> ราคาจริงตกอยู่ในช่วงแถบสีทองได้บ่อย แต่ไม่ทุกสัปดาห์ ในชุดทดสอบ 104 สัปดาห์ของงานวิจัย ความคลาดเคลื่อนเฉลี่ยอยู่ที่ประมาณ 1.5–4.4% ขึ้นกับสินทรัพย์
        ดูว่าตัวแบบทำได้แค่ไหนในการใช้จริงได้ที่ <a href="#/track">ผลย้อนหลัง</a></p>`;
  }

  // ---------- page: asset detail ----------
  function pageAsset(a) {
    const rec = current(a);
    if (!S.thesis.assets[a] || !rec) { location.hash = "#/"; return; }
    const live = livePrice(a), b = best(a);
    const rows = Object.keys(S.thesis.models).map(m => {
      const cells = MODES.map(mode => {
        const p = predOf(rec, mode, m), c = (p / rec.origin_close - 1) * 100;
        return `<td class="num">${fmt(p, dec(a))}</td><td class="num ${cls(c)}">${pct(c)}</td>`;
      }).join("");
      const tm = S.thesis.test_mape[a];
      const isBest = m === b.model;
      return `<tr class="${isBest ? "best" : ""}"><td>${modelName(m)}</td>${cells}<td class="num muted">${tm.All[m].toFixed(2)} / ${tm.FS[m].toFixed(2)}</td></tr>`;
    }).join("");
    const fs = rec.FS.selected || {};
    const fsBlock = ["ARIMAX", "RF", "XGB"].map(k => `<div class="fsblock"><h3>${modelName(k)}${k === "ARIMAX" && fs.ARIMAX_top3 ? " <span class='small'>(ไม่มีตัวแปรผ่าน |t| &gt; 1.96 จึงใช้ 3 อันดับแรก)</span>" : ""}</h3>
      <div class="chips">${(fs[k] || []).map(f => `<span>${esc(varName(f))}</span>`).join("")}</div></div>`).join("");
    $app.innerHTML = `
      <a class="back" href="#/">กลับไปหน้าสัปดาห์นี้</a>
      <div class="head">
        <div><h1>${esc(S.thesis.assets[a].name)}</h1><div class="small">${esc(S.thesis.assets[a].source)} · หน่วย ${esc(S.thesis.assets[a].unit)}</div></div>
        <div style="text-align:right"><div class="price num" data-price="${a}">${fmt(live.price, dec(a))}</div>
          <div class="small" data-when="${a}">${live.weekly ? "ราคาปิดสัปดาห์ล่าสุด" : "อัปเดต " + timeTH(live.time)}</div></div>
      </div>
      <section style="margin-top:0">
        <div class="chart-head"><h2>ราคาปิดรายสัปดาห์และค่าพยากรณ์</h2>
          <div class="seg" role="group" aria-label="ช่วงเวลา">${[["3M", "3 เดือน"], ["1Y", "1 ปี"], ["5Y", "5 ปี"], ["ALL", "ทั้งหมด"]].map(([k, t]) => `<button type="button" data-range="${k}" aria-pressed="${k === "1Y"}">${t}</button>`).join("")}</div>
        </div>
        <div class="chart-box"><canvas id="hist" aria-label="กราฟราคาปิดรายสัปดาห์ของ${esc(S.thesis.assets[a].name)}เทียบค่าพยากรณ์"></canvas></div>
        <p class="small">จุดสีทอง = ค่าพยากรณ์ของ ${modelName(b.model)}${b.mode === "FS" ? " (คัดเลือกตัวแปร)" : ""} ที่ทำไว้ล่วงหน้าแต่ละสัปดาห์ แถบสุดท้าย = ช่วงความคลาดเคลื่อนปกติของสัปดาห์นี้</p>
      </section>
      <section>
        <h2>ค่าพยากรณ์ราคาปิด ${weekLabel(rec.target_week, a)} ทั้ง 16 ตัวแบบ</h2>
        <p class="small">เทียบกับราคาปิดสัปดาห์ก่อน ${fmt(rec.origin_close, dec(a))} · All = ใช้ตัวแปรทั้งหมด · FS = คัดเลือกตัวแปร</p>
        <div class="tscroll"><table>
          <thead><tr><th>ตัวแบบ</th><th>All</th><th></th><th>FS</th><th></th><th>MAPE งานวิจัย (%)<br>All / FS</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
      </section>
      <section>
        <h2>ตัวแปรที่ได้รับการคัดเลือกสัปดาห์นี้ (FS)</h2>
        <p class="small">คัดเลือกใหม่ทุกสัปดาห์จากข้อมูลทั้งหมดถึงสัปดาห์ล่าสุด</p>
        ${fsBlock}
      </section>`;
    drawHistory(a, "1Y");
    $app.querySelectorAll("[data-range]").forEach(btn => btn.addEventListener("click", () => {
      $app.querySelectorAll("[data-range]").forEach(x => x.setAttribute("aria-pressed", x === btn));
      drawHistory(a, btn.dataset.range);
    }));
  }

  function drawHistory(a, range) {
    S.charts.forEach(c => c.destroy()); S.charts = [];
    if (!window.Chart) return;
    const series = S.hist.series[a];
    const weeks = { "3M": 13, "1Y": 52, "5Y": 260, "ALL": series.length }[range];
    const part = series.slice(-weeks);
    const recs = recsOf(a), rec = current(a);
    const labels = part.map(p => p[0]);
    if (!labels.includes(rec.target_week)) labels.push(rec.target_week);
    const idx = Object.fromEntries(labels.map((l, i) => [l, i]));
    const close = labels.map(l => { const p = part.find(q => q[0] === l); return p ? p[1] : null; });
    const fpts = labels.map(l => { const r = recs.find(q => q.target_week === l); return r ? bestPred(r) : null; });
    const m = bestMape(a) / 100, f = bestPred(rec);
    const band = labels.map(l => l === rec.target_week ? [f * (1 - m), f * (1 + m)] : null);
    const col = getComputedStyle(document.documentElement);
    const ink = col.getPropertyValue("--ink").trim(), gold = col.getPropertyValue("--gold").trim();
    const c = new Chart(document.getElementById("hist"), {
      data: {
        labels,
        datasets: [
          { type: "bar", label: "ช่วงปกติ", data: band, backgroundColor: "rgba(176,138,62,.22)", barPercentage: 1, categoryPercentage: weeks <= 13 ? .5 : 1, order: 3 },
          { type: "line", label: "ราคาปิด", data: close, borderColor: ink, borderWidth: 2, pointRadius: 0, tension: 0, spanGaps: false, order: 2 },
          { type: "line", label: "ค่าพยากรณ์", data: fpts, showLine: false, pointRadius: weeks > 260 ? 2 : 3.5, pointBackgroundColor: gold, pointBorderColor: gold, order: 1 },
        ],
      },
      options: {
        maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: it => dateTH(it[0].label),
              label: it => it.raw == null ? null : Array.isArray(it.raw) ? `ช่วงปกติ ${fmt(it.raw[0], dec(a))} – ${fmt(it.raw[1], dec(a))}` : `${it.dataset.label} ${fmt(it.raw, dec(a))}`,
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 7, maxRotation: 0, callback: (v, i) => thDay(D(labels[i]), weeks > 60 ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" }) } },
          y: { beginAtZero: false, grace: "4%", grid: { color: "#EDF1EF" }, ticks: { callback: v => fmt(v, 0) } },
        },
        font: { family: "IBM Plex Sans Thai" },
      },
    });
    S.charts.push(c);
  }

  // ---------- page: track record ----------
  function stats(recs, mode, model) {
    const done = recs.filter(r => r.actual != null);
    if (!done.length) return { n: 0 };
    let ape = 0, hit = 0;
    done.forEach(r => {
      const p = predOf(r, mode, model);
      ape += Math.abs((r.actual - p) / r.actual) * 100;
      if (Math.sign(p - r.origin_close) === Math.sign(r.actual - r.origin_close)) hit++;
    });
    return { n: done.length, mape: ape / done.length, hit: hit / done.length * 100 };
  }

  function pageTrack(a) {
    a = ASSETS.includes(a) ? a : "GOLD";
    const recs = recsOf(a), b = best(a), st = stats(recs, b.mode, b.model);
    const done = recs.filter(r => r.actual != null).reverse();
    const all = [];
    MODES.forEach(mode => Object.keys(S.thesis.models).forEach(m => all.push({ mode, m, s: stats(recs, mode, m) })));
    all.sort((x, y) => (x.s.mape ?? 99) - (y.s.mape ?? 99));
    const first = done.length ? done[done.length - 1].target_week : null;
    $app.innerHTML = `
      <div class="lede"><div>
        <h1>ตัวแบบทำได้แค่ไหนในการใช้จริง</h1>
        <p>ทุกสัปดาห์ระบบพยากรณ์ล่วงหน้าโดยใช้ข้อมูลถึงสัปดาห์ก่อนหน้าเท่านั้น แล้วเทียบกับราคาจริงเมื่อสัปดาห์นั้นจบ ตัวเลขในหน้านี้จึงเป็นผลนอกตัวอย่าง${first ? ` ตั้งแต่สัปดาห์ ${weekLabel(first, a)}` : ""}</p>
      </div></div>
      <div class="seg tabs" role="group" aria-label="สินทรัพย์">${ASSETS.map(x => `<button type="button" data-asset="${x}" aria-pressed="${x === a}">${esc(S.thesis.assets[x].name)}</button>`).join("")}</div>
      ${st.n ? `
      <div class="stats">
        <div><b class="num">${st.mape.toFixed(2)}%</b><span>MAPE ของ${modelName(b.model)}${b.mode === "FS" ? " (FS)" : ""} · งานวิจัย ${bestMape(a).toFixed(2)}%</span></div>
        <div><b class="num">${st.hit.toFixed(0)}%</b><span>ทายทิศทางถูกต้อง</span></div>
        <div><b class="num">${st.n}</b><span>สัปดาห์ที่ใช้คำนวณ</span></div>
      </div>
      <p class="small">ทายทิศทางถูกต้อง = ค่าพยากรณ์และราคาจริงอยู่ฝั่งเดียวกันเมื่อเทียบกับราคาปิดสัปดาห์ก่อน</p>
      <div class="grid2">
        <section><h2>รายสัปดาห์</h2><div class="tscroll"><table>
          <thead><tr><th>สัปดาห์</th><th>ราคาจริง</th><th>ค่าพยากรณ์</th><th>คลาดเคลื่อน</th><th>ทิศทาง</th></tr></thead>
          <tbody>${done.map((r, i) => {
            const p = bestPred(r), e = (p / r.actual - 1) * 100;
            const ok = Math.sign(p - r.origin_close) === Math.sign(r.actual - r.origin_close);
            return `<tr${i >= 20 ? ' class="more" hidden' : ""}><td>${weekLabel(r.target_week, a)}</td><td class="num">${fmt(r.actual, dec(a))}</td><td class="num">${fmt(p, dec(a))}</td><td class="num">${pct(e)}</td><td class="${ok ? "ok" : "bad"}">${ok ? "ถูกต้อง" : "ผิดพลาด"}</td></tr>`;
          }).join("")}</tbody></table></div>
          ${done.length > 20 ? `<p><button type="button" class="linkbtn" id="showall">แสดงทั้ง ${done.length} สัปดาห์</button></p>` : ""}</section>
        <section><h2>ทั้ง 16 ตัวแบบ</h2><div class="tscroll"><table>
          <thead><tr><th>ตัวแบบ</th><th>MAPE จริง</th><th>ทิศทางถูก</th><th>MAPE งานวิจัย</th></tr></thead>
          <tbody>${all.map(x => `<tr class="${x.mode === b.mode && x.m === b.model ? "best" : ""}"><td>${modelName(x.m)} <span class="small">${x.mode}</span></td><td class="num">${x.s.mape.toFixed(2)}%</td><td class="num">${x.s.hit.toFixed(0)}%</td><td class="num muted">${S.thesis.test_mape[a][x.mode][x.m].toFixed(2)}%</td></tr>`).join("")}</tbody></table></div>
          <p class="small">เรียงจาก MAPE จริงน้อยไปมาก จำนวนสัปดาห์ยังน้อย อันดับจึงสลับกันได้ง่าย</p></section>
      </div>` : `<p>ยังไม่มีสัปดาห์ที่จบแล้วให้เทียบ</p>`}`;
    const sa = document.getElementById("showall");
    if (sa) sa.addEventListener("click", () => { $app.querySelectorAll("tr.more").forEach(t => t.hidden = false); sa.remove(); });
    $app.querySelectorAll("[data-asset]").forEach(btn => btn.addEventListener("click", () => { location.hash = "#/track/" + btn.dataset.asset; }));
  }

  // ---------- page: method ----------
  function pageMethod() {
    $app.innerHTML = `<div class="prose">
      <h1>วิธีการ</h1>
      <p>เว็บนี้นำตัวแบบจากโครงงานพิเศษ "การประเมินประสิทธิภาพการพยากรณ์สินทรัพย์และดัชนีการลงทุนด้วยตัวแบบเชิงสถิติและการเรียนรู้ของเครื่องผ่านปัจจัยมหภาค" มาคำนวณให้ใช้ได้ทุกสัปดาห์</p>
      <h2>ข้อมูล</h2>
      <p>ราคาปิดรายสัปดาห์ตั้งแต่ ม.ค. 2559 ของ 10 ตัวแปร ได้แก่ ทองคำ S&amp;P 500 บิตคอยน์ Dow Jones Nasdaq 100 Nasdaq Composite VIX อัตราผลตอบแทนพันธบัตรสหรัฐฯ 10 ปี น้ำมันดิบ WTI และดัชนีค่าเงินดอลลาร์ ดึงจาก Yahoo Finance
        (ในงานวิจัยใช้ข้อมูลจาก investing.com ตัวเลขจึงต่างกันเล็กน้อย) สัปดาห์เริ่มวันอาทิตย์ ราคาปิดคือราคาปิดวันสุดท้ายของสัปดาห์</p>
      <h2>ขั้นตอนทุกสัปดาห์</h2>
      <ol>
        <li>แปลงราคาเป็นอัตราผลตอบแทนเชิงลอการิทึม แล้วสร้างตัวแปรต้น 14 ตัว: ผลตอบแทนของตัวเองย้อนหลัง 1–4 สัปดาห์ ค่าเฉลี่ย 4 สัปดาห์ และผลตอบแทนสัปดาห์ก่อนของอีก 9 ตัวแปร</li>
        <li>ฝึกตัวแบบเดี่ยว ARIMAX, Random Forest และ XGBoost ด้วยข้อมูลทั้งหมดถึงสัปดาห์ล่าสุด ทั้งแบบใช้ตัวแปรทั้งหมด (All) และแบบคัดเลือกตัวแปร (FS: ARIMAX ใช้ |t| &gt; 1.96, Random Forest และ XGBoost ใช้ 7 อันดับแรก)</li>
        <li>รวมผลด้วยตัวแบบผสมผสาน 5 รูปแบบ ได้แก่ Simple Average, Dynamic Adaptive, Median, Optimal Weights และ Stacking โดยหาน้ำหนักจากชุดตรวจสอบ คือ 20% ท้ายของข้อมูลฝึก</li>
        <li>พยากรณ์ผลตอบแทนสัปดาห์ถัดไป แล้วแปลงกลับเป็นราคา: ราคาพยากรณ์ = ราคาปิดสัปดาห์ก่อน × e<sup>ผลตอบแทนที่พยากรณ์</sup></li>
      </ol>
      <h2>ตัวแบบหลักบนหน้าแรก</h2>
      <p>ใช้ตัวแบบที่มี MAPE ต่ำที่สุดในชุดทดสอบ 104 สัปดาห์ของงานวิจัย ได้แก่ ทองคำ Random Forest (1.79%), S&amp;P 500 Random Forest (1.52%) และบิตคอยน์ Stacking แบบคัดเลือกตัวแปร (4.35%)
        ค่าพยากรณ์ทั้ง 16 ตัวแบบดูได้ในหน้ารายละเอียดของแต่ละสินทรัพย์</p>
      <h2>ข้อจำกัด</h2>
      <ul>
        <li>ตัวแบบใช้ข้อมูลรายสัปดาห์ จึงพยากรณ์ได้เฉพาะราคาปิดสัปดาห์ ไม่เหมาะกับการซื้อขายระยะสั้นระหว่างวัน</li>
        <li>ปัจจัยที่ไม่ได้อยู่ในข้อมูล เช่น ข่าว นโยบาย หรือเหตุการณ์ทางภูมิรัฐศาสตร์ ทำให้ราคาเคลื่อนไหวต่างจากค่าพยากรณ์ได้มาก</li>
        <li>ตัวแบบยังไม่ได้เทียบกับ Random Walk และยังไม่ได้ทดสอบนัยสำคัญของความแตกต่างระหว่างตัวแบบ</li>
      </ul>
      <h2>คำเตือน</h2>
      <p>ค่าพยากรณ์ในเว็บนี้มาจากงานวิจัยเพื่อการศึกษา ไม่ใช่คำแนะนำการลงทุน และไม่ได้รับประกันผลตอบแทน ผู้จัดทำไม่รับผิดชอบต่อความเสียหายจากการนำข้อมูลไปใช้</p>
    </div>`;
  }

  // ---------- live price refresh ----------
  function paintLive() {
    ASSETS.forEach(a => {
      const l = livePrice(a); if (!l || l.weekly) return;
      document.querySelectorAll(`[data-price="${a}"]`).forEach(el => el.textContent = fmt(l.price, dec(a)));
      document.querySelectorAll(`[data-when="${a}"]`).forEach(el => {
        const dc = l.prev ? (l.price / l.prev - 1) * 100 : null;
        el.innerHTML = (dc != null && el.closest(".row") ? `<span class="${cls(dc)}">${pct(dc)}</span> วันนี้ · ` : "") + "อัปเดต " + timeTH(l.time);
      });
      const rec = current(a);
      document.querySelectorAll(`[data-gap="${a}"]`).forEach(el => {
        const g = (l.price / bestPred(rec) - 1) * 100;
        el.textContent = `ราคาตอนนี้ ${g >= 0 ? "สูงกว่า" : "ต่ำกว่า"}ค่าพยากรณ์ ${Math.abs(g).toFixed(2)}%`;
      });
    });
  }
  async function pollBTC() {
    try {
      const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true");
      const j = (await r.json()).bitcoin;
      S.btcLive = { price: j.usd, time: new Date(j.last_updated_at * 1000).toISOString(), prev: j.usd / (1 + j.usd_24h_change / 100) };
      paintLive();
      if ((location.hash || "#/") === "#/") route();
    } catch (e) { /* ใช้ราคาจาก live.json ต่อ */ }
  }

  // ---------- router ----------
  function route() {
    const [, page, arg] = (location.hash || "#/").split("/");
    S.charts.forEach(c => c.destroy()); S.charts = [];
    document.querySelectorAll("nav a").forEach(n => n.removeAttribute("aria-current"));
    const nav = page === "track" ? "track" : page === "method" ? "method" : page === "a" ? null : "home";
    if (nav) document.querySelector(`nav a[data-nav="${nav}"]`).setAttribute("aria-current", "page");
    if (page === "a") pageAsset(arg);
    else if (page === "track") pageTrack(arg);
    else if (page === "method") pageMethod();
    else pageHome();
  }

  async function init() {
    try {
      [S.thesis, S.fc, S.hist, S.live] = await Promise.all([
        getJSON("data/thesis.json"), getJSON("data/forecasts.json", true), getJSON("data/history.json", true), getJSON("data/live.json", true)]);
    } catch (e) {
      $app.innerHTML = `<p>โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชหน้านี้อีกครั้ง</p>`; return;
    }
    window.addEventListener("hashchange", () => { route(); $app.focus({ preventScroll: true }); window.scrollTo(0, 0); });
    route();
    pollBTC(); setInterval(pollBTC, 60000);
    setInterval(async () => { const l = await getJSON("data/live.json", true); if (l) { S.live = l; paintLive(); } }, 5 * 60000);
  }
  init();
})();
