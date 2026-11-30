import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import { createApp } from "../server/app.js";
import { catalog } from "../server/service.js";
import { getPack, canonicalVoice } from "../server/language-packs.js";
import { extractLocalized } from "../server/localized-extraction.js";
import { notificationMessage } from "../shared/localization.js";
const secret = "voice-catalog-notification-test-secret-32-characters";
test("catalog extraction preserves raw text, exact brand/strength/unit and real Hindi do quantities across five modes", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const products = await catalog(db);
    for (const [mode, text] of [
      ["en", "two strips Dolo 650"],
      ["en", "two strips Dolo650"],
      ["kn", "ಡೋಲೋ೬೫೦, ಎರಡು ಸ್ಟ್ರಿಪ್"],
      ["hi", "दो स्ट्रिप डोलो ६५०"],
      ["hi", "do strip dollo 650"],
      ["hinglish", "do strips Dolo 650"],
      ["kn", "ಡೋಲೋ ೬೫೦, ಎರಡು ಸ್ಟ್ರಿಪ್"],
      ["kanglish", "eradu strip dolu 650"],
      ["hi", "दो स्ट्रिप दोलो 650"],
    ]) {
      const result = extractLocalized(text, products, getPack(mode));
      assert.equal(result.raw_transcript, text);
      assert.equal(result.items[0]?.product_id, "p1", text);
      assert.equal(result.items[0].quantity, 2, text);
      assert.equal(result.items[0].strength, "650 mg");
      assert.equal(result.items[0].unit, "strip");
    }
    for (const text of [
      "12650",
      "१२६५०",
      "12650 do strips",
      "do 650",
      "do strip mystery",
      "dologram 650 two strips",
      "two strips azithromycin 500",
      "two strips pantoprazole 40",
      "two units metformin",
    ]) {
      const result = extractLocalized(text, products, getPack("hi"));
      assert.equal(result.items.length, 0, text);
      assert.ok(result.issues.length, text);
    }
    const numeric = extractLocalized("12650", products, getPack("hi"));
    assert.equal(numeric.normalized_transcript, "12650");
    assert.ok(numeric.issues[0].candidates.some((p) => p.id === "p1"));
    assert.equal(numeric.items.length, 0);
    assert.equal(
      canonicalVoice("do strips Dolo 650", getPack("hi")),
      "2 strip dolo 650",
    );
    assert.equal(
      extractLocalized("12650 strips Dolo 650", products, getPack("en"))
        .items[0].quantity,
      12650,
    );
    assert.ok(
      extractLocalized(
        "two strips Dolo999",
        products,
        getPack("en"),
      ).items.every((item) => item.product_id === null),
    );
    const mismatch = extractLocalized(
      "do tablets Dolo 650",
      products,
      getPack("hi"),
    );
    assert.ok(mismatch.items.every((i) => i.clarification_required));
  } finally {
    await db.close();
  }
});
test("Kannada parsing is authenticated and language-independent of org authorization; notification DTOs are concise and scoped", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const app = createApp(db, { secret });
    const call = (uid, method, path, body) => {
      const token = jwt.sign({ sub: uid }, secret, {
        issuer: "dealproof",
        audience: "procurement",
      });
      let r = request(app)
        [method]("/api" + path)
        .auth(token, { type: "bearer" });
      return body ? r.send(body) : r;
    };
    const text = "ಡೋಲೋ ೬೫೦, ಎರಡು ಸ್ಟ್ರಿಪ್";
    await request(app)
      .post("/api/extract")
      .send({ transcript: text, language_mode: "kn" })
      .expect(401);
    for (const uid of ["u1", "u2", "u5", "u6"]) {
      const result = await call(uid, "post", "/extract", {
        transcript: text,
        language_mode: "kn",
      }).expect(200);
      assert.equal(result.body.items[0].product_id, "p1");
    }
    const order = (
      await call("u1", "post", "/orders", {
        wholesaler_id: "w1",
        transcript: text,
        language_mode: "kn",
        source: "typed",
        items: [
          { product_id: "p1", quantity: 2, unit: "strip", price_paise: 3000 },
        ],
        idempotency_key: "concise-test-order",
        delivery_address: "Illustrative pharmacy",
        reviewed: true,
      }).expect(200)
    ).body;
    await call("u6", "get", "/orders/" + order.id).expect(403);
    for (const language of ["en", "hi", "kn", "hinglish", "kanglish"]) {
      for (const [uid, event] of [
        ["u1", "order_submitted"],
        ["u2", "new_order_received"],
      ]) {
        await call(uid, "put", "/me/language", {
          language_mode: language,
        }).expect(200);
        const notes = (await call(uid, "get", "/notifications").expect(200))
          .body;
        assert.equal(notes.length, 1);
        assert.equal(notes[0].message, notificationMessage(language, event));
        assert.ok(!/Dolo|650|3000|INR|₹|\n/.test(notes[0].message));
        assert.ok(!("parameters" in notes[0]));
      }
    }
    const note = (await call("u2", "get", "/notifications")).body[0];
    await call("u6", "post", "/notifications/read", { ids: [note.id] }).expect(
      404,
    );
    await call("u2", "post", "/notifications/read", { ids: [note.id] }).expect(
      200,
    );
    assert.equal(
      (await call("u2", "get", "/notifications")).body[0].unread,
      false,
    );
    assert.equal(
      (await call("u3", "get", "/notifications")).body[0].unread,
      true,
    );
    // Legacy verbose content is never displayed as a notification message either.
    await db.run("INSERT INTO notifications VALUES (?,?,?,?,?,?)", [
      "legacy-short",
      "r1",
      order.id,
      "unknown",
      "Dolo 650: 99 strips INR 3000",
      "2026-11-30",
    ]);
    const legacy = (await call("u1", "get", "/notifications")).body.find(
      (n) => n.id === "legacy-short",
    );
    assert.equal(legacy.message, notificationMessage("kanglish", "unknown"));
  } finally {
    await db.close();
  }
});
