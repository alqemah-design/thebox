// Content made with an AI outside the panel: the instructions, the export, and reading an imported file
// into suggestions (nothing in the file is trusted, nothing goes into the game without approval).
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/shared/builtinContent';
import type { ContentPack } from '../src/shared/content';
import { checkContent, tidyContent } from '../src/shared/contentCheck';
import { IMPORT_FORMAT, ImportError, exportPack, importPrompt, importRef, parseImportText, readFactsImport, readImport, sectionImportPrompt } from '../src/shared/contentImport';
import { applySuggestion, generalAttributes, missingAnswers, snapshotOf, type EditData, type MergeData, type NewItemData, type NewQuestionData } from '../src/shared/contentReview';
import { ReviewStore } from '../src/worker/contentReview';
import { withMigrations } from './helpers/sqliteD1';

const pack = (): ContentPack => JSON.parse(JSON.stringify(DEFAULT_CONTENT));
const spoon = () => pack().items.find((i) => i.id === 'spoon')!;
const attrIds = () => generalAttributes(pack()).map((a) => a.id);

describe('reading the text an AI gives back', () => {
  it('plain JSON, a ```json block, or JSON with words around it', () => {
    expect(parseImportText('{"items":[]}')).toEqual({ items: [] });
    expect(parseImportText('تفضل:\n```json\n{"items": [1]}\n```\nبالتوفيق')).toEqual({ items: [1] });
    expect(parseImportText('هذا الملف: {"edits": []} انتهى')).toEqual({ edits: [] });
  });
  it('broken, empty or too big files are refused with a clear reason', () => {
    expect(() => parseImportText('{"items": [')).toThrow(ImportError);
    expect(() => parseImportText('لا يوجد شيء هنا')).toThrow(/JSON/);
    expect(() => parseImportText('x'.repeat(1_000_001))).toThrow(/أكبر/);
    expect(() => readImport({ hello: 1 }, pack())).toThrow(/لا يحتوي/);
    const a = attrIds()[0];
    const many = (n: number) => ({ items: Array.from({ length: n }, (_, i) => ({ name: `شيء تجريبي ${i}`, yes: [a] })) });
    expect(() => readImport(many(3001), pack())).toThrow(/3000/);
    expect(() => readImport(many(501), pack())).toThrow(/500 اقتراح/);
    expect(readImport(many(500), pack()).suggestions).toHaveLength(500);
  });
});

