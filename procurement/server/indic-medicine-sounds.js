// These five Brahmic blocks share consonant offsets. The key is deliberately
// lossy: use it only to propose spellings for review, never to select an SKU.
const blocks = [0x900, 0xb80, 0xc00, 0xc80, 0xd00];
const consonants = [
  "k",
  "kh",
  "g",
  "gh",
  "ng",
  "ch",
  "chh",
  "j",
  "jh",
  "ny",
  "t",
  "th",
  "d",
  "dh",
  "n",
  "t",
  "th",
  "d",
  "dh",
  "n",
  "n",
  "p",
  "ph",
  "b",
  "bh",
  "m",
  "y",
  "r",
  "r",
  "l",
  "l",
  "l",
  "v",
  "sh",
  "sh",
  "s",
  "h",
];
function simplify(value) {
  return value
    .toLowerCase()
    .replace(/ph/g, "f")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/ck|c|q/g, "k")
    .replace(/x/g, "ks")
    .replace(/w/g, "v")
    .replace(/[aeiouh]/g, "")
    .replace(/(.)\1+/g, "$1");
}
export function latinSounds(term) {
  return /^[a-z]+$/i.test(term) ? simplify(term) : "";
}
export function indicSounds(term) {
  let out = "";
  for (const char of term.normalize("NFC")) {
    const code = char.codePointAt(0);
    const block = blocks.find((start) => code >= start && code < start + 128);
    if (block === undefined) return "";
    const pos = code - block;
    if (pos >= 0x15 && pos <= 0x39) out += consonants[pos - 0x15];
    else if (pos === 2) out += "n";
    else if (block === 0xd00 && pos >= 0x7a && pos <= 0x7f)
      out += ["n", "n", "r", "l", "l", "k"][pos - 0x7a];
  }
  return simplify(out);
}
