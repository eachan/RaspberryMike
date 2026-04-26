import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "fs";
import path from "path";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  sqlite?: Database.Database;
};

function getDataDir() {
  const dir = path.join(process.cwd(), ".data");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getSqlite(): Database.Database {
  if (globalForDb.sqlite) return globalForDb.sqlite;
  const dbPath = path.join(getDataDir(), "intake.db");
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  globalForDb.sqlite = sqlite;
  return sqlite;
}

export const db = drizzle(getSqlite(), { schema });

export function runMigrations() {
  const sqlite = getSqlite();
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS intake_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      property_id TEXT NOT NULL,
      resident_name TEXT NOT NULL,
      resident_phone TEXT NOT NULL,
      resident_email TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      intake_record TEXT,
      dispatch_job_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS intake_messages (
      id TEXT PRIMARY KEY NOT NULL,
      session_id TEXT NOT NULL REFERENCES intake_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dispatch_jobs (
      id TEXT PRIMARY KEY NOT NULL,
      session_id TEXT NOT NULL REFERENCES intake_sessions(id) ON DELETE CASCADE,
      contractor_name TEXT NOT NULL,
      contractor_phone TEXT NOT NULL,
      trade TEXT NOT NULL,
      priority TEXT NOT NULL,
      scheduled_start INTEGER NOT NULL,
      scheduled_end INTEGER NOT NULL,
      status TEXT NOT NULL,
      parts_list TEXT,
      timeline TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_session ON intake_messages(session_id);
  `);
  try {
    sqlite.exec(
      `ALTER TABLE intake_sessions ADD COLUMN conversation_summary TEXT`
    );
  } catch {
    /* column already exists */
  }
}
