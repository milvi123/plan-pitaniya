const encoder = new TextEncoder();
const cookieName = "__Host-meal-session";
const sessionAge = 14 * 24 * 60 * 60;
const attemptAge = 15 * 60 * 1000;

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function randomHex(bytes) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function hashToken(token) {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}

async function hashPassword(password, salt, secret) {
  if (!secret || secret.length < 32) throw new Error("Missing session configuration");
  const pepper = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const input = await crypto.subtle.sign("HMAC", pepper, encoder.encode(password));
  const key = await crypto.subtle.importKey("raw", input, "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({
    name: "PBKDF2", salt: encoder.encode(salt), iterations: 100000, hash: "SHA-256",
  }, key, 256));
}

function sameHash(left, right) {
  let different = left.length ^ right.length;
  for (let i = 0; i < left.length; i++) different |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return different === 0;
}

function tokenFrom(request) {
  return (request.headers.get("Cookie") ?? "").match(/(?:^|;\s*)__Host-meal-session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

function sessionCookie(value, maxAge) {
  return cookieName + "=" + value + "; Path=/; Max-Age=" + maxAge + "; HttpOnly; Secure; SameSite=Lax";
}

async function signedInAccount(request, db) {
  const token = tokenFrom(request);
  if (!token) return null;
  return db.prepare(
    "SELECT accounts.id, accounts.email FROM accounts JOIN sessions ON sessions.account_id = accounts.id " +
    "WHERE sessions.token = ? AND sessions.expires > ?",
  ).bind(await hashToken(token), Date.now()).first();
}

async function attemptAllowed(db, bucket, ceiling, now) {
  const result = await db.prepare(
    "INSERT INTO auth_attempts (bucket, expires, count) VALUES (?, ?, 1) " +
    "ON CONFLICT(bucket) DO UPDATE SET " +
    "count = CASE WHEN auth_attempts.expires <= ? THEN 1 ELSE MIN(auth_attempts.count + 1, ?) END, " +
    "expires = CASE WHEN auth_attempts.expires <= ? THEN excluded.expires ELSE auth_attempts.expires END RETURNING count",
  ).bind(await hashToken(bucket), now + attemptAge, now, ceiling + 1, now).first();
  return result.count <= ceiling;
}

async function submitAuth(request, fields, env, register) {
  const email = (fields.get("email") ?? "").trim().toLowerCase();
  const password = fields.get("password") ?? "";
  const fail = (message, status = 400) => authPage(register, email.slice(0, 254), message, status);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Проверьте адрес электронной почты.");
  if (password.length < (register ? 8 : 1) || password.length > 128) {
    return fail(register ? "Введите пароль длиной от 8 до 128 символов." : "Проверьте почту и пароль.");
  }
  const db = env.DB;
  const now = Date.now();
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  if (!await attemptAllowed(db, "ip:" + ip, 35, now) || !await attemptAllowed(db, "mail:" + email, 10, now)) {
    return fail("Слишком много попыток. Попробуйте через 15 минут.", 429);
  }
  const stored = await db.prepare("SELECT id, salt, hash FROM accounts WHERE email = ?").bind(email).first();
  if (register && stored) return fail("Аккаунт с такой почтой уже существует. Войдите в него.", 409);

  const salt = register ? randomHex(16) : stored?.salt ?? "0".repeat(32);
  const hash = await hashPassword(password, salt, env.MEAL_AUTH_SECRET);
  if (!register && (!sameHash(hash, stored?.hash ?? "0".repeat(64)) || !stored)) {
    return fail("Проверьте почту и пароль.", 401);
  }

  const id = stored?.id ?? crypto.randomUUID();
  const token = randomHex(32);
  const statements = [
    db.prepare("INSERT INTO sessions (token, account_id, expires) VALUES (?, ?, ?)")
      .bind(await hashToken(token), id, now + sessionAge * 1000),
    db.prepare("DELETE FROM sessions WHERE expires <= ?").bind(now),
    db.prepare("DELETE FROM auth_attempts WHERE bucket IN (SELECT bucket FROM auth_attempts WHERE expires <= ? LIMIT 100)").bind(now),
  ];
  if (register) {
    statements.unshift(db.prepare("INSERT INTO accounts (id, email, salt, hash) VALUES (?, ?, ?, ?)").bind(id, email, salt, hash));
  }
  try {
    await db.batch(statements);
  } catch (error) {
    if (register && String(error.message).includes("UNIQUE constraint failed")) return fail("Аккаунт с такой почтой уже существует.", 409);
    throw error;
  }
  return redirect(register ? "/catalog" : "/menu", sessionCookie(token, sessionAge));
}

async function submitLogout(request, db) {
  const token = tokenFrom(request);
  if (token) await db.prepare("DELETE FROM sessions WHERE token = ?").bind(await hashToken(token)).run();
  return redirect("/", sessionCookie("", 0));
}
