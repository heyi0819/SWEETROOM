import {
  AppError,
  statuses,
  shippingNames,
  taipeiDate,
  text,
  integer,
  date,
  customerDate,
  phone,
  shipping,
  quoteItems,
  subtotal,
  parseOrder,
} from "./domain.js";

const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const adminIds = (env) =>
  (env.ADMIN_LINE_USER_IDS || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const demo = (env) =>
  env.ENVIRONMENT === "development" && env.DEMO_MODE === "true";
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
const all = async (env, sql, ...args) =>
  (
    await env.DB.prepare(sql)
      .bind(...args)
      .all()
  ).results;
const first = (env, sql, ...args) =>
  env.DB.prepare(sql)
    .bind(...args)
    .first();
const run = (env, sql, ...args) =>
  env.DB.prepare(sql)
    .bind(...args)
    .run();
const stmt = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
async function hash(value) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
async function body(request) {
  if (!(request.headers.get("content-type") || "").includes("application/json"))
    throw new AppError(415, "請使用 JSON 格式");
  if (Number(request.headers.get("content-length") || 0) > 32768)
    throw new AppError(413, "資料過大");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > 32768)
    throw new AppError(413, "資料過大");
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value;
  } catch {
    throw new AppError(400, "資料格式錯誤");
  }
}
function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (origin !== new URL(request.url).origin)
    throw new AppError(403, "請從訂購網站操作", "ORIGIN_REQUIRED");
}
async function actor(request, env, requireAdmin = false) {
  const token = /(?:^|;\s*)sr_session=([a-f0-9]{64})(?:;|$)/.exec(
    request.headers.get("cookie") || "",
  )?.[1];
  const user = token
    ? await first(
        env,
        `SELECT users.*, sessions.friend FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?`,
        await hash(token),
        now(),
      )
    : null;
  if (!user) throw new AppError(401, "請先登入 LINE", "LOGIN_REQUIRED");
  user.admin =
    adminIds(env).includes(user.line_user_id) ||
    (demo(env) && user.line_user_id === "demo-admin");
  if (requireAdmin && !user.admin)
    throw new AppError(403, "此帳號沒有管理權限");
  return user;
}
async function sessionResponse(request, env, lineId, displayName, friend) {
  const existing = await first(
    env,
    "SELECT * FROM users WHERE line_user_id=?",
    lineId,
  );
  const userId = existing?.id || uid();
  await run(
    env,
    `INSERT INTO users (id,line_user_id,display_name,created_at) VALUES (?,?,?,?) ON CONFLICT(line_user_id) DO UPDATE SET display_name=excluded.display_name`,
    userId,
    lineId,
    displayName,
    now(),
  );
  // Read again so simultaneous first logins share the persisted user ID.
  const persisted = await first(
    env,
    "SELECT * FROM users WHERE line_user_id=?",
    lineId,
  );
  const token = randomToken();
  await env.DB.batch([
    stmt(env, "DELETE FROM sessions WHERE expires_at<?", now()),
    stmt(
      env,
      "INSERT INTO sessions (token_hash,user_id,friend,expires_at) VALUES (?,?,?,?)",
      await hash(token),
      persisted.id,
      friend ? 1 : 0,
      new Date(Date.now() + 3600000).toISOString(),
    ),
  ]);
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return json(
    {
      user: {
        id: persisted.id,
        display_name: displayName,
        friend: !!friend,
        admin:
          adminIds(env).includes(lineId) ||
          (demo(env) && lineId === "demo-admin"),
      },
    },
    200,
    {
      "Set-Cookie": `sr_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600${secure}`,
    },
  );
}
async function lineFetch(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new AppError(503, "LINE 暫時無法連線，請稍後再試");
  }
  if (!response.ok)
    throw new AppError(401, "LINE 登入已失效，請重新登入", "LINE_AUTH_FAILED");
  return response.json();
}
async function login(request, env) {
  const input = await body(request);
  if (!env.LINE_LOGIN_CHANNEL_ID || !env.LIFF_ID)
    throw new AppError(503, "LINE 尚未完成設定，請聯絡店家");
  const accessToken = text(input.access_token, 4096, true);
  const verify = await lineFetch(
    `https://api.line.me/oauth2/v2.1/verify?access_token=${encodeURIComponent(accessToken)}`,
  );
  if (
    String(verify.client_id) !== String(env.LINE_LOGIN_CHANNEL_ID) ||
    verify.expires_in <= 0
  )
    throw new AppError(401, "LINE 登入來源不符");
  const headers = { Authorization: `Bearer ${accessToken}` };
  const [profile, friendship] = await Promise.all([
    lineFetch("https://api.line.me/v2/profile", { headers }),
    lineFetch("https://api.line.me/friendship/v1/status", { headers }),
  ]);
  if (!profile.userId || !profile.displayName)
    throw new AppError(401, "無法確認 LINE 身分");
  return sessionResponse(
    request,
    env,
    profile.userId,
    profile.displayName,
    friendship.friendFlag === true,
  );
}
async function catalog(env) {
  const [settings, products, closed] = await Promise.all([
    all(env, "SELECT * FROM settings"),
    all(env, "SELECT * FROM products WHERE active=1 ORDER BY position, name"),
    all(
      env,
      "SELECT * FROM closed_dates WHERE date>=? ORDER BY date",
      taipeiDate(),
    ),
  ]);
  const values = Object.fromEntries(settings.map((x) => [x.key, x.value]));
  return json({
    products,
    is_open: values.is_open === "1",
    notice: values.notice || "",
    closed_dates: closed,
    today: taipeiDate(),
    min_date: taipeiDate(Date.now(), 3),
    max_date: taipeiDate(Date.now(), 180),
  });
}
function notificationStatement(
  env,
  id,
  orderId,
  recipient,
  message,
  guard = null,
) {
  const sql = `INSERT OR IGNORE INTO notifications (id,order_id,recipient,message,retry_key,next_at,created_at)
    SELECT ?,?,?,?,?,?,? FROM orders WHERE id=?${guard ? ` AND version=${Number(guard)}` : ""}`;
  return stmt(
    env,
    sql,
    id,
    orderId,
    recipient,
    message,
    uid(),
    now(),
    now(),
    orderId,
  );
}
function appUrl(request, env) {
  return (env.APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}
function queueWork(ctx, env) {
  ctx.waitUntil(
    processNotifications(env).catch(() =>
      console.error("Background notification processing failed"),
    ),
  );
}

async function createOrder(request, env, ctx, user) {
  if (!user.friend)
    throw new AppError(
      403,
      "請先加入官方 LINE 好友，再重新確認",
      "FRIEND_REQUIRED",
    );
  const input = await body(request);
  const key = text(request.headers.get("idempotency-key"), 80, true);
  if (!/^[\w-]{16,80}$/.test(key))
    throw new AppError(400, "訂單識別碼無效，請重新開啟訂購頁");
  const previous = await first(
    env,
    "SELECT * FROM orders WHERE user_id=? AND idempotency_key=?",
    user.id,
    key,
  );
  if (previous) return json({ order: parseOrder(previous), replayed: true });
  const requested = customerDate(input.requested_date);
  const customerName = text(input.customer_name, 60, true);
  const customerPhone = phone(input.phone);
  const method = input.shipping_method;
  const shippingDetails = shipping(method, input.shipping);
  const note = text(input.note, 1000);
  let quote = null,
    items,
    catalogGuards = [],
    catalogArgs = [];
  if (input.quote_token) {
    quote = await first(
      env,
      "SELECT * FROM quotes WHERE token=?",
      text(input.quote_token, 100, true),
    );
    if (!quote || quote.status !== "offered" || quote.expires_at <= now())
      throw new AppError(409, "這份報價已使用、取消或到期");
    if (quote.recipient_user_id && quote.recipient_user_id !== user.id)
      throw new AppError(403, "這份報價專屬於另一位顧客");
    items = quoteItems(JSON.parse(quote.items_json));
  } else {
    if (
      !Array.isArray(input.items) ||
      input.items.length < 1 ||
      input.items.length > 40
    )
      throw new AppError(400, "請至少選擇一個商品");
    if (
      input.items.some((item) => !item || typeof item.product_id !== "string")
    )
      throw new AppError(400, "商品資料不完整");
    if (
      new Set(input.items.map((x) => x.product_id)).size !== input.items.length
    )
      throw new AppError(400, "商品不可重複");
    const products = await all(env, "SELECT * FROM products WHERE active=1");
    items = input.items.map((item) => {
      const product = products.find((p) => p.id === item.product_id);
      if (!product)
        throw new AppError(409, "部分商品已下架，請更新菜單", "MENU_CHANGED");
      if (item.expected_price !== product.price)
        throw new AppError(
          409,
          "商品價格已更新，請確認最新金額後再送出",
          "MENU_CHANGED",
        );
      catalogGuards.push(
        "EXISTS (SELECT 1 FROM products WHERE id=? AND active=1 AND price=?)",
      );
      catalogArgs.push(product.id, product.price);
      return {
        product_id: product.id,
        name: product.name,
        price: product.price,
        quantity: integer(item.quantity, 1, 999),
      };
    });
  }
  const total = subtotal(items);
  const id = uid(),
    created = now();
  const orderNo = `SR${taipeiDate().replaceAll("-", "")}-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
  const guards = [
    "EXISTS (SELECT 1 FROM settings WHERE key='is_open' AND value='1')",
    "NOT EXISTS (SELECT 1 FROM closed_dates WHERE date=?)",
    ...catalogGuards,
  ];
  const guardArgs = [requested, ...catalogArgs];
  if (quote) {
    guards.push(
      "EXISTS (SELECT 1 FROM quotes WHERE id=? AND status='offered' AND expires_at>?)",
    );
    guardArgs.push(quote.id, created);
  }
  const sql = `INSERT INTO orders (id,order_no,user_id,source,quote_id,idempotency_key,customer_name,phone,requested_date,shipping_method,shipping_json,items_json,subtotal,shipping_fee,note,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guards.join(" AND ")} ON CONFLICT DO NOTHING`;
  const statements = [
    stmt(
      env,
      sql,
      id,
      orderNo,
      user.id,
      quote ? "quote" : "standard",
      quote?.id || null,
      key,
      customerName,
      customerPhone,
      requested,
      method,
      JSON.stringify(shippingDetails),
      JSON.stringify(items),
      total,
      method === "pickup" ? 0 : null,
      note,
      created,
      created,
      ...guardArgs,
    ),
    stmt(
      env,
      `INSERT INTO order_events SELECT ?,id,?,? FROM orders WHERE id=?`,
      uid(),
      "訂單已成立，等待店家確認日期",
      created,
      id,
    ),
  ];
  if (quote)
    statements.push(
      stmt(
        env,
        `UPDATE quotes SET status='accepted' WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=?)`,
        quote.id,
        id,
      ),
    );
  const recipients = demo(env)
    ? ["demo-admin"]
    : (env.ADMIN_NOTIFY_LINE_USER_IDS || env.ADMIN_LINE_USER_IDS || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
  for (const recipient of recipients)
    statements.push(
      notificationStatement(
        env,
        `${id}:new:${recipient}`,
        id,
        recipient,
        `暖甜間有新訂單\n${orderNo}\n訂購人：${customerName}\n希望${method === "pickup" ? "面交" : "出貨"}日：${requested}\n商品小計：NT$${total}\n請確認日期：${appUrl(request, env)}/admin/orders/${id}`,
      ),
    );
  await env.DB.batch(statements);
  const saved = await first(
    env,
    "SELECT * FROM orders WHERE user_id=? AND idempotency_key=?",
    user.id,
    key,
  );
  if (!saved)
    throw new AppError(
      409,
      "日期剛被關閉、商品已更新或報價已使用，請重新確認",
      "AVAILABILITY_CHANGED",
    );
  queueWork(ctx, env);
  return json(
    { order: parseOrder(saved), replayed: saved.id !== id },
    saved.id === id ? 201 : 200,
  );
}

async function orderDetail(request, env, user, orderId, admin = false) {
  const row = await first(
    env,
    `SELECT * FROM orders WHERE id=?${admin ? "" : " AND user_id=?"}`,
    ...[orderId, ...(admin ? [] : [user.id])],
  );
  if (!row) throw new AppError(404, "找不到訂單");
  const events = await all(
    env,
    "SELECT message,created_at FROM order_events WHERE order_id=? ORDER BY created_at,id",
    orderId,
  );
  const notifications = admin
    ? await all(
        env,
        "SELECT id,status,attempts,last_error,created_at FROM notifications WHERE order_id=? ORDER BY created_at",
        orderId,
      )
    : undefined;
  return json({
    order: parseOrder(row, admin),
    events,
    ...(admin ? { notifications } : {}),
  });
}
const transitions = {
  pending_date: ["pending_date", "confirmed", "cancelled"],
  confirmed: ["confirmed", "making", "cancelled"],
  making: ["making", "shipped", "completed", "cancelled"],
  shipped: ["shipped", "completed"],
  completed: ["completed"],
  cancelled: ["cancelled"],
};
async function updateOrder(request, env, ctx, orderId) {
  const input = await body(request);
  const old = await first(env, "SELECT * FROM orders WHERE id=?", orderId);
  if (!old) throw new AppError(404, "找不到訂單");
  integer(input.version, 1);
  if (input.version !== old.version)
    throw new AppError(
      409,
      "訂單剛被更新，請重新載入後操作",
      "VERSION_CONFLICT",
    );
  const status = input.status || old.status;
  if (!transitions[old.status]?.includes(status))
    throw new AppError(400, "請依序更新訂單進度");
  const confirmedDate =
    status !== "pending_date" && input.confirmed_date
      ? date(input.confirmed_date)
      : null;
  if (!["pending_date", "cancelled"].includes(status) && !confirmedDate)
    throw new AppError(400, "請先確認交貨或出貨日期");
  if (
    confirmedDate &&
    confirmedDate < taipeiDate() &&
    confirmedDate !== old.confirmed_date
  )
    throw new AppError(400, "確認日期不可早於今天");
  const payment = input.payment_status;
  if (!["unpaid", "paid"].includes(payment))
    throw new AppError(400, "付款狀態無效");
  const fee =
    input.shipping_fee === null || input.shipping_fee === ""
      ? null
      : integer(input.shipping_fee, 0, 100000);
  const details = shipping(
    old.shipping_method,
    input.shipping || JSON.parse(old.shipping_json),
  );
  const adminNote = text(input.admin_note, 2000),
    tracking = text(input.tracking_number, 100);
  const customerName = text(input.customer_name ?? old.customer_name, 60, true),
    customerPhone = phone(input.phone ?? old.phone);
  const originalItems = JSON.parse(old.items_json);
  const items = input.items
    ? quoteItems(input.items).map((item, index) => {
        const productId = input.items[index].product_id;
        return productId &&
          originalItems.some((original) => original.product_id === productId)
          ? { ...item, product_id: productId }
          : item;
      })
    : originalItems;
  const total = subtotal(items);
  const updated = now(),
    version = old.version + 1;
  const notify = input.notify_customer === true;
  if (
    notify &&
    (!confirmedDate || ["pending_date", "cancelled"].includes(status))
  )
    throw new AppError(400, "確認日期後才能發送日期確認通知");
  const statusNames = {
    pending_date: "待確認日期",
    confirmed: "日期已確認",
    making: "製作中",
    shipped: "已出貨",
    completed: "已完成",
    cancelled: "已取消",
  };
  const summary = `${statusNames[status]}${confirmedDate ? ` · ${confirmedDate}` : ""}${payment === "paid" ? " · 已付款" : ""}${notify ? " · 已排入日期確認通知" : ""}`;
  const statements = [
    stmt(
      env,
      `UPDATE orders SET status=?,payment_status=?,confirmed_date=?,shipping_fee=?,shipping_json=?,admin_note=?,tracking_number=?,customer_name=?,phone=?,items_json=?,subtotal=?,updated_at=?,version=? WHERE id=? AND version=?`,
      status,
      payment,
      confirmedDate,
      fee,
      JSON.stringify(details),
      adminNote,
      tracking,
      customerName,
      customerPhone,
      JSON.stringify(items),
      total,
      updated,
      version,
      orderId,
      input.version,
    ),
    stmt(
      env,
      "INSERT OR IGNORE INTO order_events SELECT ?,id,?,? FROM orders WHERE id=? AND version=?",
      `${orderId}:v${version}`,
      summary,
      updated,
      orderId,
      version,
    ),
  ];
  if (notify) {
    const owner = await first(
      env,
      "SELECT line_user_id FROM users WHERE id=?",
      old.user_id,
    );
    const delivery =
      old.shipping_method === "pickup"
        ? `面交地點：${details.location}\n時間：${details.time}`
        : `配送方式：${shippingNames[old.shipping_method]}\n實際到貨依物流作業為準，可能另需 1–2 天或更久。`;
    statements.push(
      notificationStatement(
        env,
        `${orderId}:date:${version}`,
        orderId,
        owner.line_user_id,
        `暖甜間已為您確認日期\n${old.order_no}\n${old.shipping_method === "pickup" ? "面交" : "出貨"}日：${confirmedDate}\n${delivery}\n商品小計：NT$${total}\n${fee === null ? "運費另計，將私訊告知" : `運費：NT$${fee}`}\n查看訂單：${appUrl(request, env)}/orders/${orderId}`,
        version,
      ),
    );
  }
  const results = await env.DB.batch(statements);
  if (!results[0].meta.changes)
    throw new AppError(409, "訂單剛被更新，請重新載入", "VERSION_CONFLICT");
  queueWork(ctx, env);
  return json({
    order: parseOrder(
      await first(env, "SELECT * FROM orders WHERE id=?", orderId),
      true,
    ),
    notification_queued: notify,
  });
}

async function saveProduct(request, env, id = null) {
  const input = await body(request);
  const name = text(input.name, 100, true),
    description = text(input.description, 800),
    price = integer(input.price, 0, 100000);
  const image = text(input.image_url, 1500);
  if (image) {
    let url;
    try {
      url = new URL(image);
    } catch {
      throw new AppError(400, "圖片網址無效");
    }
    if (url.protocol !== "https:")
      throw new AppError(400, "圖片請使用 HTTPS 網址");
  }
  const active = input.active === true ? 1 : 0,
    position = integer(input.position ?? 0, 0, 9999);
  if (id) {
    const result = await run(
      env,
      "UPDATE products SET name=?,description=?,price=?,active=?,position=?,image_url=?,updated_at=? WHERE id=?",
      name,
      description,
      price,
      active,
      position,
      image,
      now(),
      id,
    );
    if (!result.meta.changes) throw new AppError(404, "找不到商品");
  } else {
    id = uid();
    await run(
      env,
      "INSERT INTO products (id,name,description,price,active,position,image_url,updated_at) VALUES (?,?,?,?,?,?,?,?)",
      id,
      name,
      description,
      price,
      active,
      position,
      image,
      now(),
    );
  }
  return json(
    { product: await first(env, "SELECT * FROM products WHERE id=?", id) },
    200,
  );
}
async function getQuote(env, user, token) {
  const quote = await first(env, "SELECT * FROM quotes WHERE token=?", token);
  if (
    !quote ||
    (quote.recipient_user_id && quote.recipient_user_id !== user.id)
  )
    throw new AppError(404, "找不到這份報價");
  if (quote.status !== "offered" || quote.expires_at <= now())
    throw new AppError(410, "這份報價已使用、取消或到期");
  return json({
    quote: {
      title: quote.title,
      items: JSON.parse(quote.items_json),
      note: quote.note,
      expires_at: quote.expires_at,
      token: quote.token,
    },
  });
}
async function createQuote(request, env) {
  const input = await body(request);
  const items = quoteItems(input.items),
    title = text(input.title, 100, true),
    note = text(input.note, 1000);
  const expires = date(input.expires_date);
  if (expires < taipeiDate()) throw new AppError(400, "報價到期日不可早於今天");
  const recipient = input.recipient_user_id || null;
  if (
    recipient &&
    !(await first(env, "SELECT id FROM users WHERE id=?", recipient))
  )
    throw new AppError(400, "找不到指定顧客");
  const id = uid(),
    token = randomToken();
  await run(
    env,
    "INSERT INTO quotes (id,token,title,items_json,note,recipient_user_id,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)",
    id,
    token,
    title,
    JSON.stringify(items),
    note,
    recipient,
    `${expires}T15:59:59.999Z`,
    now(),
  );
  return json({ id, url: `${appUrl(request, env)}/quote/${token}` }, 201);
}

export async function processNotifications(env) {
  const time = now();
  const pending = await all(
    env,
    `SELECT * FROM notifications WHERE (status='pending' AND next_at<=?) OR (status='sending' AND locked_until<?) ORDER BY created_at LIMIT 10`,
    time,
    time,
  );
  for (const job of pending) {
    const locked = await run(
      env,
      `UPDATE notifications SET status='sending',locked_until=? WHERE id=? AND ((status='pending' AND next_at<=?) OR (status='sending' AND locked_until<?))`,
      new Date(Date.now() + 30000).toISOString(),
      job.id,
      time,
      time,
    );
    if (!locked.meta.changes) continue;
    try {
      if (!demo(env)) {
        if (!env.LINE_CHANNEL_ACCESS_TOKEN)
          throw new Error("尚未設定 LINE 通知憑證");
        const response = await fetch(
          "https://api.line.me/v2/bot/message/push",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`,
              "Content-Type": "application/json",
              "X-Line-Retry-Key": job.retry_key,
            },
            body: JSON.stringify({
              to: job.recipient,
              messages: [{ type: "text", text: job.message }],
            }),
            signal: AbortSignal.timeout(8000),
          },
        );
        // LINE returns 409 with an accepted request ID when this retry key was already delivered.
        if (
          !response.ok &&
          !(
            response.status === 409 &&
            response.headers.get("x-line-accepted-request-id")
          )
        )
          throw new Error(`LINE 回應 ${response.status}`);
      }
      await run(
        env,
        "UPDATE notifications SET status='sent',attempts=attempts+1,last_error='',locked_until=NULL WHERE id=?",
        job.id,
      );
    } catch (error) {
      const attempts = job.attempts + 1;
      await run(
        env,
        "UPDATE notifications SET status=?,attempts=?,next_at=?,locked_until=NULL,last_error=? WHERE id=?",
        attempts >= 8 ? "failed" : "pending",
        attempts,
        new Date(
          Date.now() + Math.min(3600, 30 * 2 ** attempts) * 1000,
        ).toISOString(),
        String(error.message).slice(0, 150),
        job.id,
      );
    }
  }
}

