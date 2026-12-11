// The «🤖 الاقتراحات» tool: collecting what players typed, sorting it with the AI (a fake one here),
// filling in answers, generating ideas, and what approving a suggestion does to the content.
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONTENT } from '../src/shared/builtinContent';
import type { ContentPack } from '../src/shared/content';
import { checkContent, tidyContent } from '../src/shared/contentCheck';
import {
  ApplyError, GENERATE_TOOL, ITEMS_TOOL, QUESTION_TOOL, SORT_TOOL, applySuggestion, readItems, readSorting,
  type MergeData, type NewItemData, type NewQuestionData, type Term,
} from '../src/shared/contentReview';
import type { AiTask } from '../src/worker/footballAi';
import { ReviewStore, reviewStep } from '../src/worker/contentReview';
import { Stats } from '../src/worker/stats';
import { withMigrations } from './helpers/sqliteD1';

const pack = (): ContentPack => JSON.parse(JSON.stringify(DEFAULT_CONTENT));
const fresh = () => withMigrations('0001_init.sql', '0002_content.sql', '0006_stats.sql', '0007_cards.sql', '0008_content_parts.sql', '0009_content_review.sql', '0010_content_snapshots.sql');
/** The number the prompt gave to the typed text containing `part`. */
const num = (t: AiTask, part: string) => Number(t.prompt.user.split('\n').find((l) => /^\d+\. /.test(l) && l.includes(part))!.split('.')[0]);
const term = (typed: string, count = 1): Term => ({ kind: 'item', norm: typed, typed, count });

/** A fake Claude: answers each tool with what the test says. */
function fakeAi(answers: Partial<Record<string, (task: AiTask) => unknown>>) {
  const calls: AiTask[] = [];
  const ai = async (task: AiTask) => {
    calls.push(task);
    const fn = answers[task.tool];
    if (!fn) throw new Error(`unexpected tool ${task.tool}`);
    return fn(task);
  };
  return { ai, calls };
}

describe('reading the AI\'s answers (never trusted)', () => {
  it('sorting: unknown targets become new, numbers out of range and repeats are dropped', () => {
    const terms = [term('خاشوقه'), term('مروحة يد'), term('asdf'), term('ملعقة كبيره')];
    const groups = readSorting({
      groups: [
        { texts: [1, 4, 99], decision: 'merge', target_id: 'spoon', clean: 'خاشوقة', reason: 'اسم آخر' },
        { texts: [2, 1], decision: 'merge', target_id: 'no_such_thing', clean: 'مهفة', reason: '' },
        { texts: [3], decision: 'reject', target_id: '', clean: '', reason: 'حروف' },
      ],
    }, 'item', terms, pack());
    expect(groups.map((g) => [g.terms.map((t) => t.typed), g.decision, g.targetId])).toEqual([
      [['خاشوقه', 'ملعقة كبيره'], 'merge', 'spoon'],
      [['مروحة يد'], 'new', ''],
      [['asdf'], 'reject', ''],
    ]);
  });

  it('answers of a new thing: only real property ids, an emoji, a known category', () => {
    const wanted: NewItemData[] = [{ name: 'مهفة', aliases: [], icon: '📦', category: 'متفرقات', yes: [], sometimes: [], pending: true }];
    const out = readItems({ things: [{ number: 1, name: 'مهفة', aliases: ['مروحة خوص', 'مهفه', 'مهفة'], icon: 'not an emoji', category: 'لا يوجد', yes: ['metal', 'invented_attr', 'metal'], sometimes: ['metal', 'heavy'] }] }, wanted, pack());
    const d = out.get(0)!;
    expect(d.yes).toEqual(['metal']);
    expect(d.sometimes).not.toContain('metal');
    expect(d.icon).toBe('📦');
    expect(d.category).toBe('متفرقات');
    expect(d.aliases).toEqual(['مروحة خوص']); // «مهفه» is the name itself once normalized
    expect(d.pending).toBe(false);
  });
});

