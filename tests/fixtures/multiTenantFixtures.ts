import { Client } from "pg";
import { RequestContext } from "@/shared/types/context";
import { UserRole } from "@/infrastructure/supabase/database.types";

export interface FixtureUser {
  id: string;
  orgId: string;
  role: UserRole;
  email: string;
  fullName: string;
  teamId?: string | null;
}

export const FIXTURE_ORGS = {
  alpha: {
    id: "11111111-1111-4111-a111-111111111101",
    name: "Fixture Org Alpha",
  },
  beta: {
    id: "22222222-2222-4222-b222-222222222202",
    name: "Fixture Org Beta",
  },
} as const;

export const FIXTURE_TEAMS = {
  alphaEng: "11111111-1111-4111-a111-111111111201",
  alphaOps: "11111111-1111-4111-a111-111111111202",
  betaEng: "22222222-2222-4222-b222-222222222201",
} as const;

export const FIXTURE_USERS = {
  alphaAdmin: {
    id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaa101",
    orgId: FIXTURE_ORGS.alpha.id,
    role: "admin" as UserRole,
    email: "admin@alpha.test",
    fullName: "Alpha Admin",
    teamId: FIXTURE_TEAMS.alphaEng,
  },
  alphaManager: {
    id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaa102",
    orgId: FIXTURE_ORGS.alpha.id,
    role: "manager" as UserRole,
    email: "manager@alpha.test",
    fullName: "Alpha Manager",
    teamId: FIXTURE_TEAMS.alphaEng,
  },
  alphaEmployee: {
    id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaa103",
    orgId: FIXTURE_ORGS.alpha.id,
    role: "employee" as UserRole,
    email: "employee@alpha.test",
    fullName: "Alpha Employee",
    teamId: FIXTURE_TEAMS.alphaEng,
  },
  alphaGuest: {
    id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaa104",
    orgId: FIXTURE_ORGS.alpha.id,
    role: "guest" as UserRole,
    email: "guest@external-partner.test",
    fullName: "Alpha External Guest",
    teamId: null,
  },
  betaAdmin: {
    id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbb201",
    orgId: FIXTURE_ORGS.beta.id,
    role: "admin" as UserRole,
    email: "admin@beta.test",
    fullName: "Beta Admin",
    teamId: FIXTURE_TEAMS.betaEng,
  },
  betaManager: {
    id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbb202",
    orgId: FIXTURE_ORGS.beta.id,
    role: "manager" as UserRole,
    email: "manager@beta.test",
    fullName: "Beta Manager",
    teamId: FIXTURE_TEAMS.betaEng,
  },
  betaEmployee: {
    id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbb203",
    orgId: FIXTURE_ORGS.beta.id,
    role: "employee" as UserRole,
    email: "employee@beta.test",
    fullName: "Beta Employee",
    teamId: FIXTURE_TEAMS.betaEng,
  },
  betaGuest: {
    id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbb204",
    orgId: FIXTURE_ORGS.beta.id,
    role: "guest" as UserRole,
    email: "guest@beta-partner.test",
    fullName: "Beta External Guest",
    teamId: null,
  },
} as const satisfies Record<string, FixtureUser>;

export type FixtureUserKey = keyof typeof FIXTURE_USERS;

export function makeRequestContext(userKey: FixtureUserKey): RequestContext {
  const user = FIXTURE_USERS[userKey];
  return {
    userId: user.id,
    orgId: user.orgId,
    role: user.role,
    email: user.email,
  };
}

/**
 * Seeds two isolated organizations and all 4 roles (admin, manager, employee, guest)
 * into a real PostgreSQL instance for RLS integration tests.
 */
