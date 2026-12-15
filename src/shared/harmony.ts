// «صناديق التناغم»: every player fills the same boxes (one category each: a meal, a player, a city…),
// then the boxes open one at a time and the game shows who thought alike. This file holds what the
// phones and the server share: the categories, how two answers are judged the same, and the scores.
import { normalizeArabic } from './arabicNormalize';
import { ITEMS, contentVersion } from './content';
import type { Harmony } from './types';

/** Boxes in a round: the host picks one of these (10 by default). */
export const HARMONY_COUNTS = [5, 7, 10] as const;
export const HARMONY_DEFAULT_COUNT = 10;
/** Longest answer, and longest category (the host may write their own). */
export const HARMONY_TEXT_MAX = 40;
export const HARMONY_CATEGORY_MAX = 24;
/** The owner's list of categories: at least enough for one round, and not endless. */
export const HARMONY_POOL_MIN = 10;
export const HARMONY_POOL_MAX = 200;

/** The categories drawn from until the owner writes their own list in the admin panel. */
export const HARMONY_CATEGORIES: string[] = [
  'وجبة', 'لاعب كرة', 'مدينة', 'مسلسل', 'سيارة', 'لون', 'فريق', 'ماركة', 'فاكهة', 'حيوان',
  'دولة', 'مطرب', 'ممثل', 'تطبيق جوال', 'لعبة فيديو', 'مشروب', 'حلى', 'رياضة', 'مهنة', 'اسم ولد',
  'اسم بنت', 'فيلم', 'كرتون', 'مطعم', 'عاصمة', 'أكلة شعبية', 'عطر', 'نوع جوال', 'خضار', 'طائر',
  'شيء في المطبخ', 'شيء في الحقيبة', 'هدية', 'مكان للسفر', 'شيء في البحر', 'شيء أحمر', 'شيء يطير',
  'آلة موسيقية', 'وجبة فطور', 'شيء في الثلاجة', 'سناك', 'مكسرات', 'نوع قهوة', 'مول أو سوق', 'برنامج تلفزيوني',
  'قطعة ملابس', 'شيء في المدرسة', 'لعبة شعبية', 'مكان في البيت', 'مناسبة', 'شيء بارد', 'شيء حار',
  'حيوان مفترس', 'شخصية كرتونية', 'دورة رياضية', 'شيء ذهبي', 'موسم أو فصل', 'شيء دائري', 'أداة', 'وسيلة نقل',
];

/** Words in front of an answer that do not change what it is («نادي الهلال» = «الهلال»). */
const LEADING = new Set(
  ['نادي', 'فريق', 'مطعم', 'مسلسل', 'فيلم', 'لون', 'مدينه', 'دوله', 'سياره', 'شركه', 'ماركه', 'براند', 'تطبيق', 'لعبه', 'اكله', 'وجبه', 'مشروب', 'حيوان', 'فاكهه', 'برنامج', 'كرتون'],
);

/**
 * An answer reduced to what matters for matching: the same letters whatever the hamza, ة/ه, «ال»,
 * spaces, punctuation or emoji («الهلال 💙» = «هلال» = «نادي الهلال»).
 */
export function harmonyNorm(text: string): string {
  const words = normalizeArabic(text)
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(' ')
    .filter(Boolean)
    .map((w) => w.replace(/^(ال|لل)(?=..)/, ''));
  while (words.length > 1 && LEADING.has(words[0])) words.shift();
  return words.join('');
}

/** The game's things, footballers, artists, cities… by every name they have (to join «ميسي» and «ليونيل ميسي»). */
let aliasIndex: { version: number; size: number; map: Map<string, string> } | null = null;
function aliases(): Map<string, string> {
  if (aliasIndex && aliasIndex.version === contentVersion() && aliasIndex.size === ITEMS.length) return aliasIndex.map;
  const map = new Map<string, string>();
  for (const item of ITEMS) {
    if (item.disabled) continue;
    for (const name of [item.name, ...item.aliases]) {
      const n = harmonyNorm(name);
      // A name two things share says nothing about which one was meant.
      if (n.length >= 2) map.set(n, map.has(n) && map.get(n) !== item.id ? '' : item.id);
    }
  }
  aliasIndex = { version: contentVersion(), size: ITEMS.length, map };
  return map;
}

/** Two answers with the same key count as the same answer. '' = nothing written. */
export function harmonyKey(text: string): string {
  const n = harmonyNorm(text);
  if (!n) return '';
  const id = aliases().get(n);
  return id ? `i:${id}` : `t:${n}`;
}

