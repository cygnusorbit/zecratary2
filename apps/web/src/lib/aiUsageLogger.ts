import { query } from '@/lib/db';
import { ensureAiUsageTable } from '@/lib/aiUsageSchema';

export interface LogAiUsageParams {
  provider?: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens?: number;
  cost?: number;
  latencyMs?: number;
  source?: string;
  userId?: string | null;
  userEmail?: string | null;
}

export async function logAiUsageTelemetry(params: LogAiUsageParams) {
  const provider = (params.provider || 'gemini').toLowerCase();
  const model = params.model || 'gemini-2.5-flash';
  const promptTokens = Math.max(0, Math.round(params.promptTokens || 0));
  const completionTokens = Math.max(0, Math.round(params.completionTokens || 0));
  const totalTokens = params.totalTokens || (promptTokens + completionTokens);
  const latencyMs = Math.max(0, Math.round(params.latencyMs || 0));
  const source = params.source || 'chef';

  // Calculate standard Gemini cost: ~$0.075 / 1M prompt, $0.30 / 1M completion
  const calculatedCost = params.cost !== undefined ? params.cost : 
    parseFloat(((promptTokens * 0.075 + completionTokens * 0.3) / 1000000).toFixed(6));

  try {
    // 1. Ensure the table exists (dialect-aware: MySQL/MariaDB or PostgreSQL)
    await ensureAiUsageTable();

    const id = 'ai_usg_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 7);

    // 2. Insert record
    await query(`
      INSERT INTO ai_usage_telemetry (
        id, provider, model, prompt_tokens, completion_tokens,
        total_tokens, cost, latency_ms, source, user_id, user_email, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
    `, [
      id,
      provider,
      model,
      promptTokens,
      completionTokens,
      totalTokens,
      calculatedCost,
      latencyMs,
      source,
      params.userId || null,
      params.userEmail || null
    ]);

    return { success: true, id };
  } catch (err) {
    console.warn('[aiUsageLogger] Failed to persist usage record:', err);
    return { success: false, error: err };
  }
}


// Reads the token counts a provider reports for one call. Gemini: usageMetadata (thinking tokens are billed as output).
// OpenAI: usage. Returns null when the response carries no usage figures, so nothing is ever invented.
export function extractAiUsage(provider: string, data: any): { promptTokens: number; completionTokens: number } | null {
  try {
    if ((provider || '').toLowerCase() === 'gemini') {
      const u = data?.usageMetadata;
      if (!u || typeof u.promptTokenCount !== 'number') return null;
      return {
        promptTokens: Number(u.promptTokenCount) || 0,
        completionTokens: (Number(u.candidatesTokenCount) || 0) + (Number(u.thoughtsTokenCount) || 0) + (Number(u.toolUsePromptTokenCount) || 0),
      };
    }
    const u = data?.usage;
    if (!u || typeof u.prompt_tokens !== 'number') return null;
    return { promptTokens: Number(u.prompt_tokens) || 0, completionTokens: Number(u.completion_tokens) || 0 };
  } catch (_) {
    return null;
  }
}

// Fire-and-forget: records one real call. Never throws and never delays the reply.
export function recordAiCall(opts: { provider: string; model: string; data: any; source: string; startedAt: number; userId?: string | null; userEmail?: string | null }): void {
  const usage = extractAiUsage(opts.provider, opts.data);
  if (!usage) return;
  void logAiUsageTelemetry({
    provider: opts.provider,
    model: opts.model,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    latencyMs: Date.now() - opts.startedAt,
    source: opts.source,
    userId: opts.userId || null,
    userEmail: opts.userEmail || null,
  }).catch(() => {});
}
