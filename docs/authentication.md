# Shopkeeper authentication

PrintPilot currently has one local shop, ABC Xerox Centre. Customers can get a quote, place an order and open their private receipt without a shopkeeper login. The owner can review PDFs, search the queue and update order status from the [dashboard](dashboard.md).

## First setup on Windows

Start Docker Desktop in Linux container mode. Stop the previous development server with Ctrl+C. Open PowerShell in the PrintPilot directory.

```powershell
npm.cmd ci
npm.cmd run setup:auth
docker compose up -d --wait mongo
npm.cmd run dev
```

The setup script adds any missing authentication settings to the project's .env file, leaving existing settings unchanged. A new setup code is shown once. On later runs, find SHOP_SETUP_CODE in .env. Leave JWT_SECRET on the server. Do not send either value in chat or include them in the repository, demo recording or screenshots.

1. Open [Shopkeeper](http://127.0.0.1:5173/#shopkeeper) and select **Set up owner account**.
2. Enter a name, email and a unique password of at least 12 characters. Passwords are limited to 72 UTF-8 bytes. Enter the local setup code.
3. Select **Create owner account**. Registration signs you in. Check that the owner name, email and pending-order count appear.
4. Refresh the page. The session should still work. In a private browser window, the same URL should show the sign-in form.
5. Submit a sample customer order from a separate tab. With **Live updates on**, the count should increase by one automatically.
6. Sign out and reload. Verify that the owner view cannot be reopened without signing in. Sign in again with email and password only. Verify that an incorrect password is refused.

## How the server decides who may see the shop

- The setup code authorizes initial registration only. A unique MongoDB index on the shop field limits the shop to one owner. A second owner cannot be registered with the same code. To disable registration entirely after setup, remove SHOP_SETUP_CODE from .env and restart the server. Existing login still works.
- The API validates input, normalizes the email address and uses bcrypt to hash passwords. Credentials and setup codes are never included in the public account response.
- A successful sign-in replaces the stored session ID and issues an eight-hour signed JWT in an HttpOnly, SameSite=Strict cookie scoped to /api. The cookie uses Secure when NODE_ENV is production. The development server uses HTTP on loopback.
- Each protected request checks the JWT signature, expiration, issuer, audience and current MongoDB session. Logout revokes the session on the server and clears the cookie. This demo permits one active session per owner.
- Every dashboard request is scoped to the authenticated owner's shop. Extra parameters that attempt to supply a shop identifier are rejected.
- The sign-in and registration routes share an in-memory limit of ten failed attempts per IP in 15 minutes. The app accepts same-origin JSON submissions from its browser interface.

## API

| Method and path | Expected result |
| --- | --- |
| POST /api/auth/register | 201 with the public owner and session cookie, 403 for incorrect code, 409 for an existing owner |
| POST /api/auth/login | 200 and a new cookie, 401 for invalid credentials |
| GET /api/auth/me | 200 with the current owner or 401 without a valid session |
| POST /api/auth/logout | 204 after revocation. Send an empty JSON object as the body. |
| GET /api/shopkeeper/orders | 200 with the shop's order list and totals, or 401 without a valid session |

## Verification

Run `npm.cmd run test:auth` for the authentication API or `npm.cmd run check` for the full suite. Start MongoDB first.

The authentication integration tests connect to 127.0.0.1:27017 using a temporary, randomly named printpilot_auth_test_ database and independent test secrets. They remove only their own test database. The complete browser workflow uses its own temporary server and MongoDB database. No local shop registration is needed to run the tests.

To verify the local account without displaying password hashes or session IDs, use the following read-only query against the default database.

```powershell
docker compose exec mongo mongosh printpilot --quiet --eval 'db.shopkeepers.find({}, { _id: 0, shop: 1, createdAt: 1 }).toArray()'
```

## Local demo limits

See [sessions and live updates](limitations.md#sessions-and-live-updates) for the implications of using one owner account across devices and the proposed approach for multiple employees.

- Use the same hostname when testing. Cookies from 127.0.0.1 are separate from localhost.
- If sign-in returns 503, check .env, restart the development server and visit [database health](http://127.0.0.1:5173/api/health/db). Quote-only browsing does not require secrets.
- The setup code is not a password reset code. Password recovery, additional employees and multiple shops are outside this demo. Use a disposable demo credential you can remember.
- Keep the demo on loopback. The local MongoDB container is configured without database credentials.
