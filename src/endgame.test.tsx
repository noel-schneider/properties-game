import { act, screen } from '@testing-library/react'
import App from './App'
import { formableGroups, isExhausted, mend, openingBoard, topUp } from './board'
import { getAllConcepts } from './concepts'
import { isSpent } from './game'
import { canJoin, joinGroup } from './join'
import { pinTheScatter, renderApp } from './test-utils'
import type { Solution } from './hand'

const pool = getAllConcepts();
const byName = new Map(pool.map((concept) => [concept.name, concept]));

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

/** A move the board really offers: a concept still in play, and a group still drawn. */
function joinOnBoard(board: string[], found: Solution[]) {
  for (const name of board) {
    const concept = byName.get(name)!;
    if (isSpent(concept, found, pool)) continue;

    const into = found.findIndex((group) =>
      canJoin(concept, group, found) && group.concepts.some((member) => board.includes(member)));
    if (into >= 0) return { name, into };
  }
  return null;
}

/** Plays every trio going, and stops where the last concepts are left over. */
function untilTheLastTrio() {
  let board = openingBoard(pool, 3);
  let found: Solution[] = [];
  for (;;) {
    const [trio] = formableGroups(board, pool, found);
    if (!trio) return { board, found };
    found = [...found, trio];
    board = topUp(board, pool, found);
  }
}

test('a game can be played to its very end from the board alone', () => {
  // The concepts left over after the last trio were ticked as finished, which
  // took away the one move they had, and the game waited for that move for
  // ever. Every one of them has to be on the board, in play, with somewhere on
  // the board to go.
  pinTheScatter();
  let { board, found } = untilTheLastTrio();
  expect(isExhausted(pool, found)).toBe(false);

  for (let move = joinOnBoard(board, found); move; move = joinOnBoard(board, found)) {
    found = joinGroup(found, move.into, move.name);
    board = topUp(board, pool, found);
  }

  expect(isExhausted(pool, found)).toBe(true);
});

test('a game saved at that dead end is given its missing pieces back', () => {
  pinTheScatter();
  const { found } = untilTheLastTrio();
  // What an older version left on screen: none of what is still needed.
  const stuck = pool.filter((c) => isSpent(c, found, pool)).map((c) => c.name).slice(0, 2);

  const board = mend(stuck, pool, found);

  for (const concept of pool.filter((c) => !isSpent(c, found, pool))) {
    expect(board).toContain(concept.name);
  }
  expect(joinOnBoard(board, found)).not.toBeNull();
});

test('a board with a trio on it is left exactly as it was', () => {
  const board = ['ant', 'bee', 'owl', 'snow'];
  expect(mend(board, pool, [])).toEqual(board);
});

test('once only leftovers remain, the game says to place them', () => {
  pinTheScatter();
  const { board, found } = untilTheLastTrio();
  localStorage.setItem('properties-game:found', JSON.stringify(found));
  localStorage.setItem('properties-game:board', JSON.stringify(board));

  act(() => { renderApp(<App playChime={() => {}} />); });

  expect(screen.getByText(/drag the last ones into place/i)).toBeInTheDocument();
  expect(document.querySelectorAll('.bubble[role=checkbox]').length).toBeGreaterThan(0);
});
