import React, { useState } from "react";
import { formatMoney } from "../../shared/money.js";

export function fieldFeedback(id, message) {
  return {
    id,
    "aria-invalid": message ? true : undefined,
    "aria-describedby": message ? id + "-error" : undefined,
  };
}
export function FieldError({ id, message }) {
  return message ? (
    <small id={id + "-error"} className="field-error">
      {message}
    </small>
  ) : null;
}

function UnclearWords({ issue, index, error, catalog, resolve }) {
  const [kind, setKind] = useState("");
  const [productId, setProductId] = useState("");
  const [attempted, setAttempted] = useState(false);
  const id = `issue-${index}`;
  const message = !kind
    ? error || (attempted ? "Choose what these words mean." : "")
    : "";
  const medicineError =
    attempted && kind === "medicine" && !productId ? "Choose a medicine." : "";
  const suggested = new Set(issue.candidates?.map((p) => p.id));
  return (
    <div className="unclear-words">
      <strong>“{issue.phrase}”</strong>
      <p>{issue.guidance ?? issue.question}</p>
      {issue.candidates?.length > 0 && (
        <p>Check the pack. Possible catalog match: {issue.candidates[0].name} {issue.candidates[0].strength}.</p>
      )}
      {issue.recognition?.slice(0, 1).map((match) => (
        <p key={match.medicine_id}>
          Recognized name: {match.name}.
          {match.strength_label && " Reference strengths: " + match.strength_label + "."}
          {match.human_review && " Human review required."}
        </p>
      ))}
      <label>
        What do these words mean?
        <select
          {...fieldFeedback(id, message)}
          onChange={(e) => setKind(e.target.value)}
          value={kind}
        >
          <option value="">Choose what this means</option>
          <option value="medicine">Medicine</option>
          <option value="address">Delivery address</option>
          <option value="note">Delivery note</option>
          <option value="omit">Not needed</option>
        </select>
        <FieldError id={id} message={message} />
      </label>
      {kind === "medicine" && (
        <label>
          Medicine
          <select
            {...fieldFeedback(id + "-medicine", medicineError)}
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
          >
            <option value="">Choose a medicine</option>
            {catalog
              .slice()
              .sort(
                (a, b) =>
                  Number(suggested.has(b.id)) - Number(suggested.has(a.id)),
              )
              .map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name} {p.strength} · {p.pack_size}
                </option>
              ))}
          </select>
          <FieldError id={id + "-medicine"} message={medicineError} />
        </label>
      )}
      {kind === "omit" && (
        <small>These words stay in your original order text.</small>
      )}
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setAttempted(true);
          if (!kind || (kind === "medicine" && !productId)) {
            document.getElementById(!kind ? id : id + "-medicine")?.focus();
            return;
          }
          resolve(issue, kind, productId);
        }}
      >
        Apply choice
      </button>
    </div>
  );
}

