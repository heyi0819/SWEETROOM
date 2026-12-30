# 正式部署紀錄

## 網站與資料庫

- 網站：https://sweetroom.heyi0819.workers.dev/
- 手機後台：https://sweetroom.heyi0819.workers.dev/admin
- Worker：`sweetroom`
- D1：`sweetroom`，部署識別碼已填入 `wrangler.jsonc`，位置提示 APAC。
- 已套用初始 migration，從原有菜單讀取並匯入 6 款正式商品；不匯入舊訂單。
- 正式環境不提供示範登入；資料庫初始保持暫停接單，等待 LINE 連線驗收。
- 原本 GitHub Pages／Apps Script 與舊 Sheet 尚未刪除。

這是已存在的正式環境；後續更新不必重新建立 D1。部署前確認 `wrangler.jsonc` 的帳號及資料庫正確，使用既有 migration 更新。

## LINE

- 使用既有 LIFF：`2009466422-vSvBojn2`。
- Login Channel：`2009466422`。
- 官方帳號：暖甜間，`@913vdqqa`。
- 官方帳號 API 連線已驗證；既有管理員識別碼以秘密設定沿用，不放入 Git。
- Cloudflare 已設定 `LINE_CHANNEL_ACCESS_TOKEN`、`ADMIN_LINE_USER_IDS`、`ADMIN_NOTIFY_LINE_USER_IDS`、`APP_URL`。
- 以上秘密值不會出現在前端、此文件或 Git 設定。

## 完成切換前的必要操作

1. 由有權管理上述 LIFF 的帳號，在 LINE Developers Console 將 Endpoint URL 更新為 `https://sweetroom.heyi0819.workers.dev/`。
2. 確認 Login Channel 連結官方帳號「暖甜間」，讓後端能查詢好友狀態；保留 `profile` 權限。
3. 使用本人 LINE 登入，驗證好友判斷；太太登入後應能進入 `/admin`。
4. 確認日期、物流資料與付款設定後，在後台開放接單，做一筆經店家同意的正式測試單，驗收新單通知及日期確認通知。
5. 驗收通過後再更新官方帳號／Instagram 對外連結；客人仍可使用同一個 LIFF 入口。

目前未代理建立真實測試訂單或向客人／店家發送測試訊息。真機 iPhone 與 LINE 內建瀏覽器須在 Endpoint 更新後驗證。

## 後續部署

```sh
npm ci
npm run check
npm test
npm run deploy:check
npm run deploy
```

需先以有權限的 Cloudflare 帳號登入 Wrangler。LINE 憑證不用寫入 repository；現有 Worker 的秘密設定在正常部署時保留。
