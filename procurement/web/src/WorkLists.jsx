import { FieldError, fieldFeedback } from "./OrderReview.jsx";
import { focusReviewError } from "./reviewValidation.js";
import React, { useState } from "react";
import { formatMoney } from "../../shared/money.js";
import { istDate, orderReference, RupeeInput } from "./PurchaseOrderLedger.jsx";

const accepted = new Set(["confirmed", "dispatched", "delivered"]);
export const isAccepted = (order) =>
  !order.historical &&
  accepted.has(order.status) &&
  order.version != null &&
  Number(order.accepted_version) === Number(order.version);
export const lowStock = (row) => row.available > 0 && row.available <= 10;
export const dayInIndia = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(date);
};
const PAGE = 15;

function Search({ value, onChange, title, placeholder }) {
  return (
    <label>
      {title}
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}
function Pager({ page, count, onChange }) {
  const last = Math.max(0, Math.ceil(count / PAGE) - 1);
  if (!last) return null;
  return (
    <div className="list-pagination">
      <button
        type="button"
        className="secondary"
        disabled={!page}
        onClick={() => onChange(page - 1)}
      >
        Previous
      </button>
      <small>
        Page {page + 1} of {last + 1}
      </small>
      <button
        type="button"
        className="secondary"
        disabled={page >= last}
        onClick={() => onChange(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
export function OrderList({
  orders,
  t,
  open,
  suppliers = [],
  retailer,
  filters = false,
  ledger = false,
  detailById = {},
}) {
  const [query, setQuery] = useState(""),
    [status, setStatus] = useState(""),
    [date, setDate] = useState(""),
    [page, setPage] = useState(0);
  const ids = orders.map((row) => row.id);
  const rows = orders
    .map((order) => {
      const detail = detailById[order.id] ?? order;
      const partyId = retailer ? order.wholesaler_id : order.retailer_id;
      const party = retailer ? order.wholesaler_name : order.retailer_name;
      const name = party ?? detail.parties?.find((p) => p.id === partyId)?.name ??
        suppliers.find((s) => s.id === partyId)?.name;
      const amount =
        isAccepted(order) && Number.isSafeInteger(order.total_paise)
          ? order.total_paise
          : null;
      return { order, party: name, amount, reference: orderReference(order.id, ids) };
    })
    .filter(
      ({ order, party, reference }) =>
        (!status || order.status === status) &&
        (!date || dayInIndia(order.created_at) === date) &&
        (!query.trim() ||
          `${reference} ${party ?? ""} ${t(order.status)}`
            .toLowerCase()
            .includes(query.trim().toLowerCase())),
    );
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(rows.length / PAGE) - 1),
  );
  const who = retailer ? "Supplier" : "Customer";
  const sum = rows.reduce((total, row) => total + (row.amount ?? 0), 0);
  return (
    <div className="work-list">
      {filters && (
        <div className="list-filters">
          <Search
            title="Find an order"
            placeholder={`Order number or ${who.toLowerCase()}`}
            value={query}
            onChange={(v) => {
              setQuery(v);
              setPage(0);
            }}
          />
          <label>
            Status
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              {[...new Set(orders.map((row) => row.status))].map((value) => (
                <option key={value} value={value}>
                  {t(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Order date (IST)
            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setPage(0);
              }}
            />
          </label>
        </div>
      )}
      {ledger && (
        <div className="ledger-balance">
          <strong>Confirmed payable: {formatMoney(sum)}</strong>
          <small>Payment is not tracked here.</small>
        </div>
      )}
      {rows.length ? (
        <table
          className="work-table"
          aria-label={ledger ? t("ledger") : "Orders"}
        >
          <thead>
            <tr>
              <th>Order</th>
              <th>{who}</th>
              <th>Status</th>
              <th>Date</th>
              <th>Amount</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .slice(current * PAGE, (current + 1) * PAGE)
              .map(({ order, reference, party, amount }) => (
                <tr key={order.id}>
                  <td data-label="Order">
                    <strong>{reference}</strong>
                  </td>
                  <td data-label={who}>{party || "—"}</td>
                  <td data-label="Status">
                    <span className={`status-chip status-${order.status}`}>
                      {t(order.status)}
                    </span>
                  </td>
                  <td data-label="Date">{istDate(order.created_at)}</td>
                  <td data-label="Amount" className="order-amount">
                    {amount == null ? "—" : formatMoney(amount)}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="secondary order-view"
                      aria-label={`View ${reference}`}
                      onClick={() => open(order.id)}
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      ) : (
        <p className="quiet-empty">
          {orders.length ? "No orders match your filters." : "No orders yet."}
        </p>
      )}
      <Pager page={current} count={rows.length} onChange={setPage} />
    </div>
  );
}

function InventoryEditor({ row, t, busy, save, close }) {
  const [quantity, setQuantity] = useState(String(row.on_hand)),
    [price, setPrice] = useState(Number(row.price_paise)),
    [reason, setReason] = useState("");
  const [attempted, setAttempted] = useState(false);
  const errors = {};
  if (!/^\d+$/.test(quantity) || Number(quantity) > 1000000)
    errors["stock-quantity"] =
      "Enter a whole stock quantity from 0 to 1,000,000.";
  else if (
    Number(quantity) <
    Number(row.reserved) + Number(row.damaged) + Number(row.quarantined)
  )
    errors["stock-quantity"] =
      "Stock can’t be lower than the reserved, damaged and quarantined quantities combined.";
  if (!Number.isSafeInteger(price) || price < 0 || price > 100000000)
    errors["stock-price"] =
      "Enter a valid unit price up to ₹10,00,000 with up to two decimal places.";
  if (!reason.trim())
    errors["stock-reason"] = "Enter a reason for this change.";
  if (reason.trim().length > 500)
    errors["stock-reason"] = "Keep the reason under 500 characters.";
  return (
    <form
      className="stock-editor"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setAttempted(true);
        if (Object.keys(errors).length) return focusReviewError(errors);
        save(row.id, {
          on_hand: Number(quantity),
          price_paise: price,
          reason: reason.trim(),
        });
      }}
    >
      <dl className="stock-details">
        {Object.entries({
          "Pack size": row.pack_size,
          Batch: row.batch_number,
          Expiry: row.expiry,
          Reserved: row.reserved,
          Damaged: row.damaged,
          Quarantined: row.quarantined,
        }).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="list-filters">
        <label>
          {t("on_hand")}
          <input
            {...fieldFeedback(
              "stock-quantity",
              attempted && errors["stock-quantity"],
            )}
            type="number"
            min="0"
            max="1000000"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <FieldError
            id="stock-quantity"
            message={attempted && errors["stock-quantity"]}
          />
        </label>
        <label>
          {t("unit_price_rupees")}
          <RupeeInput
            id="stock-price"
            error={attempted && errors["stock-price"]}
            value={price}
            label={t("unit_price_rupees")}
            disabled={busy}
            onChange={setPrice}
          />
          <FieldError
            id="stock-price"
            message={attempted && errors["stock-price"]}
          />
        </label>
        <label>
          {t("adjustment_reason")}
          <input
            required
            {...fieldFeedback(
              "stock-reason",
              attempted && errors["stock-reason"],
            )}
            value={reason}
            placeholder="For example, new stock arrived"
            onChange={(e) => setReason(e.target.value)}
          />
          <FieldError
            id="stock-reason"
            message={attempted && errors["stock-reason"]}
          />
        </label>
      </div>
      <div className="actions">
        <button disabled={busy}>
          {busy ? "Saving…" : t("save_inventory")}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={close}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export function Inventory({
  stock,
  api,
  t,
  task,
  busy,
  expiryAlerts,
  onUpdate,
}) {
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [editing, setEditing] = useState(null),
    [page, setPage] = useState(0);
  const expiring = new Set(
    (expiryAlerts?.alerts ?? [])
      .filter((a) => !a.expired)
      .map((a) => a.inventory_id),
  );
  const rows = stock.filter(
    (row) =>
      `${row.name} ${row.strength} ${row.batch_number}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (filter === "all" ||
        (filter === "in" && row.available > 0) ||
        (filter === "low" && lowStock(row)) ||
        (filter === "out" && row.available <= 0) ||
        (filter === "expiry" && expiring.has(row.id))),
  );
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(rows.length / PAGE) - 1),
  );
  const close = () => setEditing(null);
  const save = (id, values) =>
    task(async () => {
      await api(`/inventory/${id}`, values, "PUT");
      await onUpdate(await api("/inventory"));
      close();
    }, "Inventory updated.");
  return (
    <section className="work-list">
      <h1>{t("inventory")}</h1>
      <div className="list-filters">
        <Search
          title="Find a medicine"
          placeholder="Medicine, strength, or batch"
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(0);
            close();
          }}
        />
        <label>
          Stock filter
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
              close();
            }}
          >
            <option value="all">All medicines</option>
            <option value="in">In stock</option>
            <option value="low">Low stock</option>
            <option value="out">Out of stock</option>
            <option value="expiry">Expiring soon</option>
          </select>
        </label>
      </div>
      {rows.length ? (
        <>
          <div className="inventory-grid inventory-head" aria-hidden="true">
            <span>Medicine</span>
            <span>Available</span>
            <span>Unit price</span>
            <span>Status</span>
            <span />
          </div>
          {rows.slice(current * PAGE, (current + 1) * PAGE).map((row) => {
            const expired = row.expiry < dayInIndia(Date.now());
            const status = expired
              ? "Expired"
              : row.available <= 0
                ? "Out of stock"
                : lowStock(row)
                  ? "Low stock"
                  : "In stock";
            return (
              <div key={row.id} className="inventory-entry">
                <div className="inventory-grid inventory-row">
                  <strong>
                    {row.name} {row.strength}
                  </strong>
                  <span>
                    {row.available} {row.unit}
                  </span>
                  <span>{formatMoney(row.price_paise)}</span>
                  <span className="stock-status">
                    {status}
                    {expiring.has(row.id) ? " · Expiring soon" : ""}
                  </span>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    aria-expanded={editing === row.id}
                    aria-label={`Edit ${row.name} ${row.strength}`}
                    onClick={() =>
                      setEditing(editing === row.id ? null : row.id)
                    }
                  >
                    {editing === row.id ? "Close" : "Edit"}
                  </button>
                </div>
                {editing === row.id && (
                  <InventoryEditor
                    key={row.id}
                    row={row}
                    t={t}
                    busy={busy}
                    save={save}
                    close={close}
                  />
                )}
              </div>
            );
          })}
        </>
      ) : (
        <p className="quiet-empty">No medicines match your filters.</p>
      )}
      <Pager
        page={current}
        count={rows.length}
        onChange={(value) => {
          setPage(value);
          close();
        }}
      />
    </section>
  );
}

export function NotificationPage({ notifications, t, mark, open, busy }) {
  const [page, setPage] = useState(0);
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(notifications.length / PAGE) - 1),
  );
  const today = dayInIndia(Date.now()),
    yesterday = dayInIndia(Date.now() - 86400000);
  const grouped = Object.groupBy(
    notifications.slice(current * PAGE, (current + 1) * PAGE),
    (n) => {
      const day = dayInIndia(n.at);
      return day === today
        ? "Today"
        : day === yesterday
          ? "Yesterday"
          : "Earlier";
    },
  );
  return (
    <section className="work-list">
      <header className="screen-heading">
        <h1>{t("notifications")}</h1>
        <button
          type="button"
          className="secondary"
          disabled={busy || !notifications.some((n) => n.unread)}
          onClick={() =>
            mark(notifications.filter((n) => n.unread).map((n) => n.id))
          }
        >
          {!notifications.some((n) => n.unread)
            ? "All caught up"
            : t("notification_read")}
        </button>
      </header>
      {notifications.length === 0 && (
        <p className="quiet-empty">No notifications yet.</p>
      )}
      {["Today", "Yesterday", "Earlier"]
        .filter((group) => grouped[group]?.length)
        .map((group) => (
          <section className="notification-group" key={group}>
            <h2>{group}</h2>
            {grouped[group].map((n) => (
              <button
                type="button"
                className={`message-row ${n.unread ? "is-unread" : ""}`}
                disabled={busy || (!n.order_id && n.kind !== "medicine_unavailable")}
                key={n.id}
                onClick={() => open(n)}
              >
                <span className="message-icon" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    width="19"
                    height="19"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                  >
                    {/(reject|cancel|short)/i.test(n.kind) ? (
                      <path d="M12 7v5m0 4h.01M12 3l10 17H2Z" />
                    ) : /(confirm|accept|deliver)/i.test(n.kind) ? (
                      <path d="m5 12 4 4L19 6" />
                    ) : (
                      <path d="M7 3h10v18H7zM10 8h4m-4 4h4" />
                    )}
                  </svg>
                </span>
                <span>
                  <strong>{n.message}</strong>
                  <small>{istDate(n.at)}</small>
                </span>
                {n.unread && (
                  <span className="unread-dot" title="Unread">
                    <span className="sr-only">Unread</span>
                  </span>
                )}
                <span className="message-action">
                  {n.order_id ? t("open_order") : n.kind === "medicine_unavailable" ? "View unavailable items" : "No order linked"}
                </span>
              </button>
            ))}
          </section>
        ))}
      <Pager page={current} count={notifications.length} onChange={setPage} />
    </section>
  );
}
