// When to ask someone to try our other apps. Pure, so it can be tested.
const AGAIN_MS = 3 * 24 * 3600 * 1000;

/**
 * Decides when. Earned by playing every song, by `plays` pinches, or by saving
 * a recording; shown only after `quietMs` with nothing going on.
 */
export function createInviteGate({ songs, plays = 8, quietMs = 4000, lastShown = 0, wallClock = Date.now } = {}) {
  const heard = new Set();
  let count = 0;
  let earned = false;
  let quietSince = null;
  let done = wallClock() - lastShown < AGAIN_MS;
  return {
    played(index) {
      heard.add(index);
      count++;
      if (heard.size >= songs || count >= plays) earned = true;
      quietSince = null;
    },
    recorded() {
      earned = true;
      quietSince = null;
    },
    /** True exactly once, on the frame the popup should open. */
    due(now, busy) {
      if (done || !earned || busy) {
        quietSince = null;
        return false;
      }
      quietSince ??= now;
      if (now - quietSince < quietMs) return false;
      done = true;
      return true;
    },
  };
}
