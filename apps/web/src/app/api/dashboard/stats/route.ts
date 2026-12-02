import { NextRequest, NextResponse } from 'next/server';
import { query, parseDbRows } from '@/lib/db';
import { scopeToSession } from '@/lib/requestUser';
import { readList } from '@/lib/userLists';
import { getAllIndividualRecipes } from '@/lib/recipeFiles';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With'
};
const TOP_TIERS = ['gourmet', 'enterprise', 'master_chef', 'master', 'pro_chef'];

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

const sanitizeSlug = (s: string) =>
  (s || '').toLowerCase()
    .replace(/^preset_/, '')
    .replace(/^plan_/, '')
    .replace(/-(monthly|annual)$/, '')
    .replace(/[_\s-]+/g, '_')
    .trim();

const titleCase = (slug: string) => slug.split('_').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// Every lookup is portable SQL and isolated, so one missing table never blanks the others.
async function rows(sql: string, params: any[] = []): Promise<any[]> {
  try { return parseDbRows(await query(sql, params)); } catch (_) { return []; }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const scoped: any = scopeToSession(req, { userId: searchParams.get('userId') || '', email: searchParams.get('email') || '' });
  if (scoped.error) return scoped.error;
  const userId = String(scoped.userId || '');
  const email = String(scoped.email || '').toLowerCase().trim();

  const stats: any = {
    recipesCount: 0,
    recipeBooksCount: 0,
    pantryStockCount: 0,
    groceryItemsCount: 0,
    expiringPantryCount: 0,
    tokenBalance: 0,
    walletBalance: 0,
    walletSymbol: '$',
    subscriptionPlan: 'taster',
    planDisplayName: 'Taster',
    planInterval: '',
    planExpiryDate: null,
    isHighestPlan: false,
    upcomingMeal: null
  };
  if (!userId && !email) return NextResponse.json({ success: true, stats }, { headers: NO_STORE });

  // 1. Account: balances and plan
  let userPlan = 'taster';
  let planExpiry: string | null = null;
  let u = userId ? (await rows('SELECT * FROM users WHERE id = $1 LIMIT 1', [userId]))[0] : undefined;
  if (!u && email) u = (await rows('SELECT * FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1', [email]))[0];
  if (u) {
    stats.tokenBalance = Number(u.token_balance) || 0;
    stats.walletBalance = Number(u.wallet_balance) || 0;
    userPlan = String(u.subscription_plan || 'taster').toLowerCase();
    if (u.plan_expiry_date) { try { planExpiry = new Date(u.plan_expiry_date).toISOString(); } catch (_) {} }
  }

  // 2. Billing interval and expiry from the latest payment
  let planInterval = '';
  const tx = (await rows('SELECT * FROM payment_transactions WHERE customer_email = $1 ORDER BY created_at DESC LIMIT 1', [email]))[0];
  if (tx) {
    if (tx.expiry_date) {
      try { if (!planExpiry || new Date(tx.expiry_date) > new Date(planExpiry)) planExpiry = new Date(tx.expiry_date).toISOString(); } catch (_) {}
    }
    const slug = String(tx.plan_slug || tx.plan_name || '').toLowerCase();
    if (slug.includes('annual') || slug.includes('year')) planInterval = 'Annual';
    else if (slug.includes('month')) planInterval = 'Monthly';
  }
  if (!planInterval) {
    if (userPlan.includes('annual') || userPlan.includes('year')) planInterval = 'Annual';
    else if (userPlan.includes('month')) planInterval = 'Monthly';
  }

  // 3. Plan display name and whether this is the top tier
  const cleanPlan = sanitizeSlug(userPlan);
  let planDisplayName = titleCase(cleanPlan) || 'Taster';
  let isHighestPlan = TOP_TIERS.some((t) => cleanPlan.includes(t));
  const planRows = (await rows('SELECT * FROM subscription_plans')).filter((p: any) => p.is_active === undefined || p.is_active === null || p.is_active === true || Number(p.is_active) === 1 || p.is_active === 't');
  if (planRows.length > 0) {
    const priceOf = (p: any) => Number(p.monthly_price_dollars ?? p.price_monthly ?? p.price ?? 0) || 0;
    const matched = planRows.find((p: any) => sanitizeSlug(p.slug || p.id) === cleanPlan || sanitizeSlug(p.name) === cleanPlan);
    if (matched?.name) planDisplayName = matched.name;
    const top = [...planRows].sort((a: any, b: any) => (Number(b.sort_order) || 0) - (Number(a.sort_order) || 0) || priceOf(b) - priceOf(a))[0];
    const topSlug = sanitizeSlug(top.slug || top.id);
    const matchedPrice = matched ? priceOf(matched) : 0;
    if (cleanPlan === topSlug || (matchedPrice > 0 && matchedPrice >= priceOf(top))) isHighestPlan = true;
  }
  stats.subscriptionPlan = userPlan;
  stats.planDisplayName = planDisplayName || 'Taster';
  stats.planInterval = planInterval;
  stats.planExpiryDate = planExpiry;
  stats.isHighestPlan = isHighestPlan;

  // 4. Saved recipes: the same library the Recipes page lists
  try { stats.recipesCount = (await getAllIndividualRecipes()).length; } catch (_) {}

  // 5. Recipe books (the per-user list the Books page uses)
  try { stats.recipeBooksCount = (await readList('books', userId)).length; } catch (_) {}

  // 6. Pantry items and ones expiring within 3 days
  const pantry = await rows('SELECT * FROM pantry_items WHERE user_id = $1', [userId]);
  stats.pantryStockCount = pantry.length;
  const horizon = new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0];
  stats.expiringPantryCount = pantry.filter((p: any) => p.expiry_date && String(p.expiry_date).slice(0, 10) <= horizon).length;

  // 7. Unchecked shopping items
  try { stats.groceryItemsCount = (await readList('shopping', userId)).filter((i: any) => !i.checked && !i.purchased).length; } catch (_) {}

  // 8. Next scheduled meal
  try {
    const today = new Date().toISOString().split('T')[0];
    const next = (await readList('planner', userId))
      .filter((m: any) => String(m.date || m.meal_date || '').slice(0, 10) >= today)
      .sort((a: any, b: any) => String(a.date || a.meal_date).localeCompare(String(b.date || b.meal_date)))[0];
    if (next) {
      stats.upcomingMeal = {
        mealType: String(next.mealType || next.meal_type || 'Dinner').toUpperCase(),
        title: next.recipeName || next.title || next.name || 'Scheduled Dish',
        timeOrTags: next.mealTime || next.time ? `${next.mealTime || next.time} • Scheduled` : '40 mins • Scheduled',
        notes: next.notes || undefined,
        imageUrl: next.imageUrl || next.image || undefined,
        date: next.date || next.meal_date
      };
    }
  } catch (_) {}

  return NextResponse.json({ success: true, stats }, { headers: { ...CORS_HEADERS, ...NO_STORE } });
}
