import { CATEGORIES } from './categories.ts';
import type { MappedBuilding } from './buildings.ts';
import { byTime, type CampusEvent } from './events.ts';
import type { Place } from './places.ts';

export function normalizePlaceQuery(value: string): string {
  return value.toLowerCase().replace(/[\s.]+/gu, '');
}

function matchesWord(name: string, query: string): boolean {
  const words = name.split(/\s+/u);
  return words.some((_, index) => normalizePlaceQuery(words.slice(index).join('')).startsWith(query));
}

/** The buildings that aren't part of a place in the directory. */
export function unlistedBuildings(buildings: readonly MappedBuilding[], places: readonly Place[]): MappedBuilding[] {
  const listed = new Set(places.flatMap(({ properties }) => [properties.osm, ...(properties.buildings ?? [])]));
  return buildings.filter(({ osm }) => !listed.has(osm));
}

export function findBuildings(buildings: readonly MappedBuilding[], places: readonly Place[], input: string) {
  if (!buildings.length) return [];
  return findByMapName(unlistedBuildings(buildings, places), input);
}

export function findByMapName<T extends { name: string }>(rows: readonly T[], input: string): T[] {
  const query = normalizePlaceQuery(input);
  if (!query) return [];
  return rows.filter(({ name }) => matchesWord(name, query))
    .sort((a, b) => Number(normalizePlaceQuery(b.name) === query) - Number(normalizePlaceQuery(a.name) === query)
      || a.name.localeCompare(b.name));
}

function matchesSearchTerm({ category, keywords = [] }: Place['properties'], query: string): boolean {
  if (query.length < 3) return false;
  const matches = (term: string) => normalizePlaceQuery(term).startsWith(query);
  return CATEGORIES[category].searchTerms.some(matches) || keywords.some(matches);
}

/** The places that match what was typed: as spelled, or if there are none, the closest ones. */
export function findPlaces(places: readonly Place[], input: string): Place[] {
  const found = findAsSpelled(places, input);
  return found.length > 0 ? found : findByWords(places, input, placeWords);
}

export const EVENT_RESULT_LIMIT = 3;

/**
 * The next few events with this title that haven't ended, soonest first. `keepId` is
 * the highlighted one, which stays even when it has just ended.
 */
export function findEvents(
  events: readonly CampusEvent[],
  input: string,
  now: number,
  { allowTypos = true, keepId }: { allowTypos?: boolean; keepId?: string } = {},
): CampusEvent[] {
  const query = normalizePlaceQuery(input);
  if (!query) return [];
  const upcoming = events.filter((event) => Date.parse(event.end) > now || event.id === keepId);
  const spelled = upcoming.filter(({ title }) => matchesWord(title, query));
  const found = spelled.length || !allowTypos ? spelled : findByWords(upcoming, input, eventWords);
  return found.sort(byTime).slice(0, EVENT_RESULT_LIMIT);
}

function findAsSpelled(places: readonly Place[], input: string): Place[] {
  const query = normalizePlaceQuery(input);
  if (!query) return [];

  const exact: Place[] = [];
  const prefixes: Place[] = [];
  const related: Place[] = [];
  for (const place of places) {
    const { name, name_hi, aliases = [] } = place.properties;
    const candidates = [name, ...(name_hi ? [name_hi] : []), ...aliases];
    const normalizedCandidates = candidates.map(normalizePlaceQuery);
    if (normalizedCandidates.includes(query)) {
      exact.push(place);
      continue;
    }

    const wordMatches = candidates.some(candidate => matchesWord(candidate, query));
    if (wordMatches) {
      prefixes.push(place);
    } else if (matchesSearchTerm(place.properties, query)) {
      related.push(place);
    }
  }
  return [...exact, ...prefixes, ...related];
}

// Short forms that aren't the start of the word they stand for, and other ways to spell a word.
const SAME_WORD: ReadonlyMap<string, string> = new Map([
  ['dept', 'department'],
  ['deptt', 'department'],
  ['engg', 'engineering'],
  ['mgmt', 'management'],
  ['bldg', 'building'],
  ['center', 'centre'],
  ['bhavan', 'bhawan'],
]);
// Words that say nothing about which place is meant.
const FILLER = new Set(['of', 'the', 'and', 'for', 'in', 'at']);

