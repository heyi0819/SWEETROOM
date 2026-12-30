# API 摘要

所有 API 與網站同源，JSON 輸入／輸出，回應不快取。修改請求須有正確 Origin；登入 cookie 使用 HttpOnly、SameSite=Lax，HTTPS 下加 Secure，一小時到期。顧客與店家身分由後端檢查。

| 方法 | 路徑 | 用途 |
|---|---|---|
| GET | `/api/config` | 公開 LIFF 設定及是否示範 |
| GET | `/api/catalog` | 商品、營業狀態、最早日期、額滿日 |
| POST | `/api/auth/line` | `{access_token}`；驗證 LINE 並建立 session |
| POST | `/api/auth/logout` | 登出 |
| GET | `/api/session` | 目前登入者、好友及管理權限 |
| POST | `/api/orders` | 成立訂單；必須有 Idempotency-Key |
| GET | `/api/orders` | 本人最近 200 筆訂單 |
| GET | `/api/orders/:id` | 本人訂單與公開進度 |
| GET | `/api/quotes/:token` | 登入後查看有效專屬報價 |
| GET | `/api/admin/orders` | 後台訂單；q/status/date 篩選 |
| GET/PATCH | `/api/admin/orders/:id` | 明細與版本控制的更新 |
| GET/POST | `/api/admin/products` | 商品列表／新增 |
| PATCH | `/api/admin/products/:id` | 修改、上下架 |
| GET/POST | `/api/admin/calendar` | 讀取／關閉或開放日期 |
| GET/PATCH | `/api/admin/settings` | 營業開關與公告 |
| GET | `/api/admin/customers` | 已登入顧客，供綁定報價 |
| GET/POST | `/api/admin/quotes` | 列表／建立報價 |
| POST | `/api/admin/quotes/:id/cancel` | 取消未接受報價 |
| POST | `/api/admin/notifications/:id/retry` | 重試尚未送出通知 |

## 一般訂單

```json
{
  "customer_name": "客人姓名",
  "phone": "0912345678",
  "requested_date": "2027-01-10",
  "shipping_method": "pickup",
  "shipping": { "location": "宜蘭希望地點", "time": "下午三點" },
  "items": [{ "product_id": "商品 UUID", "quantity": 2, "expected_price": 50 }],
  "note": "選填"
}
```

`shipping_method=store` 時 shipping 必填 recipient、phone、chain、branch、address；courier 時必填 recipient、phone、address。

客製單傳 quote_token 取代 items；金額從後端報價讀取。後端不接受客戶指定總額或他人 LINE ID。

成功回應 `{order, replayed}`。同一登入者及 Idempotency-Key 重試會回傳同一訂單，即使店家後來關閉日期也仍可恢復成功結果。409 MENU_CHANGED 代表客人需要確認最新價格，409 AVAILABILITY_CHANGED 代表日期、商品或報價已改變。

## 管理更新

PATCH 必須帶讀取時的 version，以及 status、payment_status、confirmed_date、shipping_fee（可 null）。可帶 shipping、customer_name、phone、items、tracking_number、admin_note、notify_customer。

notify_customer=true 時必須已確認日期及有效狀態。未指定 items 時保留原品項；指定時需完整提供 name／price／quantity。版本衝突回 409 VERSION_CONFLICT。內部備註不回傳給顧客。

## 示範

僅 development + DEMO_MODE=true 支援 POST `/api/auth/demo`，`{role: "customer" | "admin"}`。正式環境不接受此登入。所有測試範例使用這個隔離環境，沒有重用舊 Apps Script 的任何憑證。
