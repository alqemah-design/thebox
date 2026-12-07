// The «🤖 الاقتراحات» tab's server side: what players typed (player_terms, and the questions the
// game did not understand in unmatched_questions), the suggestions waiting for the owner
// (content_suggestions), and the review run one step (one AI call) at a time, so no request runs
// long: the panel calls /review/step until it says it is done.
import { normalizeArabic } from '../shared/arabicNormalize';
import type { ContentPack } from '../shared/content';
import {
  FILL_BATCH, GENERATE_TOOL, ITEMS_TOOL, QUESTION_TOOL, SORT_BATCH, SORT_TOOL,
  generalItems, generalQuestions, generatePrompt, generateSchema, itemsPrompt, itemsSchema, questionPrompt, questionSchema,
  readIdeas, readItems, readQuestion, readSorting, snapshotOf, sortPrompt, sortSchema, suggestionKey, type Snapshot,
  type MergeData, type NewItemData, type NewQuestionData, type Suggestion, type SuggestionAction, type SuggestionData,
  type SuggestionKind, type SuggestionOrigin, type SuggestionStatus, type Term,
} from '../shared/contentReview';
import type { AiJson } from './footballAi';
import type { Db } from './contentStore';

interface Row {
  id: number;
  kind: SuggestionKind;
  action: SuggestionAction;
  origin: SuggestionOrigin;
  key: string;
  data: string;
  count: number;
  status: SuggestionStatus;
  created_at: number;
}
const fromRow = (r: Row): Suggestion => ({ id: r.id, kind: r.kind, action: r.action, origin: r.origin, key: r.key, data: JSON.parse(r.data), count: r.count, status: r.status, createdAt: r.created_at });

export type AddResult = 'added' | 'waiting' | 'decided';
/** Snapshots kept: enough for every suggestion still waiting (one is made per change of content). */
export const SNAPSHOTS_KEPT = 1000;

export class ReviewStore {
  constructor(private db: Db) {}

  /** Typed texts waiting for review, most typed first (questions: also the «not understood» list). */
  async pendingTerms(kind: SuggestionKind, limit: number): Promise<Term[]> {
    const sql =
      kind === 'item'
        ? "SELECT norm, typed, count FROM player_terms WHERE kind = 'item' AND status = 'new' ORDER BY count DESC, last_at DESC LIMIT ?"
        : `SELECT norm, typed, SUM(count) AS count FROM (
             SELECT norm, typed, count, last_at FROM player_terms WHERE kind = 'question' AND status = 'new'
             UNION ALL SELECT norm, typed, count, last_at FROM unmatched_questions WHERE status = 'new'
           ) GROUP BY norm ORDER BY count DESC, MAX(last_at) DESC LIMIT ?`;
    const { results } = await this.db.prepare(sql).bind(limit).all<{ norm: string; typed: string; count: number }>();
    return results.map((r) => ({ kind, norm: r.norm, typed: r.typed, count: Number(r.count) }));
  }

  async termCounts(): Promise<Record<SuggestionKind, number>> {
    const items = await this.db.prepare("SELECT COUNT(*) AS n FROM player_terms WHERE kind = 'item' AND status = 'new'").first<{ n: number }>();
    const questions = await this.db
      .prepare("SELECT COUNT(*) AS n FROM (SELECT norm FROM player_terms WHERE kind = 'question' AND status = 'new' UNION SELECT norm FROM unmatched_questions WHERE status = 'new')")
      .first<{ n: number }>();
    return { item: items?.n ?? 0, question: questions?.n ?? 0 };
  }

  /** Reviewed: kept out of the next run (questions also leave the «not understood» list). */
  async markTerms(kind: SuggestionKind, done: { norm: string; rejected: boolean }[]) {
    if (!done.length) return;
    const stmts = done.flatMap(({ norm, rejected }) => [
      this.db.prepare("UPDATE player_terms SET status = 'reviewed' WHERE kind = ? AND norm = ?").bind(kind, norm),
      ...(kind === 'question' ? [this.db.prepare("UPDATE unmatched_questions SET status = ? WHERE norm = ? AND status = 'new'").bind(rejected ? 'dismissed' : 'added', norm)] : []),
    ]);
    await this.db.batch(stmts);
  }

