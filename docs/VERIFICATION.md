# 第一版驗證紀錄

## 已完成

- JavaScript 語法檢查通過。
- 13 項後端測試通過：台灣日曆日期、身分／權限、同源保護、同時重試、價格與欄位驗證、關閉日期、好友限制、未付款先確認日期、價格快照、客製報價、冷藏門市資料、待確認狀態與商品編號保留、LINE channel／profile／好友驗證。
- 14 項瀏覽器流程（桌面與 390×844 iPhone 尺寸各 7 項）通過：購物車／損壞快取、下單到日期確認及客人查單、冷藏配送、客製報價、成功回覆遺失及登入失效後安全重試、含特殊字元商品上下架、接單日曆開關。
- Cloudflare 原生本機 workerd／D1 環境通過：migration、登入、商品建立、開店、訂單 batch、同識別碼重試、日期確認、顧客查單與 SPA 深層路由。
- `wrangler deploy --dry-run` 打包通過，沒有發布至雲端。
- 後續已完成正式 Cloudflare 部署：D1 migration、6 款原菜單匯入、LINE 秘密設定及定期通知排程。正式 HTTPS 首頁／深層路由、正式模式、暫停接單、停用示範登入與未登入訂單保護均已驗證。
- 已檢視桌面訂購及手機後台畫面；本機服務可由非 loopback 網路介面回應。
- 使用者提供 Chrome 側邊欄 GPT 的回報：正式 LIFF Endpoint、Published 狀態、profile 權限、官方帳號連結、LINE 登入及姓名帶入、我的訂單與店家後台驗收通過。這是使用者提供的外部驗收回報，本對話未直接操作本機 Chrome 重驗。
- 收到上述回報後，另透過正式公開 API 確認維持正式模式、6 款商品及暫停接單狀態；沒有建立訂單或發送通知。

瀏覽器日曆測試曾因切月操作未等待畫面更新而跳過目標月份；已修正測試同步，重新驗證桌面與手機兩個情境通過。

## 尚未驗證

- 真實 LINE 推播；本機示範不發訊息，身分 API 使用隔離模擬驗證。
- 真機 iPhone Safari 與 LINE 內建瀏覽器，尤其登入重新導向及加好友返回流程。
- 真機完整下單、付款狀態獨立管理、店家確認日期與客人收到結果通知；流程見 MOBILE_ACCEPTANCE.md。
- 正式網路的送單與登入延遲；本機測試結果不代表上線秒數。

## 執行方式

```sh
npm run check
npm test
npm run test:ui
npm run deploy:check
```

本機 Cloudflare migration 可用 `npx wrangler d1 migrations apply sweetroom --local`。驗證正式模式之前須依部署文件設定帳號；不要將 development 示範登入發布為正式服務。
