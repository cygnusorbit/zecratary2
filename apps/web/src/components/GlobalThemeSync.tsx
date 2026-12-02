'use client';

import { useEffect } from 'react';
import { applyThemeToDocument, fetchAndApplyServerTheme, applyGlobalFont } from '@/lib/themeConfig';

export default function GlobalThemeSync() {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.remove('theme-preloading');
    }

    fetchAndApplyServerTheme(true);

    const handleThemeUpdate = (e: Event) => {
      // Other tabs change storage with a key. Plain 'storage' events fired by our own pages (recipes, planner, shopping) are not theme changes.
      if (e.type === 'storage') {
        const key = (e as StorageEvent).key;
        if (!key || !key.startsWith('zecratary_theme')) return;
      }
      const detail = (e as CustomEvent)?.detail;
      if (detail && typeof detail === 'object' && !('mode' in detail)) {
        applyThemeToDocument(detail);
      } else {
        fetchAndApplyServerTheme(e.type === 'zecratary_admin_settings_updated');
      }
    };

    const handleFontUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail) {
        (applyGlobalFont as any)(detail.fontFamily, detail.fontSize, detail.fontLetterSpacing);
      } else {
        (applyGlobalFont as any)();
      }
    };

    const handleModeUpdate = () => {
      applyThemeToDocument();
    };

    window.addEventListener('zecratary_theme_updated', handleThemeUpdate);
    window.addEventListener('zecratary_theme_changed', handleThemeUpdate);
    window.addEventListener('zecratary_admin_settings_updated', handleThemeUpdate);
    window.addEventListener('zecratary_theme_mode_changed', handleModeUpdate);
    window.addEventListener('zecratary_font_updated', handleFontUpdate);
    window.addEventListener('storage', handleThemeUpdate);

    return () => {
      window.removeEventListener('zecratary_theme_updated', handleThemeUpdate);
      window.removeEventListener('zecratary_theme_changed', handleThemeUpdate);
      window.removeEventListener('zecratary_admin_settings_updated', handleThemeUpdate);
      window.removeEventListener('zecratary_theme_mode_changed', handleModeUpdate);
      window.removeEventListener('zecratary_font_updated', handleFontUpdate);
      window.removeEventListener('storage', handleThemeUpdate);
    };
  }, []);

  return null;
}
