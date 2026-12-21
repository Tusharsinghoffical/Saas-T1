import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";

export interface IServiceDeskRepository {
  listQueues(orgId: string): Promise<any[]>;
  getQueueById(queueId: string, orgId: string): Promise<any | null>;
  createQueue(input: {
    orgId: string;
    name: string;
    slaPolicyJson: Record<string, number>;
    cannedResponsesJson: Array<{ title: string; body: string }>;
    createdBy: string;
  }): Promise<any>;

  listRequests(orgId: string, requesterFilterId?: string): Promise<any[]>;
  getRequestById(requestId: string, orgId: string): Promise<any | null>;
  createRequest(input: {
    orgId: string;
    queueId: string;
    requesterId: string;
    subject: string;
    description: string;
    priority: "low" | "medium" | "high" | "urgent";
    slaDueAt: string;
  }): Promise<any>;
  updateRequestStatus(
    requestId: string,
    orgId: string,
    status: "open" | "in_progress" | "resolved" | "closed"
  ): Promise<any>;

  listComments(requestId: string, orgId: string, includeInternal: boolean): Promise<any[]>;
  addComment(input: {
    orgId: string;
    requestId: string;
    authorId: string;
    body: string;
    isInternal: boolean;
  }): Promise<any>;
  softDeleteRequest(requestId: string, orgId: string): Promise<void>;
  softDeleteQueue(queueId: string, orgId: string): Promise<void>;
}

export class SupabaseServiceDeskRepository implements IServiceDeskRepository {
  async listQueues(orgId: string): Promise<any[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("service_queues") as any)
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) throw new Error(`Failed to list queues: ${error.message}`);
    return data ?? [];
  }

  async getQueueById(queueId: string, orgId: string): Promise<any | null> {
    const admin = createServerDbClient();
    const { data } = await (admin.from("service_queues") as any)
      .select("*")
      .eq("id", queueId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ?? null;
  }

  async createQueue(input: {
    orgId: string;
    name: string;
    slaPolicyJson: Record<string, number>;
    cannedResponsesJson: Array<{ title: string; body: string }>;
    createdBy: string;
  }): Promise<any> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("service_queues") as any)
      .insert({
        org_id: input.orgId,
        name: input.name,
        sla_policy_json: input.slaPolicyJson,
        canned_responses_json: input.cannedResponsesJson,
        created_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Failed to create queue: ${error?.message}`);
    return data;
  }

  async listRequests(orgId: string, requesterFilterId?: string): Promise<any[]> {
    const admin = createServerDbClient();
    let q = (admin.from("service_requests") as any)
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100);
    if (requesterFilterId) {
      q = q.eq("requester_id", requesterFilterId);
    }
    const { data, error } = await q;
    if (error) throw new Error(`Failed to list service requests: ${error.message}`);
    return data ?? [];
  }

  async getRequestById(requestId: string, orgId: string): Promise<any | null> {
    const admin = createServerDbClient();
    const { data } = await (admin.from("service_requests") as any)
      .select("*")
      .eq("id", requestId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ?? null;
  }

  async createRequest(input: {
    orgId: string;
    queueId: string;
    requesterId: string;
    subject: string;
    description: string;
    priority: "low" | "medium" | "high" | "urgent";
    slaDueAt: string;
  }): Promise<any> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("service_requests") as any)
      .insert({
        org_id: input.orgId,
        queue_id: input.queueId,
        requester_id: input.requesterId,
        subject: input.subject,
        description: input.description,
        priority: input.priority,
        sla_due_at: input.slaDueAt,
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Failed to submit request: ${error?.message}`);
    return data;
  }

  async updateRequestStatus(
    requestId: string,
    orgId: string,
    status: "open" | "in_progress" | "resolved" | "closed"
  ): Promise<any> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("service_requests") as any)
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", requestId)
      .eq("org_id", orgId)
      .select()
      .single();
    if (error || !data) throw new Error(`Failed to update request status: ${error?.message}`);
    return data;
  }

  async listComments(
    requestId: string,
    orgId: string,
    includeInternal: boolean
  ): Promise<any[]> {
    const admin = createServerDbClient();
    let q = (admin.from("service_request_comments") as any)
      .select("*")
      .eq("org_id", orgId)
      .eq("request_id", requestId)
      .order("created_at", { ascending: true });
    if (!includeInternal) {
      q = q.eq("is_internal", false);
    }
    const { data, error } = await q;
    if (error) throw new Error(`Failed to list request comments: ${error.message}`);
    return data ?? [];
  }

  async addComment(input: {
    orgId: string;
    requestId: string;
    authorId: string;
    body: string;
    isInternal: boolean;
  }): Promise<any> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("service_request_comments") as any)
      .insert({
        org_id: input.orgId,
        request_id: input.requestId,
        author_id: input.authorId,
        body: input.body,
        is_internal: input.isInternal,
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Failed to add request comment: ${error?.message}`);
    return data;
  }

  async softDeleteRequest(requestId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin.from("service_requests") as any)
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", requestId)
      .eq("org_id", orgId);
    if (error) throw new Error(`Failed to delete request: ${error.message}`);
  }

  async softDeleteQueue(queueId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin.from("service_queues") as any)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", queueId)
      .eq("org_id", orgId);
    if (error) throw new Error(`Failed to delete queue: ${error.message}`);
  }
}

export const serviceDeskRepository = new SupabaseServiceDeskRepository();
