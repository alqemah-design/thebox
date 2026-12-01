// The football tab's AI helper, without the engine: what is asked, the shape of the answers, and
// turning an answer into a draft the owner reviews before it is saved.
//
// 1. suggest: the AI proposes names for one group (world / Saudi / Arab), minus the players
//    already in the game.
// 2. facts: for each name the owner picks, the AI fills the player's facts (nationality, clubs,
//    position, birth year, trophies…), using the ids of the game's tables.
// 3. the owner reviews the draft (PlayerSheet) and saves it like any player (upsertPlayer).
// Nothing the AI says is trusted: every answer goes through cleanFacts and the tables.
import { editDistance, letterDistance, normalizeArabic } from './arabicNormalize';
import type { ContentPack } from './content';
import {
  AWARDS, CLUBS, LEAGUES, NATIONS, POSITIONS, cleanFacts, playerGroup, today,
  type AwardId, type LeagueId, type PlayerFacts, type Pos,
} from './football';

export type PlayerGroup = 'world' | 'saudi' | 'arab';
/** Share of active players the owner aims for (world 60 %, Saudi 30 %, Arab 10 %). */
export const GROUP_TARGET: Record<PlayerGroup, number> = { world: 60, saudi: 30, arab: 10 };

const NATION_IDS = Object.keys(NATIONS);
const POS_IDS = Object.keys(POSITIONS) as Pos[];
const LEAGUE_IDS = Object.keys(LEAGUES) as LeagueId[];
const AWARD_IDS = Object.keys(AWARDS) as AwardId[];

/** Nationalities a group may have. */
export function nationsOf(group: PlayerGroup): string[] {
  return NATION_IDS.filter((id) => (group === 'saudi' ? id === 'sa' : group === 'arab' ? NATIONS[id].arab && id !== 'sa' : !NATIONS[id].arab));
}

/** The group furthest below its target share (where new players help most). */
export function neediestGroup(pack: ContentPack): PlayerGroup {
  const active = pack.items.filter((i) => i.section === 'football' && i.facts && !i.disabled);
  const count: Record<PlayerGroup, number> = { world: 0, saudi: 0, arab: 0 };
  for (const i of active) count[playerGroup(i.facts!)]++;
  const total = Math.max(1, active.length);
  return (Object.keys(GROUP_TARGET) as PlayerGroup[]).sort((a, b) => count[a] / total - GROUP_TARGET[a] / 100 - (count[b] / total - GROUP_TARGET[b] / 100))[0];
}

/* ---------------- What the AI must answer (JSON Schema) ---------------- */

// Strict schemas: every property required, no extra ones, no nulls (0 / "" stand for "none"),
// so the same schema works for Claude's strict tools and Workers AI's JSON mode.

export const SUGGEST_TOOL = 'suggest_players';
export function suggestSchema(group: PlayerGroup) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['players'],
    properties: {
      players: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'nation', 'position', 'active', 'why'],
          properties: {
            name: { type: 'string', description: 'The name Arabic-speaking fans use, in Arabic letters' },
            nation: { type: 'string', enum: nationsOf(group), description: 'Nationality id from the list' },
            position: { type: 'string', enum: POS_IDS },
            active: { type: 'boolean', description: 'Still playing professionally' },
            why: { type: 'string', description: 'A few Arabic words on why fans know them' },
          },
        },
      },
    },
  };
}

export const FACTS_TOOL = 'save_player';
export function factsSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['found', 'name', 'aliases', 'born', 'nation', 'positions', 'foot', 'retired_year', 'died_year', 'coach', 'current_club', 'current_league', 'clubs', 'awards', 'world_cup', 'confidence', 'notes'],
    properties: {
      found: { type: 'boolean', description: 'false when no professional footballer of this name is known' },
      name: { type: 'string', description: 'The name Arabic-speaking fans use, in Arabic letters, e.g. "ليونيل ميسي"' },
      aliases: { type: 'array', items: { type: 'string' }, description: 'Up to 6 other Arabic spellings, short forms and nicknames fans type' },
      born: { type: 'integer', description: 'Year of birth' },
      nation: { type: 'string', enum: NATION_IDS, description: 'National team (or nationality) id from the list' },
      positions: { type: 'array', items: { type: 'string', enum: POS_IDS }, description: 'Main position first, then others they also play' },
      foot: { type: 'string', enum: ['L', 'R', 'unknown'], description: 'Stronger foot' },
      retired_year: { type: 'integer', description: 'Year they stopped playing; 0 if still playing' },
      died_year: { type: 'integer', description: 'Year they died; 0 if alive' },
      coach: { type: 'boolean', description: 'Became a football coach or manager' },
      current_club: { type: 'string', description: 'Club id from the list, else the club name in Arabic; "" if retired or without a club' },
      current_league: { type: 'string', enum: [...LEAGUE_IDS, 'other', 'none'], description: 'League id of the current club; "none" if retired or without a club' },
      clubs: {
        type: 'array',
        description: 'Every senior club in the career, the current one included (club id from the list, else Arabic name)',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['club', 'league'],
          properties: {
            club: { type: 'string' },
            league: { type: 'string', enum: [...LEAGUE_IDS, 'other'] },
          },
        },
      },
      awards: { type: 'array', items: { type: 'string', enum: AWARD_IDS }, description: 'Trophies won, ids from the list' },
      world_cup: { type: 'boolean', description: 'Played in a FIFA World Cup finals tournament' },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      notes: { type: 'string', description: 'Short Arabic note on anything uncertain or recent (e.g. a transfer), or ""' },
    },
  };
}

