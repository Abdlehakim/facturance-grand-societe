"use strict";

const tableExists = (db, table) =>
  !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
    .get(String(table || "").trim());

const tableHasColumn = (db, table, column) => {
  const tableName = String(table || "").trim();
  const columnName = String(column || "").trim();
  if (!tableName || !columnName) return false;
  try {
    const rows = db.prepare(`PRAGMA table_info("${tableName.replace(/"/g, "\"\"")}")`).all();
    return rows.some((row) => String(row?.name || "").trim() === columnName);
  } catch {
    return false;
  }
};

const quoteIdentifier = (value) => `"${String(value || "").replace(/"/g, "\"\"")}"`;

const addColumnIfMissing = (db, table, column, definition) => {
  if (!tableExists(db, table)) return;
  if (tableHasColumn(db, table, column)) return;
  db.exec(
    `ALTER TABLE ${quoteIdentifier(table)} ADD COLUMN ${quoteIdentifier(column)} ${String(definition || "TEXT").trim()}`
  );
};

const resolveCodeExpression = (db, tableName) => {
  const hasCode = tableHasColumn(db, tableName, "code");
  const hasName = tableHasColumn(db, tableName, "name");
  if (hasCode && hasName) {
    return "COALESCE(NULLIF(TRIM(code), ''), NULLIF(TRIM(name), ''))";
  }
  if (hasCode) return "NULLIF(TRIM(code), '')";
  if (hasName) return "NULLIF(TRIM(name), '')";
  return "NULL";
};

const importLegacyEmplacements = (db, sourceTable) => {
  if (!tableExists(db, sourceTable)) return;
  const codeExpr = resolveCodeExpression(db, sourceTable);
  db.exec(
    `
    INSERT OR IGNORE INTO depot_magasin_emplacement (
      id,
      depot_id,
      code,
      created_at,
      updated_at
    )
    SELECT
      COALESCE(NULLIF(TRIM(id), ''), 'empl-' || lower(hex(randomblob(8)))),
      TRIM(depot_id),
      ${codeExpr},
      COALESCE(created_at, datetime('now')),
      COALESCE(updated_at, datetime('now'))
    FROM ${quoteIdentifier(sourceTable)}
    WHERE TRIM(COALESCE(depot_id, '')) <> ''
      AND TRIM(COALESCE(${codeExpr}, '')) <> ''
  `
  );
};

module.exports = function articleStockManagementSchemaMigration(db) {
  if (!db) return;
  db.pragma("foreign_keys = ON");

  const tx = db.transaction(() => {
    addColumnIfMissing(db, "articles", "stock_default_depot_id", "TEXT");
    addColumnIfMissing(db, "articles", "stock_default_emplacement_id", "TEXT");
    addColumnIfMissing(db, "articles", "stock_allow_negative", "INTEGER NOT NULL DEFAULT 0");
    addColumnIfMissing(db, "articles", "stock_block_insufficient", "INTEGER NOT NULL DEFAULT 0");
    addColumnIfMissing(db, "articles", "stock_alert_enabled", "INTEGER NOT NULL DEFAULT 0");
    addColumnIfMissing(db, "articles", "stock_min_qty", "INTEGER NOT NULL DEFAULT 0");
    addColumnIfMissing(db, "articles", "stock_max_qty", "INTEGER");

    if (tableExists(db, "articles")) {
      db.exec(`
        UPDATE articles
        SET
          stock_allow_negative = COALESCE(stock_allow_negative, 0),
          stock_block_insufficient = COALESCE(stock_block_insufficient, 0),
          stock_alert_enabled = COALESCE(stock_alert_enabled, COALESCE(stock_alert, 0)),
          stock_min_qty = COALESCE(stock_min_qty, CAST(COALESCE(stock_min, 0) AS INTEGER))
      `);
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS depot_magasin (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT,
        created_at TEXT,
        updated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS depot_magasin_emplacement (
        id TEXT PRIMARY KEY,
        depot_id TEXT NOT NULL,
        code TEXT NOT NULL,
        created_at TEXT,
        updated_at TEXT,
        UNIQUE (depot_id, code),
        FOREIGN KEY (depot_id) REFERENCES depot_magasin(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_depot_magasin_name ON depot_magasin (name);
      CREATE INDEX IF NOT EXISTS idx_depot_magasin_updated_at ON depot_magasin (updated_at);
      CREATE INDEX IF NOT EXISTS idx_depot_magasin_emplacement_depot_id ON depot_magasin_emplacement (depot_id);
      CREATE INDEX IF NOT EXISTS idx_depot_magasin_emplacement_code ON depot_magasin_emplacement (code);
    `);

    importLegacyEmplacements(db, "depot_emplacement");
    importLegacyEmplacements(db, "depot_emplacements");

    const hasAnyDepot = db.prepare("SELECT 1 FROM depot_magasin LIMIT 1").get();
    if (!hasAnyDepot) {
      const now = new Date().toISOString();
      db.prepare(
        `
        INSERT INTO depot_magasin (id, name, address, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `
      ).run("depot-principal", "Depot principal", null, now, now);
    }
  });

  tx();
};
