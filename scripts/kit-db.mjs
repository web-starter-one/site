import pg from "pg";

export function databaseUrl() {
  if (process.env.POSTGRES_URL_NON_POOLING) return process.env.POSTGRES_URL_NON_POOLING;
  if (process.env.POSTGRES_URL) return process.env.POSTGRES_URL;
  return null;
}

function withoutSslmode(address) {
  try {
    const url = new URL(address);
    url.searchParams.delete("sslmode");
    return url.toString();
  } catch {
    return address.replace(/([?&])sslmode=[^&]*/gi, "").replace(/\?&/, "?").replace(/[?&]$/, "");
  }
}

function hostOf(address) {
  try {
    return new URL(address).hostname;
  } catch {
    const match = /@([^/:?]+)/.exec(address);
    return match ? match[1] : "";
  }
}

export async function connect() {
  const raw = databaseUrl();
  if (raw == null) return null;
  const connectionString = withoutSslmode(raw);
  const host = hostOf(connectionString);
  const local = host === "localhost" || host === "127.0.0.1";
  // rejectUnauthorized: false because the address Vercel delivers failed in
  // the install test with SELF_SIGNED_CERT_IN_CHAIN. The connection is still
  // encrypted. Checking Supabase's certificate is a later task.
  const client = new pg.Client({
    connectionString,
    ssl: local ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
  });
  await client.connect();
  return client;
}
