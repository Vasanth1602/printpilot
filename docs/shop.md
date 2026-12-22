# Shop settings and QR codes

PrintPilot serves one shop. Sign in on the shop computer and open **Settings**. Edit the display name and the two per-side rates, then choose **Save shop settings**. The name can contain up to 48 characters. Rates range from ₹0.01 to ₹1,000 with up to two decimal places. Existing accounts start with ABC Xerox Centre and rates of ₹2 and ₹5.

## Test phone ordering on Windows

The QR code is a link to the running customer page. Scanning it does not create an internet connection to the shop. See [where the demo works](limitations.md#where-the-demo-works) for mobile data, guest Wi-Fi and address changes.

Use only a trusted private Wi-Fi network and synthetic PDFs. This temporary HTTP demo allows anyone who can reach the customer port to submit orders. Do not forward the port to the internet. The regular dev server remains local.

1. Stop the previous server with Ctrl+C. Connect the phone and computer to the same Wi-Fi. Start Docker Desktop.
2. In PowerShell at the project root, run the following commands after installing dependencies.

```powershell
docker compose up -d --wait mongo
npm.cmd run demo:phone
```

3. If the computer has multiple private network adapters, run `ipconfig` and find the IPv4 address under the active Wi-Fi adapter. Set the variable below using that address in place of the example, then retry in the same terminal.

```powershell
$env:PRINTPILOT_PHONE_IP = "192.168.1.25"
npm.cmd run demo:phone
```

4. On the computer, open [Shopkeeper](http://127.0.0.1:5173/#shopkeeper) and select **Settings**. Check the displayed customer link against the terminal. It should use your private address and port 5174. Download the PNG or scan the preview directly. The code contains only the customer URL.
5. On the phone, check the shop name, select **Try a sample PDF**, then submit an order. Confirm the dashboard receives it. Approve it and check the live receipt on the phone.
6. Stop the demo with Ctrl+C. Return to `npm.cmd run dev` for local development. Download a new QR code if the computer's IP address changes. Changing the name or rates keeps the same link.

If scanning opens an unreachable page, check that the phone can open the displayed URL directly. Guest Wi-Fi can block communication between devices. Check the Windows firewall policy for the private network. The local-only preview from normal development points to the current computer.

## Verify a price change

1. With the original rates, review the five-page B&W sample for ₹10. Keep the review dialog open.
2. In a separate owner tab change B&W to ₹1.50 and save. Try to place the previously reviewed order. The server should reject the stale price without saving a PDF.
3. Close the dialog and review again. Expect ₹7.50. Place the order, restore the original rate, and reload the receipt. The stored total should remain ₹7.50.

## API boundaries

- `GET /api/shop` returns the display name and per-side prices in integer paise.
- `PUT /api/shopkeeper/settings` updates only the signed-in shop's profile. The account email, credentials and internal shop identifier stay unchanged.
- `GET /api/shopkeeper/customer-link` returns the running phone demo URL or a null value for local preview.
- The phone listener serves the built frontend and allows only shop details, the sample PDF, quote, submission, token-protected receipt and receipt notifications. The owner API and MongoDB stay on loopback.
