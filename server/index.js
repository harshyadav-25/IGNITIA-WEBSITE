import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import compression from "compression";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { handleRazorpayWebhook } from "./routes.js";
import { pool } from "./db.js";
import router from "./routes.js";
import { migrate } from "./migrate.js";

const app = express();
const port = Number(process.env.PORT || 3000);
const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const clientDirectory = path.resolve(serverDirectory, "../client/dist");

function validateEnvironment() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required. Copy .env.example to .env and configure it.");
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be set to at least 32 characters.");
  }
  if (Boolean(process.env.ADMIN_EMAIL) !== Boolean(process.env.ADMIN_PASSWORD)) {
    throw new Error("Set both ADMIN_EMAIL and ADMIN_PASSWORD to seed the admin account.");
  }
  if (process.env.ADMIN_EMAIL && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.ADMIN_EMAIL)) {
    throw new Error("ADMIN_EMAIL must be a valid email address.");
  }
  if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 12) {
    throw new Error("ADMIN_PASSWORD must be at least 12 characters.");
  }
}

async function seedAdmin() {
  if (!process.env.ADMIN_EMAIL) return;
  const email = process.env.ADMIN_EMAIL.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ('Ignitia Admin', $1, $2, 'admin')
     ON CONFLICT (email) DO UPDATE
     SET role = 'admin', password_hash = EXCLUDED.password_hash`,
    [email, passwordHash],
  );
}

validateEnvironment();

app.disable("x-powered-by");
app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
app.use(helmet({
  crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "script-src": ["'self'", "https://*.razorpay.com"],
      "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
      "frame-src": ["'self'", "https://*.razorpay.com"],
      "connect-src": ["'self'", "https://*.razorpay.com"],
      "img-src": ["'self'", "data:", "https://*.razorpay.com"],
    },
  },
}));
app.use(compression());
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json", limit: "50kb" }),
  handleRazorpayWebhook,
);
app.use(express.json({ limit: "50kb" }));
app.use(cookieParser());

app.get("/health", async (_req, res, next) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (error) {
    next(error);
  }
});

app.use("/api", router);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});

app.use(express.static(clientDirectory, {
  setHeaders(res, filePath) {
    if (filePath.includes(`${path.sep}assets${path.sep}`)) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    }
  },
}));

app.get("*", (_req, res, next) => {
  res.sendFile(path.join(clientDirectory, "index.html"), (error) => {
    if (error) next(error);
  });
});

app.use((error, _req, res, _next) => {
  if (error.code === "23505") {
    return res.status(409).json({ error: "That record already exists. Check the title or email and try again." });
  }
  console.error("Request failed:", error);
  const status = Number.isInteger(error.status) ? error.status : 500;
  res.status(status).json({
    error: status >= 500 ? "Something went wrong. Please try again shortly." : error.message,
    ...(error.details ? { details: error.details } : {}),
  });
});

try {
  await migrate();
  await seedAdmin();
  app.listen(port, "0.0.0.0", () => {
    console.log(`Ignitia app listening on port ${port}.`);
  });
} catch (error) {
  console.error("Ignitia startup failed:", error);
  process.exitCode = 1;
  await pool.end();
}

function shutdown() {
  pool.end().then(() => process.exit(0)).catch((error) => {
    console.error("Database shutdown failed:", error);
    process.exit(1);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
