// Business settings that the owner changes from the admin panel while the game is running.
// Pure part (types, defaults, validation): shared by the Node server and the Cloudflare Worker.
import { CARD_IDS } from '../shared/cards';
import { HARMONY_CATEGORY_MAX, HARMONY_POOL_MAX, HARMONY_POOL_MIN } from '../shared/harmony';
import { MUSIC_VOLUME_DEFAULT, MUSIC_VOLUME_MAX, MUSIC_VOLUME_MIN, SEASONS, THEMES, TV_MODES, isSeason, isTheme, isTvMode, type Season, type Theme, type TvMode } from '../shared/look';
import type { CardId } from '../shared/types';
import { SUPPORTED_CURRENCIES, toMajor, toMinor } from './payments/providers';
import { PACK_SECTIONS, PLAN_IDS, packsOf, plansOf, type Packs, type Plans } from './plans';
import { countLabel } from '../shared/countLabel';
import type { Access, PublicTiers } from '../shared/pricing';

export interface Settings {
  /** Creating a room needs an email account. When off, everything is free and unlimited. */
  requireAccount: boolean;
  /** Games each new account may start before paying. */
  freeGames: number;
  /** Days of access granted per payment (used by the admin "grant" button and later the payment webhook). */
  subscriptionDays: number;
  /** Price text shown on the paywall, e.g. "19 ريال شهرياً". */
  priceLabel: string;
  /** Payment page opened by the "subscribe" button. */
  paymentUrl: string;
  /** Most players in a room owned by a free account (8 = no limit). */
  freeMaxPlayers: number;
  /** The 🔥 hard items are only for rooms owned by paid accounts. */
  hardItemsPaidOnly: boolean;
  /** The TV/presenter screen is only for rooms owned by paid accounts. */
  presenterPaidOnly: boolean;
  /** Power cards in the game (each room's host can still turn them off). */
  cardsEnabled: boolean;
  /** Power cards are only for rooms owned by paid accounts. */
  cardsPaidOnly: boolean;
  /** Cards the owner took out of the deck. */
  disabledCards: CardId[];
  /** While hiding: «did you mean» suggestions, the browse list and the 🔥 ideas. Off = only the
   *  exact name is accepted (with few things, the suggestions give the list away). */
  hideSuggestions: boolean;
  /** While guessing: the same suggestions and browse list. */
  guessSuggestions: boolean;
  /** «تحدي الصندوق الواحد»: the same suggestions when guessing the game's box. */
  challengeSuggestions: boolean;
  /** Free play (players write the things, questions and answers) can be chosen in the lobby. */
  freeEnabled: boolean;
  /** The football section (hide a footballer) can be chosen in the lobby. */
  footballEnabled: boolean;
  /** The football section is only for rooms owned by paid accounts. */
  footballPaidOnly: boolean;
  /**
   * The other facts sections (artists…), each on or off and free or for subscribers. A section
   * missing here uses SECTION_DEFAULT. (Football keeps its own two settings above.)
   */
  sections: Record<string, SectionSetting>;
  /** The football tab's optional AI check of a player (web search): off, or Claude with the owner's key.
   *  The players themselves come from Wikidata. */
  footballAiEngine: 'none' | 'claude';
  /** Claude API key (console.anthropic.com). Server only; shown masked in the panel. */
  claudeApiKey: string;
  /** Claude model for the AI helper. */
  claudeModel: string;
  /** Short message shown on the home screen (offers, news). Empty = hidden. */
  announcement: string;
  /** Stop new rooms from being created (rooms in progress continue). */
  maintenance: boolean;
  /** Online payment provider. "none" = use the plain payment link above (or no payment). */
  paymentProvider: 'none' | 'moyasar' | 'tap' | 'stripe';
  /** Provider secret key. Kept on the server only; never sent to browsers, shown masked in the panel. */
  paymentSecretKey: string;
  /** Subscription price in the currency's smallest unit (halalas, fils, cents). */
  priceMinor: number;
  currency: string;
  /** Text on the provider's payment page and receipt. */
  paymentDescription: string;
  /** The night / week / month / year plans (null = the suggested prices, see plans.ts). */
  plans: Partial<Plans> | null;
  /** Sections sold on their own, once (null = none on sale yet). */
  packs: Partial<Packs> | null;
  /** Prices include VAT: show the note and record the tax in each order. */
  vatEnabled: boolean;
  vatRate: number;
  vatNote: string;
  /** Players may buy a plan as a gift (they get a code to pass on). */
  giftsEnabled: boolean;
  /** RevenueCat's public SDK keys of the phone app (appl_… and goog_…): public by design, sent to the app. */
  iapAppleKey: string;
  iapGoogleKey: string;
  /**
   * The phone app in the stores (tab «📱 التطبيق»). Each one, when empty, falls back to the server variable
   * of the same use (REVIEW_LOGIN, APPLE_TEAM_ID, ANDROID_CERT_SHA256).
   * The store reviewers' account: this email signs in with this fixed 6-digit code, no email sent.
   */
  reviewEmail: string;
  reviewCode: string;
  /** Apple Team ID (10 letters and digits): invite links open the iPhone app. */
  appleTeamId: string;
  /** SHA-256 fingerprints of the Android app's signing certificates, comma-separated: invite links open the Android app. */
  androidCertSha256: string;
  /** Email subscribers two days before their subscription ends. */
  reminderEmails: boolean;
  /** Public address of the game (https://…), used for return and webhook links. */
  siteUrl: string;
  /** Timers (seconds) and turn limits. */
  hideSeconds: number;
  askSeconds: number;
  guessSeconds: number;
  /** After a question, before the player may guess or pass: everyone reads the answers. */
  revealSeconds: number;
  offlineSeconds: number;
  turnsPerPlayer: number;
  minTurns: number;
  /** App version every device must run; older apps reload themselves (set from the admin panel). */
  forceUpdateVersion: string;
  /** Optional build trigger URL (POST) that redeploys the app from the latest code. */
  deployHookUrl: string;
  /** How "update" works: a Cloudflare Deploy Hook (rebuild the latest code), or a GitHub release
   *  branch the panel moves forward (update) or back (roll back). */
  updateMethod: 'hook' | 'github';
  /** GitHub repository "owner/name" the code comes from. */
  updateRepo: string;
  /** Branch with the newest code (where new versions arrive). */
  updateBranch: string;
  /** Branch Cloudflare builds in the GitHub method (its production branch). */
  releaseBranch: string;
  /** GitHub token (fine-grained, Contents: read & write on the repo). Server only; masked in the panel. */
  githubToken: string;
  /** After an update goes live, make every player's device load it (between rounds). */
  autoForceDevices: boolean;
  /** Contact email shown on the privacy & terms page (/privacy). */
  contactEmail: string;
  /** Sign-in email sender set from the panel ("none" = use the server's MAILER variables). */
  mailProvider: 'none' | 'resend';
  /** Mail provider API key. Server only; shown masked in the panel. */
  mailApiKey: string;
  /** Sender, e.g. "الصندوق <no-reply@albox.fun>". */
  mailFrom: string;
  /** Seasonal theme every player and TV sees ("none" = the usual look). Switched by hand for now. */
  season: Season;
  /** The theme follows the calendar (Ramadan, the Eids, the national day, summer): look.ts activeSeason. */
  seasonAuto: boolean;
  /** The everyday look when no season is on: classic or lagoon (look.ts THEMES). */
  theme: Theme;
  /** The TV screen's mode: dark (as before), light, or following the TV's own setting. */
  tvMode: TvMode;
  /** Background music allowed (each device still has its own switch: TV on, phones off at first). */
  music: boolean;
  /** Its loudness in percent (MUSIC_VOLUME_MIN–MUSIC_VOLUME_MAX). */
  musicVolume: number;
  /** «🤖 الروبوت»: a computer player the host can add to small rooms (fewer than 4 people). */
  botEnabled: boolean;
  /** «صناديق التناغم» can be chosen in the lobby. */
  harmonyEnabled: boolean;
  /** «صناديق التناغم» is only for subscribers (and can then be sold as a pack). */
  harmonyPaidOnly: boolean;
  /** The longest a harmony box stays open for writing (it closes once everyone has sent). */
  harmonySeconds: number;
  /** The owner's categories for the harmony boxes (null = the game's own list). */
  harmonyCategories: string[] | null;
}

