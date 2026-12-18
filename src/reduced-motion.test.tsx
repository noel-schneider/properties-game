import { screen } from '@testing-library/react'
import { pinTheScatter, renderApp } from './test-utils'
import Graph from './Graph'
import type { Concept } from './types'

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('a board laid out at once does not pile its bubbles against the wall', () => {
  // The walls were only applied after the last step, so everything that had
  // travelled past them was folded back onto the same few spots.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') || query.includes('portrait'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  pinTheScatter();
  const concepts: Concept[] = Array.from({ length: 38 }, (_, i) => ({
    name: `concept-${i}`, properties: ['thing'],
  }));
  renderApp(<Graph concepts={concepts} selected={[]} found={[]} onToggle={() => {}} />);

  const at = concepts.map(({ name }) =>
    screen.getByLabelText(name).getAttribute('transform')!.match(/-?\d+\.?\d*/g)!.map(Number));
  let hidden = 0;
  for (let i = 0; i < at.length; i++) {
    for (let j = i + 1; j < at.length; j++) {
      // Nearer than one radius: one of the two has its name covered.
      if (Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) < 62) hidden++;
    }
  }
  expect(hidden).toBe(0);
});
