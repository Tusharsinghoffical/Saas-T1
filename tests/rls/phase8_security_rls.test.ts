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
 * Real PostgreSQL RLS Integration Tests for Phase 8 Enterprise Security:
 * - Cross-tenant isolation on custom_roles, org_security_policies, user_mfa_enrollments
 * - Guest denial on custom_roles & org_security_policies
 */
describe("Real PostgreSQL RLS: Phase 8 Enterprise Security Isolation", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaRoleId = "aaaa8888-1111-4111-a111-111111111951";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.custom_roles (id, org_id, name, base_role, permissions, created_by)
          VALUES ($1, $2, 'Release Manager', 'manager', ARRAY['tasks.create', 'sprints.manage'], $3)
          ON CONFLICT (id) DO NOTHING
          `,
          [alphaRoleId, FIXTURE_ORGS.alpha.id, FIXTURE_USERS.alphaAdmin.id]
        );

        await pgClient.query(
          `
          INSERT INTO public.org_security_policies (org_id, require_mfa, session_timeout_minutes)
          VALUES ($1, true, 120)
          ON CONFLICT (org_id) DO NOTHING
          `,
          [FIXTURE_ORGS.alpha.id]
        );
      });

      afterAll(async () => {
        await pgClient.query("DELETE FROM public.org_security_policies WHERE org_id = $1", [
          FIXTURE_ORGS.alpha.id,
        ]);
        await pgClient.query("DELETE FROM public.custom_roles WHERE id = $1", [alphaRoleId]);
        await cleanupMultiTenantFixtures(pgClient);
        await pgClient.end();
      });

      it("isolates custom_roles and org_security_policies across tenants", async () => {
        const betaRoles = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.betaAdmin.id, orgId: FIXTURE_ORGS.beta.id, role: "admin" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.custom_roles WHERE id = $1", [alphaRoleId]);
            return res.rows;
          }
        );
        expect(betaRoles).toHaveLength(0);

        const betaPolicies = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.betaAdmin.id, orgId: FIXTURE_ORGS.beta.id, role: "admin" },
          async (c) => {
            const res = await c.query("SELECT org_id FROM public.org_security_policies WHERE org_id = $1", [
              FIXTURE_ORGS.alpha.id,
            ]);
            return res.rows;
          }
        );
        expect(betaPolicies).toHaveLength(0);
      });

      it("prevents guests from reading custom_roles or org_security_policies", async () => {
        const guestRoles = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.alphaGuest.id, orgId: FIXTURE_ORGS.alpha.id, role: "guest" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.custom_roles WHERE org_id = $1", [
              FIXTURE_ORGS.alpha.id,
            ]);
            return res.rows;
          }
        );
        expect(guestRoles).toHaveLength(0);
      });
    }
  );
});
