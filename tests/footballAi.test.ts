import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/shared/content';
import { deriveAnswers } from '../src/shared/football';
import { upsertPlayer } from '../src/shared/footballAdmin';
import {
  aiOutputValue, cleanSuggestions, draftFromAi, factsPrompt, factsSchema, findPlayer, footballNames, nationsOf, neediestGroup, parseJsonLoose,
  resolveClub, suggestPrompt, suggestSchema,
} from '../src/shared/footballAi';
import { AiError, makeFootballAi, type AiTask, type WorkersAi } from '../src/worker/footballAi';
import { mockWorkersAi } from '../src/worker/testAi';
import { DEFAULTS, masked, validate } from '../src/server/settingsCore';

const NOW = new Date(Date.UTC(2026, 10, 30));
const base = {
  found: true, name: 'مصعب الجوير', aliases: ['الجوير', 'مصعب الجوير', ''], born: 2003, nation: 'sa', positions: ['mid'], foot: 'R',
  retired_year: 0, coach: false, current_club: 'الشباب', current_league: 'sau',
  clubs: [{ club: 'al_hilal', league: 'sau' }, { club: 'الشباب', league: 'sau' }], awards: ['league', 'nobel'], world_cup: false, confidence: 'high', notes: '',
};

/** Every object in a schema lists all its properties as required and allows no others (strict mode). */
function strictEverywhere(schema: unknown): boolean {
  if (!schema || typeof schema !== 'object') return true;
  const s = schema as Record<string, unknown>;
  if (s.type === 'object') {
    const keys = Object.keys(s.properties as object).sort();
    if (s.additionalProperties !== false || JSON.stringify([...(s.required as string[])].sort()) !== JSON.stringify(keys)) return false;
  }
  return Object.values(s).every(strictEverywhere);
}

describe('what the AI is asked', () => {
  it('splits nationalities by group', () => {
    expect(nationsOf('saudi')).toEqual(['sa']);
    expect(nationsOf('arab')).toEqual(expect.arrayContaining(['eg', 'ma', 'qa', 'iq']));
    expect(nationsOf('arab')).not.toContain('sa');
    expect(nationsOf('world')).toEqual(expect.arrayContaining(['br', 'fr', 'no', 'se', 'kr']));
    expect(nationsOf('world')).not.toContain('eg');
  });

  it('uses strict schemas (every property required, nothing extra, no nulls)', () => {
    expect(strictEverywhere(suggestSchema('saudi'))).toBe(true);
    expect(strictEverywhere(factsSchema())).toBe(true);
    expect(JSON.stringify(factsSchema())).not.toContain('null');
    expect(JSON.stringify(suggestSchema('arab'))).not.toContain('"sa"');
  });

  it('tells the AI who is already in the game, the date, and the tables\' ids', () => {
    const s = suggestPrompt({ group: 'saudi', count: 8, hint: 'لاعبين حاليين في دوري روشن', existing: ['سالم الدوسري', 'ياسر القحطاني'] });
    expect(s.user).toContain('Suggest 8 footballers: Saudi players');
    expect(s.user).toContain('سالم الدوسري، ياسر القحطاني');
    expect(s.user).toContain('لاعبين حاليين في دوري روشن');
    const f = factsPrompt({ name: 'مصعب الجوير', nation: 'sa', today: NOW, search: true });
    expect(f.user).toContain('«مصعب الجوير» (السعودية)');
    expect(f.user).toContain('Today is 2026-11-30');
    expect(f.user).toContain('Search the web');
    expect(f.user).toContain('al_hilal=الهلال');
    expect(f.user).toContain('ballon_dor=الكرة الذهبية');
    expect(factsPrompt({ name: 'x', today: NOW, search: false }).user).not.toContain('Search the web');
  });

  it('aims new players at the group furthest below its share', () => {
    // The built-in list has fewer Saudis (about 21 %) than the 30 % target.
    expect(neediestGroup(DEFAULT_CONTENT)).toBe('saudi');
  });
});

