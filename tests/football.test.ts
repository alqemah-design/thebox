import { afterEach, describe, expect, it, vi } from 'vitest';
import { ITEMS_BY_ID, enabledItems, enabledQuestions, refreshDatedAnswers, sectionPlayable, setContent, type ContentPack } from '../src/shared/content';
import { DEFAULT_CONTENT, withBuiltInSections } from '../src/shared/builtinContent';
import { checkContent, tidyContent } from '../src/shared/contentCheck';
import {
  CLUBS, NATIONS, ageOf, cleanFacts, deriveAnswers, footballContent, footballHint, playerGroup, type PlayerFacts,
} from '../src/shared/football';
import {
  GameError, addPlayer, askQuestion, createGame, drawCard, finishHiding, guess, hideItem, hintFor, resetToLobby, setMode, setSection, startGame,
} from '../src/shared/gameEngine';
import { ITEM_EXACT_SCORE, matchItems, matchQuestion } from '../src/shared/matcher';

const JUNE_2026 = new Date(Date.UTC(2026, 5, 15));
const messi: PlayerFacts = {
  born: 1987, nation: 'ar', pos: ['fw', 'wing'], foot: 'L', club: 'inter_miami', clubs: ['barcelona', 'psg', 'inter_miami'],
  awards: ['ballon_dor', 'world_cup', 'ucl'], wc: true,
};

describe('facts → answers', () => {
  it('works out every answer from a few facts', () => {
    const { yes, sometimes } = deriveAnswers(messi, JUNE_2026);
    for (const a of [
      'fb_active', 'fb_nat_ar', 'fb_cont_sa', 'fb_pos_fw', 'fb_left', 'fb_now_inter_miami', 'fb_lgnow_usa', 'fb_club_barcelona',
      'fb_club_psg', 'fb_club_inter_miami', 'fb_lg_esp', 'fb_lg_fra', 'fb_lg_usa', 'fb_europe', 'fb_abroad', 'fb_aw_ballon_dor',
      'fb_aw_world_cup', 'fb_aw_ucl', 'fb_wc', 'fb_age_o30',
    ]) expect(yes, a).toContain(a);
    expect(sometimes).toEqual(['fb_pos_wing']);
    for (const a of ['fb_retired', 'fb_now_barcelona', 'fb_lgnow_esp', 'fb_arab', 'fb_one_club', 'fb_many_clubs', 'fb_age_u25', 'fb_coach']) expect(yes, a).not.toContain(a);
  });

  it('answers «أحياناً» on an age bracket when only the year of birth says it might be either', () => {
    // Born 2001: 24 or 25 in 2026.
    const f: PlayerFacts = { born: 2001, nation: 'sa', pos: ['mid'], clubs: ['al_hilal'], club: 'al_hilal' };
    const { yes, sometimes } = deriveAnswers(f, JUNE_2026);
    expect(sometimes).toEqual(expect.arrayContaining(['fb_age_u25', 'fb_age_25_30']));
    expect(yes).not.toContain('fb_age_u25');
    // A year later the same player is 25 or 26: 25–30 for sure.
    expect(deriveAnswers(f, new Date(Date.UTC(2027, 5, 1))).yes).toContain('fb_age_25_30');
    // One club, at home: not abroad, and the Saudi league now.
    expect(yes).toEqual(expect.arrayContaining(['fb_one_club', 'fb_now_al_hilal', 'fb_lgnow_sau', 'fb_lg_sau', 'fb_arab', 'fb_gulf', 'fb_nat_sa']));
    expect(yes).not.toContain('fb_abroad');
    expect(yes).not.toContain('fb_europe');
  });

  it('a retired player has no current club or league', () => {
    const f: PlayerFacts = { born: 1972, nation: 'fr', pos: ['mid'], clubs: ['juventus', 'real_madrid'], club: 'real_madrid', retired: 2006, coach: true };
    const { yes } = deriveAnswers(f, JUNE_2026);
    expect(yes).toEqual(expect.arrayContaining(['fb_retired', 'fb_coach', 'fb_club_real_madrid', 'fb_lg_ita', 'fb_age_o40']));
    expect(yes.filter((a) => a.startsWith('fb_now_') || a.startsWith('fb_lgnow_'))).toEqual([]);
  });

  it('clubs outside the table still count their league, and the current club its league', () => {
    const f: PlayerFacts = { born: 1999, nation: 'sa', pos: ['def'], club: 'لانس', league: 'fra', clubs: ['al_ittihad', 'roma', 'لانس'], leagues: ['fra'] };
    const { yes } = deriveAnswers(f, JUNE_2026);
    expect(yes).toEqual(expect.arrayContaining(['fb_lgnow_fra', 'fb_lg_fra', 'fb_lg_ita', 'fb_lg_sau', 'fb_club_roma', 'fb_europe', 'fb_abroad']));
  });

  it('cleans facts from the admin panel or an AI answer', () => {
    expect(cleanFacts({ born: 1990, nation: 'XX', pos: ['fw'], clubs: [] })).toBeNull();
    expect(cleanFacts({ born: 1990, nation: 'br', pos: ['striker'], clubs: [] })).toBeNull();
    expect(cleanFacts({ born: 3000, nation: 'br', pos: ['fw'], clubs: [] })).toBeNull();
    const f = cleanFacts({ born: '1990', nation: 'BR', pos: ['fw', 'nope', 'fw'], club: 'santos', clubs: ['flamengo'], awards: ['world_cup', 'x'], wc: 'yes', foot: 'left', checked: '2026-11' }, JUNE_2026)!;
    expect(f).toEqual({ born: 1990, nation: 'br', pos: ['fw'], club: 'santos', clubs: ['flamengo', 'santos'], awards: ['world_cup'], checked: '2026-11' });
    // Retired: the current club is dropped.
    expect(cleanFacts({ born: 1970, nation: 'it', pos: ['gk'], club: 'juventus', clubs: ['juventus'], retired: 2008 })!.club).toBeUndefined();
  });

  it('gives a 💡 hint and the 60/30/10 group', () => {
    expect(footballHint(messi, () => 0, JUNE_2026)).toBe('قارته: أمريكا الجنوبية');
    expect(footballHint(messi, () => 0.5, JUNE_2026)).toBe('مركزه: مهاجم');
    expect(playerGroup(messi)).toBe('world');
    expect(playerGroup({ ...messi, nation: 'sa' })).toBe('saudi');
    expect(playerGroup({ ...messi, nation: 'eg' })).toBe('arab');
  });
});

