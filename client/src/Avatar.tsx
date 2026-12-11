// A player's avatar: one of the box-character pictures, or an emoji.
import { avatarLabel, avatarUrl } from '../../src/shared/avatars';

export function Avatar({ a, size = 24, className = '', alive = false, decorative = false }: { a: string | undefined; size?: number; className?: string; alive?: boolean; decorative?: boolean }) {
  const url = avatarUrl(a);
  if (url) {
    return (
      <img
        className={`avatar-img ${alive ? 'alive' : ''} ${className}`}
        src={url}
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
export function AvatarChoice({ a, size = 68 }: { a: string; size?: number }) {
  const label = avatarLabel(a);
  return (
    <>
      {/* The name is written underneath: the picture needs no text of its own for screen readers. */}
      <Avatar a={a} size={size} alive decorative={label !== a} />
      {label !== a && <span className="avatar-name">{label}</span>}
    </>
  );
}
