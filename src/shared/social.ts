// The game's official accounts: the one list the footer (client/src/Landing.tsx) and the structured
// data's sameAs (scripts/prerender.mjs) read. To hide an account, set enabled to false.

export type SocialId = 'tiktok' | 'x' | 'youtube' | 'snapchat' | 'instagram';

export interface SocialAccount {
  id: SocialId;
  /** The platform's name in Arabic (the link's label reads «حساب لعبة الصندوق على …»). */
  name: string;
  url: string;
  enabled: boolean;
}

export const SOCIAL_ACCOUNTS: readonly SocialAccount[] = [
  { id: 'tiktok', name: 'تيك توك', url: 'https://www.tiktok.com/@alboxfun', enabled: true },
  { id: 'x', name: 'إكس', url: 'https://x.com/alboxfun', enabled: true },
  { id: 'youtube', name: 'يوتيوب', url: 'https://www.youtube.com/@alboxfun', enabled: true },
  { id: 'snapchat', name: 'سناب شات', url: 'https://www.snapchat.com/add/alboxfun', enabled: true },
  // Off while the account is suspended: set back to true once it is active again.
  { id: 'instagram', name: 'إنستغرام', url: 'https://www.instagram.com/alboxfun', enabled: false },
];

/** The accounts shown in the footer and listed in sameAs. */
export const activeSocial = (): SocialAccount[] => SOCIAL_ACCOUNTS.filter((a) => a.enabled);

/** The link's label for screen readers. */
export const socialLabel = (a: SocialAccount) => `حساب لعبة الصندوق على ${a.name}`;