export interface SectionSetting {
  enabled: boolean;
  paidOnly: boolean;
}
/** A new section is on and free until the owner says otherwise. */
export const SECTION_DEFAULT: SectionSetting = { enabled: true, paidOnly: false };
/** The sections set through `sections` (football has its own settings). */
export const OWN_SETTING_SECTIONS = ['artists', 'cities', 'cars', 'brands'];
/** A section's settings (saved, or the default). */
export const sectionSetting = (s: Pick<Settings, 'sections'>, id: string): SectionSetting => ({ ...SECTION_DEFAULT, ...(s.sections?.[id] ?? {}) });

/**
 * A section pack is worth buying only while the section is on and locked to subscribers (with
 * accounts required): otherwise every room already has it, so it is not offered or sold.
 */
export function packOnSale(s: Pick<Settings, 'requireAccount' | 'footballEnabled' | 'footballPaidOnly' | 'sections'> & Partial<Pick<Settings, 'harmonyEnabled' | 'harmonyPaidOnly'>>, id: string): boolean {
  if (!s.requireAccount) return false;
  if (id === 'football') return s.footballEnabled && s.footballPaidOnly;
  if (id === 'harmony') return s.harmonyEnabled !== false && s.harmonyPaidOnly === true;
  const set = sectionSetting(s, id);
  return set.enabled && set.paidOnly;
}

