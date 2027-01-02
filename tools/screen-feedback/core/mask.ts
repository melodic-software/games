const fewestRandomLetters = 16;
const longestRandomPiece = 3;
const fewestRandomNumbers = 3;

const mailAddress =
  /(?<![^\s"<>(),;:=&?#/@])('?)([^\s"<>(),;:=&?#/@]+(?:@|%40)(?!https?:\/\/)[^\s"'<>(),;:=&?#/@]*[\p{L}\p{N}\]])/gu;
const packageWithVersion = /^[\w.+-]+@\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const pictureForDenseScreen = /^[\w.-]+@\d{1,2}x\.(?:png|jpe?g|gif|webp|avif|svg)$/;
const jsonWebToken = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g;
const keyOfKnownMaker = /\b(?:sk|pk|rk|ghp|gho|ghu|ghs|github_pat|glpat|xox[abprs])[_-][\w-]{8,}/g;
const amazonKey = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g;
const signInTicket = /\b(?:ST|PT|TGT)-\d+-[\w.-]+/g;
const opensSomething = [jsonWebToken, keyOfKnownMaker, amazonKey, signInTicket];
const uuid = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi;
const longHex = /\b(?=[a-f]*\d)(?=\d*[a-f])[\da-f]{32,}\b/gi;
const cardNumber = /(?<![\d.])\d{4}([ -])\d{4,6}\1\d{4,5}(?:\1\d{1,4})?(?!\d)/g;
const longNumber = /(?<!\d\.)(?<!\d)\d{9,}/g;
const fileWithHash =
  /(?<![\w.-])[\w.-]{1,80}?[.-]\w{8,32}\.(?:chunk\.)?(?:[cm]?js|css|map|wasm)\b/g;
const run = /[\w+=-]+/g;
const piece = /[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g;
const number = /\d+/g;

const isRandom = (part: string): boolean =>
  /^\d{4,}$/.test(part) ||
  part.length < (part.match(piece)?.length ?? 0) * longestRandomPiece ||
  (part.match(number)?.length ?? 0) >= fewestRandomNumbers;
const isToken = (text: string): boolean =>
  /[a-z]/i.test(text) &&
  text
    .split(/[_+=-]+/)
    .filter(isRandom)
    .reduce((letters, part) => letters + part.length, 0) >= fewestRandomLetters;

const without = (text: string, shapes: readonly RegExp[], veil: string): string =>
  shapes.reduce((now, shape) => now.replaceAll(shape, veil), text);
const withoutRandom = (text: string, veil: string): string =>
  without(text, [longHex, longNumber], veil).replaceAll(run, (one) => (isToken(one) ? veil : one));

const withoutPeople = (text: string, veil: string): string =>
  text.replaceAll(mailAddress, (whole, quote: string, one: string) =>
    packageWithVersion.test(one) || pictureForDenseScreen.test(one) ? whole : `${quote}${veil}`,
  );

export const withoutKeys = (text: string, veil: string): string =>
  without(text, opensSomething, veil);

export function masked(text: string, veil = "…"): string {
  const known = [...opensSomething, uuid, cardNumber];
  const rest = without(withoutPeople(text, veil), known, veil);
  const files = rest.match(fileWithHash) ?? [];
  return rest
    .split(fileWithHash)
    .map((between, at) => withoutRandom(between, veil) + (files[at] ?? ""))
    .join("");
}
export const withoutTyped = (text: string, typed: readonly string[], veil = "…"): string =>
  typed
    .toSorted((one, other) => other.length - one.length)
    .flatMap((words) => [words, encodeURIComponent(words.toWellFormed())])
    .reduce((now, words) => now.replaceAll(words, veil), text);
