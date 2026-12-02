import { EXPECTED_COLUMNS } from './expectedColumns';

// Adds, on either engine, every column the code expects but an older database lacks.
// Definitions are collected from the code's own CREATE TABLE statements (scripts/gen-expected-schema.mjs).

const LONG_TYPES = /^(TEXT|LONGTEXT|MEDIUMTEXT|TINYTEXT|JSON|JSONB|BLOB|LONGBLOB)\b/i;

function splitDefault(def: string): { type: string; dflt: string | null } {
  const m = def.match(/^(.*?)(?:\s+DEFAULT\s+(.+))?$/i);
  let type = (m?.[1] || def).trim();
  let dflt = m?.[2] ? m[2].trim() : null;
  type = type.replace(/\s+ON UPDATE\s+\S+/i, '').replace(/\s+(NULL)$/i, '').trim();
  if (dflt) dflt = dflt.replace(/\s+ON UPDATE\s+\S+/i, '').replace(/\s+NULL$/i, '').trim();
  return { type, dflt };
}

export function postgresColumnDdl(def: string): string {
  let { type, dflt } = splitDefault(def);
  const t = type.toUpperCase();
  if (/^TINYINT\(1\)|^BOOL/.test(t)) {
    type = 'BOOLEAN';
    if (dflt === '1') dflt = 'TRUE'; else if (dflt === '0') dflt = 'FALSE';
  } else if (/^(LONGTEXT|MEDIUMTEXT|TINYTEXT)/.test(t)) type = 'TEXT';
  else if (/^DATETIME/.test(t)) type = 'TIMESTAMP';
  else if (/^JSON$/.test(t)) type = 'JSONB';
  else if (/^DOUBLE/.test(t)) type = 'DOUBLE PRECISION';
  else if (/^TINYINT|^SMALLINT/.test(t)) type = 'SMALLINT';
  if (dflt && /\(\s*\)|UUID/i.test(dflt) && !/^(NOW\(\)|CURRENT_TIMESTAMP)$/i.test(dflt)) dflt = null;
  return `${type}${dflt ? ` DEFAULT ${dflt}` : ''}`;
}

export function mysqlColumnDdl(def: string): string {
  let { type, dflt } = splitDefault(def);
  const t = type.toUpperCase();
  if (/^JSONB?$/.test(t)) { type = 'LONGTEXT'; dflt = null; }
  else if (/^TIMESTAMP WITH TIME ZONE|^TIMESTAMPTZ|^TIMESTAMP\b/.test(t)) type = 'DATETIME';
  else if (/^NUMERIC/.test(t)) type = type.replace(/^NUMERIC/i, 'DECIMAL');
  else if (/^BOOLEAN|^BOOL$/.test(t)) type = 'TINYINT(1)';
  else if (/^INTEGER$/.test(t)) type = 'INT';
  else if (/^DOUBLE PRECISION/.test(t)) type = 'DOUBLE';
  else if (/^VARCHAR$/.test(t)) type = 'VARCHAR(255)';
  if (LONG_TYPES.test(type)) dflt = null;
  if (dflt) {
    dflt = dflt.replace(/::\w+/g, '').trim();
    if (/^NOW\(\)$/i.test(dflt)) dflt = 'CURRENT_TIMESTAMP';
    else if (/^(TRUE|FALSE)$/i.test(dflt)) dflt = dflt.toUpperCase() === 'TRUE' ? '1' : '0';
    else if (/\(/.test(dflt) && !/^CURRENT_TIMESTAMP/i.test(dflt)) dflt = null;
  }
  return `${type} NULL${dflt ? ` DEFAULT ${dflt}` : ''}`;
}

const SAFE_IDENT = /^[a-z_][a-z0-9_]*$/;

export async function healPostgresColumns(client: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<void> {
  let existing: Record<string, Set<string>> = {};
  try {
    const res = await client.query(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()`);
    for (const r of res.rows || []) (existing[r.table_name] ||= new Set()).add(r.column_name);
  } catch (_) { return; }
  for (const [table, cols] of Object.entries(EXPECTED_COLUMNS)) {
    if (!existing[table] || !SAFE_IDENT.test(table)) continue;
    for (const [col, def] of Object.entries(cols)) {
      if (existing[table].has(col) || !SAFE_IDENT.test(col)) continue;
      try { await client.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${col}" ${postgresColumnDdl(def)}`); } catch (_) {}
    }
  }
}

export async function healMysqlColumns(connection: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<void> {
  let existing: Record<string, Set<string>> = {};
  try {
    const [rows]: any = await connection.query(`SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`);
    for (const r of rows || []) (existing[String(r.t).toLowerCase()] ||= new Set()).add(String(r.c).toLowerCase());
  } catch (_) { return; }
  for (const [table, cols] of Object.entries(EXPECTED_COLUMNS)) {
    if (!existing[table] || !SAFE_IDENT.test(table)) continue;
    for (const [col, def] of Object.entries(cols)) {
      if (existing[table].has(col) || !SAFE_IDENT.test(col)) continue;
      try { await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${mysqlColumnDdl(def)}`); } catch (_) {}
    }
  }
}
