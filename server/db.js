import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'tracewell.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS samples (
    id TEXT PRIMARY KEY,
    sample_code TEXT NOT NULL UNIQUE,
    asset_id TEXT NOT NULL UNIQUE,
    sample_category TEXT NOT NULL,
    container_type TEXT NOT NULL,
    barcode_checksum TEXT NOT NULL,
    subject_ref TEXT NOT NULL,
    collection_site TEXT NOT NULL,
    current_stage TEXT NOT NULL,
    current_owner_did TEXT NOT NULL,
    current_org_code TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    min_temp_c REAL NOT NULL,
    max_temp_c REAL NOT NULL,
    max_transit_hours REAL NOT NULL,
    last_temp_c REAL,
    seal_intact INTEGER NOT NULL DEFAULT 1,
    metadata_hash TEXT NOT NULL,
    media_hash TEXT NOT NULL,
    latest_event_hash TEXT,
    latest_credential_id TEXT,
    test_result_summary TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sample_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    milestone_type TEXT NOT NULL,
    actor_did TEXT NOT NULL,
    organisation_code TEXT NOT NULL,
    from_did TEXT,
    to_did TEXT,
    scanned_code TEXT NOT NULL,
    scanned_container TEXT NOT NULL,
    temperature_c REAL,
    seal_intact INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    evidence_hash TEXT NOT NULL,
    chain_event_hash TEXT,
    credential_id TEXT,
    credential_token TEXT,
    credential_status TEXT DEFAULT 'ACTIVE',
    recorded_at TEXT NOT NULL,
    FOREIGN KEY (sample_id) REFERENCES samples(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS guard_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sample_id TEXT NOT NULL,
    action TEXT NOT NULL,
    passed INTEGER NOT NULL,
    checks_json TEXT NOT NULL,
    blocked_reason TEXT,
    actor_org TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (sample_id) REFERENCES samples(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sample_id TEXT NOT NULL,
    sample_code TEXT NOT NULL,
    severity TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    details TEXT NOT NULL,
    credential_id TEXT,
    chain_action TEXT,
    resolved INTEGER NOT NULL DEFAULT 0,
    resolution_note TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT,
    FOREIGN KEY (sample_id) REFERENCES samples(id) ON DELETE CASCADE
  );
`);

export default db;
