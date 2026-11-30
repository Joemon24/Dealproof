import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import { catalog } from "../server/service.js";
import { extractLocalized } from "../server/localized-extraction.js";
import { getPack } from "../server/language-packs.js";
import { demoOrders } from "../shared/demo-orders.js";
import { additionalProducts } from "../server/demo-catalog.js";
import { createApp } from "../server/app.js";
import { createLocalRecording } from "../web/src/localRecording.js";

test("reported Dolo/Citrozine failures: product-first quantity, missing quantity, explicit tablet/strip/pack clarification", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const products = await catalog(db),
      parse = (text) => extractLocalized(text, products, getPack("en"));
    const ten = parse("10 Dolo 650 tablets");
    assert.equal(ten.issues.length, 0);
    assert.equal(ten.items[0].product_id, "p1");
    assert.equal(ten.items[0].strength, "650 mg");
    assert.equal(ten.items[0].quantity, 10);
    assert.equal(ten.items[0].unit, "tablet");
    assert.ok(ten.items[0].clarification_required);
    assert.match(ten.items[0].clarification_question, /no pack conversion/i);
    const missing = parse("I want Dolo 650 tablet");
    assert.equal(missing.items[0].product_id, "p1");
    assert.equal(missing.items[0].quantity, null);
    assert.ok(!missing.items[0].why_asked?.includes("not stated"));
    assert.match(missing.items[0].clarification_question, /quantity/);
    const spelling = parse("One Citrozine pack");
    assert.equal(spelling.items.length, 0);
    assert.ok(spelling.issues[0].candidates.some((p) => p.id === "p4"));
    assert.match(spelling.issues[0].question, /pack conversion/);
    const numeric = parse("12650");
    assert.equal(numeric.items.length, 0);
    assert.equal(
      extractLocalized("do strips Dolo 500", products, getPack("hi")).items[0]
        .product_id,
      "p6",
    );
    assert.equal(
      extractLocalized("do strips Dolo 650", products, getPack("hi")).items[0]
        .quantity,
      2,
    );
    for (const invalid of [
      "0 Dolo 650 tablets",
      "-10 Dolo 650 tablets",
      "1.5 Dolo 650 tablets",
    ])
      assert.ok(
        parse(invalid).items.every((p) => p.quantity === null),
        invalid,
      );
  } finally {
    await db.close();
  }
});
test("all five complete authored demo orders preserve exact medicines, customer, address and notes; catalog seeding is additive/idempotent", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const products = await catalog(db);
    for (const example of demoOrders) {
      const result = extractLocalized(
        example.transcript,
        products,
        getPack(example.language),
      );
      assert.deepEqual(
        result.items.map(({ product_id, quantity, unit }) => ({
          product_id,
          quantity,
          unit,
        })),
        example.expected.items,
        example.language,
      );
      assert.equal(result.issues.length, 0, example.language);
      assert.equal(result.customer_name, example.expected.customer_name);
      assert.equal(result.delivery_address, example.expected.delivery_address);
      assert.deepEqual(result.additional_instructions, example.expected.notes);
      assert.equal(result.raw_transcript, example.transcript);
    }
    const ids = products.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(
      products.filter((p) => p.name === "Dolo" && p.strength === "650 mg")
        .length,
      1,
    );
    for (const [code, , , , , unit, price] of additionalProducts) {
      const p = products.find((p) => p.id === "demo-" + code);
      assert.ok(p.strength && p.formulation && p.pack_size);
      assert.equal(p.unit, unit);
      const rows = await db.all("SELECT * FROM inventory WHERE batch_id=?", [
        "demo-batch-" + code,
      ]);
      assert.equal(rows.length, 3);
      assert.ok(rows.every((r) => r.price_paise === price));
    }
    await db.run(
      "UPDATE inventory SET on_hand=7 WHERE id='w1-demo-amoxyl-250'",
    );
    await seed(db);
    assert.equal(
      (
        await db.all(
          "SELECT on_hand FROM inventory WHERE id='w1-demo-amoxyl-250'",
        )
      )[0].on_hand,
      7,
    );
    assert.equal((await catalog(db)).length, products.length);
  } finally {
    await db.close();
  }
});
test("authenticated local audio endpoint forwards explicit Hindi/Kannada, rejects invalid input, and never writes business rows", async () => {
  const db = await database("sqlite::memory:");
  try {
    await db.migrate();
    await seed(db);
    const secret = "local-audio-test-secret-at-least-32-chars";
    const seen = [];
    const app = createApp(db, {
      secret,
      localSpeech: {
        url: "http://local-test",
        fetcher: async (url, options) => {
          if (url.endsWith("/health")) return { ok: true };
          seen.push({
            language: options.body.get("language"),
            translate: options.body.get("translate"),
          });
          return {
            ok: true,
            json: async () => ({ text: "ಡೋಲೋ 650 ಎರಡು ಸ್ಟ್ರಿಪ್" }),
          };
        },
      },
    });
    const token = jwt.sign({ sub: "u1" }, secret, {
      issuer: "dealproof",
      audience: "procurement",
    });
    const wav = Buffer.alloc(100);
    wav.write("RIFF");
    wav.write("WAVE", 8);
    const counts = async () =>
      Promise.all(
        [
          "orders",
          "voice_receipt_events",
          "notifications",
          "stock_movements",
        ].map(
          async (t) => (await db.all("SELECT COUNT(*) AS n FROM " + t))[0].n,
        ),
      );
    const before = await counts();
    await request(app)
      .post("/api/speech/transcribe?language_mode=kn")
      .set("Content-Type", "audio/wav")
      .send(wav)
      .expect(401);
    for (const mode of [
      "en",
      "hi",
      "hinglish",
      "kn",
      "kanglish",
      "ml",
      "ta",
      "te",
    ]) {
      const modeToken = ["ta", "te", "ml"].includes(mode)
        ? jwt.sign({ sub: "u2" }, secret, {
            issuer: "dealproof",
            audience: "procurement",
          })
        : token;
      const r = await request(app)
        .post("/api/speech/transcribe?language_mode=" + mode)
        .auth(modeToken, { type: "bearer" })
        .set("Content-Type", "audio/wav")
        .send(wav)
        .expect(200);
      assert.equal(r.body.language_mode, mode);
      assert.equal(r.body.source, "local-mic");
    }
    assert.deepEqual(
      seen.map((s) => s.language),
      ["en", "hi", "hi", "kn", "kn", "ml", "ta", "te"],
    );
    assert.ok(seen.every((s) => s.translate === "false"));
    assert.deepEqual(await counts(), before);
    await request(app)
      .post("/api/speech/transcribe?language_mode=xx")
      .auth(token, { type: "bearer" })
      .set("Content-Type", "audio/wav")
      .send(wav)
      .expect(422);
  } finally {
    await db.close();
  }
});
test("local recorder uses media capture independently, preserves text, stops tracks and cancels late permission results", async () => {
  let instance,
    stops = 0,
    calls = 0,
    uploaded;
  const phases = [],
    text = [];
  class Recorder {
    static isTypeSupported(type) {
      return type === "audio/webm;codecs=opus";
    }
    constructor(stream, opts) {
      instance = this;
      this.mimeType = opts.mimeType;
      this.state = "inactive";
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable({ data: new Blob(["test audio"]) });
      this.onstop();
    }
  }
  const run = createLocalRecording({
    mediaDevices: {
      getUserMedia: async () => {
        calls++;
        return { getTracks: () => [{ stop: () => stops++ }] };
      },
    },
    MediaRecorder: Recorder,
    languageMode: "kn",
    initialText: "Typed note.\n",
    upload: async (blob, mode) => {
      uploaded = mode;
      return { transcript: "ಕನ್ನಡ ವಾಕ್ಯ" };
    },
    onText: (t) => text.push(t),
    onPhase: (p) => phases.push(p),
    onError: (e) => {
      throw Error(e);
    },
  });
  await run.start();
  await run.start();
  assert.equal(calls, 1);
  run.stop();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(uploaded, "kn");
  assert.equal(text[0], "Typed note.\nಕನ್ನಡ ವಾಕ್ಯ");
  assert.ok(stops > 0);
  assert.equal(phases.at(-1), "stopped");
  run.dispose();
  let resolveMedia;
  const late = createLocalRecording({
    mediaDevices: {
      getUserMedia: () => new Promise((resolve) => (resolveMedia = resolve)),
    },
    MediaRecorder: Recorder,
    upload: () => {
      throw Error("must not upload");
    },
    onText: () => {
      throw Error("late text");
    },
    onPhase: () => {},
    onError: () => {},
    initialText: "",
    languageMode: "hi",
  });
  const pending = late.start();
  late.dispose();
  const before = stops;
  resolveMedia({ getTracks: () => [{ stop: () => stops++ }] });
  await pending;
  assert.ok(stops > before);
});