// With fewer letters than this, a typo could turn one word into another.
const MIN_LETTERS_FOR_TYPO = 5;
const MIN_LETTERS_FOR_TWO_TYPOS = 8;

/** Lowercase words, without punctuation. Dots join, as in "A.P.J.". */
function wordsOf(text: string): string[] {
  return text.toLowerCase().replaceAll('.', '').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

interface SearchWords {
  names: string[];
  /** From the keywords and category. These have to be spelled right. */
  terms: string[];
}

// Places don't change while the page is open, so split each one up only once.
const wordsByPlace = new WeakMap<Place, SearchWords>();

function placeWords(place: Place): SearchWords {
  let words = wordsByPlace.get(place);
  if (!words) {
    const { name, name_hi = '', aliases = [], keywords = [], category } = place.properties;
    words = {
      names: [...new Set([name, name_hi, ...aliases].flatMap(wordsOf))],
      terms: [...new Set([...keywords, ...CATEGORIES[category].searchTerms].flatMap(wordsOf))],
    };
    wordsByPlace.set(place, words);
  }
  return words;
}

function eventWords({ title }: CampusEvent): SearchWords {
  return { names: wordsOf(title), terms: [] };
}

/** Finds rows that have every typed word, in any order. Keeps only the ones with the fewest typos. */
function findByWords<T>(rows: readonly T[], input: string, wordsFor: (row: T) => SearchWords): T[] {
  const typed = wordsOf(input)
    .filter((word) => !FILLER.has(word))
    .map((word) => SAME_WORD.get(word) ?? word);
  // One or two letters are the start of too many words to go by.
  if (!typed.some((word) => word.length >= 3)) return [];

  const matches = rows.flatMap((row) => {
    const words = wordsFor(row);
    let typos = 0;
    let notInName = 0;
    for (const word of typed) {
      if (words.names.some((name) => name.startsWith(word))) continue;
      notInName++;
      if (word.length < 3 || !words.terms.some((term) => term.startsWith(word))) typos += typosIn(word, words.names);
    }
    return typos < Infinity ? [{ row, typos, notInName, length: words.names.length }] : [];
  });
  const fewest = Math.min(...matches.map(({ typos }) => typos));
  return matches
    .filter(({ typos }) => typos === fewest)
    // With fewer other words the match is closer: "rajender" is the bhawan before its canteen.
    .sort((a, b) => a.notInName - b.notInName || a.length - b.length)
    .map(({ row }) => row);
}

/** How many typos away the closest name word is. Infinity if they're all too different. */
function typosIn(typed: string, names: string[]): number {
  if (typed.length < MIN_LETTERS_FOR_TYPO || /\p{N}/u.test(typed)) return Infinity;
  return Math.min(...names.map((word) => typosBetween(typed, word)));
}

/**
 * The missing, extra, wrong or swapped letters between a typed word and a real one (edit distance).
 * One is allowed even in an unfinished word. Two only in a long, whole one: "departure" is two
 * away from "departme", the start of "department". The first letter has to be right.
 */
function typosBetween(typed: string, word: string): number {
  if (typed[0] !== word[0] || typed.length > word.length + 2) return Infinity;
  let beforeLast: number[] = [];
  let last = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    for (let j = 1; j <= word.length; j++) {
      const isSame = typed[i - 1] === word[j - 1];
      let typos = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (isSame ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) {
        typos = Math.min(typos, beforeLast[j - 2]! + 1);
      }
      row.push(typos);
    }
    beforeLast = last;
    last = row;
  }
  // `last` now holds the typos against each beginning of the word, and against all of it at the end.
  if (Math.min(...last) <= 1) return 1;
  return last.at(-1) === 2 && typed.length >= MIN_LETTERS_FOR_TWO_TYPOS ? 2 : Infinity;
}
