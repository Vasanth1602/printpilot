import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app } from "../app.js";
import { quote, defaults, selectPages } from "../../shared/quote.js";

test("odd duplex selections start each copy on its own sheet", () => {
  const result = quote(5, { ...defaults, copies: 3, duplex: true });
  assert.equal(result.sheets, 9);
  assert.equal(result.sides, 15);
  assert.equal(result.totalPaise, 3000);
});

test("page ranges are sorted and de-duplicated", () => {
  assert.deepEqual(selectPages("5, 1-3, 2-4", 6), [1, 2, 3, 4, 5]);
});

for (const range of ["0", "6", "4-3", "2,,4", "1-", "1.5", "1-9999999999"]) {
  test("rejects invalid selection " + range, () =>
    assert.throws(() => selectPages(range, 5)),
  );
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

test("rejects a forged price or invalid copies", () => {
  for (const patch of [
    { totalPaise: 0 },
    { copies: -1 },
    { copies: 21 },
    { copies: 1.5 },
  ]) {
    assert.throws(() => quote(5, { ...defaults, ...patch }));
  }
});

test("rejects renamed text and truncated PDFs", async () => {
  for (const data of ["foo", "%PDF-1.7\ntruncated"]) {
    await request(app)
      .post("/api/quote")
      .field("settings", JSON.stringify(defaults))
      .attach("document", Buffer.from(data), "fake.pdf")
      .expect(422);
  }
});
