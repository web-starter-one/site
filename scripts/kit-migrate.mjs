import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./kit-db.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(root, "supabase", "migrations");

function redact(text) {
  let out = String(text ?? "");
  for (const name of [
    "POSTGRES_URL_NON_POOLING",
    "POSTGRES_URL",
    "POSTGRES_PASSWORD",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "SUPABASE_SERVICE_ROLE_KEY",
  ]) {
    const value = process.env[name];
    if (typeof value === "string" && value.length > 0) {
      out = out.split(value).join("");
    }
  }
  out = out.replace(/postgres(?:ql)?:\/\/\S+/gi, "");
  out = out.replace(/whsec_\S+/g, "");
  return out;
}

function failMessage(err) {
  const code = err?.code ?? err?.status ?? "";
  const message = redact(err?.message ?? err ?? "").slice(0, 300);
  return `${code} ${message}`.trim();
}

async function main() {
  let client;
  try {
    client = await connect();
  } catch (err) {
    console.log(`kit-migrate: FAILED connect: ${failMessage(err)}`);
    process.exit(1);
  }
  if (client == null) {
    console.log("kit-migrate: no database setting, skipped");
    process.exit(0);
  }

  try {
    await client.query("select pg_advisory_lock(727001)");
    await client.query(
      "create table if not exists public.kit_migrations (name text primary key, applied_at timestamptz not null default now()); alter table public.kit_migrations enable row level security;",
    );

    const files = readdirSync(migrationsDir)
      .filter((name) => /^\d{4}_.+\.sql$/.test(name))
      .sort();

    const existing = await client.query("select name from public.kit_migrations");
    const applied = new Set(existing.rows.map((row) => row.name));

    let n = 0;
    let m = 0;
    for (const name of files) {
      if (applied.has(name)) {
        m += 1;
        continue;
      }
      const sql = readFileSync(path.join(migrationsDir, name), "utf8");
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query("insert into public.kit_migrations (name) values ($1)", [name]);
        await client.query("commit");
        n += 1;
      } catch (err) {
        try {
          await client.query("rollback");
        } catch {
          // rollback failure is secondary to the migration error
        }
        console.log(`kit-migrate: FAILED ${name}: ${failMessage(err)}`);
        await client.end().catch(() => {});
        process.exit(1);
      }
    }

    console.log(`kit-migrate: applied ${n}, already there ${m}`);
    await client.end().catch(() => {});
    process.exit(0);
  } catch (err) {
    console.log(`kit-migrate: FAILED migrations: ${failMessage(err)}`);
    await client.end().catch(() => {});
    process.exit(1);
  }
}

main();
