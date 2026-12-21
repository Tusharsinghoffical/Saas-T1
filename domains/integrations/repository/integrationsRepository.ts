import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";

export type IntegrationProvider =
  | "slack"
  | "google_calendar"
  | "github"
  | "gitlab"
  | "figma"
  | "google_drive"
  | "email_to_task";

export interface ApiKeyRecord {
  id: string;
  orgId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface WebhookEndpointRecord {
  id: string;
  orgId: string;
  name: string;
  url: string;
  secretEncrypted: string;
  events: string[];
  isActive: boolean;
  createdAt: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  orgId: string;
  endpointId: string;
  eventType: string;
  payload: Record<string, unknown>;
  status: "pending" | "delivered" | "dead_letter";
  attempts: number;
  nextRetryAt: string;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: string;
}

export interface IntegrationConnectionRecord {
  id: string;
  orgId: string;
  provider: IntegrationProvider;
  configJson: Record<string, unknown>;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IIntegrationsRepository {
  listApiKeys(orgId: string): Promise<ApiKeyRecord[]>;
  createApiKey(input: {
    orgId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    scopes: string[];
    expiresAt?: string | null;
    createdBy: string;
  }): Promise<ApiKeyRecord>;
  revokeApiKey(keyId: string, orgId: string): Promise<void>;
  findActiveApiKeyByHash(
    keyHash: string
  ): Promise<(ApiKeyRecord & { keyHash: string }) | null>;
  touchApiKeyLastUsed(keyId: string, orgId: string): Promise<void>;

  listWebhookEndpoints(orgId: string): Promise<WebhookEndpointRecord[]>;
  createWebhookEndpoint(input: {
    orgId: string;
    name: string;
    url: string;
    secretEncrypted: string;
    events: string[];
    createdBy: string;
  }): Promise<WebhookEndpointRecord>;
  softDeleteWebhookEndpoint(endpointId: string, orgId: string): Promise<void>;
  listWebhookDeliveries(orgId: string): Promise<WebhookDeliveryRecord[]>;
  createWebhookDelivery(input: {
    orgId: string;
    endpointId: string;
    eventType: string;
    payload: Record<string, unknown>;
  }): Promise<WebhookDeliveryRecord>;
  updateWebhookDelivery(
    deliveryId: string,
    orgId: string,
    updates: Partial<{
      status: "pending" | "delivered" | "dead_letter";
      attempts: number;
      nextRetryAt: string;
      lastStatusCode: number | null;
      lastError: string | null;
    }>
  ): Promise<void>;
  getDeliveryWithEndpoint(
    deliveryId: string,
    orgId: string
  ): Promise<{ delivery: WebhookDeliveryRecord; endpoint: WebhookEndpointRecord } | null>;
  listDueWebhookDeliveries(): Promise<
    Array<{ delivery: WebhookDeliveryRecord; endpoint: WebhookEndpointRecord }>
  >;

  createIncomingWebhookToken(input: {
    orgId: string;
    projectId?: string | null;
    name: string;
    tokenHash: string;
    createdBy: string;
  }): Promise<{ id: string; name: string; projectId: string | null; createdAt: string }>;
  findIncomingWebhookByHash(
    tokenHash: string
  ): Promise<{ id: string; orgId: string; projectId: string | null } | null>;

  listConnections(orgId: string): Promise<IntegrationConnectionRecord[]>;
  upsertConnection(input: {
    orgId: string;
    provider: IntegrationProvider;
    configJson: Record<string, unknown>;
    encryptedTokens?: string | null;
    createdBy: string;
  }): Promise<IntegrationConnectionRecord>;
  softDeleteConnection(connectionId: string, orgId: string): Promise<void>;
}

function mapApiKey(r: any): ApiKeyRecord {
  return {
    id: r.id,
    orgId: r.org_id,
    name: r.name,
    keyPrefix: r.key_prefix,
    scopes: r.scopes || [],
    lastUsedAt: r.last_used_at ?? null,
    expiresAt: r.expires_at ?? null,
    revokedAt: r.revoked_at ?? null,
    createdAt: r.created_at,
  };
}

function mapEndpoint(r: any): WebhookEndpointRecord {
  return {
    id: r.id,
    orgId: r.org_id,
    name: r.name,
    url: r.url,
    secretEncrypted: r.secret_encrypted,
    events: r.events || [],
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
  };
}

function mapDelivery(r: any): WebhookDeliveryRecord {
  return {
    id: r.id,
    orgId: r.org_id,
    endpointId: r.endpoint_id,
    eventType: r.event_type,
    payload: (r.payload || {}) as Record<string, unknown>,
    status: r.status,
    attempts: Number(r.attempts || 0),
    nextRetryAt: r.next_retry_at,
    lastStatusCode: r.last_status_code ?? null,
    lastError: r.last_error ?? null,
    createdAt: r.created_at,
  };
}

export class SupabaseIntegrationsRepository implements IIntegrationsRepository {
  async listApiKeys(orgId: string): Promise<ApiKeyRecord[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("api_keys")
      .select("id, org_id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapApiKey);
  }

  async createApiKey(input: {
    orgId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    scopes: string[];
    expiresAt?: string | null;
    createdBy: string;
  }): Promise<ApiKeyRecord> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("api_keys")
      .insert({
        org_id: input.orgId,
        name: input.name,
        key_prefix: input.keyPrefix,
        key_hash: input.keyHash,
        scopes: input.scopes,
        expires_at: input.expiresAt ?? null,
        created_by: input.createdBy,
      })
      .select("id, org_id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create API key");
    return mapApiKey(data);
  }

