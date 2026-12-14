// Player avatars drawn as pictures (public/avatars/<id>.webp). Any other avatar string is an
// emoji. Ids stay short (the server keeps avatars to 8 characters).
//
// Files per picture: <id>.webp (256px) and <id>-128.webp, both still. The moving characters also
// have <id>-anim.webp and <id>-128-anim.webp: shown where players choose and wait, and when someone
// wins; everywhere else (on the boxes, the TV, the shared picture) the still first frame.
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
  // The women (moving pictures). Their names in the art files: female-<key>.
  box13: 'الدلوعة', // dalooah
  box14: 'المطفوقة', // matfoogah
  box15: 'العجوز', // ajooz
  box16: 'الفاهية', // faheyah
  box17: 'أم العيال', // umalayal
  box18: 'الملقوفة', // malgoofah
  box19: 'أم شوشة', // umshoushah
  box20: 'المطنقرة', // matangrah
};

/** Characters with a moving copy (-anim.webp). */
const MOVING = new Set(['box13', 'box14', 'box15', 'box16', 'box17', 'box18', 'box19', 'box20']);

/**
 * The order players see: men and women in turn, so a woman shows in the first row. The ids keep
 * their numbers (rooms and stats saved before stay valid).
 */
export const AVATAR_ORDER: string[] = (() => {
  const men = Object.keys(IMAGE_AVATARS).filter((a) => !MOVING.has(a));
  const women = [...MOVING];
  const out: string[] = [];
  for (let i = 0; i < Math.max(men.length, women.length); i++) {
    if (men[i]) out.push(men[i]);
    if (women[i]) out.push(women[i]);
  }
  return out;
})();

export const isImageAvatar = (a: string | undefined): a is string => !!a && Object.prototype.hasOwnProperty.call(IMAGE_AVATARS, a);

/** Has a moving copy. */
export const isMovingAvatar = (a: string | undefined) => !!a && MOVING.has(a);

/**
 * Picture URL for an image avatar, or '' for an emoji. 256px unless `small`; the still picture
 * unless `moving` (and the character has a moving copy).
 */
export const avatarUrl = (a: string | undefined, opts: { small?: boolean; moving?: boolean } = {}) => {
  if (!isImageAvatar(a)) return '';
  const anim = opts.moving && MOVING.has(a) ? '-anim' : '';
  return `/avatars/${a}${opts.small ? '-128' : ''}${anim}.webp`;
};

/** Readable name: the character's name for pictures, the emoji itself otherwise. */
export const avatarLabel = (a: string | undefined) => (isImageAvatar(a) ? IMAGE_AVATARS[a] : a ?? '');

/** For plain text (toasts, page titles): the emoji, or nothing for a picture. */
export const avatarText = (a: string | undefined) => (isImageAvatar(a) ? '' : a ?? '');