describe('the built-in football section', () => {
  const { attributes, questions } = footballContent();

  it('has a question for every property, with valid ids and short labels', () => {
    expect(new Set(attributes.map((a) => a.id)).size).toBe(attributes.length);
    expect(new Set(questions.map((q) => q.attr))).toEqual(new Set(attributes.map((a) => a.id)));
    for (const a of attributes) expect(Array.from(a.label).length, a.label).toBeLessThanOrEqual(40);
    for (const q of questions) expect(q.id).toMatch(/^[a-z0-9_]{1,40}$/);
    // One per nation, two per club (ever, now) among the rest.
    expect(attributes.filter((a) => a.id.startsWith('fb_nat_'))).toHaveLength(Object.keys(NATIONS).length);
    expect(attributes.filter((a) => a.id.startsWith('fb_club_') || a.id.startsWith('fb_now_'))).toHaveLength(2 * Object.keys(CLUBS).length);
  });

  it('passes the content checks, and every built-in player is playable', () => {
    const report = checkContent(DEFAULT_CONTENT);
    expect(report.errors).toEqual([]);
    const players = enabledItems('football');
    expect(players.length).toBeGreaterThanOrEqual(150);
    expect(sectionPlayable('football')).toBe(true);
    for (const p of players) expect(cleanFacts(p.facts), p.name).not.toBeNull();
    // Each section keeps its own items and questions.
    expect(enabledItems('general').some((i) => i.section)).toBe(false);
    expect(enabledQuestions('football').every((q) => q.section === 'football')).toBe(true);
  });

  it('keeps players and their facts through the admin panel tidy-up', () => {
    const tidy = tidyContent(DEFAULT_CONTENT);
    const m = tidy.items.find((i) => i.id === 'fb_messi')!;
    expect(m.section).toBe('football');
    expect((m.facts as PlayerFacts | undefined)?.club).toBe('inter_miami');
    expect(m.icon).toBe('🇦🇷');
    expect(tidy.questions.find((q) => q.id === 'fq_nat_br')?.section).toBe('football');
  });

  it('adds the section to content saved before it existed, and leaves the owner\'s football alone', () => {
    const general = (x: { section?: string }) => !x.section;
    const old: ContentPack = { ...DEFAULT_CONTENT, attributes: DEFAULT_CONTENT.attributes.filter(general), items: DEFAULT_CONTENT.items.filter(general), questions: DEFAULT_CONTENT.questions.filter(general), version: 7 };
    const upgraded = withBuiltInSections(old);
    expect(upgraded.items.filter((i) => i.section === 'football').length).toBe(DEFAULT_CONTENT.items.filter((i) => i.section === 'football').length);
    expect(upgraded.version).toBe(7);
    // The owner's football list is theirs: a removed player stays removed.
    const own = { ...upgraded, items: upgraded.items.filter((i) => i.id !== 'fb_messi') };
    expect(withBuiltInSections(own).items.some((i) => i.id === 'fb_messi')).toBe(false);
  });

  it('keeps the football questions in step with the code, and the wordings the owner added', () => {
    const fq = (id: string) => DEFAULT_CONTENT.questions.find((q) => q.id === id)!;
    const saved: ContentPack = {
      ...DEFAULT_CONTENT,
      version: 9,
      // An old copy: no «هل توفي؟», and a wording added from the statistics tab.
      questions: DEFAULT_CONTENT.questions.filter((q) => q.id !== 'fq_dead').map((q) => (q.id === 'fq_left' ? { ...q, variants: [...q.variants, 'يشوت باليسار'] } : q)),
      attributes: DEFAULT_CONTENT.attributes.filter((a) => a.id !== 'fb_dead'),
    };
    const up = withBuiltInSections(saved);
    expect(up.questions.find((q) => q.id === 'fq_dead')).toEqual(fq('fq_dead'));
    expect(up.attributes.some((a) => a.id === 'fb_dead')).toBe(true);
    expect(up.questions.find((q) => q.id === 'fq_left')!.variants).toEqual([...fq('fq_left').variants, 'يشوت باليسار']);
    expect(up.questions.filter((q) => q.section === 'football')).toHaveLength(DEFAULT_CONTENT.questions.filter((q) => q.section === 'football').length);
  });

  it('gives built-in players the code\'s corrections until the owner checks them', () => {
    const torres = DEFAULT_CONTENT.items.find((i) => i.id === 'fb_torres')!;
    const pele = DEFAULT_CONTENT.items.find((i) => i.id === 'fb_pele')!;
    const saved: ContentPack = {
      ...DEFAULT_CONTENT,
      version: 9,
      items: DEFAULT_CONTENT.items.map((i) =>
        i.id === 'fb_pele' ? { ...i, facts: { ...i.facts!, died: undefined }, disabled: true } // an old copy, archived by the owner
          : i.id === 'fb_torres' ? { ...i, name: 'توريس', facts: { ...i.facts!, club: 'atletico', retired: undefined, checked: '2026-11' } } // edited by the owner
            : i),
    };
    const up = withBuiltInSections(saved);
    const upPele = up.items.find((i) => i.id === 'fb_pele')!;
    expect((upPele.facts as { died?: number }).died).toBe((pele.facts as { died?: number }).died);
    expect(upPele.disabled).toBe(true);
    const upTorres = up.items.find((i) => i.id === 'fb_torres')!;
    expect(upTorres.name).toBe('توريس');
    expect((upTorres.facts as PlayerFacts).club).toBe('atletico');
    expect((torres.facts as PlayerFacts).club).toBeUndefined();
  });

  it('works out the age again when content is loaded', () => {
    const pack = { ...DEFAULT_CONTENT, version: 3, items: DEFAULT_CONTENT.items.map((i) => (i.id === 'fb_yamal' ? { ...i, yes: [], sometimes: [] } : i)) };
    setContent(pack);
    expect(ITEMS_BY_ID.get('fb_yamal')!.yes).toContain('fb_age_u25');
    setContent(DEFAULT_CONTENT);
  });
});

