# 正式部署紀錄

## 網站與資料庫

- 網站：https://sweetroom.heyi0819.workers.dev/
- 手機後台：https://sweetroom.heyi0819.workers.dev/admin
- Worker：`sweetroom`
- D1：`sweetroom`，部署識別碼已填入 `wrangler.jsonc`，位置提示 APAC。
- 已套用初始 migration，從原有菜單讀取並匯入 6 款正式商品；不匯入舊訂單。
- 正式環境不提供示範登入；實際下單與兩階段通知已完成測試，目前維持暫停接單，由店家決定開放時間。
- 原本 GitHub Pages／Apps Script 與舊 Sheet 尚未刪除。

這是已存在的正式環境；後續更新不必重新建立 D1。部署前確認 `wrangler.jsonc` 的帳號及資料庫正確，使用既有 migration 更新。

## LINE

- 使用既有 LIFF：`2009466422-vSvBojn2`。
- Login Channel：`2009466422`。
- 官方帳號：暖甜間，`@913vdqqa`。
- 官方帳號 API 連線已驗證；既有管理員識別碼以秘密設定沿用，不放入 Git。
- Cloudflare 已設定 `LINE_CHANNEL_ACCESS_TOKEN`、`ADMIN_LINE_USER_IDS`、`ADMIN_NOTIFY_LINE_USER_IDS`、`APP_URL`。
- 以上秘密值不會出現在前端、此文件或 Git 設定。

## LINE 設定與登入驗收

使用者已提供 Chrome 側邊欄 GPT 的設定與驗收回報，以下依該回報記錄，並非本對話代理直接操作本機 Chrome 的結果：

- LIFF Endpoint 已正確指向正式網站。
- LINE Login Channel 已 Published，`profile` 權限啟用。
- 已連結官方帳號「暖甜間」`@913vdqqa`。
- 正式 LINE 登入、姓名帶入、「我的訂單」與店家後台均回報通過。
- 沒有建立新 Channel／LIFF，沒有修改 OAuth Callback／Webhook。
- 沒有建立測試訂單或發送通知，店家保持暫停接單。

本對話另外透過正式 API 確認 `demo=false`、6 款商品正常回傳及 `is_open=false`。這些公開檢查不等於重新驗證私人 LINE 登入或手機操作。

## 實際訂單與通知驗收

- 使用者已完成實際下單，回報店家在不到 10 秒內收到新單通知；這是下單至通知的體感時間，不等於單獨 API 或畫面回覆時間。
- 使用者確認店家「訂單總覽」能看到該單；「我的訂單」只顯示目前登入帳號本人下的單，先前的查單疑問為查看入口混淆。
- 店家確認日期後，使用者回報客人確實收到日期確認通知。
- 清理前正式資料庫核對為已確認日期，2 筆進度紀錄、2 筆已送出通知，與使用者回報一致。
- 依使用者指示，已刪除該筆測試訂單及其進度、通知紀錄；刪除後查詢三者均為 0。商品、會員與店家設定保留，平台仍暫停接單。

本對話沒有額外建立測試單或發送訊息；真實推播由使用者本次下單及確認日期操作觸發。

## 後續營運與補驗

1. 店家決定營業時，在後台開放接單，再確認官方帳號／Instagram 對外入口。
2. [手機驗收清單](MOBILE_ACCEPTANCE.md) 可供後續補驗日期額滿、配送欄位、未付款製作及不同手機瀏覽器體驗。裝置型號與這些細節本次未逐項回報。

## 後續部署

```sh
npm ci
npm run check
npm test
npm run deploy:check
npm run deploy
```

需先以有權限的 Cloudflare 帳號登入 Wrangler。LINE 憑證不用寫入 repository；現有 Worker 的秘密設定在正常部署時保留。
