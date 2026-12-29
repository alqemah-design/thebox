// Admin panel API (/api/admin/*) for the Worker. Same routes and replies as src/server/admin.ts,
// with sessions, login limits and data in D1 instead of memory and files.
import { AccountError, normalizeEmail } from '../server/accountsCore';
import { PACK_SECTIONS, PLAN_DAYS, PLAN_IDS, type PlanId } from '../server/plans';
import { PaymentError } from '../server/payments/providers';
import { AdminAuth, AuthError } from './adminAuth';
import { MailError, type Mailer } from './mailer';
import type { Payments } from '../server/payments/service';
import { SettingsError, masked } from '../server/settingsCore';
import { DEFAULT_CONTENT } from '../shared/builtinContent';
import type { ContentPack } from '../shared/content';
import { checkContent, tidyContent } from '../shared/contentCheck';
import { PlayerError, keepServerFootball, setPlayerDisabled, upsertPlayer, type PlayerInput } from '../shared/footballAdmin';
import { normalizeArabic } from '../shared/arabicNormalize';
import {
  FACTS_TOOL, draftFromAi, factsPrompt, factsSchema, findPlayer, footballNames,
} from '../shared/footballAi';
import { AiError, type AiJson } from './footballAi';
import { ReviewStore, reviewStep } from './contentReview';
import { ApplyError, NAME_MAX, TEXT_MAX, applySuggestion, missingAnswers, type Answer, type EditData, type Snapshot, type MergeData, type NewItemData, type NewQuestionData } from '../shared/contentReview';
import {
  IMPORT_MAX_CHARS, ImportError, exportPack, importPrompt, importRef, isFactImportSection, parseImportText, sectionImportPrompt, readFactsImport, readImport,
} from '../shared/contentImport';
import { cleanText } from '../shared/sanitize';
import { SectionItemError, setSectionItemDisabled, upsertSectionItem, type SectionItemInput } from '../shared/sectionAdmin';
import type { SectionId } from '../shared/types';
import { WikidataError, checkOnWikidata } from './wikidataCheck';
import { json } from './http';
import { D1Accounts, D1Content, D1Coupons, D1Gifts, D1Live, D1Messages, D1Orders, D1Packs, D1RateLimit, D1Settings, MissingTableError, invalidateContent, randomToken, sha256Hex } from './stores';
import { Stats, type UnmatchedRow } from './stats';
import { UpdateError, type Updates } from './updates';
import type { AppVersion } from './version';

const SESSION_MS = 12 * 60 * 60 * 1000;

/** Start an admin session; returns the token the browser keeps. */
export async function createSession(db: D1Database): Promise<string> {
  const token = randomToken(32);
  await db.prepare('INSERT INTO admin_sessions (token_hash, expires) VALUES (?, ?)').bind(await sha256Hex(token), Date.now() + SESSION_MS).run();
  await db.prepare('DELETE FROM admin_sessions WHERE expires < ?').bind(Date.now()).run();
  return token;
}

export interface AdminDeps {
  db: D1Database;
  auth: AdminAuth;
  settings: D1Settings;
  accounts: D1Accounts;
  orders: D1Orders;
  packs: D1Packs;
  coupons: D1Coupons;
  gifts: D1Gifts;
  live: D1Live;
  limits: D1RateLimit;
  payments: () => Promise<Payments>;
  content: D1Content;
  rooms: DurableObjectNamespace;
  appVersion: () => Promise<AppVersion>;
  mailer: () => Promise<Mailer>;
  updates: Updates;
  /** The football tab's AI helper, with the engine chosen in the settings. */
  footballAi: () => Promise<AiJson>;
  /** Tests only: a local stand-in for the Wikidata API. */
  wikidataApiBase?: string;
  ip: string;
  /** Which of the phone app's values are also set as server variables (the panel's value wins when both are). */
  appVars?: { reviewLogin: boolean; appleTeamId: boolean; androidCert: boolean };
}

async function body(req: Request, max = 8192): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get('content-length') ?? 0) > max) return null;
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
  } catch {
    return null;
  }
}

