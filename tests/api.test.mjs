import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { processNotifications } from "../src/worker.js";
import { LocalDB } from "../scripts/local-db.mjs";
import { taipeiDate, customerDate } from "../src/domain.js";

async function fixture() {
  const db = new LocalDB();
  db.sqlite.prepare("UPDATE settings SET value='1' WHERE key='is_open'").run();
  db.sqlite
    .prepare("INSERT INTO products(id,name,price,updated_at) VALUES (?,?,?,?)")
    .run("p1", "O'Brien 原味", 50, new Date().toISOString());
  const env = { DB: db, ENVIRONMENT: "development", DEMO_MODE: "true" };
  const pending = [];
  async function call(
    path,
    {
      method = "GET",
      data,
      cookie = "",
      origin = "http://sweetroom.test",
      headers = {},
    } = {},
  ) {
    const request = new Request(`http://sweetroom.test/api${path}`, {
      method,
      headers: {
        Origin: origin,
        Cookie: cookie,
        ...(data ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    const response = await worker.fetch(request, env, {
      waitUntil: (promise) => pending.push(promise),
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0],
    };
  }
  const buyer = await call("/auth/demo", {
    method: "POST",
    data: { role: "customer" },
  });
  const admin = await call("/auth/demo", {
    method: "POST",
    data: { role: "admin" },
  });
  const order = (overrides) => ({
    customer_name: "測試客人",
    phone: "0912345678",
    requested_date: taipeiDate(Date.now(), 3),
    shipping_method: "pickup",
    shipping: { location: "宜蘭車站", time: "下午三點" },
    items: [{ product_id: "p1", quantity: 2, expected_price: 50 }],
    ...overrides,
  });
  const create = (
    overrides = {},
    key = crypto.randomUUID(),
    cookie = buyer.cookie,
  ) =>
    call("/orders", {
      method: "POST",
      cookie,
      data: order(overrides),
      headers: { "Idempotency-Key": key },
    });
  return {
    db,
    env,
    call,
    buyer,
    admin,
    order,
    create,
    async close() {
      await Promise.allSettled(pending);
      db.close();
    },
  };
}

test("Taipei calendar dates remain correct at 01:00 and midnight boundaries", () => {
  const instant = Date.parse("2026-07-10T01:00:00+08:00");
  assert.equal(taipeiDate(instant, 3), "2026-07-13");
  assert.equal(customerDate("2026-07-13", instant), "2026-07-13");
  assert.throws(() => customerDate("2026-07-12", instant));
  assert.throws(() => customerDate("2026-02-30", instant));
});
test("Login uses HttpOnly cookies; customer cannot access admin or forge identity", async () => {
  const f = await fixture();
  try {
    assert.equal(
      (await f.call("/admin/products", { cookie: f.buyer.cookie })).status,
      403,
    );
    assert.equal((await f.call("/orders")).status, 401);
    const result = await f.create({ line_user_id: "demo-admin" });
    assert.equal(result.status, 201);
    assert.equal(result.data.order.user_id, f.buyer.data.user.id);
    assert.equal(
      (
        await f.call(`/orders/${result.data.order.id}`, {
          cookie: f.admin.cookie,
        })
      ).status,
      404,
    );
    const token = f.buyer.cookie.split("=")[1];
    assert.equal(
      f.db.sqlite
        .prepare("SELECT token_hash FROM sessions WHERE token_hash=?")
        .get(token),
      undefined,
    );
  } finally {
    await f.close();
  }
});
test("Unsafe requests require same-origin and production cannot enable demo auth", async () => {
  const f = await fixture();
  try {
    assert.equal(
      (
        await f.call("/auth/demo", {
          method: "POST",
          data: { role: "admin" },
          origin: "https://other.example",
        })
      ).status,
      403,
    );
    f.env.ENVIRONMENT = "production";
    assert.equal(
      (await f.call("/auth/demo", { method: "POST", data: { role: "admin" } }))
        .status,
      503,
    );
    f.env.DEMO_MODE = "false";
    assert.equal(
      (await f.call("/auth/demo", { method: "POST", data: { role: "admin" } }))
        .status,
      401,
    );
  } finally {
    await f.close();
  }
});
test("Idempotent retries, including concurrent retries, create one order and one notice", async () => {
  const f = await fixture();
  try {
    const key = crypto.randomUUID();
    const [a, b] = await Promise.all([f.create({}, key), f.create({}, key)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 201]);
    assert.equal(a.data.order.id, b.data.order.id);
    assert.equal(
      f.db.sqlite.prepare("SELECT count(*) AS n FROM orders").get().n,
      1,
    );
    assert.equal(
      f.db.sqlite.prepare("SELECT count(*) AS n FROM notifications").get().n,
      1,
    );
    await f.call("/admin/settings", {
      method: "PATCH",
      cookie: f.admin.cookie,
      data: { is_open: false, notice: "" },
    });
    assert.equal(
      (await f.create({}, key)).status,
      200,
      "A successful order remains recoverable after store closure",
    );
  } finally {
    await f.close();
  }
});
test("Server rejects invalid quantities, stale prices, missing shipping data and early dates", async () => {
  const f = await fixture();
  try {
    for (const invalid of [
      { items: [{ product_id: "p1", quantity: -1, expected_price: 50 }] },
      { items: [{ product_id: "p1", quantity: 1.5, expected_price: 50 }] },
      { items: [{ product_id: "p1", quantity: 2, expected_price: 1 }] },
      { requested_date: taipeiDate(Date.now(), 2) },
      { requested_date: "" },
      { phone: "abc" },
      {
        shipping_method: "store",
        shipping: { recipient: "客人", phone: "0912345678" },
      },
      { shipping_method: "pickup", shipping: { location: "宜蘭" } },
      { shipping: null },
      { items: [null] },
      {
        items: [
          { product_id: "p1", quantity: 1, expected_price: 50 },
          { product_id: "p1", quantity: 1, expected_price: 50 },
        ],
      },
    ])
      assert.ok((await f.create(invalid)).status >= 400);
    assert.equal(
      f.db.sqlite.prepare("SELECT count(*) AS n FROM orders").get().n,
      0,
    );
    const accepted = await f.create();
    assert.equal(accepted.data.order.subtotal, 100);
  } finally {
    await f.close();
  }
});
test("Closed dates and closed shop are enforced by the write; existing orders survive", async () => {
  const f = await fixture();
  try {
    const existing = await f.create();
    const day = taipeiDate(Date.now(), 3);
    await f.call("/admin/calendar", {
      method: "POST",
      cookie: f.admin.cookie,
      data: { date: day, closed: true },
    });
    assert.equal((await f.create()).status, 409);
    assert.equal(
      (
        await f.call(`/orders/${existing.data.order.id}`, {
          cookie: f.buyer.cookie,
        })
      ).status,
      200,
    );
    await f.call("/admin/calendar", {
      method: "POST",
      cookie: f.admin.cookie,
      data: { date: day, closed: false },
    });
    assert.equal((await f.create()).status, 201);
  } finally {
    await f.close();
  }
});
test("Friendship is enforced by the server, not by a client-provided flag", async () => {
  const f = await fixture();
  try {
    f.db.sqlite
      .prepare("UPDATE sessions SET friend=0 WHERE user_id=?")
      .run(f.buyer.data.user.id);
    const result = await f.create({ friend: true });
    assert.equal(result.status, 403);
    assert.equal(result.data.code, "FRIEND_REQUIRED");
  } finally {
    await f.close();
  }
});
test("Date confirmation can precede payment, permits near dates, queues customer notification, and hides admin notes", async () => {
  const f = await fixture();
  try {
    const created = await f.create(),
      id = created.data.order.id;
    const patch = {
      version: 1,
      status: "confirmed",
      confirmed_date: taipeiDate(Date.now(), 1),
      payment_status: "unpaid",
      shipping_fee: 0,
      admin_note: "只給店家的內部備註",
      notify_customer: true,
    };
    const result = await f.call(`/admin/orders/${id}`, {
      method: "PATCH",
      cookie: f.admin.cookie,
      data: patch,
    });
    assert.equal(result.status, 200);
    assert.equal(result.data.order.payment_status, "unpaid");
    assert.equal(result.data.notification_queued, true);
    assert.equal(
      (
        await f.call(`/admin/orders/${id}`, {
          method: "PATCH",
          cookie: f.admin.cookie,
          data: patch,
        })
      ).status,
      409,
    );
    const customer = await f.call(`/orders/${id}`, { cookie: f.buyer.cookie });
    assert.equal(customer.data.order.confirmed_date, patch.confirmed_date);
    assert.equal("admin_note" in customer.data.order, false);
    assert.equal(customer.data.events.length, 2);
    await processNotifications(f.env);
    assert.ok(
      f.db.sqlite
        .prepare("SELECT count(*) AS n FROM notifications WHERE status='sent'")
        .get().n >= 1,
    );
  } finally {
    await f.close();
  }
});
test("Historical order keeps original price after product repricing or hiding", async () => {
  const f = await fixture();
  try {
    const created = await f.create();
    await f.call("/admin/products/p1", {
      method: "PATCH",
      cookie: f.admin.cookie,
      data: {
        name: "改名商品",
        price: 99,
        description: "",
        active: false,
        position: 0,
        image_url: "",
      },
    });
    const detail = await f.call(`/orders/${created.data.order.id}`, {
      cookie: f.buyer.cookie,
    });
    assert.equal(detail.data.order.items[0].price, 50);
    assert.equal(detail.data.order.items[0].name, "O'Brien 原味");
    assert.equal((await f.create()).status, 409);
  } finally {
    await f.close();
  }
});
test("Custom quote is authenticated, one-use, and saves its exact agreed price", async () => {
  const f = await fixture();
  try {
    const quote = await f.call("/admin/quotes", {
      method: "POST",
      cookie: f.admin.cookie,
      data: {
        title: "專屬禮盒",
        items: [{ name: "六入禮盒", quantity: 1, price: 380 }],
        note: "約定內容",
        expires_date: taipeiDate(Date.now(), 7),
      },
    });
    assert.equal(quote.status, 201);
    const token = quote.data.url.split("/").pop();
    assert.equal((await f.call(`/quotes/${token}`)).status, 401);
    const first = await f.create({ quote_token: token, items: [] });
    assert.equal(first.status, 201);
    assert.equal(first.data.order.subtotal, 380);
    assert.equal((await f.create({ quote_token: token })).status, 409);
    assert.equal(
      (await f.call(`/quotes/${token}`, { cookie: f.buyer.cookie })).status,
      410,
    );
    const bound = await f.call("/admin/quotes", {
      method: "POST",
      cookie: f.admin.cookie,
      data: {
        title: "指定顧客",
        items: [{ name: "蛋糕", quantity: 1, price: 500 }],
        expires_date: taipeiDate(Date.now(), 7),
        recipient_user_id: f.admin.data.user.id,
      },
    });
    const boundToken = bound.data.url.split("/").pop();
    assert.equal((await f.create({ quote_token: boundToken })).status, 403);
  } finally {
    await f.close();
  }
});
test("Store delivery requires recipient and complete shop information, with shipping fee pending", async () => {
  const f = await fixture();
  try {
    const result = await f.create({
      shipping_method: "store",
      shipping: {
        recipient: "收件人",
        phone: "0912345678",
        chain: "全家",
        branch: "宜蘭範例門市",
        address: "宜蘭市範例路 1 號",
      },
    });
    assert.equal(result.status, 201);
    assert.equal(result.data.order.shipping_fee, null);
    assert.equal(result.data.order.shipping.chain, "全家");
  } finally {
    await f.close();
  }
});
test("Saving pending-order notes does not silently confirm a date; product identity survives admin edits", async () => {
  const f = await fixture();
  try {
    const created = await f.create(),
      id = created.data.order.id;
    const updated = await f.call(`/admin/orders/${id}`, {
      method: "PATCH",
      cookie: f.admin.cookie,
      data: {
        version: 1,
        status: "pending_date",
        confirmed_date: taipeiDate(Date.now(), 3),
        payment_status: "unpaid",
        shipping_fee: 0,
        admin_note: "先記錄需求",
        items: [
          { product_id: "p1", name: "O'Brien 原味", price: 50, quantity: 3 },
        ],
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.order.confirmed_date, null);
    assert.equal(updated.data.order.items[0].product_id, "p1");
    assert.equal(updated.data.order.subtotal, 150);
  } finally {
    await f.close();
  }
});
test("LINE access tokens must match the configured channel, and backend verifies profile and friendship", async () => {
  const f = await fixture(),
    originalFetch = globalThis.fetch;
  try {
    f.env.ENVIRONMENT = "production";
    f.env.DEMO_MODE = "false";
    f.env.LIFF_ID = "test-liff";
    f.env.LINE_LOGIN_CHANNEL_ID = "right-channel";
    let channel = "wrong-channel";
    globalThis.fetch = async (url) =>
      new Response(
        JSON.stringify(
          String(url).includes("/verify?")
            ? { client_id: channel, expires_in: 600 }
            : String(url).includes("/v2/profile")
              ? { userId: "verified-user", displayName: "已驗證顧客" }
              : { friendFlag: true },
        ),
        { headers: { "Content-Type": "application/json" } },
      );
    assert.equal(
      (
        await f.call("/auth/line", {
          method: "POST",
          data: { access_token: "fake-test-token" },
        })
      ).status,
      401,
    );
    channel = "right-channel";
    const result = await f.call("/auth/line", {
      method: "POST",
      data: { access_token: "fake-test-token", line_user_id: "forged" },
    });
    assert.equal(result.status, 200);
    assert.equal(result.data.user.friend, true);
    assert.equal(
      f.db.sqlite
        .prepare("SELECT line_user_id FROM users WHERE id=?")
        .get(result.data.user.id).line_user_id,
      "verified-user",
    );
    assert.equal(result.cookie.includes("sr_session="), true);
  } finally {
    globalThis.fetch = originalFetch;
    await f.close();
  }
});