async function route(request, env, ctx) {
  const url = new URL(request.url),
    path = url.pathname.replace(/\/$/, ""),
    method = request.method;
  if (env.DEMO_MODE === "true" && env.ENVIRONMENT !== "development")
    throw new AppError(503, "正式環境不可啟用示範登入");
  if (!["GET", "HEAD"].includes(method)) sameOrigin(request);
  if (path === "/api/config" && method === "GET")
    return json({
      demo: demo(env),
      liff_id: env.LIFF_ID || "",
      add_friend_url: env.LINE_ADD_FRIEND_URL || "",
      line_ready: !!env.LIFF_ID && !!env.LINE_LOGIN_CHANNEL_ID,
    });
  if (path === "/api/catalog" && method === "GET") return catalog(env);
  if (path === "/api/auth/line" && method === "POST")
    return login(request, env);
  if (path === "/api/auth/demo" && method === "POST" && demo(env)) {
    const input = await body(request),
      owner = input.role === "admin";
    return sessionResponse(
      request,
      env,
      owner ? "demo-admin" : "demo-customer",
      owner ? "店長示範帳號" : "甜點愛好者",
      true,
    );
  }
  if (path === "/api/auth/logout" && method === "POST") {
    const token = /(?:^|;\s*)sr_session=([a-f0-9]{64})/.exec(
      request.headers.get("cookie") || "",
    )?.[1];
    if (token)
      await run(
        env,
        "DELETE FROM sessions WHERE token_hash=?",
        await hash(token),
      );
    return json({ ok: true }, 200, {
      "Set-Cookie": "sr_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    });
  }
  if (path === "/api/session" && method === "GET") {
    try {
      const user = await actor(request, env);
      return json({
        user: {
          id: user.id,
          display_name: user.display_name,
          friend: !!user.friend,
          admin: user.admin,
        },
      });
    } catch (error) {
      if (error.status === 401) return json({ user: null });
      throw error;
    }
  }
  const isAdmin = path.startsWith("/api/admin/");
  const user = await actor(request, env, isAdmin);
  if (path === "/api/orders" && method === "POST")
    return createOrder(request, env, ctx, user);
  if (path === "/api/orders" && method === "GET")
    return json({
      orders: (
        await all(
          env,
          "SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 200",
          user.id,
        )
      ).map((x) => parseOrder(x)),
    });
  let match;
  if ((match = /^\/api\/orders\/([\w-]+)$/.exec(path)) && method === "GET")
    return orderDetail(request, env, user, match[1]);
  if (
    (match = /^\/api\/quotes\/([a-f0-9]{64})$/.exec(path)) &&
    method === "GET"
  )
    return getQuote(env, user, match[1]);
  if (path === "/api/admin/orders" && method === "GET") {
    const status = url.searchParams.get("status"),
      q = (url.searchParams.get("q") || "").slice(0, 100),
      on = url.searchParams.get("date");
    const conditions = [],
      args = [];
    if (status && statuses.includes(status)) {
      conditions.push("status=?");
      args.push(status);
    }
    if (q) {
      conditions.push(
        "(customer_name LIKE ? ESCAPE '\\' OR order_no LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\')",
      );
      const escaped = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
      args.push(escaped, escaped, escaped);
    }
    if (on) {
      date(on);
      conditions.push("COALESCE(confirmed_date,requested_date)=?");
      args.push(on);
    }
    return json({
      orders: (
        await all(
          env,
          `SELECT * FROM orders${conditions.length ? " WHERE " + conditions.join(" AND ") : ""} ORDER BY created_at DESC LIMIT 300`,
          ...args,
        )
      ).map((x) => parseOrder(x, true)),
      counts: await all(
        env,
        "SELECT status,COUNT(*) AS count FROM orders GROUP BY status",
      ),
    });
  }
  if ((match = /^\/api\/admin\/orders\/([\w-]+)$/.exec(path))) {
    if (method === "GET")
      return orderDetail(request, env, user, match[1], true);
    if (method === "PATCH") return updateOrder(request, env, ctx, match[1]);
  }
  if (
    (match = /^\/api\/admin\/notifications\/([^/]+)\/retry$/.exec(path)) &&
    method === "POST"
  ) {
    const result = await run(
      env,
      "UPDATE notifications SET status='pending',attempts=0,next_at=?,locked_until=NULL WHERE id=? AND status IN ('failed','pending')",
      now(),
      decodeURIComponent(match[1]),
    );
    if (!result.meta.changes)
      throw new AppError(409, "此通知已送出或正在傳送，不需重送");
    queueWork(ctx, env);
    return json({ ok: true });
  }
  if (path === "/api/admin/products") {
    if (method === "GET")
      return json({
        products: await all(
          env,
          "SELECT * FROM products ORDER BY position,name",
        ),
      });
    if (method === "POST") return saveProduct(request, env);
  }
  if (
    (match = /^\/api\/admin\/products\/([\w-]+)$/.exec(path)) &&
    method === "PATCH"
  )
    return saveProduct(request, env, match[1]);
  if (path === "/api/admin/calendar" && method === "GET")
    return json({
      closed_dates: await all(env, "SELECT * FROM closed_dates ORDER BY date"),
      daily: await all(
        env,
        "SELECT COALESCE(confirmed_date,requested_date) AS date,COUNT(*) AS count FROM orders WHERE status!='cancelled' GROUP BY COALESCE(confirmed_date,requested_date)",
      ),
    });
  if (path === "/api/admin/calendar" && method === "POST") {
    const input = await body(request),
      day = date(input.date);
    if (input.closed === true)
      await run(
        env,
        "INSERT INTO closed_dates(date,note) VALUES (?,?) ON CONFLICT(date) DO UPDATE SET note=excluded.note",
        day,
        text(input.note, 100),
      );
    else await run(env, "DELETE FROM closed_dates WHERE date=?", day);
    return json({ ok: true });
  }
  if (path === "/api/admin/settings") {
    if (method === "GET")
      return json({
        settings: Object.fromEntries(
          (await all(env, "SELECT * FROM settings")).map((x) => [
            x.key,
            x.value,
          ]),
        ),
      });
    if (method === "PATCH") {
      const input = await body(request);
      if (typeof input.is_open !== "boolean")
        throw new AppError(400, "營業狀態無效");
      await env.DB.batch([
        stmt(
          env,
          "UPDATE settings SET value=? WHERE key='is_open'",
          input.is_open ? "1" : "0",
        ),
        stmt(
          env,
          "UPDATE settings SET value=? WHERE key='notice'",
          text(input.notice, 300),
        ),
      ]);
      return json({ ok: true });
    }
  }
  if (path === "/api/admin/customers" && method === "GET")
    return json({
      customers: await all(
        env,
        "SELECT id,display_name FROM users ORDER BY display_name LIMIT 500",
      ),
    });
  if (path === "/api/admin/quotes") {
    if (method === "POST") return createQuote(request, env);
    if (method === "GET")
      return json({
        quotes: (
          await all(
            env,
            "SELECT quotes.*,users.display_name AS recipient_name FROM quotes LEFT JOIN users ON users.id=quotes.recipient_user_id ORDER BY created_at DESC LIMIT 200",
          )
        ).map((q) => ({
          ...q,
          items: JSON.parse(q.items_json),
          items_json: undefined,
          url: `${appUrl(request, env)}/quote/${q.token}`,
        })),
      });
  }
  if (
    (match = /^\/api\/admin\/quotes\/([\w-]+)\/cancel$/.exec(path)) &&
    method === "POST"
  ) {
    const result = await run(
      env,
      "UPDATE quotes SET status='cancelled' WHERE id=? AND status='offered'",
      match[1],
    );
    if (!result.meta.changes)
      throw new AppError(409, "已接受或取消的報價無法再次取消");
    return json({ ok: true });
  }
  throw new AppError(404, "找不到此功能");
}
export default {
  async fetch(request, env, ctx) {
    if (!new URL(request.url).pathname.startsWith("/api/"))
      return env.ASSETS.fetch(request);
    try {
      return await route(request, env, ctx);
    } catch (error) {
      if (!(error instanceof AppError))
        console.error("Request failed:", error.name || "UnknownError");
      return json(
        {
          error:
            error instanceof AppError
              ? error.message
              : "系統暫時無法完成操作，請保留畫面後重試",
          code: error.code || "SERVER_ERROR",
        },
        error.status || 500,
      );
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(processNotifications(env));
    ctx.waitUntil(run(env, "DELETE FROM sessions WHERE expires_at<?", now()));
  },
};
