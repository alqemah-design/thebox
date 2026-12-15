// The result picture players share to stories (1080×1920), drawn in the browser on a canvas.
// - shareCardData(state) picks who to show and the sentences, from the round's own numbers.
// - drawShareCard(ctx, data, images) draws it (any 2D context: unit tests pass a recording one).
// - renderShareCard(data) loads the font and pictures (all from this site, so the canvas stays
//   exportable), draws, and returns a PNG Blob.
// The room code is never part of the data, so it can never appear on the picture.
import { avatarUrl } from '../../src/shared/avatars';
import { duoRating, harmonyScores, pairPercent } from '../../src/shared/harmony';
import { gameStats } from '../../src/shared/stats';
import type { PublicState } from '../../src/shared/types';
import { countLabel } from '../../src/shared/countLabel';

export const CARD_W = 1080;
export const CARD_H = 1920;
export const SHARE_URL = 'https://albox.fun/?ref=share';

const C = { bg: '#1d1438', card: '#2b1d4e', gold: '#ffb703', text: '#fff8ec', ink: '#2a1600', muted: '#5b4a7a' };
const FONT = 'Cairo, Tahoma, Arial, sans-serif';
/** Chest designs in public/chests (same numbering as the game: the player's place in the room). */
const CHESTS = 12;

export interface CardPerson {
  name: string;
  avatar: string;
  /** Open chest picture of this player's box (1–12). */
  chest: number;
}

export interface ShareCardData {
  mode: 'classic' | 'challenge' | 'harmony';
  /** The round's star(s): one, or several on a draw. Empty: the box itself won (nobody guessed it). */
  heroes: CardPerson[];
  /** What pops out of the chest (an emoji), if anything. */
  icon?: string;
  /** Chest shown when there is no hero (the shared box of «تحدي الصندوق الواحد»). */
  boxChest?: number;
  /** The light card under the chest. */
  line1: string;
  line2: string;
  /** Up to three more players, in order, with their place («الثاني»…). */
  others: (CardPerson & { place: string })[];
  /** «تقدرون تهزمونه؟» or «تهزمونهم؟» on a draw. */
  dare: string;
  /** The gold badge at the top (default «⭐ نجم السهرة»). */
  badge?: string;
}

const PLACES = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر', 'الحادي عشر', 'الثاني عشر'];
export const placeName = (rank: number) => PLACES[rank - 1] ?? String(rank);

/** «في دور واحد»، «في دورَين»، «في 5 أدوار» (countLabel in src/shared). */
const turns = (n: number) => countLabel(n, 'دور', { oblique: true });
const boxes = (n: number, oblique = true) => countLabel(n, 'صندوق', { oblique });

const chestOf = (index: number) => ((((index % CHESTS) + CHESTS) % CHESTS) + 1);
const quoted = (s: string) => `«${s}»`;

type Thing = { icon: string; name: string } | null;

