import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import { integrationsRepository } from "../repository/integrationsRepository";
import {
  createApiKeyUseCase,
  createIncomingWebhookUseCase,
  createWebhookEndpointUseCase,
  listApiKeysUseCase,
  replayWebhookDeliveryUseCase,
  revokeApiKeyUseCase,
  upsertIntegrationConnectionUseCase,
} from "../usecases/integrationsUsecases";

const createApiKeySchema = z
  .object({
    name: z.string().min(1).max(100),
    scopes: z
      .array(z.enum(["tasks:read", "tasks:write", "projects:read", "projects:write", "*"]))
      .min(1),
    expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  })
  .strict();

const createWebhookSchema = z
  .object({
    mode: z.enum(["outgoing", "incoming"]).default("outgoing"),
    name: z.string().min(1).max(100),
    url: z.string().url().optional(),
    events: z.array(z.string().max(60)).default(["task.created", "task.updated"]),
    projectId: z.string().uuid().nullable().optional(),
  })
  .strict();

const replaySchema = z
  .object({
    deliveryId: z.string().uuid(),
  })
  .strict();

const integrationSchema = z
  .object({
    provider: z.enum([
      "slack",
      "google_calendar",
      "github",
      "gitlab",
      "figma",
      "google_drive",
      "email_to_task",
    ]),
    configJson: z.record(z.unknown()).default({}),
    secretTokens: z.record(z.unknown()).nullable().optional(),
  })
  .strict();

export const integrationsController = {
  async listApiKeys() {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "public_api");
    return await listApiKeysUseCase(context);
  },

  async createApiKey(body: unknown) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "public_api");
    const rl = await checkRateLimit(`apikeys:${context.orgId}:${context.userId}`, 20, 60);
    if (!rl.success) throw new RateLimitError("Too many API key operations.", rl.resetInSeconds);
    const parsed = createApiKeySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid API key payload.");
    }
    return await createApiKeyUseCase(context, parsed.data);
  },

  async revokeApiKey(keyId: string) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "public_api");
    await revokeApiKeyUseCase(context, keyId);
    return { revoked: true };
  },

  async listWebhooks() {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "outgoing_webhooks");
    const [endpoints, deliveries] = await Promise.all([
      integrationsRepository.listWebhookEndpoints(context.orgId),
      integrationsRepository.listWebhookDeliveries(context.orgId),
    ]);
    return { endpoints, deliveries };
  },

  async createWebhook(body: unknown) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "outgoing_webhooks");
    const parsed = createWebhookSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid webhook payload.");
    }
    if (parsed.data.mode === "incoming") {
      return await createIncomingWebhookUseCase(context, {
        name: parsed.data.name,
        projectId: parsed.data.projectId,
      });
    }
    if (!parsed.data.url) {
      throw new ValidationError("URL is required for outgoing webhooks.");
    }
    return await createWebhookEndpointUseCase(context, {
      name: parsed.data.name,
      url: parsed.data.url,
      events: parsed.data.events,
    });
  },

  async deleteWebhookEndpoint(endpointId: string) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "outgoing_webhooks");
    await integrationsRepository.softDeleteWebhookEndpoint(endpointId, context.orgId);
    return { deleted: true };
  },

  async replayDelivery(body: unknown) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "outgoing_webhooks");
    const parsed = replaySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid replay payload.");
    }
    return await replayWebhookDeliveryUseCase(context, parsed.data.deliveryId);
  },

  async listConnections() {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "integrations_hub");
    return await integrationsRepository.listConnections(context.orgId);
  },

  async upsertConnection(body: unknown) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "integrations_hub");
    const parsed = integrationSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid integration payload.");
    }
    return await upsertIntegrationConnectionUseCase(context, parsed.data);
  },

  async deleteConnection(connectionId: string) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "integrations_hub");
    await integrationsRepository.softDeleteConnection(connectionId, context.orgId);
    return { deleted: true };
  },
};
