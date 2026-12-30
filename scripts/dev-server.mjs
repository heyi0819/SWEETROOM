import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.js";
import { taipeiDate } from "../src/domain.js";
import { LocalDB } from "./local-db.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const dataDir = resolve(root, ".local");
await mkdir(dataDir, { recursive: true });
const db = new LocalDB(
  process.env.SWEETROOM_DB_PATH || resolve(dataDir, "sweetroom.sqlite"),
);
const portFlag = process.argv.indexOf("--port");
const port = Number(
  portFlag >= 0 ? process.argv[portFlag + 1] : process.env.PORT || 3000,
);
const publicRoot = resolve(root, "public");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
if (!db.sqlite.prepare("SELECT id FROM products LIMIT 1").get()) {
  const products = [
    ["demo-original", "原味手作貝果", "簡單麥香，越嚼越喜歡的日常經典。", 45],
    ["demo-sesame", "濃香芝麻貝果", "細緻芝麻香氣，陪伴慢下來的早晨。", 55],
    ["demo-cheese", "雙重乳酪貝果", "鹹香乳酪與柔韌口感，剛剛好的滿足。", 65],
    ["demo-cocoa", "可可巧克力貝果", "濃醇可可，為今天多留一點甜。", 65],
  ];
  for (const [index, p] of products.entries())
    db.sqlite
      .prepare(
        "INSERT INTO products (id,name,description,price,position,updated_at) VALUES (?,?,?,?,?,?)",
      )
      .run(...p, index, new Date().toISOString());
  db.sqlite.prepare("UPDATE settings SET value='1' WHERE key='is_open'").run();
}
// Every sample is fictional and lives only in the ignored local SQLite file.
for (const [id, line, name] of [
  ["demo-owner", "demo-admin", "店長示範帳號"],
  ["demo-buyer", "demo-customer", "甜點愛好者"],
]) {
  db.sqlite
    .prepare("INSERT OR IGNORE INTO users VALUES (?,?,?,?)")
    .run(id, line, name, new Date().toISOString());
}
if (!db.sqlite.prepare("SELECT id FROM orders LIMIT 1").get()) {
  const created = new Date().toISOString();
  db.sqlite
    .prepare(
      `INSERT INTO orders(id,order_no,user_id,idempotency_key,customer_name,phone,requested_date,shipping_method,shipping_json,items_json,subtotal,shipping_fee,note,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      "demo-order-1",
      "SR-DEMO-001",
      "demo-buyer",
      "demo-seed-order-001",
      "小暖（範例）",
      "0912000000",
      taipeiDate(Date.now(), 4),
      "pickup",
      JSON.stringify({ location: "宜蘭車站附近（範例）", time: "下午 3–5 點" }),
      JSON.stringify([
        {
          product_id: "demo-original",
          name: "原味手作貝果",
          quantity: 3,
          price: 45,
        },
        {
          product_id: "demo-sesame",
          name: "濃香芝麻貝果",
          quantity: 2,
          price: 55,
        },
      ]),
      245,
      0,
      "這是示範訂單，不會通知真實客人。",
      created,
      created,
    );
  db.sqlite
    .prepare("INSERT INTO order_events VALUES (?,?,?,?)")
    .run(
      "demo-event-1",
      "demo-order-1",
      "訂單已成立，等待店家確認日期",
      created,
    );
}
const env = {
  DB: db,
  ENVIRONMENT: "development",
  DEMO_MODE: "true",
  ASSETS: {
    async fetch(request) {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(request.url).pathname);
      } catch {
        return new Response("Bad path", { status: 400 });
      }
      if (pathname === "/_headers" || pathname.includes("\0"))
        return new Response("Not found", { status: 404 });
      const path = resolve(publicRoot, "." + pathname);
      if (!path.startsWith(publicRoot + sep) && path !== publicRoot)
        return new Response("Not found", { status: 404 });
      let file = path,
        content;
      try {
        content = await readFile(file);
      } catch {
        file = resolve(publicRoot, "index.html");
        content = await readFile(file);
      }
      return new Response(content, {
        headers: {
          "Content-Type": mime[extname(file)] || "application/octet-stream",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
        },
      });
    },
  },
};
const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 40000) {
        res.writeHead(413);
        res.end("Payload too large");
        return;
      }
      chunks.push(chunk);
    }
    const origin = `http://${req.headers.host || `localhost:${port}`}`;
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers))
      if (value)
        headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    const request = new Request(new URL(req.url, origin), {
      method: req.method,
      headers,
      ...(!["GET", "HEAD"].includes(req.method)
        ? { body: Buffer.concat(chunks) }
        : {}),
    });
    const pending = [];
    const response = await worker.fetch(request, env, {
      waitUntil: (p) => pending.push(p),
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
    await Promise.allSettled(pending);
  } catch {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Local server error" }));
  }
});
server.listen(port, "0.0.0.0", () =>
  console.log(
    `Sweetroom local demonstration: http://localhost:${port}\nNo LINE messages are sent. Data: ${dataDir}`,
  ),
);
process.on("SIGTERM", () =>
  server.close(() => {
    db.close();
    process.exit(0);
  }),
);
