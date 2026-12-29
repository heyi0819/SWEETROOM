PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO settings VALUES ('is_open', '0');
INSERT OR IGNORE INTO settings VALUES ('notice', '新鮮手作，為每一份日常留點甜。');
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, line_user_id TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  friend INTEGER NOT NULL DEFAULT 0, expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK(price >= 0), active INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0, image_url TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS closed_dates (date TEXT PRIMARY KEY, note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, title TEXT NOT NULL,
  items_json TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  recipient_user_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'offered' CHECK(status IN ('offered', 'accepted', 'cancelled')),
  expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, order_no TEXT UNIQUE NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
  source TEXT NOT NULL DEFAULT 'standard', quote_id TEXT UNIQUE REFERENCES quotes(id),
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_date'
    CHECK(status IN ('pending_date','confirmed','making','shipped','completed','cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK(payment_status IN ('unpaid','paid')),
  customer_name TEXT NOT NULL, phone TEXT NOT NULL,
  requested_date TEXT NOT NULL, confirmed_date TEXT,
  shipping_method TEXT NOT NULL CHECK(shipping_method IN ('pickup','store','courier')),
  shipping_json TEXT NOT NULL, items_json TEXT NOT NULL,
  subtotal INTEGER NOT NULL CHECK(subtotal >= 0), shipping_fee INTEGER CHECK(shipping_fee >= 0),
  note TEXT NOT NULL DEFAULT '', admin_note TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
  UNIQUE(user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS orders_customer ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_date ON orders(status, requested_date);
CREATE TABLE IF NOT EXISTS order_events (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
  message TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS order_events_order ON order_events(order_id, created_at);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
  recipient TEXT NOT NULL, message TEXT NOT NULL, retry_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0, next_at TEXT NOT NULL,
  locked_until TEXT, last_error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  UNIQUE(order_id, id)
);
CREATE INDEX IF NOT EXISTS notifications_due ON notifications(status, next_at);
