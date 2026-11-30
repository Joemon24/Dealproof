import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import request from "supertest";
import { createApp } from "../server/app.js";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import { createMedicineLookup } from "../server/medicine-lookup.js";
import { medicineReferences } from "../server/medicine-reference.js";
import { matchMedicines } from "../server/pharma-match.js";
import { hasOrderText, validDeliveryAddress } from "../shared/order-input.js";

test("attached reference data is unverified and scoped to spelling suggestions", () => {
  assert.equal(medicineReferences.filter((item) => item.source === "pdf").length, 172);
  assert.equal(medicineReferences.filter((item) => item.source === "supplement").length, 66);
  assert.ok(medicineReferences.every((item) => item.verified === false));
  const examples = [
    ["acidromise", /azithromycin/i],
    ["Asithromycin", /azithromycin/i],
    ["azithral", /azithromycin/i],
    ["azee", /azithromycin/i],
    ["citrizine", /cetirizine/i],
    ["cetrizine", /cetirizine/i],
    ["ಸಿಟ್ರಿಷನ್", /cetirizine/i],
    ["dolo", /Dolo 650.*Paracetamol/i],
    ["crocin", /Crocin.*Paracetamol/i],
    ["pan forty", /Pan 40.*Pantoprazole/i],
    ["Ecosprin 75", /Ecosprin 75.*Aspirin/i],
    ["Monocef", /Monocef.*Ceftriaxone/i],
  ];
  for (const [input, expected] of examples) {
    const match = matchMedicines(input, []);
    assert.equal(match.corrected_transcript, input);
    assert.equal(match.mentions[0].selected_medicine_id, null, input);
    assert.ok(match.mentions[0].candidates.some((item) => expected.test(item.name)), input);
  }
  const conflict = matchMedicines("ಸಿಟ್ರಿಷನ್ 50", []).mentions[0];
  assert.equal(conflict.candidates.length, 0);
  assert.match(conflict.strength_warning, /50/);
  assert.ok(conflict.recognized.some((item) => item.strength_label === "5mg, 10mg"));
  assert.equal(hasOrderText(" … Clear that original, new line. "), false);
  assert.equal(validDeliveryAddress("fwfwffwfwf"), false);
  assert.equal(validDeliveryAddress("12 ಮೇನ್ ರೋಡ್, Bengaluru 560001"), true);
});

test("screenshot transcripts stay unmodified and require exact SKU, strength and quantity review", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const secret = "medicine-reference-screenshot-regression-test";
    const api = request(createApp(db, { secret }));
    const token = jwt.sign({ sub: "u1" }, secret, { issuer: "dealproof", audience: "procurement" });
    for (const [mode, transcript] of [
      ["en", "I need 50 acidromise and tablets Asithromycin Clear that original"],
      ["kn", "ನಂಗೆ ಒಂದು 650 ಬೇಕು ನನಗೆ ಒಂದು ಸಿಟ್ರಿಷನ್ 50 ಬೇಕು"],
    ]) {
      const { body } = await api.post("/api/extract").auth(token, { type: "bearer" })
        .send({ transcript, language_mode: mode, wholesaler_id: "w1" }).expect(200);
      assert.equal(body.raw_transcript, transcript);
      assert.deepEqual(body.items, []);
      assert.equal(body.issues.length, 2);
      if (mode === "en") {
        assert.ok(body.issues.every((issue) =>
          !/clear that/i.test(issue.phrase) &&
          issue.recognition?.some((item) => /azithromycin/i.test(item.name))));
      } else {
        assert.deepEqual(body.issues[0].candidates.map((item) => item.name), ["Dolo"]);
        assert.match(body.issues[1].guidance, /strength or the quantity/);
        assert.deepEqual(body.issues[1].candidates.map((item) => item.name), ["Cetirizine"]);
      }
    }
    for (const [input, quantity] of [["fifty strips", 50], ["two boxes", 2], ["ten tablets", 10]]) {
      const { body } = await api.post("/api/extract").auth(token, { type: "bearer" })
        .send({ transcript: "Dolo 650 " + input, language_mode: "en", wholesaler_id: "w1" }).expect(200);
      assert.equal(body.items[0].quantity, quantity);
      assert.equal(body.items[0].product_id, "p1");
      assert.equal(body.items[0].clarification_required, input !== "fifty strips");
    }
  } finally {
    await db.close();
  }
});

