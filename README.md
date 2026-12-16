# Technologist Academy Node Service Template

A starter repository for building Node.js HTTP services in the Technologist Academy.

It gives you a working Express service with TypeScript and a production build already wired together, so you can start writing features. Out of the box it exposes a single `GET /health` endpoint that reports service status and uptime.

## Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| [nvm](https://github.com/nvm-sh/nvm) | latest | Required. Manages your Node version per project. |
| Node.js | 22 | Pinned in [.nvmrc](.nvmrc). Install it with nvm, not with a system installer. |
| npm | 10+ | Ships with Node 22. |

Install nvm, then from the repository root run:

```sh
nvm install   # reads .nvmrc and installs Node 22
nvm use       # switches this shell to Node 22
```

Run `nvm use` every time you open a new terminal in this project, or configure your shell to do it automatically. Using a different Node version may cause confusing build failures.

Verify you are on the right version:

```sh
node -v   # should print v22.x.x
```

## Quick start

```sh
nvm use
npm ci             # install exact dependency versions from package-lock.json
cp .env.example .env
npm run dev        # start the service with hot reload
```

Then in another terminal:

```sh
curl http://localhost:3002/health
# {"status":"ok","uptime":1.234}
```

The frontend listens on the port configured by `PORT`. Backend requests use `API_BASE_URL`, falling back to `BACKEND_URL` and then `http://localhost:3000`. The frontend and backend must use different ports. The `.env.example` defaults to frontend port `3002` and backend port `3000`. Product, registration, and cart requests are forwarded to that backend.

### Login

If the backend runs on port 3000, use the following frontend configuration in `.env`:

```dotenv
PORT=3002
API_BASE_URL=http://localhost:3000
```

Check backend availability with `curl http://localhost:3000/health`. The backend needs its own `DATABASE_URL`, `PORT`, and `JWT_SECRET`; do not copy `JWT_SECRET` into the frontend.

The login form posts to the frontend's `POST /login`, which forwards JSON credentials to `POST /api/login` on the backend. Password whitespace is preserved. Validation errors and invalid credentials are displayed on the form; service failures show a generic error without exposing backend internals.

On success, the frontend regenerates the session ID and stores the access token, user details, role, and expiry server-side. Admins are redirected to `/admin`; ordinary users go to `/`. The header shows the signed-in name and a logout button. The browser receives only an HTTP-only, SameSite=Lax session-ID cookie, never the token. `POST /logout` destroys the session; expired sessions are cleared on the next request. There is no token refresh.

### Password reset

`/reset-pass` resets a password in two steps on one page:

1. The user enters their email and safe word and presses **Submit**. The page script posts them to the frontend's `POST /reset-pass/verify`, which asks the backend to check them.
2. If they are correct, the **New password** and **Confirm new password** fields appear and the email and safe word lock. If not, the page shows "The email or safe word is incorrect." and no new fields appear.
3. Submitting the new password posts all four fields to `POST /reset-pass`. The frontend validates them (12-128 characters, both match), asks the backend to change the password, then redirects to `/login?reset=1`, which shows a confirmation.

Without JavaScript, pressing **Submit** returns the form with all four fields visible and a prompt to fill in the new password, so the reset still works in one more step. The **Show hint** link (`GET /reset-pass/hint`) is unchanged.

The frontend never stores the safe word or sends it back to the browser. It is sent to the backend twice, once to verify and once with the new password, so the backend never has to trust that the first check happened. Failures show generic messages; the log records only status codes.

#### Backend contract

Both calls are server-to-server JSON `POST` requests to `API_BASE_URL` with a five-second timeout. **The backend does not implement them yet.** Until it does, the page shows "We couldn't check your details right now. Please try again."

| Endpoint | Request body | Responses |
| --- | --- | --- |
| `POST /api/reset-password/verify` | `{"email":"…","safeWord":"…"}` | `200` or `204`: safe word matches. `401`: unknown email or wrong safe word (the same response for both). `400`: malformed body. `429`: too many attempts. |
| `POST /api/reset-password` | `{"email":"…","safeWord":"…","newPassword":"…"}` | `200` or `204`: password changed. `401`: unknown email or wrong safe word. `400` with `{"error":"…"}`: password rejected (the message is shown to the user). `429`: too many attempts. |

