import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { STORAGE_KEY } from './achievements/storage'
import { MODE_KEY, SHORT_GOAL, loadMode } from './mode'
import { formableGroupsOnScreen, pinTheScatter, renderApp } from './test-utils'
import { SKIP_KEY } from './greeting'

const groups = (count: number) => Array.from({ length: count }, () => ({
  property: 'insect', concepts: ['ant', 'bee', 'butterfly'],
}));
const save = (key: string, value: unknown) =>
  localStorage.setItem(`properties-game:${key}`, JSON.stringify(value));
const board = ['ant', 'bee', 'ladybug', 'key', 'coin', 'watch', 'snow', 'igloo', 'glacier'];

beforeEach(() => {
  pinTheScatter();
  localStorage.setItem(SKIP_KEY, 'true');
  localStorage.removeItem(MODE_KEY);
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

test('a new player starts on a short game', () => {
  renderApp(<App playChime={() => {}} />);

  expect(screen.getByTestId('goal')).toHaveTextContent(String(SHORT_GOAL));
  expect(screen.queryByTestId('finished')).toBeNull();
});

test('somebody with a whole game under way finds it where they left it', () => {
  save('found', groups(3));
  expect(loadMode()).toBe('full');

  renderApp(<App playChime={() => {}} />);
  expect(screen.getByTestId('found')).toHaveTextContent('3');
  expect(screen.queryByTestId('goal')).toBeNull();
});

test('the last find of a short game ends it, and another one starts clean', async () => {
  const user = userEvent.setup();
  localStorage.setItem(MODE_KEY, 'short');
  save('found:short', groups(SHORT_GOAL - 1));
  save('board:short', board);
  save('achievements', {
    unlocked: [], propertiesFound: ['insect', 'metal'], aliasAnswers: 4, exactAnswers: 5, conceptsFinished: 0, repeats: 0,
  });
  renderApp(<App playChime={() => {}} playFound={() => {}} playReady={() => {}} />);
  expect(screen.queryByRole('dialog')).toBeNull();

  const [group] = formableGroupsOnScreen();
  for (const name of group.concepts) await user.click(screen.getByRole('checkbox', { name }));
  await user.type(screen.getByRole('textbox'), `${group.property}{Enter}`);

  expect(await screen.findByRole('dialog', { name: /run complete/i })).toHaveTextContent(/12 finds/i);

  await user.click(screen.getByRole('button', { name: /play again/i }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('found')).toHaveTextContent('0');
  // What a dozen finds add up to has to carry over, or finding twenty
  // different categories would be out of reach twelve at a time.
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).propertiesFound).toContain('insect');
});

test('going over to the other length and back loses nothing', async () => {
  const user = userEvent.setup();
  localStorage.setItem(MODE_KEY, 'full');
  save('found', groups(5));
  save('found:short', groups(2));
  renderApp(<App playChime={() => {}} />);

  await user.click(screen.getByRole('button', { name: /start over/i }));
  await user.click(screen.getByRole('button', { name: /short game/i }));
  expect(screen.getByTestId('found')).toHaveTextContent('2');

  await user.click(screen.getByRole('button', { name: /start over/i }));
  await user.click(screen.getByRole('button', { name: /whole game/i }));
  expect(screen.getByTestId('found')).toHaveTextContent('5');
});

test('choosing a short game after winning one deals a new one', async () => {
  const user = userEvent.setup();
  localStorage.setItem(MODE_KEY, 'full');
  save('found:short', groups(SHORT_GOAL));
  renderApp(<App playChime={() => {}} />);

  await user.click(screen.getByRole('button', { name: /start over/i }));
  await user.click(screen.getByRole('button', { name: /short game/i }));

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('found')).toHaveTextContent('0');
});
