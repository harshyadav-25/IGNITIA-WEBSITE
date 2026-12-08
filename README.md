<div align="center">

<h1>IGNITIA 2026</h1>

<h3>Make some noise.</h3>

<p>The PSIT Kanpur campus fest site. Find an event, save your spot, and keep your ticket close.</p>

<a href="https://ignitia-website-pv0g.onrender.com"><strong>Open the live site ↗</strong></a>

<br />
<br />

<img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=111827" alt="React 18" />
<img src="https://img.shields.io/badge/Node.js-20-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js 20" />
<img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
<img src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white" alt="Docker ready" />

<p><a href="#run-it-locally">Run locally</a> · <a href="#try-a-razorpay-test-payment">Test payments</a> · <a href="#deploy-on-render">Deployment</a></p>

</div>

> **Before sharing:** some event listings are demo content. Confirm the names, dates, fees, capacity, and rules first. Payments are currently set up for Razorpay test mode.

## What’s inside

- Browse events by category and find the one you’re after.
- Create an account, register, and view ticket details.
- Take paid registrations through Razorpay Checkout.
- Give admins a place to manage events and export attendee lists.
- Run the app and PostgreSQL together with Docker.

## Tech stack

| Area | Tools |
| --- | --- |
| Frontend | React, Vite, React Router |
| API | Node.js, Express |
| Database | PostgreSQL |
| Payments | Razorpay Checkout and webhooks |
| Deployment | Docker on Render |

## Run it locally

You’ll need Node.js 20+, npm, and Docker Desktop.

1. In the project folder, create your local environment file:

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

2. Set a private `JWT_SECRET` of at least 32 characters, plus `ADMIN_EMAIL` and an `ADMIN_PASSWORD` of at least 12 characters. Razorpay values can stay blank while you try free registration.
3. Start the app and database:

   ```powershell
   docker compose up --build
   ```

4. Visit <http://localhost:3000>. The API health check is at <http://localhost:3000/health>.

The first run creates the tables and adds sample events. Data lives in a Docker volume, so stopping the containers won’t remove accounts or registrations. Stop with **Ctrl+C** or run `docker compose down`; avoid `docker compose down -v` unless you mean to erase the local database.

### Hot reload

Use this instead of running the full Docker app when editing the code. Both modes use port 3000 for the API.

```powershell
docker compose stop app
docker compose up -d db
npm install
npm run dev
```

Open <http://localhost:5173>. Vite serves the frontend and proxies API requests to Express. The local database is available at `localhost:5432`.

The local database credentials are `ignitia` / `ignitia` (database: `ignitia`). They are not the website admin login.

## Accounts and tickets

Create a student account with **Sign up**. The admin account is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` whenever the server starts. Sign in with those details and choose **Admin** in the navigation.

From Admin you can add or edit events, see registrations, and download a CSV. There are no email or SMS notifications.

To try a free registration:

1. Sign up as a student.
2. Choose a free event and register.
3. Open **My tickets** to see the ticket code.
4. Sign in as admin to check the attendee list or download its CSV.

## Try a Razorpay test payment

Add your Razorpay **Test Mode** keys to `.env` locally, or to the Render service’s environment variables:

```env
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=your_test_key_secret
```

Restart the local app after changing `.env`. On the live service, save the environment variables and redeploy. In Checkout:

- For UPI, enter `success@razorpay` in the UPI ID field. Use `failure@razorpay` to simulate a failed payment.
- If Checkout opens directly to a QR and your UPI app cannot proceed, don’t scan it with a real UPI app. Go back and choose UPI ID if available, or choose Card.
- For a test card, Razorpay documents Visa `4100 2800 0000 1007`; use a random CVV, a future expiry date, and a random 4–10 digit OTP.

These are simulated payments and work only with Test Mode keys. They do not move real money. Never enter a real card, use Live Mode keys, or enter a real UPI PIN while testing. See Razorpay’s [test UPI guide](https://razorpay.com/docs/payments/payments/test-upi-details/) and [test card guide](https://razorpay.com/docs/payments/payments/test-card-details/).

After a successful test payment, check **My tickets** for the paid event and the Test Mode dashboard for the transaction.

## Razorpay webhooks

In the Razorpay Dashboard, open **Account & Settings → Webhooks** and add:

- **URL:** `https://ignitia-website-pv0g.onrender.com/api/payments/webhook`
- **Events:** `payment.captured` and `payment.failed`
- **Secret:** set the same private value in Razorpay and Render as `RAZORPAY_WEBHOOK_SECRET`.

Configure the webhook in Test Mode while using test keys. If you change the secret in Render, save and redeploy. After a test payment, check Razorpay’s webhook delivery history for a 2xx response. A successful checkout should also create a ticket.

## Deploy on Render

The live site is <https://ignitia-website-pv0g.onrender.com>. To deploy it yourself or set it up again:

1. Push the project to GitHub. `.gitignore` excludes `.env`; never commit secrets.
2. Create a Render **Postgres** database. Choose the same region as the web service; PostgreSQL 16 matches the local Docker setup. Copy its **Internal Database URL** and keep it private.
3. Create a **Web Service** from the repository. Choose **Docker**, leave Root Directory blank, select the same region as Postgres, and set the health check path to `/health`. The `Dockerfile` handles the build and start commands.
4. Add these variables to the web service:

   ```env
   NODE_ENV=production
   DATABASE_URL=<Render Postgres Internal Database URL>
   JWT_SECRET=<private random value, at least 32 characters>
   ADMIN_EMAIL=<admin email>
   ADMIN_PASSWORD=<private password, at least 12 characters>
   RAZORPAY_KEY_ID=rzp_test_...
   RAZORPAY_KEY_SECRET=<Razorpay test key secret>
   RAZORPAY_WEBHOOK_SECRET=<private webhook secret>
   ```

   Render sets `PORT` automatically. Generate a strong `JWT_SECRET` in PowerShell:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

5. Deploy, then check `https://your-service.onrender.com/health` for `{"status":"ok"}`. The app creates its tables and admin account at startup; a fresh database is seeded with sample events.

Render’s Free web services can sleep when idle, and Free Postgres databases expire after 30 days. Check the current [free plan limits](https://render.com/docs/free.md) before relying on them for an event. The local `docker-compose.yml` runs the app and database on your machine; Render uses its managed Postgres database instead.

## Check the database

With Docker running, open a PostgreSQL prompt:

```powershell
docker compose exec db psql -U ignitia -d ignitia
```

List tables with `\dt`. To see registrations and tickets:

```sql
SELECT u.email, e.title, r.status, r.ticket_code, r.created_at
FROM registrations r
JOIN users u ON u.id = r.user_id
JOIN events e ON e.id = r.event_id
ORDER BY r.created_at DESC;
```

Exit with `\q`. Event fees are stored in paise: `4900` means ₹49.