The backend must check the safe word against its stored hash on **both** calls, hash the new password the way registration does, and never return either hash. Every request reaches the backend from the frontend server's address, so limit failed attempts per email, not only per IP.

### Admin dashboard

#### Product creation (KAN-36)

Admins can select **Create product** on the dashboard to open
`GET /admin/products/new`. The form requires a name (up to 200 characters),
description (2000), category (100) and price in pounds. Category is free text;
price must be between `0.00` and `21474836.47` with at most two decimal places.
Stock is deliberately excluded.

The form submits to `POST /admin/products`, checks a session-bound CSRF token
and validates fields before forwarding JSON to `POST /api/products` on the
backend. The stored JWT is sent server-to-server, never included in the page.
The backend independently validates the data and verifies admin authorization.
Anonymous/expired sessions are redirected to login; non-admins receive `403`.

Successful creation redirects to `/admin?created=1` with a success message and
a freshly loaded catalogue. The product also appears in the shop. Validation
errors show linked field messages and preserve escaped input for correction.
Backend `401` clears login state; `403` shows "Not allowed". Network failures,
unexpected responses and service errors show an explicit error and advise
checking the catalogue before retrying, because a failed response does not
guarantee the backend did not save the product. Cancel returns to the dashboard.
Creation pages use `Cache-Control: no-store`.

Run `npm test -- tests/adminCreate.test.ts tests/admin.test.ts tests/shop.test.ts`.
The tests cover required fields, length/price boundaries, admin access, CSRF,
backend errors and catalogue refreshes. No running backend is required.

#### Product editing

Select **Edit** beside a product on the admin dashboard to open
`GET /admin/products/:id/edit`. The form loads the current name, description,
category, price in pounds and stock directly from the backend. All five fields
are required; text and price limits match product creation. Stock must be a whole
number between `0` and `2147483647`.

**Save changes** submits `POST /admin/products/:id/edit`. After checking admin
access, the session-bound CSRF token and field validation, the frontend sends
the complete set of fields to `PUT /api/products/:id`, with the JWT kept
server-side. Success redirects to `/admin?updated=1` and reloads the catalogue.
Cancel returns to the dashboard without saving.

Validation errors preserve escaped values and show linked field messages.
A missing/deleted product shows `404`; backend `401` clears the session and
redirects to login, and `403` shows "Not allowed". Service failures and unexpected
responses never claim success and advise checking the catalogue before retrying.
Edit pages use `Cache-Control: no-store`.

Run `npm test -- tests/adminEdit.test.ts tests/adminCreate.test.ts tests/admin.test.ts`
to check editing and existing catalogue management without a running backend.

#### Product deletion

`GET /admin` shows product/category totals and a product table with Delete links.
Each link opens `GET /admin/products/:id/delete`, a confirmation page naming the
product and warning that it will be permanently removed from the shop and all
carts. Cancel returns to the dashboard without changing anything.

Confirming submits `POST /admin/products/:id/delete` with a session-bound CSRF
token. Both routes require an admin session. The frontend sends the stored JWT
server-to-server to `DELETE /api/products/:id`; the backend independently verifies
admin access. The JWT is never included in the form or browser scripts.
Success redirects back to the refreshed dashboard with a success message.
Backend `401` clears the login state and redirects to login; `403` shows
"Not allowed"; `404` explains that the product is gone. Other failures show a
retryable error, never a success message. Admin pages are not cached.

Empty catalogues show zero totals; catalogue failures show a retryable error
rather than invented statistics. Order management and user management remain
unavailable. Product management requires the matching backend changes;
there is no database migration. Re-running the backend seed can restore seeded
products.

