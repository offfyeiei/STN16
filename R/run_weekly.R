# =============================================================================
# งานรายสัปดาห์: พยากรณ์ทุกสัปดาห์ที่ยังไม่มีผล (ตั้งแต่ 28 ธ.ค. 2568) แล้วเขียน JSON ให้หน้าเว็บ
#   Rscript R/run_weekly.R [data/weekly.csv] [max_new]
# =============================================================================
args <- commandArgs(trailingOnly = TRUE)
here <- dirname(sub("--file=", "", grep("--file=", commandArgs(), value = TRUE)))
source(file.path(here, "stn16.R"))
suppressPackageStartupMessages(library(jsonlite))

data_file <- if (length(args) >= 1) args[1] else "data/weekly.csv"
max_new   <- if (length(args) >= 2) as.integer(args[2]) else 1000L
site      <- file.path(here, "..", "site", "data")
START     <- as.Date("2025-12-28")   # สัปดาห์สุดท้ายของข้อมูลในเล่ม -> พยากรณ์ 4 ม.ค. 2569 เป็นต้นไป

df <- read.csv(data_file, stringsAsFactors = FALSE)
df$Date <- as.Date(df$Date)
df <- df[order(df$Date), c("Date", VARS)]
stopifnot(all(complete.cases(df)))
cat("weekly data:", nrow(df), "weeks,", format(min(df$Date)), "..", format(max(df$Date)), "\n")

fc_file <- file.path(site, "forecasts.json")
recs <- if (file.exists(fc_file)) fromJSON(fc_file, simplifyVector = FALSE)$records else list()
key <- function(r) paste(r$asset, r$origin)
# ถ้าราคาปิดของสัปดาห์ต้นทางในข้อมูลปัจจุบันไม่ตรงกับที่ใช้พยากรณ์ไว้ (เช่น ตอนรันแท่งราคายังไม่ปิด
# หรือ Yahoo แก้ข้อมูลย้อนหลัง) ให้ทิ้งผลนั้นแล้วพยากรณ์ใหม่ด้วยข้อมูลที่ถูกต้อง
stale <- vapply(recs, function(r) {
  i <- which(df$Date == as.Date(r$origin))
  length(i) == 1 && abs(df[[r$asset]][i] / r$origin_close - 1) > 5e-4
}, TRUE)
if (any(stale)) {
  cat("recomputing", sum(stale), "forecasts whose input close changed\n")
  recs <- recs[!stale]
}
have <- vapply(recs, key, "")

done <- 0L
for (o in as.list(df$Date[df$Date >= START])) {
  for (a in ASSETS) {
    if (paste(a, format(o)) %in% have || done >= max_new) next
    t0 <- Sys.time()
    r <- tryCatch(forecast_at(df, a, o), error = function(e) { message("FAILED ", a, " ", o, ": ", conditionMessage(e)); NULL })
    if (is.null(r)) next
    recs[[length(recs) + 1]] <- r
    done <- done + 1L
    cat(sprintf("%s %s -> %s  %.1fs\n", a, format(o), r$target_week, as.numeric(Sys.time() - t0, units = "secs")))
  }
}

# ราคาจริงของสัปดาห์เป้าหมาย (ถ้าสัปดาห์นั้นจบแล้ว)
for (i in seq_along(recs)) {
  tw <- as.Date(recs[[i]]$target_week)
  hit <- which(df$Date == tw)
  recs[[i]]$actual <- if (length(hit)) round(df[[recs[[i]]$asset]][hit], 4) else NULL
}
recs <- recs[order(vapply(recs, function(r) r$origin, ""), match(vapply(recs, function(r) r$asset, ""), ASSETS))]

now <- format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC")
write_json(list(updated = now, records = recs), fc_file, auto_unbox = TRUE, digits = NA, pretty = FALSE)

# ราคาปิดรายสัปดาห์ของ 3 สินทรัพย์ สำหรับกราฟ
hist <- lapply(setNames(ASSETS, ASSETS), function(a) unname(Map(function(d, p) list(d, round(p, 2)), format(df$Date), df[[a]])))
write_json(list(updated = now, last_week = format(max(df$Date)), series = hist),
           file.path(site, "history.json"), auto_unbox = TRUE, digits = NA)
cat("new forecasts:", done, " total records:", length(recs), "\n")