  /**
   * Add a suggestion, or (same thing suggested again) add to its count and typed texts. One the owner
   * already rejected or approved is not suggested again. Returns what happened: added, already
   * waiting for review (its count grew), or already decided by the owner.
   */
  async add(kind: SuggestionKind, action: SuggestionAction, origin: SuggestionOrigin, data: SuggestionData, count: number, now: number): Promise<AddResult> {
    const key = suggestionKey(kind, action, data);
    if (!key) return 'decided';
    const old = await this.db.prepare('SELECT * FROM content_suggestions WHERE kind = ? AND action = ? AND key = ?').bind(kind, action, key).first<Row>();
    if (old) {
      if (old.status === 'pending') {
        const d = JSON.parse(old.data) as { typed?: string[] };
        const typed = [...new Set([...(d.typed ?? []), ...((data as { typed?: string[] }).typed ?? [])])].slice(0, 20);
        await this.db.prepare('UPDATE content_suggestions SET count = count + ?, data = ? WHERE id = ?').bind(count, JSON.stringify({ ...d, typed }), old.id).run();
        return 'waiting';
      }
      return 'decided';
    }
    await this.db
      .prepare('INSERT INTO content_suggestions (kind, action, origin, key, data, count, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(kind, action, origin, key, JSON.stringify(data), count, 'pending', now)
      .run();
    return 'added';
  }

  async list(status: SuggestionStatus | 'all', limit = 500): Promise<Suggestion[]> {
    const where = status === 'all' ? '' : 'WHERE status = ?';
    const stmt = this.db.prepare(`SELECT * FROM content_suggestions ${where} ORDER BY count DESC, id DESC LIMIT ?`);
    const { results } = await (status === 'all' ? stmt.bind(limit) : stmt.bind(status, limit)).all<Row>();
    return results.map(fromRow);
  }

  async counts(): Promise<Record<SuggestionStatus, number>> {
    const { results } = await this.db.prepare('SELECT status, COUNT(*) AS n FROM content_suggestions GROUP BY status').all<{ status: SuggestionStatus; n: number }>();
    const out = { pending: 0, approved: 0, rejected: 0 };
    for (const r of results) if (r.status in out) out[r.status] = r.n;
    return out;
  }

  async get(id: number): Promise<Suggestion | null> {
    const r = await this.db.prepare('SELECT * FROM content_suggestions WHERE id = ?').bind(id).first<Row>();
    return r ? fromRow(r) : null;
  }

  async decide(id: number, status: 'approved' | 'rejected', now: number) {
    await this.db.prepare("UPDATE content_suggestions SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'").bind(status, now, id).run();
  }

  async setData(id: number, data: SuggestionData) {
    await this.db.prepare('UPDATE content_suggestions SET data = ? WHERE id = ?').bind(JSON.stringify(data), id).run();
  }

  /**
   * The id of a snapshot of what the everyday section holds now (the newest one when nothing
   * changed since). Only the newest SNAPSHOTS_KEPT are kept.
   */
  async snapshot(pack: ContentPack, now: number): Promise<number> {
    const snap = snapshotOf(pack);
    const attrs = JSON.stringify(snap.attrs);
    const items = JSON.stringify(snap.items);
    const last = await this.db.prepare('SELECT id, attrs, items FROM content_snapshots ORDER BY id DESC LIMIT 1').first<{ id: number; attrs: string; items: string }>();
    if (last && last.attrs === attrs && last.items === items) return last.id;
    const row = await this.db.prepare('INSERT INTO content_snapshots (attrs, items, created_at) VALUES (?, ?, ?) RETURNING id').bind(attrs, items, now).first<{ id: number }>();
    await this.db.prepare('DELETE FROM content_snapshots WHERE id <= ?').bind(row!.id - SNAPSHOTS_KEPT).run();
    return row!.id;
  }

  /** A snapshot by id (null when unknown or too old). */
  async snapshotById(id: unknown): Promise<Snapshot | null> {
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) return null;
    const r = await this.db.prepare('SELECT attrs, items FROM content_snapshots WHERE id = ?').bind(n).first<{ attrs: string; items: string }>();
    return r ? { attrs: JSON.parse(r.attrs), items: JSON.parse(r.items) } : null;
  }

