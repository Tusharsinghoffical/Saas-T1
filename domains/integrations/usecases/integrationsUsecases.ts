import * as crypto from "crypto";
import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { isOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { taskRepository } from "@/domains/tasks";
import {
  decryptSecret,
  encryptSecret,
  generateScopedApiKey,
  hashToken,
  signWebhookPayload,
} from "../entities/CryptoVault";
import {
  assertSafeOutboundWebhookUrl,
  validateWebhookUrlStructure,
} from "../entities/SsrfGuard";
import {
  IIntegrationsRepository,
  IntegrationProvider,
  WebhookDeliveryRecord,
  WebhookEndpointRecord,
  integrationsRepository,
} from "../repository/integrationsRepository";

const MAX_WEBHOOK_ATTEMPTS = 5;

export async function authenticatePublicApiKeyUseCase(
  authHeader: string | null,
  requiredScope: string,
  repo: IIntegrationsRepository = integrationsRepository
): Promise<RequestContext> {
  if (!authHeader || !authHeader.startsWith("Bearer tq_live_")) {
    throw new UnauthorizedError("Missing or invalid Bearer API key.");
  }
  const rawKey = authHeader.slice(7).trim();
  const keyHash = hashToken(rawKey);
  const record = await repo.findActiveApiKeyByHash(keyHash);
  if (!record) {
    throw new UnauthorizedError("Invalid, expired, or revoked API key.");
  }

  const enabled = await isOrgFeatureEnabledUseCase(record.orgId, "public_api");
  if (!enabled) {
    throw new ForbiddenError("Public API feature flag is disabled for this organization.");
  }

  if (
    !record.scopes.includes("*") &&
    !record.scopes.includes(requiredScope)
  ) {
    throw new ForbiddenError(`API key lacks required scope '${requiredScope}'.`);
  }

  await repo.touchApiKeyLastUsed(record.id, record.orgId).catch(() => {});

  return {
    userId: record.id,
    orgId: record.orgId,
    role: "admin",
    email: `api-key:${record.keyPrefix}@tasq-one.local`,
  };
}

export async function listApiKeysUseCase(
  context: RequestContext,
  repo: IIntegrationsRepository = integrationsRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Admins can manage Public API keys.");
  }
  return await repo.listApiKeys(context.orgId);
}

export async function createApiKeyUseCase(
  context: RequestContext,
  input: { name: string; scopes: string[]; expiresInDays?: number | null },
  repo: IIntegrationsRepository = integrationsRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Admins can create Public API keys.");
  }
  const { rawKey, keyPrefix, keyHash } = generateScopedApiKey();
  const expiresAt = input.expiresInDays
    ? new Date(Date.now() + input.expiresInDays * 86400000).toISOString()
    : null;

  const created = await repo.createApiKey({
    orgId: context.orgId,
    name: input.name.trim(),
    keyPrefix,
    keyHash,
    scopes: input.scopes,
    expiresAt,
    createdBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "api_key.created",
    entity: "api_keys",
    entityId: created.id,
    diff: { name: created.name, scopes: created.scopes, keyPrefix },
  });

  return { key: created, rawKey };
}

export async function revokeApiKeyUseCase(
  context: RequestContext,
  keyId: string,
  repo: IIntegrationsRepository = integrationsRepository
): Promise<void> {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Admins can revoke Public API keys.");
  }
  await repo.revokeApiKey(keyId, context.orgId);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "api_key.revoked",
    entity: "api_keys",
    entityId: keyId,
    diff: {},
  });
}

export async function createWebhookEndpointUseCase(
  context: RequestContext,
  input: { name: string; url: string; events: string[] },
  repo: IIntegrationsRepository = integrationsRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Admins can register outgoing webhooks.");
  }
  validateWebhookUrlStructure(input.url);
  await assertSafeOutboundWebhookUrl(input.url);

  const signingSecret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
  const endpoint = await repo.createWebhookEndpoint({
    orgId: context.orgId,
    name: input.name.trim(),
    url: input.url.trim(),
    secretEncrypted: encryptSecret(signingSecret),
    events: input.events,
    createdBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "webhook_endpoint.created",
    entity: "webhook_endpoints",
    entityId: endpoint.id,
    diff: { name: endpoint.name, url: endpoint.url, events: endpoint.events },
  });

  return { endpoint, signingSecret };
}

