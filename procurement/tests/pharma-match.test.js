import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import request from "supertest";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import { createApp } from "../server/app.js";
import { matchMedicines } from "../server/pharma-match.js";
import { voiceLocale } from "../web/src/voiceLocale.js";

test("six-language lookup uses original spans, exact SKU and strength, and public reference identities", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const secret = "testing-the-six-voice-modes-with-a-real-session";
    const app = createApp(db, { secret });
    const token = jwt.sign({ sub: "u1" }, secret, {
      issuer: "dealproof",
      audience: "procurement",
    });
    const endpoint = "/api/pharma/voice/match";
    await request(app)
      .post(endpoint)
      .send({ language: "hi", transcript: "Dolo" })
      .expect(401);
    const { body: scoped } = await request(app)
      .post(endpoint)
      .auth(token, { type: "bearer" })
      .send({
        language: "hi",
        transcript: "Dolo 650",
        wholesaler_id: "unlisted",
      })
      .expect(200);
    assert.ok(
      scoped.mentions.every((m) =>
        m.candidates.every((c) => c.source !== "DealProof"),
      ),
    );
    const distributor = jwt.sign({ sub: "u2" }, secret, {
      issuer: "dealproof",
      audience: "procurement",
    });
    await request(app)
      .post(endpoint)
      .auth(distributor, { type: "bearer" })
      .send({ language: "hi", transcript: "Dolo 650", wholesaler_id: "w2" })
      .expect(403);
    for (const [mode, name] of Object.entries({
      en: "Dolo",
      hi: "डोलो",
      kn: "ಡೋಲೋ",
      ta: "டோலோ",
      te: "డోలో",
      ml: "ഡോളോ",
    })) {
      assert.equal(voiceLocale(mode).browserTag, mode + "-IN");
      const transcript = "📦 " + name + "650";
      const { body } = await request(app)
        .post(endpoint)
        .auth(token, { type: "bearer" })
        .send({ language: mode, transcript })
        .expect(200);
      assert.equal(body.original_transcript, transcript);
      assert.equal(body.corrected_transcript, "📦 Dolo 650 mg tablet");
      const m = body.mentions[0];
      assert.equal(transcript.slice(m.start, m.end), m.spoken_text);
      assert.equal(m.selected_medicine_id, "p1");
      await request(app)
        .post("/api/extract")
        .auth(token, { type: "bearer" })
        .send({ language_mode: mode, transcript: name + " 650" })
        .expect(200);
    }
    for (const transcript of [
      "दो ६५०",
      "do 650",
      "मुझे दो लोग 650 की दो स्ट्रिप चाहिए।",
      "मुझे 2 लोग 650 की 2 स्ट्रिप चाहिए.",
    ]) {
      const { body } = await request(app)
        .post(endpoint)
        .auth(token, { type: "bearer" })
        .send({ language: "hi", transcript })
        .expect(200);
      const suggestion = body.mentions.find((m) =>
        m.candidates.some((c) => c.medicine_id === "p1"),
      );
      assert.equal(suggestion?.candidates[0].name, "Dolo 650 mg tablet");
      assert.equal(suggestion.selected_medicine_id, null);
      assert.equal(suggestion.requires_confirmation, true);
      assert.equal(body.corrected_transcript, transcript);
    }
    for (const transcript of [
      "दो",
      "650",
      "12650",
      "दो 650 mcg",
      "12 लोग 650",
      "2 650",
      "दो 650 strips",
      "दो स्ट्रिप",
    ]) {
      const { body } = await request(app)
        .post(endpoint)
        .auth(token, { type: "bearer" })
        .send({ language: "hi", transcript })
        .expect(200);
      assert.ok(
        body.mentions.every((m) =>
          m.candidates.every((c) => c.medicine_id !== "p1"),
        ),
      );
    }
    for (const [text, id] of [
      ["മെറ്റ്ഫോർമിൻ 500 mg", "861007"],
      ["ஐபுப்ரோஃபென் 400 mg", "197805"],
      ["paracetamol 500 mg", "198440"],
    ]) {
      const lookup = matchMedicines(text, []);
      assert.equal(lookup.mentions[0].selected_medicine_id, "rxnorm:" + id);
    }
    // A Malayalam spelling without a curated alias uses the sound index only as a suggestion.
    const sound = matchMedicines("ലൊസാർട്ടൻ 50 mg", []).mentions[0];
    assert.equal(sound.selected_medicine_id, null);
    assert.ok(
      sound.candidates.some((c) =>
        /losartan potassium 50 MG Oral Tablet/i.test(c.name),
      ),
    );
    assert.equal(matchMedicines("12650", []).mentions.length, 0);
    assert.equal(
      matchMedicines("metformin 501 mg", []).mentions[0].candidates.length,
      0,
    );
    assert.equal(
      matchMedicines("metformin 500 mcg", []).mentions[0].candidates.length,
      0,
    );
    for (const text of ["amlodipine", "amlodipne 5 mg"]) {
      const { mentions, corrected_transcript } = matchMedicines(text, []);
      assert.equal(corrected_transcript, text);
      assert.equal(mentions[0].selected_medicine_id, null);
      assert.ok(
        mentions[0].candidates.some((c) => c.medicine_id === "rxnorm:197361"),
      );
    }
    await request(app)
      .post(endpoint)
      .auth(token, { type: "bearer" })
      .send({ language: "xx", transcript: "Dolo" })
      .expect(422);
  } finally {
    await db.close();
  }
});