/**
 * What the subscription page (/pricing) shows: free against subscriber, from these settings. The
 * paid-only switches are sent as they are, also while accounts are off (the launch period), so the
 * page can say what the subscription will add. `playable`: the section has enough content to play.
 */
export function publicTiers(s: Settings, playable: (id: string) => boolean, maxPlayers: number): PublicTiers {
  const access = (paidOnly: boolean): Access => (paidOnly ? 'paid' : 'free');
  const own = OWN_SETTING_SECTIONS.filter((id) => sectionSetting(s, id).enabled && playable(id));
  return {
    requireAccount: s.requireAccount,
    freeGames: s.freeGames,
    freeMaxPlayers: s.freeMaxPlayers,
    maxPlayers,
    sections: [
      { id: 'general', locked: false },
      ...(s.footballEnabled && playable('football') ? [{ id: 'football', locked: s.footballPaidOnly }] : []),
      ...own.map((id) => ({ id, locked: sectionSetting(s, id).paidOnly })),
      ...(s.freeEnabled !== false ? [{ id: 'free', locked: false }] : []),
    ],
    harmony: s.harmonyEnabled !== false ? access(s.harmonyPaidOnly === true) : null,
    cards: s.cardsEnabled ? access(s.cardsPaidOnly) : null,
    hardItems: access(s.hardItemsPaidOnly),
    tv: access(s.presenterPaidOnly),
    bot: s.botEnabled !== false,
  };
}

export const DEFAULTS: Settings = {
  requireAccount: false,
  freeGames: 3,
  subscriptionDays: 30,
  priceLabel: '',
  paymentUrl: '',
  freeMaxPlayers: 12,
  hardItemsPaidOnly: false,
  presenterPaidOnly: false,
  cardsEnabled: true,
  cardsPaidOnly: false,
  disabledCards: [],
  hideSuggestions: true,
  guessSuggestions: true,
  challengeSuggestions: true,
  freeEnabled: true,
  footballEnabled: true,
  footballPaidOnly: false,
  footballAiEngine: 'none',
  sections: {},
  claudeApiKey: '',
  claudeModel: 'claude-opus-5-5',
  announcement: '',
  maintenance: false,
  paymentProvider: 'none',
  paymentSecretKey: '',
  priceMinor: 0,
  currency: 'SAR',
  paymentDescription: 'اشتراك لعبة الصندوق',
  plans: null,
  packs: null,
  vatEnabled: false,
  vatRate: 15,
  vatNote: 'شامل ضريبة القيمة المضافة',
  giftsEnabled: true,
  iapAppleKey: '',
  iapGoogleKey: '',
  reviewEmail: '',
  reviewCode: '',
  appleTeamId: '',
  androidCertSha256: '',
  reminderEmails: true,
  siteUrl: '',
  hideSeconds: 60,
  askSeconds: 45,
  guessSeconds: 25,
  revealSeconds: 5,
  offlineSeconds: 8,
  turnsPerPlayer: 6,
  minTurns: 20,
  forceUpdateVersion: '',
  deployHookUrl: '',
  updateMethod: 'hook',
  updateRepo: 'alqemah-design/thebox',
  updateBranch: 'main',
  releaseBranch: 'release',
  githubToken: '',
  autoForceDevices: true,
  contactEmail: '',
  mailProvider: 'none',
  mailApiKey: '',
  mailFrom: '',
  season: 'none',
  seasonAuto: false,
  theme: 'classic',
  tvMode: 'dark',
  music: true,
  musicVolume: MUSIC_VOLUME_DEFAULT,
  botEnabled: true,
  harmonyEnabled: true,
  harmonyPaidOnly: false,
  harmonySeconds: 30,
  harmonyCategories: null,
};

const flag = (v: string | undefined) => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').toLowerCase());

