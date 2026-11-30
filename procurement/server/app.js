import { hasOrderText, validDeliveryAddress } from "../shared/order-input.js";
import { speechModes } from "../shared/speech-languages.js";
import { createMedicineLookup } from "./medicine-lookup.js";
import { matchMedicines, referenceCandidate } from "./pharma-match.js";
import { registerLocalSpeech } from "./local-speech.js";
import express from "express";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import PDFDocument from "pdfkit";
import * as C from "./commercial.js";
import * as I from "./intelligence.js";
import * as S from "./service.js";
import { lock } from "./db.js";
import { getPack, canonicalVoice, languageMetadata, normalizeUnicode } from "./language-packs.js";
import {
  extractLocalized,
  localizedStrength,
  localizedCount,
} from "./localized-extraction.js";
import { reorderDraft, reorderAmendments } from "./reorder.js";
import {
  languageChoices,
  notificationMessage,
} from "../shared/localization.js";
import { verifyVoiceEvents } from "./voice-receipts.js";
const supplierListsReference = (products, candidate) =>
  products.some((product) =>
    normalizeUnicode(product.name) === normalizeUnicode(candidate.identity ?? candidate.name) &&
    (!candidate.strength || normalizeUnicode(product.strength) === normalizeUnicode(candidate.strength))
  );
const key = z.string().min(1).max(100);
const quantity = z.number().int().min(0).max(1000000);
const price = z.number().int().min(0).max(100000000);
const language = z.enum(speechModes);
const interfaceLanguage = z.enum(languageChoices.map(({ id }) => id));
const transcript = z.string().min(1).max(10000);
const source = z.enum([
  "typed",
  "pasted",
  "wispr-desktop",
  "browser-mic",
  "local-mic",
  "sample-phrase",
]);
const item = z
  .object({
    product_id: key,
    quantity: quantity.min(1),
    unit: z.enum(["strip", "tablet", "bottle", "box", "unit"]),
    price_paise: price,
  })
  .strict();
const unique = (lines) =>
  new Set(lines.map((i) => i.product_id)).size === lines.length;
const submitSchema = z
  .object({
    wholesaler_id: key,
    transcript,
    language_mode: language,
    source,
    items: z.array(item).min(1).max(100).refine(unique, "Duplicate SKU"),
    idempotency_key: key,
    source_order_id: key.optional(),
    delivery_address: z.string().trim().refine(validDeliveryAddress, "Enter a delivery address with a building, street or area."),
    notes: z.string().max(2000).optional(),
    reviewed: z.literal(true),
  })
  .strict();
const actionSchema = z
  .object({ version: z.number().int().positive(), idempotency_key: key })
  .strict();
