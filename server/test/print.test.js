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
  const reports = [];
  const adapter = {
    reserve: async ({ id }) => ({
      id,
      granted: true,
      dispatchBy: new Date(Date.now() + 30000).toISOString(),
    }),
    report: async () => {},
  };
  const run = (convert) =>
    submitJob(
      qz,
      "PP-123456789A",
      async (path, options) => {
        if (options?.method === "POST") return adapter.reserve(options.update);
        if (options?.update) {
          reports.push(options.update.state);
          return adapter.report();
        }
        return path.endsWith("/document") ? "sample" : order;
      },
      (value) => Buffer.from(value).toString("base64"),
      convert ??
        ((value, pages) => {
          assert.deepEqual(pages, [2, 4, 5]);
          return value;
        }),
    );
  return { order, qz, jobs, run, adapter, reports };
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
  const { qz, run, reports } = fixture();
  let attempts = 0;
  qz.print = async () => {
    attempts++;
    throw new Error("Disconnected");
  };
  await assert.rejects(run, /Check the print queue/);
  assert.equal(attempts, 1);
  assert.deepEqual(reports, ["uncertain"]);
});

test("lost or replayed permission cannot print", async () => {
  const { adapter, run, jobs } = fixture();
  adapter.reserve = async () => {
    throw new Error("lost");
  };
  await assert.rejects(run, /lost/);
  adapter.reserve = async ({ id }) => ({ id, granted: false });
  await assert.rejects(run, /No new print/);
  assert.equal(jobs.length, 0);
});
test("expired permission records failure before dispatch", async () => {
  const { adapter, run, jobs, reports } = fixture();
  adapter.reserve = async ({ id }) => ({
    id,
    granted: true,
    dispatchBy: new Date(0).toISOString(),
  });
  await assert.rejects(run, /expired/);
  assert.equal(jobs.length, 0);
  assert.deepEqual(reports, ["failed_before_dispatch"]);
});
test("lost outcome response retries only the report", async () => {
  const { adapter, run, jobs, reports } = fixture();
  adapter.report = async () => {
    if (reports.length === 1) throw new Error("lost");
  };
  await run();
  assert.equal(jobs.length, 1);
  assert.deepEqual(reports, ["submitted", "submitted"]);
});
test("QZ offline and conversion failure do not reserve", async () => {
  const { adapter, run, qz, jobs } = fixture();
  let attempts = 0;
  adapter.reserve = async () => {
    attempts++;
  };
  qz.websocket.isActive = () => false;
  qz.websocket.connect = async () => {
    throw new Error("denied");
  };
  await assert.rejects(run, /Start QZ/);
  qz.websocket.isActive = () => true;
  await assert.rejects(
    () =>
      run(async () => {
        throw new Error("conversion failed");
      }),
    /conversion failed/,
  );
  assert.equal(attempts, 0);
  assert.equal(jobs.length, 0);
});