describe('approving a suggestion', () => {
  it('a new thing joins the everyday things with its answers, and the content stays valid', () => {
    const p = pack();
    const next = tidyContent(applySuggestion(p, { kind: 'item', action: 'new', data: { name: 'مهفة', aliases: ['مروحة خوص'], icon: '🪔', category: 'أدوات', yes: ['metal', 'hot'], sometimes: ['heavy'] } }, 1));
    const added = next.items.find((i) => i.name === 'مهفة')!;
    expect(added.id).toMatch(/^ai_/);
    expect(added.section).toBeUndefined();
    expect(added.yes).toEqual(['metal', 'hot'].filter((a) => p.attributes.some((x) => x.id === a)));
    // Before the footballers, like a thing added from the panel.
    expect(next.items.findIndex((i) => i === added)).toBeLessThan(next.items.findIndex((i) => i.section === 'football'));
    expect(checkContent(next).errors).toEqual([]);
  });

  it('a new question gets its own property and answers on every thing', () => {
    const p = pack();
    const data: NewQuestionData = { text: 'هل له رائحة قوية؟', label: 'رائحة قوية', variants: ['ريحته قوية'], yes: ['onion', 'garlic', 'not_a_thing'], sometimes: ['cat'] };
    const next = tidyContent(applySuggestion(p, { kind: 'question', action: 'new', data }, 7));
    const q = next.questions.find((x) => x.text === 'هل له رائحة قوية؟')!;
    expect(q.attr).toMatch(/^ai_/);
    expect(next.attributes.find((a) => a.id === q.attr)?.label).toBe('رائحة قوية');
    for (const id of ['onion', 'garlic']) if (next.items.some((i) => i.id === id)) expect(next.items.find((i) => i.id === id)!.yes).toContain(q.attr);
    if (next.items.some((i) => i.id === 'cat')) expect(next.items.find((i) => i.id === 'cat')!.sometimes).toContain(q.attr);
    expect(next.items.filter((i) => i.section === 'football').every((i) => !i.yes.includes(q.attr))).toBe(true);
    expect(checkContent(next).errors).toEqual([]);
  });

  it('another name / wording is added once; a name of another thing is refused', () => {
    const p = pack();
    const n1 = applySuggestion(p, { kind: 'item', action: 'merge', data: { targetId: 'spoon', text: 'ملعقه صغيرونه' } });
    expect(n1.items.find((i) => i.id === 'spoon')!.aliases).toContain('ملعقه صغيرونه');
    const q = p.questions[0];
    const n2 = applySuggestion(p, { kind: 'question', action: 'merge', data: { targetId: q.id, text: 'فيه روح ولا لا' } });
    expect(n2.questions[0].variants).toContain('فيه روح ولا لا');
    const cat = p.items.find((i) => i.id === 'cat')!;
    expect(() => applySuggestion(p, { kind: 'item', action: 'merge', data: { targetId: 'spoon', text: cat.name } })).toThrow(ApplyError);
    expect(() => applySuggestion(p, { kind: 'item', action: 'new', data: { name: cat.name, aliases: [], icon: '🐱', category: 'حيوانات', yes: [], sometimes: [] } })).toThrow(ApplyError);
    expect(() => applySuggestion(p, { kind: 'item', action: 'merge', data: { targetId: 'deleted_meanwhile', text: 'x' } })).toThrow(ApplyError);
    expect(() => applySuggestion(p, { kind: 'item', action: 'new', data: { name: 'مهفة', aliases: [], icon: '', category: '', yes: [], sometimes: [], pending: true } })).toThrow(ApplyError);
  });
});