The frontend decodes the JWT received directly from a successful backend login to read `role` (`admin` or `user`) and `exp`. It checks the expected issuer (`the-achievers-backend`), audience (`the-achievers-api`), and string subject; malformed or expired tokens produce a login-service error. This is **not signature verification** and does not replace backend authorization. Tokens supplied in browser headers or URLs are not used to establish a session. The session expires at the earlier of JWT `exp` and login time plus `expiresIn`. Role changes take effect after logging in again or session expiry.

Only admin sessions see the dashboard navigation link. Anonymous or expired sessions are redirected to login; signed-in non-admin users receive HTTP 403 with a "Not allowed" page. Dashboard responses use `Cache-Control: no-store`.

All current backend calls run server-to-server, so browser CORS does not affect this dashboard. Future protected backend requests must send the stored token as a Bearer authorization header and handle backend 401 (clear the session and return to login) and 403 (show not allowed). Direct browser calls would additionally require the backend to allow `Authorization` in its CORS headers. Never expose or log the token.

Run `npm test -- tests/admin.test.ts tests/login.test.ts` to cover dashboard access, JWT claims, expiry, login redirects, catalogue totals, and backend failures without a running backend.

Sessions currently use Express's in-memory development store: restarting the frontend signs everyone out, and this store is not suitable for production or multiple instances. Before production deployment, configure a shared production session store in [src/auth.ts](src/auth.ts), set a strong `SESSION_SECRET`, and serve HTTPS (production cookies are Secure). If TLS terminates at a reverse proxy, configure Express `trust proxy` for that trusted proxy so secure cookies can be issued.

Signing in changes the frontend session only. Existing backend routes remain public until backend JWT verification is implemented. Future protected server-to-server requests must send `Authorization: Bearer <accessToken>`.
Registration sends `name`, `email`, `password`, `safeWordHint`, and `safeWord` as JSON to `POST /api/register`. The backend must validate the hint and securely hash and store the safe word. The current backend registration DTO and service only handle name, email, and password, so backend support is still required for the safe-word feature to work end to end.

Use `npm ci` rather than `npm install`. It installs the exact versions recorded in `package-lock.json`, so everyone on the team runs identical dependencies. Use `npm install` only when you are deliberately adding or upgrading a package.

## Running in Docker

The [Dockerfile](Dockerfile) builds the app with esbuild and runs `npm start` on port `3002` in production mode, which requires a strong `SESSION_SECRET` (at least 32 characters).

```sh
docker build -t achievers-frontend .
docker run -d --name achievers-frontend -p 3002:3002 \
  -e API_BASE_URL=http://host.docker.internal:3000 \
  -e SESSION_SECRET="$(openssl rand -hex 32)" \
  achievers-frontend
curl http://localhost:3002/health
# {"status":"ok","uptime":2.98}
```

- Inside the container, `localhost` is the container itself, so use `host.docker.internal` to reach a backend running on your machine.
- The Dockerfile uses `COPY . .`, so [.dockerignore](.dockerignore) excludes `node_modules`, `dist`, `.git`, `.env*`, `code_reviews`, and `npm-debug.log*` from the build context. Without it, your host `node_modules` overwrites the container's Linux install and the build fails with `esbuild: Exec format error`, and local `.env` files would be copied into the image.
- Sessions use an in-memory store, so restarting the container signs everyone out.
- Stop and remove the container with `docker rm -f achievers-frontend`.

## Making it your own

After clicking **Use this template** on GitHub and creating your own repository:

1. Clone your new repository and run the quick start steps above.
2. Update the identity fields in [package.json](package.json):
   - `name` — your service name in kebab-case, e.g. `booking-service`
   - `description` — one line describing what your service does
   - `author` and `license`
   - `version` — reset to `0.1.0` if you prefer to start fresh
3. Replace this README with documentation for your own service.
4. Update `PORT` in [.env.example](.env.example) if your service should default to a different port, and keep it in sync with your own `.env`.
5. Delete or replace the sample `/health` route once you have real endpoints — though keeping a health check is good practice for deployments.

Never commit your `.env` file. It is already listed in [.gitignore](.gitignore); `.env.example` is the committed template that documents which variables are needed.

## Scripts

