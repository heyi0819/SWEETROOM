# 暖甜間 SWEETROOM

LINE 訂購網站與適合 iPhone 操作的店家後台。正式環境使用 Cloudflare Workers、靜態 Assets 與 D1；GitHub 保存程式。配方、材料成本與財務試算不在此階段範圍。

新版入口為 `public/index.html`。根目錄原有 `index.html` 保留供舊連結在正式切換前繼續使用；Cloudflare 只部署 public 目錄，不會載入舊 Apps Script 網址。

## 本機體驗

需要 Node.js 22.13 以上（建議 24）。本機網站本身只使用 Node 內建模組，不需登入任何雲端帳號。

```sh
npm install
npm run dev
```

在執行伺服器的電腦開啟 `http://localhost:3000`。上方「客人模式／店長模式」可體驗完整流程。所有商品、姓名、電話都是範例；不會發送 LINE 訊息。資料存在 `.local/sweetroom.sqlite`，已排除 Git。本機 SQLite 適配器執行與正式 D1 相同的 SQL。

雲端工作區的 localhost 不等於使用者裝置的 localhost。需要透過該環境的預覽或 SSH 轉送查看，正式發布則按照部署文件操作。

## 已實作

- 菜單、即時購物車、LINE 登入與好友檢查。
- 宜蘭面交、冷藏店到店、宅急便；下單填妥聯絡、地址或門市資料。
- 台灣日期加三個日曆日、額滿日關閉、後端再次驗證。
- 保存成功即成立；背景通知店家，送單重試不重複建立。
- 顧客查詢自己的訂單、日期、付款及配送狀態。
- 店家訂單搜尋、日期確認、品項調整、付款標記、製作與出貨進度、內部備註。
- 日期確認後通知客人；通知紀錄、失敗重試及定期補送。
- 商品管理（名稱、介紹、價格、HTTPS 圖片網址、排序、上下架）、商店接單開關與公告。
- 專屬報價連結、可選擇綁定已登入顧客、有效期限、一次確認成立訂單。

運費採「實際費用由消費者負擔」：寄送訂單成立時運費待確認，店家補上後顯示應付總額；面交預設運費 0，可由店家調整。付款帳戶不放在網站。

## 驗證

```sh
npm run check
npm test
npm run test:ui
npm run deploy:check
```

瀏覽器測試優先使用 `/usr/bin/chromium`。其他電腦可設定 `CHROMIUM_PATH`，或執行 `npx playwright install chromium` 使用 Playwright 的瀏覽器。測試包含桌面與 iPhone 尺寸；iPhone 尺寸的 Chromium 測試不能取代真機 Safari／LINE 驗收。

## 正式上線前

網站與 D1 已部署到正式 Cloudflare 帳號，網址為 https://sweetroom.heyi0819.workers.dev/ 。已匯入原本 6 款商品並設定 LINE 通知秘密值；使用者已完成 LIFF 登入、店家後台、實際下單與兩階段 LINE 通知驗收。測試單及相關紀錄已依使用者指示清除，目前暫停接單，由店家決定開放時間。詳見 [正式部署紀錄](docs/PRODUCTION.md) 與 [手機補驗清單](docs/MOBILE_ACCEPTANCE.md)。舊 Sheet 尚未刪除。

請依 [部署與 LINE 設定](docs/DEPLOYMENT.md) 完成帳號設定。正式資料庫預設暫停接單、沒有示範商品與示範帳號，避免誤接單。

更多規則見 [第一階段規格](docs/SPEC.md)；路由與介面見 [API 說明](docs/API.md)。

## 主要檔案

```text
public/              網站畫面、樣式與前端流程
src/worker.js        LINE 驗證、API、訂單、通知佇列
src/domain.js        台灣日期、欄位驗證、金額與資料轉換
migrations/          D1 資料庫結構
scripts/             本機伺服器與 SQLite 適配器
tests/               後端與瀏覽器流程測試
wrangler.jsonc       Cloudflare 設定（已綁定正式帳號與 D1）
```