describe('playing the football section', () => {
  const P = (id: string) => ({ id, name: id, avatar: '🙂' });
  const lobby = () => setSection(addPlayer(addPlayer(createGame('ABCD', P('a')), P('b')), P('c')), 'a', 'football');

  it('only the host picks the section, in the lobby, and it stays for the next round', () => {
    const s = addPlayer(createGame('X', P('a')), P('b'));
    expect(() => setSection(s, 'b', 'football')).toThrow(GameError);
    expect(() => setSection(s, 'a', 'movies' as never)).toThrow(GameError);
    const started = startGame(setSection(s, 'a', 'football'), 'a', 0);
    expect(() => setSection(started, 'a', 'general')).toThrow(GameError);
    expect(resetToLobby(started, 'a').section).toBe('football');
  });

  it('hides and guesses footballers only, and asks football questions only', () => {
    let s = startGame(lobby(), 'a', 0);
    expect(() => hideItem(s, 'a', 'spoon', 0)).toThrow(/لاعب غير معروف/);
    s = hideItem(hideItem(hideItem(s, 'a', 'fb_messi', 0), 'b', 'fb_salem', 0), 'c', 'fb_zidane', 0);
    expect(s.phase).toBe('asking');
    expect(() => askQuestion(s, 'a', 'q_metal', 0)).toThrow(GameError);
    s = askQuestion(s, 'a', 'fq_nat_sa', 0);
    expect(s.asked[0].answers).toEqual({ a: 'no', b: 'yes', c: 'no' });
    expect(() => guess(s, 'a', 'b', 'spoon', 0)).toThrow(GameError);
    s = guess(s, 'a', 'b', 'fb_salem', 0);
    expect(s.players[1].eliminated).toBe(true);
    // Fewer questions than turns: the round can't run longer than there are questions.
    expect(s.maxTurns).toBeLessThanOrEqual(enabledQuestions('football').length);
  });

  it('deals footballers to whoever ran out of time, and in the one-box challenge', () => {
    let s = finishHiding(startGame(lobby(), 'a', 0), 0, () => 0.5);
    expect(s.players.every((p) => ITEMS_BY_ID.get(p.itemId!)!.section === 'football')).toBe(true);
    s = startGame(setMode(lobby(), 'a', 'challenge'), 'a', 0, { rng: () => 0.3 });
    expect(ITEMS_BY_ID.get(s.mysteryItemId!)!.section).toBe('football');
  });

  it('💡 gives a football fact', () => {
    expect(hintFor(ITEMS_BY_ID.get('fb_messi')!, () => 0)).toBe('قارته: أمريكا الجنوبية');
  });

  it('power cards work in the football section too', () => {
    let s = startGame(lobby(), 'a', 0, { cards: ['lock'] });
    s = drawCard(hideItem(s, 'a', 'fb_messi', 0), 'a', 0);
    expect(s.players[0].card).toBe('lock');
  });
});