| Script | Command | What it does |
| --- | --- | --- |
| `npm run dev` | `tsx watch src/index.ts` | Runs the service from TypeScript source and restarts on file changes. Use this while developing. |
| `npm run typecheck` | `tsc` | Checks types without emitting files. |
| `npm run build` | `tsc` then `esbuild` | Type-checks, then bundles the service into `dist/index.js` for production. |
| `npm start` | `node dist/index.js` | Runs the built output. Requires `npm run build` first. |
Before pushing, run `npm run typecheck` and `npm run build`.

### Registration tests

Run `npm test -- tests/app.test.ts` for isolated registration tests; no backend
is required. To also run the real-backend test, start a backend connected to a
development/test database and opt in explicitly:

```bash
AUTH_INTEGRATION_BACKEND_URL=http://localhost:3000 npm test -- tests/app.test.ts
```

The frontend itself does not need to be running. The integration test is skipped
when `AUTH_INTEGRATION_BACKEND_URL` is unset.
The integration test makes a real registration request and checks the backend's
`201` response and returned user details. Each run creates a user with a unique
`registration-test-<UUID>@example.com` email in the backend database. These users
are not automatically deleted; do not run against a production database.
Unavailable backends, rejected requests, and database failures fail the test.
Local input-validation tests still check that invalid forms do not call the backend.

### Login tests

Run `npm test -- tests/login.test.ts` for isolated login tests; no backend is
required. To also run the real-backend tests, start a backend connected to a
development/test database and opt in explicitly:

```bash
AUTH_INTEGRATION_BACKEND_URL=http://localhost:3000 npm test -- tests/login.test.ts
```

The real-backend tests are skipped when `AUTH_INTEGRATION_BACKEND_URL` is unset.
They create a unique `login-test-<UUID>@example.com` account,
then verify successful login, session persistence, logout, and rejection of
an incorrect password. The test account is not automatically deleted.
Do not run against a production database. The frontend does not need to be running.

The existing isolated tests remain alongside these integration tests to cover
malformed responses, network failures, session-store failures, and expiry safely.
Backend unavailability or failed account creation fails the real-backend tests.

### Password reset tests

Run `npm test -- tests/resetPassword.test.ts`; no backend is required. The tests
inject a mock reset service into `createApp`, and also check the exact requests
the client sends to the backend, the validation messages, and that the page
scripts load together in one browser scope.

## Project structure

```
.
├── src/
│   ├── index.ts          # entry point: config, server startup, shutdown
│   └── app.ts            # builds the Express app and registers routes
├── .env                  # your local secrets and config (not committed)
├── .env.example          # template listing required env variables
├── .github/              # GitHub configuration
├── .gitignore            # files git should ignore
├── .npmrc                # pins the public npm registry for this project
├── .nvmrc                # the Node version this project uses
├── package.json          # project metadata, scripts and dependencies
├── package-lock.json     # exact dependency versions, committed
└── tsconfig.json         # TypeScript compiler and type-checking options
```

Generated folders — `node_modules/` and `dist/` — are ignored by git and safe to delete and regenerate.

### Why `app.ts` and `index.ts` are separate

[src/app.ts](src/app.ts) creates and configures the Express app but never starts listening. [src/index.ts](src/index.ts) reads configuration and starts the server. Keeping those responsibilities separate makes route registration independent from server startup.

## Adding a new route

Say you want a `GET /bookings` endpoint.

**1. Create the router** in `src/controllers/bookings.ts`:

```ts
import { Router, type Request, type Response } from 'express'

export const bookingsRouter = Router()

bookingsRouter.get('/', (_req: Request, res: Response) => {
  res.json({ bookings: [] })
})
```

**2. Register it** in [src/app.ts](src/app.ts):

```ts
import { bookingsRouter } from './controllers/bookings'

// inside createApp(), before `return app`
app.use('/bookings', bookingsRouter)
```

Imports do not need a `.js` extension — this project is configured for bundler-style module resolution.

**3. Verify:**

```sh
npm run typecheck
npm run build
```

If your route reads a JSON request body, add `app.use(express.json({ limit: '100kb' }))` in `createApp()` before your routes.