describe('reading the answers', () => {
  it('finds JSON in plain text, code fences or surrounding words', () => {
    expect(parseJsonLoose('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonLoose('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(parseJsonLoose('Here it is: {"a":3} hope it helps')).toEqual({ a: 3 });
    expect(parseJsonLoose('no json')).toBeNull();
  });

  it('reads every Workers AI reply shape', () => {
    expect(aiOutputValue({ response: '{"a":1}' })).toEqual({ a: 1 });
    expect(aiOutputValue({ response: { a: 2 } })).toEqual({ a: 2 });
    expect(aiOutputValue({ choices: [{ message: { content: '{"a":3}' } }] })).toEqual({ a: 3 });
    expect(aiOutputValue({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: '{"a":4}' }] }] })).toEqual({ a: 4 });
    expect(aiOutputValue(null)).toBeNull();
  });

  it('keeps only new, well-formed suggestions of the asked group', () => {
    const raw = {
      players: [
        { name: 'سالم الدوسري', nation: 'sa', position: 'wing', active: true, why: '' }, // in the game
        { name: 'التورنيدو', nation: 'sa', position: 'wing', active: true, why: '' }, // his alias
        { name: 'مصعب الجوير', nation: 'sa', position: 'mid', active: true, why: 'موهبة' },
        { name: 'مُصعب الجوير', nation: 'sa', position: 'mid', active: true, why: '' }, // same name
        { name: 'محمد صلاح', nation: 'eg', position: 'wing', active: true, why: '' }, // not Saudi
        { name: '', nation: 'sa', position: 'fw', active: true, why: '' },
        { name: 'يوسف الثنيان', nation: 'sa', position: 'striker', active: false, why: 'أسطورة' },
        'junk',
      ],
    };
    const out = cleanSuggestions(raw, DEFAULT_CONTENT, 'saudi', 10);
    expect(out.map((s) => s.name)).toEqual(['مصعب الجوير', 'يوسف الثنيان']);
    expect(out[1]).toMatchObject({ pos: 'fw', active: false, why: 'أسطورة' });
    expect(cleanSuggestions(raw, DEFAULT_CONTENT, 'saudi', 1)).toHaveLength(1);
    expect(cleanSuggestions(null, DEFAULT_CONTENT, 'saudi', 5)).toEqual([]);
  });

  it('marks a close spelling of a player in the game instead of offering a duplicate', () => {
    const out = cleanSuggestions({ players: [
      { name: 'إرلينغ هالاند', nation: 'no', position: 'fw', active: true, why: '' },
      { name: 'فيكتور جيوكيريس', nation: 'se', position: 'fw', active: true, why: '' },
    ] }, DEFAULT_CONTENT, 'world', 10);
    expect(out).toEqual([
      expect.objectContaining({ name: 'إرلينغ هالاند', maybe: 'إيرلينغ هالاند' }),
      expect.not.objectContaining({ maybe: expect.anything() }),
    ]);
    const names = footballNames(DEFAULT_CONTENT);
    expect(findPlayer(names, ['التورنيدو'])).toEqual({ id: 'fb_salem', name: 'سالم الدوسري', near: false });
    expect(findPlayer(names, ['سالم الدوسرى'])?.near).toBe(false); // same after normalizing
    expect(findPlayer(names, ['ياسر الدوسري'])?.id).not.toBe('fb_salem'); // a different first name is not him
    expect(findPlayer(names, ['ميسى'])?.id).toBe('fb_messi');
    expect(findPlayer(names, ['زيد'])).toBeNull(); // short names only match exactly
  });

  it('maps club names to the game\'s clubs', () => {
    expect(resolveClub('al_hilal')).toBe('al_hilal');
    expect(resolveClub('Real Madrid')).toBe('real_madrid');
    expect(resolveClub('الهلال')).toBe('al_hilal');
    expect(resolveClub('نادي النصر')).toBe('al_nassr');
    expect(resolveClub('البارسا')).toBe('barcelona');
    expect(resolveClub('بيرشوت')).toBeNull();
  });
});

