import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import Razorpay from "razorpay";
import { z } from "zod";
import { clearSessionCookie, requireAdmin, requireAuth, setSessionCookie } from "./auth.js";
import { pool } from "./db.js";
import { asyncRoute, parseInput } from "./validation.js";

const router = Router();
const emailSchema = z.string().trim().email().max(254).transform((email) => email.toLowerCase());
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
});
const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many payment requests. Please wait and try again." },
});

const signupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

const eventSchema = z.object({
  title: z.string().trim().min(3).max(120),
  category: z.string().trim().min(2).max(40),
  description: z.string().trim().min(10).max(5000),
  venue: z.string().trim().min(2).max(180),
  startsAt: z.string().datetime(),
  capacity: z.coerce.number().int().min(1).max(100000),
  feeRupees: z.coerce.number().min(0).max(100000),
});

const eventSelect = `
  SELECT e.id, e.title, e.slug, e.category, e.description, e.venue,
         e.starts_at, e.capacity, e.fee_paise, e.created_at,
         GREATEST(e.capacity - COALESCE(active.count, 0), 0)::int AS seats_left
  FROM events e
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS count
    FROM registrations r
    WHERE r.event_id = e.id
      AND (
        r.status = 'confirmed'
        OR (r.status = 'pending' AND r.created_at > NOW() - INTERVAL '15 minutes')
      )
  ) active ON TRUE
`;

function publicUser(user) {
  return { id: Number(user.id), name: user.name, email: user.email, role: user.role };
}

function publicEvent(event) {
  return {
    id: Number(event.id),
    title: event.title,
    slug: event.slug,
    category: event.category,
    description: event.description,
    venue: event.venue,
    startsAt: event.starts_at,
    capacity: Number(event.capacity),
    seatsLeft: Number(event.seats_left ?? event.capacity),
    feePaise: Number(event.fee_paise),
    feeRupees: Number(event.fee_paise) / 100,
  };
}

function slugify(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function makeTicketCode() {
  return `IGN-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

function safeEqualHex(expected, actual) {
  if (typeof actual !== "string" || !/^[a-f0-9]+$/i.test(actual)) return false;
  const expectedBuffer = Buffer.from(expected, "hex");
  const actualBuffer = Buffer.from(actual, "hex");
  return expectedBuffer.length === actualBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, actualBuffer);
}

function getRazorpay() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    const error = new Error("Online payments are not configured yet. Please contact the event team.");
    error.status = 503;
    throw error;
  }
  return { client: new Razorpay({ key_id: keyId, key_secret: keySecret }), keyId, keySecret };
}

async function confirmPayment(orderId, paymentId, amountPaise) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT p.id, p.status AS payment_status, p.razorpay_payment_id,
              p.amount_paise, r.id AS registration_id, r.user_id,
              r.status AS registration_status, r.ticket_code
       FROM payments p
       JOIN registrations r ON r.id = p.registration_id
       WHERE p.razorpay_order_id = $1
       FOR UPDATE OF p, r`,
      [orderId],
    );
    const payment = result.rows[0];
    if (!payment) {
      const error = new Error("Payment order was not found.");
      error.status = 404;
      throw error;
    }
    if (Number(payment.amount_paise) !== Number(amountPaise)) {
      const error = new Error("Payment amount does not match the order.");
      error.status = 400;
      throw error;
    }
    if (payment.payment_status === "paid") {
      if (payment.razorpay_payment_id !== paymentId) {
        const error = new Error("This order was already confirmed with a different payment.");
        error.status = 409;
        throw error;
      }
      await client.query("COMMIT");
      return { registrationId: Number(payment.registration_id), ticketCode: payment.ticket_code };
    }
    if (payment.payment_status !== "created") {
      const error = new Error("This payment order is no longer active.");
      error.status = 409;
      throw error;
    }

    await client.query(
      "UPDATE payments SET status = 'paid', razorpay_payment_id = $1 WHERE id = $2",
      [paymentId, payment.id],
    );
    const ticketCode = payment.ticket_code || makeTicketCode();
    await client.query(
      "UPDATE registrations SET status = 'confirmed', ticket_code = $1 WHERE id = $2",
      [ticketCode, payment.registration_id],
    );
    await client.query("COMMIT");
    return { registrationId: Number(payment.registration_id), ticketCode };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function handleRazorpayWebhook(req, res, next) {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.get("x-razorpay-signature");
    if (!secret) {
      return res.status(503).json({ error: "Payment webhook is not configured." });
    }
    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({ error: "Webhook request body must be JSON." });
    }
    const expected = crypto.createHmac("sha256", secret).update(req.body).digest("hex");
    if (!safeEqualHex(expected, signature)) {
      return res.status(400).json({ error: "Invalid webhook signature." });
    }

    const payload = JSON.parse(req.body.toString("utf8"));
    if (payload.event === "payment.captured") {
      const payment = payload.payload?.payment?.entity;
      if (!payment?.order_id || !payment?.id || !Number.isInteger(payment.amount)) {
        return res.status(400).json({ error: "Webhook payment data is incomplete." });
      }
      await confirmPayment(payment.order_id, payment.id, payment.amount);
    } else if (payload.event === "payment.failed") {
      const payment = payload.payload?.payment?.entity;
      if (payment?.order_id) {
        await pool.query(
          `UPDATE payments SET status = 'failed'
           WHERE razorpay_order_id = $1 AND status = 'created'`,
          [payment.order_id],
        );
      }
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    next(error);
  }
}

