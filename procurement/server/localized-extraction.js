import { cleanDictation } from "../shared/order-input.js";
import { matchMedicines } from "./pharma-match.js";
import { deliveryInput } from "./delivery-input.js";
import { suggestCatalog } from "./catalog-suggestions.js";
import {
  fallbackExtract,
  clarifyStrength,
  exceptionProposal,
  spokenCount,
} from "./extraction.js";
import { confusablePairs } from "./confusables.js";
import {
  canonicalVoice,
  normalizeUnicode,
  voicePhrases,
} from "./language-packs.js";

const maxQuantity = 1_000_000;
const saleUnit = "(strip|tablet|bottle|box|unit)";
const catalogName = (text, product) =>
  [product.name, ...product.aliases].some((name) => {
    const token = normalizeUnicode(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(
      "(?<![\\p{L}\\p{M}\\p{N}])" + token + "(?![\\p{L}\\p{M}\\p{N}])",
      "u",
    ).test(text);
  });

// The existing deterministic parser does catalog/strength resolution. Here we
// only interpret reviewable intent and attach the source words to its results.
function explicitStrength(text, product) {
  if (!product.strength) return true;
  const quantity = parseFloat(product.strength);
  if (!Number.isFinite(quantity)) return false;
  const numeric = String(quantity).replace(".", "\\.");
  if (
    [product.name, ...product.aliases].some((name) =>
      new RegExp(
        "(?<![\\p{L}\\p{N}])" +
          name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
          "\\s+" +
          numeric +
          "(?![\\d.])",
        "u",
      ).test(text),
    )
  )
    return true;
  return new RegExp(
    "(?<![\\w.])" +
      numeric +
      "(?![\\d.]|\\s*(?:strip|tablet|bottle|box|unit)\\b)",
    "u",
  ).test(text);
}
function whyAsked(catalog, ids) {
  return [
    ...new Set(
      confusablePairs(catalog)
        .filter((pair) => pair.product_ids.some((id) => ids.has(id)))
        .map(({ reason }) => reason),
    ),
  ].join(" ");
}

export function extractLocalized(text, catalog, pack, { previous = [], recognitionCatalog = null } = {}) {
  const cleaned = cleanDictation(text);
  const delivery = deliveryInput(cleaned, (fragment) => {
    const canonical = canonicalVoice(fragment, pack);
    return (
      /\b\d+\s*(?:strip|tablet|bottle|box|unit|pack)\b/u.test(canonical) ||
      catalog.some(
        (product) =>
          catalogName(canonical, product) &&
          explicitStrength(canonical, product) &&
          product.strength,
      )
    );
  });
  const draft = {
    items: previous.map((line) => ({ ...line })),
    issues: [],
    removals: [],
    delivery_preference: null,
    additional_instructions: delivery.notes,
    customer_name: delivery.customer_name,
    delivery_address: delivery.delivery_address,
    requires_review: true,
    mode: "deterministic-fallback",
    raw_transcript: text,
    normalized_transcript: canonicalVoice(cleaned, pack),
    warnings: [
      "Review catalog products, quantities and units before confirming.",
    ],
  };
  const issue = (phrase, question) => {
    const recognition = recognitionCatalog && matchMedicines(phrase, recognitionCatalog, undefined, { missingNames: true }).mentions;
    const relevant = recognition?.find((mention) => mention.strength_warning) ??
      recognition?.find((mention) => mention.clarification) ??
      recognition?.[0];
    const known = relevant?.recognized ?? relevant?.candidates ?? [];
    const scoped = recognitionCatalog && new Set(recognitionCatalog.map((product) => product.id));
    const hasKnownName = catalog.some((product) =>
      catalogName(canonicalVoice(phrase, pack), product),
    );
    const numeric =
      !hasKnownName &&
      canonicalVoice(phrase, pack).match(
        /(?<![\p{L}\p{N}])\d{3,}(?![\p{L}\p{N}])/gu,
      );
    const phonetic = suggestCatalog(phrase, catalog);
    const candidates = phonetic.length
      ? phonetic
      : numeric
        ? catalog
            .filter((product) => {
              const strength = product.strength.match(/\d+/)?.[0];
              return (
                strength && numeric.some((token) => token === strength ||
                  (strength.length >= 3 && token.length > 3 && token.includes(strength)))
              );
            })
            .map(({ id, name, strength, pack_size, unit }) => ({
              id,
              name,
              strength,
              pack_size,
              unit,
            }))
        : [];
    const suggested = scoped
      ? [...new Map([
          ...known.filter((item) => scoped.has(item.medicine_id))
            .map((item) => recognitionCatalog.find((product) => product.id === item.medicine_id)),
          ...candidates.filter((item) => scoped.has(item.id)),
        ].map(({ id, name, strength, pack_size, unit }) =>
          [id, { id, name, strength, pack_size, unit }])).values()]
      : candidates;
    draft.issues.push({
      phrase,
      question,
      ...(relevant && {
        recognition: known.filter((item) => item.source !== "DealProof").slice(0, 5),
        ...(relevant.strength_warning && { guidance: relevant.strength_warning }),
      }),
      ...(suggested.length
        ? {
            candidates: suggested,
            question: phonetic.length
              ? "Possible pronunciation or transcription variant. Confirm the exact medicine, strength and pack, then enter quantity in its catalog sale unit. No product or pack conversion was assumed."
              : "The medicine name may be missing from the transcript. Choose an exact catalog SKU and enter its quantity; this number is not a medicine identification.",
          }
        : {}),
    });
  };
  const removalClauses = [];
  let correctionTarget;
  const carried = new Set(previous.map((item) => item.product_id));
  const phrases = [];
  const clauses = delivery.text.replace(
    /(?<=[\p{L}\p{M}\p{N}])\s+(?=(?:ನಂಗೆ|ನನಗೆ)\s)/gu, "; ",
  );
  for (const phrase of voicePhrases(clauses, pack)) {
    // In an order, a trailing spoken 'pack' is a unit needing clarification,
    // not evidence that warehouse packing has happened.
    if (/(?:^|\s)pack$/i.test(phrase.raw))
      phrase.canonical = phrase.canonical.replace(/\bpacked$/, "pack");
    const previous = phrases.at(-1);
    if (
      previous &&
      new RegExp("^\\d+\\s+" + saleUnit + "\\b").test(phrase.canonical) &&
      !new RegExp("\\b" + saleUnit + "\\b").test(previous.canonical) &&
      catalog.some((product) => catalogName(previous.canonical, product))
    ) {
      previous.raw += ", " + phrase.raw;
      previous.canonical += " " + phrase.canonical;
    } else {
      phrases.push(phrase);
    }
  }
  for (const { raw: original, canonical } of phrases) {
    const rawParts = original.split(/\s+and\s+/iu);
    const parts = canonical.split(/\s+and\s+/u);
    for (const [index, part] of parts.entries()) {
      const raw = rawParts.length === parts.length ? rawParts[index] : original;
      const clause = part.trim();
      if (!clause) continue;
      if (/\bremove\b/u.test(clause)) {
        correctionTarget = undefined;
        removalClauses.push({
          raw,
          clause: clause.replace(/\bremove\b/gu, "").trim(),
        });
        continue;
      }
      const base = clause.split(/\bactually\b/u, 1)[0].trim();
      if (base) {
        correctionTarget = undefined;
        const named = catalog.filter((product) => catalogName(base, product));
        if (new Set(named.map((product) => product.name)).size > 1) {
          issue(
            raw,
            "Dictate one product per phrase so the count can be matched to the exact SKU.",
          );
          continue;
        }
        const counts = [
          ...base.matchAll(
            new RegExp("(?<![\\w.,-])(\\d+)\\s*" + saleUnit + "\\b", "gu"),
          ),
        ];
        let count = counts.length === 1 ? counts[0] : null;
        const leading = base.match(
          /^(?:(?:i want|i need|please send|send|need|please|mujhe)\s+)?(\d+)\s+(?:of\s+)?/u,
        );
        const spokenUnits = [
          ...base.matchAll(/\b(strip|tablet|bottle|box|unit|pack)\b/gu),
        ];
        const strengthInsteadOfCount =
          count &&
          named.some(
            (product) =>
              Number(count[1]) === parseFloat(product.strength) &&
              catalogName(base.slice(0, count.index), product),
          );
        if (
          leading &&
          named.length &&
          spokenUnits.length === 1 &&
          (!count || strengthInsteadOfCount)
        ) {
          count = Object.assign([leading[0], leading[1], spokenUnits[0][1]], {
            index: 0,
            front: true,
          });
        }
        const prefix = count ? base.slice(0, count.index).trimEnd() : "";
        const precedingNumber = prefix.match(/(?<![\w.])([0-9]+)$/u);
        const precedingStrength =
          precedingNumber &&
          named.some(
            (product) =>
              [product.strength, product.pack_size].some(
                (measure) => parseFloat(measure) === Number(precedingNumber[1]),
              ) && catalogName(prefix.slice(0, precedingNumber.index), product),
          );
        const validCount =
          count &&
          (!precedingNumber || precedingStrength) &&
          Number(count[1]) > 0 &&
          Number(count[1]) <= maxQuantity &&
          !/(?:[-−–]|\bminus|\bnegative|\bpoint)$/iu.test(prefix) &&
          !named.some(
            (product) =>
              Number(count[1]) === parseFloat(product.strength) &&
              catalogName(prefix, product),
          );
        const identity = validCount
          ? (
              base.slice(0, count.index) +
              " " +
              base.slice(count.index + count[0].length)
            ).trim()
          : base;
        const result = fallbackExtract(
          validCount && named.length
            ? count[1] + " " + count[2] + " of " + identity
            : base,
          catalog,
        );
        if (result.delivery_preference) draft.delivery_preference = raw;
        if (result.additional_instructions.length)
          draft.additional_instructions.push(raw);
        if (
          !named.length &&
          !result.delivery_preference &&
          !result.additional_instructions.length
        ) {
          issue(raw, "Say the exact catalog product and quantity.");
          continue;
        }
        for (const item of result.items) {
          if (!validCount) {
            item.quantity = null;
            item.clarification_required = true;
            item.clarification_question =
              "Specify the missing order quantity with its sale unit; the stated medicine strength is not an order quantity.";
          }
          if (count?.front && validCount) {
            item.quantity = Number(count[1]);
            item.unit = count[2];
            const exact = catalog.find((p) => p.id === item.product_id);
            if (exact && item.unit !== exact.unit) {
              item.clarification_required = true;
              item.clarification_question = `You said ${item.quantity} ${item.unit}. Catalog sale unit is ${exact.unit} (${exact.pack_size}). Confirm a quantity in ${exact.unit}; no pack conversion was applied.`;
            }
          }
          const spoken = base.match(
            /\b(strip|tablet|bottle|box|unit|pack)\b/u,
          )?.[1];
          const resolved = catalog.find((p) => p.id === item.product_id);
          if (!validCount && resolved && explicitStrength(base, resolved)) {
            item.unit = spoken ?? "";
            item.clarification_question =
              "What quantity do you need?" +
              (item.unit !== resolved.unit
                ? ` Catalog sale unit is ${resolved.unit} (${resolved.pack_size}); confirm quantity in ${resolved.unit}. No conversion applied.`
                : "");
          }
          const mentioned = new Set(named.map((product) => product.id));
          const product = catalog.find((entry) => entry.id === item.product_id);
          const missingStrength =
            product && !explicitStrength(identity, product);
          const warning = [
            whyAsked(catalog, mentioned),
            missingStrength && "The medicine strength was not stated.",
          ]
            .filter(Boolean)
            .join(" ");
          const line = {
            ...item,
            evidence: [raw],
            clarification_source: identity,
            ...(product && { catalog_match: missingStrength ? "needs-review" : "exact" }),
            ...(warning && { exact_choice_required: true, why_asked: warning }),
          };
          const previousIndex = item.product_id
            ? draft.items.findIndex(
                (current) => current.product_id === item.product_id,
              )
            : -1;
          if (previousIndex >= 0) {
            if (carried.delete(item.product_id) && validCount) {
              draft.items.splice(previousIndex, 1);
            } else {
              issue(
                raw,
                "This SKU appears more than once. Combine the quantities or dictate an explicit correction.",
              );
              continue;
            }
          }
          draft.items.push(line);
          correctionTarget = line;
        }
      }
      for (const correction of clause.split(/\bactually\b/u).slice(1)) {
        const value = correction
          .trim()
          .replace(/[?。]+$/u, "")
          .trim();
        if (!value) continue; // A trailing tag question has no replacement count.
        const match = value.match(
          new RegExp(
            "^(\\d+)(?:\\s+" +
              saleUnit +
              ")?(?:\\s+(?:bhejo|chahiye|instead)(?:\\s+of\\s+\\d+)?)?$",
          ),
        );
        const line = correctionTarget;
        const count = Number(match?.[1]);
        if (
          !match ||
          !line?.unit ||
          count < 1 ||
          count > maxQuantity ||
          (match[2] && match[2] !== line.unit)
        ) {
          issue(
            raw,
            "Repeat the correction as a single new quantity and the same sale unit.",
          );
          continue;
        }
        (line.corrections ??= []).push({
          before: line.quantity,
          after: count,
          unit: line.unit,
          phrase: raw,
        });
        line.quantity = count;
        if (
          line.product_id &&
          catalog.find((product) => product.id === line.product_id)?.unit ===
            line.unit
        ) {
          line.clarification_required = false;
          line.clarification_question = "";
        }
        if (!line.evidence.includes(raw)) line.evidence.push(raw);
      }
    }
  }

  for (const { raw, clause } of removalClauses) {
    const mentioned = fallbackExtract(clause, catalog).items[0];
    const targets = draft.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) =>
        mentioned?.product_id
          ? item.product_id === mentioned.product_id
          : mentioned?.product_name &&
            mentioned.product_name === item.product_name,
      );
    if (targets.length !== 1 || mentioned?.match_status === "unmatched") {
      issue(
        raw,
        "Clarify which draft line should be removed, or remove it manually.",
      );
      continue;
    }
    const { item, index } = targets[0];
    draft.removals.push({
      index,
      product_name: item.product_name,
      phrase: raw,
    });
  }
  return draft;
}

