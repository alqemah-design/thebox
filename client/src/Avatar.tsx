// A player's avatar: one of the box-character pictures, or an emoji.
import { avatarLabel, avatarUrl } from '../../src/shared/avatars';

export function Avatar({ a, size = 24, className = '' }: { a: string | undefined; size?: number; className?: string }) {
  const url = avatarUrl(a);
  if (url) {
    return (
      <img
        className={`avatar-img ${className}`}
        src={url}
        width={size}
        height={size}
        alt={avatarLabel(a)}
        title={avatarLabel(a)}
        decoding="async"
        draggable={false}
      />
    );
  }
  return <span className={`avatar-emoji ${className}`}>{a}</span>;
}
