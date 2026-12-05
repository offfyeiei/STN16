# =============================================================================
# STN16 forecasting core
# ตัวแบบเดียวกับในเล่มโครงงาน (ไฟล์ *_fixed.R) เขียนใหม่เป็นฟังก์ชันให้ใช้ได้ทุกสินทรัพย์
#   - ตัวแปรตาม : Log Return รายสัปดาห์ของสินทรัพย์เป้าหมาย
#   - ตัวแปรต้น : Lag 1-4 ของตัวแปรตาม, MA4, Log Return (t-1 เทียบ t-2) ของอีก 9 ตัวแปร
#   - ตัวแบบเดี่ยว : ARIMAX (auto.arima), Random Forest (ntree 500), XGBoost (eta 0.1, depth 5, 100 รอบ)
#   - ตัวแบบผสมผสาน : Simple Average, Dynamic Adaptive, Median, Optimal Weights, Stacking
#     น้ำหนักของ Optimal Weights / Stacking หาจากชุดตรวจสอบ (20% ท้ายของชุดฝึก) เท่านั้น
#   - FS : ARIMAX เลือก |t| > 1.96 (ไม่มีเลยใช้ 3 อันดับแรก), RF/XGBoost เลือก 7 อันดับแรก
# =============================================================================
suppressPackageStartupMessages({
  library(forecast)
  library(randomForest)
  library(xgboost)
})

VARS <- c("SP500", "DowJones", "VIX", "US10Y", "WTI", "USDollar",
          "GOLD", "Nasdaq100", "BTC", "NasdaqComp")
ASSETS <- c("GOLD", "SP500", "BTC")
MODELS <- c("ARIMAX", "RF", "XGB", "Simple", "Dynamic", "Median", "Optimal", "Stacking")
XGB_PARAMS <- list(objective = "reg:squarederror", eta = 0.1, max_depth = 5, nthread = 1)
SEED <- 999
WINDOW <- 5

# ลำดับตัวแปรภายนอกให้ตรงกับสคริปต์ในเล่ม (ลำดับมีผลต่อการสุ่มของ Random Forest)
OTHERS <- list(
  GOLD  = c("SP500", "DowJones", "VIX", "US10Y", "WTI", "USDollar", "Nasdaq100", "BTC", "NasdaqComp"),
  SP500 = c("GOLD", "DowJones", "VIX", "US10Y", "WTI", "USDollar", "Nasdaq100", "BTC", "NasdaqComp"),
  BTC   = c("SP500", "DowJones", "VIX", "US10Y", "WTI", "USDollar", "Nasdaq100", "GOLD", "NasdaqComp")
)

feature_names <- function(target) {
  others <- OTHERS[[target]]
  c(paste0("LogRet_Lag", 1:4, "_", target), paste0("MA4_LogRet_", target),
    paste0("LogRet_", others))
}

# df : data.frame(Date, SP500, ..., NasdaqComp) เรียงจากอดีตไปปัจจุบัน
build_features <- function(df, target) {
  p <- df[[target]]
  n <- nrow(df)
  lagv <- function(x, k) if (k == 0) x else c(rep(NA, k), x[seq_len(n - k)])
  ret <- log(p / lagv(p, 1))
  out <- data.frame(Date = df$Date, Price = p, Ret = ret, Lag1Price = lagv(p, 1))
  for (k in 1:4) out[[paste0("LogRet_Lag", k, "_", target)]] <- lagv(ret, k)
  out[[paste0("MA4_LogRet_", target)]] <- rowMeans(out[, paste0("LogRet_Lag", 1:4, "_", target)])
  for (v in OTHERS[[target]]) {
    x <- df[[v]]
    out[[paste0("LogRet_", v)]] <- log(lagv(x, 1) / lagv(x, 2))
  }
  out
}

safe_arimax <- function(y, X) {
  fit <- tryCatch(auto.arima(ts(y), xreg = X), error = function(e) NULL)
  if (is.null(fit)) fit <- tryCatch(Arima(ts(y), order = c(0, 0, 0), xreg = X, include.mean = TRUE),
                                    error = function(e) NULL)
  fit
}

arimax_tvalues <- function(fit, feats) {
  if (is.null(fit) || is.null(fit$var.coef)) return(setNames(rep(0, length(feats)), feats))
  cf <- fit$coef
  se <- sqrt(pmax(diag(fit$var.coef), 0))
  nm <- intersect(names(cf), feats)
  t <- abs(cf[nm] / se[nm])
  t[!is.finite(t)] <- 0
  t
}

# ---- การคัดเลือกตัวแปร (FS) ทำบนชุดฝึก ----
select_features <- function(tr, target) {
  feats <- feature_names(target)
  feats_ax <- feats[!grepl("^MA4_", feats)]
  # ARIMAX: |t| > 1.96 ไม่งั้นใช้ 3 อันดับแรก
  fit0 <- safe_arimax(tr$Ret, as.matrix(tr[, feats_ax]))
  t <- arimax_tvalues(fit0, feats_ax)
  ax <- names(t[t > 1.96])
  ax_top3 <- FALSE
  if (length(ax) == 0) { ax <- names(sort(t, decreasing = TRUE))[1:3]; ax_top3 <- TRUE }
  # RF: IncNodePurity 7 อันดับแรก
  set.seed(SEED)
  rf0 <- randomForest(x = tr[, feats], y = tr$Ret, ntree = 500, importance = TRUE)
  imp <- importance(rf0, type = 2)
  rf <- rownames(imp)[order(imp[, 1], decreasing = TRUE)][1:7]
  # XGBoost: Gain 7 อันดับแรก
  set.seed(SEED)
  xg0 <- xgb.train(params = XGB_PARAMS, nrounds = 100, verbose = 0,
                   data = xgb.DMatrix(as.matrix(tr[, feats]), label = tr$Ret))
  xi <- xgb.importance(feature_names = feats, model = xg0)
  xg <- xi$Feature[1:min(7, nrow(xi))]
  list(ARIMAX = ax, RF = rf, XGB = xg, ARIMAX_top3 = ax_top3,
       ARIMAX_t = round(t, 3))
}