router.post("/auth/signup", authLimiter, asyncRoute(async (req, res) => {
  const input = parseInput(signupSchema, req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, role`,
      [input.name, input.email, passwordHash],
    );
    const user = publicUser(result.rows[0]);
    setSessionCookie(res, user);
    res.status(201).json({ user });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "An account with that email already exists." });
    }
    throw error;
  }
}));

router.post("/auth/login", authLimiter, asyncRoute(async (req, res) => {
  const input = parseInput(loginSchema, req.body);
  const result = await pool.query(
    "SELECT id, name, email, password_hash, role FROM users WHERE email = $1",
    [input.email],
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(input.password, user.password_hash))) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  const safeUser = publicUser(user);
  setSessionCookie(res, safeUser);
  res.json({ user: safeUser });
}));

router.post("/auth/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ success: true });
});

router.get("/auth/me", requireAuth, asyncRoute(async (req, res) => {
  const result = await pool.query(
    "SELECT id, name, email, role FROM users WHERE id = $1",
    [req.auth.userId],
  );
  if (!result.rows[0]) {
    clearSessionCookie(res);
    return res.status(401).json({ error: "Your account could not be found. Please sign in again." });
  }
  res.json({ user: publicUser(result.rows[0]) });
}));

router.get("/events", asyncRoute(async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(24, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 12));
  const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
  const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const values = [];
  const clauses = [];

  if (category && category !== "all") {
    values.push(category);
    clauses.push(`LOWER(e.category) = LOWER($${values.length})`);
  }
  if (search) {
    values.push(`%${search.replace(/[%_]/g, "\\$&")}%`);
    clauses.push(`(e.title ILIKE $${values.length} ESCAPE '\\' OR e.description ILIKE $${values.length} ESCAPE '\\')`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const count = await pool.query(`SELECT COUNT(*)::int AS total FROM events e ${where}`, values);
  const total = Number(count.rows[0].total);
  const rows = await pool.query(
    `${eventSelect}
     ${where}
     ORDER BY e.starts_at ASC
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, pageSize, (page - 1) * pageSize],
  );
  res.json({
    events: rows.rows.map(publicEvent),
    page,
    pageSize,
    total,
    hasMore: page * pageSize < total,
  });
}));

router.get("/events/:slug", asyncRoute(async (req, res) => {
  const result = await pool.query(`${eventSelect} WHERE e.slug = $1`, [req.params.slug]);
  if (!result.rows[0]) return res.status(404).json({ error: "That event could not be found." });
  res.json({ event: publicEvent(result.rows[0]) });
}));

