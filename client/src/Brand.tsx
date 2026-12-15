/**
 * The game's logo: the purple box.
 * - The closed box is the main logo (header, tour, TV, invite, offline, setup).
 * - The open box is only for moments of joy: the win screen and the end of the tour.
 * Pictures come in several sizes (closed box 128/256/400/512, open box 256/512), made by
 * scripts/make-brand.cjs from assets/brand/,
 * and the browser picks the size it needs. The name next to the box is live text,
 * so it is white on the purple (dark) look and dark on the light look.
 */

const sizes = (kind: 'closed' | 'open') =>
  kind === 'closed'
    ? '/brand/box-closed-128.webp 128w, /brand/box-closed-256.webp 256w, /brand/box-closed-400.webp 400w, /brand/box-closed-512.webp 512w'
    : '/brand/box-open-256.webp 256w, /brand/box-open-512.webp 512w';

export const BOX_CLOSED_URL = '/brand/box-closed-512.webp';
export const BOX_OPEN_URL = '/brand/box-open-512.webp';

export function BrandBox({
  open = false,
  size,
  alt = '',
  className,
  priority = false,
}: {
  open?: boolean;
  /** Shown width in CSS pixels (the picture is square). */
  size: number;
  alt?: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <img
      className={className}
      src={open ? BOX_OPEN_URL : BOX_CLOSED_URL}
      srcSet={sizes(open ? 'open' : 'closed')}
      sizes={`${size}px`}
      alt={alt}
      width={size}
      height={size}
      {...(priority ? { fetchPriority: 'high' as const } : { loading: 'lazy' as const, decoding: 'async' as const })}
    />
  );
}

/** Big box at the top of the result screen: open when someone won, closed when nobody did. */
export function ResultBox({ joy }: { joy: boolean }) {
  return (
    <div className={`logo logo-box${joy ? ' joy' : ''}`} data-testid="result-box">
      <BrandBox open={joy} size={120} />
    </div>
  );
}

/** A game mode's picture (made by scripts/make-brand.cjs): 144 and 288 px. */
export const modePic = (id: string, size: 144 | 288) => `/modes/${id}-${size}.webp`;
export const modeSrcSet = (id: string) => `${modePic(id, 144)} 144w, ${modePic(id, 288)} 288w`;
