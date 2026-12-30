# 正式部署紀錄

## 網站與資料庫

- 網站：https://sweetroom.heyi0819.workers.dev/
- 手機後台：https://sweetroom.heyi0819.workers.dev/admin
- Worker：`sweetroom`
- D1：`sweetroom`，部署識別碼已填入 `wrangler.jsonc`，位置提示 APAC。
- 已套用初始 migration，從原有菜單讀取並匯入 6 款正式商品；不匯入舊訂單。
- 正式環境不提供示範登入；目前維持暫停接單，等待手機完整下單與通知驗收。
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

## 完成切換前的剩餘操作

1. 依 [手機完整流程驗收](MOBILE_ACCEPTANCE.md)，由客人與店家使用各自 LINE 帳號完成一筆經同意的測試單。
2. 確認新單通知、日期確認通知、顧客查單及未付款製作流程。
3. 將測試單標為取消並保留驗收紀錄；測試後維持或恢復暫停接單。
4. 驗收通過後，由店家決定何時開放正式接單，再更新官方帳號／Instagram 對外連結。

目前尚未驗證真機 iPhone／LINE 內建瀏覽器的完整下單與真實推播。

## 後續部署

```sh
npm ci
npm run check
npm test
npm run deploy:check
npm run deploy
```

需先以有權限的 Cloudflare 帳號登入 Wrangler。LINE 憑證不用寫入 repository；現有 Worker 的秘密設定在正常部署時保留。