describe('an imported file becomes suggestions', () => {
  it('a new thing: unknown ids dropped, bad emoji and category replaced, names of other things refused', () => {
    const [a, b] = attrIds();
    const r = readImport({ items: [{ name: 'مكحلة', aliases: ['مكحله زجاج', 'ملعقة'], icon: 'xx', category: 'لا يوجد', yes: [a, 'made_up', a], sometimes: [a, b] }] }, pack());
    expect(r.suggestions).toHaveLength(1);
    const s = r.suggestions[0];
    expect([s.kind, s.action]).toEqual(['item', 'new']);
    const d = s.data as NewItemData;
    expect(d.yes).toEqual([a]);
    expect(d.sometimes).toEqual([b]);
    expect(d.icon).toBe('📦');
    expect(d.category).toBe('متفرقات');
    expect(d.aliases).toEqual(['مكحله زجاج']);
    expect(r.warnings.join('\n')).toMatch(/made_up/);
    expect(r.warnings.join('\n')).toMatch(/ملعقة/);
  });

  it('skipped with reasons: no name, no answers, repeated in the file, unchanged', () => {
    const s = spoon();
    const r = readImport({
      items: [
        { yes: [attrIds()[0]] },
        { name: 'مكحلة', yes: [] },
        { name: 'مبخرة نحاس', yes: [attrIds()[0]] },
        { name: 'مبخره نحاس', yes: [attrIds()[0]] },
        { name: s.name, yes: s.yes, sometimes: s.sometimes },
      ],
    }, pack());
    expect(r.suggestions.map((x) => (x.data as NewItemData).name)).toEqual(['مبخرة نحاس']);
    expect(r.skipped.map((x) => x.reason)).toEqual(['بلا اسم', 'بلا إجابات «نعم» (yes)', 'مكرر في الملف', 'موجود في اللعبة']);
  });

  it('a «new» thing already in the game gives only its new names, never other answers', () => {
    const s = spoon();
    const r = readImport({ items: [{ name: s.aliases[0] ?? s.name, yes: ['handheld'], sometimes: [], aliases: ['ملعقه شاي كبيرة'] }, { name: 'قطة', yes: ['handheld'] }] }, pack());
    expect(r.suggestions).toHaveLength(1);
    const e = r.suggestions[0].data as EditData;
    expect(r.suggestions[0].action).toBe('edit');
    expect(e.targetId).toBe('spoon');
    expect(e.yes).toEqual(s.yes);
    expect(e.sometimes).toEqual(s.sometimes);
    expect(e.aliases).toEqual(['ملعقه شاي كبيرة']);
    expect(r.skipped).toEqual([{ what: 'قطة', reason: 'موجود في اللعبة' }]);
    expect(r.warnings.join('\n')).toMatch(/التصحيح يكون في edits/);
  });

  it('edits by id: a missing thing is skipped, an answer that only moves to «sometimes» counts', () => {
    const s = spoon();
    const r = readImport({ edits: [{ id: 'no_such', yes: ['x'] }, { id: 'spoon', yes: s.yes.slice(1), sometimes: [...s.sometimes, s.yes[0]], reason: 'ليس دائماً' }] }, pack());
    expect(r.skipped).toEqual([{ what: 'no_such', reason: 'الشيء غير موجود في اللعبة' }]);
    const e = r.suggestions[0].data as EditData;
    expect(e.sometimes).toContain(s.yes[0]);
    expect(e.yes).not.toContain(s.yes[0]);
    expect(e.reason).toBe('ليس دائماً');
  });

  it('questions: a new one keeps known thing ids only; an existing one gives its new wordings as merges', () => {
    const q = pack().questions.find((x) => !x.section)!;
    const r = readImport({
      questions: [
        { text: 'هل يباع في محلات العطور؟', variants: ['نلقاه عند العطار'], yes: ['spoon', 'nothing_here'], sometimes: ['cat'] },
        { text: q.text, variants: ['صيغة جديدة تماماً للسؤال'] },
        { text: q.text },
        { text: 'هل له ذيل طويل جداً؟', yes: [] },
      ],
    }, pack());
    const [n, m] = r.suggestions;
    expect([n.action, (n.data as NewQuestionData).yes, (n.data as NewQuestionData).sometimes]).toEqual(['new', ['spoon'], ['cat']]);
    expect((n.data as NewQuestionData).label).toBeTruthy();
    expect([m.action, (m.data as MergeData).targetId, (m.data as MergeData).text]).toEqual(['merge', q.id, 'صيغة جديدة تماماً للسؤال']);
    expect(r.skipped.map((x) => x.reason)).toEqual(['مكرر في الملف', 'بلا أشياء إجابتها «نعم» (yes)']);
  });

  it('the export imported back changes nothing', () => {
    const file = exportPack(pack());
    expect(file.format).toBe(IMPORT_FORMAT);
    expect(file.items.length).toBeGreaterThan(100);
    expect(file.items.every((i) => !('section' in i))).toBe(true);
    const r = readImport(JSON.parse(JSON.stringify(file)), pack());
    expect(r.suggestions).toEqual([]);
    expect(r.skipped.every((x) => x.reason.startsWith('موجود') || x.reason.startsWith('السؤال موجود'))).toBe(true);
  });
});

describe('approving a correction', () => {
  it('replaces the answers, adds free names, and the content stays valid', () => {
    const s = spoon();
    const extra = attrIds().find((a) => !s.yes.includes(a) && !s.sometimes.includes(a))!;
    const data: EditData = { targetId: 'spoon', name: s.name, yes: [...s.yes, extra, 'made_up'], sometimes: [...s.sometimes, extra], aliases: ['ملعقه شاي كبيرة'] };
    const next = tidyContent(applySuggestion(pack(), { kind: 'item', action: 'edit', data }));
    const after = next.items.find((i) => i.id === 'spoon')!;
    expect(after.yes).toContain(extra);
    expect(after.yes).not.toContain('made_up');
    expect(after.sometimes).not.toContain(extra);
    expect(after.aliases).toContain('ملعقه شاي كبيرة');
    expect(checkContent(next).errors).toEqual([]);
  });
  it('a correction of a thing removed since is refused', () => {
    expect(() => applySuggestion(pack(), { kind: 'item', action: 'edit', data: { targetId: 'gone', name: 'x', yes: [], sometimes: [] } })).toThrow(/لم يعد موجوداً/);
  });
  it('the same correction twice waits once in the list', async () => {
    const store = new ReviewStore(withMigrations('0001_init.sql', '0002_content.sql', '0008_content_parts.sql', '0009_content_review.sql'));
    const data: EditData = { targetId: 'spoon', name: 'ملعقة', yes: ['a', 'b'], sometimes: [] };
    expect(await store.add('item', 'edit', 'imported', data, 0, 1)).toBe('added');
    expect(await store.add('item', 'edit', 'imported', { ...data, yes: ['b', 'a'] }, 0, 2)).toBe('waiting');
    expect(await store.add('item', 'edit', 'imported', { ...data, yes: ['a'] }, 0, 3)).toBe('added');
  });
});

