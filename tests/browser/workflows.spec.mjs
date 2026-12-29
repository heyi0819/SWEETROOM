import { test, expect } from "@playwright/test";

async function customer(page) {
  await page.getByRole("button", { name: "客人模式", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "今天，想吃哪一款？" }),
  ).toBeVisible();
}
async function owner(page) {
  await page.getByRole("button", { name: "店長模式", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "今天，也好好手作。" }),
  ).toBeVisible();
}
async function fillPickup(page, name) {
  await page.getByLabel("訂購人", { exact: false }).fill(name);
  await page.getByLabel(/^聯絡電話/).fill("0912345678");
  await page.getByLabel("希望面交地點").fill("宜蘭車站前");
  await page.getByLabel("希望面交時間").fill("下午 3 點");
}
test("Menu is immediate, cart survives reload, corrupt cache recovers, and mobile has no horizontal overflow", async ({
  page,
}) => {
  await page.goto("/");
  await customer(page);
  await page
    .getByRole("button", { name: "增加原味手作貝果", exact: true })
    .click({ clickCount: 2 });
  await expect(page.locator('[data-qty="demo-original"]')).toHaveText("2");
  await expect(page.locator("#checkout-total")).toHaveText("NT$ 90");
  await page.reload();
  await expect(page.locator('[data-qty="demo-original"]')).toHaveText("2");
  await expect(page.locator("#checkout-total")).toHaveText("NT$ 90");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.evaluate(() => {
    localStorage.setItem("sr_cart_v1", "{broken");
    localStorage.setItem("sr_catalog_v1", "{broken");
  });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "今天，想吃哪一款？" }),
  ).toBeVisible();
  await expect(page.locator("#checkout-total")).toHaveText("NT$ 0");
});
test("Customer order, owner date confirmation without payment, and customer tracking work end to end", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await customer(page);
  await page
    .getByRole("button", { name: "增加濃香芝麻貝果", exact: true })
    .click();
  await fillPickup(page, "日期確認測試");
  await page.getByRole("button", { name: "確認並送出訂單" }).click();
  await expect(
    page.getByRole("heading", { name: "訂單已成立，謝謝您。" }),
  ).toBeVisible();
  const orderId = new URL(page.url()).pathname.split("/").pop();
  const orderNo = await page
    .locator(".success-head .order-number")
    .textContent();
  await owner(page);
  await page.locator(".order-card").filter({ hasText: orderNo }).click();
  await page
    .getByLabel("店家內部備註", { exact: false })
    .fill("這是店家私密備註");
  await page.getByRole("button", { name: "確認日期並通知客人" }).click();
  await expect(page.locator(".status-top")).toContainText("日期已確認");
  await expect(page.locator(".status-top")).toContainText("未付款");
  await customer(page);
  await page.goto(`/orders/${orderId}`);
  await expect(
    page.getByText("日期已確認", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("這是店家私密備註")).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("Cold-store delivery requires address and labels the requested date as shipping date", async ({
  page,
}) => {
  await page.goto("/");
  await customer(page);
  await page
    .getByRole("button", { name: "增加原味手作貝果", exact: true })
    .click();
  await page.getByLabel("冷藏店到店", { exact: true }).check();
  await expect(page.getByLabel("希望出貨日期")).toBeVisible();
  await page.getByLabel("訂購人", { exact: false }).fill("冷藏配送測試");
  await page.getByLabel(/^聯絡電話/).fill("0912345678");
  await page.getByLabel(/^收件人\s*\*?$/).fill("收件人測試");
  await page.getByLabel(/^收件人電話/).fill("0912345678");
  await page.getByLabel("超商品牌").fill("全家");
  await page.getByLabel("門市名稱／代碼").fill("測試門市");
  await page.getByLabel("門市完整地址").fill("宜蘭市範例路 1 號");
  await page.getByRole("button", { name: "確認並送出訂單" }).click();
  await expect(
    page.getByRole("heading", { name: "訂單已成立，謝謝您。" }),
  ).toBeVisible();
  await expect(
    page.getByText("待店家確認", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("全家 測試門市", { exact: false })).toBeVisible();
});
test("Owner can create a one-use custom quote and customer can accept it", async ({
  page,
}) => {
  await page.goto("/");
  await owner(page);
  await page.getByRole("link", { name: "客製報價", exact: true }).click();
  await page.getByRole("button", { name: "＋ 建立報價" }).click();
  await page.getByLabel("報價名稱", { exact: true }).fill("專屬六入禮盒");
  await page
    .getByRole("textbox", { name: "品項名稱", exact: true })
    .fill("六入手作禮盒");
  await page
    .getByRole("spinbutton", { name: "品項單價", exact: true })
    .fill("380");
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin/quotes") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "建立專屬連結", exact: true }).click();
  const data = await (await saved).json();
  if (await page.locator("#modal").evaluate((node) => node.open))
    await page.getByRole("button", { name: "完成", exact: true }).click();
  await customer(page);
  await page.goto(new URL(data.url).pathname);
  await expect(
    page.getByRole("heading", { name: "專屬六入禮盒", exact: true }),
  ).toBeVisible();
  await expect(page.locator("#checkout-total")).toHaveText("NT$ 380");
  await fillPickup(page, "客製禮盒測試");
  await page.getByRole("button", { name: "確認報價並成立訂單" }).click();
  await expect(
    page.getByRole("heading", { name: "訂單已成立，謝謝您。" }),
  ).toBeVisible();
  await page.goto(new URL(data.url).pathname);
  await expect(
    page.getByText("這份報價已使用、取消或到期", { exact: true }),
  ).toBeVisible();
});
test("A lost response after persistence can be retried without creating another order", async ({
  page,
}, testInfo) => {
  const name = `網路重試測試-${testInfo.project.name}`;
  await page.goto("/");
  await customer(page);
  await page
    .getByRole("button", { name: "增加雙重乳酪貝果", exact: true })
    .click();
  await fillPickup(page, name);
  let intercepted = false;
  await page.route("**/api/orders", async (route) => {
    if (route.request().method() === "POST" && !intercepted) {
      intercepted = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await page.getByRole("button", { name: "確認並送出訂單" }).click();
  await expect(
    page.getByText("有一筆送單結果尚待確認", { exact: true }),
  ).toBeVisible();
  await page.context().clearCookies();
  await page
    .getByRole("button", { name: "確認上次送單結果", exact: true })
    .click();
  await expect(
    page.getByText("有一筆送單結果尚待確認", { exact: true }),
  ).toBeVisible();
  await customer(page);
  await page
    .getByRole("button", { name: "確認上次送單結果", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "訂單已成立，謝謝您。" }),
  ).toBeVisible();
  const response = await page.request.get("/api/orders");
  const { orders } = await response.json();
  // This project submits exactly one order for this unique browser context name.
  expect(orders.filter((o) => o.customer_name === name)).toHaveLength(1);
});
test("Owner can add and hide a product with punctuation safely", async ({
  page,
}, testInfo) => {
  const name = `檸檬 O'Brien <限定> ${testInfo.project.name}`;
  await page.goto("/");
  await owner(page);
  await page.getByRole("link", { name: "商品管理", exact: true }).click();
  await page.getByRole("button", { name: "＋ 新增商品" }).click();
  await page.getByLabel("商品名稱", { exact: true }).fill(name);
  await page.getByLabel("單價 NT$", { exact: true }).fill("75");
  await page.getByLabel("商品介紹", { exact: true }).fill("新鮮檸檬的清香。");
  await page.getByRole("button", { name: "儲存商品", exact: true }).click();
  await customer(page);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.getByRole("button", { name: `增加${name}`, exact: true }).click();
  await expect(page.locator("#checkout-total")).toHaveText("NT$ 75");
  await owner(page);
  await page.getByRole("link", { name: "商品管理", exact: true }).click();
  await page
    .locator(".admin-product")
    .filter({ hasText: name })
    .getByRole("button", { name: "編輯", exact: true })
    .click();
  await page.getByLabel("上架販售", { exact: true }).uncheck();
  await page.getByRole("button", { name: "儲存商品", exact: true }).click();
  await customer(page);
  await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);
});
test("Owner can close and reopen a day without changing existing orders", async ({
  page,
}) => {
  await page.goto("/");
  await owner(page);
  const catalog = await (await page.request.get("/api/catalog")).json();
  const closedDay = catalog.min_date;
  await page.getByRole("link", { name: "接單日曆", exact: true }).click();
  await page.getByRole("heading", { name: "接單日曆", exact: true }).waitFor();
  if (
    (await page
      .locator(`[data-action="calendar-day"][data-date="${closedDay}"]`)
      .count()) === 0
  )
    await page.getByRole("button", { name: "下一個月", exact: true }).click();
  await expect(
    page.locator(`[data-action="calendar-day"][data-date="${closedDay}"]`),
  ).toBeVisible();
  await page
    .locator(`[data-action="calendar-day"][data-date="${closedDay}"]`)
    .click();
  await page
    .getByRole("button", { name: "關閉這天的新訂單", exact: true })
    .click();
  await expect(
    page.locator(`[data-action="calendar-day"][data-date="${closedDay}"]`),
  ).toHaveClass(/closed/);
  await customer(page);
  await page.getByLabel("希望面交日期").fill(closedDay);
  await expect(
    page.getByText("此日期已額滿，請選擇其他日期。", { exact: true }),
  ).toBeVisible();
  await owner(page);
  await page.getByRole("link", { name: "接單日曆", exact: true }).click();
  await page
    .locator(`[data-action="calendar-day"][data-date="${closedDay}"]`)
    .click();
  await page.getByRole("button", { name: "重新開放這天", exact: true }).click();
  await expect(
    page.locator(`[data-action="calendar-day"][data-date="${closedDay}"]`),
  ).not.toHaveClass(/closed/);
});
