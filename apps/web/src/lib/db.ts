// Universal Multi-Dialect Database Adapter (PostgreSQL & MySQL)
// Repository: cygnusorbit/zecratary (GitHub)
// Satisfies Constraint 8 (PostgreSQL primary & MySQL switchable) with zero TS2339 / TS7006 diagnostics

declare const __non_webpack_require__: any;

import { Pool } from 'pg';
import type { PoolConfig } from 'pg';
import { getActiveDatabase } from '@/lib/dbConfig';
import { parseMysqlConfig } from '@/lib/mysql';

export type DatabaseDialect = 'postgres' | 'mysql';

declare global {
  // Global singletons to prevent connection pool leaks across Next.js Fast Refresh
  var __zecratary_pg_pool: Pool | undefined;
  var __zecratary_mysql_pool: any | undefined;
  var __zecratary_current_conn: string | undefined;
  var __zecratary_ssl_unsupported: boolean | undefined;

  interface Array<T> {
    rows?: T[];
    rowCount?: number;
  }
}

export function getDatabaseDialect(): DatabaseDialect {
  return getActiveDatabase();
}

export function isPostgres(): boolean {
  return getDatabaseDialect() === 'postgres';
}

export function isMySQL(): boolean {
  return getDatabaseDialect() === 'mysql';
}

export function getConnectionString(): string {
  const dialect = getDatabaseDialect();
  if (dialect === 'mysql') {
    const mysqlUrl = process.env.MYSQL_URL || process.env.DATABASE_URL;
    if (mysqlUrl) return mysqlUrl;
  }
  const pgUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (pgUrl) return pgUrl;

  return 'postgresql://postgres:postgres@localhost:5432/zecratary';
}

export function parseDbRows<T = any>(res: any): T[] {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (typeof res === 'object' && Array.isArray((res as any).rows)) return (res as any).rows;
  return [];
}

export function parseDbRow<T = any>(res: any): T | null {
  const rows = parseDbRows<T>(res);
  return rows.length > 0 ? rows[0] : null;
}

export function buildPoolConfig(rawConnStr: string, forcePlaintext = false): PoolConfig {
  const cleanConnStr = rawConnStr
    .replace(/([?&])sslmode=[^&]+(&|$)/, '$1')
    .replace(/[?&]$/, '');

  const isLocal =
    rawConnStr.includes('localhost') ||
    rawConnStr.includes('127.0.0.1') ||
    rawConnStr.includes('0.0.0.0') ||
    rawConnStr.includes('::1') ||
    rawConnStr.includes('@postgres:') ||
    rawConnStr.includes('sslmode=disable');

  const isSupabaseOrPooler =
    rawConnStr.includes('supabase') ||
    rawConnStr.includes('pooler') ||
    rawConnStr.includes('aws-0') ||
    rawConnStr.includes('sslmode=require');

  const poolConfig: PoolConfig = {
    connectionString: cleanConnStr,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 30000,
    max: 20,
  };

  if (!forcePlaintext && !globalThis.__zecratary_ssl_unsupported && (!isLocal || isSupabaseOrPooler)) {
    poolConfig.ssl = {
      rejectUnauthorized: false,
    };
  }

  return poolConfig;
}

export function getPool(forcePlaintext = false): Pool | null {
  const rawConnStr = getConnectionString();
  if (!rawConnStr || rawConnStr.includes('[YOUR-PASSWORD]')) {
    return null;
  }

  // Reuse existing pool instance if connection string is unchanged
  if (
    !forcePlaintext &&
    globalThis.__zecratary_pg_pool &&
    globalThis.__zecratary_current_conn === rawConnStr
  ) {
    return globalThis.__zecratary_pg_pool;
  }

  if (globalThis.__zecratary_pg_pool) {
    try {
      globalThis.__zecratary_pg_pool.end().catch(() => {});
    } catch (_) {}
    globalThis.__zecratary_pg_pool = undefined;
  }

  globalThis.__zecratary_current_conn = rawConnStr;

  const poolConfig = buildPoolConfig(rawConnStr, forcePlaintext);
  const newPool = new Pool(poolConfig);

  // Type-safe listener registration preventing TS2339 & TS7006
  (newPool as any).on('error', (err: any) => {
    if (!err?.message?.includes('SSL')) {
      console.warn('[PostgreSQL Pool Notice]:', err?.message || err);
    }
  });

  globalThis.__zecratary_pg_pool = newPool;
  return newPool;
}