export async function handleAdmin(req: Request, path: string, d: AdminDeps): Promise<Response> {
  const noStore = { 'Cache-Control': 'no-store' };
  const reply = (data: unknown, status = 200) => json(data, status, noStore);
  if ((await d.auth.mode()) === 'none') return reply({ ok: false, error: 'اللعبة لم تُثبَّت بعد: افتح صفحة التثبيت /setup', setup: true }, 404);

  if (path === '/login' && req.method === 'POST') {
    if (!(await d.limits.take(`admin-login:${d.ip}`, 5, 10 * 60_000))) return reply({ ok: false, error: 'محاولات كثيرة، انتظر 10 دقائق' }, 429);
    const b = await body(req);
    if (!b) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
    if (!(await d.auth.verify(String(b.password ?? '')))) return reply({ ok: false, error: 'كلمة المرور غير صحيحة' }, 401);
    return reply({ ok: true, token: await createSession(d.db) });
  }

  // Everything else needs a valid session.
  const token = String(req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const tokenHash = await sha256Hex(token);
  const session = token
    ? await d.db.prepare('SELECT expires FROM admin_sessions WHERE token_hash = ?').bind(tokenHash).first<{ expires: number }>()
    : null;
  if (!session || session.expires < Date.now()) return reply({ ok: false, error: 'انتهت الجلسة، سجّل الدخول مرة أخرى' }, 401);

  try {
    if (path === '/logout' && req.method === 'POST') {
      await d.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(tokenHash).run();
      return reply({ ok: true });
    }
    if (path === '/overview' && req.method === 'GET') {
      const [settings, live, accounts, payments, contentTable, pay, mailer] = await Promise.all([
        d.settings.get(), d.live.stats(), d.accounts.summary(), d.orders.summary(), d.content.hasTable(), d.payments(), d.mailer(),
      ]);
      // Launch checklist: what still blocks a real launch.
      const checks = { contentTable, mailer: mailer.ready, mailerKind: mailer.kind, siteUrl: !!settings.siteUrl, checkout: pay.enabled(), appVars: d.appVars };
      return reply({ ok: true, settings: masked(settings), live, accounts, payments, checks });
    }
    if (path === '/settings' && req.method === 'PUT') {
      const b = await body(req);
      if (!b) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      return reply({ ok: true, settings: masked(await d.settings.update(b)) });
    }
    if (path === '/accounts' && req.method === 'GET') {
      const q = new URL(req.url).searchParams.get('q') ?? '';
      return reply({ ok: true, accounts: await d.accounts.list(q.slice(0, 100)) });
    }
    if (path === '/accounts/grant' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      const days = Number(b.days ?? (await d.settings.get()).subscriptionDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) return reply({ ok: false, error: 'عدد الأيام غير صحيح' }, 400);
      return reply({ ok: true, account: await d.accounts.grantPaid(String(b.email ?? ''), days) });
    }
    if (path === '/accounts/revoke' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      return reply({ ok: true, account: await d.accounts.revokePaid(String(b.email ?? '')) });
    }
    if (path === '/payments' && req.method === 'GET') {
      const p = await d.payments();
      const s = await d.settings.get();
      return reply({
        ok: true,
        enabled: p.enabled(),
        webhookUrl: s.paymentProvider === 'none' ? '' : p.webhookUrl(),
        summary: await d.orders.summary(),
        orders: await d.orders.recent(100),
      });
    }
    if (path === '/payments/sales' && req.method === 'GET') {
      return reply({ ok: true, revenue: await d.orders.revenue(), coupons: await d.coupons.list(), gifts: await d.gifts.list(100) });
    }
    if (path === '/payments/refund' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      try {
        const order = await (await d.payments()).refund(String(b.orderId ?? '').slice(0, 64));
        return reply({ ok: true, order });
      } catch (err) {
        if (err instanceof PaymentError) return reply({ ok: false, error: err.message }, 400);
        throw err;
      }
    }
    if (path === '/coupons' && req.method === 'PUT') {
      const b = (await body(req)) ?? {};
      const code = String(b.code ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return reply({ ok: false, error: 'الكود: من 3 إلى 30 حرفاً إنجليزياً أو رقماً' }, 400);
      const percent = Number(b.percent);
      if (!Number.isInteger(percent) || percent < 1 || percent > 90) return reply({ ok: false, error: 'نسبة الخصم: من 1 إلى 90' }, 400);
      const maxUses = Number(b.maxUses ?? 0);
      if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 100000) return reply({ ok: false, error: 'عدد مرات الاستخدام غير صحيح' }, 400);
      const expiresAt = b.expiresAt === null || b.expiresAt === '' || b.expiresAt === undefined ? null : Number(b.expiresAt);
      if (expiresAt !== null && !Number.isFinite(expiresAt)) return reply({ ok: false, error: 'تاريخ الانتهاء غير صحيح' }, 400);
      const allowed = [...PLAN_IDS, ...PACK_SECTIONS.map((x) => `pack:${x}`)] as string[];
      const items = Array.isArray(b.items) ? (b.items as unknown[]).map(String).filter((x) => allowed.includes(x)) : [];
      await d.coupons.save({ code, percent, maxUses, expiresAt, items, active: b.active !== false }, Date.now());
      return reply({ ok: true, coupons: await d.coupons.list() });
    }
    if (path === '/coupons' && req.method === 'DELETE') {
      await d.coupons.remove(String(new URL(req.url).searchParams.get('code') ?? '').toUpperCase().slice(0, 30));
      return reply({ ok: true, coupons: await d.coupons.list() });
    }
    if (path === '/gifts' && req.method === 'POST') {
      // The owner makes gift codes to hand out (competitions, influencers, apologies).
      const b = (await body(req)) ?? {};
      const plan = String(b.planId ?? '') as PlanId;
      if (!(PLAN_IDS as readonly string[]).includes(plan)) return reply({ ok: false, error: 'اختر الخطة' }, 400);
      const count = Number(b.count ?? 1);
      if (!Number.isInteger(count) || count < 1 || count > 50) return reply({ ok: false, error: 'العدد: من 1 إلى 50' }, 400);
      const codes: string[] = [];
      for (let i = 0; i < count; i++) codes.push(await d.gifts.create(plan, PLAN_DAYS[plan], null, null));
      return reply({ ok: true, codes, gifts: await d.gifts.list(100) });
    }
    if (path === '/accounts/pack' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      const section = String(b.section ?? '');
      if (!(PACK_SECTIONS as readonly string[]).includes(section)) return reply({ ok: false, error: 'قسم غير معروف' }, 400);
      const email = normalizeEmail(String(b.email ?? ''));
      if (b.grant === false) await d.packs.revoke(email, section);
      else await d.packs.grant(email, section, null);
      return reply({ ok: true, packs: await d.packs.owned(email) });
    }
    if (path === '/payments/test' && req.method === 'POST') {
      const provider = (await d.payments()).provider();
      if (!provider) return reply({ ok: false, error: 'اختر مزوّد الدفع واحفظ المفتاح السري أولاً' });
      const r = await provider.testConnection();
      return reply(r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message });
    }
    // ----- Content: items, questions, avatars -----
    if (path === '/content' && req.method === 'GET') {
      const pack = await d.content.get();
      return reply({ ok: true, content: pack, report: checkContent(pack), builtIn: pack.version === 0 });
    }
    if (path === '/content' && req.method === 'PUT') {
      if (Number(req.headers.get('content-length') ?? 0) > 8_000_000) return reply({ ok: false, error: 'المحتوى كبير جداً' }, 413);
      let raw: { content?: ContentPack };
      try {
        raw = await req.json();
      } catch {
        return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      }
      if (!raw?.content) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      // Footballers are edited in their own tab: keep the server's copy of them.
      const pack = tidyContent(keepServerFootball(raw.content, await d.content.get()));
      const report = checkContent(pack);
      if (report.errors.length) return reply({ ok: false, error: 'لم يُحفظ: صحّح الأخطاء أولاً', ...report }, 400);
      const version = await d.content.put(pack);
      invalidateContent();
      return reply({ ok: true, version, warnings: report.warnings });
    }
    // ----- Football section: one player at a time -----
    if (path === '/football/player' && req.method === 'PUT') {
      if (Number(req.headers.get('content-length') ?? 0) > 32_000) return reply({ ok: false, error: 'طلب كبير جداً' }, 413);
      let raw: { player?: PlayerInput };
      try {
        raw = await req.json();
      } catch {
        return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      }
      if (!raw?.player || typeof raw.player !== 'object') return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      try {
        const { pack, item } = upsertPlayer(await d.content.get(), raw.player);
        const tidy = tidyContent(pack);
        const report = checkContent(tidy);
        if (report.errors.length) return reply({ ok: false, error: report.errors[0] }, 400);
        const version = await d.content.put(tidy);
        invalidateContent();
        return reply({ ok: true, version, player: item });
      } catch (err) {
        if (err instanceof PlayerError) return reply({ ok: false, error: err.message }, 400);
        throw err;
      }
    }
    if (path === '/football/player/disabled' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      try {
        const pack = tidyContent(setPlayerDisabled(await d.content.get(), String(b.id ?? ''), b.disabled === true));
        const report = checkContent(pack);
        if (report.errors.length) return reply({ ok: false, error: report.errors[0] }, 400);
        const version = await d.content.put(pack);
        invalidateContent();
        return reply({ ok: true, version });
      } catch (err) {
        if (err instanceof PlayerError) return reply({ ok: false, error: err.message }, 400);
        throw err;
      }
    }
    // ----- Other facts sections (artists…): one item at a time -----
    if (path === '/section/item' && req.method === 'PUT') {
      if (Number(req.headers.get('content-length') ?? 0) > 32_000) return reply({ ok: false, error: 'طلب كبير جداً' }, 413);
      let raw: { section?: string; item?: SectionItemInput };
      try {
        raw = await req.json();
      } catch {
        return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      }
      if (!raw?.item || typeof raw.item !== 'object') return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      try {
        const { pack, item } = upsertSectionItem(await d.content.get(), String(raw.section ?? '') as SectionId, raw.item);
        const tidy = tidyContent(pack);
        const report = checkContent(tidy);
        if (report.errors.length) return reply({ ok: false, error: report.errors[0] }, 400);
        const version = await d.content.put(tidy);
        invalidateContent();
        return reply({ ok: true, version, item });
      } catch (err) {
        if (err instanceof SectionItemError) return reply({ ok: false, error: err.message }, 400);
        throw err;
      }
    }
    if (path === '/section/item/disabled' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      try {
        const pack = tidyContent(setSectionItemDisabled(await d.content.get(), String(b.section ?? '') as SectionId, String(b.id ?? ''), b.disabled === true));
        const report = checkContent(pack);
        if (report.errors.length) return reply({ ok: false, error: report.errors[0] }, 400);
        const version = await d.content.put(pack);
        invalidateContent();
        return reply({ ok: true, version });
      } catch (err) {
        if (err instanceof SectionItemError) return reply({ ok: false, error: err.message }, 400);
        throw err;
      }
    }
    // ----- Football section: check one player on Wikidata (clubs, retirement, death) -----
    if (path === '/football/wikidata' && req.method === 'POST') {
      if (!(await d.limits.take('football-wikidata', 300, 60 * 60_000))) return reply({ ok: false, error: 'طلبات كثيرة خلال ساعة: انتظر قليلاً' }, 429);
      const b = (await body(req)) ?? {};
      try {
        return reply({ ok: true, check: await checkOnWikidata(String(b.qid ?? ''), { apiBase: d.wikidataApiBase }) });
      } catch (err) {
        if (err instanceof WikidataError) return reply({ ok: false, error: err.message }, 502);
        throw err;
      }
    }
    // ----- Football section: the optional AI check of one player (Claude with web search) -----
    if (path === '/football/ai/facts' && req.method === 'POST') {
      // A guard against a stuck loop spending the owner's Claude credit.
      if (!(await d.limits.take('football-ai', 120, 60 * 60_000))) return reply({ ok: false, error: 'طلبات كثيرة للذكاء الاصطناعي خلال ساعة: انتظر قليلاً' }, 429);
      const b = await body(req);
      if (!b) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      const pack = await d.content.get();
      try {
        const ask = await d.footballAi();
        const name = String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
        if (!name) return reply({ ok: false, error: 'اكتب اسم اللاعب' }, 400);
        const raw = await ask({
          prompt: factsPrompt({ name, nation: String(b.nation ?? ''), today: new Date(), search: true }),
          tool: FACTS_TOOL,
          description: "Save the footballer's facts for the game.",
          schema: factsSchema(),
          search: true,
        });
        const result = draftFromAi(raw);
        if (!result.draft) return reply({ ok: false, error: `${name}: ${result.warnings[0]}`, notes: result.notes }, 422);
        // Already in the game (by any name): the owner can update that player instead.
        const hit = findPlayer(footballNames(pack), [result.draft.name, name, ...result.draft.aliases]);
        return reply({ ok: true, ...result, exists: hit && hit.id !== String(b.id ?? '') ? { id: hit.id, name: hit.name } : null });
      } catch (err) {
        if (err instanceof AiError) return reply({ ok: false, error: err.message }, 502);
        throw err;
      }
    }
    if (path === '/content/reset' && req.method === 'POST') {
      const version = await d.content.put(DEFAULT_CONTENT);
      invalidateContent();
      return reply({ ok: true, version });
    }
    if (path === '/content/variant' && req.method === 'POST') {
      // Add something players typed as another wording of a question.
      const b = (await body(req)) ?? {};
      const text = String(b.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const pack = await d.content.get();
      const q = pack.questions.find((x) => x.id === String(b.questionId ?? ''));
      if (!q || !text) return reply({ ok: false, error: 'سؤال غير معروف' }, 400);
      const n = normalizeArabic(text);
      if ([q.text, ...q.variants].some((v) => normalizeArabic(v) === n)) {
        await new Stats(d.db).markAdded(text).catch(() => undefined);
        return reply({ ok: true, version: pack.version, already: true });
      }
      const next = { ...pack, questions: pack.questions.map((x) => (x.id === q.id ? { ...x, variants: [...x.variants, text] } : x)) };
      const version = await d.content.put(tidyContent(next));
      invalidateContent();
      // Done on the list of questions the game did not understand, if it was there.
      await new Stats(d.db).markAdded(text).catch(() => undefined);
      return reply({ ok: true, version });
    }
    if (path === '/question-log' && req.method === 'GET') {
      const limit = Math.min(500, Number(new URL(req.url).searchParams.get('limit') ?? 200) || 200);
      const { results } = await d.db
        .prepare('SELECT at, typed, question_id AS questionId FROM question_log ORDER BY id DESC LIMIT ?')
        .bind(limit)
        .all<{ at: string; typed: string; questionId: string }>();
      return reply({ ok: true, log: results });
    }

    // ----- Questions the game did not understand (review list) -----
    // ----- 🤖 Suggestions: what players typed, sorted by the AI, and new ideas, each for approval -----
    if (path === '/review' && req.method === 'GET') {
      const store = new ReviewStore(d.db);
      const want = new URL(req.url).searchParams.get('status');
      const status = want === 'approved' || want === 'rejected' || want === 'all' ? want : 'pending';
      const [suggestions, counts, terms, settings] = await Promise.all([store.list(status), store.counts(), store.termCounts(), d.settings.get()]);
      const pack = await d.content.get();
      // Names of the things / questions a merge suggestion adds to, for the list.
      const targets: Record<string, string> = {};
      // The answers a correction («تعديل») would replace, to show what changes.
      const current: Record<string, { yes: string[]; sometimes: string[]; aliases: string[] }> = {};
      for (const s of suggestions) {
        if (s.action !== 'merge' && s.action !== 'edit') continue;
        const id = (s.data as MergeData | EditData).targetId;
        const t = s.kind === 'item' ? pack.items.find((i) => i.id === id) : pack.questions.find((q) => q.id === id);
        if (t) targets[`${s.kind}:${id}`] = 'name' in t ? `${t.icon} ${t.name}` : t.text;
        if (s.action === 'edit' && t && 'name' in t) current[id] = { yes: t.yes, sometimes: t.sometimes, aliases: t.aliases };
      }
      // What each new thing / question could not answer (added after it was written): the owner answers it.
      const missing: Record<number, string[]> = {};
      const snaps = new Map<number, Snapshot | null>();
      for (const s of suggestions) {
        const ref = (s.data as { ref?: number }).ref;
        if (s.status !== 'pending' || s.action !== 'new' || !ref) continue;
        if (!snaps.has(ref)) snaps.set(ref, await store.snapshotById(ref));
        const m = missingAnswers(pack, s, snaps.get(ref));
        if (m.length) missing[s.id] = m;
      }
      const asks = Object.fromEntries(pack.questions.filter((q) => !q.section).map((q) => [q.attr, q.text]));
      const attrs = Object.fromEntries(pack.attributes.map((a) => [a.id, a.label]));
      const items = Object.fromEntries(pack.items.filter((i) => !i.section).map((i) => [i.id, `${i.icon} ${i.name}`]));
      return reply({ ok: true, suggestions, counts, terms, targets, current, missing, asks, attrs, items, aiReady: settings.footballAiEngine === 'claude' && !!settings.claudeApiKey });
    }
    // ----- Content made with an AI outside the panel: instructions, export, import (no key needed) -----
    if (path === '/review/prompt' && req.method === 'GET') {
      const params = new URL(req.url).searchParams;
      const section = params.get('section') ?? 'general';
      if (isFactImportSection(section)) return reply({ ok: true, text: sectionImportPrompt(section, await d.content.get()) });
      if (section !== 'general') return reply({ ok: false, error: 'قسم غير معروف' }, 400);
      const kind = params.get('kind');
      if (kind !== 'items' && kind !== 'questions' && kind !== 'review') return reply({ ok: false, error: 'نوع غير معروف' }, 400);
      const pack = await d.content.get();
      return reply({ ok: true, text: importPrompt(kind, pack, await new ReviewStore(d.db).snapshot(pack, Date.now())) });
    }
    if (path === '/review/export' && req.method === 'GET') {
      const pack = await d.content.get();
      return reply({ ok: true, file: exportPack(pack, new Date(), await new ReviewStore(d.db).snapshot(pack, Date.now())) });
    }
    if (path === '/review/import' && req.method === 'POST') {
      if (Number(req.headers.get('content-length') ?? 0) > IMPORT_MAX_CHARS * 4) return reply({ ok: false, error: 'الملف أكبر من المسموح (1 ميجابايت)' }, 413);
      let text: unknown;
      let section: unknown;
      try {
        ({ text, section = 'general' } = (await req.json()) as { text?: unknown; section?: unknown });
      } catch {
        return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      }
      if (typeof text !== 'string' || !text.trim()) return reply({ ok: false, error: 'الملف فارغ' }, 400);
      if (section !== 'general' && !isFactImportSection(section)) return reply({ ok: false, error: 'قسم غير معروف' }, 400);
      const store = new ReviewStore(d.db);
      const now = Date.now();
      const pack = await d.content.get();
      let result;
      try {
        const raw = parseImportText(text);
        if (isFactImportSection(section)) {
          // Footballers, artists: names and facts, the answers worked out from them (no snapshot needed).
          const fileSection = (raw as { section?: unknown } | null)?.section;
          if (fileSection !== undefined && fileSection !== section) throw new ImportError(`هذا الملف لقسم آخر (${String(fileSection)}): اختر القسم الصحيح قبل الاستيراد`);
          result = readFactsImport(raw, pack, section);
        } else {
          const fileSection = (raw as { section?: unknown } | null)?.section;
          if (isFactImportSection(fileSection)) throw new ImportError('هذا الملف لقسم آخر: اختر القسم الصحيح قبل الاستيراد');
          // The snapshot its answers were written against; without one (no «ref», or too old), as of now.
          let ref = importRef(raw);
          const known = ref ? await store.snapshotById(ref) : null;
          if (!known) ref = await store.snapshot(pack, now);
          result = readImport(raw, pack, ref ?? undefined);
          if (!known) result.warnings.unshift('الملف بلا رقم «ref» صالح: اعتُبرت إجاباته مكتوبة الآن، فراجع أن النموذج عرف كل الأسئلة والأشياء الحالية');
        }
      } catch (err) {
        if (err instanceof ImportError) return reply({ ok: false, error: err.message }, 400);
        throw err;
      }
      const added = { new: 0, merge: 0, edit: 0 };
      let waiting = 0;
      let decided = 0;
      for (const s of result.suggestions) {
        const r = await store.add(s.kind, s.action, 'imported', s.data, 0, now);
        if (r === 'added') added[s.action]++;
        else if (r === 'waiting') waiting++;
        else decided++;
      }
      return reply({ ok: true, added, waiting, decided, skipped: result.skipped, warnings: result.warnings });
    }
    if (path === '/review/step' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      try {
        const ai = await d.footballAi();
        const result = await reviewStep(new ReviewStore(d.db), await d.content.get(), ai, { generate: b.generate === true, now: Date.now() });
        return reply({ ok: true, ...result });
      } catch (err) {
        if (err instanceof AiError) return reply({ ok: false, error: err.message }, 502);
        throw err;
      }
    }
    if (path === '/review/edit' && req.method === 'POST') {
      // The owner corrects the name / question / wording before approving.
      const b = (await body(req)) ?? {};
      const store = new ReviewStore(d.db);
      const s = await store.get(Number(b.id));
      if (!s || s.status !== 'pending') return reply({ ok: false, error: 'الاقتراح غير موجود' }, 404);
      if (s.action === 'edit') return reply({ ok: false, error: 'التعديل يُقبل أو يُرفض كما هو' }, 400);
      const text = cleanText(b.text, s.kind === 'item' && s.action === 'new' ? NAME_MAX : TEXT_MAX);
      if (!text) return reply({ ok: false, error: 'النص فارغ' }, 400);
      const data =
        s.action === 'merge' ? { ...(s.data as MergeData), text }
        : s.kind === 'item' ? { ...(s.data as NewItemData), name: text }
        : { ...(s.data as NewQuestionData), text };
      await store.setData(s.id, data);
      return reply({ ok: true });
    }
    if (path === '/review/decide' && req.method === 'POST') {
      const b = (await body(req, 200_000)) ?? {}; // the owner's answers can cover many things
      const store = new ReviewStore(d.db);
      const s = await store.get(Number(b.id));
      if (!s || s.status !== 'pending') return reply({ ok: false, error: 'الاقتراح غير موجود أو تقرر من قبل' }, 404);
      if (b.decision === 'reject') {
        await store.decide(s.id, 'rejected', Date.now());
        return reply({ ok: true });
      }
      if (b.decision !== 'approve') return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      let pack: ContentPack;
      try {
        const known = await store.snapshotById((s.data as { ref?: number }).ref);
        const answers: Record<string, Answer> = {};
        if (b.answers && typeof b.answers === 'object') {
          for (const [k, v] of Object.entries(b.answers as Record<string, unknown>)) if (v === 'yes' || v === 'sometimes' || v === 'no') answers[k] = v;
        }
        const current = await d.content.get();
        pack = tidyContent(applySuggestion(current, s, Date.now(), { known, answers }), current); // only what changed is tidied
      } catch (err) {
        if (err instanceof ApplyError) return reply({ ok: false, error: err.message }, 409);
        throw err;
      }
      const report = checkContent(pack);
      if (report.errors.length) return reply({ ok: false, error: `لم يُضف: ${report.errors[0]}`, ...report }, 400);
      const version = await d.content.put(pack);
      invalidateContent();
      await store.decide(s.id, 'approved', Date.now());
      return reply({ ok: true, version, warnings: report.warnings });
    }

    if (path === '/unmatched' && req.method === 'GET') {
      const stats = new Stats(d.db);
      const want = new URL(req.url).searchParams.get('status');
      const status = (['new', 'added', 'dismissed', 'all'] as const).find((x) => x === want) ?? 'new';
      const [rows, counts] = await Promise.all([stats.listUnmatched(status), stats.unmatchedCounts()]);
      return reply({ ok: true, rows, counts });
    }
    if (path === '/unmatched/status' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      const status = (['new', 'added', 'dismissed'] as const).find((x) => x === b.status) as UnmatchedRow['status'] | undefined;
      const norm = String(b.norm ?? '').slice(0, 120);
      if (!status || !norm) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      await new Stats(d.db).setUnmatchedStatus(norm, status);
      return reply({ ok: true });
    }

    // ----- Messages from the «راسلنا» page -----
    if (path === '/messages' && req.method === 'GET') {
      const store = new D1Messages(d.db);
      const want = new URL(req.url).searchParams.get('status');
      const status = (['new', 'done', 'all'] as const).find((x) => x === want) ?? 'new';
      const [messages, counts, st, mailer] = await Promise.all([store.list(status), store.counts(), d.settings.get(), d.mailer()]);
      return reply({ ok: true, messages, counts, forwarding: { contactEmail: !!st.contactEmail, mailer: mailer.ready } });
    }
    if (path === '/messages/status' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      const status = (['new', 'done'] as const).find((x) => x === b.status);
      const id = Math.floor(Number(b.id));
      if (!status || !(id > 0)) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      if (!(await new D1Messages(d.db).setStatus(id, status))) return reply({ ok: false, error: 'الرسالة غير موجودة' }, 404);
      return reply({ ok: true });
    }
    if (path === '/messages' && req.method === 'DELETE') {
      const b = (await body(req)) ?? {};
      const id = Math.floor(Number(b.id));
      if (!(id > 0)) return reply({ ok: false, error: 'طلب غير صالح' }, 400);
      if (!(await new D1Messages(d.db).remove(id))) return reply({ ok: false, error: 'الرسالة غير موجودة' }, 404);
      return reply({ ok: true });
    }

    // ----- Statistics: visitors, rooms, players, time played -----
    if (path === '/stats' && req.method === 'GET') {
      const days = Math.max(0, Math.min(365, Math.floor(Number(new URL(req.url).searchParams.get('days') ?? 7)) || 0));
      const stats = new Stats(d.db);
      const [report, rooms] = await Promise.all([stats.report(Date.now(), days), stats.recentRooms(100)]);
      return reply({ ok: true, days, ...report, rooms });
    }

    // ----- Live rooms -----
    if (path === '/rooms' && req.method === 'GET') {
      const { results } = await d.db
        .prepare('SELECT code, phase, players_online AS playersOnline, screens, updated_at AS updatedAt FROM rooms WHERE updated_at > ? ORDER BY updated_at DESC LIMIT 200')
        .bind(Date.now() - 3 * 60 * 60 * 1000)
        .all();
      return reply({ ok: true, rooms: results });
    }
    if (path === '/rooms/close' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      const code = String(b.code ?? '').trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) return reply({ ok: false, error: 'كود غير صحيح' }, 400);
      await d.rooms.get(d.rooms.idFromName(code)).fetch('https://room/admin-close', { method: 'POST' });
      await d.live.removeRoom(code);
      return reply({ ok: true });
    }

    // ----- App version and updates -----
    if (path === '/system' && req.method === 'GET') {
      const [v, s, contentV, mailer, authMode] = await Promise.all([d.appVersion(), d.settings.get(), d.content.version(), d.mailer(), d.auth.mode()]);
      return reply({
        ok: true, app: v, contentVersion: contentV, forceUpdateVersion: s.forceUpdateVersion, hasDeployHook: !!s.deployHookUrl,
        mailer: { kind: mailer.kind, ready: mailer.ready }, authMode,
      });
    }
    if (path === '/system/force-update' && req.method === 'POST') {
      const v = await d.appVersion();
      await d.settings.update({ forceUpdateVersion: v.version });
      return reply({ ok: true, forceUpdateVersion: v.version });
    }
    if (path === '/system/force-update' && req.method === 'DELETE') {
      await d.settings.update({ forceUpdateVersion: '' });
      return reply({ ok: true });
    }
    // ---- App updates (see src/worker/updates.ts) ----
    if (path === '/updates' && req.method === 'GET') {
      await d.updates.settle(true);
      const [current, check, history, active, st, live] = await Promise.all([
        d.appVersion(), d.updates.check(), d.updates.history(), d.updates.active(), d.settings.get(), d.live.stats(),
      ]);
      return reply({ ok: true, current, check, history, active, roomsPlaying: live.roomsPlaying, settings: masked(st) });
    }
    if (path === '/updates/check' && req.method === 'POST') {
      if (!(await d.limits.take(`update-check:${d.ip}`, 10, 10 * 60_000))) return reply({ ok: false, error: 'انتظر قليلاً قبل الفحص مرة أخرى' }, 429);
      return reply({ ok: true, check: await d.updates.check(true) });
    }
    if ((path === '/updates/start' || path === '/system/deploy') && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      const kind = (['update', 'rollback', 'redeploy'] as const).find((k) => k === b.kind) ?? (path === '/system/deploy' ? 'redeploy' : 'update');
      const row = await d.updates.start({ kind, when: b.when === 'tonight' ? 'tonight' : 'now', forceDevices: b.forceDevices !== false, target: String(b.target ?? '') });
      return reply({ ok: true, update: row, message: row.status === 'scheduled' ? 'جُدول التحديث الليلة الساعة 3 فجراً بتوقيت السعودية' : 'بدأ التحديث. يستغرق عادة دقيقتين إلى خمس.' });
    }
    if (path === '/updates/init-release' && req.method === 'POST') {
      return reply({ ok: true, ...(await d.updates.initRelease()) });
    }
    if (path === '/updates/scheduled' && req.method === 'DELETE') {
      return reply({ ok: true, cancelled: await d.updates.cancelScheduled() });
    }

    if (path === '/password' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      await d.auth.change(String(b.current ?? ''), String(b.next ?? ''));
      return reply({ ok: true, token: await createSession(d.db) });
    }
    if (path === '/mail/test' && req.method === 'POST') {
      if (!(await d.limits.take(`mail-test:${d.ip}`, 5, 10 * 60_000))) return reply({ ok: false, error: 'محاولات كثيرة، انتظر قليلاً' }, 429);
      const b = (await body(req)) ?? {};
      const to = String(b.to ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 254) return reply({ ok: false, error: 'اكتب بريداً صحيحاً' }, 400);
      try {
        await (await d.mailer()).sendTest(to);
        return reply({ ok: true });
      } catch (err) {
        if (err instanceof MailError) return reply({ ok: false, error: `${err.message}${err.detail ? ` — ${err.detail}` : ''}` });
        throw err;
      }
    }

    if (path === '/payments/confirm' && req.method === 'POST') {
      const b = (await body(req)) ?? {};
      return reply({ ok: true, status: await (await d.payments()).confirm(String(b.orderId ?? '')) });
    }
  } catch (err) {
    if (err instanceof SettingsError || err instanceof AccountError || err instanceof PaymentError || err instanceof MissingTableError || err instanceof AuthError || err instanceof UpdateError) {
      return reply({ ok: false, error: err.message }, 400);
    }
    console.error('admin error', err);
    return reply({ ok: false, error: 'خطأ في الخادم' }, 500);
  }
  return reply({ ok: false, error: 'غير موجود' }, 404);
}
