// The football tab's optional AI check of one player: Claude with the owner's API key, searching
// the web for the current club, retirement and trophies. (The players themselves come from
// Wikidata; the free Cloudflare models were removed because they made players and facts up.)
// The answer follows a JSON Schema (src/shared/footballAi.ts) and is never trusted: the caller
// cleans it.
import type Anthropic from '@anthropic-ai/sdk';
import type { Prompt } from '../shared/footballAi';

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
  claudeModel: string;
  /** Empty when the check is off or no key was saved. */
  claudeKey: string;
}

export const engineLabel = (c: AiConfig) => `Claude (${c.claudeModel})`;

export function makeFootballAi(c: AiConfig, o: { claudeBaseUrl?: string; fetch?: typeof fetch } = {}): AiJson {
  return (t) => claudeJson(c, t, o);
}

/* ---------------- Claude ---------------- */

async function claudeJson(c: AiConfig, task: AiTask, o: { claudeBaseUrl?: string; fetch?: typeof fetch }): Promise<unknown> {
  if (!c.claudeKey) throw new AiError('التحقق بالذكاء الاصطناعي غير مفعّل: أضف مفتاح Claude من «⚙️ التحقق بالذكاء الاصطناعي»');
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