  /** New things / questions whose answers the AI has not filled in yet. */
  async needingAnswers(kind: SuggestionKind, limit: number): Promise<Suggestion[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM content_suggestions WHERE kind = ? AND action = 'new' AND status = 'pending' AND json_extract(data, '$.pending') = 1 ORDER BY count DESC, id LIMIT ?")
      .bind(kind, limit)
      .all<Row>();
    return results.map(fromRow);
  }

  /** Names and questions already suggested (any status): the AI is asked not to repeat them. */
  async suggestedNames(): Promise<string[]> {
    const { results } = await this.db
      .prepare("SELECT kind, data FROM content_suggestions WHERE action = 'new' ORDER BY id DESC LIMIT 300")
      .all<{ kind: SuggestionKind; data: string }>();
    return results.map((r) => {
      const d = JSON.parse(r.data) as NewItemData & NewQuestionData;
      return r.kind === 'item' ? d.name : d.text;
    });
  }
}

/** What one step did, for the panel's progress line. */
export interface StepResult {
  done: boolean;
  did: 'sort' | 'fill' | 'generate' | 'nothing';
  kind?: SuggestionKind;
  /** Typed texts sorted / suggestions filled in / ideas added. */
  count: number;
  added: number;
  left: { terms: Record<SuggestionKind, number>; answers: number };
}

const isKnownName = (pack: ContentPack, name: string) =>
  generalItems(pack).some((i) => [i.name, ...i.aliases].some((n) => normalizeArabic(n) === normalizeArabic(name)));
const isKnownQuestion = (pack: ContentPack, text: string) =>
  generalQuestions(pack).some((q) => [q.text, ...q.variants].some((n) => normalizeArabic(n) === normalizeArabic(text)));

/**
 * One step of the review: sort a batch of typed texts, else fill in the answers of new suggestions,
 * else nothing is left. With generate: one call that suggests new things and questions (their answers
 * are filled in by the next steps).
 */