/* ---------------- Prompts ---------------- */

const GROUP_TEXT: Record<PlayerGroup, string> = {
  world: 'international stars who are NOT Arab (Europe, South America, Africa, Asia, North America)',
  saudi: 'Saudi players (Saudi nationality): current Saudi Pro League and national team players, and Saudi legends',
  arab: 'Arab players from outside Saudi Arabia (Egypt, Morocco, Algeria, Tunisia, Iraq, Jordan, Qatar, UAE, Kuwait, Oman, Bahrain)',
};

const tableLines = {
  nations: (ids: string[]) => ids.map((id) => `${id}=${NATIONS[id].name}`).join(', '),
  clubs: () => Object.entries(CLUBS).map(([id, c]) => `${id}=${c.name}`).join(', '),
  leagues: () => LEAGUE_IDS.map((id) => `${id}=${LEAGUES[id].name}`).join(', '),
  awards: () => AWARD_IDS.map((id) => `${id}=${AWARDS[id].name}`).join(', '),
  positions: () => POS_IDS.map((id) => `${id}=${POSITIONS[id].name}`).join(', '),
};

const SYSTEM =
  'You help the owner of an Arabic family party game build its list of footballers. In the game one player hides a famous ' +
  'footballer (playing or retired) and the others find them with yes/no questions about nationality, clubs, leagues, position, ' +
  'age and trophies. Players must be well known to Arabic-speaking football fans in Saudi Arabia. Be factually careful: the ' +
  'owner reviews your answer, so say what you are unsure about instead of guessing.';

export interface Prompt { system: string; user: string }

export function suggestPrompt(o: { group: PlayerGroup; count: number; hint?: string; existing: string[] }): Prompt {
  return {
    system: SYSTEM,
    user: [
      `Suggest ${o.count} footballers: ${GROUP_TEXT[o.group]}.`,
      o.hint ? `The owner adds: «${o.hint}».` : 'Mix current stars and famous retired players, best known first.',
      `Nationality ids you may use: ${tableLines.nations(nationsOf(o.group))}.`,
      `Positions: ${tableLines.positions()}.`,
      `Already in the game, do not suggest them again: ${o.existing.join('، ') || '(none)'}.`,
      `Answer with ${SUGGEST_TOOL}: {"players":[{"name","nation","position","active","why"}]}, names in Arabic as fans write them.`,
    ].join('\n'),
  };
}

export function factsPrompt(o: { name: string; nation?: string; today: Date; search: boolean }): Prompt {
  const nation = o.nation && NATIONS[o.nation] ? ` (${NATIONS[o.nation].name})` : '';
  return {
    system: SYSTEM,
    user: [
      `Fill in the facts of the footballer «${o.name}»${nation}. Today is ${o.today.toISOString().slice(0, 10)}: the current club and retirement must be true today.`,
      o.search
        ? `Search the web to confirm the current club (after the latest transfer window), retirement and trophies, then call ${FACTS_TOOL} once.`
        : `Answer with ${FACTS_TOOL} as JSON. If your knowledge may be out of date for the current club, say so in "notes" and lower "confidence".`,
      `Nationality ids: ${tableLines.nations(NATION_IDS)}. If their national team is not in this list, set found=false and explain in "notes".`,
      `Club ids (use the id when the club is in this list, else the club name in Arabic): ${tableLines.clubs()}.`,
      `League ids: ${tableLines.leagues()}; "other" for any other league.`,
      `Award ids (only trophies they actually won): ${tableLines.awards()}. "league" = won a top-flight national league title.`,
      `Positions: ${tableLines.positions()}. wing = winger; full-backs are def.`,
    ].join('\n'),
  };
}