describe('instructions for an AI chat', () => {
  it('each kind has the format, the property ids and what not to repeat', () => {
    const p = pack();
    const items = importPrompt('items', p);
    expect(items).toContain(IMPORT_FORMAT);
    expect(items).toContain(`${attrIds()[0]} |`);
    expect(items).toContain(spoon().name);
    const qs = importPrompt('questions', p);
    expect(qs).toContain('spoon | ');
    expect(qs).toContain(p.questions.find((q) => !q.section)!.text);
    expect(importPrompt('review', p)).toContain('"edits"');
    // The example in each prompt is valid JSON in the import format.
    for (const k of ['items', 'questions', 'review'] as const) expect(() => parseImportText(importPrompt(k, p).split('بالضبط:')[1])).not.toThrow();
  });
});

describe('repeats in one file', () => {
  it('an unchanged copy of a thing does not block a correction of it later in the file', () => {
    const s = spoon();
    const extra = attrIds().find((a) => !s.yes.includes(a) && !s.sometimes.includes(a))!;
    const r = readImport({ items: [{ name: s.name, yes: s.yes, sometimes: s.sometimes }], edits: [{ id: 'spoon', yes: [...s.yes, extra], sometimes: s.sometimes }, { id: 'spoon', yes: s.yes.slice(1), sometimes: s.sometimes }] }, pack());
    expect(r.suggestions.map((x) => x.action)).toEqual(['edit']);
    expect(r.skipped.map((x) => x.reason)).toEqual(['موجود في اللعبة', 'مكرر في الملف']);
  });
});

describe('new with new: what a suggestion could not know', () => {
  // A new question approved after a new thing was written (and the reverse).
  const withQuestion = () => tidyContent(applySuggestion(pack(), { kind: 'question', action: 'new', data: { text: 'هل يستخدم في الألعاب؟', label: 'للألعاب', variants: [], yes: ['spoon'], sometimes: [] } }, 5));
  const newAttr = (p: ContentPack) => p.questions.find((q) => q.text === 'هل يستخدم في الألعاب؟')!.attr;
  const dice = (): NewItemData => ({ name: 'حجر نرد', aliases: [], icon: '🎲', category: 'متفرقات', yes: ['handheld'], sometimes: [] });

  it('a thing written before a new question must get its answer from the owner', () => {
    const before = snapshotOf(pack());
    const p = withQuestion();
    const s = { kind: 'item' as const, action: 'new' as const, data: dice() };
    expect(missingAnswers(p, s, before)).toEqual([newAttr(p)]);
    expect(() => applySuggestion(p, s, 1, { known: before })).toThrow(/أجب أولاً/);
    const next = applySuggestion(p, s, 1, { known: before, answers: { [newAttr(p)]: 'yes' } });
    expect(next.items.find((i) => i.name === 'حجر نرد')!.yes).toContain(newAttr(p));
    // Written after the question: nothing missing.
    expect(missingAnswers(p, s, snapshotOf(p))).toEqual([]);
    // No snapshot (older suggestions): no check, as before.
    expect(missingAnswers(p, s, null)).toEqual([]);
  });

  it('a question written before a new thing must get that thing\'s answer from the owner', () => {
    const before = snapshotOf(pack());
    const p = applySuggestion(pack(), { kind: 'item', action: 'new', data: dice() }, 3);
    const diceId = p.items.find((i) => i.name === 'حجر نرد')!.id;
    const s = { kind: 'question' as const, action: 'new' as const, data: { text: 'هل يستخدم في الألعاب؟', label: 'للألعاب', variants: [], yes: ['spoon'], sometimes: [] } as NewQuestionData };
    expect(missingAnswers(p, s, before)).toEqual([diceId]);
    const next = applySuggestion(p, s, 9, { known: before, answers: { [diceId]: 'sometimes' } });
    const attr = newAttr(next);
    expect(next.items.find((i) => i.id === diceId)!.sometimes).toContain(attr);
    expect(next.items.find((i) => i.id === 'spoon')!.yes).toContain(attr);
  });

  it('a correction written before a new question keeps that question\'s answer', () => {
    const before = snapshotOf(pack());
    const p = withQuestion();
    const s = spoon();
    const next = applySuggestion(p, { kind: 'item', action: 'edit', data: { targetId: 'spoon', name: s.name, yes: s.yes.slice(1), sometimes: s.sometimes } }, 1, { known: before });
    const after = next.items.find((i) => i.id === 'spoon')!;
    expect(after.yes).toContain(newAttr(p)); // kept, though the correction did not list it
    expect(after.yes).not.toContain(s.yes[0]); // the correction itself applied
  });

  it('the file carries the snapshot number from the instructions', () => {
    expect(importPrompt('items', pack(), 42)).toContain('"ref": 42');
    expect(exportPack(pack(), new Date(), 7).ref).toBe(7);
    expect(importRef(parseImportText('```json\n{"ref": 42, "items": []}\n```'))).toBe(42);
    expect(importRef({ ref: 'x' })).toBeNull();
    const r = readImport({ ref: 42, items: [dice()] }, pack(), 42);
    expect((r.suggestions[0].data as NewItemData).ref).toBe(42);
  });

  it('snapshots: one per change of content, old ones dropped', async () => {
    const store = new ReviewStore(withMigrations('0001_init.sql', '0002_content.sql', '0008_content_parts.sql', '0009_content_review.sql', '0010_content_snapshots.sql'));
    const a = await store.snapshot(pack(), 1);
    expect(await store.snapshot(pack(), 2)).toBe(a);
    const b = await store.snapshot(withQuestion(), 3);
    expect(b).toBeGreaterThan(a);
    expect((await store.snapshotById(a))!.attrs).toEqual(snapshotOf(pack()).attrs);
    expect(await store.snapshotById(999)).toBeNull();
    expect(await store.snapshotById('nope')).toBeNull();
  });
});

