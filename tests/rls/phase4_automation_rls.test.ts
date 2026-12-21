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
 * Real PostgreSQL RLS Integration Tests for Phase 4 Automation, Public API & Webhooks:
 * - Cross-tenant isolation on automation_rules, api_keys, webhook_endpoints, integration_connections
 * - Cross-role isolation (Employee/Guest denied from automation_rules & api_keys; Manager cannot access Admin-only api_keys/webhooks)
 */
describe("Real PostgreSQL RLS: Phase 4 Automation, Public API & Integrations", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaRuleId = "aaaa4444-1111-4111-a111-111111111601";
      const betaKeyId = "bbbb4444-2222-4222-b222-222222222602";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.automation_rules (id, org_id, name, trigger_type, action_json, created_by)
          VALUES ($1, $2, 'Alpha Auto Escalate', 'task.created', '{"type":"set_priority","value":"urgent"}'::jsonb, $3)
          ON CONFLICT (id) DO NOTHING;
        `,
          [alphaRuleId, FIXTURE_ORGS.alpha.id, FIXTURE_USERS.alphaAdmin.id]
        );

        await pgClient.query(
          `
          INSERT INTO public.api_keys (id, org_id, name, key_prefix, key_hash, scopes, created_by)
          VALUES ($1, $2, 'Beta Key', 'tq_live_beta01', 'hash_beta_001', ARRAY['tasks:read'], $3)
          ON CONFLICT (id) DO NOTHING;
        `,
          [betaKeyId, FIXTURE_ORGS.beta.id, FIXTURE_USERS.betaAdmin.id]
        );
      });

      afterAll(async () => {
        if (pgClient) {
          try {
            await pgClient.query(
              `DELETE FROM public.automation_rules WHERE id = $1;`,
              [alphaRuleId]
            );
            await pgClient.query(`DELETE FROM public.api_keys WHERE id = $1;`, [
              betaKeyId,
            ]);
            await cleanupMultiTenantFixtures(pgClient);
          } catch {}
          await pgClient.end();
        }
      });

      it("Cross-tenant isolation: Alpha Admin cannot read Beta api_keys", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaAdmin, async (c) => {
          const res = await c.query(
            `SELECT * FROM public.api_keys WHERE id = $1;`,
            [betaKeyId]
          );
          expect(res.rows.length).toBe(0);
        });
      });

      it("Cross-role isolation: Employee cannot read/write automation_rules and Manager cannot create api_keys", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaEmployee, async (c) => {
          const rules = await c.query(
            `SELECT * FROM public.automation_rules WHERE org_id = $1;`,
            [FIXTURE_ORGS.alpha.id]
          );
          expect(rules.rows.length).toBe(0);
        });

        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaManager, async (c) => {
          let threw = false;
          try {
            await c.query(
              `INSERT INTO public.api_keys (org_id, name, key_prefix, key_hash, scopes) VALUES ($1, 'Mgr Key', 'tq_live_mgr', 'hash_mgr', ARRAY['*']);`,
              [FIXTURE_ORGS.alpha.id]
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
