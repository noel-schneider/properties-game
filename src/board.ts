import { getNRandomElements } from './utils'
import { atMost, levelOf } from './difficulty'
import type { Level } from './difficulty'
import { isFinished, isSpent, openProperties } from './game'
import { canJoin } from './join'
import type { Solution } from './hand'
import type { Concept } from './types'

export const GROUP_SIZE = 3;

/**
 * About how many groups should be findable on the board at any time.
 *
 * "About", not exactly: the board shows this count, and topping up to the same
 * number every time would make it a constant the player learns to read rather
 * than something that tells them where they are. The variance comes for free —
 * one concept dealt in can open several groups at once — so the top-up stops
 * at the first concept that reaches the mark rather than aiming for it.
 */
export const WAYS_ON = 3;

/**
 * How many ways on to aim for this time.
 *
 * Drawn rather than fixed. Aiming at the same number every time leaves the
 * count sitting on it about two thirds of the time, which the player reads as
 * a constant — and a constant on screen is either noise or, worse, a tell
 * about how close the board is to running dry.
 */
export function waysWanted(): number {
    return WAYS_ON - 1 + Math.floor(Math.random() * 3);
}

/**
 * How many finished concepts stay on the board behind the active ones.
 *
 * They are kept because seeing your work pile up is the point, and bounded
 * because it cannot be all of them: with every concept and every tie on screen
 * at once the browser locks up outright — 126 bubbles and 312 lines rebuilt
 * sixty times a second is more than React will do. The oldest ones leave.
 */
export const FINISHED_KEPT = 20;

/**
 * The groups that could be found right now: a property still open for three
 * of the concepts on the board.
 *
 * A property may be found more than once, with different members — that is
 * what lets the concepts dealt later ever be finished — so what matters is not
 * whether the property has been found but whether it is open for these three.
 */
export function formableGroups(
    board: string[],
    pool: Concept[],
    found: Solution[],
): Solution[] {
    const byName = new Map(pool.map((concept) => [concept.name, concept]));
    const open = new Map<string, string[]>();

    for (const name of board) {
        const concept = byName.get(name);
        if (!concept) continue;

        for (const property of openProperties(concept, found)) {
            open.set(property, [...(open.get(property) ?? []), name]);
        }
    }

    return [...open.entries()]
        .filter(([, names]) => names.length >= GROUP_SIZE)
        .map(([property, names]) => ({ property, concepts: names.slice(0, GROUP_SIZE) }));
}

/**
 * How hard the game is willing to be, this many finds in.
 *
 * A first board that asks somebody to say *exploration* has lost them, and a
 * board on the eightieth answer that only ever asks for *food* is not a game
 * any more. So the deal starts at the easy end and opens up: the first few
 * finds are named things anybody can see, and the abstractions arrive once
 * there is some evidence the player can handle them.
 *
 * Six and twenty-four, against a whole game of about ninety-five answers, so
 * the opening up happens inside the first quarter and the rest of the game is
 * played with everything on the table.
 */
export function ceilingFor(finds: number): Level {
    if (finds < 6) return 'easy';
    if (finds < 24) return 'medium';
    return 'hard';
}

/**
 * How far chance can move a concept up or down the order of the deal.
 *
 * Without it the order was the same every game, and so were the boards: the
 * turtle, easy through and through, was on ninety-nine openings in a hundred
 * and four others on about sixty. At ten the turtle is on forty-two and nobody
 * else reaches thirty, for two points off the easy share of the first dozen
 * finds: seventy-seven percent rather than seventy-nine.
 */
const LUCK = 10;

/**
 * The concepts worth dealing, the easier ones likelier to come first.
 *
 * A preference, never a gate. The whole list is still returned, so everything
 * downstream — the mark `refill`
 * aims at, the floor under `topUp` — behaves exactly as it did. What changes
 * is only which concepts get looked at first, and late in a game, when
 * nothing easy is left open, that is no change at all.
 *
 * Filtering instead of sorting was the obvious version and the wrong one: by
 * the fortieth answer every easy category is spent, and a deal that insisted
 * would hand back an empty board rather than a hard one.
 */
