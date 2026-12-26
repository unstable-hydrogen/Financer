// A small stand-in for the Supabase HTTP API, for browser tests only.
// Data lives in an in-memory Postgres running the real migrations, so calculations and
// Row Level Security are real. Auth, storage and the REST layer are simplified imitations.
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { as, asAuthService, createTestDb, deleteUser } from "../helpers/db.ts";

const PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 3199);
const PASSWORD = process.env.FAKE_SUPABASE_PASSWORD ?? "correct horse 1";
const db = await createTestDb();
const users = new Map(); // email -> { id, email, password }
const files = new Map(); // storage path -> { type, bytes }
const outages = new Set(); // emails whose requests fail, as if the service were down
const pushed = []; // push messages, sent here by no-internet.mjs
const sessions = new Map(); // session id -> email
const renewed = new Map(); // email -> how often a session was renewed
const used = new Set(); // emailed links work once

const idFor = (email) => {
  const h = createHash("sha256").update(email).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
async function getUser(email) {
  if (!users.has(email)) {
    const user = { id: idFor(email), email, password: PASSWORD };
    users.set(email, user);
    await asAuthService(db, (tx) =>
      tx.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [user.id, email, { display_name: "Asha" }]));
  }
  return users.get(email);
}
const publicUser = (u) => ({
  id: u.id, aud: "authenticated", role: "authenticated", email: u.email,
  app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z",
});
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const session = (u, id = randomUUID()) => {
  sessions.set(id, u.email);
  // Real sessions last an hour. These are close enough to their end to be renewed on every request.
  const seconds = u.email.startsWith("short-") ? 30 : 3600;
  const exp = Math.floor(Date.now() / 1000) + seconds;
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, email: u.email, session_id: id, role: "authenticated", aud: "authenticated", exp })}.${b64("sig")}`;
  return { access_token: token, token_type: "bearer", expires_in: seconds, expires_at: exp, refresh_token: id, user: publicUser(u) };
};
const claims = (req) => {
  try {
    return JSON.parse(Buffer.from(req.headers.authorization.split(".")[1], "base64url").toString());
  } catch {
    return {};
  }
};
const fromToken = (req) => users.get(claims(req).email);
/** The user an emailed link belongs to, the first time it is used. */
const fromLink = (value, prefix) => {
  if (!value?.startsWith(prefix) || used.has(value)) return undefined;
  used.add(value);
  return getUser(Buffer.from(value.slice(prefix.length), "base64url").toString());
};
const REFUSED = { status: 403, body: { error_code: "otp_expired", message: "Email link is invalid or has expired" } };

const name = (v) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(v)) throw new Error(`Unsupported name: ${v}`);
  return v;
};

/** Runs as the signed-in user, as nobody, or with the secret key's rights. */
const actAs = (user, admin, run) => (admin
  ? db.transaction(async (tx) => { await tx.exec("set local role service_role"); return run(tx); })
  : as(db, user?.id ?? null, run));

async function callFunction(user, admin, fn, args) {
  const { rows } = await db.query(
    `select proretset as many, prorettype::regtype::text as type, proargnames as names,
            array(select t::regtype::text from unnest(proargtypes) t) as types
     from pg_proc where pronamespace = 'public'::regnamespace and proname = $1`, [fn]);
  if (!rows[0]) return { status: 404, body: { code: "PGRST202", message: "No such function" } };
  const { many, type, names, types } = rows[0];
  const keys = Object.keys(args);
  const list = keys.map((k, i) => `${name(k)} => $${i + 1}::text::${types[names.indexOf(k)]}`).join(", ");
  const values = keys.map((k) => (args[k] === null ? null : typeof args[k] === "object" ? JSON.stringify(args[k]) : String(args[k])));
  const call = `public.${name(fn)}(${list})`;
  const sql = type === "void" ? `select ${call}`
    : many ? `select coalesce(json_agg(t), '[]') as j from ${call} t` : `select to_json(${call}) as j`;
  const result = await actAs(user, admin, (tx) => tx.query(sql, values));
  return type === "void" ? { status: 204 } : { status: 200, body: result.rows[0].j };
}

async function accessTable(user, admin, method, table, params, body) {
  const values = [];
  const bind = (v) => `$${values.push(v)}`;
  // Built after any SET values so parameter numbers stay in order.
  const filter = () => {
    const where = [];
    for (const [key, value] of params) {
      if (["select", "order", "limit", "columns"].includes(key)) continue;
      if (value === "not.is.null") where.push(`${name(key)} is not null`);
      else if (value === "is.null") where.push(`${name(key)} is null`);
      else if (value.startsWith("eq.")) where.push(`${name(key)}::text = ${bind(value.slice(3))}`);
      else if (value.startsWith("in.(")) where.push(`${name(key)}::text = any(${bind(value.slice(4, -1).split(","))})`);
      else throw new Error(`Unsupported filter: ${key}=${value}`);
    }
    return where.length ? ` where ${where.join(" and ")}` : "";
  };
  const columns = params.get("select")?.split(",").map((c) => {
    const [column, cast] = c.trim().split("::");
    return cast ? `${name(column)}::${name(cast)}` : name(column);
  });
  const rows = (from) => `select coalesce(json_agg(t), '[]') as j from ${from} t`;
  let sql;
  if (method === "GET") {
    const order = params.get("order")?.split(",").map((o) => o.split(".")).map(([c, d]) => `${name(c)} ${d === "desc" ? "desc" : "asc"}`);
    sql = rows(`(select ${columns} from public.${name(table)}${filter()}${order ? ` order by ${order}` : ""})`);
  } else if (method === "POST") {
    const keys = Object.keys(body);
    sql = `insert into public.${name(table)} (${keys.map(name)}) values (${keys.map((k) => bind(body[k]))})`;
  } else if (method === "PATCH") {
    const set = Object.keys(body).map((k) => `${name(k)} = ${bind(body[k])}`);
    sql = `update public.${name(table)} set ${set}${filter()}`;
    if (columns) sql = `with changed as (${sql} returning ${columns}) ${rows("changed")}`;
  } else {
    sql = `delete from public.${name(table)}${filter()}`;
  }
  const result = await actAs(user, admin, (tx) => tx.query(sql, values));
  return columns ? { status: 200, body: result.rows[0].j } : { status: method === "POST" ? 201 : 204 };
}

async function storage(req, user, admin, path, bytes, body) {
  const run = (fn) => (admin ? db.transaction(fn) : as(db, user?.id ?? null, fn));
  if (path === "object/list/loan-documents") {
    const { rows } = await run((tx) => tx.query("select name from storage.objects where name like $1", [`${body.prefix}/%`]));
    const entries = new Map();
    for (const { name: file } of rows) {
      const [head, ...rest] = file.slice(body.prefix.length + 1).split("/");
      entries.set(head, rest.length ? null : file);
    }
    return { status: 200, body: [...entries].map(([n, id]) => ({ name: n, id })) };
  }
  if (path === "object/loan-documents" && req.method === "DELETE") {
    const { rows } = await run((tx) => tx.query("delete from storage.objects where name = any($1) returning name", [body.prefixes]));
    rows.forEach((r) => files.delete(r.name));
    return { status: 200, body: rows };
  }
  const sign = path.match(/^object\/sign\/loan-documents\/(.+)$/);
  if (sign && req.method === "POST") {
    const { rows } = await run((tx) => tx.query("select 1 from storage.objects where name = $1", [sign[1]]));
    return rows.length
      ? { status: 200, body: { signedURL: `/object/sign/loan-documents/${sign[1]}?token=t` } }
      : { status: 400, body: { message: "Object not found" } };
  }
  const upload = path.match(/^object\/loan-documents\/(.+)$/);
  if (upload && req.method === "POST") {
    try {
      await run((tx) => tx.query("insert into storage.objects (bucket_id, name) values ('loan-documents', $1)", [upload[1]]));
    } catch (error) {
      if (error.code !== "23505") throw error;
      return { status: 400, body: { statusCode: "409", error: "Duplicate", message: "The resource already exists" } };
    }
    files.set(upload[1], { type: req.headers["content-type"], bytes });
    return { status: 200, body: { Key: `loan-documents/${upload[1]}`, Id: "id" } };
  }
  return null;
}

async function handle(req, bytes) {
  const { pathname, searchParams } = new URL(req.url, "http://fake");
  const json = req.headers["content-type"]?.includes("application/json") && bytes.length;
  const body = json ? JSON.parse(bytes.toString()) : {};
  const route = `${req.method} ${pathname}`;
  const admin = req.headers.authorization === "Bearer stub-secret" || req.headers.apikey === "stub-secret";

  if (route === "GET /health") return { status: 200, body: {} };
  if (route === "POST /test/outage") {
    outages[body.on ? "add" : "delete"](body.email);
    return { status: 200, body: {} };
  }
  if (pathname === "/test/push") {
    const to = searchParams.get("to");
    if (req.method === "GET") return { status: 200, body: pushed.filter((p) => p.to === to) };
    pushed.push({ to, headers: req.headers, body: bytes.toString("base64") });
    return { status: to.includes("leaving-") ? 410 : 201, body: {} };
  }
  if (outages.has(fromToken(req)?.email ?? body.email)) return { status: 503, body: { message: "Service unavailable" } };
  if (route === "GET /auth/v1/.well-known/jwks.json") return { status: 200, body: { keys: [] } };
  if (route === "POST /auth/v1/signup") return { status: 200, body: publicUser({ id: idFor(body.email), email: body.email }) };
  if (route === "POST /auth/v1/recover") return { status: 200, body: {} };
  if (route === "POST /auth/v1/logout") {
    const { email, session_id } = claims(req);
    const scope = searchParams.get("scope");
    for (const [id, owner] of sessions) {
      if (owner === email && (scope === "others" ? id !== session_id : scope === "local" ? id === session_id : true)) sessions.delete(id);
    }
    return { status: 204 };
  }
  if (route === "POST /auth/v1/verify") {
    const user = await fromLink(body.token_hash, "link-");
    return user ? { status: 200, body: session(user) } : REFUSED;
  }
  if (route === "POST /auth/v1/token" && searchParams.get("grant_type") === "pkce") {
    const user = body.code_verifier && (await fromLink(body.auth_code, "code-"));
    return user ? { status: 200, body: session(user) } : REFUSED;
  }
  if (route === "POST /auth/v1/token" && searchParams.get("grant_type") === "refresh_token") {
    const email = sessions.get(body.refresh_token);
    if (!email) return { status: 400, body: { error_code: "refresh_token_not_found", message: "Invalid Refresh Token" } };
    renewed.set(email, (renewed.get(email) ?? 0) + 1);
    return { status: 200, body: session(users.get(email), body.refresh_token) };
  }
  if (route === "GET /test/renewals") return { status: 200, body: renewed.get(searchParams.get("email")) ?? 0 };
  if (route === "POST /auth/v1/token" && searchParams.get("grant_type") === "password") {
    const user = await getUser(body.email);
    return user.password === body.password
      ? { status: 200, body: session(user) }
      : { status: 400, body: { error_code: "invalid_credentials", message: "Invalid login credentials" } };
  }
  const user = fromToken(req);
  if (pathname === "/auth/v1/user") {
    if (!user) return { status: 403, body: { error_code: "user_not_found", message: "User not found" } };
    if (!sessions.has(claims(req).session_id)) return { status: 403, body: { error_code: "session_not_found", message: "Session not found" } };
    if (req.method === "PUT" && body.password) user.password = body.password;
    return { status: 200, body: publicUser(user) };
  }
  if (pathname.startsWith("/auth/v1/admin/users/")) {
    if (!admin) return { status: 401, body: {} };
    const target = [...users.values()].find((u) => pathname.endsWith(u.id));
    if (!target) return { status: 404, body: { error_code: "user_not_found", message: "User not found" } };
    if (req.method === "DELETE") {
      await deleteUser(db, target.id);
      users.delete(target.email);
    }
    return { status: 200, body: publicUser(target) };
  }
  if (pathname.startsWith("/rest/v1/rpc/")) return callFunction(user, admin, pathname.slice(13), body);
  if (pathname.startsWith("/rest/v1/")) return accessTable(user, admin, req.method, pathname.slice(9), searchParams, body);
  if (pathname.startsWith("/storage/v1/")) {
    const path = decodeURIComponent(pathname.slice(12));
    const signed = path.match(/^object\/sign\/loan-documents\/(.+)$/);
    if (signed && req.method === "GET") return { status: 200, file: files.get(signed[1]), download: searchParams.get("download") };
    return storage(req, user, admin, path, bytes, body);
  }
  return null;
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  let result;
  try {
    result = await handle(req, Buffer.concat(chunks));
  } catch (error) {
    // Database errors look like PostgREST's.
    result = { status: 400, body: { code: error.code ?? "FAKE", message: error.message, details: null, hint: null } };
    if (error.code !== "P0001") console.error("Fake Supabase error:", req.method, req.url, error.message);
  }
  if (!result) {
    console.error("Not implemented by fake Supabase:", req.method, req.url);
    result = { status: 501, body: { message: "not implemented" } };
  }
  if (result.file) {
    res.writeHead(200, { "content-type": result.file.type, "content-disposition": `attachment; filename="${result.download}"` });
    return res.end(result.file.bytes);
  }
  res.writeHead(result.status, { "content-type": "application/json" });
  res.end(result.body === undefined ? undefined : JSON.stringify(result.body));
}).listen(PORT, "127.0.0.1");
