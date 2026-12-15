import { useId } from 'react';
import { avatarLabel, avatarUrl } from '../../src/shared/avatars';

interface Props {
  theme: number;
  open?: boolean;
  /** Emoji shown when the box is open. */
  icon?: string;
  /** Bounce when an answer lands on it. */
  shake?: boolean;
  /** Small gift tag with the owner's avatar. */
  tag?: string;
  size?: number;
  /** Load the open chest in advance (for boxes that open during a game; not on the landing page). */
  preloadOpen?: boolean;
}

/** Number of chest designs in public/chests (c01–c12 closed, o01–o12 open). */
export const CHEST_COUNT = 12;
const chest = (theme: number, open: boolean) => {
  const n = String((((theme % CHEST_COUNT) + CHEST_COUNT) % CHEST_COUNT) + 1).padStart(2, '0');
  return `/chests/${open ? 'o' : 'c'}${n}.webp`;
};

/** A treasure chest (one design per player). When open, it glows and the hidden item pops out. */
export function GiftBox({ theme, open = false, icon, shake = false, tag, size = 96, preloadOpen = true }: Props) {
  const id = useId().replace(/:/g, '');

  return (
    <svg
      className={`gift ${open ? 'is-open' : ''} ${shake ? 'is-shaking' : ''}`}
      viewBox="0 0 120 120"
      width={size}
      height={size}
      style={{ ['--px' as string]: size }}
      role="img"
      aria-label={open ? 'صندوق مفتوح' : 'صندوق مغلق'}
    >
      <defs>
        <radialGradient id={`glow-${id}`}>
          <stop offset="0" stopColor="#fff6c2" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff6c2" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="60" cy="112" rx="44" ry="5.5" fill="#000" opacity="0.3" />
      {open && <circle cx="60" cy="44" r="44" fill={`url(#glow-${id})`} className="gift-glow" />}

      {open ? (
        <image className="chest chest-open" href={chest(theme, true)} x="4" y="8" width="112" height="105" />
      ) : (
        <>
          <image className="chest" href={chest(theme, false)} x="4" y="8" width="112" height="105" />
          {/* Loads the open chest in advance, so the reveal shows at once. */}
          {preloadOpen && <image href={chest(theme, true)} x="4" y="8" width="1" height="1" opacity="0" aria-hidden />}
        </>
      )}

      {open && icon && (
        <g className="gift-reveal">
          <text x="60" y="50" textAnchor="middle" fontSize="40">{icon}</text>
        </g>
      )}

      {tag && (
        <g className="gift-tag">
          {avatarUrl(tag) ? ( // the small still copy: the tag is a few dozen pixels, on the TV too
            <>
              <clipPath id={`tag-${id}`}><circle cx="26" cy="92" r="17" /></clipPath>
              <circle cx="26" cy="92" r="19" fill="#fff8ec" />
              <image href={avatarUrl(tag, { small: true })} x="9" y="75" width="34" height="34" clipPath={`url(#tag-${id})`}>
                <title>{avatarLabel(tag)}</title>
              </image>
            </>
          ) : (
            <>
              <circle cx="26" cy="92" r="13" fill="#fff8ec" stroke="#000" strokeOpacity="0.15" />
              <text x="26" y="98" textAnchor="middle" fontSize="16">{tag}</text>
            </>
          )}
        </g>
      )}
    </svg>
  );
}