function stillUseful(pool: Concept[], found: Solution[], exclude: Set<string>): Concept[] {
    const useful = getNRandomElements(
        pool.filter((concept) => !exclude.has(concept.name) && !isFinished(concept, found)),
        pool.length,
    );

    const ceiling = ceilingFor(found.length);
    // How much of what this concept still has to offer is within reach. Counted
    // rather than asked as a yes or no: nearly every concept carries one easy
    // category among its harder ones, so "has an easy one" sorts almost the
    // whole game into the same half and changes nothing.
    const reach = (concept: Concept): number => {
        const open = openProperties(concept, found);
        const within = open.filter((property) => atMost(levelOf(concept.name, property), ceiling));
        return within.length - (open.length - within.length);
    };

    // Drawn once per concept: a comparison that rolled its own dice would give
    // the sort a different answer every time it asked.
    const rank = new Map(useful.map((concept) => [concept, reach(concept) + Math.random() * LUCK]));

    return [...useful].sort((a, b) => rank.get(b)! - rank.get(a)!);
}

/**
 * Deals concepts in until there are about `ways` groups to be found.
 *
 * What is topped up is the number of moves available, not the number of
 * concepts on the board. Counting concepts was the old rule and it measured
 * the wrong thing: fifteen taken at random hold 2.4 findable groups on average
 * and sometimes none at all, so the board could be full and unplayable, or
 * thin and generous, with nothing to say which.
 *
 * It stops at the first concept that reaches the mark rather than aiming for
 * it exactly, so the count the board shows lands a little differently each
 * time. A count that is always the same number is one the player stops reading.
 */
export function refill(
    board: string[],
    pool: Concept[],
    found: Solution[],
    ways: number,
): string[] {
    const byName = new Map(pool.map((concept) => [concept.name, concept]));
    const next = [...board];
    const present = new Set(next);

    // Walked once. Late in a game the mark cannot be reached at all, and the
    // answer then is a board with whatever is left on it, not every concept in
    // the game dealt out looking for a group that does not exist.
    for (const concept of stillUseful(pool, found, present)) {
        if (formableGroups(next, pool, found).length >= ways) break;
        if (present.has(concept.name)) continue;

        next.push(concept.name);
        present.add(concept.name);
    }

    return trim(next, byName, found, pool);
}

/**
 * How many concepts still in play a board may hold before finds stop adding
 * to it.
 *
 * One dealt for every find and none ever taken away had the board climbing to
 * forty-five in play, and a turn was spent hunting through bubbles rather than
 * thinking about them. Past this many, a concept is only dealt when the moves
 * are running low. Measured over forty games, that settles at twenty-two in
 * play with about four trios among them, and all but the last stretch of a
 * game keeps more than one.
 */
export const IN_PLAY_KEPT = 16;

/** The moves a crowded board must still offer before it is left alone. */
const WAYS_KEPT = 4;

/**
 * Deals one concept in, because something was just found.
 *
 * One, every time, visibly: a find that changes nothing on the board gives a
 * player nothing to feel. Topping up to a number of moves available — which is
 * what `refill` does, and still does for a board being built from nothing —
 * meant a find often dealt no concept at all, because the board already had
 * enough ways on it.
 *
 * With a floor under it, though. The old rule counted concepts and measured
 * the wrong thing: fifteen taken at random hold 2.4 findable groups on average
 * and sometimes none, so a board could be full and unplayable. So one concept
 * for the find, and then as many as it takes to leave at least one move on the
 * board. The floor is almost never reached; when it is, it is the difference
 * between a game and a wall.
 *
 * And a ceiling over it. See `IN_PLAY_KEPT`.
 */
export function topUp(board: string[], pool: Concept[], found: Solution[]): string[] {
    const byName = new Map(pool.map((concept) => [concept.name, concept]));
    const next = [...board];
    const ways = (names: string[]) => formableGroups(names, pool, found).length;

    const inPlay = next.filter((name) => {
        const concept = byName.get(name);
        return concept && !isSpent(concept, found, pool);
    }).length;
    const crowded = inPlay >= IN_PLAY_KEPT;
    if (crowded && ways(next) >= WAYS_KEPT) return trim(next, byName, found, pool);

    const useful = stillUseful(pool, found, new Set(next));
    // On a crowded board the one dealt has to earn its place, so whoever opens
    // the most is looked at first. Elsewhere the draw decides.
    const gain = new Map(useful.map((concept) => [concept, crowded ? ways([...next, concept.name]) : 0]));
    useful.sort((a, b) => gain.get(b)! - gain.get(a)!);

    // Walked once, and no further: late in a game there may be nothing useful
    // left at all, and the answer then is the board as it stands rather than a
    // search for a move that does not exist.
    for (const [dealt, concept] of useful.entries()) {
        if (dealt >= 1 && ways(next) > 0) break;
        next.push(concept.name);
    }

    return trim(next, byName, found, pool);
}