/** Starting values from environment variables (only used until the admin saves settings). */
export function envDefaults(env: Record<string, string | undefined>): Settings {
  return {
    ...DEFAULTS,
    requireAccount: flag(env.REQUIRE_ACCOUNT),
    freeGames: env.FREE_GAMES !== undefined ? Number(env.FREE_GAMES) : DEFAULTS.freeGames,
    paymentUrl: env.PAYMENT_URL ?? DEFAULTS.paymentUrl,
  };
}

export class SettingsError extends Error {}

/**
 * Android signing fingerprints from what the owner pasted (comma, space or new line between them; with or
 * without the colons, any case): «AB:CD:…» in upper case. Pieces that are not a SHA-256 fingerprint are left out.
 */
export function certPrints(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((p) => p.trim().toUpperCase().replace(/:/g, ''))
    .filter((p) => /^[0-9A-F]{64}$/.test(p))
    .map((p) => p.match(/../g)!.join(':'));
}

const int = (v: unknown, min: number, max: number, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new SettingsError(`${name}: رقم صحيح من ${min} إلى ${max}`);
  return n;
};
const text = (v: unknown, max: number, name: string) => {
  const s = String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (Array.from(s).length > max) throw new SettingsError(`${name}: ${countLabel(max, 'حرف')} كحد أقصى`);
  return s;
};
const url = (v: unknown) => {
  const s = String(v ?? '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') throw new Error();
    return u.toString();
  } catch {
    throw new SettingsError('رابط الدفع: يجب أن يكون رابطاً كاملاً يبدأ بـ https://');
  }
};