describe('importing footballers and artists', () => {
  const pack = (): ContentPack => JSON.parse(JSON.stringify(DEFAULT_CONTENT));

  it('the instructions list the section codes and the names already in the game', () => {
    const p = pack();
    const fb = sectionImportPrompt('football', p);
    expect(fb).toContain('al_hilal | الهلال');
    expect(fb).toContain('"section": "football"');
    expect(fb).toContain(p.items.find((i) => i.section === 'football')!.name);
    const art = sectionImportPrompt('artists', p);
    expect(art).toContain('singer | مطرب');
    expect(art).toContain(p.items.find((i) => i.section === 'artists')!.name);
  });

  it('reads names and facts, works out the answers, and skips what cannot be used', () => {
    const p = pack();
    const known = p.items.find((i) => i.section === 'artists')!;
    const { suggestions, skipped, warnings } = readFactsImport({
      section: 'artists',
      items: [
        { name: 'فنانة مستوردة', aliases: ['مطربة مستوردة', known.name], born: 1985, gender: 'f', country: 'kw', roles: ['singer', 'actor'], start: 2005 },
        { name: 'فنان بمعلومات داخلية', facts: { born: 1950, died: 2010, gender: 'm', country: 'eg', roles: ['actor'] } },
        { name: 'فنانة مستوردة', born: 1985, gender: 'f', country: 'kw', roles: ['singer'] },
        { name: known.name, born: 1960, gender: 'm', country: 'sa', roles: ['singer'] },
        { name: 'بلا دولة', born: 1960, gender: 'm', roles: ['singer'] },
      ],
    }, p, 'artists');
    expect(suggestions.map((s) => (s.data as NewItemData).name)).toEqual(['فنانة مستوردة', 'فنان بمعلومات داخلية']);
    const d = suggestions[0].data as NewItemData;
    expect(d.section).toBe('artists');
    expect(d.aliases).toEqual(['مطربة مستوردة']);
    expect(d.yes).toContain('ar_female');
    expect(d.icon).toBe('🇰🇼');
    expect(skipped.map((x) => x.reason)).toEqual([expect.stringContaining('مكرر'), expect.stringContaining('موجود'), expect.stringContaining('الدولة')]);
    expect(warnings[0]).toContain(known.name);
  });

  it('an approved footballer goes to the section, not checked yet', () => {
    const p = pack();
    const { suggestions } = readFactsImport({ items: [{ name: 'لاعب مستورد', born: 1995, nation: 'sa', pos: ['fw'], club: 'al_hilal', clubs: ['al_hilal'], checked: '2026-01' }] }, p, 'football');
    expect(missingAnswers(p, { ...suggestions[0] }, snapshotOf(p))).toEqual([]);
    const next = tidyContent(applySuggestion(p, suggestions[0]));
    const item = next.items.find((i) => i.name === 'لاعب مستورد')!;
    expect(item.section).toBe('football');
    expect((item.facts as { checked?: string }).checked).toBeUndefined();
    expect(item.yes).toEqual(expect.arrayContaining((suggestions[0].data as NewItemData).yes));
    expect(checkContent(next).errors).toEqual([]);
    expect(() => applySuggestion(next, suggestions[0])).toThrow(/مستخدم/);
  });

  it('an approved artist goes to the artists section', () => {
    const p = pack();
    const { suggestions } = readFactsImport({ items: [{ name: 'فنان مستورد', born: 1970, gender: 'm', country: 'sa', roles: ['singer'] }] }, p, 'artists');
    const next = applySuggestion(p, suggestions[0]);
    expect(next.items.find((i) => i.name === 'فنان مستورد')?.section).toBe('artists');
  });

  it('a file with nothing in it is refused', () => {
    expect(() => readFactsImport({ items: [] }, pack(), 'football')).toThrow(ImportError);
  });
});
