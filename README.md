# Ignitia

Ignitia is the PSIT Kanpur fest site. Students can browse events, register, and keep their tickets here. Admins can manage the event list and download registrations.

The event records currently in the database are demos. Update them with confirmed names, dates, fees, and rules before sharing the site.

## Get it running

You need Node.js 20 or newer, npm, and Docker Desktop.

1. From the project folder, make your local environment file:

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

2. In `.env`, replace `JWT_SECRET` with a random value of at least 32 characters. Set `ADMIN_EMAIL` and a private `ADMIN_PASSWORD` of at least 12 characters. Leave the Razorpay values blank if you're only trying free registration.
3. Make sure Docker Desktop is running, then start the app and database:

   ```powershell
   docker compose up --build
   ```

4. Open <http://localhost:3000>. Check <http://localhost:3000/health> if you want to confirm the API is up.

The first start creates the database tables and adds three demo events. The database is kept in a Docker volume, so stopping the containers won't remove accounts or registrations.

To stop the app, press **Ctrl+C**. To stop it later from another terminal, run `docker compose down`. **Don't** use `docker compose down -v` unless you intend to erase the local database.

## Work on the app with hot reload

Use this when you're changing the code. Don't run the full Docker app at the same time; both modes use port 3000.

If the full app is already running, stop just its app container first:

```powershell
docker compose stop app
```

Leave the database running, then start the dev servers:

```powershell
docker compose up -d db
npm install
npm run dev
```

Open <http://localhost:5173>. The React site runs on port 5173, and Vite sends its `/api` requests to the Express server on port 3000. The database can be reached locally at `localhost:5432`.

The local Compose database credentials are `ignitia` / `ignitia` (database name: `ignitia`). These are only for your local Docker database; they are not the website admin login.

## Accounts and admin

Create a student account using **Sign up** on the site. The admin account is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` whenever the server starts. Sign in with those values and choose **Admin** in the navigation.

From the admin page you can add or edit events, view who registered, and export an event's registrations as CSV. There is no email or SMS notification system.

## Try a registration

1. Sign up as a student.
2. Open **Events**, choose a free demo event, and register.
3. Open **My tickets** to see its ticket code.
4. Sign out and sign in with the admin credentials from `.env` to check the registration or export the CSV.

## Razorpay test payments

Paid events need a Razorpay **test-mode** Key ID and Key Secret. Add them to `.env`:

```env
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=your_test_key_secret
```

Restart the app after editing `.env`. Try the paid **Arena Challenge (Demo)** event, then use a test payment method from [Razorpay's test-payment guide](https://razorpay.com/docs/payments/payments/test-card-upi-details/). Don't use live keys or real card details while testing.

`RAZORPAY_WEBHOOK_SECRET` is a separate value that you choose when adding a webhook in Razorpay. Local checkout verification works without it. To receive webhooks, Razorpay needs a public URL; for a deployed site, set the webhook URL to `https://your-domain/api/payments/webhook` and use the same secret in `.env` and the Razorpay dashboard.

## Check the database

With the containers running, open a PostgreSQL prompt:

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

Exit with `\q`. Event fees are stored as paise, so `4900` means ₹49.

## Before deploying

The app is Docker-ready, but this repository doesn't have a live deployment configured. For Render or another Docker host, use a persistent PostgreSQL database and set `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in the host's environment settings. Add Razorpay credentials there if you want paid registration. Point the health check at `/health`.

Before sharing a live URL, test signup, a free registration, a Razorpay test payment, the ticket page, admin access, and CSV export on that URL. Never commit `.env` or paste secrets into source files.
