import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { app } from "../app.js";
import { closeDatabase, database } from "../database.js";
import { cleanExpired } from "../services/order-files.js";
import { digest } from "../services/orders.js";
import { defaults } from "../../shared/quote.js";

const randomToken = () => randomBytes(32).toString("hex");
const testName = "printpilot_test_" + randomToken().slice(0, 16);
const settings = { ...defaults, copies: 3, duplex: true };
let dir, db, sample;

before(async () => {
  // Never connect to a user-provided URI or touch the normal upload directory.
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/" + testName;
  dir = await mkdtemp(path.join(tmpdir(), "printpilot-test-"));
  process.env.PRINTPILOT_UPLOAD_DIR = dir;
  db = await database();
  assert.equal(db.connection.name, testName);
  sample = (await request(app).get("/api/sample.pdf").expect(200)).body;
});

after(async () => {
  try {
    if (db?.connection.name === testName) await db.connection.dropDatabase();
  } finally {
    await closeDatabase();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

function submit(token, input = settings, data = sample) {
  return request(app)
    .post("/api/orders")
    .set("X-Order-Token", token)
    .field("settings", JSON.stringify(input))
    .attach("document", data, "worksheet.pdf");
}

function fetchReceipt(token) {
  return request(app).get("/api/orders/receipt").set("X-Order-Token", token);
}

test("API counts uploaded pages and returns the colour price", async () => {
  const sample = await request(app).get("/api/sample.pdf").expect(200);
  const { body } = await request(app)
    .post("/api/quote")
    .field(
      "settings",
      JSON.stringify({ ...defaults, range: "2,4-5", copies: 2, mode: "color" }),
    )
    .attach("document", sample.body, "test.pdf")
    .expect(200);
  assert.deepEqual(body, {
    totalPages: 5,
    pages: [2, 4, 5],
    sides: 6,
    sheets: 6,
    unitPaise: 500,
    totalPaise: 3000,
  });
});

test("database health confirms a live connection", async () => {
  await request(app)
    .get("/api/health/db")
    .expect(200, { status: "ok", database: "connected" });
});

test("submission stores one PDF and returns a private, repriced receipt", async () => {
  const token = randomToken();
  const { body } = await submit(token).expect(201);
  assert.match(body.orderNumber, /^PP-[A-F0-9]{10}$/);
  assert.equal(body.status, "PENDING");
  assert.equal(body.pricing.totalPages, 5);
  assert.equal(body.pricing.totalPaise, 3000);
  assert.equal(body.pricing.sheets, 9);
  assert.equal(body.document.expired, false);
  assert.equal(body.document.name, "worksheet.pdf");
  const stored = await db.Order.findOne({ tokenHash: digest(token) }).lean();
  assert.equal(stored.orderNumber, body.orderNumber);
  assert.equal(JSON.stringify(stored).includes(token), false);
  assert.deepEqual(
    await readFile(path.join(dir, stored.document.storageKey)),
    sample,
  );
  assert.equal(
    JSON.stringify(body).includes(stored.document.storageKey),
    false,
  );
  assert.equal(body.tokenHash, undefined);
  assert.equal(body.requestHash, undefined);
  const result = await fetchReceipt(token).expect(200);
  assert.deepEqual(result.body, body);
  await fetchReceipt(randomToken()).expect(404);
  await fetchReceipt(body.orderNumber).expect(400);
});

test("concurrent retries share one order number and leave one new file", async () => {
  const token = randomToken();
  const beforeFiles = (await readdir(dir)).length;
  const pair = await Promise.all([submit(token), submit(token)]);
  assert.deepEqual(pair.map((res) => res.status).sort(), [200, 201]);
  assert.equal(pair[0].body.orderNumber, pair[1].body.orderNumber);
  assert.equal(await db.Order.countDocuments({ tokenHash: digest(token) }), 1);
  await submit(token).expect(200);
  await submit(token, { ...settings, copies: 1 }).expect(409);
  assert.equal((await readdir(dir)).length, beforeFiles + 1);
});

test("invalid requests leave the database and the upload folder unchanged", async () => {
  const count = await db.Order.countDocuments();
  const files = await readdir(dir);
  await request(app).post("/api/orders").expect(400);
  await submit(randomToken(), settings, Buffer.from("not a PDF")).expect(422);
  await submit(randomToken(), { ...settings, range: "1-6" }).expect(422);
  await submit(randomToken(), { ...settings, totalPaise: 1 }).expect(422);
  assert.equal(await db.Order.countDocuments(), count);
  assert.deepEqual(await readdir(dir), files);
});

test("expiration removes just the expired PDF and keeps the receipt", async () => {
  const token = randomToken();
  await submit(token).expect(201);
  const order = await db.Order.findOneAndUpdate(
    { tokenHash: digest(token) },
    { $set: { "document.expiresAt": new Date(0) } },
  );
  const files = await readdir(dir);
  await cleanExpired();
  await cleanExpired();
  assert.deepEqual(
    await readdir(dir),
    files.filter((file) => file !== order.document.storageKey),
  );
  const response = await fetchReceipt(token).expect(200);
  assert.equal(response.body.document.expired, true);
  assert.equal(response.body.orderNumber, order.orderNumber);
});
