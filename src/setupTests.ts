import '@testing-library/jest-dom/vitest'
import { MODE_KEY } from './mode'
import { TUTORIAL_KEY } from './tour'

// Every test of the game starts past the first-visit tutorial, as a returning
// player would: they are about the board, and the tutorial is a board of its
// own sitting in front of it. Its own tests take this away before rendering.
beforeEach(() => localStorage.setItem(TUTORIAL_KEY, 'true'));

// And in the whole game, which is what they were written about. The short one
// has tests of its own.
beforeEach(() => localStorage.setItem(MODE_KEY, 'full'));
