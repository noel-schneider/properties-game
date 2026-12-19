import { CATALOGUE } from './catalogue'
import { emptyLifetime } from './progress'
import type { Lifetime } from './types'
import type { Mode } from '../mode'

export const STORAGE_KEY = 'properties-game:achievements';

function isNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * Reads the stored record, or an empty one.
 *
 * Nothing here is trusted: the record may be absent, may have been written by
 * an older version, or may have been edited by hand. And the accessor itself
 * throws in private browsing or when site data is blocked — a player who
 * cannot be remembered should still be able to play.
 */
export function loadLifetime(): Lifetime {
    let raw: string | null = null;

    try {
        raw = localStorage.getItem(STORAGE_KEY);
    } catch {
        return emptyLifetime();
    }

    if (raw === null) return emptyLifetime();

    let stored: unknown;
    try {
        stored = JSON.parse(raw);
    } catch {
        return emptyLifetime();
    }

    if (stored === null || typeof stored !== 'object') return emptyLifetime();

    const { unlocked, propertiesFound, aliasAnswers, exactAnswers, conceptsFinished, repeats } =
        stored as Record<string, unknown>;

    if (
        !isStringArray(unlocked) ||
        !isStringArray(propertiesFound) ||
        !isNumber(aliasAnswers) ||
        !isNumber(exactAnswers)
    ) {
        return emptyLifetime();
    }

    const known = new Set(CATALOGUE.map((achievement) => achievement.id));

    return {
        unlocked: unlocked.filter((id) => known.has(id)),
        // Added after the first records were written, so missing means none.
        conceptsFinished: isNumber(conceptsFinished) ? conceptsFinished : 0,
        // Added after people had already played: a record written before it
        // existed is still worth keeping, so it starts from nothing.
        repeats: isNumber(repeats) ? repeats : 0,
        propertiesFound,
        aliasAnswers,
        exactAnswers,
    };
}

/** Best effort. A record that cannot be written costs a reward, not the game. */
export function saveLifetime(lifetime: Lifetime): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(lifetime));
    } catch {
        // Storage is full, blocked, or unavailable. Play continues.
    }
}

/**
 * The sound preference lives under its own key rather than inside the
 * achievement record. Adding a field to that record would make every copy
 * written by an earlier version fail validation and be discarded — which would
 * cost players the achievements they had already earned, to store a boolean.
 */
export const MUTED_KEY = 'properties-game:muted';

/**
 * Whether the player wants the music bed.
 *
 * On unless they have turned it off. It still cannot start on its own — a
 * browser refuses audio until somebody has clicked something — so what this
 * really means is that it begins on a player's first gesture rather than
 * waiting to be asked for. Dismissing the greeting is usually that gesture.
 */
export const MUSIC_KEY = 'properties-game:music';

export function loadMusic(): boolean {
    try {
        return localStorage.getItem(MUSIC_KEY) !== 'false';
    } catch {
        return true;
    }
}

export function saveMusic(playing: boolean): void {
    try {
        localStorage.setItem(MUSIC_KEY, String(playing));
    } catch {
        // A preference is not worth a crash.
    }
}

/**
 * How loud the bed plays, under its own key beside the switch.
 *
 * Full unless it has been turned down. Anything that is not a fraction — a
 * record written by hand, or by a version that stored something else here — is
 * thrown away rather than handed to a gain node.
 */
export const MUSIC_VOLUME_KEY = 'properties-game:music-volume';

export function loadMusicVolume(): number {
    let raw: string | null = null;
    try {
        raw = localStorage.getItem(MUSIC_VOLUME_KEY);
    } catch {
        return 1;
    }
    if (raw === null) return 1;

    const level = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(level) || level < 0 || level > 1) return 1;
    return level;
}

export function saveMusicVolume(level: number): void {
    try {
        localStorage.setItem(MUSIC_VOLUME_KEY, String(level));
    } catch {
        // A preference is not worth a crash.
    }
}

export function loadMuted(): boolean {
    try {
        return localStorage.getItem(MUTED_KEY) === 'true';
    } catch {
        return false;
    }
}

