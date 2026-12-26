const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_MS = 24 * 60 * 60 * 1000;

const WEEKDAY = '(?:sun|mon|tues?|wed|wednes|thu|thurs?|fri|sat|satur)(?:days?)?\\b\\.?';
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?';
const CLOCK = '\\d{1,2}(?::\\d{2})?';
const HALF = '(?:[ap]\\.?m\\b\\.?|o\\s?[\'’‘`]?\\s?clock\\b|sharp\\b)';
const TO = '\\s*(?:-|–|—|to|until|till)\\s*';
const TIME = `(?:${CLOCK}\\s*${HALF}?${TO})?(?:${CLOCK}\\s*${HALF}|noon|midnight)`;
const TIME_OF_DAY = `(?:${CLOCK}${TO})?${CLOCK}\\s+(?:in the (?:morning|afternoon|evening)|at night)\\b`;

// "March 5 miles" and "3/4 cup" are not dates.
const NOT_AMOUNT = '(?!\\s*(?:miles?|feet|inch|inches|acres?|lbs?|pounds?|ounces?|oz|cups?|teaspoons?|tsp|tablespoons?|tbsp|gallons?|quarts?|pints?|minutes?|hours?|days?|weeks?|months?|years?|times?|people|persons?|members?|of us|plants?|species|of|way|price|full)\\b)';

// A number after a comma is another day of the month unless it begins a time, as in "January 9, 1 to 3 pm".
// "January 9 and 10 in the morning" gives two days, and "January 9, 10 in the morning" gives one.
const DAY = '\\d{1,2}(?:st|nd|rd|th)?(?![\\d:/])';
const AND = '(?:\\s*,\\s*(?:and\\s+|&\\s*)?|\\s*&\\s*|\\s+and\\s+)';
const THROUGH = '\\s*(?:-|–|—|to|thru|through)\\s*';
const MORE_DAYS = `(?:(?!\\s*,\\s*${TIME_OF_DAY})(?:${AND}(?!${CLOCK}${THROUGH}${CLOCK})|${THROUGH})(?!${TIME})${DAY})*`;
const NAMED_DATE = new RegExp(
  `(?:\\b(${WEEKDAY})(?:${AND}|${THROUGH}))?(?:\\b(${WEEKDAY}),?\\s+)?\\b(${MONTH})\\s*(${DAY}${MORE_DAYS})${NOT_AMOUNT}(?:,?\\s+(\\d{4})\\b)?(?:,?\\s*\\(?(${WEEKDAY}))?`,
  'gi'
);
const NUMBERED_DATE = new RegExp(
  `(?:\\b(${WEEKDAY}),?\\s+)?\\b(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?(?![\\d/])${NOT_AMOUNT}`,
  'gi'
);

const DAY_FIRST_DATE = new RegExp(
  `(?:\\b(${WEEKDAY}),?\\s+(?:the\\s+)?)?\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})(?!\\s*\\d{1,2}(?!\\d))(?:,?\\s+(\\d{4})\\b)?`,
  'gi'
);

const startsWithCapital = (word) => /^[A-Z]/.test(word);

// "sun", "sat" and "wed" are ordinary words, unless they begin with a capital letter.
const isWeekday = (word) => /day/i.test(word) || startsWithCapital(word);

const indexIn = (names, word) => names.findIndex((name) => name.slice(0, 3).toLowerCase() === word.slice(0, 3).toLowerCase());
const weekdayIndex = (word) => (word && isWeekday(word) ? indexIn(WEEKDAYS, word) : -1);

const isRealDay = (year, month, day) => new Date(year, month, day).getMonth() === month && day > 0;

const daysApart = (a, b) => Math.round((a - b) / DAY_MS);

// Dates without a year mean the nearest one, so December in a January newsletter is the month just past.
const nearestYear = (month, day, near) =>
  [near.getFullYear() - 1, near.getFullYear(), near.getFullYear() + 1]
    .filter((year) => isRealDay(year, month, day))
    .sort((a, b) => Math.abs(daysApart(new Date(a, month, day), near)) - Math.abs(daysApart(new Date(b, month, day), near)))[0];