export async function seedMultiTenantFixtures(pgClient: Client): Promise<void> {
  await pgClient.query(`
    GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, anon, service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, anon, service_role;
  `);

  await pgClient.query("BEGIN;");
  try {
    await pgClient.query(
      `
      INSERT INTO public.organizations (id, name)
      VALUES ($1, $2), ($3, $4)
      ON CONFLICT (id) DO NOTHING;
    `,
      [
        FIXTURE_ORGS.alpha.id,
        FIXTURE_ORGS.alpha.name,
        FIXTURE_ORGS.beta.id,
        FIXTURE_ORGS.beta.name,
      ]
    );

    for (const user of Object.values(FIXTURE_USERS)) {
      await pgClient.query(
        `
        INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
        VALUES ($1, $2, $3::jsonb, $4::jsonb)
        ON CONFLICT (id) DO NOTHING;
      `,
        [
          user.id,
          user.email,
          JSON.stringify({ org_id: user.orgId, role: user.role }),
          JSON.stringify({ full_name: user.fullName }),
        ]
      );

      await pgClient.query(
        `
        INSERT INTO public.profiles (id, org_id, full_name, role)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (id) DO UPDATE SET
          org_id = excluded.org_id,
          full_name = excluded.full_name,
          role = excluded.role,
          deleted_at = null;
      `,
        [user.id, user.orgId, user.fullName, user.role]
      );
    }

    await pgClient.query(
      `
      INSERT INTO public.teams (id, org_id, name, manager_id)
      VALUES
        ($1, $2, 'Alpha Engineering', $3),
        ($4, $2, 'Alpha Operations', NULL),
        ($5, $6, 'Beta Engineering', $7)
      ON CONFLICT (id) DO NOTHING;
    `,
      [
        FIXTURE_TEAMS.alphaEng,
        FIXTURE_ORGS.alpha.id,
        FIXTURE_USERS.alphaManager.id,
        FIXTURE_TEAMS.alphaOps,
        FIXTURE_TEAMS.betaEng,
        FIXTURE_ORGS.beta.id,
        FIXTURE_USERS.betaManager.id,
      ]
    );

    await pgClient.query(
      `
      INSERT INTO public.team_members (team_id, user_id)
      VALUES
        ($1, $2),
        ($1, $3),
        ($4, $5),
        ($4, $6)
      ON CONFLICT DO NOTHING;
    `,
      [
        FIXTURE_TEAMS.alphaEng,
        FIXTURE_USERS.alphaManager.id,
        FIXTURE_USERS.alphaEmployee.id,
        FIXTURE_TEAMS.betaEng,
        FIXTURE_USERS.betaManager.id,
        FIXTURE_USERS.betaEmployee.id,
      ]
    );

    await pgClient.query("COMMIT;");
  } catch (err) {
    await pgClient.query("ROLLBACK;");
    throw err;
  }
}

export async function cleanupMultiTenantFixtures(pgClient: Client): Promise<void> {
  const userIds = Object.values(FIXTURE_USERS).map((u) => u.id);
  const orgIds = [FIXTURE_ORGS.alpha.id, FIXTURE_ORGS.beta.id];

  await pgClient.query(
    `DELETE FROM public.org_feature_flags WHERE org_id = ANY($1::uuid[]);`,
    [orgIds]
  );
  await pgClient.query(
    `DELETE FROM public.organizations WHERE id = ANY($1::uuid[]);`,
    [orgIds]
  );
  await pgClient.query(
    `DELETE FROM auth.users WHERE id = ANY($1::uuid[]);`,
    [userIds]
  );
}

/**
 * Runs a callback inside a rolled-back transaction impersonating the given fixture user's
 * verified JWT claims against PostgreSQL RLS.
 */
export async function runAsJwtContext<T>(
  pgClient: Client,
  user: Pick<FixtureUser, "id" | "orgId" | "role">,
  fn: (client: Client) => Promise<T>
): Promise<T> {
  await pgClient.query("BEGIN;");
  try {
    await pgClient.query(`SET LOCAL ROLE authenticated;`);
    await pgClient.query(
      `SELECT
        set_config('request.jwt.claim.sub', $1, true),
        set_config('request.jwt.claim.org_id', $2, true),
        set_config('request.jwt.claim.user_role', $3, true),
        set_config('request.jwt.claim.role', 'authenticated', true),
        set_config('request.jwt.claims', $4, true);`,
      [
        user.id,
        user.orgId,
        user.role,
        JSON.stringify({
          sub: user.id,
          org_id: user.orgId,
          user_role: user.role,
          role: "authenticated",
          app_metadata: { org_id: user.orgId, role: user.role },
        }),
      ]
    );
    return await fn(pgClient);
  } finally {
    await pgClient.query("ROLLBACK;");
  }
}
