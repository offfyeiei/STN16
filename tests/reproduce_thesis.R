# ตรวจว่าโค้ดใน R/stn16.R ให้ผลตรงกับเล่ม: ใช้ ProjectDATA.csv แบ่ง 80:20 แบบเดียวกับในเล่ม
# วิธีใช้: Rscript tests/reproduce_thesis.R path/to/ProjectDATA.csv
args <- commandArgs(trailingOnly = TRUE)
source(file.path(dirname(sub("--file=", "", grep("--file=", commandArgs(), value = TRUE))), "..", "R", "stn16.R"))

raw <- read.csv(args[1], check.names = FALSE, stringsAsFactors = FALSE, fileEncoding = "UTF-8")
df <- raw[nrow(raw):1, ]
for (i in 2:11) df[[i]] <- as.numeric(gsub(",", "", df[[i]]))
names(df) <- c("Date", VARS)
df$Date <- seq(as.Date("2025-12-28") - 7 * (nrow(df) - 1), by = 7, length.out = nrow(df))

mape <- function(a, p) mean(abs((a - p) / a)) * 100
for (target in ASSETS) {
  fm <- build_features(df, target)
  fm <- fm[complete.cases(fm[, c("Ret", "Lag1Price", feature_names(target))]), ]
  n_tr <- floor(0.8 * nrow(fm))
  tr <- fm[1:n_tr, ]; te <- fm[(n_tr + 1):nrow(fm), ]
  for (mode in c("All", "FS")) {
    sel <- if (mode == "All") all_features(target) else select_features(tr, target)
    bp <- base_preds(tr, te, sel)
    w <- ensemble_weights(tr, sel)
    # Dynamic ตามเล่ม: ใช้ความคลาดเคลื่อน 5 สัปดาห์ก่อนหน้าในชุดทดสอบ
    dyn <- numeric(nrow(te))
    for (t in seq_len(nrow(te))) {
      ww <- if (t <= WINDOW) rep(1 / 3, 3) else inv_mse_weights(bp[(t - WINDOW):(t - 1), , drop = FALSE], te$Price[(t - WINDOW):(t - 1)])
      dyn[t] <- sum(bp[t, ] * ww)
    }
    preds <- cbind(bp, Simple = rowMeans(bp), Dynamic = dyn, Median = apply(bp, 1, median),
                   Optimal = as.numeric(bp %*% w$optimal), Stacking = as.numeric(bp %*% w$stacking))
    cat(sprintf("%-6s %-3s n_train=%d n_test=%d  ", target, mode, nrow(tr), nrow(te)),
        paste(sprintf("%s=%.2f", colnames(preds), apply(preds, 2, function(p) mape(te$Price, p))), collapse = " "), "\n")
    if (mode == "FS") cat("   ARIMAX FS:", paste(sel$ARIMAX, collapse = ","), if (sel$ARIMAX_top3) "(top3)", "\n")
  }
}