// Everything that looks like a date, including ones such as February 30, which are pointed out as mistakes.
const createDate = ({ month, day, yearText, ...found }, near) => {
  const year = yearText ? Number(yearText.length === 2 ? `20${yearText}` : yearText) : nearestYear(month, day, near);
  const hasYear = Boolean(yearText);
  return year && isRealDay(year, month, day)
    ? { ...found, date: new Date(year, month, day), hasYear }
    : { ...found, date: null, name: `${MONTHS[month]} ${day}${hasYear ? `, ${year}` : ''}` };
};

// "Saturday and Sunday, January 9 and 10" names a weekday for each date.
// A single weekday belongs to every date except one that follows straight on, as in "Saturday, January 9 and 10".
const nameWeekday = (names, days, i, isRange) => {
  if (names.length > 1) return days.length > 1 ? names[i] : names[1];
  return i > 0 && (isRange || days[i] === days[i - 1] + 1) ? undefined : names[0];
};

// Days are counted upward, so the 7 in "January 13, 7" is a time.
const countUpward = (days) => days.filter((day, i) => days.slice(0, i + 1).every((other, k) => k === 0 || other > days[k - 1]));

const placeOf = ({ 0: text, index }) => ({ index, end: index + text.length });

const findNamedDates = (line, near) =>
  [...line.matchAll(NAMED_DATE)].flatMap((match) => {
    const [, first, second, month, dayText, yearText, after] = match;
    const names = [first, second].filter(Boolean);
    const days = countUpward(dayText.match(/\d{1,2}/g).map(Number));
    const isRange = new RegExp(`\\d(?:st|nd|rd|th)?${THROUGH}\\d`, 'i').test(dayText);
    return days
      .filter((day) => day <= 31)
      .map((day, i) => createDate({
        ...placeOf(match), month: indexIn(MONTHS, month), day, yearText,
        weekday: weekdayIndex(nameWeekday(names.length ? names : [after], days, i, isRange)),
      }, near));
  });

const findDayFirstDates = (line, near, others) =>
  [...line.matchAll(DAY_FIRST_DATE)]
    .filter(({ 2: day, 3: month, index }) =>
      Number(day) <= 31 && startsWithCapital(month) && !others.some((other) => index >= other.index && index < other.end))
    .map((match) => createDate({
      ...placeOf(match), month: indexIn(MONTHS, match[3]), day: Number(match[2]), yearText: match[4], weekday: weekdayIndex(match[1]),
    }, near));

// A bare "1/2" is more often a half than a day in January, which matters where dates are looked for in ordinary text.
const TIME_AFTER = new RegExp(`^[\\s,(]*(?:at\\s+|from\\s+)?(?:${TIME}|${TIME_OF_DAY}|${CLOCK}${THROUGH}${CLOCK})`, 'i');

// With a year, "1-9-2027" can only be a date.
const withSlashes = (line) => line.replace(/\b(\d{1,2})-(\d{1,2})-(20\d\d)\b/g, '$1/$2/$3');

const findNumberedDates = (line, near) =>
  [...withSlashes(line).matchAll(NUMBERED_DATE)]
    .filter(({ 2: month, 3: day, index }) => Number(month) >= 1 && Number(month) <= 12 && Number(day) <= 31 && line[index - 1] !== '/')
    .map((match) => {
      const { end, index } = placeOf(match);
      const [, before, month, day, yearText] = match;
      const isBare = !before && !yearText && !TIME_AFTER.test(line.slice(end));
      return createDate({ index, end, month: Number(month) - 1, day: Number(day), yearText, weekday: weekdayIndex(before), isBare }, near);
    })
    .filter(({ date }) => date);

const SMALL_WORDS = new RegExp(`${MONTH}|\\b(?:in|on|of|the|from|to|through|thru|and|at|am|pm|noon)\\b|[^a-z]`, 'gi');

