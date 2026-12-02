// Generated / Maintained by AI Collaborator - Production Build Compliant
export interface User {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'user';
  avatar?: string;
  image?: string;
  picture?: string;
  provider?: string;
  token_balance?: number;
  tokenBalance?: number;
  wallet_balance?: number;
  subscription_plan?: string;
  subscriptionPlan?: string;
  subscriptionTier?: string;
  password?: string;
  created_at?: string;
  updated_at?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export const DEFAULT_USERS: User[] = [
  {
    id: 'usr_admin_1',
    name: 'System Administrator',
    email: 'admin@zecratary.com',
    role: 'admin',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
    provider: 'local',
    token_balance: 1000000,
    subscription_plan: 'nutrition-pro',
    password: 'admin'
  },
  {
    id: 'usr_demo_1',
    name: 'Chef Jordan',
    email: 'user@zecratary.com',
    role: 'user',
    avatar: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=150',
    provider: 'local',
    token_balance: 50000,
    subscription_plan: 'taster',
    password: 'password'
  }
];

let inMemoryUser: User | null = null;

export function initAuthStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    purgeLegacyCookies();
    let current = localStorage.getItem('zecratary_current_user');
    
    if (current && current !== 'null' && current !== '{}') {
      try { inMemoryUser = JSON.parse(current); } catch (_) {}
    }

    if (!localStorage.getItem('zecratary_users')) {
      localStorage.setItem('zecratary_users', JSON.stringify(DEFAULT_USERS));
    }
  } catch (_) {}
}

export function getCurrentUser(): User | null {
  if (inMemoryUser && (inMemoryUser.email || inMemoryUser.id)) return inMemoryUser;
  if (typeof window === 'undefined') return null;
  try {
    initAuthStorage();
    const raw = localStorage.getItem('zecratary_current_user');
    if (raw && raw !== 'null') {
      const parsed = JSON.parse(raw);
      if (parsed && (parsed.email || parsed.id)) {
        inMemoryUser = parsed;
        return inMemoryUser;
      }
    }

  } catch (_) {}
  return null;
}

// Kept for callers that still import it. The signed HttpOnly zecratary_sid cookie (set by the server) is the only
// session cookie now; the signed-in user's profile lives in localStorage, never in a cookie.
export function syncSessionCookie(_user?: any): void {}

// Legacy name: true when a signed-in user is stored in this browser (the server remains the authority via checkServerSession).
export function isSessionCookieValid(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem('zecratary_current_user');
    if (!raw || raw === 'null') return false;
    const parsed = JSON.parse(raw);
    return !!(parsed && (parsed.email || parsed.id));
  } catch (_) {
    return false;
  }
}