describe('questions typed the way football fans type them', () => {
  const Q = enabledQuestions('football');
  const cases: [string, string][] = [
    ['هل اللاعب برازيلي', 'fb_nat_br'], ['برازيلي؟', 'fb_nat_br'], ['هل هو من البرازيل', 'fb_nat_br'], ['هل هو سعودي', 'fb_nat_sa'],
    ['هل هو ارجنتيني', 'fb_nat_ar'], ['هل جنسيته فرنسية', 'fb_nat_fr'], ['هل هو مصري', 'fb_nat_eg'], ['هل هو مغربي', 'fb_nat_ma'], ['من انجلترا؟', 'fb_nat_en'],
    ['هل يلعب في برشلونه الان', 'fb_now_barcelona'], ['يلعب في برشلونة؟', 'fb_now_barcelona'], ['هل يلعب حاليا في الهلال', 'fb_now_al_hilal'], ['يلعب للنصر الحين', 'fb_now_al_nassr'],
    ['هل لعب لليفربول', 'fb_club_liverpool'], ['لعب في ليفربول؟', 'fb_club_liverpool'], ['هل لعب لريال مدريد', 'fb_club_real_madrid'], ['سبق ولعب للريال', 'fb_club_real_madrid'],
    ['هل لعب في الهلال', 'fb_club_al_hilal'], ['هل لعب للبارسا', 'fb_club_barcelona'], ['هل لعب مع السيتي', 'fb_club_man_city'], ['هل كان في يوفنتوس', 'fb_club_juventus'],
    ['هل لعب مع مانشستر يونايتد', 'fb_club_man_utd'], ['هل لعب للاهلي', 'fb_club_al_ahli'], ['هل لعب للاهلي المصري', 'fb_club_al_ahly_eg'],
    ['هل يلعب حاليا', 'fb_active'], ['لسه يلعب؟', 'fb_active'], ['هل هو لاعب معتزل', 'fb_retired'], ['اعتزل؟', 'fb_retired'],
    ['هل هو مهاجم', 'fb_pos_fw'], ['هل هو حارس', 'fb_pos_gk'], ['حارس مرمى؟', 'fb_pos_gk'], ['هل هو مدافع', 'fb_pos_def'], ['هل هو لاعب وسط', 'fb_pos_mid'], ['جناح؟', 'fb_pos_wing'],
    ['لاعب تحت ال 25', 'fb_age_u25'], ['هل عمره اقل من ٢٥', 'fb_age_u25'], ['بين 25 و 30', 'fb_age_25_30'], ['هل عمره اكبر من 30 سنه', 'fb_age_o30'], ['عمره فوق الثلاثين؟', 'fb_age_o30'],
    ['هل حصل على الكرة الذهبية', 'fb_aw_ballon_dor'], ['عنده كوره ذهبيه؟', 'fb_aw_ballon_dor'], ['هل حصل على كأس العالم للأندية', 'fb_aw_club_wc'], ['هل حصل على كاس العالم للمنتخبات', 'fb_aw_world_cup'],
    ['هل فاز بكأس العالم', 'fb_aw_world_cup'], ['هل حصل على التشامبيونز', 'fb_aw_ucl'], ['فاز بدوري ابطال اوروبا؟', 'fb_aw_ucl'], ['هل فاز بدوري ابطال اسيا', 'fb_aw_acl'],
    ['هل يلعب في الدوري الانجليزي', 'fb_lgnow_eng'], ['هل يلعب في الدوري الاسباني', 'fb_lgnow_esp'], ['يلعب في الدوري الالماني', 'fb_lgnow_ger'], ['هل يلعب في الدوري السعودي', 'fb_lgnow_sau'],
    ['يلعب في دوري روشن', 'fb_lgnow_sau'], ['هل يلعب في السعودية', 'fb_lgnow_sau'], ['هل لعب في الدوري الانجليزي', 'fb_lg_eng'], ['سبق ولعب في الدوري الإسباني', 'fb_lg_esp'],
    ['هل هو اعسر', 'fb_left'], ['يلعب بالرجل اليسرى؟', 'fb_left'], ['هل هو اوروبي', 'fb_cont_eu'], ['هل هو افريقي', 'fb_cont_af'], ['هل هو لاتيني', 'fb_cont_sa'], ['هل هو عربي', 'fb_arab'], ['خليجي؟', 'fb_gulf'],
    ['هل لعب في كاس العالم', 'fb_wc'], ['شارك في المونديال؟', 'fb_wc'], ['هل صار مدرب', 'fb_coach'], ['هل لعب في اوروبا', 'fb_europe'], ['هل احترف برا', 'fb_abroad'],
    ['هل لعب لنادي واحد فقط', 'fb_one_club'], ['هل فاز بالدوري', 'fb_aw_league'], ['هل فاز باليورو', 'fb_aw_euro'], ['هل فاز بكوبا امريكا', 'fb_aw_copa'], ['هل فاز بكاس اسيا', 'fb_aw_asian_cup'],
  ];
  for (const [typed, attr] of cases) {
    it(`«${typed}» → ${attr}`, () => {
      const r = matchQuestion(typed, Q);
      expect(r.understood).toBe(true);
      expect(r.candidates[0].value.attr).toBe(attr);
    });
  }
});