/** Check and clean a (partial) update. Unknown keys are ignored. */
export function validate(patch: Record<string, unknown>, current: Settings): Settings {
  const next = { ...current };
  if ('requireAccount' in patch) next.requireAccount = patch.requireAccount === true;
  if ('freeGames' in patch) next.freeGames = int(patch.freeGames, 0, 1000, 'عدد الألعاب المجانية');
  if ('subscriptionDays' in patch) next.subscriptionDays = int(patch.subscriptionDays, 1, 3650, 'مدة الاشتراك');
  if ('priceLabel' in patch) next.priceLabel = text(patch.priceLabel, 60, 'نص السعر');
  if ('paymentUrl' in patch) next.paymentUrl = url(patch.paymentUrl);
  if ('freeMaxPlayers' in patch) next.freeMaxPlayers = int(patch.freeMaxPlayers, 2, 12, 'حد اللاعبين للمجاني');
  if ('hardItemsPaidOnly' in patch) next.hardItemsPaidOnly = patch.hardItemsPaidOnly === true;
  if ('presenterPaidOnly' in patch) next.presenterPaidOnly = patch.presenterPaidOnly === true;
  if ('cardsEnabled' in patch) next.cardsEnabled = patch.cardsEnabled === true;
  if ('cardsPaidOnly' in patch) next.cardsPaidOnly = patch.cardsPaidOnly === true;
  if ('footballEnabled' in patch) next.footballEnabled = patch.footballEnabled === true;
  if ('footballPaidOnly' in patch) next.footballPaidOnly = patch.footballPaidOnly === true;
  if ('freeEnabled' in patch) next.freeEnabled = patch.freeEnabled !== false;
  if ('hideSuggestions' in patch) next.hideSuggestions = patch.hideSuggestions !== false;
  if ('guessSuggestions' in patch) next.guessSuggestions = patch.guessSuggestions !== false;
  if ('challengeSuggestions' in patch) next.challengeSuggestions = patch.challengeSuggestions !== false;
  if ('sections' in patch) {
    const raw = patch.sections;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SettingsError('إعدادات الأقسام غير صالحة');
    const sections = { ...current.sections };
    for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!OWN_SETTING_SECTIONS.includes(id) || !v || typeof v !== 'object') continue;
      const o = v as Record<string, unknown>;
      const was = sectionSetting(current, id);
      sections[id] = { enabled: 'enabled' in o ? o.enabled === true : was.enabled, paidOnly: 'paidOnly' in o ? o.paidOnly === true : was.paidOnly };
    }
    next.sections = sections;
  }
  if ('footballAiEngine' in patch) {
    // "workers" (the free Cloudflare models, removed: they made players up) is read as off.
    const e = String(patch.footballAiEngine);
    if (!['none', 'claude', 'workers'].includes(e)) throw new SettingsError('محرك الذكاء الاصطناعي غير معروف');
    next.footballAiEngine = e === 'claude' ? 'claude' : 'none';
  }
  if ('claudeModel' in patch) {
    const m = String(patch.claudeModel ?? '').trim() || DEFAULTS.claudeModel;
    if (!/^claude-[a-z0-9.-]{1,60}$/.test(m)) throw new SettingsError('اسم نموذج Claude غير صالح (مثل claude-opus-5-5)');
    next.claudeModel = m;
  }
  // Secret key: empty or missing = keep the saved one; null = remove it; a masked key = unchanged.
  if ('claudeApiKey' in patch) {
    if (patch.claudeApiKey === null) next.claudeApiKey = '';
    else {
      const key = String(patch.claudeApiKey ?? '').trim();
      if (key && !key.includes('•')) {
        if (key.length > 300 || /\s/.test(key)) throw new SettingsError('مفتاح Claude غير صالح');
        next.claudeApiKey = key;
      }
    }
  }
  if ('disabledCards' in patch) {
    if (!Array.isArray(patch.disabledCards)) throw new SettingsError('قائمة الكروت غير صالحة');
    next.disabledCards = CARD_IDS.filter((id) => (patch.disabledCards as unknown[]).includes(id));
  }
  if ('announcement' in patch) next.announcement = text(patch.announcement, 200, 'الإعلان');
  if ('maintenance' in patch) next.maintenance = patch.maintenance === true;
  if ('paymentProvider' in patch) {
    const p = String(patch.paymentProvider);
    if (!['none', 'moyasar', 'tap', 'stripe'].includes(p)) throw new SettingsError('مزوّد الدفع غير معروف');
    next.paymentProvider = p as Settings['paymentProvider'];
  }
  // Secret key: empty or missing = keep the saved one; null = remove it.
  if ('paymentSecretKey' in patch) {
    if (patch.paymentSecretKey === null) next.paymentSecretKey = '';
    else {
      const key = String(patch.paymentSecretKey ?? '').trim();
      // A masked key ("sk_live_••••abcd") coming back from the panel means "unchanged".
      if (key && !key.includes('•')) {
        if (key.length > 300 || /\s/.test(key)) throw new SettingsError('المفتاح السري غير صالح');
        next.paymentSecretKey = key;
      }
    }
  }
  if ('currency' in patch) {
    const c = String(patch.currency).toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(c)) throw new SettingsError('عملة غير مدعومة');
    // Keep the same price value when the currency changes (e.g. 19 SAR → 19 AED).
    const major = toMajor(next.priceMinor, next.currency);
    const plans = plansOf(next), packs = packsOf(next);
    for (const id of PLAN_IDS) plans[id] = { ...plans[id], priceMinor: toMinor(toMajor(plans[id].priceMinor, next.currency), c) };
    for (const id of PACK_SECTIONS) packs[id] = { ...packs[id], priceMinor: toMinor(toMajor(packs[id].priceMinor, next.currency), c) };
    next.currency = c;
    next.priceMinor = toMinor(major, c);
    if (next.plans) next.plans = plans;
    if (next.packs) next.packs = packs;
  }
  if ('price' in patch) {
    const major = Number(patch.price);
    if (!Number.isFinite(major) || major < 0 || major > 100000) throw new SettingsError('السعر: رقم من 0 إلى 100000');
    next.priceMinor = toMinor(major, next.currency);
  }
  // Saved settings store the price in minor units; accept it back when loading (after currency/price).
  if ('priceMinor' in patch && !('price' in patch)) next.priceMinor = int(patch.priceMinor, 0, 1_000_000_000, 'السعر');
  if ('plans' in patch) next.plans = patch.plans === null ? null : offers(patch.plans, PLAN_IDS, plansOf(next), next.currency, 'الخطط');
  if ('packs' in patch) next.packs = patch.packs === null ? null : offers(patch.packs, PACK_SECTIONS, packsOf(next), next.currency, 'باقات الأقسام');
  if ('vatEnabled' in patch) next.vatEnabled = patch.vatEnabled === true;
  if ('vatRate' in patch) {
    const r = Number(patch.vatRate);
    if (!Number.isFinite(r) || r < 0 || r > 50) throw new SettingsError('نسبة الضريبة: من 0 إلى 50');
    next.vatRate = Math.round(r * 100) / 100;
  }
  if ('vatNote' in patch) next.vatNote = text(patch.vatNote, 60, 'نص الضريبة');
  if ('giftsEnabled' in patch) next.giftsEnabled = patch.giftsEnabled !== false;
  for (const [k, prefix] of [['iapAppleKey', 'appl_'], ['iapGoogleKey', 'goog_']] as const) {
    if (!(k in patch)) continue;
    const key = String(patch[k] ?? '').trim();
    if (key && !new RegExp(`^${prefix}[A-Za-z0-9]{8,100}$`).test(key)) throw new SettingsError(`مفتاح RevenueCat العام يبدأ بـ ${prefix}`);
    next[k] = key;
  }
  if ('reviewEmail' in patch) {
    const e = String(patch.reviewEmail ?? '').trim().toLowerCase();
    if (e && (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) throw new SettingsError('بريد حساب المراجع غير صحيح');
    next.reviewEmail = e;
  }
  if ('reviewCode' in patch) {
    const c = String(patch.reviewCode ?? '').trim();
    if (c && !/^\d{6}$/.test(c)) throw new SettingsError('رمز حساب المراجع: ٦ أرقام');
    next.reviewCode = c;
  }
  if ('appleTeamId' in patch) {
    const t = String(patch.appleTeamId ?? '').trim().toUpperCase();
    if (t && !/^[A-Z0-9]{10}$/.test(t)) throw new SettingsError('رقم فريق Apple: ١٠ أحرف وأرقام إنجليزية');
    next.appleTeamId = t;
  }
  if ('androidCertSha256' in patch) {
    const raw = String(patch.androidCertSha256 ?? '').trim();
    const prints = certPrints(raw);
    if (raw && prints.length !== raw.split(/[\s,]+/).filter(Boolean).length) {
      throw new SettingsError('بصمة الأندرويد: ٣٢ زوجاً من الأرقام والحروف (A-F)، مثل AB:CD:…، وبين البصمتين فاصلة');
    }
    next.androidCertSha256 = prints.join(',');
  }
  if ('reminderEmails' in patch) next.reminderEmails = patch.reminderEmails !== false;
  if ('paymentDescription' in patch) next.paymentDescription = text(patch.paymentDescription, 80, 'وصف الدفع') || DEFAULTS.paymentDescription;
  if ('siteUrl' in patch) {
    const raw = String(patch.siteUrl ?? '').trim();
    if (!raw) next.siteUrl = '';
    else {
      try {
        const u = new URL(raw);
        if (u.protocol !== 'https:') throw new Error();
        next.siteUrl = u.origin;
      } catch {
        throw new SettingsError('رابط الموقع: يجب أن يكون رابطاً كاملاً يبدأ بـ https://');
      }
    }
  }
  if ('mailProvider' in patch) {
    const p = String(patch.mailProvider);
    if (!['none', 'resend'].includes(p)) throw new SettingsError('مزوّد البريد غير معروف');
    next.mailProvider = p as Settings['mailProvider'];
  }
  if ('mailApiKey' in patch) {
    if (patch.mailApiKey === null) next.mailApiKey = '';
    else {
      const key = String(patch.mailApiKey ?? '').trim();
      if (key && !key.includes('•')) {
        if (key.length > 300 || /\s/.test(key)) throw new SettingsError('مفتاح البريد غير صالح');
        next.mailApiKey = key;
      }
    }
  }
  if ('mailFrom' in patch) {
    const from = text(patch.mailFrom, 120, 'عنوان المرسل');
    if (from && !/^([^<>]*<\s*)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+(\s*>)?$/.test(from)) {
      throw new SettingsError('عنوان المرسل: اكتب بريداً مثل no-reply@albox.fun أو الصندوق <no-reply@albox.fun>');
    }
    next.mailFrom = from;
  }
  if ('contactEmail' in patch) {
    const raw = String(patch.contactEmail ?? '').trim().toLowerCase();
    if (raw && (raw.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw))) throw new SettingsError('بريد التواصل غير صالح');
    next.contactEmail = raw;
  }
  if ('season' in patch) {
    if (!isSeason(patch.season)) throw new SettingsError(`الثيم غير معروف (${SEASONS.join('، ')})`);
    next.season = patch.season;
  }
  if ('seasonAuto' in patch) {
    next.seasonAuto = patch.seasonAuto === true;
  }
  if ('theme' in patch) {
    if (!isTheme(patch.theme)) throw new SettingsError(`الثيم الأساسي غير معروف (${THEMES.join('، ')})`);
    next.theme = patch.theme;
  }
  if ('tvMode' in patch) {
    if (!isTvMode(patch.tvMode)) throw new SettingsError(`مظهر التلفاز غير معروف (${TV_MODES.join('، ')})`);
    next.tvMode = patch.tvMode;
  }
  if ('music' in patch) next.music = patch.music !== false;
  if ('musicVolume' in patch) next.musicVolume = int(patch.musicVolume, MUSIC_VOLUME_MIN, MUSIC_VOLUME_MAX, 'مستوى صوت الموسيقى');
  if ('botEnabled' in patch) next.botEnabled = patch.botEnabled !== false;
  if ('harmonyEnabled' in patch) next.harmonyEnabled = patch.harmonyEnabled !== false;
  if ('harmonyPaidOnly' in patch) next.harmonyPaidOnly = patch.harmonyPaidOnly === true;
  if ('harmonySeconds' in patch) next.harmonySeconds = int(patch.harmonySeconds, HARMONY_SECONDS_MIN, HARMONY_SECONDS_MAX, 'وقت صندوق التناغم');
  if ('harmonyCategories' in patch) next.harmonyCategories = patch.harmonyCategories === null ? null : harmonyCategories(patch.harmonyCategories);
  if ('hideSeconds' in patch) next.hideSeconds = int(patch.hideSeconds, 20, 300, 'وقت الإخفاء');
  if ('askSeconds' in patch) next.askSeconds = int(patch.askSeconds, 15, 300, 'وقت السؤال');
  if ('guessSeconds' in patch) next.guessSeconds = int(patch.guessSeconds, 10, 180, 'وقت التخمين');
  if ('revealSeconds' in patch) next.revealSeconds = int(patch.revealSeconds, REVEAL_MIN, REVEAL_MAX, 'وقت ما بعد السؤال');
  if ('offlineSeconds' in patch) next.offlineSeconds = int(patch.offlineSeconds, 5, 60, 'مهلة اللاعب المنقطع');
  if ('turnsPerPlayer' in patch) next.turnsPerPlayer = int(patch.turnsPerPlayer, 2, 20, 'الأدوار لكل لاعب');
  if ('minTurns' in patch) next.minTurns = int(patch.minTurns, 5, 100, 'أقل عدد أدوار');
  if ('forceUpdateVersion' in patch) next.forceUpdateVersion = text(patch.forceUpdateVersion, 80, 'رقم النسخة');
  if ('updateMethod' in patch) {
    const m = String(patch.updateMethod);
    if (!['hook', 'github'].includes(m)) throw new SettingsError('طريقة التحديث غير معروفة');
    next.updateMethod = m as Settings['updateMethod'];
  }
  if ('updateRepo' in patch) {
    const r = String(patch.updateRepo ?? '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
    if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(r)) throw new SettingsError('المستودع: اكتبه بالشكل owner/name');
    next.updateRepo = r;
  }
  for (const k of ['updateBranch', 'releaseBranch'] as const) {
    if (k in patch) {
      const b = String(patch[k] ?? '').trim();
      if (!/^[A-Za-z0-9._/-]{1,100}$/.test(b) || b.includes('..')) throw new SettingsError('اسم الفرع غير صالح');
      next[k] = b;
    }
  }
  if (next.updateBranch === next.releaseBranch) throw new SettingsError('فرع النشر يجب أن يختلف عن فرع التطوير');
  if ('githubToken' in patch) {
    if (patch.githubToken === null) next.githubToken = '';
    else {
      const t = String(patch.githubToken ?? '').trim();
      if (t && !t.includes('•')) {
        if (t.length > 300 || /\s/.test(t)) throw new SettingsError('رمز GitHub غير صالح');
        next.githubToken = t;
      }
    }
  }
  if ('autoForceDevices' in patch) next.autoForceDevices = patch.autoForceDevices === true;
  if ('deployHookUrl' in patch) {
    const raw = String(patch.deployHookUrl ?? '').trim();
    // The panel shows the link shortened with "…": sent back unchanged, it means "keep".
    if (raw.includes('…')) {
      /* keep the saved link */
    } else if (!raw) next.deployHookUrl = '';
    else {
      try {
        if (new URL(raw).protocol !== 'https:') throw new Error();
        next.deployHookUrl = raw;
      } catch {
        throw new SettingsError('رابط النشر: يجب أن يكون رابطاً كاملاً يبدأ بـ https://');
      }
    }
  }
  return next;
}

