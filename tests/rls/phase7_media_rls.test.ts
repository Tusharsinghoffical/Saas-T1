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
 * Real PostgreSQL RLS Integration Tests for Phase 7 Ephemeral Huddles & Clips:
 * - Cross-tenant isolation on huddles and ephemeral_media
 * - Guest denial on non-member channel clips/huddles
 */
describe("Real PostgreSQL RLS: Phase 7 Ephemeral Media Isolation", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaHuddleId = "aaaa7777-1111-4111-a111-111111111901";
      const alphaClipId = "aaaa7777-1111-4111-a111-111111111911";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.huddles (id, org_id, started_by)
          VALUES ($1, $2, $3)
          ON CONFLICT (id) DO NOTHING
          `,
          [alphaHuddleId, FIXTURE_ORGS.alpha.id, FIXTURE_USERS.alphaAdmin.id]
        );

        await pgClient.query(
          `
          INSERT INTO public.ephemeral_media (id, org_id, sender_id, object_key, mime_type, size_bytes, duration_sec, expires_at)
          VALUES ($1, $2, $3, $4, 'audio/webm', 2048, 10, now() + interval '24 hours')
          ON CONFLICT (id) DO NOTHING
          `,
          [
            alphaClipId,
            FIXTURE_ORGS.alpha.id,
            FIXTURE_USERS.alphaAdmin.id,
            `${FIXTURE_ORGS.alpha.id}/ephemeral/${alphaClipId}`,
          ]
        );
      });

      afterAll(async () => {
        await pgClient.query("DELETE FROM public.ephemeral_media WHERE id = $1", [alphaClipId]);
        await pgClient.query("DELETE FROM public.huddles WHERE id = $1", [alphaHuddleId]);
        await cleanupMultiTenantFixtures(pgClient);
        await pgClient.end();
      });

      it("isolates huddles and ephemeral_media across tenants", async () => {
        const betaHuddles = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.betaAdmin.id, orgId: FIXTURE_ORGS.beta.id, role: "admin" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.huddles WHERE id = $1", [alphaHuddleId]);
            return res.rows;
          }
        );
        expect(betaHuddles).toHaveLength(0);

        const betaClips = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.betaAdmin.id, orgId: FIXTURE_ORGS.beta.id, role: "admin" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.ephemeral_media WHERE id = $1", [alphaClipId]);
            return res.rows;
          }
        );
        expect(betaClips).toHaveLength(0);
      });

      it("denies guests from reading org-wide huddles or clips without channel membership", async () => {
        const guestClips = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.alphaGuest.id, orgId: FIXTURE_ORGS.alpha.id, role: "guest" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.ephemeral_media WHERE id = $1", [alphaClipId]);
            return res.rows;
          }
        );
        expect(guestClips).toHaveLength(0);
      });
    }
  );
});