describe('a draft from the AI\'s facts', () => {
  it('turns the answer into facts the game understands', () => {
    const r = draftFromAi(base, NOW);
    expect(r.warnings).toEqual([]);
    expect(r.draft).toEqual({
      name: 'مصعب الجوير',
      aliases: ['الجوير'],
      facts: { born: 2003, nation: 'sa', pos: ['mid'], foot: 'R', club: 'al_shabab', clubs: ['al_hilal', 'al_shabab'], awards: ['league'] },
    });
    const { yes } = deriveAnswers(r.draft!.facts, NOW);
    expect(yes).toEqual(expect.arrayContaining(['fb_nat_sa', 'fb_now_al_shabab', 'fb_club_al_hilal', 'fb_lgnow_sau']));
    // It saves like a player typed by hand.
    expect(upsertPlayer(DEFAULT_CONTENT, r.draft!, NOW).item.facts?.checked).toBe('2026-11');
  });

  it('keeps unknown clubs as names with their league, and says so', () => {
    const r = draftFromAi({ ...base, current_club: 'بيرشوت', current_league: 'other', clubs: [{ club: 'الاتحاد', league: 'sau' }, { club: 'بنفيكا ب', league: 'por' }, { club: 'بيرشوت', league: 'other' }] }, NOW);
    expect(r.draft!.facts).toMatchObject({ club: 'بيرشوت', clubs: ['al_ittihad', 'بنفيكا ب', 'بيرشوت'], leagues: ['por'] });
    expect(r.draft!.facts.league).toBeUndefined();
    expect(r.warnings.filter((w) => w.includes('«بيرشوت»'))).toHaveLength(1); // once, though it is also the current club
    expect(r.warnings.join(' ')).toContain('«بنفيكا ب» ليس في قائمة الأندية: أُضيف كاسم حر (الدوري البرتغالي)');
    const free = draftFromAi({ ...base, current_club: 'الفيحاء', current_league: 'sau', clubs: [] }, NOW);
    expect(free.draft!.facts).toMatchObject({ club: 'الفيحاء', league: 'sau', clubs: ['الفيحاء'] });
    expect(free.draft!.facts.leagues).toBeUndefined();
  });

  it('gives a retired player no current club', () => {
    const r = draftFromAi({ ...base, retired_year: 2019, current_club: 'al_hilal', confidence: 'medium' }, NOW);
    expect(r.draft!.facts.retired).toBe(2019);
    expect(r.draft!.facts.club).toBeUndefined();
    expect(r.warnings).toEqual(['ثقة متوسطة: راجع النادي الحالي والبطولات']);
  });

  it('flags what the owner should look at', () => {
    expect(draftFromAi({ ...base, current_club: '', current_league: 'none' }, NOW).warnings).toContain('لا يوجد نادٍ حالي: تأكد هل اعتزل أو بلا نادٍ');
    expect(draftFromAi({ ...base, confidence: 'low' }, NOW).warnings).toContain('ثقة منخفضة: راجع كل المعلومات');
    expect(draftFromAi({ ...base, retired_year: 2001 }, NOW).warnings).toContain('سنة الاعتزال غير منطقية: راجعها');
  });

  it('refuses unusable answers with the reason', () => {
    expect(draftFromAi({ ...base, found: false }, NOW).warnings).toEqual(['لم يتعرّف الذكاء الاصطناعي على لاعب بهذا الاسم']);
    expect(draftFromAi({ ...base, nation: 'xx' }, NOW).draft).toBeNull();
    expect(draftFromAi({ ...base, born: 2020 }, NOW).warnings[0]).toContain('سنة الميلاد');
    expect(draftFromAi({ ...base, positions: [] }, NOW).draft).toBeNull();
    expect(draftFromAi(null, NOW).draft).toBeNull();
  });

  it('knows every name already in the game', () => {
    const names = footballNames(DEFAULT_CONTENT);
    expect(names.get('سالم الدوسري')?.id).toBe('fb_salem');
    expect(names.get('التورنيدو')?.id).toBe('fb_salem');
    expect(names.has('ملعقه')).toBe(false); // everyday things are not players
  });
});

