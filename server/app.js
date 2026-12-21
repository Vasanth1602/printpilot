import express from "express";
import { orderRoutes } from "./routes/orders.js";
import { readShop } from "./services/shop.js";
import authRoutes from "./routes/auth.js";
import dashboardRoutes from "./routes/dashboard.js";
import multer from "multer";
import { PDFDocument, EncryptedPDFError, rgb, StandardFonts } from "pdf-lib";
import { quote, maxBytes, InputError } from "../shared/quote.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxBytes,
    files: 1,
    fields: 1,
    fieldSize: 4096,
    parts: 3,
  },
});

async function countPages(file) {
  if (!file) throw new InputError("Choose a PDF first.");
  if (!file.buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    throw new InputError("Choose a valid PDF file.");
  }
  try {
    const doc = await PDFDocument.load(file.buffer, {
      throwOnInvalidObject: true,
      updateMetadata: false,
    });
    return doc.getPageCount();
  } catch (error) {
    if (error instanceof EncryptedPDFError)
      throw new InputError("Remove the PDF password and try again.");
    throw new InputError("This PDF could not be read. Try exporting it again.");
  }
}

export const app = express();
app.disable("x-powered-by");
app.use("/api", authRoutes);
app.use("/api/shopkeeper", dashboardRoutes);
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.get("/api/shop", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await readShop());
  } catch {
    res
      .status(503)
      .json({ error: "Shop pricing is unavailable. Check MongoDB and retry." });
  }
});

// A synthetic document lets visitors try the entire quote flow without personal files.
app.get("/api/sample.pdf", async (_req, res) => {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= 5; i++) {
    const page = doc.addPage([595, 842]);
    const blue = rgb(0.15, 0.32, 0.92);
    page.drawText("PRINTPILOT     /     SAMPLE DOCUMENT", {
      x: 50,
      y: 760,
      size: 16,
      font: bold,
      color: blue,
    });
    page.drawText("Page 0" + i, { x: 46, y: 600, size: 84, font: bold });
    page.drawText("A4    /    210 x 297 mm", { x: 50, y: 550, size: 20 });
    for (let x = 0; x < 5; x++) {
      page.drawRectangle({
        x: 50 + 100 * x,
        y: 65,
        width: 92,
        height: 80 + 70 * ((x + i) % 5),
        color: x === i - 1 ? blue : rgb(0.78, 0.84, 1),
      });
    }
  }
  res.type("pdf").send(Buffer.from(await doc.save()));
});

// Quotes and orders must validate the same document and charge the same price.
async function readSubmission(req) {
  let settings;
  try {
    settings = JSON.parse(req.body?.settings);
  } catch {
    throw new InputError("Print settings must be valid JSON.");
  }
  const total = await countPages(req.file);
  let shop;
  try {
    shop = await readShop();
  } catch {
    throw new PricingUnavailable();
  }
  return { settings, pricing: quote(total, settings, shop.rates) };
}

class PricingUnavailable extends Error {}

app.use("/api", orderRoutes(upload.single("document"), readSubmission));

app.post("/api/quote", upload.single("document"), async (req, res) => {
  const { pricing } = await readSubmission(req);
  res.set("Cache-Control", "no-store").json(pricing);
});

app.use("/api", (_req, res) =>
  res.status(404).json({ error: "No such endpoint." }),
);
app.use((err, _req, res, _next) => {
  if (err instanceof PricingUnavailable)
    return res
      .status(503)
      .json({ error: "Shop pricing is unavailable. Check MongoDB and retry." });
  if (err instanceof multer.MulterError) {
    const large = err.code === "LIMIT_FILE_SIZE";
    return res.status(large ? 413 : 400).json({
      error: large
        ? "PDF must be 20 MB or smaller."
        : "Send one PDF and its settings.",
    });
  }
  if (err instanceof InputError)
    return res.status(422).json({ error: err.message });
  console.error(err.message);
  res
    .status(500)
    .json({ error: "Unable to calculate this quote. Please retry." });
});
