const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (value) => new Intl.NumberFormat("zh-TW").format(value || 0);
const statusNames = {
  pending_date: "待確認日期",
  confirmed: "日期已確認",
  making: "製作中",
  shipped: "已出貨",
  completed: "已完成",
  cancelled: "已取消",
};
const shippingNames = {
  pickup: "宜蘭面交",
  store: "冷藏店到店",
  courier: "宅急便",
};
const time = (value) =>
  new Date(value).toLocaleString("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
function readStorage(storage, key, fallback) {
  try {
    return JSON.parse(storage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeStorage(storage, key, value) {
  try {
    value === null
      ? storage.removeItem(key)
      : storage.setItem(key, JSON.stringify(value));
  } catch {
    /* Browsing still works when storage is unavailable. */
  }
}
let savedCart = readStorage(localStorage, "sr_cart_v1", {});
if (!savedCart || typeof savedCart !== "object" || Array.isArray(savedCart))
  savedCart = {};
const app = {
  config: {},
  user: null,
  catalog: null,
  cart: Object.fromEntries(
    Object.entries(savedCart).filter(
      ([id, q]) =>
        typeof id === "string" && Number.isInteger(q) && q > 0 && q <= 999,
    ),
  ),
  draft: readStorage(sessionStorage, "sr_draft_v1", {}),
  attempt: readStorage(sessionStorage, "sr_attempt_v1", null),
  quote: null,
  quoteError: "",
  busy: false,
  routeVersion: 0,
  month: new Date(),
  products: [],
  quotes: [],
  orderDetail: null,
  statusFilter: "",
  search: "",
  dateFilter: "",
  liffPromise: null,
  requestId: 0,
};
if (!app.draft || typeof app.draft !== "object" || Array.isArray(app.draft))
  app.draft = {};
if (
  app.attempt &&
  (typeof app.attempt.key !== "string" ||
    !app.attempt.payload ||
    typeof app.attempt.payload !== "object")
)
  app.attempt = null;
async function api(path, options = {}) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 18000);
  try {
    const response = await fetch(`/api${path}`, {
      credentials: "same-origin",
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
      signal: controller.signal,
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || "操作失敗");
      error.code = data.code;
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.name === "AbortError")
      throw new Error(
        "連線逾時，訂單結果可能尚未回傳。請使用相同訂單重試確認。",
      );
    if (error instanceof TypeError)
      throw new Error("目前無法連線，請檢查網路後再試。");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("visible");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("visible"), 6000);
}
function badge(status) {
  return `<span class="badge ${esc(status)}">${esc(statusNames[status] || { paid: "已付款", unpaid: "未付款", sent: "已送出", pending: "待傳送", sending: "傳送中", failed: "傳送失敗" }[status] || status)}</span>`;
}
function go(path) {
  if (location.pathname !== path) history.pushState({}, "", path);
  renderRoute();
  window.scrollTo({ top: 0, behavior: "instant" });
}
function nav() {
  $("#top-nav").innerHTML =
    `<a href="/" data-link class="${location.pathname === "/" ? "active" : ""}">手作菜單</a><a href="/orders" data-link class="${location.pathname.startsWith("/orders") ? "active" : ""}">我的訂單</a>${app.user?.admin ? '<a href="/admin" data-link>店家管理</a>' : ""}${app.user ? `<button class="link-btn account-text" data-action="account" title="${esc(app.user.display_name)}">${esc(app.user.display_name)}</button>` : '<button class="link-btn" data-action="login">LINE 登入</button>'}`;
  $("#demo-banner").innerHTML = app.config.demo
    ? `<div class="demo-banner"><span>本機示範・使用範例資料，不會發送 LINE 訊息</span><button data-action="demo-customer">客人模式</button><button data-action="demo-admin">店長模式</button></div>`
    : "";
}
const page = (html) => {
  $("#main").innerHTML = html;
  document.body.classList.toggle("has-cart", location.pathname === "/");
};
function errorHtml(message, retry = true) {
  return `<div class="page"><div class="panel error-page"><h1>稍等一下</h1><p class="muted">${esc(message)}</p><div class="button-row">${retry ? '<button class="btn" data-action="refresh">重新載入</button>' : ""}<a class="btn secondary" href="/" data-link>回手作菜單</a></div></div></div>`;
}
function authHtml(admin = false) {
  return `<div class="page"><div class="panel auth-panel"><div class="eyebrow">${admin ? "SWEETROOM STUDIO" : "YOUR SWEET MOMENTS"}</div><h1>${admin ? "店家工作室" : "歡迎回到暖甜間"}</h1><p>${admin ? "請使用已授權的店家 LINE 帳號登入。" : "登入 LINE，查看您的訂單與最新安排。"}</p><button class="btn line full" data-action="login">使用 LINE 登入</button>${app.config.demo ? '<p class="login-help">目前為示範環境，可使用頁面上方的客人／店長模式。</p>' : ""}</div></div>`;
}
function pendingAttempt() {
  return app.attempt
    ? `<div class="notice pending-attempt"><strong>有一筆送單結果尚待確認</strong><p>為避免重複下單，請先確認上次送出的結果。</p><div class="button-row"><button class="btn secondary" data-action="retry-order" ${app.busy ? "disabled" : ""}>${app.busy ? "正在確認…" : "確認上次送單結果"}</button><a class="btn ghost" href="/orders" data-link>查看我的訂單</a>${!app.config.demo ? '<button class="btn ghost" data-action="login">重新登入 LINE</button>' : ""}${app.user && !app.user.friend && app.config.add_friend_url ? `<a class="btn line" href="${esc(app.config.add_friend_url)}" target="_blank" rel="noopener">加入官方好友</a>` : ""}</div></div>`
    : "";
}
function cartItems() {
  return (app.catalog?.products || [])
    .filter((p) => app.cart[p.id])
    .map((p) => ({ ...p, quantity: app.cart[p.id] }));
}
function cartTotal() {
  return cartItems().reduce((s, p) => s + p.quantity * p.price, 0);
}
function cartCount() {
  return cartItems().reduce((s, p) => s + p.quantity, 0);
}
function cartLines(items) {
  return (
    items
      .map(
        (p) =>
          `<div class="cart-line"><span>${esc(p.name)}<small>× ${p.quantity}</small></span><span class="nowrap">$${money(p.price * p.quantity)}</span></div>`,
      )
      .join("") || '<p class="small muted">選幾份喜歡的，讓今天甜一點。</p>'
  );
}
function methodFields(method, values = {}) {
  const val = (name) => esc(values[name] || "");
  if (method === "pickup")
    return `<div class="form-field"><label for="ship-location">希望面交地點 <span class="required">*</span></label><input id="ship-location" name="ship_location" value="${val("location")}" maxlength="200" placeholder="宜蘭縣內希望面交的地點" required></div><div class="form-field"><label for="ship-time">希望面交時間 <span class="required">*</span></label><input id="ship-time" name="ship_time" value="${val("time")}" maxlength="100" placeholder="例如下午 3–5 點" required><p class="hint">日期、時間與地點將由店家私訊協調確認。</p></div>`;
  return `<div class="field-row"><div class="form-field"><label for="ship-recipient">收件人 <span class="required">*</span></label><input id="ship-recipient" name="ship_recipient" autocomplete="shipping name" value="${val("recipient")}" maxlength="60" required></div><div class="form-field"><label for="ship-phone">收件人電話 <span class="required">*</span></label><input id="ship-phone" name="ship_phone" type="tel" autocomplete="shipping tel" value="${val("phone")}" maxlength="30" required></div></div>${method === "store" ? `<div class="field-row"><div class="form-field"><label for="ship-chain">超商品牌 <span class="required">*</span></label><input id="ship-chain" name="ship_chain" value="${val("chain")}" placeholder="例如全家" maxlength="40" required></div><div class="form-field"><label for="ship-branch">門市名稱／代碼 <span class="required">*</span></label><input id="ship-branch" name="ship_branch" value="${val("branch")}" maxlength="100" required></div></div>` : ""}<div class="form-field"><label for="ship-address">${method === "store" ? "門市完整地址" : "完整收件地址"} <span class="required">*</span></label><input id="ship-address" name="ship_address" value="${val("address")}" autocomplete="shipping street-address" maxlength="250" required></div><p class="hint">${method === "store" ? "冷藏配送。" : ""}運費全額由消費者負擔，確認後另行告知。出貨後仍需配送時間，實際到貨依物流作業為準。</p>`;
}
function checkoutHtml(quote = null) {
  const d = app.draft,
    method = d.shipping_method || "pickup",
    items = quote ? quote.items : cartItems();
  const total = quote
    ? quote.items.reduce((s, i) => s + i.price * i.quantity, 0)
    : cartTotal();
  const min = app.catalog?.min_date || "",
    max = app.catalog?.max_date || "";
  const valueDate =
    d.requested_date && d.requested_date >= min ? d.requested_date : min;
  return `<aside class="panel checkout-panel" id="checkout"><h2>${quote ? "確認專屬訂單" : "把喜歡的帶回家"}</h2>${pendingAttempt()}<form id="checkout-form"><fieldset ${app.attempt || app.busy ? "disabled" : ""}>
    <div class="checkout-items" id="checkout-items">${cartLines(items)}</div><div class="total-line"><span>商品小計</span><strong id="checkout-total">NT$ ${money(total)}</strong></div><p class="hint">${method === "pickup" ? "面交可於交貨時付款。" : "運費另計，由消費者全額負擔。"}</p>
    <div class="panel-section"><div class="field-row"><div class="form-field"><label for="customer-name">訂購人 <span class="required">*</span></label><input id="customer-name" name="customer_name" autocomplete="name" value="${esc(d.customer_name || app.user?.display_name || "")}" placeholder="姓名" maxlength="60" required></div><div class="form-field"><label for="customer-phone">聯絡電話 <span class="required">*</span></label><input id="customer-phone" name="phone" type="tel" autocomplete="tel" value="${esc(d.phone || "")}" placeholder="0912 345 678" maxlength="30" required></div></div>
    <fieldset><legend>取貨方式</legend><div class="method-group">${Object.entries(
      shippingNames,
    )
      .map(
        ([key, name]) =>
          `<label class="method-option"><input type="radio" name="shipping_method" value="${key}" ${method === key ? "checked" : ""}><span>${name}</span></label>`,
      )
      .join("")}</div></fieldset>
    <div class="form-field"><label for="requested-date" id="date-label">希望${method === "pickup" ? "面交" : "出貨"}日期 <span class="required">*</span></label><input id="requested-date" type="date" name="requested_date" value="${esc(valueDate)}" min="${min}" max="${max}" required><p class="hint">最快為今天加三個日曆日；下單後由店家確認日期。${method === "pickup" ? "" : "此日期為出貨日，不是到貨日。"}</p><div id="date-warning" class="closed-note"></div></div>
    <div id="shipping-fields">${methodFields(method, d.shipping || {})}</div>
    <div class="form-field spaced-top"><label for="order-note">想告訴我們的事 <small>選填</small></label><textarea id="order-note" name="note" maxlength="1000" placeholder="特殊需求或其他備註">${esc(d.note || "")}</textarea></div></div>
    <div id="checkout-error" class="form-error" role="alert"></div>
    ${!app.user ? '<button type="button" class="btn line full" data-action="login">先登入 LINE，再確認送出</button>' : !app.user.friend ? `<div class="notice">請先加入官方 LINE，方便確認日期與聯繫。${app.config.add_friend_url ? `<a class="btn line full spaced-top" href="${esc(app.config.add_friend_url)}" target="_blank" rel="noopener">加入暖甜間官方好友</a>` : "<p>店家尚未設定加入好友連結。</p>"}<button type="button" class="btn secondary full spaced-top" data-action="login">已加入，重新確認</button></div>` : `<button class="btn full checkout-submit" type="submit" ${!app.catalog?.is_open || (!quote && !items.length) ? "disabled" : ""}>${!app.catalog?.is_open ? "目前暫停接單" : quote ? "確認報價並成立訂單" : "確認並送出訂單"} <span aria-hidden="true">→</span></button>`}
    <p class="checkout-footnote">訂單保存成功即成立，交貨／出貨日期待店家確認。<br>付款帳戶由店家透過 LINE 私訊提供。</p></fieldset></form></aside>`;
}
function storefront() {
  const c = app.catalog;
  if (!c)
    return `<div class="page loading-page"><div class="eyebrow">SWEETROOM · HANDMADE</div><h1>為日常，留一點甜。</h1><p role="status">正在準備今天的手作菜單…</p><div class="skeleton"></div></div>`;
  return `<div class="page"><section class="hero"><div class="hero-copy"><div class="eyebrow">HANDMADE WITH A LITTLE WARMTH</div><h1>為日常，留一點甜。</h1><p>${esc(c.notice || "新鮮手作，慢慢烘焙。挑選喜歡的口味，讓我們替您準備一份剛剛好的美好。")}</p><span class="pill">${c.is_open ? `開放預訂 · 最早 ${c.min_date.slice(5).replace("-", "/")} 取貨／出貨` : "目前暫停接單"}</span></div><div class="hero-art" aria-hidden="true"><div class="bagel-art"></div><small>a little sweet, a little warm.</small></div></section>
    <div class="store-grid"><section aria-labelledby="menu-heading"><div class="section-heading"><h2 id="menu-heading">今天，想吃哪一款？</h2><span>小量手作 · 用心烘焙</span></div>${!c.is_open ? '<div class="notice">目前暫停接單，歡迎先逛逛。再次開放時間請留意官方 LINE。</div>' : ""}<div class="product-grid">${c.products.map((p, i) => `<article class="product-card"><div class="product-image variant-${i % 4}">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy" referrerpolicy="no-referrer">` : '<div class="bagel-art" aria-hidden="true"></div>'}</div><div class="product-body"><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p><div class="product-bottom"><span class="price">$${money(p.price)} <small>/ 份</small></span><div class="quantity"><button type="button" data-action="qty" data-id="${esc(p.id)}" data-delta="-1" aria-label="減少${esc(p.name)}" ${!app.cart[p.id] ? "disabled" : ""}>−</button><output data-qty="${esc(p.id)}" aria-label="${esc(p.name)}數量">${app.cart[p.id] || 0}</output><button type="button" data-action="qty" data-id="${esc(p.id)}" data-delta="1" aria-label="增加${esc(p.name)}" ${app.attempt ? "disabled" : ""}>＋</button></div></div></div></article>`).join("")}</div>${!c.products.length ? '<div class="empty"><h2>手作菜單準備中</h2><p>歡迎透過官方 LINE 詢問禮盒與客製需求。</p></div>' : ""}<div class="store-notes"><h3>訂購小提醒</h3><p>01　希望取貨／出貨日需為三個日曆日以後。</p><p>02　宜蘭面交時間、地點由店家私訊協調。</p><p>03　冷藏店到店、宅急便運費由消費者全額負擔。</p><p>04　禮盒與客製需求，歡迎先透過官方 LINE 討論。</p>${
      c.closed_dates.length
        ? `<p>近期額滿日期：${c.closed_dates
            .filter((d) => d.date <= c.max_date)
            .slice(0, 12)
            .map((d) => esc(d.date.slice(5).replace("-", "/")))
            .join("、")}</p>`
        : ""
    }</div></section>${checkoutHtml()}</div></div><div class="mobile-cart"><div><small id="mobile-cart-count">已選 ${cartCount()} 份 · 商品小計</small><strong id="mobile-cart-total">$${money(cartTotal())}</strong></div><button class="btn" data-action="checkout-scroll">填寫訂購資料 <span aria-hidden="true">→</span></button></div>`;
}
function updateCart() {
  for (const product of app.catalog?.products || []) {
    const out = $(`[data-qty="${CSS.escape(product.id)}"]`);
    if (out) out.textContent = app.cart[product.id] || 0;
    for (const b of $$(
      `[data-action="qty"][data-id="${CSS.escape(product.id)}"]`,
    ))
      b.disabled =
        !!app.attempt ||
        (b.dataset.delta === "-1"
          ? !app.cart[product.id]
          : app.cart[product.id] >= 999);
  }
  if ($("#checkout-items") && !app.quote)
    $("#checkout-items").innerHTML = cartLines(cartItems());
  if ($("#checkout-total") && !app.quote)
    $("#checkout-total").textContent = `NT$ ${money(cartTotal())}`;
  if ($("#mobile-cart-count"))
    $("#mobile-cart-count").textContent = `已選 ${cartCount()} 份 · 商品小計`;
  if ($("#mobile-cart-total"))
    $("#mobile-cart-total").textContent = `$${money(cartTotal())}`;
  const submit = $('#checkout-form button[type="submit"]');
  if (submit)
    submit.disabled = !app.catalog?.is_open || (!app.quote && !cartCount());
  writeStorage(localStorage, "sr_cart_v1", app.cart);
}
function saveDraft() {
  const form = $("#checkout-form");
  if (!form) return;
  const data = new FormData(form),
    previous = app.draft.shipping || {};
  const details = Object.fromEntries(
    [
      "recipient",
      "phone",
      "location",
      "time",
      "chain",
      "branch",
      "address",
    ].map((k) => [
      k,
      data.has(`ship_${k}`) ? data.get(`ship_${k}`) : previous[k] || "",
    ]),
  );
  app.draft = {
    customer_name: data.get("customer_name"),
    phone: data.get("phone"),
    requested_date: data.get("requested_date"),
    shipping_method: data.get("shipping_method"),
    shipping: details,
    note: data.get("note"),
  };
  writeStorage(sessionStorage, "sr_draft_v1", app.draft);
}
function shippingText(order) {
  const s = order.shipping;
  return order.shipping_method === "pickup"
    ? `${s.location}\n${s.time}`
    : `${s.recipient} · ${s.phone}\n${order.shipping_method === "store" ? `${s.chain} ${s.branch}\n` : ""}${s.address}`;
}
function orderCard(order, admin = false) {
  return `<a class="order-card" href="${admin ? "/admin" : ""}/orders/${esc(order.id)}" data-link><div class="order-card-head"><span class="order-number">${esc(order.order_no)}</span>${badge(order.status)}</div><div class="order-card-info"><div><p>${admin ? `${esc(order.customer_name)} · ` : ""}${esc(shippingNames[order.shipping_method])}</p><p class="muted">${order.confirmed_date ? "已確認" : "希望"}${order.shipping_method === "pickup" ? "面交" : "出貨"}：${esc(order.confirmed_date || order.requested_date)}</p><span class="small muted">${esc(order.items.map((i) => `${i.name} ×${i.quantity}`).join("、"))}</span></div><div class="nowrap"><strong>$${money(order.subtotal + (order.shipping_fee || 0))}</strong><br>${admin ? badge(order.payment_status) : `<small>${order.shipping_fee === null ? "運費待確認" : ""}</small>`}</div></div></a>`;
}
function orderDetailsHtml(order) {
  return `<div class="panel"><div class="section-heading"><h2>訂購明細</h2>${badge(order.payment_status)}</div>${cartLines(order.items)}<div class="panel-section"><div class="cart-line"><span>商品小計</span><span>$${money(order.subtotal)}</span></div><div class="cart-line"><span>運費</span><span>${order.shipping_fee === null ? "待店家確認" : `$${money(order.shipping_fee)}`}</span></div><div class="total-line"><span>${order.shipping_fee === null ? "目前金額（未含運費）" : "應付總額"}</span><strong>$${money(order.subtotal + (order.shipping_fee || 0))}</strong></div></div><div class="panel-section"><h3>取貨與聯絡資料</h3><dl><div class="detail-row"><dt>訂購人</dt><dd>${esc(order.customer_name)} · ${esc(order.phone)}</dd></div><div class="detail-row"><dt>取貨方式</dt><dd>${esc(shippingNames[order.shipping_method])}</dd></div><div class="detail-row"><dt>希望日期</dt><dd>${esc(order.requested_date)}</dd></div><div class="detail-row"><dt>確認日期</dt><dd>${esc(order.confirmed_date || "待店家確認")}</dd></div><div class="detail-row"><dt>${order.shipping_method === "pickup" ? "面交安排" : "配送資料"}</dt><dd>${esc(shippingText(order))}</dd></div>${order.tracking_number ? `<div class="detail-row"><dt>物流單號</dt><dd>${esc(order.tracking_number)}</dd></div>` : ""}${order.note ? `<div class="detail-row"><dt>訂購備註</dt><dd>${esc(order.note)}</dd></div>` : ""}</dl></div><p class="hint">${order.shipping_method === "pickup" ? "實際面交時間、地點請以店家確認為準。" : "此日期為出貨日；出貨後仍需配送時間，實際到貨依物流作業為準。"}如需變更訂單，請透過官方 LINE 聯繫。</p></div>`;
}
function timeline(events) {
  return `<div class="panel"><h2>訂單進度</h2><ol class="timeline">${events.map((e) => `<li><time>${esc(time(e.created_at))}</time>${esc(e.message)}</li>`).join("")}</ol></div>`;
}
const adminRoutes = [
  ["/admin", "訂單總覽"],
  ["/admin/calendar", "接單日曆"],
  ["/admin/products", "商品管理"],
  ["/admin/quotes", "客製報價"],
  ["/admin/settings", "商店設定"],
];
function adminShell(content, active = location.pathname) {
  return `<div class="page"><div class="admin-layout"><aside><nav class="admin-nav" aria-label="店家後台"><span class="admin-label">STUDIO MANAGEMENT</span>${adminRoutes.map(([href, label]) => `<a href="${href}" data-link class="${href === active ? "active" : ""}">${label}</a>`).join("")}</nav></aside><section class="admin-content">${content}</section></div></div>`;
}
function pageTitle(title, desc = "", action = "") {
  return `<div class="page-title-row"><div><div class="eyebrow">SWEETROOM STUDIO</div><h1>${esc(title)}</h1>${desc ? `<p>${esc(desc)}</p>` : ""}</div>${action}</div>`;
}

async function renderRoute() {
  const version = ++app.routeVersion,
    path = location.pathname;
  app.quote = null;
  nav();
  $("#modal").close();
  const display = (html) => {
    if (version === app.routeVersion) page(html);
  };
  try {
    if (path === "/") {
      display(storefront());
      validateDate();
      return;
    }
    if (path.startsWith("/admin") && !app.user?.admin) {
      display(
        app.user
          ? errorHtml("目前的 LINE 帳號沒有店家管理權限。", false)
          : authHtml(true),
      );
      return;
    }
    if (!app.user) {
      display(authHtml());
      return;
    }
    if (/^\/quote\/[a-f0-9]{64}$/.test(path)) {
      const { quote } = await api(`/quotes/${path.split("/").pop()}`);
      if (version !== app.routeVersion) return;
      app.quote = quote;
      display(
        `<div class="page narrow-page"><a class="back-link" href="/" data-link>← 回手作菜單</a><div class="quote-intro"><div class="eyebrow">MADE ESPECIALLY FOR YOU</div><h1>${esc(quote.title)}</h1><p>${esc(quote.note)}</p><span class="pill">專屬報價 · 有效至 ${esc(quote.expires_at.slice(0, 10))}</span></div>${checkoutHtml(quote)}</div>`,
      );
      validateDate();
      return;
    }
    if (path === "/orders") {
      display(
        '<div class="page narrow-page"><h1>我的訂單</h1><p role="status">正在讀取訂單…</p></div>',
      );
      const { orders } = await api("/orders");
      display(
        `<div class="page narrow-page"><div class="page-title-row"><div><div class="eyebrow">YOUR SWEET MOMENTS</div><h1>我的訂單</h1><p>每一份手作，都是為您準備。</p></div><a class="btn secondary" href="/" data-link>繼續選購</a></div>${pendingAttempt()}<div class="orders-list">${orders.map((o) => orderCard(o)).join("") || '<div class="panel empty"><span class="empty-icon">◉</span><h2>還沒有訂單</h2><p>從今天的手作菜單，挑一份喜歡的吧。</p><a href="/" data-link class="btn">看看手作菜單</a></div>'}</div></div>`,
      );
      return;
    }
    let match;
    if ((match = /^\/orders\/([\w-]+)$/.exec(path))) {
      const { order, events } = await api(`/orders/${match[1]}`);
      const success =
        new URLSearchParams(location.search).get("success") === "1";
      display(
        `<div class="page"><a class="back-link" href="/orders" data-link>← 我的訂單</a>${success ? `<div class="success-head"><div class="success-icon">✓</div><h1>訂單已成立，謝謝您。</h1><p>店家將透過 LINE 與您確認日期，確認結果也會顯示在這裡。</p><span class="order-number">${esc(order.order_no)}</span></div>` : `<div class="page-title-row"><div><div class="eyebrow">ORDER DETAILS</div><h1>這一份甜，正在準備。</h1><p>${esc(order.order_no)}</p></div>${badge(order.status)}</div>`}<div class="detail-layout">${orderDetailsHtml(order)}${timeline(events)}</div></div>`,
      );
      return;
    }
    if (path === "/admin") {
      await renderAdminOrders(display);
      return;
    }
    if ((match = /^\/admin\/orders\/([\w-]+)$/.exec(path))) {
      await renderAdminOrder(match[1], display);
      return;
    }
    if (path === "/admin/products") {
      await renderProducts(display);
      return;
    }
    if (path === "/admin/calendar") {
      await renderCalendar(display);
      return;
    }
    if (path === "/admin/quotes") {
      await renderQuotes(display);
      return;
    }
    if (path === "/admin/settings") {
      const { settings } = await api("/admin/settings");
      display(
        adminShell(
          `${pageTitle("商店設定", "安排好烘焙的節奏。")}<form id="settings-form" class="panel"><label class="check-label"><input type="checkbox" name="is_open" ${settings.is_open === "1" ? "checked" : ""}>開放接受新訂單</label><p class="hint">暫停接單不影響已成立訂單與客人查詢。</p><div class="form-field spaced-top"><label for="store-notice">首頁公告</label><textarea name="notice" id="store-notice" maxlength="300">${esc(settings.notice)}</textarea></div><div class="form-error" role="alert"></div><button class="btn" type="submit">儲存設定</button></form>`,
        ),
      );
      return;
    }
    display(errorHtml("找不到這個頁面。", false));
  } catch (error) {
    display(errorHtml(error.message));
  }
}
async function renderAdminOrders(display) {
  const params = new URLSearchParams({
    status: app.statusFilter,
    q: app.search,
    date: app.dateFilter,
  });
  const { orders, counts } = await api(`/admin/orders?${params}`);
  const count = (status) => counts.find((c) => c.status === status)?.count || 0;
  display(
    adminShell(
      `${pageTitle("今天，也好好手作。", `${app.user.display_name}，歡迎回到工作室。`)}<div class="metrics"><div class="metric"><span>待確認日期</span><strong>${count("pending_date")}</strong></div><div class="metric"><span>待製作／製作中</span><strong>${count("confirmed") + count("making")}</strong></div><div class="metric"><span>已完成</span><strong>${count("completed")}</strong></div></div><form id="filter-form" class="filter-bar"><label class="visually-hidden" for="order-search">搜尋訂單</label><input id="order-search" name="q" placeholder="姓名、電話或訂單編號" value="${esc(app.search)}"><label class="visually-hidden" for="status-filter">訂單狀態</label><select id="status-filter" name="status"><option value="">所有狀態</option>${Object.entries(
        statusNames,
      )
        .map(
          ([k, v]) =>
            `<option value="${k}" ${app.statusFilter === k ? "selected" : ""}>${v}</option>`,
        )
        .join(
          "",
        )}</select><button class="btn secondary" type="submit">查詢</button></form>${app.dateFilter ? `<div class="notice">${esc(app.dateFilter)} 的訂單 <button class="link-btn" data-action="clear-date">清除日期篩選</button></div>` : ""}<div class="orders-list">${orders.map((o) => orderCard(o, true)).join("") || '<div class="panel empty"><h2>目前沒有符合的訂單</h2><p>新的訂單成立後會顯示在這裡。</p></div>'}</div>`,
    ),
  );
}
function itemRows(items, editable = true) {
  return items
    .map(
      (i) =>
        `<div class="item-editor" data-product-id="${esc(i.product_id || "")}"><div><label>品項名稱</label><input name="item_name" value="${esc(i.name)}" maxlength="100" required ${!editable ? "readonly" : ""} aria-label="品項名稱"></div><div><label>數量</label><input name="item_qty" type="number" min="1" max="999" value="${i.quantity}" required aria-label="品項數量"></div><div><label>單價</label><input name="item_price" type="number" min="0" max="100000" value="${i.price}" required aria-label="品項單價"></div><button class="remove-item" type="button" data-action="remove-item" aria-label="移除此品項">×</button></div>`,
    )
    .join("");
}
async function renderAdminOrder(id, display) {
  const detail = await api(`/admin/orders/${id}`);
  app.orderDetail = detail;
  const { order: o, events, notifications } = detail;
  const allowed = {
    pending_date: ["pending_date", "confirmed", "cancelled"],
    confirmed: ["confirmed", "making", "cancelled"],
    making: ["making", "shipped", "completed", "cancelled"],
    shipped: ["shipped", "completed"],
    completed: ["completed"],
    cancelled: ["cancelled"],
  }[o.status];
  display(
    adminShell(
      `<a class="back-link" href="/admin" data-link>← 訂單總覽</a>${pageTitle(o.customer_name + " 的訂單", o.order_no)}<div class="status-top">${badge(o.status)}${badge(o.payment_status)}</div><div class="detail-block spaced-top">${orderDetailsHtml(o)}</div><form class="panel detail-block" id="admin-order-form" data-id="${esc(id)}"><h2>安排這份訂單</h2><div class="field-row"><div class="form-field"><label for="admin-name">訂購人</label><input id="admin-name" name="customer_name" value="${esc(o.customer_name)}" maxlength="60" required></div><div class="form-field"><label for="admin-phone">聯絡電話</label><input id="admin-phone" name="phone" type="tel" value="${esc(o.phone)}" maxlength="30" required></div></div><div class="field-row"><div class="form-field"><label for="confirmed-date">確認${o.shipping_method === "pickup" ? "面交" : "出貨"}日</label><input id="confirmed-date" type="date" name="confirmed_date" value="${esc(o.confirmed_date || o.requested_date)}"></div><div class="form-field"><label for="order-status">訂單進度</label><select id="order-status" name="status">${allowed.map((k) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${statusNames[k]}</option>`).join("")}</select></div></div><p class="hint">店家可協調改為三天內的日期。未付款也可以安排製作。</p><div class="field-row spaced-top"><div class="form-field"><label for="payment-status">付款狀態</label><select id="payment-status" name="payment_status"><option value="unpaid" ${o.payment_status === "unpaid" ? "selected" : ""}>未付款</option><option value="paid" ${o.payment_status === "paid" ? "selected" : ""}>已付款</option></select></div><div class="form-field"><label for="shipping-fee">運費 <small>留白為待確認</small></label><input id="shipping-fee" name="shipping_fee" type="number" min="0" max="100000" value="${o.shipping_fee ?? ""}"></div></div><h3 class="form-section-title">確認${o.shipping_method === "pickup" ? "面交安排" : "收件資料"}</h3>${methodFields(o.shipping_method, o.shipping)}<div class="form-field spaced-top"><label for="tracking">物流單號 <small>選填</small></label><input id="tracking" name="tracking_number" maxlength="100" value="${esc(o.tracking_number)}"></div><h3 class="form-section-title">品項調整</h3><p class="hint">請先與客人私訊確認，再調整品項或價格。</p><div id="order-edit-items">${itemRows(o.items)}</div><button class="btn ghost" type="button" data-action="add-order-item">新增品項</button><div class="form-field spaced-top"><label for="admin-note">店家內部備註 <small>客人不會看到</small></label><textarea id="admin-note" name="admin_note" maxlength="2000">${esc(o.admin_note)}</textarea></div><div class="form-error" role="alert"></div><div class="button-row save-bar"><button class="btn" type="submit" name="intent" value="save">儲存變更</button>${!["cancelled", "completed"].includes(o.status) ? '<button class="btn secondary" type="submit" name="intent" value="confirm">確認日期並通知客人</button>' : ""}</div><p class="hint">只有按下「確認日期並通知客人」才會發送日期確認訊息。</p></form><div class="detail-block">${timeline(events)}</div><div class="panel detail-block"><h2>LINE 通知紀錄</h2>${notifications.map((n) => `<div class="notification-row"><div class="button-row"><span>${esc(time(n.created_at))} ${badge(n.status)}</span>${["failed", "pending"].includes(n.status) ? `<button class="btn ghost" data-action="retry-notification" data-id="${esc(n.id)}">重試通知</button>` : ""}</div>${n.last_error ? `<p class="hint">${esc(n.last_error)}</p>` : ""}</div>`).join("") || '<p class="small muted">尚無通知紀錄。</p>'}<button class="link-btn" data-action="refresh">更新通知狀態</button></div>`,
      "/admin",
    ),
  );
}
async function renderProducts(display) {
  const { products } = await api("/admin/products");
  app.products = products;
  display(
    adminShell(
      `${pageTitle("手作菜單管理", "價格與上下架，手機就能輕鬆調整。", '<button class="btn" data-action="new-product">＋ 新增商品</button>')}${products.map((p) => `<div class="admin-product"><div class="product-thumb">${p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy">` : "◉"}</div><div class="admin-product-info"><h3>${esc(p.name)}</h3><p>$${money(p.price)} · ${p.active ? "販售中" : "已下架"}</p></div><button class="btn secondary" data-action="edit-product" data-id="${esc(p.id)}">編輯</button></div>`).join("") || '<div class="panel empty"><h2>開始建立手作菜單</h2><p>新增第一個商品，設定價格後即可開放訂購。</p></div>'}`,
    ),
  );
}
function openProduct(id = null) {
  const p = app.products.find((p) => p.id === id) || {
    name: "",
    description: "",
    price: "",
    active: 1,
    position: 0,
    image_url: "",
  };
  $("#modal").innerHTML =
    `<div class="modal-head"><h2>${id ? "編輯商品" : "新增商品"}</h2><button class="close-modal" data-action="close-modal" aria-label="關閉">×</button></div><form id="product-form" data-id="${esc(id || "")}"><div class="form-field"><label for="product-name">商品名稱</label><input id="product-name" name="name" value="${esc(p.name)}" maxlength="100" required></div><div class="field-row"><div class="form-field"><label for="product-price">單價 NT$</label><input id="product-price" name="price" type="number" min="0" max="100000" value="${p.price}" required></div><div class="form-field"><label for="product-position">排序 <small>數字小優先</small></label><input id="product-position" name="position" type="number" min="0" max="9999" value="${p.position}" required></div></div><div class="form-field"><label for="product-description">商品介紹</label><textarea id="product-description" name="description" maxlength="800">${esc(p.description)}</textarea></div><div class="form-field"><label for="product-image">照片 HTTPS 網址 <small>選填</small></label><input id="product-image" name="image_url" type="url" value="${esc(p.image_url)}" placeholder="https://…"><p class="hint">未設定時顯示手作插圖。</p></div><label class="check-label"><input name="active" type="checkbox" ${p.active ? "checked" : ""}>上架販售</label><div class="form-error" role="alert"></div><button class="btn full" type="submit">儲存商品</button></form>`;
  $("#modal").showModal();
}
async function renderCalendar(display) {
  const { closed_dates, daily } = await api("/admin/calendar");
  const y = app.month.getFullYear(),
    m = app.month.getMonth(),
    firstDay = new Date(y, m, 1).getDay(),
    days = new Date(y, m + 1, 0).getDate();
  const today = app.catalog?.today || "";
  const cells = Array(firstDay).fill("<span></span>");
  for (let n = 1; n <= days; n++) {
    const day = `${y}-${String(m + 1).padStart(2, "0")}-${String(n).padStart(2, "0")}`,
      closed = closed_dates.some((d) => d.date === day),
      count = daily.find((d) => d.date === day)?.count || 0;
    cells.push(
      `<button class="calendar-day ${closed ? "closed" : ""} ${day === today ? "today" : ""} ${day < today ? "past" : ""}" data-action="calendar-day" data-date="${day}" data-closed="${closed}" data-count="${count}" aria-label="${day}，${closed ? "已關閉" : "開放接單"}，${count}筆訂單"><span>${n}</span><small>${closed ? "已關閉" : count ? `${count} 筆訂單` : "開放"}</small></button>`,
    );
  }
  display(
    adminShell(
      `${pageTitle("接單日曆", "點選日期，安排工作室的烘焙節奏。")}<div class="panel"><div class="calendar-toolbar"><button data-action="month" data-delta="-1" aria-label="上一個月">←</button><h2>${y} 年 ${m + 1} 月</h2><button data-action="month" data-delta="1" aria-label="下一個月">→</button></div><div class="calendar-week">${["日", "一", "二", "三", "四", "五", "六"].map((x) => `<span>${x}</span>`).join("")}</div><div class="calendar-grid">${cells.join("")}</div><p class="hint spaced-top">關閉日期只會阻止新訂單，不會取消已成立訂單。客人仍只能選今天加三天以後的日期。</p></div>`,
    ),
  );
}
async function renderQuotes(display) {
  const { quotes } = await api("/admin/quotes");
  app.quotes = quotes;
  display(
    adminShell(
      `${pageTitle("客製專屬報價", "私訊談妥後，把這份心意變成正式訂單。", '<button class="btn" data-action="new-quote">＋ 建立報價</button>')}<div class="quote-list">${quotes.map((q) => `<div class="quote-card"><div class="section-heading"><h3>${esc(q.title)}</h3><span class="badge">${q.status === "accepted" ? "已成立訂單" : q.status === "cancelled" ? "已取消" : new Date(q.expires_at) < new Date() ? "已到期" : "待客人確認"}</span></div><p>${esc(q.items.map((i) => `${i.name} ×${i.quantity}`).join("、"))}</p><strong>NT$ ${money(q.items.reduce((s, i) => s + i.price * i.quantity, 0))}</strong><p>有效至 ${esc(q.expires_at.slice(0, 10))}${q.recipient_name ? ` · 專屬 ${esc(q.recipient_name)}` : " · 持連結的 LINE 登入者可確認一次"}</p>${q.status === "offered" ? `<div class="button-row"><button class="btn secondary" data-action="copy-quote" data-id="${esc(q.id)}">複製專屬連結</button><button class="btn ghost" data-action="cancel-quote" data-id="${esc(q.id)}">取消報價</button></div>` : ""}</div>`).join("") || '<div class="panel empty"><h2>第一份專屬心意，從這裡開始。</h2><p>建立品項、價格與有效期限，再透過 LINE 私訊給客人確認。</p></div>'}</div>`,
    ),
  );
}
async function openQuote() {
  const { customers } = await api("/admin/customers");
  const expires = new Date(Date.now() + 7 * 86400000 + 8 * 3600000)
    .toISOString()
    .slice(0, 10);
  $("#modal").innerHTML =
    `<div class="modal-head"><h2>建立客製報價</h2><button class="close-modal" data-action="close-modal" aria-label="關閉">×</button></div><form id="quote-form"><div class="form-field"><label for="quote-title">報價名稱</label><input id="quote-title" name="title" placeholder="例如：週末的手作禮盒" maxlength="100" required></div><div class="form-field"><label for="quote-customer">指定顧客 <small>選填</small></label><select id="quote-customer" name="recipient_user_id"><option value="">持連結登入後可確認一次</option>${customers.map((c) => `<option value="${esc(c.id)}">${esc(c.display_name)}</option>`).join("")}</select><p class="hint">指定顧客須曾登入此網站；未指定時請只私訊連結給該位客人。</p></div><div id="quote-edit-items">${itemRows([{ name: "", quantity: 1, price: 0 }])}</div><button class="btn ghost" type="button" data-action="add-quote-item">＋ 新增品項</button><div class="form-field spaced-top"><label for="quote-expires">有效期限（台灣日期）</label><input id="quote-expires" name="expires_date" type="date" value="${expires}" min="${app.catalog?.today || ""}" required></div><div class="form-field"><label for="quote-note">約定內容</label><textarea id="quote-note" name="note" maxlength="1000" placeholder="口味、規格、已協調的事項等"></textarea></div><div class="form-error" role="alert"></div><button class="btn full" type="submit">建立專屬連結</button></form>`;
  $("#modal").showModal();
}

async function liff() {
  if (app.config.demo) {
    toast("請使用頁面上方的示範帳號切換。");
    return null;
  }
  if (!app.config.line_ready)
    throw new Error("LINE 尚未完成設定，請聯絡店家。");
  if (!app.liffPromise)
    app.liffPromise = (async () => {
      if (!window.liff)
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://static.line-scdn.net/liff/edge/2/sdk.js";
          script.async = true;
          const timer = setTimeout(
            () => reject(new Error("LINE 載入逾時，請稍後重試")),
            12000,
          );
          script.onload = () => {
            clearTimeout(timer);
            resolve();
          };
          script.onerror = () => {
            clearTimeout(timer);
            reject(new Error("無法載入 LINE，請檢查網路。"));
          };
          document.head.append(script);
        });
      await window.liff.init({ liffId: app.config.liff_id });
      return window.liff;
    })().catch((error) => {
      app.liffPromise = null;
      throw error;
    });
  return app.liffPromise;
}
async function loginLine() {
  saveDraft();
  const sdk = await liff();
  if (!sdk) return;
  if (!sdk.isLoggedIn()) {
    sdk.login({ redirectUri: location.href });
    return;
  }
  const { user } = await api("/auth/line", {
    method: "POST",
    body: JSON.stringify({ access_token: sdk.getAccessToken() }),
  });
  app.user = user;
  await renderRoute();
  toast(
    user.friend
      ? "LINE 登入成功"
      : "請加入官方好友後，按「已加入，重新確認」。",
  );
}
function validateDate() {
  const input = $("#requested-date");
  if (!input || !app.catalog) return;
  const closed = app.catalog.closed_dates.some((d) => d.date === input.value);
  input.setCustomValidity(closed ? "這個日期已額滿，請選擇其他日期。" : "");
  if ($("#date-warning"))
    $("#date-warning").textContent = closed
      ? "此日期已額滿，請選擇其他日期。"
      : "";
}
function editorItems(root) {
  return $$(".item-editor", root).map((row) => ({
    ...(row.dataset.productId ? { product_id: row.dataset.productId } : {}),
    name: $('[name="item_name"]', row).value.trim(),
    quantity: Number($('[name="item_qty"]', row).value),
    price: Number($('[name="item_price"]', row).value),
  }));
}
function formShipping(data) {
  return Object.fromEntries(
    [
      "recipient",
      "phone",
      "location",
      "time",
      "chain",
      "branch",
      "address",
    ].map((k) => [k, data.get(`ship_${k}`) || ""]),
  );
}
async function sendOrder(attempt) {
  if (app.busy || !attempt) return;
  if (attempt.userId && attempt.userId !== app.user?.id) {
    toast("請使用原下單 LINE 帳號確認上次送單結果。");
    return;
  }
  app.busy = true;
  app.attempt = attempt;
  writeStorage(sessionStorage, "sr_attempt_v1", attempt);
  const form = $("#checkout-form");
  if (form) {
    $("fieldset", form).disabled = true;
    const button = $('button[type="submit"]', form);
    if (button) button.textContent = "正在保存訂單…";
  }
  try {
    const { order } = await api("/orders", {
      method: "POST",
      headers: { "Idempotency-Key": attempt.key },
      body: JSON.stringify(attempt.payload),
    });
    app.attempt = null;
    writeStorage(sessionStorage, "sr_attempt_v1", null);
    app.draft = {};
    writeStorage(sessionStorage, "sr_draft_v1", null);
    if (!attempt.payload.quote_token) {
      app.cart = {};
      writeStorage(localStorage, "sr_cart_v1", {});
    }
    history.pushState({}, "", `/orders/${order.id}?success=1`);
    await renderRoute();
    window.scrollTo(0, 0);
  } catch (error) {
    if (
      error.status &&
      error.status < 500 &&
      ![401, 403].includes(error.status)
    ) {
      app.attempt = null;
      writeStorage(sessionStorage, "sr_attempt_v1", null);
    }
    if (error.status === 401) app.user = null;
    if (error.code === "FRIEND_REQUIRED" && app.user) app.user.friend = false;
    if (error.code === "MENU_CHANGED" || error.code === "AVAILABILITY_CHANGED")
      await loadCatalog(false);
    await renderRoute();
    if ($("#checkout-error")) $("#checkout-error").textContent = error.message;
    toast(error.message);
    $("#checkout")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } finally {
    app.busy = false;
    if (!app.attempt && $("#checkout-form>fieldset"))
      $("#checkout-form>fieldset").disabled = false;
    for (const b of $$('[data-action="retry-order"]')) {
      b.disabled = false;
      b.textContent = "確認上次送單結果";
    }
  }
}
document.addEventListener("click", async (event) => {
  const link = event.target.closest("a[data-link]");
  if (
    link &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    event.button === 0
  ) {
    event.preventDefault();
    saveDraft();
    go(new URL(link.href).pathname);
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const action = button.dataset.action;
  try {
    if (action === "qty") {
      if (app.attempt) return toast("請先確認上次送單結果。");
      const id = button.dataset.id;
      app.cart[id] = Math.min(
        999,
        Math.max(0, (app.cart[id] || 0) + Number(button.dataset.delta)),
      );
      if (!app.cart[id]) delete app.cart[id];
      updateCart();
      return;
    }
    if (action === "checkout-scroll") {
      $("#checkout")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (action === "login") {
      button.disabled = true;
      await loginLine();
      return;
    }
    if (action === "account") {
      $("#modal").innerHTML =
        `<h2>${esc(app.user.display_name)}</h2><p class="muted small">已使用 LINE 登入。</p><div class="button-row"><button class="btn secondary" data-action="logout">登出此網站</button><button class="btn ghost" data-action="close-modal">關閉</button></div>`;
      $("#modal").showModal();
      return;
    }
    if (action === "logout") {
      await api("/auth/logout", { method: "POST", body: "{}" });
      app.user = null;
      app.draft = {};
      writeStorage(sessionStorage, "sr_draft_v1", null);
      await renderRoute();
      return;
    }
    if (action === "demo-admin" || action === "demo-customer") {
      saveDraft();
      const { user } = await api("/auth/demo", {
        method: "POST",
        body: JSON.stringify({
          role: action === "demo-admin" ? "admin" : "customer",
        }),
      });
      app.user = user;
      go(action === "demo-admin" ? "/admin" : "/");
      return;
    }
    if (action === "refresh") {
      await loadCatalog(false);
      await renderRoute();
      return;
    }
    if (action === "retry-order") {
      if (!app.user) {
        toast("請先登入 LINE 再確認。");
        return;
      }
      await sendOrder(app.attempt);
      return;
    }
    if (action === "close-modal") {
      $("#modal").close();
      return;
    }
    if (action === "new-product") {
      openProduct();
      return;
    }
    if (action === "edit-product") {
      openProduct(button.dataset.id);
      return;
    }
    if (action === "month") {
      app.month = new Date(
        app.month.getFullYear(),
        app.month.getMonth() + Number(button.dataset.delta),
        1,
      );
      await renderRoute();
      return;
    }
    if (action === "calendar-day") {
      const day = button.dataset.date,
        closed = button.dataset.closed === "true";
      $("#modal").innerHTML =
        `<div class="modal-head"><h2>${esc(day)}</h2><button class="close-modal" data-action="close-modal" aria-label="關閉">×</button></div><p class="muted small">${button.dataset.count} 筆訂單 · ${closed ? "目前已關閉新訂單" : "目前開放新訂單"}</p><p class="hint">關閉不影響既有訂單；仍可在訂單內個別協調日期。</p><div class="button-row spaced-top"><button class="btn ${closed ? "" : "danger"}" data-action="toggle-date" data-date="${day}" data-close="${!closed}">${closed ? "重新開放這天" : "關閉這天的新訂單"}</button><button class="btn secondary" data-action="day-orders" data-date="${day}">查看當日訂單</button></div>`;
      $("#modal").showModal();
      return;
    }
    if (action === "toggle-date") {
      await api("/admin/calendar", {
        method: "POST",
        body: JSON.stringify({
          date: button.dataset.date,
          closed: button.dataset.close === "true",
        }),
      });
      $("#modal").close();
      await loadCatalog(false);
      await renderRoute();
      toast("接單日期已更新");
      return;
    }
    if (action === "day-orders") {
      app.dateFilter = button.dataset.date;
      go("/admin");
      return;
    }
    if (action === "clear-date") {
      app.dateFilter = "";
      await renderRoute();
      return;
    }
    if (action === "new-quote") {
      await openQuote();
      return;
    }
    if (action === "remove-item") {
      if (button.parentElement.parentElement.children.length <= 1)
        return toast("至少保留一個品項");
      button.parentElement.remove();
      return;
    }
    if (action === "add-quote-item" || action === "add-order-item") {
      $(
        action === "add-quote-item" ? "#quote-edit-items" : "#order-edit-items",
      ).insertAdjacentHTML(
        "beforeend",
        itemRows([{ name: "", quantity: 1, price: 0 }]),
      );
      return;
    }
    if (action === "copy-quote") {
      const q = app.quotes.find((q) => q.id === button.dataset.id);
      await copyLink(q.url);
      return;
    }
    if (action === "cancel-quote") {
      if (!confirm("取消後客人將無法使用此報價，確定取消？")) return;
      await api(`/admin/quotes/${button.dataset.id}/cancel`, {
        method: "POST",
        body: "{}",
      });
      await renderRoute();
      toast("已取消報價");
      return;
    }
    if (action === "retry-notification") {
      await api(
        `/admin/notifications/${encodeURIComponent(button.dataset.id)}/retry`,
        { method: "POST", body: "{}" },
      );
      toast("已排入重試，稍後更新通知狀態");
      await renderRoute();
      return;
    }
  } catch (error) {
    toast(error.message);
  } finally {
    if (button.isConnected) button.disabled = false;
  }
});
async function copyLink(url) {
  try {
    await navigator.clipboard.writeText(url);
    toast("專屬連結已複製，可私訊給客人。");
  } catch {
    $("#modal").innerHTML =
      `<h2>專屬報價連結</h2><p class="small muted">請選取並複製，再私訊給客人。</p><input class="quote-link-input" value="${esc(url)}" readonly aria-label="專屬報價連結"><button class="btn spaced-top" data-action="close-modal">完成</button>`;
    if (!$("#modal").open) $("#modal").showModal();
    $("input", $("#modal")).select();
  }
}
document.addEventListener("input", (event) => {
  if (event.target.closest("#checkout-form")) saveDraft();
});
document.addEventListener("change", (event) => {
  if (
    event.target.name === "shipping_method" &&
    event.target.closest("#checkout-form")
  ) {
    saveDraft();
    $("#shipping-fields").innerHTML = methodFields(
      event.target.value,
      app.draft.shipping,
    );
    $("#date-label").innerHTML =
      `希望${event.target.value === "pickup" ? "面交" : "出貨"}日期 <span class="required">*</span>`;
  }
  if (event.target.id === "requested-date") validateDate();
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!form.id) return;
  event.preventDefault();
  if (form.dataset.busy === "true") return;
  const data = new FormData(form),
    errorNode = $(".form-error", form);
  if (errorNode) errorNode.textContent = "";
  const buttons = $$('button[type="submit"]', form);
  form.dataset.busy = "true";
  buttons.forEach((b) => (b.disabled = true));
  try {
    if (form.id === "checkout-form") {
      if (!app.user) return toast("請先登入 LINE");
      saveDraft();
      validateDate();
      if (!form.reportValidity()) return;
      if (app.attempt) return sendOrder(app.attempt);
      const payload = {
        ...app.draft,
        shipping: formShipping(data),
        ...(app.quote
          ? { quote_token: app.quote.token }
          : {
              items: cartItems().map((p) => ({
                product_id: p.id,
                quantity: p.quantity,
                expected_price: p.price,
              })),
            }),
      };
      await sendOrder({
        key: crypto.randomUUID(),
        userId: app.user.id,
        payload,
      });
      return;
    }
    if (form.id === "filter-form") {
      app.search = data.get("q");
      app.statusFilter = data.get("status");
      await renderRoute();
      return;
    }
    if (form.id === "product-form") {
      const id = form.dataset.id;
      await api(`/admin/products${id ? `/${id}` : ""}`, {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify({
          name: data.get("name"),
          description: data.get("description"),
          price: Number(data.get("price")),
          position: Number(data.get("position")),
          image_url: data.get("image_url"),
          active: data.has("active"),
        }),
      });
      $("#modal").close();
      await loadCatalog(false);
      await renderRoute();
      toast("商品已儲存");
      return;
    }
    if (form.id === "settings-form") {
      await api("/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({
          is_open: data.has("is_open"),
          notice: data.get("notice"),
        }),
      });
      await loadCatalog(false);
      toast("商店設定已儲存");
      return;
    }
    if (form.id === "admin-order-form") {
      const o = app.orderDetail.order,
        notify = event.submitter?.value === "confirm";
      let status = data.get("status");
      if (notify && status === "pending_date") status = "confirmed";
      if (
        status === "cancelled" &&
        !confirm("確定取消此訂單？取消後無法直接恢復。")
      )
        return;
      const payload = {
        version: o.version,
        status,
        confirmed_date: data.get("confirmed_date"),
        payment_status: data.get("payment_status"),
        shipping_fee:
          data.get("shipping_fee") === ""
            ? null
            : Number(data.get("shipping_fee")),
        shipping: formShipping(data),
        customer_name: data.get("customer_name"),
        phone: data.get("phone"),
        tracking_number: data.get("tracking_number"),
        admin_note: data.get("admin_note"),
        items: editorItems($("#order-edit-items")),
        notify_customer: notify,
      };
      await api(`/admin/orders/${form.dataset.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      await renderRoute();
      toast(notify ? "日期已確認，通知已排入傳送。" : "訂單已更新");
      return;
    }
    if (form.id === "quote-form") {
      const result = await api("/admin/quotes", {
        method: "POST",
        body: JSON.stringify({
          title: data.get("title"),
          items: editorItems($("#quote-edit-items")),
          note: data.get("note"),
          recipient_user_id: data.get("recipient_user_id") || null,
          expires_date: data.get("expires_date"),
        }),
      });
      $("#modal").close();
      await renderRoute();
      await copyLink(result.url);
      return;
    }
  } catch (error) {
    if (errorNode?.isConnected) errorNode.textContent = error.message;
    else toast(error.message);
  } finally {
    form.dataset.busy = "false";
    buttons.forEach((b) => {
      if (b.isConnected) b.disabled = false;
    });
  }
});
window.addEventListener("popstate", () => {
  saveDraft();
  renderRoute();
});
async function loadCatalog(render = true) {
  const fresh = await api("/catalog");
  if (!Array.isArray(fresh.products) || !Array.isArray(fresh.closed_dates))
    throw new Error("菜單格式不完整，請稍後重試。");
  const removed = Object.keys(app.cart).some(
    (id) => !fresh.products.some((p) => p.id === id),
  );
  app.cart = Object.fromEntries(
    Object.entries(app.cart).filter(([id]) =>
      fresh.products.some((p) => p.id === id),
    ),
  );
  app.catalog = fresh;
  writeStorage(localStorage, "sr_catalog_v1", fresh);
  writeStorage(localStorage, "sr_cart_v1", app.cart);
  if (
    render &&
    (location.pathname === "/" || location.pathname.startsWith("/quote/"))
  ) {
    saveDraft();
    await renderRoute();
  }
  if (removed) toast("部分商品已下架，已更新您的購物車。");
}
async function boot() {
  const cached = readStorage(localStorage, "sr_catalog_v1", null);
  if (
    cached &&
    Array.isArray(cached.products) &&
    Array.isArray(cached.closed_dates) &&
    typeof cached.min_date === "string"
  ) {
    // Cached data is display-only until current availability is verified.
    app.catalog = { ...cached, is_open: false };
    await renderRoute();
  }
  const [config, session, catalog] = await Promise.allSettled([
    api("/config"),
    api("/session"),
    loadCatalog(false),
  ]);
  if (config.status === "fulfilled") app.config = config.value;
  if (session.status === "fulfilled") app.user = session.value.user;
  await renderRoute();
  if (catalog.status === "rejected") {
    if (!app.catalog) page(errorHtml("目前無法讀取菜單，請檢查網路後重試。"));
    else toast("無法確認最新菜單，目前暫停送單，請重新載入。");
  }
  const params = new URLSearchParams(location.search);
  if (
    app.config.line_ready &&
    (params.has("liff.state") ||
      params.has("code") ||
      /Line\//i.test(navigator.userAgent))
  ) {
    try {
      await loginLine();
    } catch (error) {
      toast(error.message);
    }
  }
}
boot().catch((error) => {
  page(errorHtml(error.message));
});