  async revokeApiKey(keyId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", keyId)
      .eq("org_id", orgId);
  }

  async findActiveApiKeyByHash(keyHash: string) {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("api_keys")
      .select("*")
      .eq("key_hash", keyHash)
      .is("revoked_at", null)
      .maybeSingle();
    if (!data) return null;
    if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) {
      return null;
    }
    return { ...mapApiKey(data), keyHash: data.key_hash };
  }

  async touchApiKeyLastUsed(keyId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("api_keys")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", keyId)
      .eq("org_id", orgId);
  }

  async listWebhookEndpoints(orgId: string): Promise<WebhookEndpointRecord[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("webhook_endpoints")
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapEndpoint);
  }

  async createWebhookEndpoint(input: {
    orgId: string;
    name: string;
    url: string;
    secretEncrypted: string;
    events: string[];
    createdBy: string;
  }): Promise<WebhookEndpointRecord> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("webhook_endpoints")
      .insert({
        org_id: input.orgId,
        name: input.name,
        url: input.url,
        secret_encrypted: input.secretEncrypted,
        events: input.events,
        is_active: true,
        created_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create webhook endpoint");
    return mapEndpoint(data);
  }

  async softDeleteWebhookEndpoint(endpointId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("webhook_endpoints")
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq("id", endpointId)
      .eq("org_id", orgId);
  }

  async listWebhookDeliveries(orgId: string): Promise<WebhookDeliveryRecord[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("webhook_deliveries")
      .select("*")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return (data || []).map(mapDelivery);
  }

  async createWebhookDelivery(input: {
    orgId: string;
    endpointId: string;
    eventType: string;
    payload: Record<string, unknown>;
  }): Promise<WebhookDeliveryRecord> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("webhook_deliveries")
      .insert({
        org_id: input.orgId,
        endpoint_id: input.endpointId,
        event_type: input.eventType,
        payload: input.payload,
        status: "pending",
        attempts: 0,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to queue webhook delivery");
    return mapDelivery(data);
  }

  async updateWebhookDelivery(
    deliveryId: string,
    orgId: string,
    updates: Partial<{
      status: "pending" | "delivered" | "dead_letter";
      attempts: number;
      nextRetryAt: string;
      lastStatusCode: number | null;
      lastError: string | null;
    }>
  ): Promise<void> {
    const admin = createServerDbClient();
    const payload: Record<string, unknown> = {};
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.attempts !== undefined) payload.attempts = updates.attempts;
    if (updates.nextRetryAt !== undefined) payload.next_retry_at = updates.nextRetryAt;
    if (updates.lastStatusCode !== undefined) payload.last_status_code = updates.lastStatusCode;
    if (updates.lastError !== undefined) payload.last_error = updates.lastError;
    await (admin as any)
      .from("webhook_deliveries")
      .update(payload)
      .eq("id", deliveryId)
      .eq("org_id", orgId);
  }

  async getDeliveryWithEndpoint(deliveryId: string, orgId: string) {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("webhook_deliveries")
      .select("*, webhook_endpoints!inner(*)")
      .eq("id", deliveryId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (!data) return null;
    return {
      delivery: mapDelivery(data),
      endpoint: mapEndpoint(data.webhook_endpoints),
    };
  }

  async listDueWebhookDeliveries() {
    const admin = createServerDbClient();
    const nowIso = new Date().toISOString();
    const { data } = await (admin as any)
      .from("webhook_deliveries")
      .select("*, webhook_endpoints!inner(*)")
      .eq("status", "pending")
      .eq("webhook_endpoints.is_active", true)
      .is("webhook_endpoints.deleted_at", null)
      .lte("next_retry_at", nowIso)
      .limit(50);
    return (data || []).map((r: any) => ({
      delivery: mapDelivery(r),
      endpoint: mapEndpoint(r.webhook_endpoints),
    }));
  }

  async createIncomingWebhookToken(input: {
    orgId: string;
    projectId?: string | null;
    name: string;
    tokenHash: string;
    createdBy: string;
  }) {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("incoming_webhook_tokens")
      .insert({
        org_id: input.orgId,
        project_id: input.projectId ?? null,
        name: input.name,
        token_hash: input.tokenHash,
        created_by: input.createdBy,
      })
      .select("id, name, project_id, created_at")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create incoming token");
    return {
      id: data.id,
      name: data.name,
      projectId: data.project_id ?? null,
      createdAt: data.created_at,
    };
  }

  async findIncomingWebhookByHash(tokenHash: string) {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("incoming_webhook_tokens")
      .select("id, org_id, project_id")
      .eq("token_hash", tokenHash)
      .eq("is_active", true)
      .is("deleted_at", null)
      .maybeSingle();
    if (!data) return null;
    return { id: data.id, orgId: data.org_id, projectId: data.project_id ?? null };
  }

  async listConnections(orgId: string): Promise<IntegrationConnectionRecord[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("integration_connections")
      .select("id, org_id, provider, config_json, is_active, created_at, updated_at")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      id: r.id,
      orgId: r.org_id,
      provider: r.provider,
      configJson: (r.config_json || {}) as Record<string, unknown>,
      isActive: Boolean(r.is_active),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  async upsertConnection(input: {
    orgId: string;
    provider: IntegrationProvider;
    configJson: Record<string, unknown>;
    encryptedTokens?: string | null;
    createdBy: string;
  }): Promise<IntegrationConnectionRecord> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("integration_connections")
      .insert({
        org_id: input.orgId,
        provider: input.provider,
        config_json: input.configJson,
        encrypted_tokens: input.encryptedTokens ?? null,
        is_active: true,
        created_by: input.createdBy,
      })
      .select("id, org_id, provider, config_json, is_active, created_at, updated_at")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to save integration connection");
    return {
      id: data.id,
      orgId: data.org_id,
      provider: data.provider,
      configJson: (data.config_json || {}) as Record<string, unknown>,
      isActive: Boolean(data.is_active),
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  }

  async softDeleteConnection(connectionId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("integration_connections")
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq("id", connectionId)
      .eq("org_id", orgId);
  }
}

export const integrationsRepository = new SupabaseIntegrationsRepository();
