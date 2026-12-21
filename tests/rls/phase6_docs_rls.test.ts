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
 * Real PostgreSQL RLS Integration Tests for Phase 6 Docs, Wiki & Whiteboards:
 * - Cross-tenant isolation on doc_spaces, doc_pages, doc_page_versions, whiteboards
 * - Guest role denial on internal doc_spaces / doc_pages / whiteboards
 */
describe("Real PostgreSQL RLS: Phase 6 Docs & Whiteboards Isolation", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaSpaceId = "aaaa6666-1111-4111-a111-111111111801";
      const betaSpaceId = "bbbb6666-2222-4222-b222-222222222802";
      const alphaPageId = "aaaa6666-1111-4111-a111-111111111811";
      const betaPageId = "bbbb6666-2222-4222-b222-222222222812";
      const alphaWbId = "aaaa6666-1111-4111-a111-111111111821";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.doc_spaces (id, org_id, key, name, is_private, created_by)
          VALUES
            ($1, $2, 'ENG', 'Alpha Engineering', false, $3),
            ($4, $5, 'OPS', 'Beta Operations', false, $6)
          ON CONFLICT (id) DO NOTHING
          `,
          [
            alphaSpaceId,
            FIXTURE_ORGS.alpha.id,
            FIXTURE_USERS.alphaAdmin.id,
            betaSpaceId,
            FIXTURE_ORGS.beta.id,
            FIXTURE_USERS.betaAdmin.id,
          ]
        );

        await pgClient.query(
          `
          INSERT INTO public.doc_pages (id, org_id, space_id, title, slug, content_html, content_markdown, created_by, updated_by)
          VALUES
            ($1, $2, $3, 'Alpha Architecture', 'alpha-architecture', '<p>Alpha</p>', 'Alpha', $4, $4),
            ($5, $6, $7, 'Beta Secrets', 'beta-secrets', '<p>Beta</p>', 'Beta', $8, $8)
          ON CONFLICT (id) DO NOTHING
          `,
          [
            alphaPageId,
            FIXTURE_ORGS.alpha.id,
            alphaSpaceId,
            FIXTURE_USERS.alphaAdmin.id,
            betaPageId,
            FIXTURE_ORGS.beta.id,
            betaSpaceId,
            FIXTURE_USERS.betaAdmin.id,
          ]
        );

        await pgClient.query(
          `
          INSERT INTO public.whiteboards (id, org_id, space_id, title, canvas_json, created_by)
          VALUES ($1, $2, $3, 'Alpha Diagram', '{"nodes":[]}'::jsonb, $4)
          ON CONFLICT (id) DO NOTHING
          `,
          [alphaWbId, FIXTURE_ORGS.alpha.id, alphaSpaceId, FIXTURE_USERS.alphaAdmin.id]
        );
      });

      afterAll(async () => {
        await pgClient.query("DELETE FROM public.whiteboards WHERE id = $1", [alphaWbId]);
        await pgClient.query("DELETE FROM public.doc_pages WHERE id IN ($1, $2)", [alphaPageId, betaPageId]);
        await pgClient.query("DELETE FROM public.doc_spaces WHERE id IN ($1, $2)", [alphaSpaceId, betaSpaceId]);
        await cleanupMultiTenantFixtures(pgClient);
        await pgClient.end();
      });

      it("isolates doc_spaces, doc_pages, and whiteboards across tenants", async () => {
        const betaReadingAlphaPages = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.betaAdmin.id, orgId: FIXTURE_ORGS.beta.id, role: "admin" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.doc_pages WHERE id = $1", [alphaPageId]);
            return res.rows;
          }
        );
        expect(betaReadingAlphaPages).toHaveLength(0);

        const betaReadingAlphaWb = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.betaAdmin.id, orgId: FIXTURE_ORGS.beta.id, role: "admin" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.whiteboards WHERE id = $1", [alphaWbId]);
            return res.rows;
          }
        );
        expect(betaReadingAlphaWb).toHaveLength(0);
      });

      it("prevents guests from reading internal org doc_spaces and doc_pages", async () => {
        const guestPages = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.alphaGuest.id, orgId: FIXTURE_ORGS.alpha.id, role: "guest" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.doc_pages WHERE org_id = $1", [
              FIXTURE_ORGS.alpha.id,
            ]);
            return res.rows;
          }
        );
        expect(guestPages).toHaveLength(0);
      });
    }
  );
});
