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
 * Real PostgreSQL RLS Integration Tests for Phase 9 AI Parity:
 * - Cross-tenant isolation on content_embeddings
 * - Guest denial on content_embeddings
 */
describe("Real PostgreSQL RLS: Phase 9 AI Embeddings Isolation", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaEmbedId = "aaaa9999-1111-4111-a111-111111111991";
      const alphaTaskSourceId = "aaaa9999-1111-4111-a111-111111111992";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        const zeroVec = `[${new Array(384).fill(0).join(",")}]`;
        await pgClient.query(
          `
          INSERT INTO public.content_embeddings (id, org_id, source_type, source_id, chunk_text, embedding)
          VALUES ($1, $2, 'task', $3, 'Alpha confidential roadmap task', $4::vector)
          ON CONFLICT (id) DO NOTHING
          `,
          [alphaEmbedId, FIXTURE_ORGS.alpha.id, alphaTaskSourceId, zeroVec]
        );
      });

      afterAll(async () => {
        await pgClient.query("DELETE FROM public.content_embeddings WHERE id = $1", [alphaEmbedId]);
        await cleanupMultiTenantFixtures(pgClient);
        await pgClient.end();
      });

      it("isolates content_embeddings across tenants and denies guests", async () => {
        const betaRows = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.betaAdmin.id, orgId: FIXTURE_ORGS.beta.id, role: "admin" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.content_embeddings WHERE id = $1", [
              alphaEmbedId,
            ]);
            return res.rows;
          }
        );
        expect(betaRows).toHaveLength(0);

        const guestRows = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.alphaGuest.id, orgId: FIXTURE_ORGS.alpha.id, role: "guest" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.content_embeddings WHERE org_id = $1", [
              FIXTURE_ORGS.alpha.id,
            ]);
            return res.rows;
          }
        );
        expect(guestRows).toHaveLength(0);
      });
    }
  );
});
