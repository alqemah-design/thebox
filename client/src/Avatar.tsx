// A player's avatar: one of the box-character pictures, or an emoji.
import { avatarLabel, avatarUrl, isMovingAvatar } from '../../src/shared/avatars';

/**
 * Phones get the 128px copy; the TV screen (`tv`) the 256px one. The still picture unless `moving`
 * (where players choose and wait, and the winner): the characters that move then show their moving
 * copy, except for players who asked their device for less motion.
 */
export function Avatar({ a, size = 24, className = '', alive = false, decorative = false, lazy = true, moving = false, tv = false }: {
  a: string | undefined;
  size?: number;
  className?: string;
  alive?: boolean;
  decorative?: boolean;
  lazy?: boolean;
  moving?: boolean;
  tv?: boolean;
}) {
  const still = avatarUrl(a, { small: !tv });
  if (!still) return <span className={`avatar-emoji ${className}`}>{a}</span>;
  const img = (
    <img
      className={`avatar-img ${alive ? 'alive' : ''} ${className}`}
      src={moving && isMovingAvatar(a) ? avatarUrl(a, { small: !tv, moving: true }) : still}
      loading={lazy ? 'lazy' : undefined}
      width={size}
      height={size}
      style={{ ['--px' as string]: size }}
      alt={decorative ? '' : avatarLabel(a)}
      title={avatarLabel(a)}
      decoding="async"
      draggable={false}
    />
  );
  if (!moving || !isMovingAvatar(a)) return img;
  return (
    <picture className="avatar-pic">
      <source media="(prefers-reduced-motion: reduce)" srcSet={still} />
      {img}
    </picture>
  );
}

/** A character in a picker: the picture (moving) with its name underneath. */
export function AvatarChoice({ a, size = 68, lazy = true }: { a: string; size?: number; lazy?: boolean }) {
  const label = avatarLabel(a);
  return (
    <>
      {/* The name is written underneath: the picture needs no text of its own for screen readers. */}
      <Avatar a={a} size={size} alive moving decorative={label !== a} lazy={lazy} />
      {label !== a && <span className="avatar-name">{label}</span>}
    </>
  );
}
