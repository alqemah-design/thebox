// Player avatars drawn as pictures (public/avatars/<id>.webp). Any other avatar string is an
// emoji. Ids stay short (the server keeps avatars to 8 characters).
export const IMAGE_AVATARS: Record<string, string> = {
  box01: 'الماكر',
  box02: 'أبو شماغ',
  box03: 'المفجوع',
  box04: 'الرايق',
  box05: 'المتنكّر',
  box06: 'الأكول',
  box07: 'الغامض',
  box08: 'الدايخ',
  box09: 'الشيخ',
  box10: 'الهربان',
  box11: 'المقفّل',
  box12: 'أبو عضلات',
};

export const isImageAvatar = (a: string | undefined): a is string => !!a && Object.prototype.hasOwnProperty.call(IMAGE_AVATARS, a);

/** Picture URL for an image avatar, or '' for an emoji. */
export const avatarUrl = (a: string | undefined) => (isImageAvatar(a) ? `/avatars/${a}.webp` : '');

/** Readable name: the character's name for pictures, the emoji itself otherwise. */
export const avatarLabel = (a: string | undefined) => (isImageAvatar(a) ? IMAGE_AVATARS[a] : a ?? '');

/** For plain text (toasts, page titles): the emoji, or nothing for a picture. */
export const avatarText = (a: string | undefined) => (isImageAvatar(a) ? '' : a ?? '');
