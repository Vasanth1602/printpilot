# Limitations and future scope

PrintPilot demonstrates one shop's workflow from quote to collection. The [two-tab walkthrough](../README.md#try-an-order-in-two-tabs) uses a synthetic PDF and works without a printer. The changes below are proposals. None requires extra setup to review the current app.

## Where the demo works

| Scenario | What works today | What to do during a demo |
| --- | --- | --- |
| Customer and owner on one computer | Both views use the local server on port 5173. | Open separate tabs and leave the receipt open. |
| Customer on a phone | The default QR preview uses a local address. On a phone, loopback refers to the phone itself. | Run [phone demo mode](shop.md#test-phone-ordering-on-windows) and scan the new QR. Check that its URL shows the computer's Wi-Fi address and port 5174. |
| Phone on mobile data or isolated guest Wi-Fi | The phone cannot reach the private shop address. A changed Wi-Fi address also makes an old printed QR unreliable. | Use the same trusted network, check the customer URL directly and regenerate the QR if the address changes. Keep the shop computer and server running. |
| Shopkeeper on a phone | The [phone listener](../server/phone.js) exposes customer operations only. Owner sign-in, dashboard access and printing stay on the shop computer. | Use the computer for review and printing. Keep the owner and database ports private. |

**Future scope.** A stable HTTPS customer address would let one printed QR survive address changes and work over mobile data. The customer page, upload API and live updates would all need to be reachable. Keep QZ Tray on the shop computer. Verify by submitting a synthetic PDF over mobile data, changing the shop network and reusing the same QR. Confirm that customer access still excludes owner operations.

## Orders, privacy and storage

| Current behavior and impact | Practical response today | Future improvement |
| --- | --- | --- |
| The phone demo uses HTTP. Anyone who can reach the customer port can submit files. [Uploads](../server/app.js) are buffered in memory. File limits and PDF parsing do not guarantee safe content or bound total memory across concurrent uploads. | Use synthetic PDFs on trusted Wi-Fi. Stop the demo after use. Keep MongoDB on loopback because the demo database has no credentials. | Before public access, use HTTPS, authenticated database access, upload quotas, bounded processing and isolated document inspection. Test concurrent uploads against defined resource limits. |
| A private receipt link grants access to order details, including the display filename. The PDF itself requires owner access. Losing the link can leave a customer without a way to reopen the receipt. | Share only the order number at pickup. Treat the full link as private. | Add receipt expiry or revocation and a verified recovery flow. Check that revoked links stop both reads and live subscriptions. |
| [Retry protection](orders.md#recover-an-interrupted-submission) depends on reusing the same token. Closing the tab, clearing storage or switching devices may lose it. A new token can create another order. | Retry in the original tab. If the result is unclear, ask the shop to check before placing a fresh order. | Offer verified cross-device recovery. Test a lost response followed by recovery on a second device without creating another order. |
| [PDF access](../server/services/order-files.js) expires 24 hours after submission, even for pending or approved jobs. Deletion can lag while the server or database is offline. Order metadata survives cleanup. | Check expiry before approval. If the PDF has expired, coordinate a replacement order and reconcile the old job. | Define separate retention rules for unfinished jobs, completed jobs and metadata. Test expiry across downtime and confirm that file removal and metadata retention follow those rules. |
| [Saving the file and inserting the order](../server/services/orders.js) are separate operations. A crash between them can leave an unreferenced PDF. Cleanup scans order records, so it can miss that file. Restoring MongoDB alone cannot restore PDFs. | Keep the upload directory with its matching database. Investigate missing files before promising a reprint. | Reconcile old files against storage keys after a grace period. Quarantine unmatched files for review. Test interrupted saves and a coordinated restore with synthetic data. |

## Printing and pickup

| Current behavior and impact | Practical response today | Future improvement |
| --- | --- | --- |
| The [print adapter](../client/src/dashboard/print.js) targets Microsoft Print to PDF through QZ Tray on Windows. The saved PDF can demonstrate page selection, A4 dimensions and grayscale. It cannot establish physical duplex behavior or copy counts. | Follow the [virtual print check](dashboard.md#virtual-printing). The order workflow also works without QZ Tray. | Add printer selection and capability checks. Verify copies, orientation and odd-page duplex jobs on each supported printer before claiming hardware support. |
| The owner preview shows the original PDF. [Monochrome preparation](../client/src/dashboard/grayscale.js) renders selected pages as images. Fine text can lose sharpness and large jobs can take time or memory. | Inspect the saved output before marking the order ready. | Measure preparation time, memory and readability on representative jobs. Evaluate vector-preserving conversion where it improves quality. |
| A [print reservation](dashboard.md#print-history-and-recovery) prevents competing tabs from dispatching the same attempt. A crash after dispatch can still leave an unknown result. A QZ acknowledgement cannot confirm paper output. | Check outstanding prompts, queue and output. Leave ambiguous attempts blocked. Only clear for retry after confirming the previous job did not print and is no longer pending. | Correlate job IDs with printer status where supported. Test a disconnect immediately after dispatch and retain manual verification for inconclusive results. |
| **Mark ready** is manual. **Collected value** adds the quoted price of collected orders. It cannot establish whether the customer paid. | Verify the output and record payment separately. | Offer [online payments](#online-payments) and track payment and refunds independently of pickup. |

### Online payments

**Future proposal.** After uploading a PDF, reviewing the server-verified quote and placing the order, the customer could choose **Pay online** on the receipt or **Pay at pickup**. Online checkout would open in the browser through a payment provider. The customer could then collect the printout without waiting to pay at the counter.

The server would use the saved order total and verify the provider's payment confirmation before showing **Paid** on the receipt and shopkeeper dashboard. A failed or cancelled payment would leave the same order available for another attempt. If the shop rejects a prepaid order, the customer could follow the refund on the receipt.

Payment and printing would remain separate. Paying would never approve a job or send it to the printer. A future test should confirm that duplicate payment notifications count only once and that a refund updates the payment record without changing the print history.

## Sessions and live updates

The [authentication model](authentication.md#local-demo-limits) supports one shop, one owner and one current session. Signing in again replaces the previous session. There is no password reset. Use tabs in the same browser session for a two-tab owner demo. A staffed shop would need individual accounts, role checks, account recovery and an audit trail. Verify that employees can work concurrently and access only their assigned shop.

[Live updates](dashboard.md#live-updates) run in one server process. A connected socket does not guarantee the most recent HTTP read succeeded. If a change is missing, use **Refresh** or **Check status**. Reconnection fetches current state. A database outage can also prevent quotes, submissions and receipt reads. Restore MongoDB and check database health before retrying an uncertain submission.

For multiple server instances, share event delivery and session invalidation across processes. Test with an owner and customer connected to different instances, restart one instance during a status change and verify that both views converge on the saved order.

## Verification boundary

The [automated suite](../README.md#tests) exercises isolated databases, browser workflows and simulated failure cases. The [Windows print check](dashboard.md#verified-windows-result) records a separate virtual printer run. Browser tests and synthetic PDFs do not establish real phone compatibility on every network, physical print quality, sustained capacity or production readiness.
