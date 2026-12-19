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
 * Real PostgreSQL RLS Integration Tests for Phase 10 Service Desk & Internal Comments:
 * - Cross-tenant isolation on service_queues, service_requests, service_request_comments
 * - Internal agent comments hidden from requester/guest RLS queries
 */
describe("Real PostgreSQL RLS: Phase 10 Service Desk Isolation", () => {
  const databaseUrl = process.env.DATABASE_URL;

  describe.skipIf(!databaseUrl)(
    "Live Postgres RLS Execution (requires DATABASE_URL)",
    () => {
      let pgClient: Client;
      const alphaQueueId = "aaaa1010-1111-4111-a111-111111111001";
      const alphaReqId = "aaaa1010-1111-4111-a111-111111111002";
      const internalCommentId = "aaaa1010-1111-4111-a111-111111111003";
      const publicCommentId = "aaaa1010-1111-4111-a111-111111111004";

      beforeAll(async () => {
        pgClient = new Client({ connectionString: databaseUrl });
        await pgClient.connect();
        await seedMultiTenantFixtures(pgClient);

        await pgClient.query(
          `INSERT INTO public.service_queues (id, org_id, name, created_by) VALUES ($1, $2, 'Alpha IT', $3) ON CONFLICT (id) DO NOTHING`,
          [alphaQueueId, FIXTURE_ORGS.alpha.id, FIXTURE_USERS.alphaAdmin.id]
        );

        await pgClient.query(
          `INSERT INTO public.service_requests (id, org_id, queue_id, requester_id, subject, sla_due_at)
           VALUES ($1, $2, $3, $4, 'Laptop replacement', now() + interval '4 hours') ON CONFLICT (id) DO NOTHING`,
          [alphaReqId, FIXTURE_ORGS.alpha.id, alphaQueueId, FIXTURE_USERS.alphaEmployee.id]
        );

        await pgClient.query(
          `INSERT INTO public.service_request_comments (id, org_id, request_id, author_id, body, is_internal)
           VALUES
             ($1, $2, $3, $4, 'Internal agent triage note', true),
             ($5, $2, $3, $4, 'Public reply to requester', false)
           ON CONFLICT (id) DO NOTHING`,
          [internalCommentId, FIXTURE_ORGS.alpha.id, alphaReqId, FIXTURE_USERS.alphaAdmin.id, publicCommentId]
        );
      });

      afterAll(async () => {
        await pgClient.query("DELETE FROM public.service_request_comments WHERE id IN ($1, $2)", [
          internalCommentId,
          publicCommentId,
        ]);
        await pgClient.query("DELETE FROM public.service_requests WHERE id = $1", [alphaReqId]);
        await pgClient.query("DELETE FROM public.service_queues WHERE id = $1", [alphaQueueId]);
        await cleanupMultiTenantFixtures(pgClient);
        await pgClient.end();
      });

      it("isolates service requests across tenants and hides internal notes from requesters", async () => {
        const betaRequests = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.betaAdmin.id, orgId: FIXTURE_ORGS.beta.id, role: "admin" },
          async (c) => {
            const res = await c.query("SELECT id FROM public.service_requests WHERE id = $1", [alphaReqId]);
            return res.rows;
          }
        );
        expect(betaRequests).toHaveLength(0);

        const employeeVisibleComments = await runAsJwtContext(
          pgClient,
          { id: FIXTURE_USERS.alphaEmployee.id, orgId: FIXTURE_ORGS.alpha.id, role: "employee" },
          async (c) => {
            const res = await c.query(
              "SELECT id, is_internal FROM public.service_request_comments WHERE request_id = $1",
              [alphaReqId]
            );
            return res.rows;
          }
        );
        expect(employeeVisibleComments).toHaveLength(1);
        expect(employeeVisibleComments[0].id).toBe(publicCommentId);
      });
    }
  );
});
