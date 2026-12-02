'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { getCurrentUser, checkServerSession } from '@/lib/auth';

// Pages that need a signed-in user. If the server no longer honours the session (cookie expired or missing),
// the browser-side sign-in is cleared and the visitor is sent to /login instead of seeing empty pages.
const PROTECTED = ['/dashboard', '/token', '/wallet', '/transactions', '/subscriptions', '/billing', '/profile', '/pantry', '/shopping',
  '/planner', '/books', '/recipes', '/saved', '/manual', '/templates', '/chef', '/import', '/groceries', '/cookbooks', '/admin'];

const isProtected = (p: string) => PROTECTED.some(x => p === x || p.startsWith(x + '/'));

export default function SessionWatch() {
  const pathname = usePathname() || '/';
  const router = useRouter();

  useEffect(() => {
    if (!isProtected(pathname)) return;
    let cancelled = false;
    const run = async (force: boolean) => {
      if (!getCurrentUser() && !force) return;
      const r = await checkServerSession(force);
      if (!cancelled && r === 'invalid') router.replace('/login');
    };
    run(true);
    const onFocus = () => { run(true); };
    window.addEventListener('focus', onFocus);
    return () => { cancelled = true; window.removeEventListener('focus', onFocus); };
  }, [pathname, router]);

  return null;
}