export function saveMuted(muted: boolean): void {
    try {
        localStorage.setItem(MUTED_KEY, String(muted));
    } catch {
        // Same bargain as the achievement record: a preference is not worth a crash.
    }
}

/**
 * The run tally, under its own key for the same reason as the sound
 * preference. It is persisted because the end of a run is reached across
 * sessions: a summary announcing "51 categories" beside "1 board" would be
 * counting two different things.
 */
export const RUN_KEY = 'properties-game:run';

/**
 * Where a game of this length is kept. The whole game keeps the keys it always
 * had, so one under way before there was a short one is still there.
 */
function keyFor(key: string, mode: Mode): string {
    return mode === 'full' ? key : `${key}:${mode}`;
}

export interface RunTally {
    boards: number;
    correct: number;
    wrong: number;
    bestStreak: number;
}

export function emptyRunStats(): RunTally {
    return { boards: 0, correct: 0, wrong: 0, bestStreak: 0 };
}

export function loadRunStats(mode: Mode = 'full'): RunTally {
    let raw: string | null = null;

    try {
        raw = localStorage.getItem(keyFor(RUN_KEY, mode));
    } catch {
        return emptyRunStats();
    }

    if (raw === null) return emptyRunStats();

    try {
        const stored = JSON.parse(raw) as Record<string, unknown>;
        const { boards, correct, wrong, bestStreak } = stored;

        if (!isNumber(boards) || !isNumber(correct) || !isNumber(wrong) || !isNumber(bestStreak)) {
            return emptyRunStats();
        }

        return { boards, correct, wrong, bestStreak };
    } catch {
        return emptyRunStats();
    }
}

export function saveRunStats(tally: RunTally, mode: Mode = 'full'): void {
    try {
        localStorage.setItem(keyFor(RUN_KEY, mode), JSON.stringify(tally));
    } catch {
        // As above: a tally is not worth a crash.
    }
}

/**
 * The groups found so far. The board is rebuilt from these on load: which
 * concepts are on screen is presentation, what was found is the game.
 */
export const FOUND_KEY = 'properties-game:found';

export interface FoundGroup {
    property: string;
    concepts: string[];
}

/**
 * The concepts on the board right now.
 *
 * Stored because it cannot be worked out again: the board is dealt at random
 * around what has been found, so rebuilding it on a reload handed the player a
 * different set of concepts every time. Somebody stuck could refresh their way
 * out of any hard moment, which is not a game.
 */
export const BOARD_KEY = 'properties-game:board';

export function loadBoard(mode: Mode = 'full'): string[] {
    let raw: string | null = null;
    try {
        raw = localStorage.getItem(keyFor(BOARD_KEY, mode));
    } catch {
        return [];
    }
    if (raw === null) return [];

    try {
        const stored: unknown = JSON.parse(raw);
        // All or nothing: half a board is worse than a fresh one, because the
        // missing half is what the player was looking at.
        return isStringArray(stored) ? stored : [];
    } catch {
        return [];
    }
}

export function saveBoard(board: string[], mode: Mode = 'full'): void {
    try {
        localStorage.setItem(keyFor(BOARD_KEY, mode), JSON.stringify(board));
    } catch {
        // A board that cannot be remembered is dealt again, as it used to be.
    }
}

export function loadFound(mode: Mode = 'full'): FoundGroup[] {
    let raw: string | null = null;
    try {
        raw = localStorage.getItem(keyFor(FOUND_KEY, mode));
    } catch {
        return [];
    }
    if (raw === null) return [];

    try {
        const stored: unknown = JSON.parse(raw);
        if (!Array.isArray(stored)) return [];

        return stored.filter(
            (group): group is FoundGroup =>
                group !== null &&
                typeof group === 'object' &&
                typeof (group as FoundGroup).property === 'string' &&
                isStringArray((group as FoundGroup).concepts),
        );
    } catch {
        return [];
    }
}

export function saveFound(found: FoundGroup[], mode: Mode = 'full'): void {
    try {
        localStorage.setItem(keyFor(FOUND_KEY, mode), JSON.stringify(found));
    } catch {
        // As elsewhere: losing a record is a lost reward, not a crash.
    }
}
