/**
 * Whether to skip the rules a player is shown on arrival.
 *
 * The game never writes this key: it exists for
 * the end-to-end suite, whose tests are about the board and would otherwise
 * each have to dismiss a card sitting over it. Naming it for what it is beats
 * dressing it up as a preference nobody can set.
 */
export const SKIP_KEY = 'properties-game:skip-intro';

export function skipIntro(): boolean {
    try {
        return localStorage.getItem(SKIP_KEY) === 'true';
    } catch {
        return false;
    }
}

/** When this player last had the rules in front of them, or last came by. */
export const SEEN_KEY = 'properties-game:last-visit';

/** Long enough away to have forgotten the gestures. */
export const FORGOTTEN_AFTER = 30 * 24 * 60 * 60 * 1000;

/**
 * Whether the rules are worth showing on arrival.
 *
 * They used to come up on every visit, because somebody back after a while has
 * forgotten them. Somebody back after lunch has not, and was made to dismiss
 * them all the same. So: the first time, and after a month away.
 */
export function rulesDue(now: number = Date.now()): boolean {
    if (skipIntro()) return false;

    try {
        const seen = Number(localStorage.getItem(SEEN_KEY) ?? NaN);
        return !Number.isFinite(seen) || now - seen > FORGOTTEN_AFTER;
    } catch {
        return true;
    }
}

export function markSeen(now: number = Date.now()): void {
    try {
        localStorage.setItem(SEEN_KEY, String(now));
    } catch {
        // Shown again next time, which is harmless.
    }
}
