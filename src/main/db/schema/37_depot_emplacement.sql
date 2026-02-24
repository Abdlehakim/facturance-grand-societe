CREATE TABLE IF NOT EXISTS "depot_magasin_emplacement" (
  "id" TEXT PRIMARY KEY,
  "depot_id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "created_at" TEXT,
  "updated_at" TEXT,
  UNIQUE (depot_id, code),
  FOREIGN KEY (depot_id) REFERENCES depot_magasin(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_depot_magasin_emplacement_depot_id ON depot_magasin_emplacement (depot_id);

CREATE INDEX IF NOT EXISTS idx_depot_magasin_emplacement_code ON depot_magasin_emplacement (code);
