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

module.exports = function articleStockEmplacementFkIdsMigration(db) {
  if (!db) return;
  db.pragma("foreign_keys = ON");
  if (!tableExists(db, "articles")) return;
  if (!tableExists(db, "depot_magasin_emplacement")) return;
  if (!tableHasColumn(db, "articles", "stock_default_depot_id")) return;
  if (!tableHasColumn(db, "articles", "stock_default_emplacement_id")) return;

  const tx = db.transaction(() => {
    db.exec(`
      UPDATE articles
      SET stock_default_emplacement_id = (
        SELECT e.id
        FROM depot_magasin_emplacement e
        WHERE TRIM(COALESCE(e.depot_id, '')) = TRIM(COALESCE(articles.stock_default_depot_id, ''))
          AND LOWER(TRIM(COALESCE(e.code, ''))) = LOWER(TRIM(COALESCE(articles.stock_default_emplacement_id, '')))
        LIMIT 1
      )
      WHERE TRIM(COALESCE(stock_default_depot_id, '')) <> ''
        AND TRIM(COALESCE(stock_default_emplacement_id, '')) <> ''
        AND NOT EXISTS (
          SELECT 1
          FROM depot_magasin_emplacement by_id
          WHERE TRIM(COALESCE(by_id.id, '')) = TRIM(COALESCE(articles.stock_default_emplacement_id, ''))
        )
        AND EXISTS (
          SELECT 1
          FROM depot_magasin_emplacement by_code
          WHERE TRIM(COALESCE(by_code.depot_id, '')) = TRIM(COALESCE(articles.stock_default_depot_id, ''))
            AND LOWER(TRIM(COALESCE(by_code.code, ''))) = LOWER(TRIM(COALESCE(articles.stock_default_emplacement_id, '')))
        );
    `);
  });

  tx();
};