/**
 * Universal Dual-Contract getDbPool()
 * Satisfies callers expecting activePool, activePool.pool, or activePool.dialect
 */
export function getDbPool(): any {
  const p: any = getPool();
  if (!p) return null;
  p.pool = p;
  p.dialect = getDatabaseDialect();
  p.query = query;
  return p;
}

// mysql2 parses string URLs with new URL(), which throws "Invalid URL" when the
// password contains '#', '@' or similar. Parse the segments explicitly instead.
function mysqlConnectionTarget(connStr: string): any {
  const parsed = parseMysqlConfig(connStr);
  if (!parsed) return connStr;
  return {
    host: parsed.host,
    port: parsed.port,
    user: parsed.user,
    password: parsed.password,
    database: parsed.database,
    connectTimeout: 8000,
  };
}

export function formatQueryForDialect(sql: string, dialect?: DatabaseDialect): string {
  const d = dialect || getDatabaseDialect();
  if (d === 'postgres') return sql;
  return sql.replace(/\$\d+/g, '?');
}

// Runs a rewrite only on the parts of a statement that are not inside single-quoted string literals.
function mapOutsideLiterals(sql: string, fn: (part: string) => string): string {
  return sql.split(/('(?:[^']|'')*')/).map((part, i) => (i % 2 === 1 ? part : fn(part))).join('');
}

