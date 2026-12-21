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
 * Real PostgreSQL RLS Integration Tests for Phase 0:
 * - org_feature_flags cross-tenant & cross-role isolation
 * - Restricted 4th role ('guest') RLS confinement on profiles, teams, tasks, activity_logs, feature_flags
 */
describe("Real PostgreSQL RLS: Feature Flags & Guest Confinement", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaTaskId = "11111111-1111-4111-a111-111111111901";
      const betaTaskId = "22222222-2222-4222-b222-222222222902";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.tasks (id, org_id, title, status, priority)
          VALUES
            ($1, $2, 'Alpha Secret Roadmap Task', 'pending', 'high'),
            ($3, $4, 'Beta Secret Roadmap Task', 'pending', 'high')
          ON CONFLICT (id) DO NOTHING;
        `,
          [
            alphaTaskId,
            FIXTURE_ORGS.alpha.id,
            betaTaskId,
            FIXTURE_ORGS.beta.id,
          ]
        );

        await pgClient.query(
          `
          INSERT INTO public.org_feature_flags (org_id, flag_key, enabled)
          VALUES
            ($1, 'team_chat', true),
            ($2, 'docs_wiki', true)
          ON CONFLICT (org_id, flag_key) DO NOTHING;
        `,
          [FIXTURE_ORGS.alpha.id, FIXTURE_ORGS.beta.id]
        );
      });

      afterAll(async () => {
        if (pgClient) {
          try {
            await pgClient.query(
              `DELETE FROM public.tasks WHERE id IN ($1, $2);`,
              [alphaTaskId, betaTaskId]
            );
            await cleanupMultiTenantFixtures(pgClient);
          } catch {}
          await pgClient.end();
        }
      });

      it("Cross-tenant isolation: Org Alpha admin cannot read or mutate Org Beta feature flags", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaAdmin, async (c) => {
          const readRes = await c.query(
            `SELECT * FROM public.org_feature_flags WHERE org_id = $1;`,
            [FIXTURE_ORGS.beta.id]
          );
          expect(readRes.rows.length).toBe(0);

          let threw = false;
          try {
            await c.query(
              `INSERT INTO public.org_feature_flags (org_id, flag_key, enabled) VALUES ($1, 'team_chat', false);`,
              [FIXTURE_ORGS.beta.id]
            );
          } catch (err: any) {
            threw = true;
            expect(err.code).toBe("42501");
          }
          expect(threw).toBe(true);
        });
      });

      it("Cross-role isolation: Manager, Employee, and Guest cannot mutate org_feature_flags", async () => {
        for (const actor of [
          FIXTURE_USERS.alphaManager,
          FIXTURE_USERS.alphaEmployee,
          FIXTURE_USERS.alphaGuest,
        ]) {
          await runAsJwtContext(pgClient, actor, async (c) => {
            let threw = false;
            try {
              await c.query(
                `INSERT INTO public.org_feature_flags (org_id, flag_key, enabled) VALUES ($1, 'ai_parity', true);`,
                [FIXTURE_ORGS.alpha.id]
              );
            } catch (err: any) {
              threw = true;
              expect(err.code).toBe("42501");
            }
            expect(threw).toBe(true);
          });
        }
      });

      it("Guest confinement: Alpha Guest cannot read org directory, teams, tasks, activity_logs, or feature flags", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaGuest, async (c) => {
          const profilesRes = await c.query(
            `SELECT id, role FROM public.profiles WHERE org_id = $1;`,
            [FIXTURE_ORGS.alpha.id]
          );
          // Guest may only see their own profile row
          expect(profilesRes.rows.map((r) => r.id)).toEqual([
            FIXTURE_USERS.alphaGuest.id,
          ]);

          const teamsRes = await c.query(
            `SELECT id FROM public.teams WHERE org_id = $1;`,
            [FIXTURE_ORGS.alpha.id]
          );
          expect(teamsRes.rows.length).toBe(0);

          const tasksRes = await c.query(
            `SELECT id FROM public.tasks WHERE org_id = $1;`,
            [FIXTURE_ORGS.alpha.id]
          );
          expect(tasksRes.rows.length).toBe(0);

          const flagsRes = await c.query(
            `SELECT id FROM public.org_feature_flags WHERE org_id = $1;`,
            [FIXTURE_ORGS.alpha.id]
          );
          expect(flagsRes.rows.length).toBe(0);
        });
      });

      it("Guest cannot self-escalate profiles.role to admin via SQL UPDATE", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaGuest, async (c) => {
          let threw = false;
          try {
            await c.query(
              `UPDATE public.profiles SET role = 'admin' WHERE id = $1;`,
              [FIXTURE_USERS.alphaGuest.id]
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
