# PrintPilot

[![PrintPilot checks](https://github.com/Vasanth1602/printpilot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Vasanth1602/printpilot/actions/workflows/ci.yml)

PrintPilot is a MERN application for a local print shop. Customers submit a PDF with their print settings, see the price before ordering and track pickup status. The shopkeeper reviews each job and can send the selected settings to a Windows virtual printer through QZ Tray.

[Setup](#run-locally) · [Two-tab demo](#try-an-order-in-two-tabs) · [Phone and printer demos](#optional-demos) · [Architecture](#architecture) · [Tests](#tests) · [Limitations](#limitations-and-future-scope) · [Code0 activities](#ai-assisted-development)

## The problem at the print counter

A customer sends a five-page PDF in a chat, then asks for three double-sided copies in a separate message. The shopkeeper has to match the instructions to the file, calculate the price and enter the settings again. The customer still needs to ask when to come back.

| What can go wrong | How PrintPilot handles it |
| --- | --- |
| The wrong pages or number of copies get printed. | The order keeps the PDF and instructions together. The shopkeeper previews the selected pages before approval. |
| The customer and shopkeeper count sheets differently. | Both see the same server-verified quote. Three copies of five pages use **15 printed sides and 9 sheets** because each copy starts on a fresh sheet. |
| Two open dashboard tabs send the same job. | The server reserves a print attempt before the browser calls QZ Tray. If the outcome is unclear, the shopkeeper checks the queue before retrying. |
| Customers keep messaging the shop for updates. | The private receipt updates as the order moves from review to pickup. |

**Review the app locally** with the built-in sample PDF and two browser tabs. The main demo requires no phone, printer, QZ Tray or cloud account.

![Customer quote for three double-sided copies of the five-page sample](docs/screenshots/quote.png)

## Run locally

### 1. Check prerequisites

Install Git and Node.js 24 with npm. Choose **one** database option below. Docker is optional.

- **Local MongoDB** — use an installed MongoDB Community Server (MongoDB 8.0 is the version used in CI). MongoDB Compass alone is a client and requires a running server.
- **Docker** — use Docker with the Compose plugin to run MongoDB 8.0. On Windows, start Docker Desktop in Linux container mode. Check this option with `docker compose version`.

```sh
git --version
node --version
npm --version
```

Use Node.js `v24.x`. In Windows PowerShell, substitute `npm.cmd` for `npm` if script execution is blocked. Keep port `5173` free for the app. Only one MongoDB server can listen on the same address and port.

### 2. Install and configure once

If you already have the repository open, start at `npm ci`. Run all commands from the folder containing `package.json` and `compose.yaml`.

```sh
git clone https://github.com/Vasanth1602/printpilot.git
cd printpilot
npm ci
npm run setup:auth
```

**Save the private shop setup code printed in the terminal.** The setup script creates the ignored `.env` file and adds missing `JWT_SECRET` and `SHOP_SETUP_CODE` values. You do not need to copy [.env.example](.env.example) or create a MongoDB account. If setup already ran, find the existing `SHOP_SETUP_CODE` in your local `.env`. Keep both values out of commits, screenshots and recordings.

### 3. Start the database and app

**Option A — Local MongoDB without Docker**

Start your MongoDB server if it is stopped. On Windows, if installed as a service, open **Services**, find **MongoDB** and select **Start**. If it is already running, skip this step.

PrintPilot defaults to `mongodb://127.0.0.1:27017/printpilot`. With this configuration, no database setup commands are required. If your server uses authentication or another port, set `MONGODB_URI` in the project root's private `.env` file before starting the app. Include the database name and use a dedicated development database. For example, for a local server on port 27018, use `MONGODB_URI=mongodb://127.0.0.1:27018/printpilot`.

**Option B — Docker Compose**

Skip this command if you chose Option A. Compose needs port 27017 free.

```sh
docker compose up -d --wait mongo
```

**Both options** — once MongoDB is running, start PrintPilot from the project root.

```sh
npm run dev
```

Leave the terminal running. Open [database health](http://127.0.0.1:5173/api/health/db) in your browser. Expect `{"status":"ok","database":"connected"}`. Then open [PrintPilot](http://127.0.0.1:5173/). Use `127.0.0.1` consistently so the browser keeps the same session cookie.

### 4. Create the shopkeeper account

1. Open [Shopkeeper](http://127.0.0.1:5173/#shopkeeper) and choose **Set up owner account**.
2. Enter your name, email, a password of at least 12 characters, the matching confirmation and the shop setup code. Select **Create owner account**.
3. Registration opens the dashboard. Keep this tab open. If an owner already exists, sign in with that email and password. The setup code is for first registration only.

Customers can place orders without an account. Keep the default shop rates for the sample below.

## Try an order in two tabs

The amounts below assume the default rates.

1. On the [customer page](http://127.0.0.1:5173/), choose **Try a sample PDF**, **Double-sided** and three copies. Leave all five pages selected in black and white. Expect **15 printed sides, 9 sheets and ₹30**. Each copy starts on a fresh sheet.
2. Select **Review quote** and **Place order**. Keep the receipt open. Use **Copy** to share just the order number with the shopkeeper. Anyone with the private receipt link can view the order details.
3. Switch to the shopkeeper tab. With **Live updates on**, the pending count should increase without refreshing. Search for the copied order number.
4. Find the order by reference or filename. Open it, check the pages and settings, then choose **Approve order**. Reopen the approved order. For this walkthrough, skip printing and select **Mark ready**. Watch the customer receipt change to **Ready for collection** automatically.
5. Reopen the ready order and select **Mark collected**. It moves to History and the collected value increases by ₹30. To try rejection, place a second sample order and reject it with a reason the customer can read.

![Shopkeeper dashboard with a pending sample order](docs/screenshots/dashboard.png)

<details>
<summary>View the shopkeeper's PDF preview and order details</summary>

![Selected pages, sheet count, quote and shopkeeper actions](docs/screenshots/review.png)

</details>

## Optional demos

**Phone ordering.** In **Shopkeeper → Settings**, you can edit the shop name and rates or download a customer QR code. The default QR is a local preview. For an actual phone, connect both devices to the same trusted Wi-Fi, stop the development server with Ctrl+C, leave MongoDB running and run `npm run demo:phone`. Reopen Settings on the computer and scan the updated QR. Its address should use the computer's Wi-Fi IP and port `5174`. Use synthetic PDFs because this demo uses HTTP. See [phone setup and troubleshooting](docs/shop.md).

**Virtual printing on Windows.** Start QZ Tray and check that Microsoft Print to PDF is available. Reopen an approved sample order, select **Print to PDF**, review the local prompts and save the file. Check the saved output before marking the job ready. The [virtual printer walkthrough](docs/dashboard.md#virtual-printing) includes an optional Python check for selected pages, A4 size and grayscale.

## Stopping and troubleshooting

- **Stop the demo** with Ctrl+C in the app terminal. If you used Compose, run `docker compose stop mongo` to stop its database while keeping the data. Use [step 3](#3-start-the-database-and-app) to restart.
- **Try the built app** with MongoDB running and the dev server stopped. Run `npm run build` followed by `npm start`. The local URL stays the same.
- **Database unavailable** — for local MongoDB, check the service and connection URI. Restart PrintPilot after editing `.env`. For Docker, run `docker compose ps` and check that `mongo` is healthy. See [storage troubleshooting](docs/orders.md#troubleshooting).
- **Sign-in fails** — restart the app after changing `.env`. Check the [owner setup guide](docs/authentication.md) before trying to register again.
- **Port 5173 is busy** — stop the previous PrintPilot process before switching between development, built and phone modes.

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
- **Submission** checks the document and recalculates the quote on the server. Only placing an order saves the file. If the response is lost, the same tab can recover the receipt after reload using a saved token. The browser stores no PDF in session storage.
- **Printing** prepares the selected pages, then reserves a print attempt in MongoDB before dispatch. If two tabs try at once, only the fresh reservation can send the job. An uncertain result requires the shopkeeper to check the queue and output before retrying.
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

Integration and browser tests override `MONGODB_URI`. They require a development MongoDB server at `127.0.0.1:27017` that allows creating and dropping temporary databases without credentials. Use an isolated test instance if your usual server requires authentication. Keep authentication enabled on your usual server. Tests use separate PDF storage. Playwright starts its own local server on port 5187. No demo account or running development server is required.

## Limitations and future scope

**This is a local demonstration.** Live status updates work while the browser can reach the server. The default QR preview points back to the computer opening it. A phone needs [phone demo mode](docs/shop.md#test-phone-ordering-on-windows) and a shared trusted network. Scanning the code on mobile data alone will not reach the shop. There is no hosted service.

See [limitations and future scope](docs/limitations.md) for practical workarounds, proposed changes and ways to verify them. The proposals are outside the submitted build.

- This demo supports one shop and one owner. Keep it local and use sample documents. The Compose database binds to loopback without database authentication.
- Live updates use WebSockets on a single server. If disconnected, use **Refresh** or **Check status**. See the [live update checks](docs/dashboard.md#live-updates).
- **Payments** are handled outside PrintPilot. Collected value is the sum of quotes for picked-up jobs. A [future online payment option](docs/limitations.md#online-payments) could let customers pay in the browser after uploading a PDF and confirming the quote.
- PDF access expires after 24 hours. Cleanup runs at startup and every ten minutes while the server and database are available. Order details remain available after file removal.
- [Virtual printing](docs/dashboard.md#virtual-printing) uses QZ Tray and Microsoft Print to PDF on Windows. Approval alone never starts printing. Physical duplexing and copy counts still require hardware verification.

## AI-assisted development

Codex assisted with implementation, refactoring and tests. The browser suite caught a PDF.js cleanup error when closing a preview. The fix releases the loading task, and regression tests cover reopening a PDF, viewing the receipt and returning to the dashboard.

I used the **Code0 VS Code extension** for four read-only reviews. The [development log](docs/code0-experience.md) records the recommendations, implementation decisions and independent checks.

| Activity | Code0 contribution | How I checked it |
| --- | --- | --- |
| Architecture review | Traced order creation and printing across the stack | Compared the suggested failure cases with the source and existing test coverage |
| [Interrupted orders](docs/orders.md#recover-an-interrupted-submission) | Suggested reusing a pending token after a lost response | Dropped the response after a save and verified that reload recovered the original receipt |
| [Duplicate prints](docs/dashboard.md#print-history-and-recovery) | Proposed reserving each attempt before calling QZ Tray | Raced two tabs and checked a saved virtual print for page selection, size and grayscale |
| [Live updates](docs/dashboard.md#live-updates) | Identified a subscription failure that could disable updates | Simulated lookup outages and tested logout while a second tab stayed on Settings |
