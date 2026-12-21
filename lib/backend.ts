import { cookies } from "next/headers";

export const SESSION_COOKIE = "lewa_admin_session";

export function fetchBackend(path: string, init: RequestInit & { duplex?: "half" } = {}) {
  const origin = process.env.BACKEND_URL;
  const secret = process.env.BACKEND_PROXY_SECRET;
  if (!origin || !secret || !/^[a-f0-9]{64}$/.test(secret)) {
    throw new Error("Configurer BACKEND_URL et BACKEND_PROXY_SECRET.");
  }

  const base = new URL(origin);
  const url = new URL(path, base);
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username || base.password ||
    url.origin !== base.origin ||
    !url.pathname.startsWith("/api/")
  ) {
    throw new Error("Chemin backend invalide.");
  }

  const headers = new Headers(init.headers);
  headers.set("x-lewa-proxy-secret", secret);
  if (process.env.BACKEND_VERCEL_BYPASS_SECRET) {
    headers.set("x-vercel-protection-bypass", process.env.BACKEND_VERCEL_BYPASS_SECRET);
  }
  return fetch(url, { ...init, headers, cache: "no-store", redirect: "error" });
}

export async function hasAdminSession(active: boolean) {
  const cookie = (await cookies()).get(SESSION_COOKIE);
  if (!cookie) return false;

  const path = active ? "/api/admin/session" : "/api/internal/session";
  const response = await fetchBackend(path, {
    headers: { cookie: `${SESSION_COOKIE}=${cookie.value}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Vérification de la session indisponible.");
  const session: { authenticated?: boolean } = await response.json();
  return session.authenticated === true;
}
