/** Turns akniga author names "Surname Name" into "Name Surname". */

const PARTICLES = new Set([
  "ван",
  "фон",
  "де",
  "ле",
  "ла",
  "да",
  "ди",
  "дю",
  "дель",
  "дер",
  "дос",
  "эль",
  "аль",
  "ибн",
  "бин",
  "тер",
  "тен",
  "цу",
  "аф",
  "гам",
  // Первые слова двойных фамилий: "Конан Дойл", "Гарсиа Маркес".
  "конан",
  "гарсиа",
  "варгас",
]);

const PATRONYMIC = /(?:ович|евич|ёвич|ич|овна|евна|ёвна|ична|ишна)$/u;
const INITIAL = /^(?:\p{L}{1,2}\.)+$/u;

function isParticle(word: string): boolean {
  return PARTICLES.has(word.toLowerCase());
}

function isPatronymic(word: string): boolean {
  return PATRONYMIC.test(word.toLowerCase());
}

function displayAuthor(name: string): string {
  const trimmed = name.trim();
  if (trimmed === "") return trimmed;
  const tokens = trimmed.split(/\s+/);
  const first = tokens[0];
  if (tokens.length <= 1 || first === undefined) return trimmed;
  if (/\d/.test(trimmed)) return trimmed;
  if (tokens.some((token) => token.toLowerCase() === "и" || token.includes("&"))) return trimmed;
  if (["братья", "сестры"].includes(first.toLowerCase().replace(/ё/g, "е"))) return trimmed;
  if (INITIAL.test(first)) return trimmed;

  // Leading particles belong to the surname: "де Сент-Экзюпери Антуан".
  let start = 0;
  while (start < tokens.length && isParticle(tokens[start] ?? "")) start++;
  if (start > 0) {
    const surname = tokens[start];
    const names = tokens.slice(start + 1);
    if (surname !== undefined && names.length >= 1 && names.length <= 2) {
      return [...names, ...tokens.slice(0, start), surname].join(" ");
    }
  }

  // A trailing particle also belongs to the surname: "Деникен Эрих фон".
  let end = tokens.length;
  while (end > 0 && isParticle(tokens[end - 1] ?? "")) end--;
  if (end < tokens.length) {
    const core = tokens.slice(0, end);
    const particles = tokens.slice(end);
    const surname = core[0];
    if (core.length >= 2 && core.length <= 3 && surname !== undefined) {
      return [...core.slice(1), ...particles, surname].join(" ");
    }
  }

  // Particles between the given names and the surname mean the order is already right.
  for (let i = 1; i < tokens.length - 1; i++) {
    if (!isParticle(tokens[i] ?? "")) continue;
    let after = i;
    while (after < tokens.length - 1 && isParticle(tokens[after] ?? "")) after++;
    if (after === tokens.length - 1) return trimmed;
  }

  if (tokens.length === 2) {
    if (isParticle(first)) return trimmed;
    return `${tokens[1]} ${first}`;
  }
  if (tokens.length === 3) {
    const second = tokens[1] ?? "";
    if (isPatronymic(second)) return trimmed;
    return `${second} ${tokens[2]} ${first}`;
  }
  return trimmed;
}

/** Reorders authors of akniga ("Surname Name") to "Name Surname". */
export function displayAuthors(authors: string[]): string[] {
  const singleWord = authors.some(
    (author) => author.trim().split(/\s+/).filter(Boolean).length === 1,
  );
  if (authors.length > 1 && singleWord) return [...authors];
  return authors.map(displayAuthor);
}
