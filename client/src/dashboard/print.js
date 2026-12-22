import { ordersApi } from "./orders.js";

const target = "Microsoft Print to PDF";

// QZ expects a base64 string without the data URL prefix.
function encodePdf(bytes) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("Could not prepare the PDF."));
    reader.readAsDataURL(new Blob([bytes], { type: "application/pdf" }));
  });
}

export async function sendVirtualPrint(reference, reservation) {
  const { default: qz } = await import("qz-tray");
  return submitJob(
    qz,
    reference,
    ordersApi,
    encodePdf,
    convertMono,
    reservation,
  );
}

async function report(request, path, state) {
  // Only the result write is safe to retry. Never repeat qz.print here.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await request(path, {
        update: { state },
        signal: AbortSignal.timeout(10000),
      });
    } catch (err) {
      if (err.status && err.status < 500) throw err;
    }
  }
  throw new Error(
    "Could not save the print result. Check the queue and reopen the order before deciding what to do.",
  );
}

async function convertMono(bytes, pages) {
  const { grayscalePdf } = await import("./grayscale.js");
  return grayscalePdf(bytes, pages);
}

export async function submitJob(
  qz,
  reference,
  request,
  encode,
  convert = convertMono,
  reservation = { count: 0, intent: "initial", confirmed: false },
) {
  const connect = !qz.websocket.isActive();
  if (connect) {
    try {
      await qz.websocket.connect({ host: "localhost", retries: 0 });
    } catch {
      throw new Error(
        "Start QZ Tray and allow the local connection, then retry.",
      );
    }
  }
  try {
    const queue = await qz.printers.find(target).catch(() => null);
    if (queue !== target)
      throw new Error(
        "Microsoft Print to PDF is unavailable. Check Windows printers and QZ permissions.",
      );

    // Recheck after QZ permission prompts. The dialog may have become stale.
    const order = await request("/" + reference);
    if (order.status !== "APPROVED" || order.document.expired)
      throw new Error(
        "This order is no longer printable. Reopen it to check its status.",
      );
    const pdf = await request("/" + reference + "/document", {
      document: true,
    });
    const { copies, duplex, mode } = order.settings;
    const id = crypto.randomUUID();
    const config = qz.configs.create(target, {
      jobName: "PrintPilot " + reference + " " + id.slice(0, 8),
      units: "mm",
      size: { width: 210, height: 297 },
      copies,
      duplex,
      colorType: mode === "mono" ? "grayscale" : "color",
    });
    const pages = order.pricing.pages;
    const mono = mode === "mono";
    // Mono conversion already extracts the requested pages, in document order.
    const data = await encode(mono ? await convert(pdf, pages) : pdf);
    const path = "/" + reference + "/print-attempts";
    const resultPath = path + "/" + id;
    const grant = await request(path, {
      method: "POST",
      update: { ...reservation, id },
      signal: AbortSignal.timeout(10000),
    });
    if (grant.granted !== true || grant.id !== id)
      throw new Error("No new print permission. Check the print history.");
    if (
      !(Date.parse(grant.dispatchBy) > Date.now()) ||
      !qz.websocket.isActive()
    ) {
      await report(request, resultPath, "failed_before_dispatch");
      throw new Error(
        "The print permission expired or QZ disconnected before sending.",
      );
    }
    try {
      await qz.print(config, [
        {
          type: "pixel",
          format: "pdf",
          flavor: "base64",
          data,
          options: mono ? {} : { pageRanges: pages.join(",") },
        },
      ]);
    } catch {
      await report(request, resultPath, "uncertain");
      throw new Error(
        "Submission could not be confirmed. Check the print queue before retrying.",
      );
    }
    await report(request, resultPath, "submitted");
  } finally {
    if (connect && qz.websocket.isActive())
      await qz.websocket.disconnect().catch(() => {});
  }
}