describe('player names typed the way fans write them', () => {
  const players = enabledItems('football');
  const cases: [string, string][] = [
    ['ميسي', 'fb_messi'], ['رونالدو', 'fb_cr7'], ['كريستيانو', 'fb_cr7'], ['رونالدو البرازيلي', 'fb_ronaldo_r9'], ['الظاهرة', 'fb_ronaldo_r9'], ['رونالدينيو', 'fb_ronaldinho'],
    ['مبابي', 'fb_mbappe'], ['امبابي', 'fb_mbappe'], ['بنزيما', 'fb_benzema'], ['زيدان', 'fb_zidane'], ['صلاح', 'fb_salah'], ['محمد صلاح', 'fb_salah'], ['هالاند', 'fb_haaland'],
    ['نيمار', 'fb_neymar'], ['سالم الدوسري', 'fb_salem'], ['سالم', 'fb_salem'], ['ناصر الدوسري', 'fb_nasser_dawsari'], ['ماجد عبدالله', 'fb_majed'], ['سامي الجابر', 'fb_sami_jaber'],
    ['الدعيع', 'fb_deayea'], ['ياسر القحطاني', 'fb_yasser_qahtani'], ['فراس البريكان', 'fb_buraikan'], ['محرز', 'fb_mahrez'], ['حكيمي', 'fb_hakimi'], ['بونو', 'fb_bono'],
    ['ابوتريكة', 'fb_aboutrika'], ['لامين يامال', 'fb_yamal'], ['بيدري', 'fb_pedri'], ['مودريتش', 'fb_modric'], ['ليفاندوفسكي', 'fb_lewandowski'], ['كين', 'fb_kane'],
    ['بيليه', 'fb_pele'], ['مارادونا', 'fb_maradona'], ['messi', 'fb_messi'], ['vinicius', 'fb_vinicius'], ['فينيسيوس', 'fb_vinicius'], ['بيلينغهام', 'fb_bellingham'],
  ];
  for (const [typed, id] of cases) {
    it(`«${typed}» → ${id}`, () => {
      const [best] = matchItems(typed, players);
      expect(best.value.id).toBe(id);
      expect(best.score).toBeGreaterThanOrEqual(ITEM_EXACT_SCORE);
    });
  }
});