export async function reviewStep(store: ReviewStore, pack: ContentPack, ai: AiJson, o: { generate?: boolean; now: number }): Promise<StepResult> {
  const left = async () => {
    const answers = (await store.needingAnswers('item', 1000)).length + (await store.needingAnswers('question', 1000)).length;
    return { terms: await store.termCounts(), answers };
  };

  if (o.generate) {
    const avoid = await store.suggestedNames();
    const raw = await ai({ prompt: generatePrompt(pack, avoid), tool: GENERATE_TOOL, description: 'Save the suggested new things and questions', schema: generateSchema(), search: false });
    const ideas = readIdeas(raw, pack, avoid);
    let added = 0;
    for (const t of ideas.items) {
      const data: NewItemData = { name: t.name, aliases: [], icon: '📦', category: 'متفرقات', yes: [], sometimes: [], pending: true, reason: t.reason };
      if ((await store.add('item', 'new', 'generated', data, 0, o.now)) === 'added') added++;
    }
    for (const q of ideas.questions) {
      const data: NewQuestionData = { text: q.text, label: '', variants: [], yes: [], sometimes: [], pending: true, reason: q.reason };
      if ((await store.add('question', 'new', 'generated', data, 0, o.now)) === 'added') added++;
    }
    return { done: false, did: 'generate', count: ideas.items.length + ideas.questions.length, added, left: await left() };
  }

  // 1. Sort what players typed.
  for (const kind of ['item', 'question'] as const) {
    const terms = await store.pendingTerms(kind, SORT_BATCH[kind]);
    if (!terms.length) continue;
    const raw = await ai({ prompt: sortPrompt(kind, terms, pack), tool: SORT_TOOL, description: 'Save how the typed texts are sorted', schema: sortSchema(), search: false });
    const groups = readSorting(raw, kind, terms, pack);
    let added = 0;
    for (const g of groups) {
      const typed = g.terms.map((t) => t.typed).slice(0, 20);
      const count = g.terms.reduce((n, t) => n + t.count, 0);
      if (g.decision === 'merge') {
        // Already a name / wording of it: nothing to suggest.
        const target = kind === 'item' ? pack.items.find((i) => i.id === g.targetId) : pack.questions.find((q) => q.id === g.targetId);
        const names = target ? ('name' in target ? [target.name, ...target.aliases] : [target.text, ...target.variants]) : [];
        if (names.some((n) => normalizeArabic(n) === normalizeArabic(g.clean))) continue;
        const data: MergeData = { targetId: g.targetId, text: g.clean, typed, reason: g.reason };
        if ((await store.add(kind, 'merge', 'players', data, count, o.now)) === 'added') added++;
      } else if (g.decision === 'new') {
        if (kind === 'item' ? isKnownName(pack, g.clean) : isKnownQuestion(pack, g.clean)) continue;
        const data: SuggestionData =
          kind === 'item'
            ? ({ name: g.clean, aliases: [], icon: '📦', category: 'متفرقات', yes: [], sometimes: [], pending: true, typed, reason: g.reason } satisfies NewItemData)
            : ({ text: g.clean, label: '', variants: [], yes: [], sometimes: [], pending: true, typed, reason: g.reason } satisfies NewQuestionData);
        if ((await store.add(kind, 'new', 'players', data, count, o.now)) === 'added') added++;
      }
    }
    await store.markTerms(kind, groups.flatMap((g) => g.terms.map((t) => ({ norm: t.norm, rejected: g.decision === 'reject' }))));
    // The AI left every text out: mark them reviewed anyway, or the same batch would come back forever.
    if (!groups.length) await store.markTerms(kind, terms.map((t) => ({ norm: t.norm, rejected: true })));
    return { done: false, did: 'sort', kind, count: terms.length, added, left: await left() };
  }

  // 2. Answers for new things (a few per call) and new questions (one per call).
  const items = await store.needingAnswers('item', FILL_BATCH.item);
  if (items.length) {
    const wanted = items.map((s) => s.data as NewItemData);
    const raw = await ai({ prompt: itemsPrompt(wanted.map((d) => d.name), pack), tool: ITEMS_TOOL, description: 'Save the new things with their answers', schema: itemsSchema(), search: false });
    const filled = readItems(raw, wanted, pack);
    const ref = filled.size ? await store.snapshot(pack, o.now) : 0;
    for (const [n, data] of filled) await store.setData(items[n].id, { ...data, ref });
    // Left out by the AI twice: give up on it (shown with empty answers the owner can reject).
    for (const [n, s] of items.entries()) {
      if (filled.has(n)) continue;
      const d = s.data as NewItemData;
      await store.setData(s.id, { ...d, tries: (d.tries ?? 0) + 1, pending: (d.tries ?? 0) + 1 < 2 });
    }
    return { done: false, did: 'fill', kind: 'item', count: filled.size, added: 0, left: await left() };
  }
  const [q] = await store.needingAnswers('question', FILL_BATCH.question);
  if (q) {
    const wanted = q.data as NewQuestionData;
    const raw = await ai({ prompt: questionPrompt(wanted.text, pack), tool: QUESTION_TOOL, description: 'Save the new question with its answers', schema: questionSchema(), search: false });
    const filled = readQuestion(raw, wanted, pack);
    await store.setData(q.id, filled ? { ...filled, ref: await store.snapshot(pack, o.now) } : { ...wanted, tries: (wanted.tries ?? 0) + 1, pending: (wanted.tries ?? 0) + 1 < 2 });
    return { done: false, did: 'fill', kind: 'question', count: filled ? 1 : 0, added: 0, left: await left() };
  }
  return { done: true, did: 'nothing', count: 0, added: 0, left: await left() };
}