/** Who and what the picture shows, from the finished round. `thingOf` names a player's hidden thing. */
export function shareCardData(s: PublicState, thingOf: (p: PublicState['players'][number]) => Thing, mysteryThing?: Thing): ShareCardData {
  const person = (id: string): CardPerson | null => {
    const i = s.players.findIndex((p) => p.id === id);
    if (i < 0) return null;
    return { name: s.players[i].name, avatar: s.players[i].avatar, chest: chestOf(i) };
  };
  const winners = s.winnerIds.map(person).filter((p): p is CardPerson => !!p);
  const dare = winners.length > 1 ? 'تقدرون تهزمونهم؟' : 'تقدرون تهزمونه؟';

  if (s.mode === 'harmony' && s.harmony) {
    const h = s.harmony;
    const ids = s.players.filter((p) => h.answers[p.id] !== undefined).map((p) => p.id);
    const sc = harmonyScores(h, ids);
    if (ids.length === 2) {
      // A pair: their harmony, not a winner.
      const pct = pairPercent(sc, ids[0], ids[1], h.categories.length);
      const pair = ids.map(person).filter((p): p is CardPerson => !!p);
      return {
        mode: 'harmony',
        heroes: pct > 0 ? pair : [],
        boxChest: pct > 0 ? undefined : 8,
        line1: `تناغمنا ${pct}%`,
        line2: duoRating(pct).line,
        others: [],
        dare: 'تقدرون تتناغمون أكثر؟',
        badge: '🤝 ثنائي متناغم',
      };
    }
    const ranked = [...ids].sort((a, b) => (sc.points[b] ?? 0) - (sc.points[a] ?? 0));
    const top = sc.points[ranked[0]] ?? 0;
    const heroIds = top > 0 ? ranked.filter((id) => (sc.points[id] ?? 0) === top) : [];
    const heroes = heroIds.map(person).filter((p): p is CardPerson => !!p);
    // Boxes where the star wrote the same thing as at least one other player.
    const lead = heroIds[0];
    const matched = lead ? h.keys.filter((k) => k[lead] && ids.some((id) => id !== lead && k[id] === k[lead])).length : 0;
    const rank = (id: string) => 1 + ids.filter((x) => (sc.points[x] ?? 0) > (sc.points[id] ?? 0)).length;
    return {
      mode: 'harmony',
      heroes,
      line1: heroes.length ? 'الأكثر تناغماً في الشلة' : 'ولا تطابق! كل واحد في عالم',
      line2: heroes.length ? `فكّروا مثل بعض في ${boxes(matched)}` : `${boxes(h.categories.length, false)} وما تطابق أحد`,
      boxChest: heroes.length ? undefined : 8,
      others: ranked.filter((id) => !heroIds.includes(id)).slice(0, 3).map((id) => ({ ...person(id)!, place: placeName(rank(id)) })),
      dare: heroes.length > 1 ? 'تقدرون تهزمونهم؟' : 'تقدرون تهزمونه؟',
    };
  }

  const rows = gameStats(s);
  const others = rows.filter((r) => !r.won).slice(0, 3).map((r) => ({ ...person(r.id)!, place: placeName(r.rank) }));

  if (s.mode === 'challenge') {
    const thing = mysteryThing ?? null;
    if (!winners.length) {
      return {
        mode: 'challenge', heroes: [], icon: thing?.icon, boxChest: 8,
        line1: thing ? `كان فيه ${quoted(thing.name)}` : 'الصندوق انتصر!',
        line2: `وما أحد خمّنه في ${turns(s.turnNumber)}`,
        others, dare: 'تقدرون تخمّنونه؟',
      };
    }
    const guess = s.guesses.find((g) => g.correct && g.guesserId === s.winnerIds[0]);
    return {
      mode: 'challenge', heroes: winners, icon: thing?.icon,
      line1: thing ? `التخمين الصحيح: ${quoted(thing.name)}` : 'سر الصندوق انكشف',
      line2: `وكشف الصندوق في الدور ${guess?.turn ?? s.turnNumber}`,
      others, dare,
    };
  }

  // Classic (and free play): the winners are the boxes nobody opened.
  const things = s.winnerIds.map((id) => s.players.find((p) => p.id === id)).map((p) => (p ? thingOf(p) : null));
  const first = things[0];
  let line1: string;
  if (winners.length === 1) line1 = first ? `المخبّأ: ${quoted(first.name)}` : 'صمد صندوقه للنهاية';
  else if (winners.length === 2 && things.every(Boolean)) line1 = `المخبّأ: ${quoted(things[0]!.name)} و${quoted(things[1]!.name)}`;
  else line1 = 'خبّوا صناديقهم للنهاية';
  return {
    mode: 'classic',
    heroes: winners,
    icon: winners.length === 1 ? first?.icon : undefined,
    boxChest: winners.length ? undefined : 8,
    line1: winners.length ? line1 : 'انكشفت كل الصناديق!',
    line2: winners.length > 1
      ? `وما أحد كشف صناديقهم في ${turns(s.turnNumber)}`
      : winners.length ? `وما أحد كشف صندوقه في ${turns(s.turnNumber)}` : `في ${turns(s.turnNumber)}`,
    others,
    dare,
  };
}

/* ---------------- Drawing ---------------- */

/** The parts of CanvasRenderingContext2D used here (so tests can record the drawing). */
export type Ctx = Pick<
  CanvasRenderingContext2D,
  | 'save' | 'restore' | 'beginPath' | 'closePath' | 'arc' | 'moveTo' | 'lineTo' | 'arcTo' | 'fill' | 'stroke' | 'clip' | 'fillRect'
  | 'fillText' | 'measureText' | 'drawImage' | 'createRadialGradient' | 'createLinearGradient'
  | 'font' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'textAlign' | 'textBaseline' | 'direction' | 'globalAlpha' | 'shadowColor' | 'shadowBlur'
>;

/** Pictures by URL (null or missing: drawn without it). */
export type Images = Record<string, CanvasImageSource | null | undefined>;

/** The white logo (box + name): the card is always on the game's purple. */
export const LOGO_URL = '/brand/logo-horizontal-white-720.webp';
export const chestUrl = (n: number) => `/chests/o${String(n).padStart(2, '0')}.webp`;

