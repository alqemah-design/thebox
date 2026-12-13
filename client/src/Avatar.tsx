// A player's avatar: one of the box-character pictures, or an emoji.
import { avatarLabel, avatarUrl } from '../../src/shared/avatars';

export function Avatar({ a, size = 24, className = '', alive = false, decorative = false, lazy = false }: { a: string | undefined; size?: number; className?: string; alive?: boolean; decorative?: boolean; lazy?: boolean }) {
  const url = avatarUrl(a);
  if (url) {
    // Small avatars: a 128px copy next to the 256px picture, so phones download only what they show.
    const small = size <= 96 ? { srcSet: `${url.replace(/\.webp$/, '-128.webp')} 128w, ${url} 256w`, sizes: `${size}px` } : {};
    return (
      <img
        className={`avatar-img ${alive ? 'alive' : ''} ${className}`}
        src={url}
        {...small}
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
  }
  return <span className={`avatar-emoji ${className}`}>{a}</span>;
}

/** A character in a picker: the picture (moving gently) with its name underneath. */
export function AvatarChoice({ a, size = 68, lazy = false }: { a: string; size?: number; lazy?: boolean }) {
  const label = avatarLabel(a);
  return (
    <>
      {/* The name is written underneath: the picture needs no text of its own for screen readers. */}
      <Avatar a={a} size={size} alive decorative={label !== a} lazy={lazy} />
      {label !== a && <span className="avatar-name">{label}</span>}
    </>
  );
}