// Expires cookies older versions stored (the full user JSON, ~1.5 KB each, sent to every app on the same host).
const LEGACY_COOKIE_NAMES = ['zecratary_session', 'zecratary_current_user', 'zecratary_auth_session', 'currentUser', 'user', 'token', 'zecratary_user'];
export function purgeLegacyCookies(): void {
  if (typeof document === 'undefined') return;
  try {
    const have = document.cookie;
    if (!have) return;
    for (const k of LEGACY_COOKIE_NAMES) {
      if (new RegExp('(?:^|;\\s*)' + k + '=').test(have)) {
        document.cookie = `${k}=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
      }
    }
  } catch (_) {}
}

export function setCurrentUser(user: User | null): void {
  inMemoryUser = user;
  if (typeof window === 'undefined') return;
  try {
    const keys = ['zecratary_current_user', 'zecratary_session', 'zecratary_auth_session', 'currentUser', 'user'];
    if (!user) {
      keys.forEach(k => {
        localStorage.removeItem(k);
      });
      purgeLegacyCookies();
      return;
    }

    const raw = JSON.stringify(user);
    keys.forEach(k => {
      localStorage.setItem(k, raw);
    });
    purgeLegacyCookies();
  } catch (_) {}

  try {
    window.dispatchEvent(new CustomEvent('zecratary_auth_changed', { detail: user }));
    window.dispatchEvent(new CustomEvent('zecratary_users_updated', { detail: user }));
    window.dispatchEvent(new Event('storage'));
  } catch (_) {}
}

export function isAuthenticated(): boolean {
  return getCurrentUser() !== null || isSessionCookieValid();
}

export function loginUser(
  emailOrPayload: string | { email?: string; password?: string; [key: string]: any },
  passwordInput?: string
): (User & { success: boolean; user: User }) | null {
  if (typeof window === 'undefined') return null;
  initAuthStorage();
  try {
    let email = '';
    let password = '';
    if (typeof emailOrPayload === 'string') {
      email = emailOrPayload.trim().toLowerCase();
      password = (passwordInput || '').trim();
    } else if (emailOrPayload && typeof emailOrPayload === 'object') {
      email = (emailOrPayload.email || '').trim().toLowerCase();
      password = (emailOrPayload.password || passwordInput || '').trim();
    }

    if (!email) return null;

    let storedUsers: User[] = [];
    const raw = localStorage.getItem('zecratary_users');
    if (raw) {
      try { storedUsers = JSON.parse(raw); } catch (_) {}
    }
    const combined = [...DEFAULT_USERS, ...storedUsers];
    const match = combined.find(u => u.email.toLowerCase().trim() === email);

    if (match) {
      if (password && match.password && match.password !== password) {
        return null;
      }
      const safe: User = { ...match };
      delete (safe as any).password;
      setCurrentUser(safe);
      syncSessionCookie(safe);
      return Object.assign(safe, { success: true, user: safe });
    }
  } catch (_) {}
  return null;
}

const LOCAL_SESSION_KEYS = [
  'zecratary_current_user',
  'zecratary_session',
  'zecratary_auth_session',
  'currentUser',
  'user',
  'zec_login_bounce_ts',
  'zec_login_bounce_count'
];

// Forget the browser-side sign-in only (no network). Used when the server no longer knows the session.
export function clearLocalSession(): void {
  inMemoryUser = null;
  if (typeof window === 'undefined') return;
  LOCAL_SESSION_KEYS.forEach(k => {
    try { localStorage.removeItem(k); } catch (_) {}
    try { sessionStorage.removeItem(k); } catch (_) {}
    document.cookie = `${k}=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
  });
  try { window.dispatchEvent(new Event('zecratary_auth_changed')); } catch (_) {}
}

let serverSessionCheck: { at: number; result: 'valid' | 'invalid' } | null = null;

// Asks the server whether the HttpOnly session is still valid. A stale local sign-in is cleared on 'invalid'.
// Network or server errors count as 'valid' so a hiccup never signs anyone out.
export async function checkServerSession(force = false): Promise<'valid' | 'invalid'> {
  if (typeof window === 'undefined') return 'valid';
  if (!force && serverSessionCheck && Date.now() - serverSessionCheck.at < 30000) return serverSessionCheck.result;
  let result: 'valid' | 'invalid' = 'valid';
  try {
    const res = await fetch('/api/auth/me', { cache: 'no-store' });
    if (res.status === 401) result = 'invalid';
  } catch (_) {}
  serverSessionCheck = { at: Date.now(), result };
  if (result === 'invalid') clearLocalSession();
  return result;
}

export async function logoutUser(): Promise<void> {
  // 1. Forget the browser-side sign-in right away so the UI reacts at once, whatever the server is doing.
  if (typeof window !== 'undefined') {
    const keys = [
      'zecratary_current_user',
      'zecratary_session',
      'zecratary_auth_session',
      'currentUser',
      'user',
      'zec_login_bounce_ts',
      'zec_login_bounce_count'
    ];
    keys.forEach(k => {
      try { localStorage.removeItem(k); } catch (_) {}
      try { sessionStorage.removeItem(k); } catch (_) {}
      document.cookie = `${k}=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
    });

    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('zecratary_tokens_') || k.startsWith('zecratary_wallet_')) {
          localStorage.removeItem(k);
        }
      });
    } catch (_) {}
  }

  setCurrentUser(null);
  serverSessionCheck = null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('zecratary_auth_changed'));
    window.dispatchEvent(new Event('storage'));
  }

  // 2. Ask the server to drop the HttpOnly session cookie, but never wait longer than 2 seconds for it.
  //    keepalive lets the request (and its Set-Cookie) finish even if the page navigates away first.
  try {
    await Promise.race([
      fetch('/api/auth/logout', { method: 'POST', cache: 'no-store', keepalive: true }).catch(() => null),
      new Promise(resolve => setTimeout(resolve, 2000))
    ]);
  } catch (_) {}
}

export async function registerUser(payload: { email: string; name?: string; password?: string; [key: string]: any }): Promise<any> {
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok && data.success && data.user) {
      setCurrentUser(data.user);
      syncSessionCookie(data.user);
      return { success: true, user: data.user };
    }
    return { success: false, error: data.error || 'Registration failed' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
