import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  canRoleAccessChannel,
  extractMentionedHandles,
  isGuestInvitationActive,
  sanitizeMessageBody,
} from "@/domains/messaging/entities/Messaging";
import {
  convertMessageToTaskUseCase,
  createChannelUseCase,
  sendMessageUseCase,
} from "@/domains/messaging/usecases/messagingUsecases";
import { ForbiddenError } from "@/shared/errors/domainErrors";

vi.mock("@/domains/activity", () => ({
  recordActivityLogUseCase: vi.fn(async () => {}),
}));

describe("Phase 5 Team Chat & Guest Confinement — Domain & Security Suites", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sanitizes script tags, enforces message length, and extracts @mentions", () => {
    const clean = sanitizeMessageBody("Hello @alice and @bob <script>alert(1)</script>");
    expect(clean).not.toContain("<script>");
    expect(extractMentionedHandles(clean)).toEqual(["alice", "bob"]);
    expect(() => sanitizeMessageBody("   ")).toThrow();
    expect(() => sanitizeMessageBody("x".repeat(4001))).toThrow();
  });

  it("enforces guest channel isolation and expiration", () => {
    expect(
      canRoleAccessChannel({
        role: "guest",
        channelType: "public",
        isMember: false,
      })
    ).toBe(false);

    expect(
      canRoleAccessChannel({
        role: "guest",
        channelType: "private",
        isMember: true,
        guestExpired: false,
      })
    ).toBe(true);

    expect(
      canRoleAccessChannel({
        role: "guest",
        channelType: "private",
        isMember: true,
        guestExpired: true,
      })
    ).toBe(false);

    expect(
      isGuestInvitationActive({
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        revokedAt: null,
      })
    ).toBe(false);
  });

  it("blocks guests from creating channels, converting messages to tasks, or posting in non-invited channels", async () => {
    const mockRepo: any = {
      getChannelById: vi.fn(async () => ({
        id: "ch-1",
        orgId: "org-1",
        channelType: "public",
        isArchived: false,
      })),
      isChannelMember: vi.fn(async () => false),
      hasActiveGuestAccess: vi.fn(async () => true),
      createMessage: vi.fn(),
    };

    const guestCtx = {
      userId: "g1",
      orgId: "org-1",
      role: "guest" as const,
      email: "guest@partner.com",
    };

    await expect(
      createChannelUseCase(guestCtx, { name: "illegal", channelType: "public" }, mockRepo)
    ).rejects.toThrow(ForbiddenError);

    await expect(
      convertMessageToTaskUseCase(guestCtx, "msg-1", mockRepo)
    ).rejects.toThrow(ForbiddenError);

    await expect(
      sendMessageUseCase(guestCtx, { channelId: "ch-1", body: "Hi" }, mockRepo)
    ).rejects.toThrow(ForbiddenError);
    expect(mockRepo.createMessage).not.toHaveBeenCalled();
  });
});
