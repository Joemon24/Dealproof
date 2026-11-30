import { hasOrderText, validDeliveryAddress } from "../../shared/order-input.js";
const whole = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max;

export function orderReviewErrors({
  rows,
  issues,
  address,
  notes,
  text,
  supplier,
  listings,
  catalog,
  reviewed,
  stockState,
  requireConfirmation = false,
}) {
  const errors = {};
  if (!supplier) errors["order-supplier"] = "Choose a supplier.";
  if (!hasOrderText(text)) errors["order-transcript"] = "Enter or say your order.";
  if (text.length > 10000)
    errors["order-transcript"] = "Keep your order under 10,000 characters.";
  issues.forEach((_, index) => {
    errors[`issue-${index}`] = "Choose what these words mean.";
  });
  if (!rows.length) errors["add-medicine"] = "Add at least one medicine.";
  if (rows.length > 100)
    errors["add-medicine"] = "Send up to 100 medicines per order.";
  if (stockState !== "ready" && supplier)
    errors["retry-listings"] =
      stockState === "loading"
        ? "Wait while we check the supplier’s prices."
        : "Could not load the supplier’s prices. Try again.";
  const products = new Map(catalog.map((product) => [product.id, product]));
  const prices = new Map(
    listings.map((row) => [row.product_id, row.price_paise]),
  );
  const seen = new Set();
  rows.forEach((row, index) => {
    const product = products.get(row.product_id);
    const id = `medicine-${index}`;
    if (!product) errors[id] = "Choose a medicine.";
    else if (seen.has(row.product_id))
      errors[id] =
        "This medicine appears twice. Combine the quantities in one row.";
    else if (stockState === "ready" && !prices.has(row.product_id))
      errors[id] =
        "This supplier does not list this medicine. Choose another listed medicine.";
    else if (
      stockState === "ready" &&
      !whole(prices.get(row.product_id), 0, 100000000)
    )
      errors[id] =
        "This medicine has no valid price. Ask your supplier to update it.";
    if (product) seen.add(row.product_id);
    if (product && product.unit !== row.unit)
      errors[`unit-${index}`] =
        `Choose ${product.unit} and enter the quantity again.`;
    if (row.quantity == null || row.quantity === "")
      errors[`quantity-${index}`] = "Enter the quantity.";
    else if (!whole(row.quantity, 1, 1000000))
      errors[`quantity-${index}`] =
        "Enter a whole quantity from 1 to 1,000,000.";
  });
  if (!address.trim())
    errors["delivery-address"] = "Enter your delivery address.";
  else if (address.trim().length > 600)
    errors["delivery-address"] =
      "Keep the delivery address under 600 characters.";
  else if (!validDeliveryAddress(address))
    errors["delivery-address"] =
      "Enter a delivery address with a building, street or area.";
  if (notes.length > 2000)
    errors["delivery-notes"] = "Keep delivery notes under 2,000 characters.";
  if (requireConfirmation && !reviewed)
    errors["review-confirmed"] = "Please confirm your order.";
  return errors;
}

export function focusReviewError(errors) {
  requestAnimationFrame(() => {
    const fields = Object.keys(errors)
      .map((id) => document.getElementById(id))
      .filter((field) => field && !field.disabled);
    fields.sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    const field = fields[0];
    if (field) {
      const disclosure = field.closest("details");
      if (disclosure) disclosure.open = true;
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: "center" });
    }
  });
}