describe('collecting and reviewing in D1', () => {
  it('typed texts are counted by their normalized form; the review sorts, fills answers, then stops', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const db = fresh();
    const stats = new Stats(db);
    const now = 1000;
    await stats.logTerm('item', 'خاشوقه', 'hide', 'spoon', now);
    await stats.logTerm('item', 'خاشوقة', 'guess', null, now + 1);
    await stats.logTerm('item', 'مهفة', 'free', null, now + 2);
    await stats.logTerm('item', 'جدتي ام سعد', 'free', null, now + 3);
    await stats.logTerm('question', 'هل ريحته حلوة', 'free', null, now + 4);
    await stats.logUnmatched('هل له رائحه', undefined, now + 5);
    const store = new ReviewStore(db);
    expect(await store.termCounts()).toEqual({ item: 3, question: 2 });
    const top = await store.pendingTerms('item', 10);
    expect(top[0]).toMatchObject({ count: 2 }); // خاشوقه + خاشوقة: one row

    const p = pack();
    const fake = fakeAi({
      [SORT_TOOL]: (t) => (t.prompt.system.includes('You review THINGS')
        ? { groups: [
            { texts: [num(t, 'خاشوق')], decision: 'merge', target_id: 'spoon', clean: 'ملعوقة', reason: 'اسم دارج للملعقة' },
            { texts: [num(t, 'مهفة')], decision: 'new', target_id: '', clean: 'مهفة', reason: 'شيء شائع' },
            { texts: [num(t, 'جدتي')], decision: 'reject', target_id: '', clean: '', reason: 'اسم شخص' },
          ] }
        : { groups: [{ texts: [1, 2], decision: 'new', target_id: '', clean: 'هل يستخدمه رواد الفضاء؟', reason: 'سؤال جديد' }] }),
      [ITEMS_TOOL]: () => ({ things: [{ number: 1, name: 'مهفة', aliases: ['مروحة خوص'], icon: '🪔', category: 'أدوات', yes: ['metal'], sometimes: [] }] }),
      [QUESTION_TOOL]: () => ({ text: 'هل يستخدمه رواد الفضاء؟', label: 'من الصيدلية', variants: ['نلقاه بالصيدلية'], yes: ['onion'], sometimes: [] }),
    });
    const steps = [];
    for (let i = 0; i < 10; i++) {
      const r = await reviewStep(store, p, fake.ai, { now: 2000 + i });
      steps.push(r.did);
      if (r.done) break;
    }
    expect(steps).toEqual(['sort', 'sort', 'fill', 'fill', 'nothing']);
    expect(await store.termCounts()).toEqual({ item: 0, question: 0 });
    // The «not understood» list: the question was handled.
    expect(db.raw.prepare('SELECT status FROM unmatched_questions').get().status).toBe('added');

    const list = await store.list('pending');
    expect(list.map((s) => `${s.kind}/${s.action}`).sort()).toEqual(['item/merge', 'item/new', 'question/new']);
    const merge = list.find((s) => s.action === 'merge')!;
    expect(merge.data as MergeData).toMatchObject({ targetId: 'spoon', text: 'ملعوقة' });
    expect(merge.count).toBe(2);
    const thing = list.find((s) => s.kind === 'item' && s.action === 'new')!.data as NewItemData;
    expect(thing).toMatchObject({ name: 'مهفة', icon: '🪔', yes: ['metal'], pending: false });
    expect(thing.typed).toEqual(['مهفة']);
    expect((list.find((s) => s.kind === 'question')!.data as NewQuestionData).pending).toBe(false);
    // Personal text (a person's name) is not suggested anywhere.
    expect(JSON.stringify(list)).not.toContain('سعد');
  });

  it('old reviewed texts are swept; unreviewed ones are kept', async () => {
    const db = fresh();
    const stats = new Stats(db);
    const DAY = 24 * 3600 * 1000;
    await stats.logTerm('item', 'مهفة', 'free', null, 1);
    await stats.logTerm('item', 'مروحة خوص', 'free', null, 1);
    await new ReviewStore(db).markTerms('item', [{ norm: 'مهفه', rejected: false }]);
    await stats.sweep(100 * DAY);
    expect(db.raw.prepare('SELECT typed FROM player_terms').all().map((r: { typed: string }) => r.typed)).toEqual(['مروحة خوص']);
  });

  it('a suggestion the owner rejected is not suggested again; the same one again adds to its count', async () => {
    const db = fresh();
    const store = new ReviewStore(db);
    const data: MergeData = { targetId: 'spoon', text: 'خاشوقة', typed: ['خاشوقه'] };
    expect(await store.add('item', 'merge', 'players', data, 2, 1)).toBe('added');
    expect(await store.add('item', 'merge', 'players', { ...data, typed: ['خاشوقة'] }, 3, 2)).toBe('waiting');
    const [s] = await store.list('pending');
    expect(s.count).toBe(5);
    expect((s.data as MergeData).typed).toEqual(['خاشوقه', 'خاشوقة']);
    await store.decide(s.id, 'rejected', 3);
    expect(await store.add('item', 'merge', 'players', data, 1, 4)).toBe('decided');
    expect(await store.list('pending')).toEqual([]);
  });

  it('generating: new ideas only, then their answers are filled in', async () => {
    const db = fresh();
    const store = new ReviewStore(db);
    const p = pack();
    const fake = fakeAi({
      [GENERATE_TOOL]: () => ({ things: [{ name: 'دلة', reason: 'موجودة' }, { name: 'مهفة', reason: 'شائعة في البيوت' }, { name: 'مهفة', reason: 'مكرر' }], questions: [{ text: p.questions[0].text, reason: 'موجود' }, { text: 'هل يستخدم في رمضان؟', reason: 'يفرق بين الأشياء' }] }),
      [ITEMS_TOOL]: () => ({ things: [{ number: 1, name: 'مهفة', aliases: [], icon: '🪔', category: 'أدوات', yes: ['metal'], sometimes: [] }] }),
      [QUESTION_TOOL]: () => ({ text: 'هل يستخدم في رمضان؟', label: 'رمضان', variants: [], yes: ['dates'], sometimes: [] }),
    });
    const known = p.items.find((i) => i.name === 'دلة');
    const g = await reviewStep(store, p, fake.ai, { generate: true, now: 1 });
    expect(g.did).toBe('generate');
    const names = (await store.list('pending')).map((s) => (s.kind === 'item' ? (s.data as NewItemData).name : (s.data as NewQuestionData).text));
    expect(names.sort()).toEqual([...(known ? [] : ['دلة']), 'مهفة', 'هل يستخدم في رمضان؟'].sort());
    expect(fake.calls[0].prompt.user).toContain('Things per category');
    let r;
    do r = await reviewStep(store, p, fake.ai, { now: 2 }); while (!r.done);
    expect((await store.list('pending')).every((s) => !(s.data as NewItemData).pending)).toBe(true);
  });
});

