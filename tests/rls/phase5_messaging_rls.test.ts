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
 * Real PostgreSQL RLS Integration Tests for Phase 5 Team Chat & Guest Role:
 * - Cross-tenant isolation on channels and messages
 * - Guest strict channel-membership confinement (cannot read public or uninvited private channels)
 */
describe("Real PostgreSQL RLS: Phase 5 Team Chat & Guest Confinement", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaPublicCh = "aaaa5555-1111-4111-a111-111111111701";
      const alphaGuestCh = "aaaa5555-1111-4111-a111-111111111702";
      const betaPublicCh = "bbbb5555-2222-4222-b222-222222222703";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `
          INSERT INTO public.channels (id, org_id, name, channel_type, created_by)
          VALUES
            ($1, $2, 'alpha-general', 'public', $3),
            ($4, $2, 'alpha-partner-room', 'private', $3),
            ($5, $6, 'beta-general', 'public', $7)
          ON CONFLICT (id) DO NOTHING;
        `,
          [
            alphaPublicCh,
            FIXTURE_ORGS.alpha.id,
            FIXTURE_USERS.alphaAdmin.id,
            alphaGuestCh,
            betaPublicCh,
            FIXTURE_ORGS.beta.id,
            FIXTURE_USERS.betaAdmin.id,
          ]
        );

        await pgClient.query(
          `
          INSERT INTO public.channel_members (org_id, channel_id, user_id, member_role)
          VALUES ($1, $2, $3, 'guest')
          ON CONFLICT (channel_id, user_id) DO NOTHING;
        `,
          [FIXTURE_ORGS.alpha.id, alphaGuestCh, FIXTURE_USERS.alphaGuest.id]
        );
      });

      afterAll(async () => {
        if (pgClient) {
          try {
            await pgClient.query(
              `DELETE FROM public.channels WHERE id IN ($1, $2, $3);`,
              [alphaPublicCh, alphaGuestCh, betaPublicCh]
            );
            await cleanupMultiTenantFixtures(pgClient);
          } catch {}
          await pgClient.end();
        }
      });

      it("Cross-tenant isolation: Alpha Admin cannot see Beta channels", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaAdmin, async (c) => {
          const res = await c.query(
            `SELECT * FROM public.channels WHERE id = $1;`,
            [betaPublicCh]
          );
          expect(res.rows.length).toBe(0);
        });
      });

      it("Guest isolation: Alpha Guest sees ONLY invited private channel, NOT org public channel", async () => {
        await runAsJwtContext(pgClient, FIXTURE_USERS.alphaGuest, async (c) => {
          const res = await c.query(
            `SELECT id FROM public.channels WHERE org_id = $1;`,
            [FIXTURE_ORGS.alpha.id]
          );
          expect(res.rows.map((r: any) => r.id)).toEqual([alphaGuestCh]);
        });
      });
    }
  );
});
