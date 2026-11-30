import { normalizeUnicode } from "./language-packs.js";
const distance = (a, b) => {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        last + (a[i - 1] !== b[j - 1]),
      );
      last = old;
    }
  }
  return row[b.length];
};
const key = (value) => value.replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1");
// Suggestions never become parsed medicine lines. All matching SKUs are offered.
export function suggestCatalog(text, catalog) {
  const words = normalizeUnicode(text).match(/[a-z]{5,}/g) ?? [];
  return catalog
    .filter((product) =>
      [product.name, ...product.aliases].some((name) => {
        const term = normalizeUnicode(name);
        return words.some(
          (word) =>
            word !== term &&
            Math.abs(word.length - term.length) <= 3 &&
            (distance(word, term) <= 2 ||
              (key(word) === key(term) && distance(word, term) <= 3)),
        );
      }),
    )
    .map(({ id, name, strength, pack_size, unit }) => ({
      id,
      name,
      strength,
      pack_size,
      unit,
    }));
}
