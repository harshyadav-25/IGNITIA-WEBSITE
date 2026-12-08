import "dotenv/config";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./db.js";

export async function migrate() {
  const migration = await readFile(
    new URL("./db/migrations/001_init.sql", import.meta.url),
    "utf8",
  );
  await pool.query(migration);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await migrate();
    console.log("Database migration completed.");
  } catch (error) {
    console.error("Database migration failed:", error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
