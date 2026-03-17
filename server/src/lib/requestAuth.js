"use strict";

const prisma = require("./prisma");
const { handleAuthDatabaseError } = require("./authDb");

let joseModulePromise = null;
const jwksCache = new Map();

function getSupabaseIssuer() {
  const supabaseUrl = process.env.SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error("Supabase auth config missing. Set SUPABASE_URL.");
  }

  return `${supabaseUrl}/auth/v1`;
}

async function getJose() {
  if (!joseModulePromise) {
    joseModulePromise = import("jose");
  }
  return joseModulePromise;
}

async function getSupabaseJwks() {
  const issuer = getSupabaseIssuer();
  if (!jwksCache.has(issuer)) {
    const { createRemoteJWKSet } = await getJose();
    jwksCache.set(issuer, createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)));
  }
  return jwksCache.get(issuer);
}

function decodeJwtHeader(token) {
  if (!token || typeof token !== "string") {
    return null;
  }

  const [encodedHeader] = token.split(".");
  if (!encodedHeader) {
    return null;
  }

  try {
    const normalized = encodedHeader.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

async function verifySupabaseAccessTokenViaAuthServer(token) {
  if (!token) {
    return null;
  }

  const issuer = getSupabaseIssuer();
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!anonKey) {
    return null;
  }

  try {
    const response = await fetch(`${issuer}/user`, {
      method: "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      return null;
    }

    const user = await response.json();
    if (!user?.id) {
      return null;
    }

    return {
      sub: user.id,
      email: user.email || null,
      role: user.role || "authenticated",
      aud: "authenticated",
      iss: issuer,
    };
  } catch {
    return null;
  }
}

async function verifySupabaseAccessToken(token) {
  if (!token) {
    return null;
  }

  const issuer = getSupabaseIssuer();
  const jwks = await getSupabaseJwks();
  const { jwtVerify } = await getJose();
  const configuredAudience =
    typeof process.env.SUPABASE_JWT_AUDIENCE === "string" &&
    process.env.SUPABASE_JWT_AUDIENCE.trim()
      ? process.env.SUPABASE_JWT_AUDIENCE.trim()
      : "authenticated";
  const jwtHeader = decodeJwtHeader(token);

  // Supabase recommends server-side validation via /auth/v1/user for
  // projects still using symmetric signing keys such as HS256.
  if (jwtHeader?.alg && String(jwtHeader.alg).toUpperCase().startsWith("HS")) {
    return verifySupabaseAccessTokenViaAuthServer(token);
  }

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience: configuredAudience,
    });
    return payload;
  } catch (error) {
    const message = String(error?.message || "");
    if (configuredAudience && message.toLowerCase().includes("audience")) {
      try {
        const { payload } = await jwtVerify(token, jwks, { issuer });
        return payload;
      } catch {
        return verifySupabaseAccessTokenViaAuthServer(token);
      }
    }
    return verifySupabaseAccessTokenViaAuthServer(token);
  }
}

function createAuthMiddleware(label = "API") {
  return async function authMiddleware(req, res, next) {
    const token = req.headers.authorization?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({ error: "No token provided" });
    }

    let payload = null;
    try {
      payload = await verifySupabaseAccessToken(token);
    } catch (error) {
      console.error(`[${label}] Failed to validate Supabase token:`, error.message);
      return res.status(500).json({ error: "Auth configuration error" });
    }

    if (!payload?.sub) {
      return res.status(401).json({ error: "Invalid token" });
    }

    let user = null;
    try {
      user = await prisma.user.findUnique({
        where: { supabaseId: payload.sub },
      });
    } catch (error) {
      return handleAuthDatabaseError(res, label, error);
    }

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    req.user = user;
    req.auth = payload;
    next();
  };
}

module.exports = {
  verifySupabaseAccessToken,
  createAuthMiddleware,
};
