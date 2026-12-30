# 部署與 LINE 設定

本文件供帳號持有人完成設定。不要把 access token、channel secret、管理員 user ID 等貼到公開 repository。舊 Apps Script 附件若含真實 LINE token，請先在 LINE Developers 重發。

## 1. Cloudflare

使用個人 Cloudflare 帳號與免費 Workers／D1 額度。此專案以一個 Worker 同時提供靜態網站與 API，不依賴 GitHub Pages，也不需要購買網域（可先使用 workers.dev）。

```sh
npm install
npx wrangler login
npx wrangler d1 create sweetroom
```

將命令回傳的 database_id 填入 `wrangler.jsonc`。保留 database_name=sweetroom、binding=DB。

```sh
npm run db:migrate
```

這只建立空白表格，預設暫停接單、不建立示範資料。

## 2. LINE channel 與 LIFF

在同一 LINE Developers provider 下準備：

1. 連結工坊官方帳號的 Messaging API channel，開啟 Messaging API 並產生 channel access token。
2. LINE Login channel，連結上述官方帳號作為加入好友對象，開啟適合的加好友選項。
3. Login channel 下的 LIFF app，使用 Full 大小，開啟 `profile` 權限。設定正式 HTTPS endpoint URL；如需在 LIFF 中加入好友提示，啟用對應設定。
4. 先發布／測試允許的 LINE Login 設定，確認一般客人不只 channel tester 能登入。

前後端使用同一 Login channel ID；好友 API 依此 channel 連結的官方帳號查詢。應於真機驗證 LIFF endpoint、Login callback 與不同進站路徑（首頁、訂單、報價）不遺失。

在 `wrangler.jsonc` 的 vars 設定公開資訊：

```json
{
  "ENVIRONMENT": "production",
  "LIFF_ID": "你的 LIFF ID",
  "LINE_LOGIN_CHANNEL_ID": "你的 Login channel ID",
  "LINE_ADD_FRIEND_URL": "https://lin.ee/你的官方帳號連結"
}
```

秘密值透過命令互動輸入，不放入 shell 命令參數或 Git：

```sh
npx wrangler secret put LINE_CHANNEL_ACCESS_TOKEN
npx wrangler secret put ADMIN_LINE_USER_IDS
npx wrangler secret put ADMIN_NOTIFY_LINE_USER_IDS
npx wrangler secret put APP_URL
```

- `ADMIN_LINE_USER_IDS`：可操作後台的 LINE user ID，多個用逗號分隔。
- `ADMIN_NOTIFY_LINE_USER_IDS`：要收到新單通知的太太 LINE user ID；省略時沿用管理員名單。
- `APP_URL`：正式網站完整 HTTPS origin，不含末尾 `/`。通知與報價連結使用此網址。
- 管理員 user ID 可在 Messaging API 管理資訊或合法 webhook 取得；須與 Login channel 同 provider，不能用 LINE 顯示名稱替代。
- 太太與客人都要加入官方帳號好友並允許接收通知。網站不會代使用者自動加入好友。

部署前檢查：

```sh
npm run check
npm test
npm run deploy:check
npm run deploy
```

確認 endpoint 後完成 LIFF 的正式 URL 設定。不要在正式環境設定 `DEMO_MODE` 或 `ENVIRONMENT=development`。

## 3. 店家開店

先使用太太已授權的 LINE 帳號登入網站，前往 `/admin`。

1. `/admin/products` 建立真實商品、價格、介紹與照片網址。
2. `/admin/calendar` 關閉不接單的日期。
3. `/admin/settings` 設定公告並開放接單。
4. 用另一個 LINE 帳號做一筆測試訂單，確認本人查單、太太通知、後台日期確認與客人通知。
5. 於 iPhone 的 LINE 內建瀏覽器及 Safari 分別驗收；確認登入重新導向保留購物車及地址。
6. 通知紀錄若失敗，先查 token、官方好友、channel/provider 與訊息額度，再按重試。

正式資料庫不應出現「本機示範」切換按鈕或 demo 商品。以未授權帳號開 `/admin` 應被拒絕。

## 4. 維護與切換

- 目前不串接自動金流；收款帳戶維持 LINE 私訊。
- 運費待確認時不要把商品小計當成含運費總額。
- Cron 每五分鐘補送通知；D1 故障時不顯示訂單成立，請客人保留原請求重試。
- 依 Cloudflare 可用的備份／Time Travel 功能設定還原流程，定期匯出備份到管理者控制的儲存位置。
- 新版正式驗收成功後，再將官方帳號／Instagram 的連結換到新版。舊 Sheet 與 Apps Script 不在本次程式部署中自動刪除。
- LINE 推播與 Cloudflare 免費額度各自管理，開啟用量通知。需要付費時再由帳號持有人決定。
