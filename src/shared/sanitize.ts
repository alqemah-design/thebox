// Cleaning of text that players type and that every other player will see.

import { AVATAR_ORDER } from './avatars';

/** The box characters (pictures), men and women in turn. Emoji avatars added from the admin panel work too. */
export const DEFAULT_AVATARS = [...AVATAR_ORDER];
/** Avatars players can pick. Editable from the admin panel (replaced in place by setContent). */
export const AVATARS: string[] = [...DEFAULT_AVATARS];
export const REACTIONS = ['😂', '😮', '👏', '🔥', '🤔', '😅'];
export const NAME_MAX = 20;

// Control characters, bidi overrides/isolates and other invisible formatting marks.
const UNSAFE = /[\u0000-\u001F\u007F-\u009F؜​-‏‪-‮⁠-⁩﻿]/g;

/** Cut a string to at most `max` characters without splitting emoji or surrogate pairs. */
export function truncate(s: string, max: number): string {
  return Array.from(s).slice(0, max).join('');
}

/** A display name: no invisible or direction-changing characters, collapsed spaces, at most NAME_MAX chars. */
export function cleanName(raw: unknown): string {
  const name = truncate(String(raw ?? '').replace(UNSAFE, '').replace(/\s+/g, ' ').trim(), NAME_MAX).trim();
  return name || 'لاعب';
}

/** Free play text (a hidden thing, a question, a guess): no invisible characters, collapsed spaces. */
export function cleanText(raw: unknown, max: number): string {
  return truncate(String(raw ?? '').replace(UNSAFE, '').replace(/\s+/g, ' ').trim(), max).trim();
}

export function cleanAvatar(raw: unknown): string {
  const a = String(raw ?? '');
  return AVATARS.includes(a) ? a : AVATARS[0];
}

/** Make `name` unique among `taken` by adding a number: "فهد" → "فهد 2". */
export function uniqueName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  for (let i = 2; ; i++) {
    const candidate = `${truncate(name, NAME_MAX - String(i).length - 1)} ${i}`;
    if (!taken.includes(candidate)) return candidate;
  }
}
