import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadComponent } from "./ui-loader.js";

const { OrderList, Inventory, isAccepted, dayInIndia } =
  await loadComponent("WorkLists");
const t = (key) => key;
const entry = {
  id: "DP-AAAAAAAA",
  status: "confirmed",
  version: 2,
  accepted_version: 2,
  total_paise: 25000,
  wholesaler_id: "w1",
  parties: [{ id: "w1", name: "Sample Supplier" }],
  created_at: "2026-11-29T19:00:00Z",
};

test("ledger counts only current accepted amounts and uses the local IST date", () => {
  const stale = {
    ...entry,
    id: "DP-BBBBBBBB",
    accepted_version: 1,
    total_paise: 76000,
  };
  const rejected = {
    ...entry,
    id: "DP-CCCCCCCC",
    status: "rejected",
    total_paise: 90000,
  };
  assert.equal(dayInIndia(entry.created_at), "2026-11-30");
  assert.equal(isAccepted(stale), false);
  const html = renderToStaticMarkup(
    React.createElement(OrderList, {
      orders: [entry, stale, rejected],
      t,
      open() {},
      ledger: true,
      retailer: true,
    }),
  );
  assert.match(html, /Confirmed payable: ₹250\.00/);
  assert.doesNotMatch(html, /₹760|₹900|DP-AAAAAAAA/);
  assert.match(html, /Sample Supplier/);
});
test("inventory does not mount the editor or show internal batch details until selected", () => {
  const html = renderToStaticMarkup(
    React.createElement(Inventory, {
      stock: [
        {
          id: "i1",
          name: "Dolo",
          strength: "650 mg",
          available: 4,
          unit: "strip",
          price_paise: 3000,
          batch_number: "BATCH-PRIVATE",
          expiry: "2030-03-01",
        },
      ],
      t,
    }),
  );
  assert.match(html, /Low stock/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /BATCH-PRIVATE|stock-editor/);
});