const STORE_ID = /^[A-Za-z0-9._-]{0,100}$/;

/**
 * Plans or packs from the panel ({id: {enabled, price | priceMinor, apple, google}}). `price` is in
 * riyals (or the currency's main unit); saved settings come back with `priceMinor`.
 */
function offers<K extends string>(raw: unknown, ids: readonly K[], current: Record<string, { enabled: boolean; priceMinor: number; apple: string; google: string }>, currency: string, name: string) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SettingsError(`${name}: بيانات غير صالحة`);
  const out = { ...current };
  for (const id of ids) {
    const o = (raw as Record<string, unknown>)[id];
    if (!o || typeof o !== 'object') continue;
    const v = o as Record<string, unknown>;
    const cur = { ...out[id] };
    if ('enabled' in v) cur.enabled = v.enabled === true;
    if ('price' in v) {
      const major = Number(v.price);
      if (!Number.isFinite(major) || major < 0 || major > 100000) throw new SettingsError(`${name}: السعر رقم من 0 إلى 100000`);
      cur.priceMinor = toMinor(major, currency);
    } else if ('priceMinor' in v) cur.priceMinor = int(v.priceMinor, 0, 1_000_000_000, `${name}: السعر`);
    for (const k of ['apple', 'google'] as const) {
      if (!(k in v)) continue;
      const sid = String(v[k] ?? '').trim();
      if (!STORE_ID.test(sid)) throw new SettingsError(`${name}: رقم المنتج في المتجر غير صالح`);
      cur[k] = sid;
    }
    out[id] = cur;
  }
  return out;
}

