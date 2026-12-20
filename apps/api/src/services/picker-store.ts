import crypto from 'node:crypto';
import type { PickerPurpose, PickerRichPayload } from '@utest/shared';
import { pool } from '../db/index.js';

export interface PickerSessionEntry {
  token: string;
  studyId: string;
  userId: string;
  purpose: PickerPurpose;
  status: 'pending' | 'picked';
  selector?: string;
  pageUrl?: string;
  elementTag?: string;
  elementText?: string;
  payload?: PickerRichPayload;
  expiresAt: number;
}

interface PickerRow {
  token: string;
  study_id: string;
  user_id: string;
  purpose: string;
  status: string;
  selector: string | null;
  page_url: string | null;
  element_tag: string | null;
  element_text: string | null;
  payload_json: string | null;
  expires_at: Date | string;
}

const TTL_MS = 10 * 60 * 1000; // 10 minutes
const PRUNE_INTERVAL_MS = 60 * 1000; // throttle cleanup to once per minute per process
let tableReady: Promise<void> | null = null;
let lastPrunedAt = 0;

function ensurePickerTable(): Promise<void> {
  if (!tableReady) {
    tableReady = pool
      .query(
        `
        CREATE TABLE IF NOT EXISTS _utest_picker_sessions (
          token TEXT PRIMARY KEY,
          study_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          purpose TEXT NOT NULL,
          status TEXT NOT NULL,
          selector TEXT,
          page_url TEXT,
          element_tag TEXT,
          element_text TEXT,
          payload_json TEXT,
          expires_at TIMESTAMPTZ NOT NULL
        );
        ALTER TABLE _utest_picker_sessions
          ADD COLUMN IF NOT EXISTS payload_json TEXT;
        CREATE INDEX IF NOT EXISTS _utest_picker_sessions_expires_at_idx
          ON _utest_picker_sessions (expires_at);
      `,
      )
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

function rowToEntry(row: PickerRow): PickerSessionEntry {
  let parsedPayload: PickerRichPayload | undefined;
  if (row.payload_json) {
    try {
      parsedPayload = JSON.parse(row.payload_json) as PickerRichPayload;
    } catch {
      parsedPayload = undefined;
    }
  }
  return {
    token: row.token,
    studyId: row.study_id,
    userId: row.user_id,
    purpose: row.purpose as PickerPurpose,
    status: row.status as PickerSessionEntry['status'],
    ...(row.selector !== null ? { selector: row.selector } : {}),
    ...(row.page_url !== null ? { pageUrl: row.page_url } : {}),
    ...(row.element_tag !== null ? { elementTag: row.element_tag } : {}),
    ...(row.element_text !== null ? { elementText: row.element_text } : {}),
    ...(parsedPayload !== undefined ? { payload: parsedPayload } : {}),
    expiresAt: new Date(row.expires_at).getTime(),
  };
}

async function pruneExpired(): Promise<void> {
  const now = Date.now();
  if (now - lastPrunedAt < PRUNE_INTERVAL_MS) return;
  lastPrunedAt = now;
  await pool.query('DELETE FROM _utest_picker_sessions WHERE expires_at <= NOW()');
}

export async function createPickerSession(
  studyId: string,
  userId: string,
  purpose: PickerPurpose = 'success_target',
): Promise<PickerSessionEntry> {
  await ensurePickerTable();
  await pruneExpired();

  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + TTL_MS);

  await pool.query(
    `INSERT INTO _utest_picker_sessions (token, study_id, user_id, purpose, status, expires_at)
     VALUES ($1, $2, $3, $4, 'pending', $5)`,
    [token, studyId, userId, purpose, expiresAt],
  );

  return {
    token,
    studyId,
    userId,
    purpose,
    status: 'pending',
    expiresAt: expiresAt.getTime(),
  };
}

export async function getPickerSession(token: string): Promise<PickerSessionEntry | null> {
  await ensurePickerTable();
  await pruneExpired();

  const result = await pool.query<PickerRow>(
    `SELECT token, study_id, user_id, purpose, status, selector, page_url, element_tag, element_text, payload_json, expires_at
     FROM _utest_picker_sessions
     WHERE token = $1 AND expires_at > NOW()`,
    [token],
  );

  const row = result.rows[0];
  return row ? rowToEntry(row) : null;
}

export async function completePickerSession(
  token: string,
  data: {
    selector: string;
    pageUrl: string;
    elementTag: string;
    elementText: string;
    payload?: Record<string, unknown>;
  },
): Promise<PickerSessionEntry | null> {
  await ensurePickerTable();

  const payloadJson = data.payload ? JSON.stringify(data.payload) : null;

  const result = await pool.query<PickerRow>(
    `UPDATE _utest_picker_sessions
     SET status = 'picked',
         selector = $2,
         page_url = $3,
         element_tag = $4,
         element_text = $5,
         payload_json = $6
     WHERE token = $1 AND expires_at > NOW()
     RETURNING token, study_id, user_id, purpose, status, selector, page_url, element_tag, element_text, payload_json, expires_at`,
    [token, data.selector, data.pageUrl, data.elementTag, data.elementText, payloadJson],
  );

  const row = result.rows[0];
  return row ? rowToEntry(row) : null;
}
