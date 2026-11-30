import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import { createApp } from "../server/app.js";
import { catalog } from "../server/service.js";
import { getPack } from "../server/language-packs.js";
import { extractLocalized } from "../server/localized-extraction.js";
import { orderReviewErrors } from "../web/src/reviewValidation.js";

test("review shows simultaneous blockers, revalidates corrected fields and requires the final checkbox", () => {
  const state = {
    rows: [{ product_id: null, unit: "strip", quantity: null }],
    issues: [{ phrase: "Shop by the bus stop" }],
    address: " ",
    notes: "",
    text: "Dolo 650; Shop by the bus stop",
    supplier: "w1",
    listings: [{ product_id: "p1", price_paise: 3000, available: 0 }],
    catalog: [{ id: "p1", unit: "strip" }],
    stockState: "ready",
    reviewed: false,
    requireConfirmation: true,
  };
  assert.deepEqual(orderReviewErrors(state), {
    "issue-0": "Choose what these words mean.",
    "medicine-0": "Choose a medicine.",
    "quantity-0": "Enter the quantity.",
    "delivery-address": "Enter your delivery address.",
    "review-confirmed": "Please confirm your order.",
  });
  state.rows = [{ product_id: "p1", unit: "strip", quantity: 2 }];
  state.issues = [];
  state.address = "Shop by the bus stop";
  assert.deepEqual(orderReviewErrors(state), {
    "review-confirmed": "Please confirm your order.",
  });
  state.reviewed = true;
  assert.deepEqual(orderReviewErrors(state), {});
  assert.match(
    orderReviewErrors({ ...state, stockState: "error" })["retry-listings"],
    /Try again/,
  );
  assert.match(
    orderReviewErrors({ ...state, rows: [state.rows[0], state.rows[0]] })[
      "medicine-1"
    ],
    /twice/,
  );
  assert.match(
    orderReviewErrors({
      ...state,
      rows: [{ ...state.rows[0], unit: "tablet" }],
    })["unit-0"],
    /Choose strip/,
  );
});

test("addresses and PIN codes are separate from medicines in English, Hindi, Kannada and mixed dictation", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const products = await catalog(db);
    for (const [mode, text, address] of [
      [
        "en",
        "Dolo 650 two strips, 12 Main Road, Bengaluru 560001",
        "12 Main Road, Bengaluru 560001",
      ],
      [
        "hi",
        "डोलो ६५० दो स्ट्रिप, पता १४ गली, बेंगलुरु ५६०००१",
        "१४ गली, बेंगलुरु ५६०००१",
      ],
      [
        "kn",
        "ಡೋಲೋ ೬೫೦ ಎರಡು ಸ್ಟ್ರಿಪ್; ವಿಳಾಸ: ೧೨ ಮುಖ್ಯ ರಸ್ತೆ, ಬೆಂಗಳೂರು ೫೬೦೦೦೧",
        "೧೨ ಮುಖ್ಯ ರಸ್ತೆ, ಬೆಂಗಳೂರು ೫೬೦೦೦೧",
      ],
      [
        "kanglish",
        "Dolo 650 2 strips deliver to 12 ಮುಖ್ಯ ರಸ್ತೆ, ಬೆಂಗಳೂರು 560001; Notes: leave at reception",
        "12 ಮುಖ್ಯ ರಸ್ತೆ, ಬೆಂಗಳೂರು 560001",
      ],
    ]) {
      const result = extractLocalized(text, products, getPack(mode));
      assert.equal(result.delivery_address, address);
      assert.equal(result.raw_transcript, text);
      assert.deepEqual(result.issues, []);
      assert.deepEqual(
        result.items.map(({ product_id, quantity }) => [product_id, quantity]),
        [["p1", 2]],
      );
      if (mode === "kanglish")
        assert.deepEqual(result.additional_instructions, [
          "leave at reception",
        ]);
    }
    const spoken = extractLocalized(
      "Dolo 650 two strips 12 Main Road Bengaluru 560001",
      products,
      getPack("en"),
    );
    assert.equal(spoken.delivery_address, "12 Main Road Bengaluru 560001");
    assert.equal(spoken.items[0].quantity, 2);
    assert.deepEqual(spoken.issues, []);
    const mixed = extractLocalized(
      "Dolo 650 two strips; Address: 12 Main Road 560001, two strips of MysteryDrug",
      products,
      getPack("en"),
    );
    assert.equal(mixed.delivery_address, "12 Main Road 560001");
    assert.match(mixed.issues[0].phrase, /MysteryDrug/);
    const unclassified = extractLocalized(
      "Dolo 650 two strips; Near the bus stop",
      products,
      getPack("en"),
    );
    assert.equal(unclassified.delivery_address, null);
    assert.match(unclassified.issues[0].phrase, /bus stop/);
  } finally {
    await db.close();
  }
});

test("order endpoint rejects missing fields and unsafe items, then valid review stays pending for the supplier", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const secret = "order-review-validation-test-secret-123";
    const app = createApp(db, { secret });
    const token = (sub) =>
      jwt.sign({ sub }, secret, {
        issuer: "dealproof",
        audience: "procurement",
      });
    const retailer = token("u1"),
      supplier = token("u2");
    const item = {
      product_id: "p1",
      quantity: 2,
      unit: "strip",
      price_paise: 3000,
    };
    const base = {
      wholesaler_id: "w1",
      transcript: "Dolo 650 two strips; 12 Main Road",
      language_mode: "en",
      source: "typed",
      items: [item],
      idempotency_key: "review-validation-1",
      delivery_address: "12 Main Road, Bengaluru 560001",
      reviewed: true,
    };
    const submit = (input, actor = retailer) =>
      request(app)
        .post("/api/orders")
        .auth(actor, { type: "bearer" })
        .send(input);
    for (const patch of [
      { delivery_address: " " },
      { reviewed: false },
      { items: [{ ...item, quantity: null }] },
      { items: [{ ...item, product_id: "unknown" }] },
      { items: [{ ...item, unit: "tablet" }] },
      { items: [item, item] },
    ])
      await submit({ ...base, ...patch }).expect(422);
    await submit(base, supplier).expect(403);
    await submit({ ...base, items: [{ ...item, price_paise: 1 }] }).expect(409);
    assert.equal((await db.all("SELECT id FROM orders")).length, 0);
    const created = await submit(base).expect(200);
    assert.equal(created.body.status, "awaiting_distributor");
    assert.equal(created.body.accepted_version, null);
    assert.equal(
      (await db.all("SELECT reserved FROM inventory WHERE id='w1-p1'"))[0]
        .reserved,
      0,
    );
    await request(app)
      .post(`/api/orders/${created.body.id}/propose`)
      .auth(supplier, { type: "bearer" })
      .send({
        version: 1,
        idempotency_key: "review-validation-offer",
        items: [{ product_id: "p1", quantity: 1, price_paise: 3000 }],
      })
      .expect(200)
      .expect(({ body }) => assert.equal(body.status, "awaiting_acceptance"));
  } finally {
    await db.close();
  }
});