export function localizedStrength(source, answer, catalog, pack) {
  return clarifyStrength(
    canonicalVoice(source, pack),
    canonicalVoice(answer, pack),
    catalog,
  );
}

export function localizedCount(
  raw,
  catalog,
  kind,
  pack,
  allowPhysical = false,
) {
  const [initial, ...revisions] = canonicalVoice(raw, pack).split(
    /\bactually\b/u,
  );
  const text = initial
    .trim()
    .replace(/[,;.!?…—–]+$/u, "")
    .trim();
  const parsed = spokenCount(text, catalog, kind);
  const result =
    allowPhysical &&
    !parsed.intent &&
    !/\b(?:packed|received)\b/u.test(text) &&
    (!/\bmissing\b/u.test(text) || /\bphysically available\b/u.test(text))
      ? exceptionProposal(text, catalog)
      : parsed;
  let quantity = result.quantity;
  for (const revision of revisions) {
    const value = revision.replace(/^[,;:\s]+|[,;.!?।…\s]+$/gu, "").trim();
    if (!value) continue;
    const match = value.match(new RegExp("^(\\d+)(?:\\s+" + saleUnit + ")?$"));
    const count = Number(match?.[1]);
    if (
      quantity === null ||
      !match ||
      count > maxQuantity ||
      (match[2] && match[2] !== result.unit)
    ) {
      quantity = null;
      break;
    }
    quantity = count;
  }
  if (/\bremove\b/u.test(canonicalVoice(raw, pack))) quantity = null;
  const product = catalog.find((entry) => entry.id === result.product_id);
  const missingStrength = product && !explicitStrength(text, product);
  const warning = missingStrength
    ? "Say the medicine strength."
    : product && whyAsked(catalog, new Set([product.id]));
  return {
    ...result,
    quantity: missingStrength ? null : quantity,
    ...(warning && { why_asked: warning }),
    transcript: raw,
  };
}
