import en from './i18n/en.json'
import fr from './i18n/fr.json'
import { getAllConcepts } from './concepts'
import { checkGuess, isExactLabel, sharedProperties } from './guess'
import type { Wordings } from './guess'
import { resolveGuess } from './round'
import { NEWCOMER, TRIO } from './tour'
import type { Concept } from './types'

const pool = getAllConcepts();
const byName = new Map(pool.map((concept) => [concept.name, concept]));

/** The same wordings the game plays with, built the way the provider builds them. */
function wordingsOf(locale: typeof en | typeof fr): Wordings {
  return Object.fromEntries(
    Object.entries(locale.properties).map(([id, label]) => [
      id,
      { label, aliases: (locale.aliases as Record<string, string[]>)[id] ?? [] },
    ]),
  );
}

function trio(...names: string[]): Concept[] {
  return names.map((name) => {
    const concept = byName.get(name);
    if (!concept) throw new Error(`${name} is not in the pool`);
    return concept;
  });
}

const words = { en: wordingsOf(en), fr: wordingsOf(fr) };

/**
 * Answers a player wrote that the game turned down.
 *
 * Each line is a word somebody typed in front of a board, not a word somebody
 * imagined at a keyboard. The folding in `normalizeAnswer` only drops accents
 * and a trailing "s", so an irregular plural needs saying out loud.
 */
describe('wordings a player reached for', () => {
  test('"cuisine" names the food category', () => {
    expect(checkGuess(trio('bread', 'cake', 'pizza'), 'cuisine', words.fr)).toBe(true);
  });

  test('"volant" names the airborne category', () => {
    expect(checkGuess(trio('ladybug', 'bee', 'butterfly'), 'volant', words.fr)).toBe(true);
  });

  test('"métaux" and "métallurgie" both name the metal category', () => {
    const metal = trio('coin', 'key', 'sword');

    expect(checkGuess(metal, 'métaux', words.fr)).toBe(true);
    expect(checkGuess(metal, 'métallurgie', words.fr)).toBe(true);
  });
});

describe('the money category', () => {
  const members = pool.filter((concept) => concept.properties.includes('money'));

  test('it is in the data, with enough members to be found', () => {
    expect(members.length).toBeGreaterThanOrEqual(3);
  });

  test('it answers to "argent" in French and to "money" in English', () => {
    const three = members.slice(0, 3);

    expect(checkGuess(three, 'argent', words.fr)).toBe(true);
    expect(checkGuess(three, 'money', words.en)).toBe(true);
  });
});

describe('right answers the data used to deny', () => {
  test.each([
    [['moon', 'star', 'planet'], 'espace', 'space'],
    [['firefly', 'bee', 'ant'], 'insecte', 'insect'],
    [['dice', 'chess', 'casino'], 'jeu', 'game'],
    [['diving', 'surfing', 'climbing'], 'sport', 'sport'],
    [['ant', 'bee', 'ladybug'], 'petit', 'small'],
    [['guitar', 'piano', 'violin'], 'instrument', 'instrument'],
    [['butterfly', 'candy', 'kite'], 'couleurs', 'colors'],
  ])('%s', (names, french, english) => {
    expect(checkGuess(trio(...names), french, words.fr)).toBe(true);
    expect(checkGuess(trio(...names), english, words.en)).toBe(true);
  });

  test('whatever the tutorial trio is named for, the newcomer can join it', () => {
    // Otherwise a right answer in the first lesson leads to a drag that can
    // only ever be refused.
    const newcomer = byName.get(NEWCOMER)!;
    for (const property of sharedProperties(trio(...TRIO))) {
      expect(newcomer.properties, property).toContain(property);
    }
  });
});

describe('answers written the way people write', () => {
  const insects = trio('ant', 'bee', 'ladybug');
  const water = trio('rain', 'river', 'waterfall');

  test.each(["l'eau", 'l’eau', 'de l’eau', "C'est de l'eau !", 'Eau.'])('"%s" is water', (guess) => {
    expect(checkGuess(water, guess, words.fr)).toBe(true);
  });

  test.each(['des animaux', 'les insectes', 'Ce sont des insectes'])('"%s" is taken too', (guess) => {
    expect(checkGuess(insects, guess, words.fr)).toBe(true);
  });

  test('and so are English articles', () => {
    expect(checkGuess(insects, 'an insect', words.en)).toBe(true);
    expect(checkGuess(insects, 'the animals', words.en)).toBe(true);
  });

  test.each(['insècte', 'insete', 'inscete', 'insectte'])('"%s" is a slip, not a mistake', (guess) => {
    expect(checkGuess(insects, guess, words.fr)).toBe(true);
  });

  test('a long word is allowed two slips', () => {
    expect(checkGuess(trio('casino', 'circus', 'theater'), 'divertisement', words.fr)).toBe(true);
    expect(checkGuess(trio('casino', 'circus', 'theater'), 'divertisemment', words.fr)).toBe(true);
  });

  test('a short word is not: one letter away is another word', () => {
    expect(checkGuess(water, 'eux', words.fr)).toBe(false);
    expect(checkGuess(trio('hurricane', 'kite', 'tornado'), 'vert', words.fr)).toBe(false);
  });

  test('the name of another category is never read as a slip', () => {
    const light = trio('campfire', 'candle', 'lightning');
    expect(checkGuess(light, 'night', words.en)).toBe(false);
    expect(checkGuess(light, 'light', words.en)).toBe(true);
  });

  test('a slip does not stand in for a category already spent', () => {
    // "night" named exactly is spent; it must not come back as "light".
    const names = ['firefly', 'lantern', 'moon'];
    const outcome = resolveGuess(names, 'night', {
      wordings: words.en, pool, found: [{ property: 'night', concepts: names }],
    });
    expect(outcome.reason).toBe('spent');
  });

  test('a misspelt name still counts as the name, and a synonym still does not', () => {
    expect(isExactLabel('insect', 'insete', words.fr)).toBe(true);
    expect(isExactLabel('insect', 'les insectes', words.fr)).toBe(true);
    expect(isExactLabel('insect', 'bestiole', words.fr)).toBe(false);
  });

  test('"temps" is the weather in front of rain, and time in front of a watch', () => {
    expect(checkGuess(trio('snow', 'rain', 'storm'), 'temps', words.fr)).toBe(true);
    expect(checkGuess(trio('calendar', 'hourglass', 'watch'), 'le temps', words.fr)).toBe(true);
  });
});
