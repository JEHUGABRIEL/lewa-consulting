import { cookies } from "next/headers";

export const SESSION_COOKIE = "lewa_admin_session";

export class BackendRequestError extends Error {}

export async function fetchBackend(path: string, init: RequestInit & { duplex?: "half" } = {}) {
  const origin = process.env.BACKEND_URL;
  const secret = process.env.BACKEND_PROXY_SECRET;
  if (!origin || !URL.canParse(origin)) {
    throw new BackendRequestError("BACKEND_URL absente ou invalide.");
  }
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) {
    throw new BackendRequestError("BACKEND_PROXY_SECRET absent ou invalide.");
  }

  const base = new URL(origin);
  const url = new URL(path, base);
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username || base.password ||
    url.origin !== base.origin ||
    !url.pathname.startsWith("/api/")
  ) {
    throw new BackendRequestError("Chemin backend invalide.");
  }

  const headers = new Headers(init.headers);
  headers.set("x-lewa-proxy-secret", secret);
  if (process.env.BACKEND_VERCEL_BYPASS_SECRET) {
    headers.set("x-vercel-protection-bypass", process.env.BACKEND_VERCEL_BYPASS_SECRET);
  }
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers, cache: "no-store", redirect: "manual" });
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    throw new BackendRequestError(
      timeout ? "Délai de réponse du backend dépassé." : "Connexion au backend impossible.",
    );
  }
  if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.has("location")) {
    throw new BackendRequestError(`Redirection inattendue du backend (HTTP ${response.status}).`);
  }
  return response;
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
