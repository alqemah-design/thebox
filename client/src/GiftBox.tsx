import { useId } from 'react';
import { avatarLabel, avatarUrl } from '../../src/shared/avatars';

/** Colour pairs (box, ribbon) so every player's box looks different. */
export const BOX_THEMES = [
  { box: '#e94f64', dark: '#b3283f', ribbon: '#ffd166' },
  { box: '#3a86ff', dark: '#1d5fd1', ribbon: '#ffbe0b' },
  { box: '#2ec4b6', dark: '#16958a', ribbon: '#ff6b6b' },
  { box: '#9b5de5', dark: '#6f35b8', ribbon: '#fee440' },
  { box: '#ff8c42', dark: '#d9631c', ribbon: '#4cc9f0' },
  { box: '#06d6a0', dark: '#05a37a', ribbon: '#ef476f' },
  { box: '#f15bb5', dark: '#c2308a', ribbon: '#00bbf9' },
  { box: '#ffbe0b', dark: '#d19400', ribbon: '#8338ec' },
  { box: '#8ac926', dark: '#5f9a0f', ribbon: '#ff595e' },
  { box: '#4361ee', dark: '#2a3fb8', ribbon: '#f72585' },
  { box: '#c1121f', dark: '#8a0c16', ribbon: '#fdf0d5' },
  { box: '#14b8a6', dark: '#0d8277', ribbon: '#fb8500' },
];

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
}

/** A wrapped present with a lid and a bow. When open, the lid flies off and the item pops out. */
export function GiftBox({ theme, open = false, icon, shake = false, tag, size = 96 }: Props) {
  const id = useId().replace(/:/g, '');
  const t = BOX_THEMES[theme % BOX_THEMES.length];

  return (
    <svg
      className={`gift ${open ? 'is-open' : ''} ${shake ? 'is-shaking' : ''}`}
      viewBox="0 0 120 120"
      width={size}
      height={size}
      role="img"
      aria-label={open ? 'صندوق مفتوح' : 'صندوق مغلق'}
    >
      <defs>
        <linearGradient id={`body-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={t.box} />
          <stop offset="1" stopColor={t.dark} />
        </linearGradient>
        <linearGradient id={`lid-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={t.box} />
          <stop offset="1" stopColor={t.dark} />
        </linearGradient>
        <radialGradient id={`glow-${id}`}>
          <stop offset="0" stopColor="#fff6c2" stopOpacity="0.95" />
          <stop offset="1" stopColor="#fff6c2" stopOpacity="0" />
        </radialGradient>
        <pattern id={`dots-${id}`} width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.6" fill="#fff" opacity="0.22" />
          <circle cx="9" cy="9" r="1.6" fill="#fff" opacity="0.22" />
        </pattern>
      </defs>

      <ellipse cx="60" cy="112" rx="40" ry="5" fill="#000" opacity="0.28" />

      {open && <circle cx="60" cy="46" r="40" fill={`url(#glow-${id})`} className="gift-glow" />}

      {/* Body */}
      <rect x="18" y="56" width="84" height="54" rx="7" fill={`url(#body-${id})`} />
      <rect x="18" y="56" width="84" height="54" rx="7" fill={`url(#dots-${id})`} />
      <rect x="18" y="56" width="84" height="8" fill="#000" opacity="0.15" />
      <rect x="53" y="56" width="14" height="54" fill={t.ribbon} />
      <rect x="53" y="56" width="4" height="54" fill="#fff" opacity="0.3" />

      {/* Lid with bow */}
      <g className="gift-lid">
        <rect x="12" y="40" width="96" height="20" rx="6" fill={`url(#lid-${id})`} />
        <rect x="12" y="40" width="96" height="20" rx="6" fill={`url(#dots-${id})`} />
        <rect x="12" y="40" width="96" height="5" rx="3" fill="#fff" opacity="0.25" />
        <rect x="53" y="40" width="14" height="20" fill={t.ribbon} />
        <path d="M60 40 C46 22, 28 28, 36 38 C40 43, 52 42, 60 40 Z" fill={t.ribbon} />
        <path d="M60 40 C74 22, 92 28, 84 38 C80 43, 68 42, 60 40 Z" fill={t.ribbon} />
        <path d="M60 40 C50 30, 40 32, 42 37" fill="none" stroke="#000" strokeOpacity="0.15" strokeWidth="2" />
        <path d="M60 40 C70 30, 80 32, 78 37" fill="none" stroke="#000" strokeOpacity="0.15" strokeWidth="2" />
        <circle cx="60" cy="40" r="6" fill={t.ribbon} stroke="#000" strokeOpacity="0.15" strokeWidth="1.5" />
      </g>

      {open && (
        <g className="gift-reveal">
          <text x="60" y="58" textAnchor="middle" fontSize="42">{icon}</text>
        </g>
      )}

      {tag && (
        <g className="gift-tag">
          <line x1="40" y1="60" x2="34" y2="76" stroke="#fff" strokeOpacity="0.7" strokeWidth="1.5" />
          {avatarUrl(tag) ? (
            <>
              <clipPath id={`tag-${id}`}><circle cx="34" cy="88" r="17" /></clipPath>
              <circle cx="34" cy="88" r="18.5" fill="#fff8ec" />
              <image href={avatarUrl(tag)} x="17" y="71" width="34" height="34" clipPath={`url(#tag-${id})`}>
                <title>{avatarLabel(tag)}</title>
              </image>
            </>
          ) : (
            <>
              <circle cx="34" cy="88" r="12" fill="#fff8ec" stroke="#000" strokeOpacity="0.15" />
              <text x="34" y="94" textAnchor="middle" fontSize="15">{tag}</text>
            </>
          )}
        </g>
      )}
    </svg>
  );
}
