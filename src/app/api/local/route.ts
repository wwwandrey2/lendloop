import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { handleOp, localApiEnabled, openSession, sealSession, signInUser } from "@/server/local-store";

export async function POST(request: Request) {
  if (!localApiEnabled()) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "The local preview API is turned off." } },
      { status: 404 },
    );
  }
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        return NextResponse.json(
          { error: { code: "FORBIDDEN", message: "Cross-origin request blocked." } },
          { status: 403 },
        );
      }
    } catch {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Cross-origin request blocked." } }, { status: 403 });
    }
  }

  let body: { op?: unknown; args?: unknown };
  try {
    body = (await request.json()) as { op?: unknown; args?: unknown };
  } catch {
    return NextResponse.json({ error: { code: "INVALID", message: "Send JSON." } }, { status: 400 });
  }
  const op = typeof body.op === "string" ? body.op : "";
  const args = body.args && typeof body.args === "object" ? (body.args as Record<string, unknown>) : {};
  const jar = await cookies();
  const userId = await openSession(jar.get("lendloop_demo")?.value);

  if (op === "signIn") {
    const target = typeof args.userId === "string" ? args.userId : "";
    const result = await signInUser(target);
    if (!result.ok) return NextResponse.json({ error: result }, { status: result.status });
    const response = NextResponse.json({ data: result.data });
    response.cookies.set("lendloop_demo", await sealSession(target), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  }

  if (op === "signOut") {
    const response = NextResponse.json({ data: { ok: true } });
    response.cookies.set("lendloop_demo", "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
    return response;
  }

  const result = await handleOp(op, args, userId);
  if (!result.ok) return NextResponse.json({ error: { code: result.code, message: result.message } }, { status: result.status });
  return NextResponse.json({ data: result.data });
}