export async function deliverWebhookAttempt(
  delivery: WebhookDeliveryRecord,
  endpoint: WebhookEndpointRecord,
  repo: IIntegrationsRepository = integrationsRepository
): Promise<{ delivered: boolean; statusCode: number | null; error?: string }> {
  try {
    await assertSafeOutboundWebhookUrl(endpoint.url);
    const secret = decryptSecret(endpoint.secretEncrypted);
    const body = JSON.stringify({
      id: delivery.id,
      event: delivery.eventType,
      orgId: delivery.orgId,
      data: delivery.payload,
      timestamp: new Date().toISOString(),
    });
    const sig = signWebhookPayload(secret, body);

    const res = await fetch(endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Tasq-Signature-256": sig,
        "X-Tasq-Event": delivery.eventType,
      },
      body,
      redirect: "error",
    });

    if (res.ok) {
      await repo.updateWebhookDelivery(delivery.id, delivery.orgId, {
        status: "delivered",
        attempts: delivery.attempts + 1,
        lastStatusCode: res.status,
        lastError: null,
      });
      return { delivered: true, statusCode: res.status };
    }

    throw new Error(`HTTP ${res.status}`);
  } catch (err: any) {
    const nextAttempt = delivery.attempts + 1;
    const isDeadLetter = nextAttempt >= MAX_WEBHOOK_ATTEMPTS;
    const backoffSeconds = Math.min(3600, Math.pow(2, nextAttempt) * 30);
    await repo.updateWebhookDelivery(delivery.id, delivery.orgId, {
      status: isDeadLetter ? "dead_letter" : "pending",
      attempts: nextAttempt,
      nextRetryAt: new Date(Date.now() + backoffSeconds * 1000).toISOString(),
      lastError: err?.message || "Webhook delivery failed",
    });
    return {
      delivered: false,
      statusCode: null,
      error: err?.message || "Webhook delivery failed",
    };
  }
}

export async function replayWebhookDeliveryUseCase(
  context: RequestContext,
  deliveryId: string,
  repo: IIntegrationsRepository = integrationsRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Admins can replay webhook deliveries.");
  }
  const pair = await repo.getDeliveryWithEndpoint(deliveryId, context.orgId);
  if (!pair) throw new NotFoundError("Webhook delivery not found.");
  return await deliverWebhookAttempt(pair.delivery, pair.endpoint, repo);
}

export async function runWebhookRetriesCronUseCase(
  repo: IIntegrationsRepository = integrationsRepository
) {
  const due = await repo.listDueWebhookDeliveries();
  let delivered = 0;
  for (const item of due) {
    const enabled = await isOrgFeatureEnabledUseCase(
      item.delivery.orgId,
      "outgoing_webhooks"
    );
    if (!enabled) continue;
    const res = await deliverWebhookAttempt(item.delivery, item.endpoint, repo);
    if (res.delivered) delivered++;
  }
  return { processed: due.length, delivered };
}

export async function createIncomingWebhookUseCase(
  context: RequestContext,
  input: { name: string; projectId?: string | null },
  repo: IIntegrationsRepository = integrationsRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Admins can create incoming webhook tokens.");
  }
  const rawToken = `tqin_${crypto.randomBytes(24).toString("hex")}`;
  const created = await repo.createIncomingWebhookToken({
    orgId: context.orgId,
    projectId: input.projectId ?? null,
    name: input.name.trim(),
    tokenHash: hashToken(rawToken),
    createdBy: context.userId,
  });
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "incoming_webhook.created",
    entity: "incoming_webhook_tokens",
    entityId: created.id,
    diff: { name: created.name },
  });
  return { webhook: created, rawToken };
}

export async function ingestIncomingWebhookUseCase(
  rawToken: string,
  payload: { title?: string; description?: string; priority?: string },
  repo: IIntegrationsRepository = integrationsRepository
) {
  const match = await repo.findIncomingWebhookByHash(hashToken(rawToken));
  if (!match) {
    throw new UnauthorizedError("Invalid or revoked incoming webhook token.");
  }
  const enabled = await isOrgFeatureEnabledUseCase(match.orgId, "outgoing_webhooks");
  if (!enabled) {
    throw new ForbiddenError("Webhooks feature flag is disabled for this organization.");
  }
  const title = (payload.title || "").trim();
  if (!title) {
    throw new ValidationError("Incoming webhook payload must include 'title'.");
  }
  const prio = ["low", "medium", "high", "urgent"].includes(payload.priority || "")
    ? (payload.priority as any)
    : "medium";

  const created = await taskRepository.createTask(match.orgId, "", {
    title: title.slice(0, 200),
    description: payload.description?.slice(0, 2000) || null,
    priority: prio,
    status: "pending",
    projectId: match.projectId,
  });
  return created;
}

export async function upsertIntegrationConnectionUseCase(
  context: RequestContext,
  input: {
    provider: IntegrationProvider;
    configJson: Record<string, unknown>;
    secretTokens?: Record<string, unknown> | null;
  },
  repo: IIntegrationsRepository = integrationsRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Admins can manage workspace integrations.");
  }
  const encryptedTokens = input.secretTokens
    ? encryptSecret(JSON.stringify(input.secretTokens))
    : null;

  const conn = await repo.upsertConnection({
    orgId: context.orgId,
    provider: input.provider,
    configJson: input.configJson,
    encryptedTokens,
    createdBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "integration.connected",
    entity: "integration_connections",
    entityId: conn.id,
    diff: { provider: conn.provider },
  });

  return conn;
}