describe('approving is cheap on a big pack', () => {
  const pack = (): ContentPack => JSON.parse(JSON.stringify(DEFAULT_CONTENT));

  it('only what changed is copied; the saved pack is left as it was', () => {
    const before = pack();
    const frozen = JSON.stringify(before);
    const spoon = before.items.find((i) => i.id === 'spoon')!;
    const merged = applySuggestion(before, { kind: 'item', action: 'merge', data: { targetId: 'spoon', text: 'ملعيقة التجربة' } as never });
    expect(JSON.stringify(before)).toBe(frozen);
    const newSpoon = merged.items.find((i) => i.id === 'spoon')!;
    expect(newSpoon).not.toBe(spoon);
    expect(newSpoon.aliases).toContain('ملعيقة التجربة');
    expect(merged.items.filter((i) => before.items.includes(i))).toHaveLength(before.items.length - 1);
  });

  it('a new question copies only the things it answers', () => {
    const before = pack();
    const next = applySuggestion(before, { kind: 'question', action: 'new', data: { text: 'هل يباع في الصيدلية؟', label: 'من الصيدلية', variants: [], yes: ['spoon'], sometimes: [] } as never });
    expect(next.items.filter((i) => !before.items.includes(i)).map((i) => i.id)).toEqual(['spoon']);
    expect(before.items.find((i) => i.id === 'spoon')!.yes).not.toContain(next.attributes.find((a) => a.label === 'من الصيدلية')!.id);
  });

  it('tidying keeps what was already tidy and tidies the rest', () => {
    const before = tidyContent(pack());
    const messy = { ...before, items: [...before.items, { ...before.items[0], id: 'x_new', name: '  شيء   جديد ', aliases: ['', 'آخر'] }] };
    const out = tidyContent(messy, before);
    expect(out.items.slice(0, before.items.length).every((i, n) => i === before.items[n])).toBe(true);
    expect(out.items.at(-1)).toMatchObject({ name: 'شيء جديد', aliases: ['آخر'] });
    expect(out).toEqual(tidyContent(messy));
  });
});
