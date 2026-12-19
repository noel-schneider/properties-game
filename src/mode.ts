import { loadFound, saveBoard, saveFound, saveRunStats, emptyRunStats } from './achievements/storage'
import { countFinds } from './game'

/**
 * Two lengths of the same game.
 *
 * The whole of it is a hundred trios in a row, which is an evening, with
 * nothing on the way that feels like an end. A short game is a dozen finds and
 * a score. Each is saved apart, so a short one never costs anybody the long
 * one they had under way.
 */
export type Mode = 'short' | 'full';

export const MODE_KEY = 'properties-game:mode';

/** How many finds make a short game: about ten minutes of one. */
export const SHORT_GOAL = 12;

/**
 * Which game to open on.
 *
 * Short unless told otherwise — except for somebody with a whole game under
 * way from before there was a choice, who must find it where they left it.
 */
export function loadMode(): Mode {
    try {
        const stored = localStorage.getItem(MODE_KEY);
        if (stored === 'short' || stored === 'full') return stored;
    } catch {
        return 'short';
    }
    return loadFound().length > 0 ? 'full' : 'short';
}

export function saveMode(mode: Mode): void {
    try {
        localStorage.setItem(MODE_KEY, mode);
    } catch {
        // A preference is not worth a crash.
    }
}

/** Clears a short game that was already won, so choosing one starts one. */
export function clearIfWon(mode: Mode): void {
    if (mode !== 'short' || countFinds(loadFound(mode)) < SHORT_GOAL) return;

    saveFound([], mode);
    saveBoard([], mode);
    saveRunStats(emptyRunStats(), mode);
}
