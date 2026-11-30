// Keep address fragments intact before the medicine parser splits on commas.
const marker =
  /(?<![\p{L}\p{M}\p{N}])(?:(?<address>delivery address|ship to|deliver to|address|डिलीवरी का पता|डिलीवरी पता|पता|ವಿತರಣಾ ವಿಳಾಸ|ವಿಳಾಸ|pata|vilasa)\s*(?::\s*|\s+)|(?<notes>delivery (?:note|instructions?)|notes?|निर्देश|ಸೂಚನೆ|nirdesh|soochane)\s*:\s*|(?<customer>Customer|Pharmacy|Name|ग्राहक|दुकान|ಗ್ರಾಹಕ|ಅಂಗಡಿ|grahak|angadi)\s*:\s*)/giu;
const street =
  /(?<![\p{L}\p{M}])(?:road|street|lane|block|layout|cross|sector|avenue|nagar|main road|गली|सड़क|मार्ग|नगर|रोड|ರಸ್ತೆ|ಬೀದಿ|ನಗರ|ಲೇಔಟ್)(?![\p{L}\p{M}])/iu;
const spokenNote =
  /^\s*(?:leave (?:it |the order )?at|call (?:me|before)|गेट पर छोड़|दरवाज़े पर छोड़|ರಿಸೆಪ್ಶನ್ ನಲ್ಲಿ ಬಿಡಿ)(?:\s|[।.]|$)/iu;
const pin = /(?<!\p{Nd})\p{Nd}{6}\s*[.]?$/u;

export function deliveryInput(raw, looksLikeOrder = () => false) {
  const fields = { customer_name: null, delivery_address: null, notes: [] };
  const address = (value) => {
    fields.delivery_address = [fields.delivery_address, value]
      .filter(Boolean)
      .join(", ");
  };

  const text = raw
    .split(/([;\n!।॥]+|(?<=[\p{L}\p{N}])\.(?=\s))/u)
    .map((chunk) => {
      const matches = [...chunk.matchAll(marker)];
      if (matches.length) {
        let remaining = chunk
          .slice(0, matches[0].index)
          .replace(/(?:\s+and\s*|[, ]+)$/iu, "");
        matches.forEach((match, i) => {
          const end = matches[i + 1]?.index ?? chunk.length;
          let value = chunk
            .slice(match.index + match[0].length, end)
            .trim()
            .replace(/,$/u, "");
          if (!value) return;
          if (match.groups.address) {
            const afterPin =
              /(?<!\p{Nd})\p{Nd}{6}(?!\p{Nd})(?:\s+|,\s*)(?=\S)/u.exec(value);
            if (afterPin) {
              const split = afterPin.index + afterPin[0].length;
              const tail = value.slice(split);
              if (looksLikeOrder(tail) || spokenNote.test(tail)) {
                if (looksLikeOrder(tail)) remaining += "; " + tail;
                else fields.notes.push(tail.trim());
                value = value.slice(0, afterPin.index + 6);
              }
            }
          }
          // If a separate order-like clause follows a delivery field, keep it
          // for review. Even an unknown name with a quantity must stay visible.
          const parts = value.split(/,\s*|\s+and\s+/iu);
          const orderIndex = parts.findIndex((part) => looksLikeOrder(part));
          const delivery = (
            orderIndex < 0 ? value : parts.slice(0, orderIndex).join(", ")
          ).trim();
          if (orderIndex >= 0)
            remaining += "; " + parts.slice(orderIndex).join(", ");
          if (!delivery) return;
          if (match.groups.address) address(delivery);
          else if (match.groups.notes) fields.notes.push(delivery);
          else fields.customer_name = delivery;
        });
        return remaining;
      }

      // An unlabeled address needs both street wording and a standalone PIN.
      // A PIN or free-text location alone is too ambiguous to classify silently.
      const parts = chunk.split(",");
      // Native dictation may omit the comma between an order and a house
      // number. Split only if a medicine remains on the left and the right
      // has a street cue, no order cues, and is followed by a PIN.
      if (parts.some((part) => pin.test(part.trim()))) {
        const first = parts[0];
        const candidates = [
          ...first.matchAll(
            /(?<![\p{L}\p{Nd}])\p{Nd}{1,5}\s+(?=[\p{L}\p{M}])/gu,
          ),
        ];
        const boundary = candidates.find(
          ({ index }) =>
            looksLikeOrder(first.slice(0, index)) &&
            street.test(first.slice(index)) &&
            !looksLikeOrder(first.slice(index)),
        );
        if (boundary)
          parts.splice(
            0,
            1,
            first.slice(0, boundary.index),
            first.slice(boundary.index),
          );
      }
      for (let start = 0; start < parts.length; start++) {
        if (!street.test(parts[start]) || looksLikeOrder(parts[start]))
          continue;
        const end = parts.findIndex(
          (p, i) =>
            i >= start &&
            i - start <= 4 &&
            pin.test(p.trim()) &&
            parts.slice(start, i + 1).every((part) => !looksLikeOrder(part)),
        );
        if (end < 0) continue;
        address(
          parts
            .slice(start, end + 1)
            .join(",")
            .trim(),
        );
        return [...parts.slice(0, start), ...parts.slice(end + 1)].join(",");
      }
      if (spokenNote.test(chunk) && !looksLikeOrder(chunk)) {
        fields.notes.push(chunk.trim());
        return "";
      }
      return chunk;
    })
    .join("");

  return { text, ...fields };
}