describe('ages and the Workers clock', () => {
  afterEach(() => vi.useRealTimers());
  const torres = () => DEFAULT_CONTENT.items.find((i) => i.id === 'fb_torres')!.facts as PlayerFacts;

  it('never takes a stopped clock (1970) for today: a retired star is not «under 25»', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0); // what a Worker's clock reads while its code loads
    const { yes } = deriveAnswers(torres());
    expect(yes).toContain('fb_age_o30');
    expect(yes).toContain('fb_age_o40');
    expect(yes).not.toContain('fb_age_u25');
    expect(cleanFacts(torres())).not.toBeNull(); // born 1984 is not "in the future"
  });

  it('works the answers out again with the real date on the first request of a day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    setContent({ ...DEFAULT_CONTENT, version: 5 });
    const item = () => ITEMS_BY_ID.get('fb_yamal')!; // born 2007
    vi.setSystemTime(Date.UTC(2031, 5, 1)); // years later: 23 or 24
    refreshDatedAnswers();
    expect(item().yes).toContain('fb_age_u25');
    vi.setSystemTime(Date.UTC(2038, 5, 1)); // 30 or 31
    refreshDatedAnswers();
    expect(item().yes).not.toContain('fb_age_u25');
    expect(item().sometimes).toEqual(expect.arrayContaining(['fb_age_25_30', 'fb_age_o30']));
    vi.useRealTimers();
    setContent(DEFAULT_CONTENT);
  });

  it('knows the legends who died: «هل توفي؟», and the age they reached', () => {
    const now = new Date(Date.UTC(2026, 11, 1));
    const pele = DEFAULT_CONTENT.items.find((i) => i.id === 'fb_pele')!.facts as PlayerFacts;
    expect(pele.died).toBe(2022);
    expect(ageOf(pele, now)).toBe(82);
    const { yes } = deriveAnswers(pele, now);
    expect(yes).toEqual(expect.arrayContaining(['fb_dead', 'fb_retired', 'fb_age_o40']));
    expect(deriveAnswers(DEFAULT_CONTENT.items.find((i) => i.id === 'fb_messi')!.facts as PlayerFacts, now).yes).not.toContain('fb_dead');
    expect(matchQuestion('هل اللاعب متوفى', enabledQuestions('football')).candidates[0].value.id).toBe('fq_dead');
    expect(matchQuestion('مات؟', enabledQuestions('football')).candidates[0].value.id).toBe('fq_dead');
    // A death year makes the player retired; an impossible one is dropped.
    expect(cleanFacts({ born: 1940, nation: 'br', pos: ['fw'], clubs: ['santos'], died: 2022 }, now)).toMatchObject({ retired: 2022, died: 2022 });
    expect(cleanFacts({ born: 1990, nation: 'br', pos: ['fw'], clubs: [], died: 2050 }, now)!.died).toBeUndefined();
  });
});