/* ---------------- Reading answers ---------------- */

/** JSON from a model's text: plain, inside ```json fences, or the first {...} in it. */
export function parseJsonLoose(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    return null;
  }
}

const cleanText = (s: unknown, max: number) => Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');

/** Every name (and alias) of a football player in the content, normalized → the player's name. */
export function footballNames(pack: ContentPack): Map<string, { id: string; name: string; disabled: boolean }> {
  const names = new Map<string, { id: string; name: string; disabled: boolean }>();
  for (const i of pack.items) {
    if (i.section !== 'football') continue;
    for (const n of [i.name, ...i.aliases]) names.set(normalizeArabic(n), { id: i.id, name: i.name, disabled: !!i.disabled });
  }
  return names;
}

/**
 * The player a name belongs to: the same name or alias (after normalizing), else a close spelling
 * of a whole name («إرلينغ هالاند» / «إيرلينغ هالاند»). Short names must match exactly.
 */
export function findPlayer(names: Map<string, { id: string; name: string; disabled: boolean }>, typed: string[]): { id: string; name: string; near: boolean } | null {
  const wanted = typed.map(normalizeArabic).filter(Boolean);
  for (const n of wanted) {
    const hit = names.get(n);
    if (hit) return { id: hit.id, name: hit.name, near: false };
  }
  for (const n of wanted) {
    if (n.length < 8) continue;
    for (const [known, hit] of names) {
      // Cheap bounds first: this runs for every suggestion against every name in the game.
      if (known.length < 8 || Math.abs(known.length - n.length) > 2 || letterDistance(known, n) > 2) continue;
      if (editDistance(known, n) <= 2) return { id: hit.id, name: hit.name, near: true };
    }
  }
  return null;
}

export interface Suggestion {
  name: string;
  nation: string;
  pos: Pos;
  active: boolean;
  why: string;
  /** A player in the game with a close name: maybe the same one (shown, not picked). */
  maybe?: string;
}

/**
 * The AI's suggestions, minus malformed ones, other groups, repeats and players already in the game
 * (a close spelling of one is kept but marked).
 */
export function cleanSuggestions(raw: unknown, pack: ContentPack, group: PlayerGroup, max: number): Suggestion[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { players?: unknown }).players) ? (raw as { players: unknown[] }).players : [];
  const known = footballNames(pack);
  const allowed = new Set(nationsOf(group));
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const r = p as Record<string, unknown>;
    const name = cleanText(r.name, 40);
    const nation = String(r.nation ?? '').toLowerCase();
    const n = normalizeArabic(name);
    if (!name || !allowed.has(nation) || seen.has(n)) continue;
    const hit = findPlayer(known, [name]);
    if (hit && !hit.near) continue;
    seen.add(n);
    out.push({
      name,
      nation,
      pos: POS_IDS.includes(r.position as Pos) ? (r.position as Pos) : 'fw',
      active: r.active !== false,
      why: cleanText(r.why, 80),
      ...(hit ? { maybe: hit.name } : {}),
    });
    if (out.length >= max) break;
  }
  return out;
}

/** A club written by the AI → a CLUBS id when it is one of ours (by id, name or nickname). */
export function resolveClub(text: string): string | null {
  const t = text.trim();
  if (CLUBS[t]) return t;
  const id = t.toLowerCase().replace(/[\s-]+/g, '_');
  if (CLUBS[id]) return id;
  const n = normalizeArabic(t.replace(/^نادي\s+/, ''));
  if (!n) return null;
  for (const [cid, c] of Object.entries(CLUBS)) {
    if ([c.name, ...(c.also ?? [])].some((x) => normalizeArabic(x) === n)) return cid;
  }
  return null;
}

export interface Draft {
  name: string;
  aliases: string[];
  facts: PlayerFacts;
}

export interface DraftResult {
  draft: Draft | null;
  /** Why there is no draft, or what the owner should look at. */
  warnings: string[];
  confidence: 'high' | 'medium' | 'low';
  notes: string;
}