router.post("/registrations", requireAuth, asyncRoute(async (req, res) => {
  const eventId = parseInput(z.coerce.number().int().positive(), req.body.eventId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const eventResult = await client.query(
      "SELECT id, fee_paise, capacity FROM events WHERE id = $1 FOR UPDATE",
      [eventId],
    );
    const event = eventResult.rows[0];
    if (!event) {
      const error = new Error("That event could not be found.");
      error.status = 404;
      throw error;
    }
    if (Number(event.fee_paise) > 0) {
      const error = new Error("This event requires payment. Use the payment button to register.");
      error.status = 400;
      throw error;
    }

    const existingResult = await client.query(
      "SELECT id, status, ticket_code FROM registrations WHERE user_id = $1 AND event_id = $2 FOR UPDATE",
      [req.auth.userId, eventId],
    );
    const existing = existingResult.rows[0];
    if (existing?.status === "confirmed") {
      const error = new Error("You're already registered for this event.");
      error.status = 409;
      throw error;
    }

    const capacityResult = await client.query(
      `SELECT COUNT(*)::int AS count
       FROM registrations
       WHERE event_id = $1 AND id <> COALESCE($2, 0)
         AND (
           status = 'confirmed'
           OR (status = 'pending' AND created_at > NOW() - INTERVAL '15 minutes')
         )`,
      [eventId, existing?.id ?? null],
    );
    if (Number(capacityResult.rows[0].count) >= Number(event.capacity)) {
      const error = new Error("This event is full. Check back in case a seat opens up.");
      error.status = 409;
      throw error;
    }

    const ticketCode = makeTicketCode();
    let registration;
    if (existing) {
      const updated = await client.query(
        `UPDATE registrations
         SET status = 'confirmed', ticket_code = $1, created_at = NOW()
         WHERE id = $2
         RETURNING id, status, ticket_code, created_at`,
        [ticketCode, existing.id],
      );
      registration = updated.rows[0];
    } else {
      const inserted = await client.query(
        `INSERT INTO registrations (user_id, event_id, status, ticket_code)
         VALUES ($1, $2, 'confirmed', $3)
         RETURNING id, status, ticket_code, created_at`,
        [req.auth.userId, eventId, ticketCode],
      );
      registration = inserted.rows[0];
    }
    await client.query("COMMIT");
    res.status(201).json({
      registration: {
        id: Number(registration.id),
        status: registration.status,
        ticketCode: registration.ticket_code,
        createdAt: registration.created_at,
      },
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

router.get("/registrations/mine", requireAuth, asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT r.id, r.status, r.ticket_code, r.created_at,
            e.id AS event_id, e.title, e.slug, e.category, e.venue,
            e.starts_at, e.fee_paise
     FROM registrations r
     JOIN events e ON e.id = r.event_id
     WHERE r.user_id = $1
     ORDER BY r.created_at DESC`,
    [req.auth.userId],
  );
  res.json({
    registrations: result.rows.map((row) => ({
      id: Number(row.id),
      status: row.status,
      ticketCode: row.ticket_code,
      createdAt: row.created_at,
      event: {
        id: Number(row.event_id),
        title: row.title,
        slug: row.slug,
        category: row.category,
        venue: row.venue,
        startsAt: row.starts_at,
        feePaise: Number(row.fee_paise),
      },
    })),
  });
}));

router.post("/payments/order", requireAuth, paymentLimiter, asyncRoute(async (req, res) => {
  const eventId = parseInput(z.coerce.number().int().positive(), req.body.eventId);
  const { client: razorpay, keyId } = getRazorpay();
  const client = await pool.connect();
  let registrationId;
  let amountPaise;
  let existingOrder;
  try {
    await client.query("BEGIN");
    const eventResult = await client.query(
      "SELECT id, fee_paise, capacity FROM events WHERE id = $1 FOR UPDATE",
      [eventId],
    );
    const event = eventResult.rows[0];
    if (!event) {
      const error = new Error("That event could not be found.");
      error.status = 404;
      throw error;
    }
    amountPaise = Number(event.fee_paise);
    if (amountPaise <= 0) {
      const error = new Error("This event is free. Use the free registration button.");
      error.status = 400;
      throw error;
    }

    const existingResult = await client.query(
      `SELECT id, status, created_at FROM registrations
       WHERE user_id = $1 AND event_id = $2 FOR UPDATE`,
      [req.auth.userId, eventId],
    );
    const existing = existingResult.rows[0];
    if (existing?.status === "confirmed") {
      const error = new Error("You're already registered for this event.");
      error.status = 409;
      throw error;
    }
    registrationId = existing?.id;

    if (existing?.status === "pending") {
      const reusable = await client.query(
        `SELECT razorpay_order_id, amount_paise
         FROM payments
         WHERE registration_id = $1 AND status = 'created'
           AND created_at > NOW() - INTERVAL '15 minutes'
         ORDER BY created_at DESC LIMIT 1`,
        [existing.id],
      );
      if (reusable.rows[0] && Number(reusable.rows[0].amount_paise) === amountPaise) {
        existingOrder = reusable.rows[0].razorpay_order_id;
        await client.query("COMMIT");
      }
    }

    if (!existingOrder) {
      const capacityResult = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM registrations
         WHERE event_id = $1 AND id <> COALESCE($2, 0)
           AND (
             status = 'confirmed'
             OR (status = 'pending' AND created_at > NOW() - INTERVAL '15 minutes')
           )`,
        [eventId, existing?.id ?? null],
      );
      if (Number(capacityResult.rows[0].count) >= Number(event.capacity)) {
        const error = new Error("This event is full. Check back in case a seat opens up.");
        error.status = 409;
        throw error;
      }

      if (existing) {
        await client.query(
          `UPDATE payments SET status = 'failed'
           WHERE registration_id = $1 AND status = 'created'`,
          [existing.id],
        );
        await client.query(
          `UPDATE registrations SET status = 'pending', ticket_code = NULL, created_at = NOW()
           WHERE id = $1`,
          [existing.id],
        );
      } else {
        const inserted = await client.query(
          `INSERT INTO registrations (user_id, event_id, status)
           VALUES ($1, $2, 'pending') RETURNING id`,
          [req.auth.userId, eventId],
        );
        registrationId = inserted.rows[0].id;
      }
      await client.query("COMMIT");
    }
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  if (existingOrder) {
    return res.json({ orderId: existingOrder, keyId, amountPaise, currency: "INR" });
  }

  try {
    const order = await razorpay.orders.create({
      amount: amountPaise,
      currency: "INR",
      receipt: `ignitia-${registrationId}-${Date.now()}`.slice(0, 40),
      notes: { registrationId: String(registrationId), userId: String(req.auth.userId) },
    });
    await pool.query(
      `INSERT INTO payments (registration_id, razorpay_order_id, amount_paise, status)
       VALUES ($1, $2, $3, 'created')`,
      [registrationId, order.id, amountPaise],
    );
    res.status(201).json({
      orderId: order.id,
      keyId,
      amountPaise,
      currency: "INR",
    });
  } catch (error) {
    await pool.query(
      `UPDATE registrations SET status = 'cancelled'
       WHERE id = $1 AND status = 'pending'
         AND NOT EXISTS (
           SELECT 1 FROM payments WHERE registration_id = $1 AND status = 'created'
         )`,
      [registrationId],
    );
    throw error;
  }
}));

router.post("/payments/verify", requireAuth, paymentLimiter, asyncRoute(async (req, res) => {
  const input = parseInput(z.object({
    orderId: z.string().min(1).max(100),
    paymentId: z.string().min(1).max(100),
    signature: z.string().min(1).max(256),
  }), req.body);
  const { keySecret } = getRazorpay();
  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${input.orderId}|${input.paymentId}`)
    .digest("hex");
  if (!safeEqualHex(expected, input.signature)) {
    return res.status(400).json({ error: "Payment could not be verified. Please contact the event team." });
  }

  const paymentResult = await pool.query(
    `SELECT p.razorpay_order_id, p.amount_paise
     FROM payments p
     JOIN registrations r ON r.id = p.registration_id
     WHERE p.razorpay_order_id = $1 AND r.user_id = $2`,
    [input.orderId, req.auth.userId],
  );
  if (!paymentResult.rows[0]) {
    return res.status(404).json({ error: "Payment order was not found for your account." });
  }
  const confirmation = await confirmPayment(
    input.orderId,
    input.paymentId,
    paymentResult.rows[0].amount_paise,
  );
  res.json({ registrationId: confirmation.registrationId, ticketCode: confirmation.ticketCode });
}));

router.get("/admin/events", requireAuth, requireAdmin, asyncRoute(async (_req, res) => {
  const result = await pool.query(`${eventSelect} ORDER BY e.starts_at ASC`);
  res.json({ events: result.rows.map(publicEvent) });
}));

router.post("/admin/events", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const input = parseInput(eventSchema, req.body);
  const slug = slugify(input.title);
  if (!slug) {
    return res.status(400).json({ error: "Please use a title containing letters or numbers." });
  }
  const result = await pool.query(
    `INSERT INTO events
      (title, slug, category, description, venue, starts_at, capacity, fee_paise)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, title, slug, category, description, venue, starts_at,
               capacity, fee_paise, created_at, capacity AS seats_left`,
    [
      input.title, slug, input.category, input.description, input.venue,
      input.startsAt, input.capacity, Math.round(input.feeRupees * 100),
    ],
  );
  res.status(201).json({ event: publicEvent(result.rows[0]) });
}));

router.put("/admin/events/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const id = parseInput(z.coerce.number().int().positive(), req.params.id);
  const input = parseInput(eventSchema, req.body);
  const slug = slugify(input.title);
  if (!slug) {
    return res.status(400).json({ error: "Please use a title containing letters or numbers." });
  }
  const result = await pool.query(
    `UPDATE events
     SET title = $1, slug = $2, category = $3, description = $4, venue = $5,
         starts_at = $6, capacity = $7, fee_paise = $8
     WHERE id = $9
     RETURNING id, title, slug, category, description, venue, starts_at,
               capacity, fee_paise, created_at, capacity AS seats_left`,
    [
      input.title, slug, input.category, input.description, input.venue,
      input.startsAt, input.capacity, Math.round(input.feeRupees * 100), id,
    ],
  );
  if (!result.rows[0]) return res.status(404).json({ error: "That event could not be found." });
  res.json({ event: publicEvent(result.rows[0]) });
}));

async function getEventRegistrations(eventId) {
  return pool.query(
    `SELECT r.id, r.status, r.ticket_code, r.created_at,
            u.name, u.email, e.title AS event_title
     FROM registrations r
     JOIN users u ON u.id = r.user_id
     JOIN events e ON e.id = r.event_id
     WHERE r.event_id = $1
     ORDER BY r.created_at DESC`,
    [eventId],
  );
}

router.get("/admin/events/:id/registrations.csv", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const eventId = parseInput(z.coerce.number().int().positive(), req.params.id);
  const eventResult = await pool.query("SELECT title FROM events WHERE id = $1", [eventId]);
  if (!eventResult.rows[0]) return res.status(404).json({ error: "That event could not be found." });
  const result = await getEventRegistrations(eventId);
  const cell = (value) => {
    let text = String(value ?? "");
    if (/^[\s=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = [
    ["Name", "Email", "Event", "Status", "Ticket code", "Registered at"],
    ...result.rows.map((row) => [
      row.name, row.email, row.event_title, row.status, row.ticket_code, row.created_at.toISOString(),
    ]),
  ];
  const csv = `\uFEFF${lines.map((line) => line.map(cell).join(",")).join("\r\n")}`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="ignitia-event-${eventId}-registrations.csv"`);
  res.send(csv);
}));

router.get("/admin/events/:id/registrations", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const eventId = parseInput(z.coerce.number().int().positive(), req.params.id);
  const eventResult = await pool.query("SELECT id, title FROM events WHERE id = $1", [eventId]);
  if (!eventResult.rows[0]) return res.status(404).json({ error: "That event could not be found." });
  const result = await getEventRegistrations(eventId);
  res.json({
    event: { id: Number(eventResult.rows[0].id), title: eventResult.rows[0].title },
    registrations: result.rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      email: row.email,
      status: row.status,
      ticketCode: row.ticket_code,
      createdAt: row.created_at,
    })),
  });
}));

export default router;
