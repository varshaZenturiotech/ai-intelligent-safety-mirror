import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const apiKey = process.env.IKAWN_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "IKAWN_API_KEY is not set in .env.local" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  const body = await req.json().catch(() => ({}));

  try {
    const res = await fetch("https://api.ikawn.com/v1/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": req.headers.get("Idempotency-Key") ?? crypto.randomUUID(),
      },
      body: JSON.stringify({
        capability: body.capability ?? "tryon",
        ...(body.queue !== undefined ? { queue: body.queue } : {}),
      }),
    });

    const data = await res.json().catch(() => ({ error: "Invalid response from iKawn API" }));
    return NextResponse.json(data, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Failed to create iKawn session:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to create iKawn session" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