/** Every picture the card may use. */
export function cardImages(d: ShareCardData): string[] {
  const urls = new Set<string>([LOGO_URL]);
  for (const p of [...d.heroes, ...d.others]) if (avatarUrl(p.avatar)) urls.add(avatarUrl(p.avatar));
  for (const p of d.heroes) urls.add(chestUrl(p.chest));
  if (d.boxChest) urls.add(chestUrl(d.boxChest));
  return [...urls];
}

/** The text at `size`, made smaller down to `min`, then cut with «…», so it fits `maxWidth`. */
export function fitText(ctx: Ctx, text: string, maxWidth: number, size: number, min: number, weight = 800): { text: string; size: number } {
  let s = size;
  const set = () => { ctx.font = `${weight} ${s}px ${FONT}`; };
  set();
  while (ctx.measureText(text).width > maxWidth && s > min) {
    s = Math.max(min, s - 4);
    set();
  }
  if (ctx.measureText(text).width <= maxWidth) return { text, size: s };
  const chars = [...text];
  while (chars.length > 1 && ctx.measureText(`${chars.join('').trimEnd()}…`).width > maxWidth) chars.pop();
  return { text: `${chars.join('').trimEnd()}…`, size: s };
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Centered text that never leaves the picture (fitted to maxWidth around cx). */
function text(ctx: Ctx, t: string, cx: number, y: number, o: { size: number; min?: number; weight?: number; color: string; maxWidth: number; ltr?: boolean }) {
  const maxWidth = Math.min(o.maxWidth, 2 * Math.min(cx, CARD_W - cx));
  const f = fitText(ctx, t, maxWidth, o.size, o.min ?? Math.round(o.size * 0.6), o.weight ?? 800);
  ctx.fillStyle = o.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = o.ltr ? 'ltr' : 'rtl';
  ctx.fillText(f.text, cx, y, maxWidth);
}

function avatar(ctx: Ctx, images: Images, a: string, cx: number, cy: number, r: number, ring: number) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = C.card;
  ctx.fill();
  ctx.clip();
  const img = avatarUrl(a) ? images[avatarUrl(a)] : null;
  if (img) ctx.drawImage(img, cx - r, cy - r, 2 * r, 2 * r);
  else {
    ctx.font = `${Math.round(r * 1.1)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = C.text;
    ctx.fillText(avatarUrl(a) ? '📦' : a || '📦', cx, cy + r * 0.06);
  }
  ctx.restore();
  if (ring) {
    ctx.beginPath();
    ctx.arc(cx, cy, r + ring / 2, 0, Math.PI * 2);
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = ring;
    ctx.stroke();
  }
}

function glow(ctx: Ctx, cx: number, cy: number, r: number, color: string, alpha: number) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  ctx.restore();
}

function chest(ctx: Ctx, images: Images, n: number, cx: number, cy: number, w: number) {
  glow(ctx, cx, cy - w * 0.08, w * 0.75, '#ffd34d', 0.55);
  const img = images[chestUrl(n)];
  const h = (w * 105) / 112; // the chest pictures' proportions
  if (img) ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  else text(ctx, '📦', cx, cy, { size: Math.round(w * 0.7), color: C.text, maxWidth: w });
}

/** Draw the whole picture on a 1080×1920 context. */
export function drawShareCard(ctx: Ctx, d: ShareCardData, images: Images) {
  const mid = CARD_W / 2;
  // Background: the game's purple, with a warm light behind the star.
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  glow(ctx, mid, 520, 700, '#4b2d8f', 0.8);
  glow(ctx, mid, 1500, 650, '#3a2470', 0.6);

  // 1. Logo and name: the white logo picture (720×280), or the name alone if it did not load.
  const logo = images[LOGO_URL];
  if (logo) ctx.drawImage(logo, mid - 200, 22, 400, (400 * 280) / 720);
  else text(ctx, 'لعبة الصندوق', mid, 108, { size: 54, weight: 900, color: C.text, maxWidth: CARD_W - 120 });

  // 2. Gold badge.
  ctx.fillStyle = C.gold;
  roundRect(ctx, mid - 190, 186, 380, 82, 41);
  ctx.fill();
  text(ctx, d.badge ?? '⭐ نجم السهرة', mid, 229, { size: 46, weight: 900, color: C.ink, maxWidth: 340 });

  // 3. The star(s): picture in a gold ring and the name, very large.
  const heroes = d.heroes.slice(0, 3);
  if (heroes.length === 1) {
    avatar(ctx, images, heroes[0].avatar, mid, 430, 135, 14);
    text(ctx, heroes[0].name, mid, 650, { size: 118, min: 64, weight: 900, color: C.text, maxWidth: 960 });
  } else if (heroes.length > 1) {
    const r = heroes.length === 2 ? 112 : 92;
    const gap = heroes.length === 2 ? 300 : 300;
    heroes.forEach((h, i) => {
      const cx = mid + ((heroes.length - 1) / 2 - i) * gap; // right to left
      avatar(ctx, images, h.avatar, cx, 430, r, 12);
    });
    const names = heroes.map((h) => h.name).join(' و');
    text(ctx, d.heroes.length > 3 ? `${names} وغيرهم` : names, mid, 650, { size: 96, min: 52, weight: 900, color: C.text, maxWidth: 960 });
  } else {
    text(ctx, d.mode === 'harmony' ? 'كل واحد في عالم' : 'الصندوق انتصر', mid, 470, { size: 104, min: 60, weight: 900, color: C.text, maxWidth: 960 });
  }

  // 4. The open chest(s), glowing, with the hidden thing popping out.
  if (heroes.length === 1 || !heroes.length) {
    const n = heroes.length ? heroes[0].chest : d.boxChest ?? 8;
    chest(ctx, images, n, mid, 860, 340);
    if (d.icon) text(ctx, d.icon, mid, 760, { size: 110, color: C.text, maxWidth: 200 });
  } else {
    const w = heroes.length === 2 ? 270 : 230;
    heroes.forEach((h, i) => chest(ctx, images, h.chest, mid + ((heroes.length - 1) / 2 - i) * 300, 870, w));
  }

  // 5. Light card: what they hid and how it went.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 30;
  ctx.fillStyle = C.text;
  roundRect(ctx, 90, 1030, CARD_W - 180, 200, 40);
  ctx.fill();
  ctx.restore();
  text(ctx, d.line1, mid, 1100, { size: 62, min: 38, weight: 900, color: C.ink, maxWidth: CARD_W - 260 });
  text(ctx, d.line2, mid, 1175, { size: 46, min: 32, weight: 700, color: C.muted, maxWidth: CARD_W - 260 });

  // 6. The next places (up to three cards, centred, right to left).
  const others = d.others.slice(0, 3);
  const cw = 290;
  const cgap = 25;
  const total = others.length * cw + Math.max(0, others.length - 1) * cgap;
  others.forEach((o, i) => {
    const x = mid + total / 2 - (i + 1) * cw - i * cgap;
    const cx = x + cw / 2;
    ctx.fillStyle = C.card;
    roundRect(ctx, x, 1275, cw, 260, 32);
    ctx.fill();
    avatar(ctx, images, o.avatar, cx, 1355, 56, 0);
    text(ctx, o.name, cx, 1450, { size: 42, min: 28, weight: 800, color: C.text, maxWidth: cw - 30 });
    text(ctx, o.place, cx, 1500, { size: 34, min: 26, weight: 700, color: C.gold, maxWidth: cw - 30 });
  });

  // 7. The dare, the address on gold, and how to play.
  text(ctx, d.dare, mid, 1610, { size: 64, min: 40, weight: 900, color: C.text, maxWidth: 960 });
  ctx.fillStyle = C.gold;
  roundRect(ctx, mid - 330, 1665, 660, 130, 65);
  ctx.fill();
  text(ctx, 'albox.fun', mid, 1732, { size: 96, min: 60, weight: 900, color: C.ink, maxWidth: 600, ltr: true });
  text(ctx, 'العبوها من الجوال، بدون تحميل', mid, 1845, { size: 44, min: 32, weight: 700, color: C.text, maxWidth: 960 });
}

/* ---------------- In the browser ---------------- */

const loadImage = (url: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url; // same site: the canvas stays exportable
  });

/** Draw the card and return it as a PNG (waits for the font and every picture first). */
export async function renderShareCard(d: ShareCardData): Promise<Blob> {
  try {
    await Promise.all(['900 54px Cairo', '800 40px Cairo', '700 40px Cairo'].map((f) => document.fonts.load(f, 'لعبة الصندوق')));
    await document.fonts.ready;
  } catch { /* the fallback font still draws */ }
  const urls = cardImages(d);
  const loaded = await Promise.all(urls.map(loadImage));
  const images: Images = Object.fromEntries(urls.map((u, i) => [u, loaded[i]]));
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas not available');
  drawShareCard(ctx, d, images);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}