const task = (search = false): AiTask => ({
  prompt: { system: 'sys', user: 'Fill in the facts of the footballer «مصعب الجوير».' },
  tool: 'save_player',
  description: 'Save it.',
  schema: factsSchema(),
  search,
});

describe('Cloudflare Workers AI engine', () => {
  const cfg = { engine: 'workers' as const, workersModel: '@cf/openai/gpt-oss-120b', claudeModel: 'claude-opus-5-5', claudeKey: '' };

  it('asks in JSON mode with the schema and reads the reply', async () => {
    const calls: Record<string, unknown>[] = [];
    const ai: WorkersAi = { run: async (model, inputs) => (calls.push({ model, ...inputs }), { choices: [{ message: { content: '{"ok":true}' } }] }) };
    expect(await makeFootballAi(cfg, { ai })(task())).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ model: '@cf/openai/gpt-oss-120b', reasoning_effort: 'low', response_format: { type: 'json_schema', json_schema: { name: 'save_player', strict: true } } });
    expect((calls[0].messages as { role: string }[]).map((m) => m.role)).toEqual(['system', 'user']);
  });

  it('asks again without JSON mode when a model refuses it', async () => {
    const calls: Record<string, unknown>[] = [];
    const ai: WorkersAi = {
      run: async (_m, inputs) => {
        calls.push(inputs);
        if (inputs.response_format) throw new Error('response_format not supported');
        return { response: 'Sure! {"ok":1}' };
      },
    };
    expect(await makeFootballAi({ ...cfg, workersModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' }, { ai })(task())).toEqual({ ok: 1 });
    expect(calls).toHaveLength(2);
    expect(calls[0].reasoning_effort).toBeUndefined(); // only for models that take it
    expect(calls[1]).toEqual({ messages: calls[0].messages, max_tokens: 8192 }); // the retry is plain
  });

  it('explains what went wrong', async () => {
    await expect(makeFootballAi(cfg, {})(task())).rejects.toThrow('محرك Cloudflare غير مربوط');
    await expect(makeFootballAi(cfg, { ai: { run: async () => { throw new Error('daily limit'); } } })(task())).rejects.toThrow('محرك Cloudflare لم يرد: daily limit');
    await expect(makeFootballAi(cfg, { ai: { run: async () => ({ response: 'لا أعرف' }) } })(task())).rejects.toBeInstanceOf(AiError);
  });

  it('the test stand-in answers like a model', async () => {
    const ask = makeFootballAi(cfg, { ai: mockWorkersAi });
    expect(await ask(task())).toMatchObject({ found: true, name: 'مصعب الجوير' });
  });
});

describe('Claude engine', () => {
  const cfg = { engine: 'claude' as const, workersModel: '', claudeModel: 'claude-opus-5-5', claudeKey: 'sk-ant-test-key' };
  const message = (stop: string, content: unknown[]) => ({
    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: stop, stop_sequence: null, content,
    usage: { input_tokens: 10, output_tokens: 10 },
  });
  /** A stand-in for the API: answers the queued replies in order and records each request. */
  function fakeApi(replies: { status?: number; body: unknown }[]) {
    const requests: { headers: Headers; body: Record<string, unknown> }[] = [];
    const fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
      const r = replies.shift() ?? { status: 500, body: { type: 'error', error: { type: 'api_error', message: 'no more' } } };
      return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json', 'request-id': 'req_1' } });
    }) as typeof globalThis.fetch;
    return { fetch, requests };
  }
  const answer = { type: 'tool_use', id: 'toolu_1', name: 'save_player', input: { found: true, name: 'مصعب الجوير' } };

  it('searches, continues a paused turn, and returns the tool\'s input', async () => {
    const search = [
      { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'مصعب الجوير' } },
      { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] },
    ];
    const api = fakeApi([{ body: message('pause_turn', search) }, { body: message('tool_use', [{ type: 'text', text: 'وجدته' }, answer]) }]);
    expect(await makeFootballAi(cfg, { fetch: api.fetch, claudeBaseUrl: 'http://claude.test' })(task(true))).toEqual(answer.input);
    expect(api.requests).toHaveLength(2);
    const [first, second] = api.requests;
    // The SDK sends the key as a bearer token (or x-api-key in older releases).
    expect(first.headers.get('authorization') ?? first.headers.get('x-api-key')).toContain('sk-ant-test-key');
    expect(first.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(first.body).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', system: 'sys' });
    expect(first.body.tool_choice).toBeUndefined();
    const tools = first.body.tools as Record<string, unknown>[];
    expect(tools[0]).toMatchObject({ type: 'web_search_20260209', name: 'web_search' });
    expect(tools[1]).toMatchObject({ name: 'save_player', strict: true });
    // The paused turn goes back as it is, with no extra message.
    expect(second.body.messages).toEqual([{ role: 'user', content: task().prompt.user }, { role: 'assistant', content: search }]);
  });

  it('asks for the tool when Claude answers in words', async () => {
    const api = fakeApi([{ body: message('end_turn', [{ type: 'text', text: 'هو لاعب سعودي' }]) }, { body: message('tool_use', [answer]) }]);
    expect(await makeFootballAi(cfg, { fetch: api.fetch })(task())).toEqual(answer.input);
    expect((api.requests[0].body.tools as unknown[]).length).toBe(1); // no web search when not asked
    expect((api.requests[1].body.messages as { role: string; content: unknown }[]).at(-1)).toEqual({ role: 'user', content: 'Now call save_player with your answer.' });
  });

  it('explains refusals, bad keys and a missing key', async () => {
    await expect(makeFootballAi(cfg, { fetch: fakeApi([{ body: message('refusal', []) }]).fetch })(task())).rejects.toThrow('اعتذر Claude');
    const bad = fakeApi([{ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } }]);
    await expect(makeFootballAi(cfg, { fetch: bad.fetch })(task())).rejects.toThrow('مفتاح Claude غير صحيح');
    const credit = fakeApi([{ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } } }]);
    await expect(makeFootballAi(cfg, { fetch: credit.fetch })(task())).rejects.toThrow('رفض Claude الطلب');
    await expect(makeFootballAi({ ...cfg, claudeKey: '' }, {})(task())).rejects.toThrow('أضف مفتاح Claude');
  });
});