// PostgreSQL-only syntax used across the app, rewritten so the same statement also runs on MySQL / MariaDB.
export function translatePostgresSyntaxForMysql(sql: string): string {
  // A JSONB column with a literal default becomes a nullable LONGTEXT (MySQL cannot default a TEXT column to a literal).
  let out = sql.replace(/\bJSONB\s+(?:NOT\s+NULL\s+)?DEFAULT\s+'(?:[^']|'')*'(?:::\w+)?/gi, 'LONGTEXT NULL');

  // INSERT ... ON CONFLICT (...) DO NOTHING  ->  INSERT IGNORE ...
  if (/ON\s+CONFLICT\s*(\([^)]*\))?\s*DO\s+NOTHING/i.test(out)) {
    out = out.replace(/\s*ON\s+CONFLICT\s*(\([^)]*\))?\s*DO\s+NOTHING/gi, '').replace(/^(\s*)INSERT\s+INTO/i, '$1INSERT IGNORE INTO');
  }

  return mapOutsideLiterals(out, (part) => part
    // INSERT ... ON CONFLICT (id) DO UPDATE SET a = EXCLUDED.a  ->  ON DUPLICATE KEY UPDATE a = VALUES(a)
    .replace(/ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET/gi, 'ON DUPLICATE KEY UPDATE')
    .replace(/\bEXCLUDED\.(\w+)/gi, 'VALUES($1)')
    // type casts such as $1::jsonb or id::text have no MySQL equivalent
    .replace(/::\s*(?:jsonb|json|text|character\s+varying|varchar|int|integer|bigint|smallint|numeric|decimal|real|timestamptz|timestamp|date|boolean|bool|uuid)(?:\(\d+(?:\s*,\s*\d+)?\))?(?:\[\])?/gi, '')
    .replace(/\bILIKE\b/gi, 'LIKE')
    .replace(/\bTIMESTAMP\s+WITH(?:OUT)?\s+TIME\s+ZONE\b/gi, 'DATETIME')
    .replace(/\bTIMESTAMPTZ\b/gi, 'DATETIME')
    .replace(/\bBIGSERIAL\b/gi, 'BIGINT AUTO_INCREMENT')
    .replace(/\bSERIAL\b/gi, 'INT AUTO_INCREMENT')
    .replace(/\bJSONB\b/gi, 'LONGTEXT')
    // `key` is a reserved word in MySQL but an ordinary column name in PostgreSQL
    .replace(/(?<![\w.`])key(?=\s*(?:=|,|\)|[Ii][Ss]\b|[Ii][Nn]\b|[Aa][Ss]\b|[Ff][Rr][Oo][Mm]\b|[Vv][Aa][Rr][Cc][Hh][Aa][Rr]\b|[Tt][Ee][Xx][Tt]\b|[Aa][Ss][Cc]\b|[Dd][Ee][Ss][Cc]\b))/g, '`key`'));
}

// MySQL placeholders are positional (?), PostgreSQL ones are numbered ($1). A numbered placeholder can be reused or
// appear out of order, so the values are re-listed in the order the placeholders occur in the statement.
// An array value expands to a list (so `= ANY($1)` / `IN ($1)` work with an array).
export function prepareMysqlStatement(sql: string, params: any[] = []): { sql: string; params: any[] } {
  sql = mapOutsideLiterals(translatePostgresSyntaxForMysql(sql), (part) =>
    part.replace(/=\s*ANY\s*\(\s*(\$\d+)\s*\)/gi, 'IN ($1)'));
  if (!/\$\d+/.test(sql)) {
    return { sql, params: (params || []).map((v) => (v === undefined ? null : v)) };
  }
  const ordered: any[] = [];
  const text = sql.replace(/\$(\d+)/g, (_m, n) => {
    const v = (params || [])[Number(n) - 1];
    if (Array.isArray(v)) {
      if (v.length === 0) return 'NULL';
      v.forEach((item) => ordered.push(item === undefined ? null : item));
      return v.map(() => '?').join(',');
    }
    ordered.push(v === undefined ? null : v);
    return '?';
  });
  return { sql: text, params: ordered };
}

// A script with several statements is run one statement at a time (MySQL runs a single statement per call).
function splitSqlStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inStr = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inStr && sql[i + 1] === "'") { cur += "''"; i++; continue; }
      inStr = !inStr;
    }
    if (ch === ';' && !inStr) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// MySQL has no ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS: send one plain statement per column or index and
// treat "already exists" as success.
function expandIfNotExists(stmt: string): Array<{ sql: string; ignoreDuplicate: boolean }> {
  const alter = stmt.match(/^\s*ALTER\s+TABLE\s+(\S+)\s+([\s\S]+)$/i);
  if (alter && /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS/i.test(alter[2])) {
    return alter[2].split(/,\s*(?=ADD\s+COLUMN)/i).map((clause) => ({
      sql: 'ALTER TABLE ' + alter[1] + ' ' + clause.replace(/IF\s+NOT\s+EXISTS\s+/i, ''),
      ignoreDuplicate: true
    }));
  }
  if (/^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS/i.test(stmt)) {
    return [{ sql: stmt.replace(/IF\s+NOT\s+EXISTS\s+/i, ''), ignoreDuplicate: true }];
  }
  return [{ sql: stmt, ignoreDuplicate: false }];
}

// PostgreSQL returns JSONB columns as objects; MySQL / MariaDB return the same data as text. These are the JSON columns
// the app stores, so a MySQL result looks exactly like a PostgreSQL one to the code that reads it.
const MYSQL_JSON_COLUMNS = new Set([
  'translations', 'settings', 'theme_colors', 'supported_languages', 'value', 'recipe_types', 'recipe_ids',
  'plan_allocations', 'packages', 'features', 'dictionary', 'token_usage', 'tastes', 'payment_settings', 'metadata',
  'meals', 'manifest', 'files', 'diets', 'collapsed_sections', 'collapsed', 'avoid', 'allowed_models', 'allergies'
]);

function parseMysqlJsonColumns(rows: any[]): void {
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const col of Object.keys(row)) {
      const v = row[col];
      if (typeof v === 'string' && MYSQL_JSON_COLUMNS.has(col) && /^\s*[\[{]/.test(v)) {
        try { row[col] = JSON.parse(v); } catch (_) {}
      }
    }
  }
}

// True when the active engine has a connection configured (the check routes did by reading DATABASE_URL directly).
export function hasDatabaseConnection(): boolean {
  if (getDatabaseDialect() === 'mysql') return Boolean(process.env.MYSQL_URL || process.env.DATABASE_URL);
  const conn = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL;
  return Boolean(conn) && !String(conn).includes('[YOUR-PASSWORD]');
}

// A pg-pool-like object (`query`, `release`) that runs on the active engine, PostgreSQL or MySQL.
export function getAdapterClient(): any {
  return {
    query: async (sql: string, params: any[] = []) => {
      const rows: any = await query(sql, params);
      return { rows, rowCount: rows?.rowCount ?? (Array.isArray(rows) ? rows.length : 0) };
    },
    release: () => {},
    end: async () => {}
  };
}

export async function query<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const dialect = getDatabaseDialect();
  const connStr = getConnectionString();

  if (!connStr || connStr.includes('[YOUR-PASSWORD]')) {
    return [] as T[];
  }

  if (dialect === 'postgres') {
    let activePool = getPool();
    if (!activePool) return [] as T[];

    let client: any = null;
    try {
      try {
        client = await activePool.connect();
      } catch (connectErr: any) {
        if (
          connectErr?.message &&
          connectErr.message.includes('The server does not support SSL connections')
        ) {
          globalThis.__zecratary_ssl_unsupported = true;
          activePool = getPool(true);
          if (!activePool) return [] as T[];
          client = await activePool.connect();
        } else {
          throw connectErr;
        }
      }

      const formattedSql = formatQueryForDialect(sql, 'postgres');
      const res = (!params || params.length === 0)
        ? await client.query(formattedSql)
        : await client.query(formattedSql, params);

      const rows = Array.isArray(res) ? res : (res?.rows || []);
      (rows as any).rows = rows;
      (rows as any).rowCount = rows.length;
      return rows as T[];
    } catch (err: any) {
      console.warn('[PostgreSQL Query Notice]:', err?.message || err);
      throw err;
    } finally {
      if (client) {
        try { client.release(); } catch (_) {}
      }
    }
  } else {
    try {
      let mysqlModule: any = null;
      try {
        mysqlModule = typeof __non_webpack_require__ !== 'undefined'
          ? __non_webpack_require__('mysql2/promise')
          : eval('require')('mysql2/promise');
      } catch (_) {
        mysqlModule = await import('mysql2/promise').catch(() => null);
      }

      if (!mysqlModule) {
        console.warn('[MySQL] mysql2 driver not available, returning empty set.');
        return [] as T[];
      }

      const connection = await mysqlModule.createConnection(mysqlConnectionTarget(connStr));
      try {
        const noParams = !params || params.length === 0;
        const translated = translatePostgresSyntaxForMysql(sql);
        const pieces: Array<{ sql: string; ignoreDuplicate: boolean }> = [];
        for (const stmt of (noParams ? splitSqlStatements(translated) : [translated])) pieces.push(...expandIfNotExists(stmt));

        let resultRows: any = [];
        for (const piece of pieces) {
          try {
            if (noParams) {
              [resultRows] = await connection.query(piece.sql);
            } else {
              const prepared = prepareMysqlStatement(piece.sql, params);
              [resultRows] = await connection.execute(prepared.sql, prepared.params);
            }
          } catch (stmtErr: any) {
            const dup = stmtErr?.errno === 1060 || stmtErr?.errno === 1061 || stmtErr?.code === 'ER_DUP_FIELDNAME' || stmtErr?.code === 'ER_DUP_KEYNAME';
            if (piece.ignoreDuplicate && dup) continue;
            throw stmtErr;
          }
        }
        const rows = Array.isArray(resultRows) ? resultRows : [];
        if (rows.length > 0) parseMysqlJsonColumns(rows);
        // UPDATE / INSERT / DELETE return a result header instead of rows: expose how many rows it changed.
        const affected = Array.isArray(resultRows) ? rows.length : Number((resultRows as any)?.affectedRows ?? 0);
        (rows as any).rows = rows;
        (rows as any).rowCount = affected;
        (rows as any).affectedRows = affected;
        return rows as T[];
      } finally {
        await connection.end().catch(() => {});
      }
    } catch (mysqlErr: any) {
      console.warn('[MySQL Query Notice]:', mysqlErr?.message || mysqlErr);
      throw mysqlErr;
    }
  }
}

export async function transaction<T = any>(callback: (client: any, dialect?: DatabaseDialect) => Promise<T>): Promise<T> {
  const dialect = getDatabaseDialect();
  const rawPool = getPool();

  if (!rawPool) {
    throw new Error('Database pool not available for transaction.');
  }

  if (dialect === 'postgres') {
    const client = await rawPool.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(client, 'postgres');
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } else {
    try {
      let mysqlModule: any = null;
      try {
        mysqlModule = typeof __non_webpack_require__ !== 'undefined'
          ? __non_webpack_require__('mysql2/promise')
          : eval('require')('mysql2/promise');
      } catch (_) {
        mysqlModule = await import('mysql2/promise').catch(() => null);
      }

      if (!mysqlModule) {
        throw new Error('MySQL driver unavailable for transaction.');
      }

      const connection = await mysqlModule.createConnection(mysqlConnectionTarget(getConnectionString()));
      try {
        await connection.beginTransaction();
        const result = await callback(connection, 'mysql');
        await connection.commit();
        return result;
      } catch (err) {
        await connection.rollback().catch(() => {});
        throw err;
      } finally {
        await connection.end().catch(() => {});
      }
    } catch (mErr) {
      throw mErr;
    }
  }
}

export async function closePool(): Promise<void> {
  if (globalThis.__zecratary_pg_pool) {
    try {
      await globalThis.__zecratary_pg_pool.end();
    } catch (_) {}
    globalThis.__zecratary_pg_pool = undefined;
  }
}

// Named adaptive pool Proxy forwarding method calls dynamically
export const pool: any = new Proxy({} as any, {
  get(_target, prop) {
    if (prop === 'getDbPool') return getDbPool;
    if (prop === 'query') return query;
    if (prop === 'getPool') return getPool;
    if (prop === 'dialect') return getDatabaseDialect();
    const active: any = getPool();
    if (!active) {
      if (prop === 'then') return undefined;
      if (prop === 'connect') return async () => ({
        query: async () => ({ rows: [], rowCount: 0 }),
        release: () => {},
      });
      if (prop === 'query') return async () => {
        const r: any[] = [];
        (r as any).rows = r;
        (r as any).rowCount = 0;
        return r;
      };
      if (prop === 'on') return () => {};
      if (prop === 'end') return async () => {};
      return undefined;
    }
    if (prop === 'pool') return active;
    const val = active[prop];
    return typeof val === 'function' ? val.bind(active) : val;
  }
});

export const db = pool;

const defaultExport: any = new Proxy(
  {
    query,
    getDatabaseDialect,
    getConnectionString,
    getPool,
    getDbPool,
    isPostgres,
    isMySQL,
    parseDbRows,
    parseDbRow,
    formatQueryForDialect,
    closePool,
    pool,
    db,
    transaction,
  },
  {
    get(target: any, prop: string | symbol) {
      if (prop in target) {
        return target[prop];
      }
      const active: any = getPool();
      if (active && prop in active) {
        const val = active[prop];
        return typeof val === 'function' ? val.bind(active) : val;
      }
      return undefined;
    }
  }
);

export default defaultExport;
