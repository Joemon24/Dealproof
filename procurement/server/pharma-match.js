import { indicSounds, latinSounds } from "./indic-medicine-sounds.js";
// DealProof port of the archive's span-based pharma matcher. All offsets are
// JavaScript UTF-16 offsets into the original input. Reference IDs cannot be ordered.
import { medicineReferences, referenceNames, spokenNameHints } from "./medicine-reference.js";
import { readFileSync } from "node:fs";
import { catalogAliases, normalizeUnicode } from "./language-packs.js";
const references = JSON.parse(
  readFileSync(new URL("./rxnorm-tablets.json", import.meta.url)),
);
const commonAliases = {
  acetaminophen:
    "paracetamol पैरासिटामोल ಪ್ಯಾರಾಸಿಟಮಾಲ್ பாராசிட்டமால் പാരസെറ്റമോൾ పారాసిటమాల్",
  "metformin hydrochloride":
    "metformin मेटफॉर्मिन ಮೆಟ್ಫಾರ್ಮಿನ್ மெட்ஃபார்மின் മെറ്റ്ഫോർമിൻ మెట్‌ఫార్మిన్",
  amlodipine: "एम्लोडिपिन ಅಮ್ಲೋಡಿಪಿನ್ அம்லோடிபின் ആംലോഡിപിൻ ఆమ్లోడిపిన్",
  ibuprofen: "आइबुप्रोफेन ಐಬುಪ್ರೊಫೆನ್ ஐபுப்ரோஃபென் ഐബുപ്രോഫെൻ ఐబుప్రోఫెన్",
  atorvastatin:
    "एटोरवास्टेटिन ಅಟೋರ್ವಾಸ್ಟಾಟಿನ್ அடோர்வாஸ்டாட்டின் അറ്റോർവാസ്റ്റാറ്റിൻ అటోర్వాస్టాటిన్",
};
function add(index, terms, item) {
  for (const term of new Set(terms.map(normalizeUnicode))) {
    if (!term) continue;
    if (!index.has(term)) index.set(term, []);
    index.get(term).push(item);
  }
}
const reference = new Map();
for (const [id, name] of references) {
  const [, drug, strength] = /^(.*?) ([\d.]+ (?:MG|MCG|UNT)) Oral Tablet$/.exec(
    name,
  );
  add(
    reference,
    [drug, ...(commonAliases[drug.toLowerCase()] ?? "").split(" ")],
    {
      medicine_id: "rxnorm:" + id,
      name,
      identity: drug,
      strength: strength.toLowerCase(),
      source: "RxNorm",
    },
  );
}
for (const record of medicineReferences) {
  const strengthLabel = record.strengths.join(", ");
  const source = record.source === "pdf" ? "PDF reference" : "Supplement reference";
  const item = {
    medicine_id: record.id,
    name: record.generic_name,
    identity: referenceNames(record)[0],
    strength: "",
    strengths: record.strengths,
    strength_label: strengthLabel,
    source,
    verified: false,
    human_review: Boolean(record.controlled),
  };
  add(reference, referenceNames(record), item);
  for (const [index, brand] of record.brands.entries()) {
    const embedded = /(?:^|[ -])(\d+(?:\.\d+)?)$/.exec(brand)?.[1];
    const brandStrength =
      embedded && record.strengths.find((s) => s === embedded + "mg");
    const base = brandStrength ? brand.slice(0, -embedded.length).trimEnd() : brand;
    add(reference, [base, brand], {
      ...item,
      medicine_id: record.id + ":brand:" + index,
      name: brand + " · " + record.generic_name,
      brand,
      identity: base,
      strength: brandStrength ? embedded + " mg" : "",
      strength_label: brandStrength || "",
      strengths: brandStrength ? [brandStrength] : [],
    });
  }
}
const aspirin = reference.get("ecosprin")?.find((item) => item.brand === "Ecosprin");
if (aspirin) add(reference, ["ecosprin", "ecosprin 75"], {
  ...aspirin,
  medicine_id: aspirin.medicine_id + ":75",
  name: "Ecosprin 75 · " + aspirin.name.split(" · ")[1],
  strength: "75 mg",
  strengths: ["75mg"],
  strength_label: "75mg",
});

const byId = new Map([...reference.values()].flat()
  .map((item) => [item.medicine_id, item]));

export function referenceCandidate(id) {
  return byId.get(id);
}

