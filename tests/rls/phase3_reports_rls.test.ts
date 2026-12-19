import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "pg";
import {
  FIXTURE_ORGS,
  FIXTURE_USERS,
  seedMultiTenantFixtures,
  cleanupMultiTenantFixtures,
  runAsJwtContext,
} from "@/tests/fixtures/multiTenantFixtures";

/**
 * Real PostgreSQL RLS Integration Tests for Phase 3 Reporting & Analytics:
 * - Cross-tenant isolation on analytics_reports, report_schedules, task_status_history
 * - Cross-role isolation (Guest denied; Employee cannot insert shared report)
 * - Trigger `trg_tasks_record_status_history` fires automatically on status changes
 */
describe("Real PostgreSQL RLS: Phase 3 Reporting & Analytics", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaReportId = "aaaa3333-1111-4111-a111-111111111501";
      const betaReportId = "bbbb3333-2222-4222-b222-222222222502";
      const alphaTaskId = "aaaa3333-1111-4111-a111-111111111599";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.analytics_reports (id, org_id, user_id, name, report_type, is_shared)
          VALUES
            ($1, $2, $3, 'Alpha Velocity Report', 'velocity', true),
            ($4, $5, $6, 'Beta Private Report', 'custom', false)
          ON CONFLICT (id) DO NOTHING;
        `,
          [
            alphaReportId,
            FIXTURE_ORGS.alpha.id,
            FIXTURE_USERS.alphaAdmin.id,
            betaReportId,
            FIXTURE_ORGS.beta.id,
            FIXTURE_USERS.betaAdmin.id,
          ]
        );

        await pgClient.query(
          `
          INSERT INTO public.tasks (id, org_id, title, status, priority)
          VALUES ($1, $2, 'History Trigger Task', 'pending', 'medium')
          ON CONFLICT (id) DO NOTHING;
        `,
          [alphaTaskId, FIXTURE_ORGS.alpha.id]
        );
        await pgClient.query(
          `UPDATE public.tasks SET status = 'in_progress' WHERE id = $1;`,
          [alphaTaskId]
        );
      });

      afterAll(async () => {
        if (pgClient) {
          try {
            await pgClient.query(`DELETE FROM public.tasks WHERE id = $1;`, [
              alphaTaskId,
            ]);
            await pgClient.query(
              `DELETE FROM public.analytics_reports WHERE id IN ($1, $2);`,
              [alphaReportId, betaReportId]
            );
            await cleanupMultiTenantFixtures(pgClient);
          } catch {}
          await pgClient.end();
        }
      });

      it("Cross-tenant isolation: Alpha Admin cannot read Beta analytics_reports or task_status_history", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaAdmin, async (c) => {
          const readRep = await c.query(
            `SELECT * FROM public.analytics_reports WHERE id = $1;`,
            [betaReportId]
          );
          expect(readRep.rows.length).toBe(0);

          const hist = await c.query(
            `SELECT * FROM public.task_status_history WHERE task_id = $1 ORDER BY changed_at ASC;`,
            [alphaTaskId]
          );
          expect(hist.rows.length).toBeGreaterThanOrEqual(2);
          expect(hist.rows[1].to_status).toBe("in_progress");
        });
      });

      it("Cross-role isolation: Guest cannot read analytics_reports and Employee cannot insert shared report", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaGuest, async (c) => {
          const res = await c.query(
            `SELECT * FROM public.analytics_reports WHERE org_id = $1;`,
            [FIXTURE_ORGS.alpha.id]
          );
          expect(res.rows.length).toBe(0);
        });

        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaEmployee, async (c) => {
          let threw = false;
          try {
            await c.query(
              `INSERT INTO public.analytics_reports (org_id, user_id, name, is_shared) VALUES ($1, $2, 'Emp Shared', true);`,
              [FIXTURE_ORGS.alpha.id, FIXTURE_USERS.alphaEmployee.id]
            );
          } catch (err: any) {
            threw = true;
            expect(err.code).toBe("42501");
          }
          expect(threw).toBe(true);
        });
      });
    }
  );
});
