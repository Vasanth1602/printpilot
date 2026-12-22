# PrintPilot

PrintPilot is a MERN app for a local print shop. A customer sends a PDF, the pages to print and the copy settings together. The shopkeeper sees the same quote, previews the requested pages and records when the order is ready for pickup.

**Current scope** includes ordering, shopkeeper review, optional virtual printing and collection tracking. Payment is manual. You can try the entire order workflow without a physical printer.

![Customer quote for three double-sided copies of the five-page sample](docs/screenshots/quote.png)

## Run locally

Use Node.js 24, npm and Docker with the Compose plugin. On Windows, start Docker Desktop in Linux container mode. After cloning the repository, open a terminal in its root and run the following commands.

```sh
npm ci
npm run setup:auth
docker compose up -d --wait mongo
npm run dev
```

In PowerShell, use `npm.cmd` if script execution is disabled. The setup command creates missing authentication values in the ignored `.env` file. Save the generated shop setup code privately. Existing settings are preserved. See [.env.example](.env.example) for the defaults.

Open [PrintPilot](http://127.0.0.1:5173/) and verify that [database health](http://127.0.0.1:5173/api/health/db) reports `connected`. For later runs, start MongoDB and run `npm run dev`. To serve the built frontend locally, run `npm run build` followed by `npm start` with the development server stopped.

## Configure the shop and share a QR code

Open **Shopkeeper → Settings** to edit the shop name and B&W and colour rates, or download a PNG customer QR code. The default local preview works only on the computer running PrintPilot. For a phone on the same trusted Wi-Fi, stop the dev server and run `npm run demo:phone`. See [phone demo and QR verification](docs/shop.md) before sharing. The demo uses HTTP and sample documents only.

## Try an order in two tabs

The amounts below assume the default rates.

1. On the [customer page](http://127.0.0.1:5173/), choose **Try a sample PDF**, **Double-sided** and three copies. Leave all five pages selected in black and white. Expect **15 printed sides, 9 sheets and ₹30**. Each copy starts on a fresh sheet.
2. Select **Review quote** and **Place order**. Keep the receipt open. Anyone with its private link can view the order details. The order number alone grants no access.
3. Open [Shopkeeper](http://127.0.0.1:5173/#shopkeeper) in another tab. On first use, select **Set up owner account**, enter the setup code and choose a password of at least 12 characters. Returning owners sign in with email and password.
4. Find the order by reference or filename. Open it, check the pages and settings, then choose **Approve order**. For this sample, simulate printing with **Mark ready**. The receipt should change to **Ready for collection** automatically.
5. Select **Mark collected** to move the order into history. The collected value increases by ₹30. To exercise the rejection path, place a second sample order and reject it with a reason that the customer can read.

![Shopkeeper dashboard with a pending sample order](docs/screenshots/dashboard.png)

<details>
<summary>View the shopkeeper's PDF preview and order details</summary>

![Selected pages, sheet count, quote and shopkeeper actions](docs/screenshots/review.png)

</details>

## Architecture

| Area | Responsibility |
| --- | --- |
| [React and Vite](client/src) | PDF.js previews, print options, private receipt and shopkeeper dashboard |
| [Shared rules](shared) | Page ranges, pricing, sheet counts and order states |
| [Socket.IO](server/live.js) | Notify the signed-in shop and the matching private receipt when orders change. React fetches fresh data on connection and on each notification. |
| [Node.js and Express](server) | Multipart uploads, PDF verification with pdf-lib, input validation, session checks and order APIs |
| [MongoDB and Mongoose](server/models) | Shopkeeper accounts, order metadata, verified prices and status history |
| [Private file storage](server/services/order-files.js) | PDF files outside the web root, with generated names and a 24-hour access window |

- **Pricing** uses integer paise. The default rates are ₹2 per black-and-white side and ₹5 per colour side. It supports A4, 1–20 copies and unencrypted PDFs up to 20 MB and 200 pages. Overlapping page ranges count once.
- **Submission** checks the document and recalculates the quote on the server. Only placing an order saves the file. Retrying from the same review dialog reuses the order token to prevent duplicate orders.
- **Access** uses a one-time owner registration flow, bcrypt password hashes and a signed session in an HttpOnly cookie. The server scopes dashboard queries to the signed-in shop. Each status update checks the previous state in MongoDB to catch conflicting actions from two tabs.

See [orders and storage](docs/orders.md), [shopkeeper authentication](docs/authentication.md) and [dashboard workflows](docs/dashboard.md) for API details, manual checks and troubleshooting.

## Tests

Start the local MongoDB service as shown above. Browser tests use Microsoft Edge on Windows. On other platforms, run `npx playwright install chromium` once.

```sh
npm run check
```

This runs formatting checks, unit and HTTP tests, MongoDB integration tests, the frontend build and Playwright. [GitHub Actions](.github/workflows/ci.yml) runs the same checks on pushes and pull requests.

| Command | Coverage |
| --- | --- |
| `npm test` | Page selection, duplex pricing and quote validation |
| `npm run test:integration` | Order persistence, duplicate submissions, expiry, owner access, session revocation and conflicting updates |
| `npm run test:browser` | Desktop and mobile interactions, QR download, grayscale PDF inspection with a simulated printer bridge, and a [two-browser workflow](e2e/workflow.spec.js) using the real API from submission through collection |

Tests use temporary databases on `127.0.0.1:27017` and separate PDF storage. Playwright starts its own local server on port 5187. No demo account or running development server is required.

## Limitations

- This demo supports one shop and one owner. Keep it local and use sample documents. The Compose database binds to loopback without database authentication.
- Live updates use WebSockets on a single server. If disconnected, use **Refresh** or **Check status**. See the [live update checks](docs/dashboard.md#live-updates).
- Collected value tracks quoted amounts for picked-up jobs. The app does not process payments.
- PDF access expires after 24 hours. Cleanup runs at startup and every ten minutes while the server and database are available. Order details remain available after file removal.
- [Virtual printing](docs/dashboard.md#virtual-printing) uses QZ Tray and Microsoft Print to PDF on Windows. Approval alone never starts printing. Physical duplexing and copy counts still require hardware verification.

## AI-assisted development

Codex assisted with implementation, refactoring and tests. The browser suite caught a PDF.js cleanup error when closing a preview. The fix releases the loading task, and regression tests cover reopening a PDF, viewing the receipt and returning to the dashboard.

The [Code0 development log](docs/code0-experience.md) covers the architecture review, [interrupted order recovery](docs/orders.md#recover-an-interrupted-submission), [duplicate print prevention](docs/dashboard.md#print-history-and-recovery) and [Socket.IO reliability](docs/dashboard.md#live-updates). It separates Code0's recommendations from the implementation and independent checks.