export function createApp(
  db,
  {
    secret,
    io,
    demoMode = process.env.DEMO_MODE === "true",
    localSpeech,
    medicineLookup = createMedicineLookup(),
    demoPassword = process.env.DEMO_PASSWORD || "DealProof-demo-2026!",
  } = {},
) {
  if (!secret || secret.length < 32)
    throw Error("JWT_SECRET must have at least 32 characters");
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    });
    next();
  });
  app.use("/api", rateLimit({ windowMs: 60000, limit: 300 }));
  const route = (fn) => async (req, res, next) => {
    try {
      const data = await fn(req, res);
      if (!res.headersSent) res.json(data ?? { ok: true });
    } catch (e) {
      next(e);
    }
  };
  const preferred = async (uid) =>
    (
      await db.all(
        "SELECT language_mode FROM user_preferences WHERE user_id=?",
        [uid],
      )
    )[0]?.language_mode ?? null;
  const actorData = async (user) => ({
    ...C.publicActor(user),
    preferred_language: await preferred(user.id),
  });
  app.get(
    "/api/health",
    route(async () => {
      await db.all("SELECT 1 AS ok");
      return {
        ok: true,
        database: db.mysql ? "mysql" : "sqlite-demo",
        keyless: true,
      };
    }),
  );
  const supportEmail = process.env.PUBLIC_SUPPORT_EMAIL?.trim();
  const supportPhone = process.env.PUBLIC_SUPPORT_PHONE?.trim();
  const contact = {
    email: z.email().safeParse(supportEmail).success ? supportEmail : undefined,
    phone: /^\+[1-9]\d{6,14}$/.test(supportPhone ?? "") ? supportPhone : undefined,
  };
  const publicContact = contact.email || contact.phone
    ? contact
    : demoMode
      ? { email: "support@example.com", phone: "+12025550142", demo: true }
      : undefined;
  app.get(
    "/api/demo-config",
    route(() =>
      demoMode
        ? {
            enabled: true,
            contact: publicContact,
            accounts: [
              {
                role: "retailer",
                email: "retailer@dealproof.demo",
                password: demoPassword,
              },
              {
                role: "distributor",
                email: "admin@dealproof.demo",
                password: demoPassword,
              },
            ],
          }
        : { enabled: false, contact: publicContact },
    ),
  );
  app.post(
    "/api/login",
    rateLimit({ windowMs: 900000, limit: 30, skipSuccessfulRequests: true }),
    route(async (req) => {
      const { email, password } = z
        .object({ email: z.email(), password: z.string().min(1).max(200) })
        .strict()
        .parse(req.body);
      const [user] = await db.all("SELECT * FROM users WHERE email=?", [email]);
      S.ensure(
        user && (await bcrypt.compare(password, user.password_hash)),
        "Invalid credentials",
        401,
      );
      return {
        token: jwt.sign({ sub: user.id }, secret, {
          expiresIn: "8h",
          issuer: "dealproof",
          audience: "procurement",
        }),
        user: await actorData(user),
      };
    }),
  );
  app.use("/api", async (req, res, next) => {
    try {
      let claims;
      try {
        claims = jwt.verify(
          req.headers.authorization?.replace(/^Bearer /, ""),
          secret,
          {
            issuer: "dealproof",
            audience: "procurement",
            algorithms: ["HS256"],
          },
        );
      } catch {
        throw new S.Fault(401, "Invalid or expired authentication");
      }
      const [user] = await db.all(
        "SELECT id,org_id,email,role FROM users WHERE id=?",
        [claims.sub],
      );
      S.ensure(user, "Unknown user", 401);
      req.actor = await actorData(user);
      next();
    } catch (e) {
      next(e);
    }
  });
  const refresh = (order) => {
    if (io)
      for (const org of [order.retailer_id, order.wholesaler_id])
        io.to(org).emit("refresh");
  };
  registerLocalSpeech(app, route, localSpeech);
  app.get(
    "/api/me",
    route((req) => req.actor),
  );
  app.get(
    "/api/languages",
    route(() =>
      languageMetadata().filter((p) =>
        speechModes.includes(p.id),
      ),
    ),
  );
  app.put(
    "/api/me/language",
    route(async (req) => {
      const { language_mode } = z
        .object({ language_mode: interfaceLanguage })
        .strict()
        .parse(req.body);
      await db.run(
        db.mysql
          ? "INSERT INTO user_preferences VALUES (?,?) ON DUPLICATE KEY UPDATE language_mode=?"
          : "INSERT INTO user_preferences VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET language_mode=?",
        [req.actor.id, language_mode, language_mode],
      );
      return { ...req.actor, preferred_language: language_mode };
    }),
  );
  app.get(
    "/api/catalog",
    route(() => S.catalog(db)),
  );
  app.get(
    "/api/wholesalers",
    route(() =>
      db.all("SELECT id,name FROM organizations WHERE kind='wholesaler'"),
    ),
  );
  app.get(
    "/api/inventory",
    route(async (req) => {
      const distributor = req.actor.role === "distributor";
      const wid = distributor
        ? req.actor.org_id
        : key.parse(req.query.wholesaler_id);
      if (distributor && req.query.wholesaler_id)
        S.ensure(wid === req.query.wholesaler_id, "Access denied", 403);
      const rows = await S.inventory(db, wid);
      if (distributor)
        return rows.map((i) => ({ ...i, available: S.available(i) }));
      // Retailers see a published SKU listing, never private batches or stock controls.
      const byId = new Map();
      for (const row of rows) {
        if (!byId.has(row.product_id))
          byId.set(row.product_id, {
            product_id: row.product_id,
            name: row.name,
            strength: row.strength,
            pack_size: row.pack_size,
            unit: row.unit,
            price_paise: Number(row.price_paise),
            available: 0,
          });
        byId.get(row.product_id).available += S.available(row);
      }
      return [...byId.values()];
    }),
  );
  app.put(
    "/api/inventory/:id",
    route(async (req) => {
      C.role(req.actor, "distributor");
      const input = z
        .object({
          on_hand: quantity,
          price_paise: price,
          reason: z.string().trim().min(1).max(500),
        })
        .strict()
        .parse(req.body);
      await db.transaction(async (d) => {
        const [row] = await d.all(
          "SELECT * FROM inventory WHERE id=? AND wholesaler_id=?" + lock(d),
          [key.parse(req.params.id), req.actor.org_id],
        );
        S.ensure(row, "Inventory not found", 404);
        S.ensure(
          input.on_hand >= row.reserved + row.damaged + row.quarantined,
          "Cannot reduce stock below reserved, damaged and quarantined quantities",
          409,
        );
        await d.run(
          "UPDATE inventory SET on_hand=?,price_paise=?,updated_at=? WHERE id=?",
          [input.on_hand, input.price_paise, S.now(), row.id],
        );
        await S.audit(
          d,
          req.actor,
          "inventory_adjustment",
          row.id,
          row,
          input,
          input.reason,
        );
        if (input.on_hand !== row.on_hand)
          await d.run("INSERT INTO stock_movements VALUES (?,?,?,?,?,?,?)", [
            S.id(),
            row.id,
            null,
            "adjustment",
            input.on_hand - row.on_hand,
            req.actor.id,
            S.now(),
          ]);
      });
    }),
  );
  app.post(
    "/api/pharma/voice/match",
    route(async (req, res) => {
      const input = z
        .object({
          language,
          transcript: z.string().min(1).max(2000).refine((text) => Boolean(text.trim())),
          recognition_confidence: z.number().min(0).max(1).optional(),
          wholesaler_id: key.optional(),
        })
        .strict()
        .parse(req.body);
      const wholesaler = req.actor.role === "distributor" ? req.actor.org_id : input.wholesaler_id;
      if (req.actor.role === "distributor" && input.wholesaler_id)
        S.ensure(input.wholesaler_id === wholesaler, "Access denied", 403);
      const started = performance.now();
      let products = await S.catalog(db);
      if (wholesaler) {
        const listed = new Set((await S.inventory(db, wholesaler)).map((row) => row.product_id));
        products = products.filter((product) => listed.has(product.id));
      }
      const loaded = performance.now();
      const matches = matchMedicines(input.transcript, products, input.recognition_confidence);
      for (const mention of matches.mentions) {
        for (const candidate of mention.candidates) {
          if (candidate.source !== "DealProof") {
            candidate.listed_by_supplier = Boolean(wholesaler) && supplierListsReference(products, candidate);
          }
        }
      }
      res.set("Server-Timing", `catalog;dur=${(loaded - started).toFixed(1)}, match;dur=${(performance.now() - loaded).toFixed(1)}`);
      return matches;
    }),
  );
  app.post(
    "/api/pharma/reference-search",
    rateLimit({ windowMs: 60000, limit: 12 }),
    route(async (req) => {
      C.role(req.actor, "retailer");
      const { name } = z.object({
        name: z.string().trim().min(3).max(65)
          .regex(/^[\p{L}\p{M}\p{N} .+()-]+$/u)
          .refine((value) => /\p{L}/u.test(value)),
      }).strict().parse(req.body);
      try {
        return { candidates: await medicineLookup.search(name, req.actor.org_id) };
      } catch {
        return { candidates: [], offline: true };
      }
    }),
  );
  app.get("/api/unavailable/references", route((req) => {
    C.role(req.actor, "retailer");
    return db.all(
      "SELECT id,wholesaler_id,name,source,verified,at FROM unavailable_medicine_references WHERE org_id=? AND dismissed_at IS NULL ORDER BY at DESC,id",
      [req.actor.org_id],
    );
  }));
  app.post("/api/unavailable/references", route(async (req) => {
    C.role(req.actor, "retailer");
    const input = z.object({ reference_id: key, wholesaler_id: key })
      .strict().parse(req.body);
    const org = req.actor.org_id;
    const candidate = referenceCandidate(input.reference_id) ??
      medicineLookup.candidate(input.reference_id, org);
    S.ensure(candidate, "Look up the medicine again before saving it.", 404);
    const [supplier] = await db.all(
      "SELECT id FROM organizations WHERE kind='wholesaler' AND id=?",
      [input.wholesaler_id],
    );
    S.ensure(supplier, "Choose a supplier.", 404);
    const inventory = await S.inventory(db, supplier.id);
    S.ensure(
      !supplierListsReference(inventory, candidate),
      "This supplier lists that name. Check the exact SKU and pack size in order review.",
    );
    // An explicit, idempotent save is also the retailer-only notification.
    const id = S.hash([org, supplier.id, input.reference_id]);
    await db.transaction(async (d) => {
      await d.run(
        (d.mysql ? "INSERT IGNORE" : "INSERT OR IGNORE") +
          " INTO unavailable_medicine_references(id,org_id,wholesaler_id,reference_id,name,source,at) VALUES (?,?,?,?,?,?,?)",
        [id, org, supplier.id, input.reference_id, candidate.name, candidate.source, S.now()],
      );
      const result = await d.run(
        "UPDATE unavailable_medicine_references SET dismissed_at=NULL,at=? WHERE id=? AND org_id=? AND dismissed_at IS NOT NULL",
        [S.now(), id, org],
      );
      if (result.changes || result.affectedRows)
        await d.run("DELETE FROM unavailable_reference_reads WHERE reference_notice_id=?", [id]);
    });
    io?.to(org).emit("refresh");
    return { id };
  }));
  app.delete("/api/unavailable/references/:id", route(async (req) => {
    C.role(req.actor, "retailer");
    const id = key.parse(req.params.id);
    const org = req.actor.org_id;
    const result = await db.run(
      "UPDATE unavailable_medicine_references SET dismissed_at=? WHERE id=? AND org_id=?",
      [S.now(), id, org],
    );
    S.ensure(result.changes || result.affectedRows, "Saved medicine not found.", 404);
    io?.to(org).emit("refresh");
    return { id };
  }));
  app.post(
    "/api/extract",
    route(async (req) => {
      const input = z
        .object({
          transcript,
          language_mode: language,
          base_order_id: key.optional(),
          wholesaler_id: key.optional(),
        })
        .strict()
        .parse(req.body);
      const products = await S.catalog(db),
        pack = getPack(input.language_mode);
      if (reorderAmendments(input.transcript, pack) !== null) {
        C.role(req.actor, "retailer");
        S.ensure(
          input.base_order_id,
          "Choose an eligible previous order explicitly",
        );
        const base = await C.orderAccess(db, req.actor, input.base_order_id);
        S.ensure(
          base.wholesaler_id === input.wholesaler_id &&
            ["confirmed", "dispatched", "delivered"].includes(base.status),
          "Reorder source unavailable",
        );
        const prior = await db.all(
          "SELECT product_id,requested AS quantity,unit FROM order_items WHERE order_id=?",
          [base.id],
        );
        return {
          ...reorderDraft(input.transcript, products, pack, prior),
          base_order_id: base.id,
        };
      }
      S.ensure(hasOrderText(input.transcript), "Enter or say your order first.");
      const listings = input.wholesaler_id
        ? await S.inventory(db, req.actor.role === "distributor" ? req.actor.org_id : input.wholesaler_id)
        : [];
      if (req.actor.role === "distributor" && input.wholesaler_id)
        S.ensure(input.wholesaler_id === req.actor.org_id, "Access denied", 403);
      const ids = new Set(listings.map((item) => item.product_id));
      return extractLocalized(input.transcript, products, pack, {
        recognitionCatalog: products.filter((product) => ids.has(product.id)),
      });
    }),
  );
  app.post(
    "/api/clarify-strength",
    route(async (req) => {
      const input = z
        .object({
          source: transcript,
          answer: z.string().min(1).max(150),
          language_mode: language,
        })
        .strict()
        .parse(req.body);
      const result = localizedStrength(
        input.source,
        input.answer,
        await S.catalog(db),
        getPack(input.language_mode),
      );
      S.ensure(result, "Choose an exact catalog candidate");
      return result;
    }),
  );
  app.post(
    "/api/orders",
    route(async (req) => {
      const oid = await C.submit(db, req.actor, submitSchema.parse(req.body));
      const order = await C.detail(db, req.actor, oid);
      refresh(order);
      return order;
    }),
  );
  app.get(
    "/api/orders",
    route((req) => C.list(db, req.actor)),
  );
  app.get(
    "/api/orders/:id",
    route((req) => C.detail(db, req.actor, key.parse(req.params.id))),
  );
  app.post(
    "/api/orders/:id/propose",
    route(async (req) => {
      const input = actionSchema
        .extend({
          items: z
            .array(
              z
                .object({ product_id: key, quantity, price_paise: price })
                .strict(),
            )
            .min(1)
            .max(100)
            .refine(unique, "Duplicate SKU"),
          transcript: z.string().max(10000).optional(),
          language_mode: language.optional(),
          source: source.optional(),
        })
        .strict()
        .parse(req.body);
      await C.propose(db, req.actor, key.parse(req.params.id), input);
      const order = await C.detail(db, req.actor, req.params.id);
      refresh(order);
      return order;
    }),
  );
  app.post(
    "/api/orders/:id/voice-adjustment",
    route(async (req) => {
      C.role(req.actor, "distributor");
      const input = z
        .object({ transcript, language_mode: language })
        .strict()
        .parse(req.body);
      const order = await C.detail(db, req.actor, key.parse(req.params.id));
      const products = await S.catalog(db);
      const pack = getPack(input.language_mode);
      const missing = /\bmissing\b/.test(
        canonicalVoice(input.transcript, pack),
      );
      const count = localizedCount(
        input.transcript,
        products,
        missing ? "receipt" : "packing",
        pack,
        !missing,
      );
      S.ensure(
        count.product_id &&
          count.quantity !== null &&
          order.items.some((i) => i.product_id === count.product_id),
        "Clarify exact medicine, strength, quantity and sale unit",
      );
      const line = order.items.find((i) => i.product_id === count.product_id);
      const value =
        count.intent === "missing"
          ? line.requested - count.quantity
          : count.quantity;
      S.ensure(
        value >= 0 && value <= line.requested,
        "Adjustment exceeds requested quantity",
      );
      return {
        product_id: count.product_id,
        quantity: value,
        requires_review: true,
        transcript: input.transcript,
      };
    }),
  );
  for (const action of ["accept", "cancel", "reject", "dispatch", "deliver"])
    app.post(
      `/api/orders/:id/${action}`,
      route(async (req) => {
        await C.transition(
          db,
          req.actor,
          key.parse(req.params.id),
          action,
          actionSchema.parse(req.body),
        );
        const order = await C.detail(db, req.actor, req.params.id);
        refresh(order);
        return order;
      }),
    );
  app.get(
    "/api/orders/:id/history",
    route(async (req) => {
      await C.orderAccess(db, req.actor, key.parse(req.params.id));
      return verifyVoiceEvents(db, req.params.id);
    }),
  );
  app.get(
    "/api/unavailable",
    route((req) => C.shortages(db, req.actor)),
  );
  app.get(
    "/api/notifications",
    route(async (req) => {
      const rows = await db.all(
        "SELECT n.*,e.event_key,e.parameters,r.read_at FROM notifications n LEFT JOIN notification_events e ON e.notification_id=n.id LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=? WHERE n.org_id=? ORDER BY n.at DESC,n.id",
        [req.actor.id, req.actor.org_id],
      );
      const orders = rows.map((row) => ({
        id: row.id,
        order_id: row.order_id,
        kind: row.kind,
        at: row.at,
        read_at: row.read_at,
        unread: !row.read_at,
        message: notificationMessage(
          req.actor.preferred_language ?? "en",
          row.event_key ?? row.kind,
        ),
      }));
      const saved = await db.all(
        "SELECT n.id,n.at,r.read_at FROM unavailable_medicine_references n LEFT JOIN unavailable_reference_reads r ON r.reference_notice_id=n.id AND r.user_id=? WHERE n.org_id=? AND n.dismissed_at IS NULL",
        [req.actor.id, req.actor.org_id],
      );
      return [...orders, ...saved.map((row) => ({
        ...row,
        order_id: null,
        kind: "medicine_unavailable",
        unread: !row.read_at,
        message: notificationMessage(req.actor.preferred_language ?? "en", "medicine_unavailable"),
      }))].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
    }),
  );
  app.post(
    "/api/notifications/read",
    route(async (req) => {
      const { ids } = z
        .object({ ids: z.array(key).max(200) })
        .strict()
        .parse(req.body);
      await db.transaction(async (d) => {
        for (const nid of new Set(ids)) {
          const [notification] = await d.all(
            "SELECT id FROM notifications WHERE id=? AND org_id=?",
            [nid, req.actor.org_id],
          );
          let table = "notification_reads";
          if (!notification) {
            const [saved] = await d.all(
              "SELECT id FROM unavailable_medicine_references WHERE id=? AND org_id=? AND dismissed_at IS NULL",
              [nid, req.actor.org_id],
            );
            S.ensure(saved, "Notification not found", 404);
            table = "unavailable_reference_reads";
          }
          await d.run(
            (d.mysql ? "INSERT IGNORE" : "INSERT OR IGNORE") +
              ` INTO ${table} VALUES (?,?,?)`,
            [nid, req.actor.id, S.now()],
          );
        }
      });
    }),
  );
  app.get(
    "/api/ledger",
    route(async (req) => {
      const orders = await C.list(db, req.actor);
      const entries = [];
      for (const order of orders)
        entries.push(await C.detail(db, req.actor, order.id));
      return {
        language: "en",
        payment_status: "Not recorded; payable is not proof of payment",
        entries,
      };
    }),
  );
  app.get(
    "/api/orders/:id/summary.pdf",
    route(async (req, res) => {
      const order = await C.detail(db, req.actor, key.parse(req.params.id));
      S.ensure(
        !order.historical &&
          ["confirmed", "dispatched", "delivered"].includes(order.status),
        "Summary requires an accepted commercial version",
        409,
      );
      const doc = new PDFDocument({ margin: 40, size: "A4" });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${order.id}-v${order.version}.pdf"`,
      );
      res.flushHeaders();
      doc.pipe(res);
      doc.fontSize(22).text("DealProof | Confirmed order summary");
      doc
        .fontSize(10)
        .text(
          "English commercial record. Not a GST tax invoice or proof of payment.",
        );
      doc
        .moveDown()
        .text(
          `Order: ${order.id} | Version: ${order.version} | Status: ${order.status}`,
        );
      for (const party of order.parties)
        doc.text(
          `${party.id === order.retailer_id ? "Retailer" : "Distributor"}: ${party.name} (${party.id})`,
        );
      doc.text(
        `Delivery address: ${order.delivery_preference || "Not provided"}`,
      );
      doc.text(`Created: ${order.created_at} | Updated: ${order.updated_at}`);
      const approvals = await db.all(
        "SELECT action,at FROM audit_logs WHERE entity_id=? AND action IN ('proposal','accept') ORDER BY at",
        [order.id],
      );
      for (const approval of approvals)
        doc.text(`${approval.action}: ${approval.at}`);
      doc.moveDown().fontSize(13).text("Confirmed medicines");
      for (const item of order.items.filter((i) => i.proposed > 0)) {
        doc
          .moveDown(0.5)
          .fontSize(10)
          .text(
            `${item.name} ${item.strength} | ${item.sku} (${item.product_id}) | ${item.pack_size}`,
          );
        doc.text(
          `${item.proposed} ${item.unit} x INR ${(item.price_paise / 100).toFixed(2)} = INR ${((item.proposed * item.price_paise) / 100).toFixed(2)}`,
        );
      }
      doc
        .moveDown()
        .text(
          `Tax: INR 0.00 (illustrative demo tax) | Payable: INR ${(order.total_paise / 100).toFixed(2)}`,
        );
      doc
        .moveDown()
        .fontSize(13)
        .text("Unavailable quantities (excluded from payable)");
      for (const item of order.items.filter((i) => i.shortage))
        doc
          .fontSize(10)
          .text(
            `${item.name} ${item.strength} | ${item.sku}: ${item.shortage} ${item.unit}`,
          );
      doc.end();
    }),
  );
  app.get(
    "/api/voice-stats",
    route((req) => I.voiceStats(db, req.actor)),
  );
  app.get(
    "/api/reorder-suggestions",
    route((req) => I.reorderSuggestions(db, req.actor)),
  );
  app.get(
    "/api/expiry-alerts",
    route((req) => {
      const days =
        req.query.days === undefined
          ? 90
          : z.coerce.number().int().min(1).max(3650).parse(req.query.days);
      return I.expiryAlerts(db, req.actor, days);
    }),
  );
  app.get(
    "/api/supplier-scores",
    route((req) => I.supplierScores(db, req.actor)),
  );
  app.get(
    "/api/orders/:id/whatsapp-summary",
    route((req) => I.whatsappSummary(db, req.actor, key.parse(req.params.id))),
  );
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "API route not found" }),
  );
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    const status =
      e instanceof z.ZodError ? 422 : e.status || e.statusCode || 500;
    if (status === 500) console.error("Request failed:", req.method, req.route?.path ?? req.path, e.message);
    res.status(status).json({
      code:
        status === 409
          ? "review_required"
          : status === 401
            ? "session_expired"
            : "request_error",
      error:
        status === 500
          ? "Internal server error"
          : e instanceof z.ZodError
            ? e.issues
                .map((i) => `${i.path.join(".")}: ${i.message}`)
                .join("; ")
            : e.message,
    });
  });
  return app;
}
