export class AppError extends Error {
  constructor(status, message, code = "INVALID_REQUEST") {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const statuses = [
  "pending_date",
  "confirmed",
  "making",
  "shipped",
  "completed",
  "cancelled",
];
export const shippingNames = {
  pickup: "宜蘭面交",
  store: "冷藏店到店",
  courier: "宅急便",
};
export function taipeiDate(now = Date.now(), days = 0) {
  return new Date(Number(now) + (8 + days * 24) * 3600000)
    .toISOString()
    .slice(0, 10);
}
export function text(value, max = 200, required = false) {
  if (typeof value !== "string") {
    if (required) throw new AppError(400, "請完整填寫必填資料");
    return "";
  }
  const result = value.trim();
  if (result.length > max || (required && !result))
    throw new AppError(400, `欄位內容不完整或超過 ${max} 字`);
  return result;
}
export function integer(value, min = 0, max = 1000000) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new AppError(400, "金額與數量必須是有效整數");
  return value;
}
export function date(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  ) {
    throw new AppError(400, "請填寫有效日期");
  }
  return value;
}
export function customerDate(value, now = Date.now()) {
  date(value);
  if (value < taipeiDate(now, 3))
    throw new AppError(400, "請選擇今天加三個日曆日以後的日期");
  if (value > taipeiDate(now, 180))
    throw new AppError(400, "目前開放未來六個月內的訂購");
  return value;
}
export function phone(value) {
  const result = text(value, 30, true);
  if (
    !/^[+\d\s()\-]{7,30}$/.test(result) ||
    result.replace(/\D/g, "").length < 7
  )
    throw new AppError(400, "請填寫有效聯絡電話");
  return result;
}
export function shipping(method, input = {}) {
  if (!Object.hasOwn(shippingNames, method))
    throw new AppError(400, "請選擇取貨方式");
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new AppError(400, "請完整填寫配送資料");
  if (method === "pickup")
    return {
      location: text(input.location, 200, true),
      time: text(input.time, 100, true),
    };
  const output = {
    recipient: text(input.recipient, 60, true),
    phone: phone(input.phone),
  };
  if (method === "store")
    return {
      ...output,
      chain: text(input.chain, 40, true),
      branch: text(input.branch, 100, true),
      address: text(input.address, 200, true),
    };
  return { ...output, address: text(input.address, 250, true) };
}
export function quoteItems(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 30)
    throw new AppError(400, "請加入 1–30 個報價品項");
  return input.map((item) => ({
    name: text(item?.name, 100, true),
    quantity: integer(item?.quantity, 1, 999),
    price: integer(item?.price, 0, 100000),
  }));
}
export function subtotal(items) {
  return integer(
    items.reduce((sum, item) => sum + item.quantity * item.price, 0),
    0,
    10000000,
  );
}
export function parseOrder(row, admin = false) {
  if (!row) return null;
  const { items_json, shipping_json, admin_note, idempotency_key, ...rest } =
    row;
  return {
    ...rest,
    ...(admin ? { admin_note } : {}),
    items: JSON.parse(items_json),
    shipping: JSON.parse(shipping_json),
  };
}
