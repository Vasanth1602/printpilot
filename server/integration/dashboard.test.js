import { after, before, beforeEach, test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { app } from "../app.js";
import { phoneApp } from "../phone.js";
import { defaultShop } from "../../shared/shop.js";
import { database, closeDatabase } from "../database.js";
import { defaults } from "../../shared/quote.js";

const randomKey = () => randomBytes(32).toString("hex");
const dbName = "printpilot_dashboard_test_" + randomKey().slice(0, 16);
const url = "/api/shopkeeper/orders";
let db, owner, sample, folder;

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = randomKey();
  process.env.SHOP_SETUP_CODE = randomKey();
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/" + dbName;
  folder = await mkdtemp(path.join(tmpdir(), "printpilot-dashboard-"));
  process.env.PRINTPILOT_UPLOAD_DIR = folder;
  db = await database();
  assert.equal(db.connection.name, dbName);
  owner = request.agent(app);
  await owner
    .post("/api/auth/register")
    .send({
      name: "Test owner",
      email: "dashboard@example.test",
      password: randomKey(),
      setupCode: process.env.SHOP_SETUP_CODE,
    })
    .expect(201);
  sample = (await request(app).get("/api/sample.pdf").expect(200)).body;
});

beforeEach(async () => {
  assert.equal(db.connection.name, dbName);
  await db.Order.deleteMany({});
  await db.Shopkeeper.updateOne({}, { $unset: { profile: 1 } });
});

after(async () => {
  try {
    if (db?.connection.name === dbName) await db.connection.dropDatabase();
  } finally {
    await closeDatabase();
    if (folder) await rm(folder, { recursive: true, force: true });
  }
});

async function place(filename = "test.pdf") {
  const token = randomKey();
  const { body } = await request(app)
    .post("/api/orders")
    .set("X-Order-Token", token)
    .field("settings", JSON.stringify({ ...defaults, duplex: true, copies: 3 }))
    .attach("document", sample, filename)
    .expect(201);
  return {
    reference: body.orderNumber,
    token,
    endpoint: url + "/" + body.orderNumber,
  };
}

function change(order, from, status, reason) {
  return owner.patch(order.endpoint + "/status").send({ from, status, reason });
}

function customer(order) {
  return request(app)
    .get("/api/orders/receipt")
    .set("X-Order-Token", order.token);
}

const printPath = (o) => o.endpoint + "/print-attempts";
const grant = (
  o,
  id = randomUUID(),
  count = 0,
  intent = "initial",
  confirmed = false,
) => owner.post(printPath(o)).send({ id, intent, count, confirmed });
const report = (o, id, state) =>
  owner.patch(printPath(o) + "/" + id).send({ state });
async function approved() {
  const o = await place();
  await change(o, "PENDING", "APPROVED").expect(200);
  return o;
}

