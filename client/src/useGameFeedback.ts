import { useEffect, useRef } from 'react';
import type { PublicState } from '../../src/shared/types';
import { sounds, vibrate } from './feedback';

/**
 * Plays a sound (and vibrates on phones) when something happens in the room:
 * your turn, answers landing, a box opening, a wrong guess, someone joining, the round ending.
 * `you` is empty on a TV screen, so turn alerts only fire on players' phones.
 */
export function useGameFeedback(s: PublicState | null) {
  const prev = useRef<PublicState | null>(null);

  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!s || !p || p.code !== s.code) return;

    if (s.phase === 'lobby' && s.players.length > p.players.length) sounds.join();

    const current = s.players[s.turnIndex];
    const myTurnNow = !!s.you && s.phase === 'asking' && current?.id === s.you;
    const newTurn = p.phase !== 'asking' || p.turnNumber !== s.turnNumber;
    if (myTurnNow && newTurn) {
      sounds.yourTurn();
      vibrate([180, 90, 180]);
    }

    if (s.asked.length > p.asked.length) sounds.answer();
    // Free play: a question about my box is waiting for my answer, or a guess for my word.
    const mustAnswer = (x: PublicState) => x.phase === 'answering' && !!x.asked[x.asked.length - 1]?.awaiting?.includes(x.you);
    const mustJudge = (x: PublicState) => x.phase === 'judging' && x.pendingGuess?.targetId === x.you;
    if (s.you && ((mustAnswer(s) && !mustAnswer(p)) || (mustJudge(s) && !mustJudge(p)))) {
      sounds.yourTurn();
      vibrate([120, 60, 120]);
    }
    if ((s.cardLog?.length ?? 0) > (p.cardLog?.length ?? 0)) sounds.card();

    const opened = s.players.filter((x) => x.eliminated && !x.left && !p.players.find((o) => o.id === x.id)?.eliminated);
    if (opened.length) {
      sounds.reveal();
      if (opened.some((x) => x.id === s.you)) vibrate(400);
    }

    const newGuesses = s.guesses.slice(p.guesses.length);
    if (newGuesses.some((g) => !g.correct)) sounds.wrong();

    // Challenge mode: the shared box opens when the round ends.
    if (s.phase === 'finished' && p.phase !== 'finished' && s.mode === 'challenge') sounds.reveal();

    if (s.phase === 'finished' && p.phase !== 'finished') {
      setTimeout(sounds.win, opened.length ? 700 : 0);
      if (s.winnerIds.includes(s.you)) vibrate([100, 60, 100, 60, 300]);
    }
  }, [s]);
}
