import { NextRequest, NextResponse } from 'next/server';
import { secureJson, restoreMaskedSecrets } from '@/lib/secretRedaction';
import { getJsonSetting, setJsonSetting } from '@/lib/adminSettingsStore';
import fs from 'fs';
import path from 'path';
import { stripSecretsDeep } from '@/lib/secretVault';
import { isAdminRequest } from '@/lib/adminAuth';

function getCandidatePaths(): string[] {
  return [
    path.join(process.cwd(), 'apps/web/data/admin_settings.json'),
    path.join(process.cwd(), 'data/admin_settings.json'),
    path.join(process.cwd(), '.next/standalone/apps/web/data/admin_settings.json'),
    path.join(process.cwd(), '.next/standalone/data/admin_settings.json'),
  ];
}

function readLocalSettings(): any {
  for (const p of getCandidatePaths()) {
    if (fs.existsSync(p)) {
      try {
        const raw = fs.readFileSync(p, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      } catch (e) {}
    }
  }
  return null;
}

function writeLocalSettings(data: any): void {
  const targetDir = path.join(process.cwd(), 'apps/web/data');
  if (!fs.existsSync(targetDir)) {
    try {
      fs.mkdirSync(targetDir, { recursive: true });
    } catch (e) {}
  }
  const targetFile = path.join(targetDir, 'admin_settings.json');
  try {
    fs.writeFileSync(targetFile, JSON.stringify(stripSecretsDeep(data), null, 2), 'utf-8');
  } catch (e) {}
}

// Visitors need branding, theme, languages, plans and the chef's behaviour switches. Payment records (these
// carry customer names and emails), storage paths, the system prompt and the knowledge base stay with admins.
function publicSettingsView(settings: any) {
  const out: any = { ...(settings || {}) };
  delete out.paymentSettings;
  delete out.storage_settings;
  delete out.storage;
  if (out.chefAiSettings && typeof out.chefAiSettings === 'object') {
    const chef = { ...out.chefAiSettings };
    for (const k of ['apiKey', 'systemPrompt', 'knowledgeBaseList', 'customVocabularyList']) delete chef[k];
    out.chefAiSettings = chef;
  }
  return out;
}

export async function GET(req: NextRequest) {
  try {
    let settings = readLocalSettings();

    // Active database (MySQL or PostgreSQL) is the source of truth; the JSON file is an offline mirror.
    try {
      const stored = await getJsonSetting<any>('site_config');
      if (stored && typeof stored === 'object') {
        settings = { ...(settings || {}), ...stored };
        writeLocalSettings(settings);
      }
    } catch (dbErr) {
      // Quiet fallback to disk settings
    }

    if (!settings) {
      settings = {
        siteName: 'Zecratary',
        siteTagline: 'Autonomous Culinary Intelligence & Precision Meal Planning',
        titlebarEmoji: '👨‍🍳',
        titlebarImage: '',
        faviconEmoji: '👨‍🍳',
        faviconImage: '',
        fontFamily: 'Inter, sans-serif',
        themeColors: {
          primary: '#E05638',
          primaryHover: '#c94529',
          accentEmerald: '#10b981',
          background: '#070b13',
          card: '#0d131f',
          innerDark: '#080d16',
          border: '#1a2234',
          text: '#ffffff',
          textSecondary: '#94a3b8'
        }
      };
      writeLocalSettings(settings);
    }

    if (!isAdminRequest(req)) settings = publicSettingsView(settings);

    // The translation dictionary is ~350 KB and is served by /api/admin/languages; sending it with every settings
    // read slowed every page. Saves merge into the stored config, so leaving it out here never deletes it.
    if (settings && typeof settings === 'object' && 'translations' in settings && new URL(req.url).searchParams.get('includeTranslations') !== '1') {
      settings = { ...settings };
      delete (settings as any).translations;
    }

    return secureJson({ success: true, settings }, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate'
      }
    });
  } catch (err: any) {
    return secureJson({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    if (!payload || typeof payload !== 'object') {
      return secureJson({ success: false, error: 'Invalid payload' }, { status: 400 });
    }

    const current = readLocalSettings() || {};
    try {
      const stored = await getJsonSetting<any>('site_config');
      if (stored && typeof stored === 'object') Object.assign(current, stored);
    } catch (_) {}
    restoreMaskedSecrets(payload, current);
    const merged = { ...current, ...payload };
    writeLocalSettings(merged);

    try {
      await setJsonSetting('site_config', merged, 'general');
    } catch (dbErr) {
      console.warn('[API Settings POST] Database write skipped, saved locally:', dbErr);
    }

    return secureJson({ success: true, settings: merged });
  } catch (err: any) {
    return secureJson({ success: false, error: err.message }, { status: 500 });
  }
}