// Single edit (including a transposition) for short words; up to two for long words.
function similarity(a, b) {
  const size = Math.max(a.length, b.length);
  const limit = size >= 8 ? 2 : 1;
  if (
    Math.abs(a.length - b.length) > limit ||
    Math.min(a.length, b.length) < 5 ||
    size > 60
  )
    return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i),
    older;
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    if (Math.min(...row) > limit) return 0;
    older = prev;
    prev = row;
  }
  return prev[b.length] <= limit ? 1 - prev[b.length] / size : 0;
}
const sounds = new Map();
for (const term of reference.keys()) {
  // Retain the full salt and strength on each candidate.
  const key = latinSounds(
    term.replace(/ (?:hydrochloride|sodium|potassium|calcium)$/, ""),
  );
  if (key.length < 4) continue;
  if (!sounds.has(key)) sounds.set(key, []);
  sounds.get(key).push(term);
}
const fuzzyBuckets = new Map();
for (const term of reference.keys()) {
  const bucket = term.slice(0, 1);
  if (!fuzzyBuckets.has(bucket)) fuzzyBuckets.set(bucket, []);
  fuzzyBuckets.get(bucket).push(term);
}
// Observed forms from Hindi dictation. These are hints for the name matcher,
// not normalization aliases: “दो” still means two to the order parser.
const incompleteNames = new Map(
  ["do", "दो", "do log", "दो लोग", "दोलोग"].map((term) => [
    normalizeUnicode(term),
    { brand: "dolo", strength: "650", score: 0.65 },
  ]),
);

