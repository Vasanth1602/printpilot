import test from "node:test";
import assert from "node:assert/strict";
import { submitJob } from "../../client/src/dashboard/print.js";

// Exercise the browser adapter without opening a socket or a print queue.
function fixture() {
  const jobs = [];
  const order = {
    status: "APPROVED",
    document: { expired: false },
    settings: { mode: "mono", copies: 3, duplex: true },
    pricing: { pages: [2, 4, 5] },
  };
  const qz = {
    websocket: { isActive: () => true },
    printers: { find: async () => "Microsoft Print to PDF" },
    configs: { create: (name, options) => ({ name, options }) },
    print: async (config, data) => jobs.push({ config, data }),
  };
  const run = () =>
    submitJob(
      qz,
      "PP-123456789A",
      async (path) => (path.endsWith("/document") ? "sample" : order),
      (value) => Buffer.from(value).toString("base64"),
      (value, pages) => {
        assert.deepEqual(pages, [2, 4, 5]);
        return value;
      },
    );
  return { order, qz, jobs, run };
}

test("virtual job uses the selected pages and verified A4 print settings", async () => {
  const { jobs, run, order } = fixture();
  await run();
  assert.equal(jobs.length, 1);
  const { config, data } = jobs[0];
  assert.equal(config.name, "Microsoft Print to PDF");
  assert.equal(config.options.units, "mm");
  assert.deepEqual(config.options.size, { width: 210, height: 297 });
  assert.equal(config.options.colorType, "grayscale");
  assert.equal(config.options.copies, 3);
  assert.equal(config.options.duplex, true);
  assert.equal(data[0].options.pageRanges, undefined);
  assert.equal(data[0].data, "c2FtcGxl");
  assert.equal(order.status, "APPROVED");
});

test("colour jobs keep the source PDF and send the original page range", async () => {
  const { order, run, jobs } = fixture();
  order.settings.mode = "color";
  await run();
  assert.equal(jobs[0].config.options.colorType, "color");
  assert.equal(jobs[0].data[0].options.pageRanges, "2,4,5");
});

test("virtual printing refuses a different printer, expired PDF or stale approval", async () => {
  const { order, qz, jobs, run } = fixture();
  order.status = "REJECTED";
  await assert.rejects(run, /no longer printable/);
  order.status = "APPROVED";
  order.document.expired = true;
  await assert.rejects(run, /no longer printable/);
  order.document.expired = false;
  qz.printers.find = async () => "Office printer";
  await assert.rejects(run, /unavailable/);
  assert.equal(jobs.length, 0);
});

test("a failed submission never retries automatically", async () => {
  const { qz, run } = fixture();
  let attempts = 0;
  qz.print = async () => {
    attempts++;
    throw new Error("Disconnected");
  };
  await assert.rejects(run, /Check the print queue/);
  assert.equal(attempts, 1);
});