all_features <- function(target) {
  feats <- feature_names(target)
  list(ARIMAX = feats[!grepl("^MA4_", feats)], RF = feats, XGB = feats, ARIMAX_top3 = FALSE)
}

# ฝึกตัวแบบเดี่ยว 3 ตัวด้วย tr แล้วพยากรณ์ราคาของ newd
base_preds <- function(tr, newd, sel) {
  fit <- safe_arimax(tr$Ret, as.matrix(tr[, sel$ARIMAX, drop = FALSE]))
  ar_ret <- if (is.null(fit)) rep(mean(tr$Ret), nrow(newd)) else
    as.numeric(forecast(fit, xreg = as.matrix(newd[, sel$ARIMAX, drop = FALSE]))$mean)
  set.seed(SEED)
  rf <- randomForest(x = tr[, sel$RF, drop = FALSE], y = tr$Ret, ntree = 500)
  rf_ret <- as.numeric(predict(rf, newdata = newd[, sel$RF, drop = FALSE]))
  set.seed(SEED)
  xg <- xgb.train(params = XGB_PARAMS, nrounds = 100, verbose = 0,
                  data = xgb.DMatrix(as.matrix(tr[, sel$XGB, drop = FALSE]), label = tr$Ret))
  xg_ret <- predict(xg, xgb.DMatrix(as.matrix(newd[, sel$XGB, drop = FALSE])))
  cbind(ARIMAX = newd$Lag1Price * exp(ar_ret),
        RF     = newd$Lag1Price * exp(rf_ret),
        XGB    = newd$Lag1Price * exp(xg_ret))
}

inv_mse_weights <- function(preds, actual) {
  m <- colMeans((preds - actual)^2)
  m[m == 0] <- 1e-6
  (1 / m) / sum(1 / m)
}

# น้ำหนักของตัวแบบผสมผสานจากชุดตรวจสอบ (20% ท้ายของชุดฝึก)
ensemble_weights <- function(tr, sel) {
  n <- nrow(tr)
  n_sub <- floor(0.8 * n)
  sub <- tr[1:n_sub, ]
  val <- tr[(n_sub + 1):n, ]
  pv <- base_preds(sub, val, sel)
  act <- val$Price
  loss <- function(w) { w <- w / sum(w); sqrt(mean((act - pv %*% w)^2)) }
  opt <- optim(rep(1 / 3, 3), loss, method = "L-BFGS-B", lower = 0, upper = 1)
  ow <- opt$par / sum(opt$par)
  names(ow) <- colnames(pv)
  meta <- lm(Actual ~ ARIMAX + RF + XGB - 1, data = data.frame(pv, Actual = act))
  k <- nrow(pv)
  dw <- inv_mse_weights(pv[(k - WINDOW + 1):k, , drop = FALSE], act[(k - WINDOW + 1):k])
  list(optimal = ow, stacking = coef(meta), dynamic = dw)
}

combine <- function(bp, w) {
  b <- as.numeric(bp[1, c("ARIMAX", "RF", "XGB")])
  c(ARIMAX = b[1], RF = b[2], XGB = b[3],
    Simple = mean(b),
    Dynamic = sum(b * w$dynamic),
    Median = median(b),
    Optimal = sum(b * w$optimal),
    Stacking = sum(b * w$stacking))
}

# พยากรณ์ราคาปิดสัปดาห์ถัดจาก origin (ใช้ข้อมูลถึงสัปดาห์ origin เท่านั้น)
forecast_at <- function(df, target, origin) {
  d <- df[df$Date <= origin, VARS]
  d$Date <- df$Date[df$Date <= origin]
  nxt <- d[nrow(d), ]
  nxt[, VARS] <- NA
  nxt$Date <- origin + 7
  d <- rbind(d, nxt)
  fm <- build_features(d, target)
  feats <- feature_names(target)
  newd <- fm[nrow(fm), ]
  tr <- fm[-nrow(fm), ]
  tr <- tr[complete.cases(tr[, c("Ret", "Lag1Price", feats)]), ]
  if (any(!is.finite(as.matrix(newd[, c("Lag1Price", feats)])))) stop("missing inputs for ", target, " at ", origin)

  out <- list()
  for (mode in c("All", "FS")) {
    sel <- if (mode == "All") all_features(target) else select_features(tr, target)
    bp <- base_preds(tr, newd, sel)
    w <- ensemble_weights(tr, sel)
    out[[mode]] <- list(pred = as.list(round(combine(bp, w), 4)),
                        selected = if (mode == "All") NULL else
                          list(ARIMAX = I(sel$ARIMAX), RF = I(sel$RF), XGB = I(sel$XGB),
                               ARIMAX_top3 = sel$ARIMAX_top3),
                        weights = lapply(w, function(x) as.list(round(x, 4))))
  }
  list(asset = target, origin = format(origin), target_week = format(origin + 7),
       origin_close = round(newd$Lag1Price, 4), n_train = nrow(tr),
       All = out$All, FS = out$FS)
}
