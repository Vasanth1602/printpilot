# Shopkeeper dashboard

The dashboard requires a [shopkeeper account](authentication.md) and a running MongoDB instance.

## Start locally

Stop the previous development server with Ctrl+C in its terminal. Start Docker Desktop and run these commands from the project root in PowerShell.

```powershell
docker compose up -d --wait mongo
npm.cmd run dev
```

Keep your existing .env and database. Do not run setup again. If this is a fresh checkout, follow the [initial setup](../README.md) first.

## Walkthrough

Use a synthetic order for this exercise. Rejection and collection are final, so leave any real customer orders untouched.

1. Open the [customer page](http://127.0.0.1:5173/) in one tab. Select **Try a sample PDF**, enter custom pages **2,4**, choose black and white, double-sided and two copies. Expect four printed sides, two physical sheets and ₹8.
2. Review the quote, place the order and keep the receipt tab open. Note the PP- reference. Do not share the private receipt URL.
3. Open the [shopkeeper portal](http://127.0.0.1:5173/#shopkeeper) in another tab and sign in. Search for the new reference and open the row.
4. The viewer should start at page 2. Use the next arrow to jump to page 4. The viewer shows the original PDF colours. The requested print mode is listed beside the preview.
5. Choose **Approve order**. Expect **Approved by the shop** to appear automatically on the customer receipt. Approval saves a decision only. No QZ Tray command is sent.
6. For this synthetic order, simulate printing by opening it again and selecting **Mark ready**. Check the receipt. It should say **Ready for collection**.
7. Simulate pickup with **Mark collected**. The order should move from Orders to History. The collected order count should increase by one and the collected value by ₹8. Reopen the order to review the activity log.
8. Place a second sample order. Select **Reject**, enter a customer-facing reason, then confirm. Verify that the receipt shows the reason after checking status. Rejections do not contribute to the collected value.
9. To check concurrent review, open the same fresh pending order in two tabs. Approve in one tab, then try rejecting from the stale tab. The second action should fail with a conflict and leave the approved order intact.

## Views

| View | What it contains |
| --- | --- |
| Dashboard | All-time shop totals and most recent orders, including closed orders |
| Orders | Pending, approved and ready orders |
| History | Collected and rejected orders |
| Settings | [Shop name, rates and QR download](shop.md), owner details and local row preferences |

The search uses literal, case-insensitive matching on the document name and order reference. Filters apply to the list. Cards always summarize the entire shop. Collected value is the sum of quoted amounts for picked-up orders. PrintPilot does not record payments.

## Protected API

All dashboard endpoints require the existing shopkeeper cookie. The server takes the shop identifier from the authenticated owner. Customer tracking tokens grant no dashboard access.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | /api/shopkeeper/orders | Paginated list and shop totals |
| GET | /api/shopkeeper/orders/:reference | Order details and status history |
| GET | /api/shopkeeper/orders/:reference/document | Authenticated PDF, with caching disabled |
| PATCH | /api/shopkeeper/orders/:reference/status | Conditional status update |

List parameters include scope (all, active or history), status, q, page and limit. A status update sends JSON containing the observed state in `from` and the desired state in `status`. A rejection also requires `reason` of up to 240 characters. Only include information suitable for the customer.

| Current state | Available next states |
| --- | --- |
| PENDING | APPROVED, REJECTED |
| APPROVED | READY, REJECTED |
| READY | COLLECTED |
| COLLECTED or REJECTED | None |

The database checks the previous state in the same write that appends the event and changes the status. An outdated request returns 409. Orders belonging to another shop return 404. Expired or missing files return 410 when previewing or approving. An expired pending order can still be rejected with an explanation.

## Verification commands

For the full regression suite, run `npm.cmd run check` from the project root. For the dashboard alone, run `npm.cmd run test:dashboard` and `npm.cmd run test:dashboard:browser`.

Integration tests use a generated printpilot_dashboard_test_ database on the local MongoDB instance and a temporary folder. Focused browser tests use simulated responses. The full browser suite also exercises a real customer and owner workflow using an isolated server on port 5187, a temporary database and temporary PDF storage.

## Live updates

If a database lookup fails during subscription, PrintPilot retries after 0.5, 1 and 2 seconds. After that, select **Reconnect live updates** to try again. Invalid credentials stop automatic subscription retries. An ordinary network interruption uses Socket.IO's own reconnection behavior.

Each successful connection triggers a fresh read. **Live updates on** indicates a connected socket. If a read fails or you suspect a missed update, use **Refresh** on the dashboard, **Retry loading order** in the dialog or **Check status** on a receipt.

1. Leave the dashboard open with no filters and wait for **Live updates on**. Submit a sample PDF from a customer tab. Confirm the pending count increases without clicking **Refresh**.
2. Place a second order in a separate tab. Reject only the first. Check that only its receipt displays the rejection reason and the second stays pending.
3. Restart the development server with both tabs open. Check that the connection recovers and the views fetch current data. If WebSockets are blocked, use **Refresh** and **Check status**.

Socket.IO connects at `/api/live` using the existing owner cookie or the receipt token in the handshake. The server chooses the subscription. A committed change sends an empty `order:changed` event. The browser reloads through the usual HTTP endpoints. Replaying an existing submission generates no new notification.

## Virtual printing

On Windows, start QZ Tray and ensure Microsoft Print to PDF is available. No printer connection is made until the owner clicks **Print to PDF**. The separate standalone test server is unnecessary.

1. With Python and PyMuPDF installed, run `python tools/print-check/fixture.py create` from the repository root.
2. Upload `local-print-test/input.pdf` as a customer. Select pages **2-4**, B&W, one copy and single-sided A4.
3. Approve the order. Reopen it and click **Print to PDF** once. Review any QZ prompts for the local PrintPilot page. Allow only the expected job.
4. In the Windows save dialog, choose a new file such as `local-print-test/step6.pdf`. Run `python tools/print-check/fixture.py local-print-test/step6.pdf` to check page markers, A4 size and grayscale patches.
5. After checking the saved output, choose **Mark ready**. Verify the customer receipt updates.

### Verified Windows result

The original print test preserved the colour patches despite the B&W setting. After adding grayscale conversion, a repeat run through the dashboard, QZ Tray and Microsoft Print to PDF produced exactly three A4 pages. The checker identified markers 2, 3 and 4 in order. On each page, the three patches had equal red, green and blue channels at intensity levels 76, 97 and 29. The customer receipt then updated to **Ready for collection**.

The adapter sends A4 size, colour mode, copies and duplex to QZ. For colour jobs it sends the original file with the selected page range. Microsoft Print to PDF can ignore grayscale settings, so for B&W jobs the browser creates a separate 200 dpi grayscale PDF containing only the requested pages. The original file stays unchanged. Rasterized text in the print copy is no longer selectable. Large image-heavy files may take longer and use more memory.

The PDF check cannot verify actual sheet handling or physical copies. A successful QZ submission does not confirm the file was saved.

### Print history and recovery

Open an approved order to see the attempt count, short job IDs, outcomes and timestamps. Print history is visible only to the owner. Reload existing dashboard tabs after upgrading. Orders approved before tracking began require confirmation because there may already be a printout.

1. **Print to PDF** prepares the document, then reserves one attempt in MongoDB. Preparation errors do not consume a reservation. A second tab cannot reserve the same attempt or mark the order ready or rejected while a job is unresolved.
2. **Sent to QZ Tray** means QZ accepted the request. Check the output before selecting **Mark ready**. **Reprint** requires confirmation and starts a separate job.
3. **Needs verification** means the result is unknown. A reservation has a 30-second dispatch window, shortened if the PDF expires sooner. Expiry never automatically unlocks the job. Check the original browser, pending prompts, queue and saved files. A QZ prompt may remain open after the deadline.
4. Choose **Verify sent** if the job reached the queue or produced output. Choose **Clear for retry** only when sure there is no output and no job or prompt still pending. This records the decision without printing. A separate confirmed **Retry print** starts the next attempt. If unsure, leave the job blocked.

The owner API uses `POST /api/shopkeeper/orders/:reference/print-attempts` for reservations. Only a fresh 201 grant authorizes a QZ call. Repeating a reservation returns no new permission. The corresponding `PATCH /api/shopkeeper/orders/:reference/print-attempts/:id` records the result or manual decision. Retrying a result write never calls QZ. MongoDB and the Windows print queue cannot commit together, so physical printing cannot be guaranteed exactly once.

## Current limits

See [printing and pickup](limitations.md#printing-and-pickup) for the limits of virtual printer testing and [sessions and live updates](limitations.md#sessions-and-live-updates) for recovery when a view falls behind.

- Connected dialogs refresh on shop notifications. If disconnected or a write conflicts, reopen the order to check its latest state.
- Mark an order ready manually when the physical printout is ready.
- Document expiry remains tied to the original upload time. Metadata and the activity timeline remain after PDF cleanup.
- The dashboard supports a single owner. Payments, bulk processing and employee roles are outside this demo.
