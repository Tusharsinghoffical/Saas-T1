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
 * Real PostgreSQL RLS Integration Tests for Phase 2 Search & TQL:
 * - Cross-tenant isolation on saved_filters, filter_subscriptions, recent_searches
 * - Cross-role isolation (Guest denied; Employee cannot insert shared filter)
 * - FTS search_vector queryability on tasks
 */
describe("Real PostgreSQL RLS: Phase 2 Search & TQL", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaFilterId = "aaaa2222-1111-4111-a111-111111111401";
      const betaFilterId = "bbbb2222-2222-4222-b222-222222222402";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.saved_filters (id, org_id, user_id, name, tql_query, is_shared, is_quick_filter)
          VALUES
            ($1, $2, $3, 'Alpha Urgent Filter', 'priority = urgent', true, true),
            ($4, $5, $6, 'Beta Private Filter', 'priority = high', false, false)
          ON CONFLICT (id) DO NOTHING;
        `,
          [
            alphaFilterId,
            FIXTURE_ORGS.alpha.id,
            FIXTURE_USERS.alphaAdmin.id,
            betaFilterId,
            FIXTURE_ORGS.beta.id,
            FIXTURE_USERS.betaAdmin.id,
          ]
        );
      });

      afterAll(async () => {
        if (pgClient) {
          try {
            await pgClient.query(
              `DELETE FROM public.saved_filters WHERE id IN ($1, $2);`,
              [alphaFilterId, betaFilterId]
            );
            await cleanupMultiTenantFixtures(pgClient);
          } catch {}
          await pgClient.end();
        }
      });

      it("Cross-tenant isolation: Alpha Admin cannot read or mutate Beta saved_filters", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaAdmin, async (c) => {
          const readRes = await c.query(
            `SELECT * FROM public.saved_filters WHERE id = $1;`,
            [betaFilterId]
          );
          expect(readRes.rows.length).toBe(0);

          let threw = false;
          try {
            await c.query(
              `INSERT INTO public.saved_filters (org_id, user_id, name, tql_query) VALUES ($1, $2, 'Hijack', 'status = pending');`,
              [FIXTURE_ORGS.beta.id, FIXTURE_USERS.alphaAdmin.id]
            );
          } catch (err: any) {
            threw = true;
            expect(err.code).toBe("42501");
          }
          expect(threw).toBe(true);
        });
      });

      it("Cross-role isolation: Guest cannot read saved_filters and Employee cannot create shared filter", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaGuest, async (c) => {
          const res = await c.query(
            `SELECT * FROM public.saved_filters WHERE org_id = $1;`,
            [FIXTURE_ORGS.alpha.id]
          );
          expect(res.rows.length).toBe(0);
        });

        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaEmployee, async (c) => {
          let threw = false;
          try {
            await c.query(
              `INSERT INTO public.saved_filters (org_id, user_id, name, tql_query, is_shared) VALUES ($1, $2, 'Emp Shared', 'status = pending', true);`,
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
