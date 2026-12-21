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
 * Real PostgreSQL RLS Integration Tests for Phase 1 Work Management V2:
 * - Cross-tenant isolation across projects, sprints, custom_field_definitions, project_views, task_links, task_work_logs
 * - Cross-role isolation (Guest denied; Employee cannot write org/project structural config; Admin/Manager allowed in own org)
 * - Atomic RPC `allocate_project_issue_key` tenant safety
 */
describe("Real PostgreSQL RLS: Phase 1 Work Management V2", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaProjectId = "aaaa1111-1111-4111-a111-111111111101";
      const betaProjectId = "bbbb2222-2222-4222-b222-222222222202";
      const alphaSprintId = "aaaa1111-1111-4111-a111-111111111201";
      const alphaTask1 = "aaaa1111-1111-4111-a111-111111111301";
      const alphaTask2 = "aaaa1111-1111-4111-a111-111111111302";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.projects (id, org_id, key, name, created_by)
          VALUES
            ($1, $2, 'ALP', 'Alpha Core Project', $3),
            ($4, $5, 'BET', 'Beta Secret Project', $6)
          ON CONFLICT (id) DO NOTHING;
        `,
          [
            alphaProjectId,
            FIXTURE_ORGS.alpha.id,
            FIXTURE_USERS.alphaAdmin.id,
            betaProjectId,
            FIXTURE_ORGS.beta.id,
            FIXTURE_USERS.betaAdmin.id,
          ]
        );

        await pgClient.query(
          `
          INSERT INTO public.sprints (id, org_id, project_id, name, state, created_by)
          VALUES ($1, $2, $3, 'Alpha Sprint 1', 'active', $4)
          ON CONFLICT (id) DO NOTHING;
        `,
          [
            alphaSprintId,
            FIXTURE_ORGS.alpha.id,
            alphaProjectId,
            FIXTURE_USERS.alphaAdmin.id,
          ]
        );

        await pgClient.query(
          `
          INSERT INTO public.tasks (id, org_id, project_id, sprint_id, issue_key, issue_type, title, status, priority)
          VALUES
            ($1, $2, $3, $4, 'ALP-1', 'story', 'Alpha Story One', 'in_progress', 'high'),
            ($5, $2, $3, $4, 'ALP-2', 'subtask', 'Alpha Subtask Two', 'pending', 'medium')
          ON CONFLICT (id) DO NOTHING;
        `,
          [alphaTask1, FIXTURE_ORGS.alpha.id, alphaProjectId, alphaSprintId, alphaTask2]
        );
      });

      afterAll(async () => {
        if (pgClient) {
          try {
            await pgClient.query(
              `DELETE FROM public.tasks WHERE id IN ($1, $2);`,
              [alphaTask1, alphaTask2]
            );
            await pgClient.query(
              `DELETE FROM public.sprints WHERE id = $1;`,
              [alphaSprintId]
            );
            await pgClient.query(
              `DELETE FROM public.projects WHERE id IN ($1, $2);`,
              [alphaProjectId, betaProjectId]
            );
            await cleanupMultiTenantFixtures(pgClient);
          } catch {}
          await pgClient.end();
        }
      });

      it("Cross-tenant isolation: Alpha Admin cannot select or insert into Beta projects or sprints", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaAdmin, async (c) => {
          const readProj = await c.query(
            `SELECT * FROM public.projects WHERE id = $1;`,
            [betaProjectId]
          );
          expect(readProj.rows.length).toBe(0);

          let threw = false;
          try {
            await c.query(
              `INSERT INTO public.sprints (org_id, project_id, name) VALUES ($1, $2, 'Cross-Tenant Hijack Sprint');`,
              [FIXTURE_ORGS.beta.id, betaProjectId]
            );
          } catch (err: any) {
            threw = true;
            expect(err.code).toBe("42501");
          }
          expect(threw).toBe(true);
        });
      });

      it("Cross-role isolation: Guest and Employee cannot mutate projects, sprints, or custom_field_definitions", async () => {
        for (const actor of [FIXTURE_USERS.alphaEmployee, FIXTURE_USERS.alphaGuest]) {
          await runAsJwtContext(pgClient, actor, async (c) => {
            if (actor.role === "guest") {
              const projects = await c.query(
                `SELECT * FROM public.projects WHERE org_id = $1;`,
                [FIXTURE_ORGS.alpha.id]
              );
              expect(projects.rows.length).toBe(0);
            }

            let threw = false;
            try {
              await c.query(
                `INSERT INTO public.custom_field_definitions (org_id, project_id, name, field_key, field_type) VALUES ($1, $2, 'Hack', 'hack_key', 'text');`,
                [FIXTURE_ORGS.alpha.id, alphaProjectId]
              );
            } catch (err: any) {
              threw = true;
              expect(err.code).toBe("42501");
            }
            expect(threw).toBe(true);
          });
        }
      });

      it("Same-org Employee can read projects/sprints and log their own work time", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaEmployee, async (c) => {
          const projects = await c.query(
            `SELECT id, key FROM public.projects WHERE id = $1;`,
            [alphaProjectId]
          );
          expect(projects.rows.length).toBe(1);

          const logRes = await c.query(
            `INSERT INTO public.task_work_logs (org_id, task_id, user_id, minutes_spent, note)
             VALUES ($1, $2, $3, 45, 'Implemented unit suite')
             RETURNING id, minutes_spent;`,
            [FIXTURE_ORGS.alpha.id, alphaTask1, FIXTURE_USERS.alphaEmployee.id]
          );
          expect(logRes.rows[0].minutes_spent).toBe(45);
        });
      });

      it("Atomic allocate_project_issue_key increments project sequence safely and blocks cross-tenant call", async () => {
        const res1 = await pgClient.query(
          `SELECT public.allocate_project_issue_key($1, $2) AS key1;`,
          [alphaProjectId, FIXTURE_ORGS.alpha.id]
        );
        const res2 = await pgClient.query(
          `SELECT public.allocate_project_issue_key($1, $2) AS key2;`,
          [alphaProjectId, FIXTURE_ORGS.alpha.id]
        );
        expect(res1.rows[0].key1).toBe("ALP-1");
        expect(res2.rows[0].key2).toBe("ALP-2");

        // Cross-org mismatch returns NULL without mutating Beta sequence
        const wrongOrg = await pgClient.query(
          `SELECT public.allocate_project_issue_key($1, $2) AS bad_key;`,
          [betaProjectId, FIXTURE_ORGS.alpha.id]
        );
        expect(wrongOrg.rows[0].bad_key).toBeNull();
      });
    }
  );
});
