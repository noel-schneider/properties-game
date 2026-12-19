import type { Concept } from './types'

/** What a single category is called, and what else is accepted for it. */
export interface Wording {
    label: string;
    aliases: string[];
}

/** Every category's wording, in one language. Keyed by the category's id. */
export type Wordings = Record<string, Wording>;

/**
 * What a player puts in front of the word without meaning anything by it.
 *
 * Both languages at once: none of these opens a word the other accepts. Only
 * ever taken off when something is left behind it.
 */
const LEAD_IN = /^(?:c est|ce sont|it is|it s|they are|de la|de l|des|du|d|les|le|la|l|une|un|the|an|a|some) (?=\S)/;

/**
 * Folds a written answer down to a shape worth comparing: no case, no accents,
 * no punctuation, no article, no trailing plural. The player is answering in
 * prose, and "C'est des biomes !" is the same answer as "biome".
 */
export function normalizeAnswer(text: string): string {
    let folded = text
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .replace(/œ/g, 'oe')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();

    // More than one can be stacked up: "c'est de l'eau".
    while (LEAD_IN.test(folded)) folded = folded.replace(LEAD_IN, '');

    return folded.endsWith('s') ? folded.slice(0, -1) : folded;
}

/**
 * How many slips of the finger a word of this length can take and still be
 * read as itself.
 *
 * None under five letters: one letter away from "vent" is "vert", and both
 * are categories. Two only where there is enough left around them to leave no
 * doubt.
 */
function slipsAllowed(word: string): number {
    if (word.length < 5) return 0;
    return word.length < 9 ? 1 : 2;
}

/** Letters missing, added, changed, or two neighbours swapped, at the least. */
function slipsBetween(a: string, b: string): number {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) rows[0][j] = j;

    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const change = a[i - 1] === b[j - 1] ? 0 : 1;
            rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + change);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
            }
        }
    }

    return rows[a.length][b.length];
}

/**
 * Whether an answer is this word with a slip in it.
 *
 * The first letter has to be right. People seldom miss it, and it is what
 * keeps "fight" from passing for "light".
 */
function isSlipOf(answer: string, word: string): boolean {
    return answer[0] === word[0] && slipsBetween(answer, word) <= slipsAllowed(word);
}

/** Every way of naming a category, folded like an answer. */
function acceptedFor(wording: Wording | undefined): string[] {
    return wording ? [wording.label, ...wording.aliases].map(normalizeAnswer) : [];
}

/** The properties every one of these concepts has. */
export function sharedProperties(concepts: Concept[]): string[] {
    if (concepts.length === 0) return [];

    const [first, ...rest] = concepts;
    return first.properties.filter((property) =>
        rest.every((concept) => concept.properties.includes(property)),
    );
}

/**
 * The shared property the written answer names, if any, accepting the aliases
 * declared for that property, and a slip of the finger in either.
 */
export function matchedProperty(
    concepts: Concept[],
    guess: string,
    wordings: Wordings,
): string | undefined {
    const answer = normalizeAnswer(guess);
    if (answer === '') return undefined;

    const shared = sharedProperties(concepts);
    const exact = shared.find((property) => acceptedFor(wordings[property]).includes(answer));
    if (exact !== undefined) return exact;

    // A word that names some other category was meant. "night" in front of
    // three lights is a wrong answer, not a misspelt right one.
    if (Object.values(wordings).some((wording) => acceptedFor(wording).includes(answer))) return undefined;

    return shared.find((property) =>
        acceptedFor(wordings[property]).some((word) => isSlipOf(answer, word)),
    );
}

/**
 * Whether the answer was the category's own name rather than a paraphrase.
 *
 * The name is whichever the language being played uses, so a French player
 * answering "nature" has named it exactly, and one answering "biome" has not.
 */
export function isExactLabel(property: string, guess: string, wordings: Wordings): boolean {
    const wording = wordings[property];
    if (wording === undefined) return false;

    const answer = normalizeAnswer(guess);
    const label = normalizeAnswer(wording.label);
    if (answer === label) return true;

    // Misspelt, it is still the name — unless it is a synonym spelt right.
    return isSlipOf(answer, label) && !acceptedFor(wording).includes(answer);
}

/**
 * Whether the written answer names a property that all the selected concepts
 * share.
 */
export function checkGuess(concepts: Concept[], guess: string, wordings: Wordings): boolean {
    return matchedProperty(concepts, guess, wordings) !== undefined;
}