## Configuration

Environment variables are loaded from `.env` by [dotenv](https://github.com/motdotla/dotenv) at startup.

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | yes | Port the service listens on. The service exits at startup if it is missing or invalid. |
| `API_BASE_URL` | no | Backend base URL for login, registration, password reset, products, and cart. Takes precedence over `BACKEND_URL`. |
| `BACKEND_URL` | no | Backwards-compatible backend base URL. Defaults to `http://localhost:3000`; frontend `PORT` must be different. |
| `SESSION_SECRET` | in production | Random secret used to sign session-ID cookies, not the backend JWT secret. Development uses an ephemeral random secret if omitted. |
| `CSP_REPORT_ONLY` | no | Set to `true` to send the Content-Security-Policy as `Content-Security-Policy-Report-Only`, so violations are logged in the browser console instead of blocked. Defaults to blocking. |

Every response carries security headers from [helmet](https://helmetjs.github.io/), including a strict same-origin Content-Security-Policy (no inline scripts or styles). Put new JavaScript and CSS in `public/` files rather than inline `<script>`/`<style>` tags, `style="..."` attributes or `on...=` handlers.

The server binds to `0.0.0.0` so it is reachable from outside a container. Add new variables to both your `.env` and [.env.example](.env.example).

## Shopping cart

Visit **`GET /cart`** to review the shopping cart. Home and Shop use real products from
`GET /api/products`; their Add to Cart forms send the selected product ID, not a
browser-supplied price. The home page features the first four catalogue products.
Changing **Sort by** on the shop page updates results immediately and keeps the
current category and search. With JavaScript disabled, use **Apply** instead.

The cart shows GBP unit prices, quantities, line subtotals, an order subtotal,
shipping and a total. Shipping is calculated by the backend (£4.99 standard, free
when the subtotal is over £50) and returned as `estimatedShippingCost`; the
frontend only displays it. Change a quantity and select **Update**, or select **Remove**. Each successful
change redirects to a fresh backend-backed cart, updating all prices and the
header badge. The badge counts units, not distinct products, and remains current
when navigating back to Home or Shop. No browser JavaScript is required.

Signed-in customers can pay with account credit or use Stripe-hosted card
checkout when the backend has Stripe sandbox credentials configured. Apply
the backend migrations first and follow the Stripe sandbox instructions in
the backend README. The frontend needs no Stripe credentials. Set the backend
`FRONTEND_URL` to the exact origin used in your browser, including the port.
When using the local shop on `localhost:8000` or `localhost:4173`, Stripe
returns you to the same shop that started checkout. If your login expires,
sign back in with the same account to resume confirmation without paying again.
Card payments reserve stock for 30 minutes. Return to checkout to cancel an
unfinished payment, or check **Orders** after payment.

### Backend contract

The cart endpoints are implemented in `the-achievers-backend`. Apply that
repository's Prisma migrations before starting the backend on port 3000.
If the backend is unavailable, the frontend displays a service error, not a
misleading empty cart or a local-only success.

All calls go from the frontend server to the configured backend base URL, using
JSON and an `X-Cart-Id` header containing a random UUID v4. The frontend creates a
`cue_cart` cookie (HttpOnly, SameSite=Lax, Secure in production)
to keep each browser's anonymous cart separate across navigation and restarts.
There is no signed-in customer integration in this repository yet. The cart ID
is a bearer capability: keep it private, use HTTPS in production, validate it
on the backend, and scope every read/write to it. Do not expose cart lookup by
customer ID. Clear/merge anonymous carts explicitly when authentication is added.

| Backend method and endpoint | Request body | Successful response |
| --- | --- | --- |
| `GET /api/cart` | None | `200`, JSON as below; a new/empty cart must return `{"items":[],"estimatedShippingCost":0}`, not `404` |
| `POST /api/cart/items` | `{"productId":"cue-1","quantity":1}` | `200`, updated cart; add units to an existing line, or create a new line |
| `PATCH /api/cart/items/:productId` | `{"quantity":3}` | `200`, updated cart; replace the existing quantity |
| `DELETE /api/cart/items/:productId` | None | `200`, updated cart; remove the line (safe to repeat) |

`:productId` is URL-encoded and is the same string ID returned by the catalogue.
Mutation response bodies are ignored; the redirected cart page reads the
authoritative state with `GET /api/cart`.

Example `GET /api/cart` response:

```json
{
  "items": [
    {
      "product": {
        "id": "cue-1",
        "name": "Pro Series Maple Cue",
        "price": 89.99
      },
      "quantity": 2
    }
  ],
  "estimatedShippingCost": 0
}
```

The sample ID `cue-1` is illustrative. The seeded Maple Cue has ID
`pro-series-maple-cue`; Home and Shop use the actual IDs from the catalogue.

Prices must be finite, non-negative JSON numbers in GBP, with at most two
decimal places. Quantities must be integers from `1` to `2147483647`, including
the accumulated quantity after adding units. Use Remove rather than setting
quantity to zero. Each product appears at most once.
`estimatedShippingCost` is required on every response: a non-negative number in
GBP with at most two decimal places, `0` when shipping is free. The backend owns
the shipping rule; the frontend rejects a missing or invalid value.
The frontend calculates subtotals in integer pennies, validates
the complete cart, and rejects malformed data rather than dropping products or
displaying incorrect totals.

The backend must persist carts in shared durable storage (not process memory),
validate product IDs and quantities, obtain prices from its own catalogue,
and update quantities atomically. Adding the same product must increment the
existing quantity atomically. Never trust client-supplied prices or ownership
claims.

Return `400` for invalid input, `404` for a missing product/line and `409` for a
product without a valid price. The frontend presents these as a rejected change
and reloads the cart. Other HTTP/network/timeout failures produce a `502` error page with a
retry link or a message to check the current cart before retrying a change.
Writes are not automatically retried (to avoid duplicate additions).
Backend calls have a five-second deadline; personalized pages use
`Cache-Control: no-store`. Header count failures show `?`, not zero.

Frontend form routes (these render/redirect HTML, not JSON):

| Frontend route | Fields |
| --- | --- |
| `POST /cart/items/add` | `productId`, `quantity` |
| `POST /cart/items/update` | `productId`, `quantity` |
| `POST /cart/items/remove` | `productId` |

The cart tests run against a real backend only; there are no mocks or test
doubles. To run them, use a disposable backend database, apply its migrations
and run `npx prisma db seed` in the backend repository. Start the backend using
that database, then run this command in the frontend repository:

```sh
CART_INTEGRATION_BACKEND_URL=http://localhost:3000 npm test -- tests/cart.integration.test.ts
```

The tests use the real HTTP clients and seeded products. They cover add, update
and remove, totals, shipping around the £50 threshold, quantity validation,
backend `404`/`409` rejections, browser cart isolation, and an unreachable
backend (a real refused connection). Each test uses its own cart and removes its
items afterwards. The tests are skipped when the URL is unset; never point them
at a production backend. No numeric platform latency/availability target was
supplied: load/SLA validation remains necessary before deployment, and the
five-second timeout is a client safeguard, not an SLA guarantee.

## Dependency updates

Dependabot opens weekly pull requests for npm, Docker, GitHub Actions updates,
configured in [`.github/dependabot.yml`](.github/dependabot.yml). Minor and patch npm
updates are grouped into one PR; major updates get their own PR. Review and merge these PRs
to keep dependencies current. Dependabot alerts for vulnerable dependencies appear in the
repository's **Security → Dependabot** tab once a repo admin enables them under
**Settings → Advanced Security**.

## Troubleshooting

**`Cannot find module` or unexpected type errors** — you may be on the wrong Node version. Run `nvm use`, then `rm -rf node_modules && npm ci`.

**`PORT environment variable is not set`** — you have not created your `.env`. Run `cp .env.example .env`.

**`EADDRINUSE`** — another process is already using that port. Stop it, or change `PORT` in `.env`.

**`npm start` fails with a missing file** — run `npm run build` first to generate `dist/`.
