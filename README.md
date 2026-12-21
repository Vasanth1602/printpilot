# PrintPilot

PrintPilot helps a customer preview a PDF and check a local print shop's price before ordering. The current milestone covers quoting. It does not store an order or send the customer's PDF to a printer.

## Run the quote demo

Use Node.js 24 and npm. From the repository root, run `npm ci` and then `npm run dev`. Open [PrintPilot](http://127.0.0.1:5173). The server only listens on the local computer.

Select **Try a sample PDF**, choose **Double-sided**, and set copies to three. The five-page sample should use nine A4 sheets and cost ₹30 at ₹2 per printed side. Select **Review quote** to have Express verify the document and settings. Colour costs ₹5 per printed side. These are sample rates.

## How it works

- React uses PDF.js for local preview. The browser calculates an immediate estimate using the shared pricing module.
- Express receives a PDF and JSON settings in a multipart request to `POST /api/quote`. It reads the file in memory with pdf-lib, counts the pages independently and recalculates the quote. It does not persist the PDF.
- The page selector normalizes overlapping ranges in document order. Duplex sheet counts round up per copy. The demo accepts 1–200 pages, 1–20 copies and files up to 20 MB.

## Checks

- `npm test` runs pricing, validation and HTTP tests.
- `npm run test:browser` runs Playwright against mobile and desktop layouts. Windows uses installed Edge. On other platforms run `npx playwright install chromium` first.
- `npm run build` builds the frontend. Use `npm start` after building to serve the production bundle instead of the dev server.

The [standalone printer check](tools/print-check/README.md) uses synthetic input on Windows. QZ Tray is optional for the quote demo. MongoDB persistence, shop accounts, order tracking and dispatch integration are planned for later milestones.
