# Code0 development log

## 1. Architecture and reliability review

**Goal.** Trace a print order from upload to collection and identify where retries or interrupted requests could cause duplicate work.

**Code0 contribution.** In a read-only CodeZero chat, I asked for an architecture review of [PrintPilot at f78b209](https://github.com/Vasanth1602/printpilot/tree/f78b209), including file references, test coverage and five prioritized improvements. Code0 traced the React, Express, MongoDB, Socket.IO and QZ Tray paths. It ranked recovery after a lost submission response first and print history and reprint handling second. It also suggested profiling grayscale conversion, reconciling orphaned PDFs and simplifying HTTP request handling.

**Independent checks.** I compared the review with the implementation and existing tests.

| Question | Evidence and conclusion |
| --- | --- |
| Who decides the price? | [Shared pricing](../shared/quote.js) rounds duplex sheets per copy. [Express](../server/app.js) counts the uploaded pages and reads current shop rates before calculating the price. Three copies of five pages use nine sheets and cost ₹30 at ₹2 per side. |
| Can a retry create another order? | [PlaceOrder](../client/src/orders.jsx) keeps the submission token in React state and writes the receipt link only after success. The [order service](../server/services/orders.js) recognizes a retry by token digest. The [receipt test](../e2e/receipt.spec.js) retries before reloading a successful receipt. It leaves a gap if the server saves the order, the response is lost and the customer reloads before seeing the receipt. |
| Can two tabs print the same approved order? | [OrderDetails](../client/src/dashboard/OrderDetails.jsx) stores the sent flag in component state. The [order schema](../server/models/order.js) tracks status changes but has no print attempt record. The [dashboard API](../server/routes/dashboard.js) checks the previous status atomically, while [QZ submission](../client/src/dashboard/print.js) happens separately. A second dialog can therefore submit another job. |

**Outcome.** The review identified two regression scenarios to test before implementing changes. First, simulate a lost response after a successful database write and recover the same receipt after reload. Second, open one approved order in two tabs and verify that a second print requires an explicit decision. Keep physical readiness under shopkeeper control because queue acceptance alone cannot confirm completion.

Code0 did not edit files or execute tests in this activity. The two scenarios above are source-based findings. The [existing CI run](https://github.com/Vasanth1602/printpilot/actions/runs/50853893018) passed 49 tests before this review and does not establish coverage of either scenario.

## 2. Recovering a saved order after a lost response

**Problem.** The server could save an order while the customer lost the response. Reloading before the receipt opened discarded the only copy of the token.

**Code0 contribution.** In a read-only design review, Code0 recommended storing one pending token per tab, checking the existing receipt endpoint on reload and keeping the token even after a 404 because the first request might still finish. It proposed test cases for lost responses, unavailable storage, late commits and navigation. Code0 supplied the design and test scenarios. Codex assisted with implementation and running the checks.

**Independent checks and implementation.** The [order service](../server/services/orders.js) already detects matching retries and conflicting requests. A 409 can also signal a price change. The client now checks whether a receipt exists before offering the earlier receipt or showing the price warning. [OrderFlow](../client/src/orders.jsx) shares a [pending token](../client/src/pendingOrder.js) through React context so changing the quote dialog does not lose it. No backend or database changes were needed.

**Outcome.** The [browser workflow](../e2e/workflow.spec.js) forwarded a real submission to an isolated MongoDB database, recorded the returned reference and dropped the response before the browser received it. After reload the original receipt opened, the pending token cleared and the submission count stayed at one. Seven additional [browser tests](../e2e/receipt.spec.js) cover retry and recovery branches. The local check passed 16 unit, 24 integration and 16 browser tests. If session storage is unavailable, recovery is limited to retries on the current page.

## 3. Preventing duplicate print submissions

**Problem.** A button disabled in one dialog could not stop a second tab or a reopened order from sending another job.

**Code0 contribution.** Asked to review duplicate printing and recovery, Code0 recommended preparing the PDF first, reserving permission atomically in MongoDB immediately before dispatch, and recording the outcome separately. It highlighted a failure that a simple printed flag misses. The browser can lose contact after QZ accepts a job but before the server saves the result. Code0 proposed the design and test cases in read-only mode. Codex assisted with implementation and testing.

**Implementation.** The [print routes](../server/routes/printing.js) compare the shop, current order status, file availability, unresolved attempts and observed history length. The [browser adapter](../client/src/dashboard/print.js) dispatches only on a fresh grant for its own ID. A 30-second deadline limits when dispatch may start. A timeout leaves the attempt blocked for owner review. Orders approved before tracking began require confirmation because an empty historical record cannot establish whether they printed.

**Independent checks.** The [MongoDB integration tests](../server/integration/dashboard.test.js) raced reservations against each other and against rejection and readiness. Only one conflicting operation succeeded. The [adapter tests](../server/test/print.test.js) simulated a lost result response and counted two result writes but only one QZ call. The [dashboard test](../e2e/dashboard.spec.js) checked persistence after a reload and cancelled and confirmed reprints using a simulated printer. The [live workflow](../e2e/workflow.spec.js) used two owner tabs, a temporary database and real Socket.IO notifications to verify blocking and manual resolution.

**Live verification.** In a separate Windows test with a synthetic PDF and two dashboard tabs, the first reservation returned 201 and the competing request returned 409. QZ Tray sent one job to Microsoft Print to PDF. The saved file passed the page marker, A4 and grayscale checks for pages 2–4. Both tabs showed the submission. Reloading and cancelling a reprint left exactly one submitted attempt and the order stayed approved. The customer receipt changed to ready only after the owner action.

**Outcome.** The owner can review [print history and recovery options](dashboard.md#print-history-and-recovery) without changing the customer lifecycle. QZ acceptance cannot establish physical completion, so the owner still checks output before marking an order ready.

## 4. Socket.IO reliability

**Code0 contribution.** In a read-only review of commit `38bf80d`, Code0 traced a temporary subscription lookup failure to the same error path as invalid credentials. It also identified idle shopkeeper tabs that could miss logout and stale error messages after order details recovered. Codex assisted with implementation and testing.

**Implementation.** The server marks temporary lookup failures so the client can retry three times before offering manual reconnection. Logout and login rotation disconnect sockets belonging to the replaced session. An owner tab checks its session even on Settings. Order details clear read errors independently of print and status errors.

**Independent checks.** The [receipt tests](../e2e/receipt.spec.js) use real sockets with simulated lookup failures and mocked receipt reads. They check automatic recovery after one failure, the retry limit and retrieval of a changed status after manual reconnection. The [workflow test](../e2e/workflow.spec.js) injects a failed detail read and verifies that retry clears the error. It also checks logout with another tab on Settings. Repeating this test exposed a race between the disconnect and the logout response. The initiating tab now tracks its own logout request so it can show the correct message.

**Outcome.** A brief lookup outage can recover without a reload. A connected socket can still miss an event, so the dashboard and receipt retain manual refresh controls.