test("online lookup timeout and confirmed unavailable items stay separate from all order state", async () => {
  const db = await database("sqlite::memory:");
  const calls = [];
  const lookup = createMedicineLookup(async (url, opts) => {
    calls.push(url);
    assert.equal(url.hostname, "rxnav.nlm.nih.gov");
    assert.ok(opts.signal);
    const term = url.searchParams.get("term");
    if (term === "offline") throw Error("Network error");
    if (term === "ceftriaxon") return {
      ok: true,
      json: async () => ({ approximateGroup: { candidate: [
        { source: "RXNORM", rank: "1", rxcui: "10001", name: "Ceftriaxone 1 G Injection" },
      ] } }),
    };
    return { ok: true, json: async () => ({ approximateGroup: { candidate: [
      { source: "RXNORM", rank: "1", rxcui: "197805", name: "Ibuprofen 400 MG Oral Tablet" },
      { source: "RXNORM", rank: "2", rxcui: "100", name: "Lower-ranked result" },
    ] } }) };
  });
  try {
    await db.migrate();
    await seed(db);
    const secret = "medicine-reference-notice-regression-test";
    const app = request(createApp(db, { secret, medicineLookup: lookup }));
    const auth = (req, sub = "u1") => req.auth(jwt.sign({ sub }, secret, {
      issuer: "dealproof", audience: "procurement",
    }), { type: "bearer" });
    const count = async () => [
      ...(await db.all("SELECT COUNT(*) AS orders FROM orders")),
      ...(await db.all("SELECT COUNT(*) AS notifications FROM notifications")),
      ...(await db.all("SELECT COUNT(*) AS events FROM voice_receipt_events")),
    ];
    const before = await count();
    const url = "/api/pharma/reference-search";
    const saved = "/api/unavailable/references";
    await app.post(url).send({ name: "Ibuprofenn" }).expect(401);
    await auth(app.post(url), "u2").send({ name: "Ibuprofenn" }).expect(403);
    await auth(app.post(url)).send({ name: "offline" }).expect(200, { offline: true, candidates: [] });
    const result = await auth(app.post(url)).send({ name: "Ibuprofenn" }).expect(200);
    const candidate = result.body.candidates[0];
    assert.equal(candidate.verified, false);
    assert.equal(result.body.candidates.length, 1);
    await auth(app.post(url)).send({ name: "Ibuprofenn" }).expect(200);
    assert.equal(calls.length, 2);
    const input = { reference_id: candidate.medicine_id, wholesaler_id: "w1" };
    await auth(app.post(saved), "u2").send(input).expect(403);
    await auth(app.post(saved)).send(input).expect(422);
    const webId = (await auth(app.post(url)).send({ name: "ceftriaxon" }).expect(200))
      .body.candidates[0].medicine_id;
    const webInput = { reference_id: webId, wholesaler_id: "w1" };
    await auth(app.post(saved), "u5").send(webInput).expect(404);
    const webSaved = await auth(app.post(saved)).send(webInput).expect(200);
    const webRow = (await auth(app.get(saved)).expect(200)).body[0];
    assert.equal(webRow.source, "web");
    assert.equal(webRow.verified, 0);
    await auth(app.delete(saved + "/" + webSaved.body.id)).expect(200);
    const unlisted = { reference_id: "pdf-17", wholesaler_id: "w1" };
    const first = await auth(app.post(saved)).send(unlisted).expect(200);
    const second = await auth(app.post(saved)).send(unlisted).expect(200);
    assert.equal(first.body.id, second.body.id);
    const list = await auth(app.get(saved)).expect(200);
    assert.equal(list.body.length, 1);
    const id = first.body.id;
    const notifications = async () => (await auth(app.get("/api/notifications")).expect(200))
      .body.filter((row) => row.kind === "medicine_unavailable");
    assert.deepEqual((await notifications()).map((row) => [row.id, row.order_id, row.unread]),
      [[id, null, true]]);
    await auth(app.post("/api/notifications/read")).send({ ids: [id] }).expect(200);
    assert.equal((await notifications())[0].unread, false);
    await auth(app.delete(saved + "/" + id), "u2").expect(403);
    await auth(app.delete(saved + "/" + id), "u5").expect(404);
    await auth(app.get(saved), "u5").expect(200, []);
    await auth(app.post("/api/notifications/read"), "u5").send({ ids: [id] }).expect(404);
    await auth(app.delete(saved + "/" + id)).expect(200);
    assert.equal((await notifications()).length, 0);
    await auth(app.get(saved)).expect(200, []);
    assert.deepEqual(await count(), before);
  } finally {
    await db.close();
  }
});
