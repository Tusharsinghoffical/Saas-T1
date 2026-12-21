import * as crypto from "crypto";
import { getEnv } from "@/lib/env";
import { runDueScheduledMessagesCronUseCase } from "@/domains/messaging";
import { jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    const expectedHeader = `Bearer ${getEnv().CRON_SECRET}`;
    const providedHeader = authHeader || "";

    if (
      providedHeader.length !== expectedHeader.length ||
      !crypto.timingSafeEqual(
        Buffer.from(providedHeader),
        Buffer.from(expectedHeader)
      )
    ) {
      return jsonNoCache({ error: "Unauthorized" }, 401);
    }

    const result = await runDueScheduledMessagesCronUseCase();
    return jsonNoCache({ success: true, data: result });
  } catch (error: any) {
    return jsonNoCache(
      { error: error?.message || "Failed to send scheduled messages" },
      500
    );
  }
}
