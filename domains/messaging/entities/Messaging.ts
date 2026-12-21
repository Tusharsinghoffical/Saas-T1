/**
 * Pure Domain Entity: Team Chat, Guest Confinement & Message Rules
 * ZERO framework, database, or I/O imports.
 */

export type ChannelType = "public" | "private" | "project" | "team" | "dm" | "group_dm";

export interface Channel {
  id: string;
  orgId: string;
  name: string;
  topic?: string | null;
  channelType: ChannelType;
  projectId?: string | null;
  teamId?: string | null;
  isArchived: boolean;
  retentionDays?: number | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  orgId: string;
  channelId: string;
  parentMessageId?: string | null;
  senderId?: string | null;
  senderName?: string | null;
  body: string;
  attachmentsJson: Array<{ fileName: string; fileUrl: string }>;
  linkedTaskId?: string | null;
  isPinned: boolean;
  editedAt?: string | null;
  createdAt: string;
  reactions?: Array<{ emoji: string; userId: string }>;
}

export interface GuestInvitation {
  id: string;
  orgId: string;
  email: string;
  channelIds: string[];
  projectIds: string[];
  expiresAt: string;
  revokedAt?: string | null;
  createdAt: string;
}

export const MESSAGING_LIMITS = {
  MAX_MESSAGE_LENGTH: 4000,
  MAX_CHANNEL_NAME_LENGTH: 80,
  MAX_MESSAGES_PER_MIN: 30,
  MAX_CHANNELS_PER_ORG: 200,
} as const;

export function sanitizeMessageBody(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    throw new Error("Message body cannot be empty.");
  }
  if (trimmed.length > MESSAGING_LIMITS.MAX_MESSAGE_LENGTH) {
    throw new Error(
      `Message exceeds maximum length of ${MESSAGING_LIMITS.MAX_MESSAGE_LENGTH} characters.`
    );
  }
  // Strip raw <script> tags defensively until fixed point
  let cleaned = trimmed;
  let prev: string;
  do {
    prev = cleaned;
    cleaned = cleaned.replace(/<\s*\/?\s*script[^>]*>/gi, "");
  } while (cleaned !== prev);
  return cleaned;
}

export function extractMentionedHandles(body: string): string[] {
  const matches = body.match(/@([a-zA-Z0-9_.-]{2,40})/g) || [];
  return Array.from(new Set(matches.map((m) => m.slice(1).toLowerCase())));
}

export function canRoleAccessChannel(params: {
  role: string;
  channelType: ChannelType;
  isMember: boolean;
  guestExpired?: boolean;
}): boolean {
  if (params.role === "guest") {
    if (params.guestExpired) return false;
    return params.isMember;
  }
  if (params.channelType === "public") return true;
  return params.isMember || params.role === "admin";
}

export function isGuestInvitationActive(
  inv: Pick<GuestInvitation, "expiresAt" | "revokedAt">,
  now: Date = new Date()
): boolean {
  if (inv.revokedAt) return false;
  return new Date(inv.expiresAt).getTime() > now.getTime();
}
