import { afterEach, describe, expect, it } from 'vitest';
import { AVATARS } from '../src/shared/sanitize';
import { ITEMS, ITEMS_BY_ID, QUESTIONS, contentVersion, currentContent, enabledItems, setContent } from '../src/shared/content';
import { DEFAULT_CONTENT } from '../src/shared/builtinContent';
import { checkContent, tidyContent } from '../src/shared/contentCheck';
import * as engine from '../src/shared/gameEngine';
import { matchItems } from '../src/shared/matcher';

afterEach(() => {
  setContent(DEFAULT_CONTENT);
  engine.setTimings({ hideMs: engine.HIDE_MS, askMs: engine.ASK_MS, guessMs: engine.GUESS_MS, offlineMs: engine.OFFLINE_TURN_MS });
});

const pack = () => currentContent();

describe('editable content', () => {
  it('the built-in content passes the checks', () => {
    expect(checkContent(tidyContent(DEFAULT_CONTENT)).errors).toEqual([]);
  });
  it('setContent swaps content in place for every module', () => {
    const p = pack();
    p.version = 7;
    p.items.push({ id: 'oud', name: 'عود', aliases: ['عود موسيقى'], icon: '🎸', category: 'متفرقات', yes: ['man_made', 'sound', 'wood'], sometimes: [] });
    p.avatars = ['🐫', '🦅', '🐎', '🐆'];
    setContent(p);
    expect(contentVersion()).toBe(7);
    expect(ITEMS_BY_ID.get('oud')?.icon).toBe('🎸');
    expect(matchItems('عود', ITEMS)[0].value.id).toBe('oud');
    expect(AVATARS).toEqual(['🐫', '🦅', '🐎', '🐆']);
  });
  it('archived items are not offered or dealt, but games already using them still work', () => {
    const p = pack();
    for (const i of p.items) if (i.id !== 'cat' && i.id !== 'dog' && !['car', 'spoon', 'pen', 'key', 'bed'].includes(i.id)) i.disabled = true;
    p.items.find((i) => i.id === 'cat')!.disabled = true;
    setContent(p);
    expect(enabledItems().some((i) => i.id === 'cat')).toBe(false);
    let s = engine.addPlayer(engine.addPlayer(engine.createGame('X', { id: 'a', name: 'a', avatar: '🦁' }), { id: 'b', name: 'b', avatar: '🦁' }), { id: 'c', name: 'c', avatar: '🦁' });
    s = engine.startGame(s, 'a', 0);
    expect(() => engine.hideItem(s, 'a', 'cat', 0)).toThrow(engine.GameError);
    s = engine.finishHiding(s, 0, () => 0);
    expect(s.players.every((p) => !ITEMS_BY_ID.get(p.itemId!)!.disabled)).toBe(true);
  });
  it('archived questions cannot be asked', () => {
    const p = pack();
    p.questions.find((q) => q.id === 'q_metal')!.disabled = true;
    setContent(p);
    let s = engine.addPlayer(engine.addPlayer(engine.createGame('X', { id: 'a', name: 'a', avatar: '🦁' }), { id: 'b', name: 'b', avatar: '🦁' }), { id: 'c', name: 'c', avatar: '🦁' });
    s = engine.startGame(s, 'a', 0);
    for (const [id, item] of [['a', 'cat'], ['b', 'car'], ['c', 'spoon']]) s = engine.hideItem(s, id, item, 0);
    expect(() => engine.askQuestion(s, 'a', 'q_metal', 0)).toThrow(engine.GameError);
    expect(s.maxTurns).toBeLessThanOrEqual(QUESTIONS.length - 1);
  });
  it('catches mistakes that would break the game', () => {
    const p = pack();
    p.items[0].yes.push('no_such_attr');
    p.items[1].aliases.push(p.items[2].name); // ambiguous name
    p.questions[0].attr = 'missing';
    p.avatars = ['🦁'];
    const r = checkContent(p);
    expect(r.errors.join('\n')).toMatch(/صفة غير موجودة: no_such_attr/);
    expect(r.errors.join('\n')).toMatch(/مستخدم في/);
    expect(r.errors.join('\n')).toMatch(/يشير لصفة غير موجودة/);
    expect(r.errors.join('\n')).toMatch(/أيقونات لاعبين/);
  });
  it('two items with exactly the same name are refused', () => {
    const p = pack();
    p.items.push({ ...p.items[0], id: 'copy', aliases: [] });
    expect(checkContent(p).errors.join()).toMatch(/مستخدم في/);
  });
  it('warns (without blocking) when two items cannot be told apart', () => {
    const p = pack();
    const twin = { ...p.items[0], id: 'twin', name: 'توأم', aliases: [] };
    p.items.push(twin);
    const r = checkContent(p);
    expect(r.errors).toEqual([]);
    expect(r.warnings.join()).toMatch(/توأم/);
  });
  it('tidies stored texts', () => {
    const p = pack();
    p.items[0].aliases = ['  a  ', '', 'a', 'b'];
    expect(tidyContent(p).items[0].aliases).toEqual(['a', 'b']);
  });
});

