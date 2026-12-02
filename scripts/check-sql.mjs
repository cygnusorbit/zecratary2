#!/usr/bin/env node
// Guards DB portability (MySQL <-> PostgreSQL). Run: npm run check:sql
// Rules: (1) only approved files may talk to `pg` directly; everything else must use `query()` from lib/db.ts.
//        (2) SQL the adapter cannot translate (RETURNING, DISTINCT ON, jsonb_*(), UPDATE ... FROM) is only allowed in
//            files that branch on getDatabaseDialect() or on a line marked `// sql-portable-ok`.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(process.cwd(), 'apps/web/src');
const PG_ALLOWED = new Set([
  'app/api/setup/route.ts', 'lib/db.ts', 'lib/dbProbe.ts', 'lib/dbSchemaHarmonizer.ts',
  'lib/postgresUser.ts', 'lib/tokenService.ts',
]);
const DIALECT_BRANCHED = new Set(['lib/db.ts', 'lib/tokenService.ts', 'lib/transactionService.ts', 'app/api/setup/route.ts']);
const PG_IMPORT = /from\s+['"]pg['"]|require\(\s*['"]pg['"]\s*\)|new\s+Pool\s*\(/;
const NON_PORTABLE = /\bRETURNING\b|\bDISTINCT\s+ON\b|\bjsonb_[a-z_]+\s*\(|\bUPDATE\s+\w+\s+SET[\s\S]{0,300}?\bFROM\b/i;

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== 'node_modules' && n !== '.next') walk(p, out); }
    else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}

const problems = [];
for (const file of walk(ROOT)) {
  const rel = relative(ROOT, file).split('\\').join('/');
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
    if (line.includes('sql-portable-ok')) return;
    if (PG_IMPORT.test(line) && !PG_ALLOWED.has(rel))
      problems.push(`${rel}:${i + 1}  direct pg usage — use query() from '@/lib/db'`);
    if (!DIALECT_BRANCHED.has(rel) && NON_PORTABLE.test(line))
      problems.push(`${rel}:${i + 1}  PostgreSQL-only SQL (RETURNING / DISTINCT ON / jsonb_* / UPDATE..FROM) — rewrite portably or branch on getDatabaseDialect()`);
  });
}
if (problems.length) {
  console.error('check:sql FAILED\n' + problems.join('\n'));
  process.exit(1);
}
console.log('check:sql OK — no PostgreSQL-only SQL or direct pg usage outside approved files.');
