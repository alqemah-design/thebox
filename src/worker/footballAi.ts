// The engine behind the football tab's AI helper: Cloudflare Workers AI (free daily allowance, the
// `AI` binding) or Claude (the owner's API key, with web search for current clubs). Both get the
// same prompt and JSON Schema (src/shared/footballAi.ts) and return the parsed answer; nothing here
// is trusted, the caller cleans it.
import type Anthropic from '@anthropic-ai/sdk';
import type { Prompt } from '../shared/footballAi';
import { aiOutputValue } from '../shared/footballAi';

export class AiError extends Error {}

export interface AiTask {
  prompt: Prompt;
  /** Name of the answer (Claude tool name, Workers AI schema name). */
  tool: string;
  description: string;
  schema: Record<string, unknown>;
  /** Let Claude search the web first (current club, retirement, trophies). */
  search: boolean;
}

export type AiJson = (task: AiTask) => Promise<unknown>;

export interface AiConfig {
  engine: 'workers' | 'claude';
  workersModel: string;
  claudeModel: string;
  claudeKey: string;
}

/** Minimal view of the Workers AI binding (the model list is not fixed, so no generated types). */
export interface WorkersAi {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export const engineLabel = (c: AiConfig) => (c.engine === 'claude' ? `Claude (${c.claudeModel})` : `Cloudflare (${c.workersModel})`);

export function makeFootballAi(c: AiConfig, o: { ai?: WorkersAi; claudeBaseUrl?: string; fetch?: typeof fetch } = {}): AiJson {
  return c.engine === 'claude' ? (t) => claudeJson(c, t, o) : (t) => workersJson(c.workersModel, t, o.ai);
}

/* ---------------- Cloudflare Workers AI ---------------- */

async function workersJson(model: string, task: AiTask, ai?: WorkersAi): Promise<unknown> {
  if (!ai) throw new AiError('محرك Cloudflare غير مربوط بهذه النسخة (ربط "ai" في wrangler.jsonc)');
  const messages = [
    { role: 'system', content: task.prompt.system },
    { role: 'user', content: `${task.prompt.user}\nReply with one JSON object only, no other text.` },
  ];
  // Reasoning models think before answering: keep it short where the model lets us choose (the
  // levels differ by model; others ignore the setting or reject it, hence the plain retry below).
  const reasoning = /gpt-oss|deepseek|qwen/.test(model) ? { reasoning_effort: 'low' } : {};
  const base = { messages, max_tokens: 8192 };
  const run = async (inputs: Record<string, unknown>) => aiOutputValue(await ai.run(model, inputs));
  let value: unknown;
  try {
    value = await run({ ...base, ...reasoning, response_format: { type: 'json_schema', json_schema: { name: task.tool, schema: task.schema, strict: true } } });
  } catch {
    // Some models refuse JSON mode (or an option): ask again with the instructions alone.
    try {
      value = await run(base);
    } catch (err) {
      throw new AiError(`محرك Cloudflare لم يرد: ${String((err as Error)?.message ?? err).slice(0, 200)}`);
    }
  }
  if (!value || typeof value !== 'object') throw new AiError('رد محرك Cloudflare ليس بالشكل المطلوب: حاول مرة أخرى، أو جرّب نموذجاً آخر من الإعدادات');
  return value;
}

/* ---------------- Claude ---------------- */

async function claudeJson(c: AiConfig, task: AiTask, o: { claudeBaseUrl?: string; fetch?: typeof fetch }): Promise<unknown> {
  if (!c.claudeKey) throw new AiError('أضف مفتاح Claude من إعدادات المحرك أولاً');
  // Loaded only when Claude is used (the rest of the Worker does not need the SDK).
  const { default: Sdk } = await import('@anthropic-ai/sdk');
  const client = new Sdk({ apiKey: c.claudeKey, baseURL: o.claudeBaseUrl, fetch: o.fetch, maxRetries: 2, timeout: 240_000 });
  const tools: Anthropic.Beta.BetaToolUnion[] = [
    ...(task.search ? [{ type: 'web_search_20260209' as const, name: 'web_search' as const, max_uses: 5 }] : []),
    // Forcing a tool is refused by current models: the prompt asks for it, and strict keeps the schema.
    { name: task.tool, description: task.description, input_schema: task.schema as Anthropic.Beta.BetaTool.InputSchema, strict: true },
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: task.prompt.user }];
  try {
    for (let turn = 0; turn < 6; turn++) {
      const res = await client.beta.messages.create({
        model: c.claudeModel,
        max_tokens: 16000,
        system: task.prompt.system,
        tools,
        messages,
        // When the model declines, the API retries on Anthropic's recommended fallback model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });
      if (res.stop_reason === 'refusal') throw new AiError('اعتذر Claude عن هذا الطلب: جرّب صياغة أخرى أو اسماً آخر');
      if (res.stop_reason === 'max_tokens') throw new AiError('رد Claude أطول من المسموح: حاول مرة أخرى');
      const call = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use' && b.name === task.tool);
      if (call) return call.input;
      messages.push({ role: 'assistant', content: res.content });
      // A long web search pauses the turn: send it back as it is and the server carries on.
      if (res.stop_reason !== 'pause_turn') messages.push({ role: 'user', content: `Now call ${task.tool} with your answer.` });
    }
  } catch (err) {
    if (err instanceof AiError) throw err;
    if (err instanceof Sdk.AuthenticationError) throw new AiError('مفتاح Claude غير صحيح: راجعه في إعدادات المحرك');
    if (err instanceof Sdk.PermissionDeniedError) throw new AiError('مفتاح Claude لا يملك صلاحية هذا النموذج');
    if (err instanceof Sdk.NotFoundError) throw new AiError(`نموذج Claude غير موجود: ${c.claudeModel}`);
    if (err instanceof Sdk.RateLimitError) throw new AiError('وصلت حد طلبات Claude: انتظر دقيقة ثم حاول');
    if (err instanceof Sdk.BadRequestError) throw new AiError(`رفض Claude الطلب: ${err.message.slice(0, 200)}`);
    if (err instanceof Sdk.APIError) throw new AiError(`تعذّر الوصول إلى Claude (${err.status ?? 'اتصال'}): حاول بعد قليل`);
    throw err;
  }
  throw new AiError('لم يُرجع Claude نتيجة: حاول مرة أخرى');
}
