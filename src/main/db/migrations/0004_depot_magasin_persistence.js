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

const normalizeText = (value) => String(value || "").trim();

const toIsoDate = (value, fallback) => {
  const normalized = normalizeText(value);
  return normalized || fallback;
};

const buildEmplacementId = (depotId, code) => {
  const baseDepot = normalizeText(depotId).replace(/[^a-zA-Z0-9_-]+/g, "-");
  const baseCode = normalizeText(code).replace(/[^a-zA-Z0-9_-]+/g, "-");
  const suffix = Math.random().toString(36).slice(2, 10);
  return `empl-${baseDepot || "depot"}-${baseCode || "code"}-${suffix}`;
};

module.exports = function depotMagasinPersistenceMigration(db) {
  if (!db) return;
  db.pragma("foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS depot_magasin (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      address TEXT,
      created_at TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS depot_emplacement (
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
    CREATE INDEX IF NOT EXISTS idx_depot_emplacement_depot_id ON depot_emplacement (depot_id);
    CREATE INDEX IF NOT EXISTS idx_depot_emplacement_code ON depot_emplacement (code);
  `);

  const tx = db.transaction(() => {
    const now = new Date().toISOString();

    if (tableExists(db, "depot_magasins")) {
      db.prepare(
        `
        INSERT OR IGNORE INTO depot_magasin (id, name, address, created_at, updated_at)
        SELECT
          id,
          CASE
            WHEN TRIM(COALESCE(name, '')) = '' THEN 'Depot principal'
            ELSE TRIM(name)
          END,
          NULLIF(TRIM(COALESCE(address, '')), ''),
          COALESCE(created_at, ?),
          COALESCE(updated_at, ?)
        FROM depot_magasins
      `
      ).run(now, now);
    }

    if (tableExists(db, "depot_emplacements")) {
      const hasCodeColumn = tableHasColumn(db, "depot_emplacements", "code");
      const hasNameColumn = tableHasColumn(db, "depot_emplacements", "name");
      let codeExpr = "''";
      if (hasCodeColumn && hasNameColumn) {
        codeExpr = "COALESCE(NULLIF(TRIM(code), ''), NULLIF(TRIM(name), ''))";
      } else if (hasCodeColumn) {
        codeExpr = "NULLIF(TRIM(code), '')";
      } else if (hasNameColumn) {
        codeExpr = "NULLIF(TRIM(name), '')";
      }
      const rows = db
        .prepare(
          `
          SELECT
            id,
            depot_id,
            ${codeExpr} AS code,
            created_at,
            updated_at
          FROM depot_emplacements
          ORDER BY created_at ASC
        `
        )
        .all();
      const insertEmplacement = db.prepare(
        `
        INSERT OR IGNORE INTO depot_emplacement (
          id,
          depot_id,
          code,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?)
      `
      );
      const seen = new Set();
      rows.forEach((row) => {
        const depotId = normalizeText(row?.depot_id);
        const code = normalizeText(row?.code);
        if (!depotId || !code) return;
        const dedupeKey = `${depotId}::${code.toLowerCase()}`;
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);
        insertEmplacement.run(
          normalizeText(row?.id) || buildEmplacementId(depotId, code),
          depotId,
          code,
          toIsoDate(row?.created_at, now),
          toIsoDate(row?.updated_at, now)
        );
      });
    }

    const hasAnyDepot = db.prepare("SELECT 1 FROM depot_magasin LIMIT 1").get();
    if (!hasAnyDepot) {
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
