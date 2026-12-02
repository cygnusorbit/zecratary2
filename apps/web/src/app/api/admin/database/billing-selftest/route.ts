import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { requireDatabaseAdmin } from '@/lib/adminGuard';
import { query, getDatabaseDialect } from '@/lib/db';
import { createUser, deleteUserById } from '@/lib/userStore';
import { deductUserTokens, addTokensToUser, getUserTokenBalance } from '@/lib/tokenService';
import { applyWalletDelta } from '@/lib/transactionService';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-admin-token',
    },
  });
}

type Step = { name: string; ok: boolean; detail: string };

// Creates a throw-away user, runs token + wallet debit/credit on the ACTIVE database engine, then removes the user.
export async function POST(req: Request) {
  const denied = requireDatabaseAdmin(req);
  if (denied) return denied;

  const steps: Step[] = [];
  const id = 'selftest_' + crypto.randomBytes(6).toString('hex');
  const email = `${id}@selftest.invalid`;
  const record = (name: string, ok: boolean, detail: string) => steps.push({ name, ok, detail });
  const run = async (name: string, fn: () => Promise<string | true>) => {
    try {
      const r = await fn();
      record(name, r === true, r === true ? 'OK' : String(r));
    } catch (e: any) {
      record(name, false, e?.message || String(e));
    }
  };

  let created = false;
  try {
    await run('Create temporary user', async () => {
      await createUser({ id, email, name: 'Billing Self-Test', role: 'user', plan: 'taster' });
      created = true;
      return true;
    });

    if (created) {
      let start = 0;
      await run('Read starting token balance', async () => {
        start = await getUserTokenBalance(id, email);
        // Make sure there is something to spend regardless of the configured starting balance.
        if (start < 10) {
          await query('UPDATE users SET token_balance = 10 WHERE id = $1', [id]);
          start = await getUserTokenBalance(id, email);
        }
        return start >= 10 ? true : `balance is ${start}`;
      });

      await run('Token debit (3)', async () => {
        const r = await deductUserTokens(id, email, 3, 'selftest', 'billing self-test debit');
        const bal = await getUserTokenBalance(id, email);
        return r.success && bal === start - 3 ? true : `success=${r.success} balance=${bal} expected=${start - 3} ${r.error || ''}`;
      });

      await run('Token credit (+3)', async () => {
        await addTokensToUser(id, email, 3, 'selftest', 'billing self-test credit');
        const bal = await getUserTokenBalance(id, email);
        return bal === start ? true : `balance=${bal} expected=${start}`;
      });

      await run('Token overdraft is refused', async () => {
        const r = await deductUserTokens(id, email, start + 1000000, 'selftest', 'billing self-test overdraft');
        const bal = await getUserTokenBalance(id, email);
        return !r.success && bal === start ? true : `success=${r.success} balance=${bal}`;
      });

      await run('Token ledger rows written', async () => {
        const rows: any[] = await query('SELECT COUNT(*) AS c FROM token_transactions WHERE user_id = $1', [id]);
        const c = Number(rows?.[0]?.c ?? 0);
        return c >= 2 ? true : `only ${c} ledger rows`;
      });

      await run('Wallet credit (+5.50)', async () => {
        const r = await applyWalletDelta(id, email, 5.5);
        return r.ok && Math.abs(r.newBalance - 5.5) < 0.001 ? true : `ok=${r.ok} newBalance=${r.newBalance}`;
      });

      await run('Wallet debit (-2.25)', async () => {
        const r = await applyWalletDelta(id, email, -2.25);
        return r.ok && Math.abs(r.newBalance - 3.25) < 0.001 ? true : `ok=${r.ok} newBalance=${r.newBalance}`;
      });

      await run('Wallet overdraft is refused', async () => {
        const r = await applyWalletDelta(id, email, -999);
        return !r.ok ? true : `overdraft allowed, balance=${r.newBalance}`;
      });

      await run('Wallet and balance columns agree', async () => {
        const rows: any[] = await query('SELECT wallet_balance, balance FROM users WHERE id = $1', [id]);
        const w = Number(rows?.[0]?.wallet_balance), b = Number(rows?.[0]?.balance);
        return Math.abs(w - 3.25) < 0.001 && Math.abs(b - w) < 0.001 ? true : `wallet_balance=${w} balance=${b}`;
      });
    }
  } finally {
    // Clean up the temporary user and its ledger rows on every engine.
    try { await query('DELETE FROM token_transactions WHERE user_id = $1', [id]); } catch (_) {}
    try { await query('DELETE FROM wallet_transactions WHERE user_id = $1', [id]); } catch (_) {}
    try { await deleteUserById(id); } catch (_) {}
  }

  const passed = steps.filter(s => s.ok).length;
  return NextResponse.json({
    success: steps.length > 0 && passed === steps.length,
    engine: getDatabaseDialect(),
    passed,
    total: steps.length,
    steps,
  });
}