describe('AI settings', () => {
  it('keeps the Claude key on the server and shows it masked', () => {
    const s = validate({ footballAiEngine: 'claude', claudeApiKey: 'sk-ant-api03-abcdefghijklmnop' }, DEFAULTS);
    expect(s.claudeApiKey).toBe('sk-ant-api03-abcdefghijklmnop');
    const m = masked(s);
    expect(m.claudeApiKey).toBe('sk-ant-••••mnop');
    expect(m.hasClaudeKey).toBe(true);
    // The masked key sent back unchanged, or an empty field, keeps it; null removes it.
    expect(validate({ claudeApiKey: m.claudeApiKey }, s).claudeApiKey).toBe(s.claudeApiKey);
    expect(validate({ claudeApiKey: '' }, s).claudeApiKey).toBe(s.claudeApiKey);
    expect(validate({ claudeApiKey: null }, s).claudeApiKey).toBe('');
  });

  it('checks the engine and model names', () => {
    expect(DEFAULTS.footballAiEngine).toBe('workers');
    expect(validate({ footballAiModel: '@cf/moonshotai/kimi-k2.6' }, DEFAULTS).footballAiModel).toBe('@cf/moonshotai/kimi-k2.6');
    expect(validate({ footballAiModel: '' }, DEFAULTS).footballAiModel).toBe(DEFAULTS.footballAiModel);
    expect(() => validate({ footballAiModel: 'gpt-4' }, DEFAULTS)).toThrow('نموذج Cloudflare');
    expect(() => validate({ claudeModel: 'claude opus' }, DEFAULTS)).toThrow('نموذج Claude');
    expect(() => validate({ footballAiEngine: 'openai' }, DEFAULTS)).toThrow('محرك');
    expect(() => validate({ claudeApiKey: 'sk ant' }, DEFAULTS)).toThrow('مفتاح Claude');
  });
});