/** The owner's list of harmony categories: one per line or an array, cleaned, without repeats. */
function harmonyCategories(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(/\n|،|,/);
  const out: string[] = [];
  for (const v of list) {
    const c = String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!c) continue;
    if (Array.from(c).length > HARMONY_CATEGORY_MAX) throw new SettingsError(`فئة طويلة: «${c}» (${countLabel(HARMONY_CATEGORY_MAX, 'حرف')} كحد أقصى)`);
    if (!out.includes(c)) out.push(c);
  }
  if (out.length < HARMONY_POOL_MIN) throw new SettingsError(`فئات صناديق التناغم: ${HARMONY_POOL_MIN} على الأقل`);
  if (out.length > HARMONY_POOL_MAX) throw new SettingsError(`فئات صناديق التناغم: ${HARMONY_POOL_MAX} كحد أقصى`);
  return out;
}

/** A harmony box stays open for writing this long at most (seconds). */
export const HARMONY_SECONDS_MIN = 15;
export const HARMONY_SECONDS_MAX = 45;

/** After a question: seconds for everyone to read the answers before the player may guess or pass. */
export const REVEAL_MIN = 5;
export const REVEAL_MAX = 45;

/** Engine timers from the settings. */
export function timingsFrom(s: Settings) {
  return {
    hideMs: s.hideSeconds * 1000,
    askMs: s.askSeconds * 1000,
    guessMs: s.guessSeconds * 1000,
    // Settings saved before this timer existed have none: the shortest.
    revealMs: Math.min(REVEAL_MAX, Math.max(REVEAL_MIN, s.revealSeconds ?? REVEAL_MIN)) * 1000,
    offlineMs: s.offlineSeconds * 1000,
    turnsPerPlayer: s.turnsPerPlayer,
    minTurns: s.minTurns,
    // Settings saved before «صناديق التناغم» existed have none: 30 seconds.
    harmonyWriteMs: Math.min(HARMONY_SECONDS_MAX, Math.max(HARMONY_SECONDS_MIN, s.harmonySeconds ?? 30)) * 1000,
  };
}

