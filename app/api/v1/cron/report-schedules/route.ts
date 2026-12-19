import * as crypto from "crypto";
import { getEnv } from "@/lib/env";
import { logger } from "@/infrastructure/logger/logger";
import { runDueReportSchedulesUseCase } from "@/domains/reports";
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

    const result = await runDueReportSchedulesUseCase();
    logger.info({
      event: "cron_report_schedules_completed",
      processed: result.processed,
      sentEmails: result.sentEmails,
    });

    return jsonNoCache({ success: true, data: result });
  } catch (error: any) {
    logger.error({
      event: "cron_report_schedules_error",
      error: error?.message,
    });
    return jsonNoCache(
      { error: error?.message || "Failed to execute report schedules" },
      500
    );
  }
}
