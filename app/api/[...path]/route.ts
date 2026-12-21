import { NextRequest, NextResponse } from "next/server";
import { BackendRequestError, fetchBackend, SESSION_COOKIE } from "@/lib/backend";

async function forward(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (
    pathname !== "/api/enroll" &&
    pathname !== "/api/cron/reminders" &&
    pathname !== "/api/admin" &&
    !pathname.startsWith("/api/admin/")
  ) {
    return new NextResponse(null, { status: 404 });
  }

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
    const session = request.cookies.get(SESSION_COOKIE);
    if (session) headers.set("cookie", `${SESSION_COOKIE}=${session.value}`);
  }

  if (pathname === "/api/cron/reminders") {
    const authorization = request.headers.get("authorization");
    if (authorization) headers.set("authorization", authorization);
  }

  // Vercel fournit l'IP client au frontend. Le backend reçoit autrement l'IP
  // du relais, ce qui mutualiserait les quotas de tous les visiteurs.
  const clientIp =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip");
  if (clientIp) headers.set("x-lewa-client-ip", clientIp);

  try {
    const upstream = await fetchBackend(pathname + search, {
      method: request.method,
      headers,
      body: request.body,
      ...(request.body && { duplex: "half" }),
      signal: AbortSignal.timeout(60_000),
    });
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    for (const name of ["content-type", "retry-after", "allow"]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    for (const cookie of upstream.headers.getSetCookie()) {
      responseHeaders.append("set-cookie", cookie);
    }
    return new NextResponse(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    console.error(
      "[backend] Échec du relais",
      error instanceof BackendRequestError ? error.message : "Erreur inattendue.",
    );
    return NextResponse.json({ error: "Service indisponible" }, {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
}

export {
  forward as GET,
  forward as HEAD,
  forward as POST,
  forward as PUT,
  forward as PATCH,
  forward as DELETE,
  forward as OPTIONS,
};