/** The categories the harmony boxes are drawn from (the owner's, or the game's own). */
export const harmonyPool = (s: Pick<Settings, 'harmonyCategories'>): string[] => s.harmonyCategories ?? [];

/** Settings as the admin panel sees them: the secret key is masked. */
export function masked(s: Settings) {
  const k = s.paymentSecretKey;
  return {
    ...s,
    paymentSecretKey: k ? `${k.slice(0, Math.min(8, Math.floor(k.length / 3)))}••••${k.slice(-4)}` : '',
    hasSecretKey: !!k,
    mailApiKey: s.mailApiKey ? `${s.mailApiKey.slice(0, 3)}••••${s.mailApiKey.slice(-4)}` : '',
    hasMailKey: !!s.mailApiKey,
    claudeApiKey: s.claudeApiKey ? `${s.claudeApiKey.slice(0, 7)}••••${s.claudeApiKey.slice(-4)}` : '',
    hasClaudeKey: !!s.claudeApiKey,
    // The plans and packs in use (the suggested ones until the owner saves their own).
    plans: plansOf(s),
    packs: packsOf(s),
    deployHookUrl: s.deployHookUrl ? `${s.deployHookUrl.slice(0, 40)}…` : '',
    hasDeployHook: !!s.deployHookUrl,
    githubToken: s.githubToken ? `${s.githubToken.slice(0, 6)}••••${s.githubToken.slice(-4)}` : '',
    hasGithubToken: !!s.githubToken,
    price: toMajor(s.priceMinor, s.currency),
  };
}