export default function OrderReview({
  rows,
  issues,
  catalog,
  listing,
  errors,
  change,
  remove,
  add,
  resolve,
  stockState,
  reloadStock,
  address,
  notes,
  setAddress,
  setNotes,
  reviewed,
  setReviewed,
  confirming,
  continueOrder,
  submitOrder,
  back,
  busy,
  recording,
}) {
  const total = rows.reduce((sum, row) => {
    const stock = listing(row.product_id);
    const unitMatches = catalog.some(
      (product) => product.id === row.product_id && product.unit === row.unit,
    );
    return (
      sum +
      (stock &&
      unitMatches &&
      Number.isInteger(row.quantity) &&
      row.quantity > 0
        ? stock.price_paise * row.quantity
        : 0)
    );
  }, 0);
  const count = Math.max(issues.length, Object.keys(errors).length);
  const problem = (id) => <FieldError id={id} message={errors[id]} />;
  return (
    <section className="panel order-review">
      <h2 id="order-review-title" tabIndex={-1}>
        Check your medicines
      </h2>
      {!!issues.length && (
        <div className="review-issues">
          <h3>Help us understand these words</h3>
          {issues.map((issue, index) => (
            <UnclearWords
              key={issue.reviewId ?? index}
              {...{ issue, index, catalog, resolve }}
              error={errors[`issue-${index}`]}
            />
          ))}
        </div>
      )}
      {(stockState === "error" || stockState === "loading") && (
        <div>
          {stockState === "error" ? (
            <button
              type="button"
              id="retry-listings"
              className="secondary"
              onClick={reloadStock}
              aria-describedby="retry-listings-error"
            >
              Try loading supplier prices again
            </button>
          ) : (
            <p role="status" id="retry-listings" tabIndex={-1}>
              Checking the supplier’s prices…
            </p>
          )}
          {problem("retry-listings")}
        </div>
      )}
      {rows.map((row, index) => {
        const product = catalog.find((p) => p.id === row.product_id);
        const stock = listing(row.product_id);
        const mismatch = product && row.unit !== product.unit;
        const id = `medicine-${index}`,
          quantityId = `quantity-${index}`,
          unitId = `unit-${index}`;
        return (
          <div className="review-line" key={index}>
            <div>
              <label htmlFor={id}>{`Medicine ${index + 1}`}</label>
              <select
                {...fieldFeedback(id, errors[id])}
                value={row.product_id ?? ""}
                onChange={(e) => {
                  const next = catalog.find((p) => p.id === e.target.value);
                  change(index, {
                    ...next,
                    product_id: next?.id,
                    unit: next?.unit,
                    quantity: row.unit === next?.unit ? row.quantity : null,
                    clarification_required: false,
                    why_asked: undefined,
                    catalog_match: undefined,
                  });
                }}
              >
                <option value="">Choose a medicine</option>
                {catalog.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name} {p.strength} · {p.pack_size}
                  </option>
                ))}
              </select>
              {problem(id)}
              {row.catalog_match === "needs-review" && <small>Confirm the exact medicine and strength.</small>}
            </div>
            <div>
              {mismatch && (
                <div className="review-unit">
                  <label htmlFor={unitId}>Order unit</label>
                  <select
                    {...fieldFeedback(unitId, errors[unitId])}
                    value={row.unit || ""}
                    onChange={(e) =>
                      change(index, { unit: e.target.value, quantity: null })
                    }
                  >
                    <option value={row.unit || ""}>
                      {row.unit || "Choose a unit"}
                    </option>
                    <option value={product.unit}>
                      {product.unit} · {product.pack_size}
                    </option>
                  </select>
                  {problem(unitId)}
                </div>
              )}
              <label htmlFor={quantityId}>
                Quantity{row.unit ? ` (${row.unit})` : ""}
              </label>
              <input
                {...fieldFeedback(quantityId, errors[quantityId])}
                type="number"
                min="1"
                max="1000000"
                step="1"
                value={row.quantity ?? ""}
                onChange={(e) =>
                  change(index, {
                    quantity:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
              {problem(quantityId)}
            </div>
            <dl className="review-price">
              <div>
                <dt>Available</dt>
                <dd>{stock ? stock.available : "—"}</dd>
              </div>
              <div>
                <dt>Unit price</dt>
                <dd>{stock ? formatMoney(stock.price_paise) : "—"}</dd>
              </div>
              <div>
                <dt>Amount</dt>
                <dd>
                  {stock && !mismatch && row.quantity > 0
                    ? formatMoney(stock.price_paise * row.quantity)
                    : "—"}
                </dd>
              </div>
            </dl>
            <button
              type="button"
              className="secondary review-remove"
              onClick={() => remove(index)}
              aria-label={`Remove medicine ${index + 1}`}
            >
              Remove
            </button>
            {row.evidence?.length ||
            row.why_asked ||
            row.clarification_required ||
            row.corrections?.length ? (
              <details className="review-line-extra">
                <summary>Words heard and medicine details</summary>
                {row.catalog_match && (
                  <p>Catalog match: {row.catalog_match === "exact" ? "Exact name and strength" : "Needs confirmation"}.</p>
                )}
                {row.evidence?.length > 0 && <p>{row.evidence.join("; ")}</p>}
                {row.why_asked && <p>{row.why_asked}</p>}
                {row.clarification_required && (
                  <p>{row.clarification_question}</p>
                )}
                {row.corrections?.map((entry, i) => (
                  <p key={i}>
                    Quantity changed from {entry.before} to {entry.after}.
                  </p>
                ))}
              </details>
            ) : null}
          </div>
        );
      })}
      <button
        type="button"
        id="add-medicine"
        className="secondary"
        aria-describedby={
          errors["add-medicine"] ? "add-medicine-error" : undefined
        }
        onClick={add}
      >
        Add a medicine
      </button>
      {problem("add-medicine")}
      <fieldset className="review-delivery">
        <legend>Delivery details</legend>
        <label htmlFor="delivery-address">Delivery address</label>
        <textarea
          {...fieldFeedback("delivery-address", errors["delivery-address"])}
          rows={2}
          maxLength={600}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Street, city and PIN code"
        />
        {problem("delivery-address")}
        <label htmlFor="delivery-notes">
          Delivery notes <small>(optional)</small>
        </label>
        <textarea
          {...fieldFeedback("delivery-notes", errors["delivery-notes"])}
          rows={2}
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="For example, leave at reception"
        />
        {problem("delivery-notes")}
      </fieldset>
      <div className="review-total">
        <strong>Estimated order total</strong>
        <strong>{formatMoney(total)}</strong>
      </div>
      {confirming && (
        <div className="review-confirmation">
          <h3>Confirm and send to your supplier</h3>
          <label className="review-check" htmlFor="review-confirmed">
            <input
              {...fieldFeedback("review-confirmed", errors["review-confirmed"])}
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            <span>
              I checked the medicines, quantities, prices and delivery address.
            </span>
          </label>
          {problem("review-confirmed")}
        </div>
      )}
      {count > 0 && (
        <p className="alert error" role="status">
          {count} {count === 1 ? "item needs" : "items need"} your attention.
        </p>
      )}
      {(busy || recording) && (
        <p role="status">
          {recording
            ? "Stop recording to continue."
            : "Please wait while we finish your request."}
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          disabled={busy || recording}
          onClick={confirming ? submitOrder : continueOrder}
        >
          {confirming ? "Send order" : "Continue"}
        </button>
        {confirming && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={back}
          >
            Back to review
          </button>
        )}
      </div>
    </section>
  );
}
