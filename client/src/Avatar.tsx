// A player's avatar: one of the box-character pictures, or an emoji.
import { useEffect, useState } from 'react';
import { avatarLabel, avatarUrl, isMovingAvatar } from '../../src/shared/avatars';

// The moving copies are large (about 140 KB each against 6 KB for the still picture), so they wait
// until the page has finished loading: the still one shows at once and the movement follows.
let pageLoaded = typeof document !== 'undefined' && document.readyState === 'complete';
if (typeof window !== 'undefined' && !pageLoaded) window.addEventListener('load', () => { pageLoaded = true; }, { once: true });

function usePageLoaded() {
  const [loaded, setLoaded] = useState(pageLoaded);
  useEffect(() => {
    if (loaded) return;
    const done = () => setLoaded(true);
    if (pageLoaded) return done();
    window.addEventListener('load', done, { once: true });
    return () => window.removeEventListener('load', done);
  }, [loaded]);
  return loaded;
}

/**
 * Phones get the 128px copy; the TV screen (`tv`) the 256px one. The still picture unless `moving`
 * (where players choose and wait, and the winner): the characters that move then show their moving
 * copy (once the page has loaded), except for players who asked their device for less motion.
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
  const loaded = usePageLoaded();
  const still = avatarUrl(a, { small: !tv });
  moving = moving && loaded;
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

/** A character in a picker: the picture with its name underneath. Only the chosen one moves (`moving`). */
export function AvatarChoice({ a, size = 68, lazy = true, moving = false }: { a: string; size?: number; lazy?: boolean; moving?: boolean }) {
  const label = avatarLabel(a);
  return (
    <>
      {/* The name is written underneath: the picture needs no text of its own for screen readers. */}
      <Avatar a={a} size={size} alive moving={moving} decorative={label !== a} lazy={lazy} />
      {label !== a && <span className="avatar-name">{label}</span>}
    </>
  );
}