/** Players who wrote the same thing in one box, biggest group first (people who wrote nothing are left out). */
export function harmonyGroups(keys: Record<string, string> | undefined): string[][] {
  const by = new Map<string, string[]>();
  for (const [id, key] of Object.entries(keys ?? {})) {
    if (!key) continue;
    by.set(key, [...(by.get(key) ?? []), id]);
  }
  return [...by.values()].sort((a, b) => b.length - a.length);
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export interface HarmonyScores {
  /** A point for every other player who wrote the same thing, in every box. */
  points: Record<string, number>;
  /** Boxes in which two players wrote the same thing (pairKey). */
  pairs: Record<string, number>;
}

/** Scores from the boxes opened so far (`upTo` boxes; all of them by default). */
export function harmonyScores(h: Pick<Harmony, 'keys'>, players: string[], upTo = h.keys.length): HarmonyScores {
  const points: Record<string, number> = Object.fromEntries(players.map((id) => [id, 0]));
  const pairs: Record<string, number> = {};
  for (const keys of h.keys.slice(0, upTo)) {
    for (const group of harmonyGroups(keys)) {
      for (const id of group) if (id in points) points[id] += group.length - 1;
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const k = pairKey(group[i], group[j]);
          pairs[k] = (pairs[k] ?? 0) + 1;
        }
      }
    }
  }
  return { points, pairs };
}

export interface HarmonyTitles {
  /** 👯 التوأم: the two (or more pairs) who matched most often. */
  twins: [string, string][];
  /** 🦄 المختلف: who matched least (only with 3 players or more, and not when everyone is level). */
  odd: string[];
  /** 🤝 روح الجماعة: the most points (the round's winners). */
  spirit: string[];
}

export function harmonyTitles(sc: HarmonyScores, players: string[]): HarmonyTitles {
  const best = Math.max(0, ...Object.values(sc.pairs));
  const twins = best > 0
    ? Object.entries(sc.pairs).filter(([, n]) => n === best).map(([k]) => k.split('|') as [string, string]).filter(([a, b]) => players.includes(a) && players.includes(b))
    : [];
  const pts = players.map((id) => sc.points[id] ?? 0);
  const top = Math.max(0, ...pts);
  const low = Math.min(...pts);
  const spirit = top > 0 ? players.filter((id) => (sc.points[id] ?? 0) === top) : [];
  const odd = players.length >= 3 && low < top ? players.filter((id) => (sc.points[id] ?? 0) === low) : [];
  return { twins: twins.slice(0, 3), odd, spirit };
}

/** How alike two players were, from 0 to 100 (share of the round's boxes they wrote the same thing in). */
export const pairPercent = (sc: HarmonyScores, a: string, b: string, boxes: number) =>
  boxes ? Math.round(((sc.pairs[pairKey(a, b)] ?? 0) * 100) / boxes) : 0;

/**
 * Two players only: titles and «the most in tune» mean nothing (both get the same points), so the
 * round ends with how alike the pair was and a short line for that share of the boxes.
 */
export function duoRating(percent: number): { emoji: string; line: string } {
  if (percent <= 0) return { emoji: '😅', line: 'ولا تطابق! كل واحد في عالم' };
  if (percent < 30) return { emoji: '🌱', line: 'بداية تناغم، تحتاجون جلسات أكثر مع بعض' };
  if (percent < 50) return { emoji: '🙂', line: 'تناغم لا بأس به، تفهمون على بعض أحياناً' };
  if (percent < 70) return { emoji: '😊', line: 'تناغم حلو! أفكاركم قريبة من بعض' };
  if (percent < 90) return { emoji: '🔥', line: 'تناغم عالي! تفكرون بنفس الطريقة' };
  return { emoji: '👯', line: 'توأم روح! كأنكم عقل واحد' };
}

/** `count` categories at random from the pool (no repeats while the pool lasts). */
export function drawCategories(pool: string[], count: number, rng: () => number = Math.random, keep: string[] = []): string[] {
  const list = pool.length ? pool : HARMONY_CATEGORIES;
  const left = list.filter((c) => !keep.includes(c));
  const out = [...keep];
  while (out.length < count) {
    if (!left.length) left.push(...list);
    out.push(left.splice(Math.floor(rng() * left.length), 1)[0]);
  }
  return out.slice(0, count);
}
