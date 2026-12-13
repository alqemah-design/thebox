import { randomBytes, randomUUID } from 'node:crypto';
import { GameError } from '../shared/gameEngine';
import type { GameState } from '../shared/types';

// Letters that are hard to confuse when read aloud or typed.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export interface Room {
  state: GameState;
  /** Secret per-player token → player id, used to reconnect. */
  tokens: Map<string, string>;
  timer?: NodeJS.Timeout;
  /** «🤖 الروبوت»: when the computer player whose turn it is plays. */
  botTimer?: NodeJS.Timeout;
  lastActivity: number;
  /** Account that created the room (only when accounts are required). Games are counted against it. */
  ownerEmail?: string;
}

export const rooms = new Map<string, Room>();

export function newCode(): string {
  for (;;) {
    const bytes = randomBytes(4);
    const code = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    if (!rooms.has(code)) return code;
  }
}

export const newId = () => randomUUID();
export const newToken = () => randomBytes(18).toString('base64url');

export function getRoom(code: string): Room {
  const room = rooms.get(code.toUpperCase().trim());
  if (!room) throw new GameError('الغرفة غير موجودة، تأكد من الكود');
  return room;
}

/** Drop rooms nobody has touched for a while. */
export function sweepRooms(maxIdleMs = 3 * 60 * 60 * 1000, now = Date.now()) {
  for (const [code, room] of rooms) {
    if (now - room.lastActivity > maxIdleMs) {
      clearTimeout(room.timer);
      clearTimeout(room.botTimer);
      rooms.delete(code);
    }
  }
}