// "Tuesdays in January (1/5, 1/12)" gives the weekday once, for all the dates that follow it in the same sentence.
const pluralBefore = (line, index) => {
  const sentence = line.slice(0, index).replace(/\b([a-z]{3,5})\.\s/gi, (text, word) => (indexIn(MONTHS, word) >= 0 ? `${word} ` : text)).split(/[.!?;]\s/).at(-1);
  const [last] = [...sentence.matchAll(/\b(?:sun|mon|tues|wednes|thurs|fri|satur)days\b/gi)].slice(-1);
  return last && sentence.slice(last.index + last[0].length).replace(SMALL_WORDS, '').length <= 3 ? weekdayIndex(last[0]) : -1;
};

// "Friday, January 8 & February 12, 2027" gives the weekday first and the year last, for both dates.
const shareWeekdayAndYear = (dates, line) =>
  dates.map((found, i) => {
    if (!found.date) return found;
    const next = dates[i + 1];
    const previous = dates[i - 1];
    const between = (a, b) => line.slice(a.end, b.index);
    const isJoined = previous && /^\s*(?:,|&|and|,\s*and)\s*$/i.test(between(previous, found));
    const weekday = found.weekday >= 0 ? found.weekday : isJoined && previous.weekday >= 0 ? previous.weekday : pluralBefore(line, found.index);
    const sharesYear = !found.hasYear && next?.date && next.hasYear && next.index - found.index < 40 && /^[^.;]*$/.test(between(found, next));
    const yearOf = ({ date }) => date.getFullYear() - (found.date.getMonth() > date.getMonth() ? 1 : 0);
    return sharesYear ? { ...found, weekday, date: new Date(yearOf(next), found.date.getMonth(), found.date.getDate()) } : { ...found, weekday };
  });

const findInLine = (near) => (line) => {
  const named = findNamedDates(line, near);
  const others = [...findDayFirstDates(line, near, named), ...findNumberedDates(line, near)];
  return shareWeekdayAndYear([...named, ...others].sort((a, b) => a.index - b.index), line);
};

const findAll = (text, near) => text.split('\n').flatMap(findInLine(near));

export const findDates = (text, near = new Date()) => findAll(text, near).filter(({ date }) => date);

const WHEN_LABEL = /^\s*(?:when|dates?|day|save the date)\s*:\s*/i;
const WORDS_BEFORE_DATE = /\b(?:(?:sun|mon|tues|wednes|thurs|fri|satur)days?|first|second|third|fourth|last|next|this|every|each)\b/gi;

// "Saturday, January 9, 10 am" and "Tuesdays in January (1/5, 1/12)", but not "We met on January 9".
export function beginsWithDate(line, near = new Date()) {
  const text = line.replace(WHEN_LABEL, '');
  const [first] = findDates(text, near);
  return Boolean(first) && !text.slice(0, first.index).replace(WORDS_BEFORE_DATE, '').replace(SMALL_WORDS, '');
}

const weekdayOf = (date) => WEEKDAYS[date.getDay()];

export const formatDay = (time) => {
  const date = new Date(time);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
};

export const formatDate = (date) => `${formatDay(date)}, ${date.getFullYear()}`;

const describeMistake = ({ date, name, weekday }) => {
  if (!date) return `There is no ${name}.`;
  return weekday >= 0 && weekday !== date.getDay() ? `${formatDate(date)} is a ${weekdayOf(date)}, not a ${WEEKDAYS[weekday]}.` : '';
};

// The dates that cannot be right: what is wrong with each of them, and the words that give it.
export const findWrongDates = (text, near = new Date()) =>
  text.split('\n')
    .flatMap((line) => findInLine(near)(line).map((found) => ({ text: describeMistake(found), words: line.slice(found.index, found.end).trim() })))
    .filter((mistake) => mistake.text);

// Reads the date back in full, so that a wrong day or month is noticed while it is being typed.
export function describeWhen(text, near = new Date()) {
  if (!text.trim()) return { isWrong: false, text: '' };
  const wrong = findWrongDates(text, near);
  if (wrong.length) return { isWrong: true, text: wrong.map((mistake) => mistake.text).join(' ') };
  const dates = findDates(text, near);
  if (!dates.length) return { isWrong: true, text: 'Please give the month and the day, such as January 9.' };
  const [{ date }, ...others] = dates;
  return { isWrong: false, text: others.length ? '' : `That is ${weekdayOf(date)}, ${formatDate(date)}.` };
}
