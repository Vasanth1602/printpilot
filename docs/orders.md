# Orders and storage

## Start from PowerShell

Use the demo PDF for this check. Stop any earlier PrintPilot development process with Ctrl+C in its terminal first. Start Docker Desktop in Linux container mode. The Docker engine has to be running before Compose can start the database.

```powershell
npm.cmd ci
npm.cmd run setup:auth
docker compose up -d --wait mongo
docker compose ps
npm.cmd run dev
```

Run the install and authentication setup on a fresh checkout. For a project that is already set up, start MongoDB and the development server.

Keep the development server running. In a second PowerShell window, verify the database.

```powershell
Invoke-RestMethod http://127.0.0.1:5173/api/health/db
```

Expect `status = ok` and `database = connected`. The process health route at /api/health is separate. Verified quotes and orders require MongoDB to read current shop rates. When unavailable, these endpoints return 503.

## Check the saved order

1. Open [PrintPilot](http://127.0.0.1:5173). Select **Try a sample PDF**.
2. Choose **Double-sided**, set copies to **3**, and keep **B&W** and all five pages.
3. Review the quote. There should be 15 printed sides on 9 sheets for ₹30. Reviewing a quote does not save a file.
4. Select **Place order**. The receipt should show a reference starting with PP- and a pending status.
5. Refresh the receipt. The reference and price should stay the same.
6. In the second terminal, run the read-only query below. The newest order should match the receipt. MongoDB stores money in paise, so the expected total is 3000.

```powershell
docker compose exec mongo mongosh printpilot --quiet --eval 'db.orders.find({}, { _id: 0, orderNumber: 1, status: 1, "pricing.totalPaise": 1, "pricing.sheets": 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(1).toArray()'
```

## Run tests

```powershell
npm.cmd test
npm.cmd run test:orders
npm.cmd run test:browser
npm.cmd run build
```

The order integration tests connect to 127.0.0.1:27017 using a random database name prefixed with printpilot_test_. The tests use a separate temporary upload directory. Teardown removes only the generated test database and directory. The retry test mocks an outage. The full workflow test uses a separate temporary database and two browser sessions.

To stop, press Ctrl+C in the development terminal and run `docker compose stop mongo`. This preserves the database volume.

## API contract

| Endpoint | Input | Result |
| --- | --- | --- |
| GET /api/health/db | None | 200 if MongoDB responds, otherwise 503 |
| POST /api/quote | Multipart PDF in document and JSON text in settings | Verified quote without storage |
| POST /api/orders | Same fields and X-Order-Token | 201 new order, 200 identical replay, 409 token reused with different contents |
| GET /api/orders/receipt | X-Order-Token | 200 receipt or 404 if unknown |

The browser generates 32 random bytes and encodes them as 64 lowercase hexadecimal characters. The same token is used for a retry and to read the receipt. The order number alone does not grant access. The browser places the token in the URL fragment for refreshes and passes it to Express in a request header. Keep the link private and avoid including it in public screenshots.

The settings field is JSON text, for example

```json
{ "range": "", "mode": "mono", "duplex": true, "copies": 3 }
```

The server derives the file's page count and price again when the order is placed. A unique index on the token digest prevents duplicate inserts for retries using the same token.

## Recover an interrupted submission

When you select **Place order**, the browser keeps only the private submission token in session storage. It never saves the PDF or print settings there. If the response is lost, retry in the same tab. A reload checks for a saved receipt before showing the form. Recovery never submits a file automatically.

- If the receipt exists, it opens automatically. A direct link to another receipt or the shopkeeper dashboard takes precedence.
- If the order is still missing, reselect the same file and settings to retry. **Start a different order** abandons tracking after confirmation. The first request might still finish.
- If the lookup fails, use **Check again**. If session storage is blocked, retry in the open dialog without reloading.
- A price change requires a fresh quote. If a different submission already used this token, open the earlier receipt to check what was saved.

Closing the tab or clearing browser storage can prevent recovery. Keep receipt links private.

## Storage and limits

See [orders, privacy and storage](limitations.md#orders-privacy-and-storage) for the impact on unfinished jobs, recovery after a crash and proposed safeguards.

- This is a local, single-shop demo. The Compose database has no credentials and binds only to loopback. Use synthetic data. Do not expose the services publicly.
- MongoDB holds metadata, including the original display filename, print settings, price, timestamps and token digest. No public endpoint lists orders or serves the PDF.
- PDF files use generated filenames in `%USERPROFILE%\.printpilot\uploads` by default. Keep any custom storage directory private and outside served folders.
- PDFs expire 24 hours after submission. The server checks for expired orders at startup and every ten minutes. If the server or MongoDB is offline, deletion is delayed. The receipt and order metadata remain. Disk writes and database writes are separate operations, so a crash during submission can leave an unreferenced file.
- Shopkeepers approve orders, optionally print to PDF and record collection in the [dashboard](dashboard.md). Payment happens outside the app.

## Troubleshooting

- Docker pipe unavailable — wait until Docker Desktop reports that its Linux engine is running.
- Port 27017 in use — check for another MongoDB instance before starting Compose. The integration tests expect the Compose port.
- Port 5173 in use or /api/health/db returns 404 — stop any old development server and restart it from this directory.
- Storage unavailable — check the database health route and that the server can write to the private upload folder. Retry the existing submission before starting another one.