test("one fresh grant for competing prints and confirmed reprints, no customer history", async () => {
  const o = await approved();
  const results = await Promise.all([grant(o), grant(o)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const id = results.find((r) => r.status === 201).body.id;
  assert.equal((await grant(o, id).expect(200)).body.granted, false);
  await change(o, "APPROVED", "READY").expect(409);
  await change(o, "APPROVED", "REJECTED", "Closed").expect(409);
  await report(o, id, "submitted").expect(200);
  await report(o, id, "submitted").expect(200);
  await grant(o, randomUUID(), 1, "reprint").expect(409);
  const pair = await Promise.all([
    grant(o, randomUUID(), 1, "reprint", true),
    grant(o, randomUUID(), 1, "reprint", true),
  ]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [201, 409]);
  await report(o, id, "uncertain").expect(409);
  const details = (await owner.get(o.endpoint)).body;
  assert.equal(details.attemptCount, 2);
  assert.equal(details.status, "APPROVED");
  assert.equal(details.printAttempts[1].state, "reserved");
  assert.equal((await customer(o)).body.printAttempts, undefined);
});

test("an abandoned reservation blocks until checked and late reports cannot undo resolution", async () => {
  const o = await approved();
  const id = randomUUID();
  await grant(o, id).expect(201);
  await report(o, id, "cleared_for_retry").expect(409);
  await db.Order.updateOne(
    { orderNumber: o.reference },
    { $set: { "printAttempts.0.dispatchBy": new Date(0) } },
  );
  assert.equal(
    (await owner.get(o.endpoint)).body.printAttempts[0].state,
    "uncertain",
  );
  await change(o, "APPROVED", "READY").expect(409);
  await grant(o, randomUUID(), 1, "retry", true).expect(409);
  await report(o, id, "cleared_for_retry").expect(200);
  await report(o, id, "submitted").expect(409);
  const retry = randomUUID();
  await grant(o, retry, 1, "retry", true).expect(201);
  await report(o, retry, "uncertain").expect(200);
  await report(o, retry, "verified_sent").expect(200);
  await change(o, "APPROVED", "READY").expect(200);
});

test("owner access, PDF availability and legacy approval confirmation are enforced", async () => {
  const o = await place();
  await request(app)
    .post(printPath(o))
    .set("X-Order-Token", o.token)
    .send({})
    .expect(401);
  await request(app)
    .patch(printPath(o) + "/" + randomUUID())
    .send({})
    .expect(401);
  await grant(o).expect(409);
  await change(o, "PENDING", "APPROVED").expect(200);
  const filter = { orderNumber: o.reference };
  await db.Order.updateOne(filter, { $unset: { printAttempts: 1 } });
  await grant(o).expect(409);
  const id = randomUUID();
  await grant(o, id, 0, "initial", true).expect(201);
  await report(o, id, "failed_before_dispatch").expect(200);
  await db.Order.updateOne(filter, {
    $set: { "document.expiresAt": new Date(0) },
  });
  await grant(o, randomUUID(), 1, "retry", true).expect(410);
  await db.Order.updateOne(filter, { $set: { shop: "other" } });
  await grant(o).expect(404);
});

test("missing and removed documents cannot be reserved", async () => {
  const o = await approved();
  const filter = { orderNumber: o.reference };
  await db.Order.updateOne(filter, {
    $set: { "document.removedAt": new Date() },
  });
  await grant(o).expect(410);
  await db.Order.updateOne(filter, {
    $unset: { "document.removedAt": 1 },
    $set: { "document.storageKey": randomUUID() + ".pdf" },
  });
  await grant(o).expect(410);
  assert.equal((await owner.get(o.endpoint)).body.attemptCount, 0);
});

test("a late success can reconcile uncertainty before an owner decision", async () => {
  const o = await approved();
  const id = randomUUID();
  const results = await Promise.all([grant(o, id), grant(o, id)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  assert.equal(results.filter((r) => r.body.granted).length, 1);
  await report(o, id, "uncertain").expect(200);
  await report(o, id, "submitted").expect(200);
  await report(o, id, "cleared_for_retry").expect(409);
  assert.equal((await owner.get(o.endpoint)).body.attemptCount, 1);
});

test("reservation races safely against readiness and rejection", async () => {
  for (const status of ["READY", "REJECTED"]) {
    const o = await approved();
    const results = await Promise.all([
      grant(o),
      change(
        o,
        "APPROVED",
        status,
        status === "REJECTED" ? "closed" : undefined,
      ),
    ]);
    assert.equal(results.filter((r) => r.status === 409).length, 1);
    assert.equal(results.filter((r) => r.ok).length, 1);
  }
});

test("shop configuration is owner-only and cannot change old order prices", async () => {
  const endpoint = "/api/shopkeeper/settings";
  const profile = { name: "Campus Print", rates: { mono: 150, color: 625 } };
  await request(app).get("/api/shop").expect(200, defaultShop);
  await request(app).put(endpoint).send(profile).expect(401);
  await owner
    .put(endpoint)
    .send({ ...profile, name: " " })
    .expect(422);
  await owner
    .put(endpoint)
    .send({ ...profile, rates: { mono: -1, color: 1.2 } })
    .expect(422);
  await owner
    .put(endpoint)
    .send({ ...profile, shop: "other" })
    .expect(422);
  const old = await place();
  await owner.put(endpoint).send(profile).expect(200, profile);
  await request(app).get("/api/shop").expect(200, profile);
  assert.equal((await customer(old)).body.pricing.totalPaise, 3000);
  await request(app)
    .post("/api/orders")
    .set("X-Order-Token", randomKey())
    .set("X-Quote-Paise", "1000")
    .field("settings", JSON.stringify(defaults))
    .attach("document", sample, "old-price.pdf")
    .expect(409);
  assert.equal(await db.Order.countDocuments(), 1);
  const fresh = await place();
  assert.equal((await customer(fresh)).body.pricing.totalPaise, 2250);
});

test("phone demo serves public orders and excludes owner routes", async () => {
  const phone = request(phoneApp(app, folder));
  await phone.get("/api/shop").expect(200, defaultShop);
  await phone.get("/api/auth/me").expect(404);
  await phone.post("/api/auth/login").send({}).expect(404);
  await phone.get("/api/shopkeeper/customer-link").expect(404);
  await phone.get("/api/shopkeeper/orders").expect(404);
  await phone.put("/api/shopkeeper/settings").send(defaultShop).expect(404);
  await request(app).get("/api/shopkeeper/customer-link").expect(401);
  await owner.get("/api/shopkeeper/customer-link").expect(200, { url: null });
  const token = randomKey();
  const result = await phone
    .post("/api/orders")
    .set("X-Order-Token", token)
    .field("settings", JSON.stringify(defaults))
    .attach("document", sample, "phone.pdf")
    .expect(201);
  await phone
    .get("/api/orders/receipt")
    .set("X-Order-Token", token)
    .expect(200);
  await owner.get(url + "/" + result.body.orderNumber).expect(200);
});

test("customer receipt tokens cannot act as shopkeeper credentials", async () => {
  const order = await place();
  for (const endpoint of [url, order.endpoint, order.endpoint + "/document"]) {
    await request(app)
      .get(endpoint)
      .set("X-Order-Token", order.token)
      .expect(401);
  }
  await request(app)
    .patch(order.endpoint + "/status")
    .send({ from: "PENDING", status: "APPROVED" })
    .expect(401);
  await customer(order).expect(200);
});

test("another shop's orders, documents and counts are isolated", async () => {
  const order = await place();
  await db.Order.updateOne(
    { orderNumber: order.reference },
    { $set: { shop: "other" } },
  );
  const { body } = await owner.get(url).expect(200);
  assert.equal(body.count, 0);
  assert.equal(body.summary.total, 0);
  await owner.get(url).query({ shop: "other" }).expect(400);
  await owner.get(order.endpoint).expect(404);
  await owner.get(order.endpoint + "/document").expect(404);
  await change(order, "PENDING", "APPROVED").expect(404);
});

test("search is literal, filtered totals are separate and page sizes are bounded", async () => {
  await place("abc.pdf");
  const order = await place("lecture[1].pdf");
  const { body } = await owner
    .get(url)
    .query({ q: "[1]", status: "PENDING" })
    .expect(200);
  assert.equal(body.count, 1);
  assert.equal(body.summary.pending, 2);
  assert.equal(body.items[0].orderNumber, order.reference);
  assert.equal(body.items[0].document.storageKey, undefined);
  assert.equal(body.items[0].tokenHash, undefined);
  const second = await owner.get(url).query({ page: 2, limit: 1 }).expect(200);
  assert.equal(second.body.items.length, 1);
  await owner.get(url).query({ limit: 51 }).expect(400);
  await owner
    .get(url)
    .query({ scope: "active", status: "COLLECTED" })
    .expect(400);
});

test("the protected preview serves the original PDF without caching", async () => {
  const order = await place();
  const response = await owner.get(order.endpoint + "/document").expect(200);
  assert.match(response.headers["content-type"], /application\/pdf/);
  assert.match(response.headers["cache-control"], /no-store/);
  assert.deepEqual(response.body, sample);
});

test("an expired document is unavailable for preview or approval", async () => {
  const order = await place();
  await db.Order.updateOne(
    { orderNumber: order.reference },
    { $set: { "document.expiresAt": new Date(0) } },
  );
  await owner.get(order.endpoint + "/document").expect(410);
  await change(order, "PENDING", "APPROVED").expect(410);
  await change(
    order,
    "PENDING",
    "REJECTED",
    "Please submit a fresh PDF.",
  ).expect(200);
});

test("the collection lifecycle updates the receipt, history and collected value", async () => {
  const order = await place();
  await change(order, "PENDING", "READY").expect(422);
  await change(order, "PENDING", "APPROVED").expect(200);
  await change(order, "APPROVED", "READY").expect(200);
  assert.equal((await customer(order)).body.status, "READY");
  assert.equal((await owner.get(url)).body.summary.collectedPaise, 0);
  await change(order, "READY", "COLLECTED").expect(200);
  const details = (await owner.get(order.endpoint).expect(200)).body;
  assert.deepEqual(
    details.history.map((e) => e.to),
    ["APPROVED", "READY", "COLLECTED"],
  );
  assert.equal(details.history[0].owner, undefined);
  assert.equal((await owner.get(url + "?scope=active")).body.count, 0);
  const history = (await owner.get(url + "?scope=history")).body;
  assert.equal(history.count, 1);
  assert.equal(history.summary.collected, 1);
  assert.equal(history.summary.collectedPaise, 3000);
  await change(order, "COLLECTED", "APPROVED").expect(422);
});

test("rejection requires a customer-visible reason and never contributes to collected value", async () => {
  const order = await place();
  await change(order, "PENDING", "REJECTED", "  ").expect(422);
  await change(order, "PENDING", "REJECTED", "Please resend page 2.").expect(
    200,
  );
  const { body } = await customer(order).expect(200);
  assert.equal(body.rejectionReason, "Please resend page 2.");
  assert.equal(body.status, "REJECTED");
  assert.equal((await owner.get(url)).body.summary.collectedPaise, 0);
});

test("two tabs acting on the same pending order produce one transition", async () => {
  const order = await place();
  const pair = await Promise.all([
    change(order, "PENDING", "APPROVED"),
    change(order, "PENDING", "REJECTED", "Shop closing."),
  ]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409]);
  const { body } = await owner.get(order.endpoint).expect(200);
  assert.equal(body.history.length, 1);
});