describe('editable timers', () => {
  it('the hiding, asking and offline timers follow the settings', () => {
    engine.setTimings({ hideMs: 30_000, askMs: 20_000, offlineMs: 5_000 });
    let s = engine.addPlayer(engine.createGame('X', { id: 'a', name: 'a', avatar: '🦁' }), { id: 'b', name: 'b', avatar: '🦁' });
    s = engine.startGame(s, 'a', 1000);
    expect(s.deadline).toBe(31_000);
    s = engine.hideItem(engine.hideItem(s, 'a', 'cat', 2000), 'b', 'car', 2000);
    expect(s.deadline).toBe(22_000);
    s = engine.setConnected(s, 'a', false, 3000);
    expect(s.deadline).toBe(8000);
  });
});

describe('merging corrections of the built-in answers into saved content', () => {
  it('updates built-in answers, keeps names, own items and answers to own questions', async () => {
    const { DEFAULT_CONTENT, CONTENT_REVISION, mergeBuiltInFixes } = await import('../src/shared/builtinContent');
    const pack = JSON.parse(JSON.stringify(DEFAULT_CONTENT));
    delete pack.baseRevision;
    const brush = pack.items.find((i: { id: string }) => i.id === 'toothbrush');
    brush.name = 'فرشاتي';
    brush.yes = brush.yes.filter((a: string) => a !== 'home').concat('my_attr');
    pack.items.push({ id: 'mine', name: 'شيئي', aliases: [], icon: '🧸', category: 'x', yes: ['home'], sometimes: [] });
    const { pack: merged, changed } = mergeBuiltInFixes(pack);
    const m = merged.items.find((i: { id: string }) => i.id === 'toothbrush')!;
    expect(changed).toEqual(['فرشاتي']);
    expect(m.name).toBe('فرشاتي');
    expect(m.yes).toContain('home');
    expect(m.yes).toContain('my_attr');
    expect(merged.items.find((i: { id: string }) => i.id === 'mine')!.yes).toEqual(['home']);
    expect(merged.baseRevision).toBe(CONTENT_REVISION);
  });
  it('adds new built-in questions, retires moved wordings, keeps the owner\'s text', async () => {
    const { DEFAULT_CONTENT, mergeBuiltInFixes } = await import('../src/shared/builtinContent');
    const pack = JSON.parse(JSON.stringify(DEFAULT_CONTENT));
    delete pack.baseRevision;
    pack.questions = pack.questions.filter((q: { attr: string }) => q.attr !== 'wings');
    pack.attributes = pack.attributes.filter((a: { id: string }) => a.id !== 'wings');
    const flies = pack.questions.find((q: { id: string }) => q.id === 'q_flies');
    flies.variants.push('له جناح', 'يحلق عاليا');
    const kids = pack.questions.find((q: { id: string }) => q.id === 'q_kids');
    kids.text = 'هل هو للأطفال؟';
    const { pack: merged, addedQuestions } = mergeBuiltInFixes(pack);
    expect(addedQuestions).toBe(1);
    expect(merged.attributes.some((a) => a.id === 'wings')).toBe(true);
    const mf = merged.questions.find((q) => q.id === 'q_flies')!;
    expect(mf.variants).not.toContain('له جناح');
    expect(mf.variants).toContain('يحلق عاليا');
    expect(merged.questions.find((q) => q.id === 'q_kids')!.text).toBe('هل هو خاص بالأطفال؟');
  });

  it('adds new built-in items, frees moved names, and skips items whose names the owner uses', async () => {
    const { DEFAULT_CONTENT, mergeBuiltInFixes } = await import('../src/shared/builtinContent');
    const pack = JSON.parse(JSON.stringify(DEFAULT_CONTENT));
    delete pack.baseRevision;
    pack.items = pack.items.filter((i: { id: string }) => !['goat', 'finjan', 'kabsa'].includes(i.id));
    pack.items.find((i: { id: string }) => i.id === 'cup').aliases.push('فنجان');
    pack.items.push({ id: 'my_goat', name: 'ماعز', aliases: [], icon: '🐐', category: 'x', yes: ['animal'], sometimes: [] });
    const { pack: merged, addedItems, skippedItems } = mergeBuiltInFixes(pack);
    expect(addedItems).toBe(2);
    expect(skippedItems).toEqual(['ماعز']);
    expect(merged.items.some((i) => i.id === 'finjan')).toBe(true);
    expect(merged.items.find((i) => i.id === 'cup')!.aliases).not.toContain('فنجان');
    expect(merged.items.some((i) => i.id === 'goat')).toBe(false);
  });

  it('the spoon no longer answers to «مغرفة» in saved content', async () => {
    const { DEFAULT_CONTENT, mergeBuiltInFixes } = await import('../src/shared/builtinContent');
    const pack = JSON.parse(JSON.stringify(DEFAULT_CONTENT));
    pack.items.find((i: { id: string }) => i.id === 'spoon').aliases.push('مغرفة', 'مغرفه', 'ملعقتي');
    const spoon = mergeBuiltInFixes(pack).pack.items.find((i) => i.id === 'spoon')!;
    expect(spoon.aliases).not.toContain('مغرفة');
    expect(spoon.aliases).not.toContain('مغرفه');
    expect(spoon.aliases).toContain('ملعقتي');
  });

  it('built-in bathroom items are inside the house', async () => {
    const { DEFAULT_CONTENT } = await import('../src/shared/builtinContent');
    for (const id of ['toothbrush', 'toothpaste', 'soap', 'towel', 'shampoo', 'nail_clipper']) {
      expect(DEFAULT_CONTENT.items.find((i) => i.id === id)!.yes, id).toContain('home');
    }
  });
});
