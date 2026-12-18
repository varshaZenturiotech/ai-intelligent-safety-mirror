import { NextResponse } from "next/server";
import https from "node:https";
import { SCBA_SESSION_SECONDS } from "../../../lib/scba";

function fetchTokenIPv4(apiKey: string): Promise<{ apiKey: string; token: string }> {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({
      expiresIn: 60, // only gates starting a session
      // Hard server-side cap: Decart ends the session after this many seconds even if the
      // browser tab is closed, crashes or hot-reloads and the client never disconnects.
      constraints: { realtime: { maxSessionDuration: SCBA_SESSION_SECONDS + 15 } },
    });
    const req = https.request(
      {
        hostname: "api.decart.ai",
        port: 443,
        path: "/v1/client/tokens",
        method: "POST",
        family: 4, // Force IPv4 to prevent IPv6 unroutable ETIMEDOUT
        headers: {
          "x-api-key": apiKey,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(postData),
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body));
            } catch (e) {
              reject(e);
            }
          } else {
            reject(new Error(`Decart API responded with ${res.statusCode}: ${body}`));
          }
        });
      }
    );

    req.on("error", reject);
    req.write(postData);
    req.end();
  });
}

export async function POST() {
  const apiKey = process.env.DECART_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "DECART_API_KEY is not set in .env.local" },
      { status: 500 }
    );
  }

  try {
    const token = await fetchTokenIPv4(apiKey);
    return NextResponse.json(token);
  } catch (error) {
    console.error("Failed to create token:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to create token" },
      { status: 500 }
    );
  }
}