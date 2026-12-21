import crypto from "crypto";
import { NextResponse } from "next/server";
import { sweepExpiredEphemeralMediaUseCase } from "@/domains/media";
import { getEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const expectedHeader = `Bearer ${getEnv().CRON_SECRET}`;
    if (
      authHeader.length !== expectedHeader.length ||
      !crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expectedHeader))
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const result = await sweepExpiredEphemeralMediaUseCase();
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Ephemeral sweep failed" },
      { status: 500 }
    );
  }
}
