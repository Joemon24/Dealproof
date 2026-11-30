// Only standalone dictation phrases are commands. Never apply destructive
// edits based on words heard by a speech engine.
export function cleanDictation(text) {
  return text
    .replace(/(?<![\p{L}\p{M}\p{N}])(?:clear that(?: original)?|delete that|scratch that)(?![\p{L}\p{M}\p{N}])/giu, " ")
    .replace(/(?<![\p{L}\p{M}\p{N}])new line(?![\p{L}\p{M}\p{N}])/giu, "\n")
    .trim();
}

export function hasOrderText(text) {
  return /[\p{L}\p{N}]/u.test(cleanDictation(text));
}

export function validDeliveryAddress(value) {
  const address = value.trim();
  return address.length >= 8 && address.length <= 600 &&
    /[\p{L}]/u.test(address) &&
    /[\p{L}\p{M}\p{N}]+[^\p{L}\p{M}\p{N}]+[\p{L}\p{M}\p{N}]+/u.test(address);
}