/** The AI's facts → a draft for the owner to review (null with the reason when unusable). */
export function draftFromAi(raw: unknown, now = today()): DraftResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const confidence = (['high', 'medium', 'low'] as const).find((c) => c === r.confidence) ?? 'low';
  const notes = cleanText(r.notes, 300);
  const warnings: string[] = [];
  const fail = (why: string): DraftResult => ({ draft: null, warnings: [why], confidence, notes });
  if (r.found === false) return fail('لم يتعرّف الذكاء الاصطناعي على لاعب بهذا الاسم');
  const name = cleanText(r.name, 40);
  if (!name) return fail('لم يرجع اسم اللاعب');
  const nation = String(r.nation ?? '').toLowerCase();
  if (!NATIONS[nation]) return fail('جنسيته ليست في جدول الدول');

  const died = Math.floor(Number(r.died_year)) > 0 ? Math.floor(Number(r.died_year)) : undefined;
  const retired = Math.floor(Number(r.retired_year)) > 0 ? Math.floor(Number(r.retired_year)) : died;
  const clubs: string[] = [];
  const leagues = new Set<LeagueId>();
  const addClub = (text: unknown, league: unknown): string | undefined => {
    const t = cleanText(text, 40);
    if (!t) return undefined;
    const id = resolveClub(t);
    if (id) {
      if (!clubs.includes(id)) clubs.push(id);
      return id;
    }
    if (LEAGUE_IDS.includes(league as LeagueId)) leagues.add(league as LeagueId);
    if (clubs.includes(t)) return t;
    clubs.push(t);
    warnings.push(`«${t}» ليس في قائمة الأندية: أُضيف كاسم حر${LEAGUE_IDS.includes(league as LeagueId) ? ` (${LEAGUES[league as LeagueId].name})` : ''}`);
    return t;
  };
  for (const c of Array.isArray(r.clubs) ? r.clubs.slice(0, 30) : []) {
    if (c && typeof c === 'object') addClub((c as Record<string, unknown>).club, (c as Record<string, unknown>).league);
  }
  const club = retired ? undefined : addClub(r.current_club, r.current_league);
  const league = club && !CLUBS[club] && LEAGUE_IDS.includes(r.current_league as LeagueId) ? (r.current_league as LeagueId) : undefined;
  if (league) leagues.delete(league);

  const facts = cleanFacts(
    {
      born: r.born,
      nation,
      pos: Array.isArray(r.positions) ? r.positions : [],
      foot: r.foot,
      club,
      league,
      clubs,
      leagues: [...leagues],
      awards: Array.isArray(r.awards) ? r.awards : [],
      wc: r.world_cup === true,
      retired,
      died,
      coach: r.coach === true,
    },
    now,
  );
  if (!facts) return fail('معلومات ناقصة أو غير منطقية (سنة الميلاد أو المركز)');
  if (retired && !facts.retired) warnings.push('سنة الاعتزال غير منطقية: راجعها');
  if (!retired && !club) warnings.push('لا يوجد نادٍ حالي: تأكد هل اعتزل أو بلا نادٍ');
  if (confidence !== 'high') warnings.push(confidence === 'low' ? 'ثقة منخفضة: راجع كل المعلومات' : 'ثقة متوسطة: راجع النادي الحالي والبطولات');

  const n = normalizeArabic(name);
  const aliases = [...new Set((Array.isArray(r.aliases) ? r.aliases : []).map((a) => cleanText(a, 40)).filter((a) => a && normalizeArabic(a) !== n))].slice(0, 6);
  return { draft: { name, aliases, facts }, warnings, confidence, notes };
}

/** Workers AI answers in several shapes (by model): the text or object of the reply. */
export function aiOutputValue(out: unknown): unknown {
  if (typeof out === 'string') return parseJsonLoose(out);
  if (!out || typeof out !== 'object') return null;
  const o = out as Record<string, unknown>;
  // Older text models: { response: "…" } or { response: {…} } in JSON mode.
  if ('response' in o) return typeof o.response === 'string' ? parseJsonLoose(o.response) : o.response;
  // Chat completions: { choices: [{ message: { content } }] }.
  const choice = Array.isArray(o.choices) ? (o.choices[0] as { message?: { content?: unknown } } | undefined) : undefined;
  if (choice?.message) {
    const c = choice.message.content;
    return typeof c === 'string' ? parseJsonLoose(c) : c ?? null;
  }
  // Responses API: { output: [{ type: "message", content: [{ type: "output_text", text }] }] }.
  if (Array.isArray(o.output)) {
    for (const item of o.output as { type?: string; content?: { type?: string; text?: string }[] }[]) {
      const text = item?.type === 'message' ? item.content?.find((c) => c.type === 'output_text')?.text : undefined;
      if (text) return parseJsonLoose(text);
    }
  }
  return null;
}
