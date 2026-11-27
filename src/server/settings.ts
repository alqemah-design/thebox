// Business settings that the owner changes from the admin panel while the game is running.
// Saved in a JSON file; environment variables only give the starting values.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface Settings {
  /** Creating a room needs an email account. When off, everything is free and unlimited. */
  requireAccount: boolean;
  /** Games each new account may start before paying. */
  freeGames: number;
  /** Days of access granted per payment (used by the admin "grant" button and later the payment webhook). */
  subscriptionDays: number;
  /** Price text shown on the paywall, e.g. "١٩ ريال شهرياً". */
  priceLabel: string;
  /** Payment page opened by the "subscribe" button. */
  paymentUrl: string;
  /** Most players in a room owned by a free account (8 = no limit). */
  freeMaxPlayers: number;
  /** The 🔥 hard items are only for rooms owned by paid accounts. */
  hardItemsPaidOnly: boolean;
  /** The TV/presenter screen is only for rooms owned by paid accounts. */
  presenterPaidOnly: boolean;
  /** Short message shown on the home screen (offers, news). Empty = hidden. */
  announcement: string;
  /** Stop new rooms from being created (rooms in progress continue). */
  maintenance: boolean;
}

export const DEFAULTS: Settings = {
  requireAccount: false,
  freeGames: 3,
  subscriptionDays: 30,
  priceLabel: '',
  paymentUrl: '',
  freeMaxPlayers: 8,
  hardItemsPaidOnly: false,
  presenterPaidOnly: false,
  announcement: '',
  maintenance: false,
};

const flag = (v: string | undefined) => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').toLowerCase());

/** Starting values from environment variables (only used until the admin saves settings). */
export function envDefaults(env: NodeJS.ProcessEnv = process.env): Settings {
  return {
    ...DEFAULTS,
    requireAccount: flag(env.REQUIRE_ACCOUNT),
    freeGames: env.FREE_GAMES !== undefined ? Number(env.FREE_GAMES) : DEFAULTS.freeGames,
    paymentUrl: env.PAYMENT_URL ?? DEFAULTS.paymentUrl,
  };
}

export class SettingsError extends Error {}

const int = (v: unknown, min: number, max: number, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new SettingsError(`${name}: رقم صحيح من ${min} إلى ${max}`);
  return n;
};
const text = (v: unknown, max: number, name: string) => {
  const s = String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (Array.from(s).length > max) throw new SettingsError(`${name}: ${max} حرفاً كحد أقصى`);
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
  if ('freeMaxPlayers' in patch) next.freeMaxPlayers = int(patch.freeMaxPlayers, 2, 8, 'حد اللاعبين للمجاني');
  if ('hardItemsPaidOnly' in patch) next.hardItemsPaidOnly = patch.hardItemsPaidOnly === true;
  if ('presenterPaidOnly' in patch) next.presenterPaidOnly = patch.presenterPaidOnly === true;
  if ('announcement' in patch) next.announcement = text(patch.announcement, 200, 'الإعلان');
  if ('maintenance' in patch) next.maintenance = patch.maintenance === true;
  return next;
}

export class SettingsStore {
  private current: Settings;

  constructor(private file: string | null, defaults: Settings = envDefaults()) {
    this.current = defaults;
    if (file) {
      try {
        this.current = validate(JSON.parse(readFileSync(file, 'utf8')), defaults);
      } catch {
        /* no saved settings yet: keep defaults */
      }
    }
  }

  get(): Settings {
    return this.current;
  }

  update(patch: Record<string, unknown>): Settings {
    this.current = validate(patch, this.current);
    if (this.file) {
      mkdirSync(path.dirname(this.file), { recursive: true });
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.current, null, 1));
      renameSync(`${this.file}.tmp`, this.file);
    }
    return this.current;
  }
}