export function matchMedicines(transcript, products, confidence, { missingNames = false } = {}) {
  const stock = new Map();
  for (const p of products) {
    const scripts = catalogAliases.products[p.name] ?? {};
    add(
      stock,
      [
        p.name,
        ...p.aliases.filter((a) => a === p.name.toLowerCase()),
        ...Object.values(scripts).flat(),
      ],
      {
        medicine_id: p.id,
        name: [p.name, p.strength, p.formulation].filter(Boolean).join(" "),
        strength: normalizeUnicode(p.strength),
        source: "DealProof",
      },
    );
  }
  const tokens = [...transcript.matchAll(/[\p{L}\p{M}\u200c\u200d]+/gu)];
  const mentions = [];
  for (let i = 0; i < tokens.length; i++) {
    let start = tokens[i].index;
    let end = start + tokens[i][0].length,
      term = normalizeUnicode(tokens[i][0]);
    for (let width = Math.min(6, tokens.length - i); width > 1; width--) {
      const last = tokens[i + width - 1],
        stop = last.index + last[0].length;
      const multi = normalizeUnicode(transcript.slice(start, stop));
      if (
        reference.has(multi) ||
        spokenNameHints.has(multi) ||
        stock.has(multi) ||
        (incompleteNames.has(multi) &&
          /^\s*[\p{Nd}]/u.test(transcript.slice(stop)))
      ) {
        term = multi;
        end = stop;
        i += width - 1;
        break;
      }
    }
    if (start && /[\p{L}\p{M}\p{N}]/u.test(transcript[start - 1])) continue;
    const ranked = new Map();
    const collect = (key, score) => {
      for (const result of [
        ...(stock.get(key) ?? []),
        ...(reference.get(key) ?? []),
      ]) {
        if ((ranked.get(result.medicine_id)?.score ?? 0) < score)
          ranked.set(result.medicine_id, { ...result, score });
      }
    };
    collect(term, 1);
    const hint = spokenNameHints.get(term);
    if (hint) collect(hint, 0.82);
    if (!ranked.size && term.length >= 5 && term.length <= 60) {
      for (const key of new Set([
        ...stock.keys(),
        ...(fuzzyBuckets.get(term[0]) ?? []),
      ])) {
        const score = similarity(key, term);
        if (score >= 0.76) collect(key, score);
      }
      for (const key of sounds.get(indicSounds(term) || latinSounds(term)) ?? [])
        collect(key, 0.76);
    }
    const rest = transcript.slice(end);
    const m =
      /^\s*([\p{Nd}]+(?:\.[\p{Nd}]+)?)\s*(mcg|mg|ml|g|μg|µg|unt)?(?![\p{L}\p{M}\p{N}.])/iu.exec(
        rest,
      );
    let strength = "";
    if (
      m &&
      !/^\s*(?:strips?|boxes|packs?|bottles?)\b/i.test(rest.slice(m[0].length))
    ) {
      strength =
        normalizeUnicode(m[1]) +
        " " +
        (m[2]?.toLowerCase().replace(/[µμ]g/, "mcg") ?? "");
      end += m[0].trimEnd().length;
    }
    // Whisper sometimes renders the first syllable as the digit 2 instead of “दो”.
    const numericPrefix =
      term === "लोग" &&
      /(?<![\p{L}\p{M}\p{N}])[2२]\s+$/u.exec(transcript.slice(0, start));
    const incomplete = incompleteNames.get(numericPrefix ? "दो लोग" : term);
    if (
      !ranked.size &&
      incomplete &&
      strength.split(" ")[0] === incomplete.strength
    ) {
      for (const entry of stock.get(incomplete.brand) ?? []) {
        if (
          strength === entry.strength ||
          strength === entry.strength.split(" ")[0] + " "
        ) {
          ranked.set(entry.medicine_id, { ...entry, score: incomplete.score });
        }
      }
      if (numericPrefix && ranked.size) start = numericPrefix.index;
    }
    if (!ranked.size) continue;
    const priority = (item) =>
      item.source === "DealProof" ? 0 : !strength && item.verified === false ? 1 : 2;
    const names = [...ranked.values()].sort(
      (a, b) =>
        b.score - a.score ||
        priority(a) - priority(b) ||
        a.name.localeCompare(b.name),
    );
    const candidates = names.filter((item) => {
      if (!strength) return true;
      const value = strength.trim().replace(/\s+/g, "");
      return [item.strength, ...(item.strengths ?? [])].some((measure) => {
        const canonical = normalizeUnicode(measure).replace(/\s+/g, "");
        return strength.endsWith(" ")
          ? /^\d+(?:\.\d+)?/.exec(canonical)?.[0] === value
          : canonical === value;
      });
    });
    const strengthNeedsReview = Boolean(strength && !candidates.length);
    const exactStock = candidates.filter((item) =>
      item.source === "DealProof" && item.score === 1,
    );
    const exactReference = candidates.filter((item) =>
      item.source === "RxNorm" && item.score === 1,
    );
    const exact = exactStock.length ? exactStock : exactReference;
    const selected =
      exact.length === 1 &&
      strength &&
      (confidence ?? 1) >= 0.85
        ? exact[0].medicine_id
        : null;
    mentions.push({
      start,
      end,
      spoken_text: transcript.slice(start, end),
      candidates: candidates.slice(0, 24),
      ...(strengthNeedsReview && {
        strength_warning: "Check whether " + strength.trim() +
          " is the strength or the quantity. No matching strength was found.",
        recognized: names.slice(0, 5),
      }),
      selected_medicine_id: selected || null,
      requires_confirmation: !selected,
    });
  }
  for (const occurrence of (missingNames ? transcript : "").matchAll(/(?<![\p{L}\p{M}\p{N}])\p{Nd}{3}(?![\p{L}\p{M}\p{N}.])/gu)) {
    const start = occurrence.index;
    const end = start + occurrence[0].length;
    if (mentions.some((mention) => start < mention.end && end > mention.start)) continue;
    if (/^\s*(?:strips?|boxes|tablets?|bottles?|packs?)\b/i.test(transcript.slice(end))) continue;
    const value = normalizeUnicode(occurrence[0]);
    const candidates = [...new Map([...stock.values()].flat()
      .filter((item) => item.strength.split(" ")[0] === value)
      .map((item) => [item.medicine_id, { ...item, score: 0.55 }])).values()];
    if (candidates.length) mentions.push({
      start, end, spoken_text: occurrence[0], candidates,
      clarification: "Which medicine did you mean? Check the name and strength on the pack.",
      selected_medicine_id: null, requires_confirmation: true,
    });
  }
  mentions.sort((a, b) => a.start - b.start);
  let corrected = transcript;
  for (const m of [...mentions].reverse())
    if (m.selected_medicine_id)
      corrected =
        corrected.slice(0, m.start) +
        m.candidates.find((item) => item.medicine_id === m.selected_medicine_id).name +
        corrected.slice(m.end);
  return {
    original_transcript: transcript,
    corrected_transcript: corrected,
    mentions,
    requires_confirmation: true,
  };
}