/**
 * The categories that are found, and that somebody could still be dropped into.
 *
 * Each needs a member of one of its groups on the board, or there is nowhere
 * to drop anything.
 */
function stillJoinable(pool: Concept[], found: Solution[]): Set<string> {
    const named = new Set(found.map((group) => group.property));
    return new Set(
        pool.flatMap((concept) => openProperties(concept, found)).filter((property) => named.has(property)),
    );
}

/** Everyone who has been placed in a category, whichever of its groups they are in. */
function membersOf(property: string, found: Solution[]): string[] {
    return found.filter((group) => group.property === property).flatMap((group) => group.concepts);
}

/**
 * Puts back whatever a board needs before it can be played to the end.
 *
 * For a board read from storage. A game left at its last trio by an earlier
 * version was saved without some of the concepts still to place, or without
 * any of the groups they belong in. A board that has what it needs is handed
 * back as it was.
 */
export function mend(board: string[], pool: Concept[], found: Solution[]): string[] {
    const next = new Set(board);

    if (formableGroups(board, pool, found).length === 0) {
        for (const concept of pool) {
            if (!isSpent(concept, found, pool)) next.add(concept.name);
        }
    }
    for (const property of stillJoinable(pool, found)) {
        const members = membersOf(property, found);
        if (!members.some((name) => next.has(name))) next.add(members[0]);
    }

    return [...next];
}

/**
 * Drops the finished concepts that have been sitting there longest.
 *
 * Except one that is the last of its category on the board while somebody can
 * still be dropped into that category: the group would leave with it.
 */
function trim(
    board: string[],
    byName: Map<string, Concept>,
    found: Solution[],
    pool: Concept[],
): string[] {
    const finished = board.filter((name) => {
        const concept = byName.get(name);
        return concept && isSpent(concept, found, pool);
    });
    if (finished.length <= FINISHED_KEPT) return board;

    const joinable = [...stillJoinable(pool, found)].map((property) => membersOf(property, found));
    const staying = new Set(board);
    let spare = finished.length - FINISHED_KEPT;

    for (const name of finished) {
        if (spare === 0) break;

        staying.delete(name);
        const strands = joinable.some(
            (members) => members.includes(name) && !members.some((member) => staying.has(member)),
        );
        if (strands) staying.add(name);
        else spare--;
    }

    return board.filter((name) => staying.has(name));
}

/**
 * Whether the game has nothing left to do at all.
 *
 * Not the same as having no trio to form. A category of N members strands N
 * mod 3 concepts, and those are placed one at a time by dropping them into a
 * group already found — measured at fourteen such moves still waiting at the
 * point where no trio can be made anywhere. Calling the game over there ends
 * it fourteen moves early, which this exists to stop.
 */
export function isExhausted(pool: Concept[], found: Solution[]): boolean {
    if (formableGroups(pool.map((concept) => concept.name), pool, found).length > 0) return false;

    return !pool.some((concept) => found.some((group) => canJoin(concept, group, found)));
}

/**
 * A board to start from, dealt.
 *
 * It used to be written down, because a first board dealt at random is
 * sometimes a wall — three obscure categories and nothing a newcomer can
 * name — and the first thing anybody meets should not be decided by a throw.
 *
 * What it was instead was the same wall every time. All four of its trios
 * answered to two names at once: chocolate, honey and cake are food *and*
 * sweet; ant, bee and ladybug are insect *and* animal; key, coin and watch
 * are object *and* metal; snow, igloo and glacier are cold *and* white. Four
 * of its five formable trios carried a second name, so a player's first
 * lesson was that the game wanted one of two right answers and would not say
 * which. Dealt boards carry a second name on about one trio in twenty-five,
 * and none of them is doubled all the way through.
 *
 * The half of the old reasoning that was right is kept by `refill`, which
 * tops the deal up until there are moves on the board. What is given up is
 * the promise that the first categories are easy ones — measured against a
 * first board that was teaching the wrong thing, that is a trade worth
 * making.
 */
export function openingBoard(pool: Concept[], ways: number): string[] {
    const first = getNRandomElements(pool, OPENING_SCATTER).map((concept) => concept.name);
    return refill(first, pool, [], ways);
}

/** How many concepts a board opens with before it is topped up. */
export const OPENING_SCATTER = 9;
