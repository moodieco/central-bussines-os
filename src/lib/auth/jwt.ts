export const SESSION_COOKIE_NAME = "cbos_session";
const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionPayload {
  sub: string;
  email: string | null;
  role?: string;
  exp: number;
}

function getSecretSource(): string {
  const secret =
    process.env.AUTH_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.DATABASE_URL;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Missing AUTH_SECRET or DATABASE_URL environment variable");
    }
    return "cbos-dev-local-fallback-secret-change-in-production";
  }
  return `cbos-hmac-v1:${secret}`;
}

async function importHmacKey(): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const raw = await globalThis.crypto.subtle.digest(
    "SHA-256",
    enc.encode(getSecretSource())
  );
  return globalThis.crypto.subtle.importKey(
    "raw",
    raw,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function signSessionToken(
  input: Omit<SessionPayload, "exp">,
  ttlSeconds = DEFAULT_TTL_SECONDS
): Promise<string> {
  const payload: SessionPayload = {
    ...input,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const headerB64 = toBase64Url(
    new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  );
  const payloadB64 = toBase64Url(
    new TextEncoder().encode(JSON.stringify(payload))
  );
  const data = `${headerB64}.${payloadB64}`;
  const key = await importHmacKey();
  const sigBuf = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(data)
  );
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${data}.${sigB64}`;
}

export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionPayload | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const key = await importHmacKey();
    const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const sigBytes = fromBase64Url(sigB64);
    const sigCopy = new Uint8Array(sigBytes.length);
    sigCopy.set(sigBytes);
    const ok = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      sigCopy.buffer,
      data
    );
    if (!ok) return null;

    const json = new TextDecoder().decode(fromBase64Url(payloadB64));
    const parsed = JSON.parse(json) as SessionPayload;
    if (!parsed?.sub || !parsed?.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}
