// Explicit labelled delivery fields are separated before medicine parsing.
// Values are preserved, never generated or translated.
export function deliveryInput(raw) {
  const fields = { customer_name: null, delivery_address: null, notes: [] };
  const text = raw.replace(
    /(^|[;\n])\s*(Customer|Pharmacy|Name|ग्राहक|दुकान|ಗ್ರಾಹಕ|ಅಂಗಡಿ|grahak|angadi|Address|पता|ವಿಳಾಸ|pata|vilasa|Notes|निर्देश|ಸೂಚನೆ|nirdesh|soochane)\s*:\s*([^;\n]+)/giu,
    (_, delimiter, label, value) => {
      const key = label.toLowerCase();
      if (["address", "पता", "ವಿಳಾಸ", "pata", "vilasa"].includes(key))
        fields.delivery_address = value.trim();
      else if (
        ["notes", "निर्देश", "ಸೂಚನೆ", "nirdesh", "soochane"].includes(key)
      )
        fields.notes.push(value.trim());
      else fields.customer_name = value.trim();
      return delimiter;
    },
  );
  return { text, ...fields };
}
