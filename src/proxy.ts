import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

const protectedPaths = ["/board", "/listings", "/requests", "/incoming", "/admin"];

type ClerkProxy = (request: NextRequest, event: NextFetchEvent) => Response | Promise<Response>;

let clerk: ClerkProxy | null = null;

async function clerkHandler(): Promise<ClerkProxy> {
  if (!clerk) {
    const { clerkMiddleware, createRouteMatcher } = await import("@clerk/nextjs/server");
    const isProtected = createRouteMatcher([
      "/board(.*)",
      "/listings(.*)",
      "/requests(.*)",
      "/incoming(.*)",
      "/admin(.*)",
    ]);
    clerk = clerkMiddleware(async (auth, request) => {
      if (isProtected(request)) await auth.protect();
    }, {}) as ClerkProxy;
  }
  return clerk;
}

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  if (process.env.NEXT_PUBLIC_AUTH_MODE === "clerk") {
    const handler = await clerkHandler();
    return handler(request, event);
  }
  if (process.env.NEXT_PUBLIC_DATA_MODE !== "local") return NextResponse.next();
  const path = request.nextUrl.pathname;
  const needsSession = protectedPaths.some((item) => path === item || path.startsWith(`${item}/`));
  if (!needsSession || request.cookies.get("lendloop_demo")?.value) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/sign-in";
  url.searchParams.set("next", path);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
