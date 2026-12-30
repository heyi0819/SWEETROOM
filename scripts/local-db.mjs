import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// A small D1-compatible adapter for local development and tests. Production uses
// Cloudflare D1 directly; the application SQL and Worker are shared unchanged.
export class LocalDB {
  constructor(path = ":memory:") {
    this.sqlite = new DatabaseSync(path);
    this.sqlite.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;");
    this.sqlite.exec(
      readFileSync(
        fileURLToPath(
          new URL("../migrations/0001_initial.sql", import.meta.url),
        ),
        "utf8",
      ),
    );
  }
  prepare(sql) {
    const db = this;
    return {
      args: [],
      bind(...args) {
        this.args = args;
        return this;
      },
      async first(column) {
        const row = db.sqlite.prepare(sql).get(...this.args) || null;
        return column ? (row?.[column] ?? null) : row;
      },
      async all() {
        return {
          success: true,
          results: db.sqlite.prepare(sql).all(...this.args),
        };
      },
      execute() {
        const result = db.sqlite.prepare(sql).run(...this.args);
        return {
          success: true,
          meta: {
            changes: Number(result.changes),
            last_row_id: Number(result.lastInsertRowid),
          },
        };
      },
      async run() {
        return this.execute();
      },
    };
  }
  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.execute());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close() {
    this.sqlite.close();
  }
}
