import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  setupMocks,
  resetMocks,
  mockUserFindUnique,
  mockUserCreate,
  mockIssueSetupTokenForUser,
  mockInviteLimit,
  mockGetStaffInviteRateLimiter,
  mockInviteGlobalLimit,
  mockGetStaffInviteGlobalRateLimiter,
  mockEmailSend,
  mockLoggerError,
} from "./test-utils";
import { createAuditLog } from "@/lib/services/audit-service";
import {
  ValidationError,
  RateLimitError,
  ConflictError,
} from "@/lib/errors";

// Setup mocks before importing services
setupMocks();

// Imported from the index so the path stays stable when resendInvite moves.
import {
  inviteStaff,
  resendInvite,
  NotFoundError,
  BusinessRuleError,
} from "@/lib/services/staff";

const ALLOWLIST_MESSAGE =
  "Recipient email domain is not allowed on this deployment.";
const LIMIT_MESSAGE = "Too many staff invites. Try again later.";

const pendingInvitee = (email = "invitee@hotel.test") => ({
  id: "u1",
  email,
  firstName: "Ivy",
  isActive: false,
  setupPending: true,
});

// A send held open until the test resolves it.
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Lets every already-queued microtask and zero-delay timer run.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// Every way the send can fail: a rejected Error, a synchronous throw, a
// rejection that is not an Error, and the abort the transport raises on timeout.
type FailureCase = {
  label: string;
  error: unknown;
  arrange: (error: unknown) => void;
};
const failureCases: FailureCase[] = [
  {
    label: "a rejected Error",
    error: new Error("smtp down"),
    arrange: (error) => mockEmailSend.mockRejectedValue(error),
  },
  {
    label: "a synchronous throw",
    error: new Error("transport exploded"),
    arrange: (error) =>
      mockEmailSend.mockImplementation(() => {
        throw error;
      }),
  },
  {
    label: "a rejection that is a string",
    error: "smtp down",
    arrange: (error) => mockEmailSend.mockRejectedValue(error),
  },
  {
    label: "a TimeoutError DOMException",
    error: new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError"
    ),
    arrange: (error) => mockEmailSend.mockRejectedValue(error),
  },
];

describe("Staff invites", () => {
  const originalAllowlist = process.env.INVITE_DOMAIN_ALLOWLIST;

  beforeEach(() => {
    vi.clearAllMocks();
    resetMocks();
    process.env.INVITE_DOMAIN_ALLOWLIST = "hotel.test";
  });

  afterEach(() => {
    if (originalAllowlist === undefined) {
      delete process.env.INVITE_DOMAIN_ALLOWLIST;
    } else {
      process.env.INVITE_DOMAIN_ALLOWLIST = originalAllowlist;
    }
  });

  // ============================================================
  // inviteStaff
  // ============================================================
  describe("inviteStaff", () => {
    const input = {
      firstName: "Jane",
      lastName: "Smith",
      email: "jane@hotel.test",
      role: "STAFF" as const,
    };
    // The staffSelectFieldsMinimal shape, which is what the create call returns.
    const created = {
      id: "new-staff",
      firstName: "Jane",
      lastName: "Smith",
      email: "jane@hotel.test",
      role: "STAFF",
      isActive: false,
      setupPending: true,
      createdAt: new Date("2024-01-01T00:00:00.000Z"),
      updatedAt: new Date("2024-01-01T00:00:00.000Z"),
    };
    const RESPONSE_KEYS = [
      "createdAt",
      "email",
      "firstName",
      "id",
      "inviteEmailSent",
      "isActive",
      "lastName",
      "role",
      "setupPending",
      "updatedAt",
    ];

    beforeEach(() => {
      mockUserFindUnique.mockResolvedValue(null);
      mockUserCreate.mockResolvedValue(created);
      mockIssueSetupTokenForUser.mockResolvedValue("raw-setup-token");
    });

    it("T8: creates the staff, awaits one send, and mails the invite to the staff email", async () => {
      const result = await inviteStaff(input, "gm-1");

      expect(result).toEqual({ ...created, inviteEmailSent: true });
      expect(mockUserCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: "jane@hotel.test",
            firstName: "Jane",
            lastName: "Smith",
            setupPending: true,
          }),
        })
      );
      expect(mockEmailSend).toHaveBeenCalledTimes(1);
      const sent = mockEmailSend.mock.calls[0][0];
      expect(sent.to).toBe("jane@hotel.test");
      expect(sent.subject).toEqual(expect.any(String));
      expect(sent.text).toContain("Hi Jane");
      expect(sent.text).toContain("raw-setup-token");
      expect(sent.html).toContain("raw-setup-token");
    });

    it("U8: inviteStaff binds the token to the created row that it emails", async () => {
      await inviteStaff(input, "gm-1");

      expect(mockIssueSetupTokenForUser).toHaveBeenCalledWith(created);
      expect(mockEmailSend.mock.calls[0][0].to).toBe(
        mockIssueSetupTokenForUser.mock.calls[0][0].email
      );
    });

    it("AC3: a successful send answers inviteEmailSent true and never logs an error", async () => {
      const result = await inviteStaff(input, "gm-1");

      expect(result.inviteEmailSent).toBe(true);
      expect(mockLoggerError).not.toHaveBeenCalled();
    });

    it("AC3: does not resolve until the send has finished", async () => {
      const send = deferred<void>();
      mockEmailSend.mockReturnValue(send.promise);
      let settled = false;

      const call = inviteStaff(input, "gm-1").then((value) => {
        settled = true;
        return value;
      });

      await vi.waitFor(() => expect(mockEmailSend).toHaveBeenCalledTimes(1));
      await flush();
      expect(settled).toBe(false);

      send.resolve();
      const result = await call;

      expect(settled).toBe(true);
      expect(result.inviteEmailSent).toBe(true);
    });

    it("AC3: does not resolve until a send that then fails has finished, and then reports false", async () => {
      const send = deferred<void>();
      const mailError = new Error("late failure");
      mockEmailSend.mockReturnValue(send.promise);
      let settled = false;

      const call = inviteStaff(input, "gm-1").then((value) => {
        settled = true;
        return value;
      });

      await vi.waitFor(() => expect(mockEmailSend).toHaveBeenCalledTimes(1));
      await flush();
      expect(settled).toBe(false);
      expect(mockLoggerError).not.toHaveBeenCalled();

      send.reject(mailError);
      const result = await call;

      expect(result.inviteEmailSent).toBe(false);
      expect(mockLoggerError).toHaveBeenCalledTimes(1);
    });

    describe.each(failureCases)("AC1: a failed send ($label)", (failure) => {
      beforeEach(() => {
        failure.arrange(failure.error);
      });

      it("keeps the staff member, resolves with inviteEmailSent false and throws nothing", async () => {
        const result = await inviteStaff(input, "gm-1");

        expect(result).toEqual({ ...created, inviteEmailSent: false });
        expect(mockUserCreate).toHaveBeenCalledTimes(1);
      });

      it("logs once with the message as before, the original error and only the staff id", async () => {
        await inviteStaff(input, "gm-1");

        expect(mockLoggerError).toHaveBeenCalledTimes(1);
        const [message, logged, context] = mockLoggerError.mock.calls[0];
        expect(message).toBe("Failed to send staff invite email");
        // The error arrives unwrapped, so its name (TimeoutError) reaches the log.
        expect(logged).toBe(failure.error);
        expect(context).toStrictEqual({ staffId: "new-staff" });
      });
    });

    it("C1.3: a failed send runs create, token, one audit row, then the send, and adds no second audit row", async () => {
      mockEmailSend.mockRejectedValue(new Error("smtp down"));

      await inviteStaff(input, "gm-1");

      expect(createAuditLog).toHaveBeenCalledTimes(1);
      expect(createAuditLog).toHaveBeenCalledWith(
        "gm-1",
        "STAFF_CREATED",
        "STAFF",
        "new-staff",
        expect.any(Object)
      );
      const order = [
        mockUserCreate.mock.invocationCallOrder[0],
        mockIssueSetupTokenForUser.mock.invocationCallOrder[0],
        vi.mocked(createAuditLog).mock.invocationCallOrder[0],
        mockEmailSend.mock.invocationCallOrder[0],
      ];
      expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it("C1.4: does not send when the audit write rejects", async () => {
      const auditError = new Error("audit down");
      vi.mocked(createAuditLog).mockRejectedValueOnce(auditError);

      await expect(inviteStaff(input, "gm-1")).rejects.toBe(auditError);

      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("C1.4: does not send when issuing the setup token rejects", async () => {
      const tokenError = new Error("token store down");
      mockIssueSetupTokenForUser.mockRejectedValue(tokenError);

      await expect(inviteStaff(input, "gm-1")).rejects.toBe(tokenError);

      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("C1.5: a failed send keeps the limiter units it spent and refunds none", async () => {
      const refund = vi.fn();
      mockGetStaffInviteRateLimiter.mockReturnValue({
        limit: mockInviteLimit,
        resetUsedTokens: refund,
      });
      mockGetStaffInviteGlobalRateLimiter.mockReturnValue({
        limit: mockInviteGlobalLimit,
        resetUsedTokens: refund,
      });
      mockEmailSend.mockRejectedValue(new Error("smtp down"));

      await inviteStaff(input, "gm-1");

      expect(mockInviteLimit).toHaveBeenCalledTimes(1);
      expect(mockInviteGlobalLimit).toHaveBeenCalledTimes(1);
      expect(refund).not.toHaveBeenCalled();
    });

    it("C1.6: the result has exactly the minimal row keys plus inviteEmailSent, with no token, wrapper or _count", async () => {
      const result = await inviteStaff(input, "gm-1");

      expect(Object.keys(result).sort()).toEqual(RESPONSE_KEYS);
      expect(result).not.toHaveProperty("setupToken");
      expect(result).not.toHaveProperty("staff");
      expect(result).not.toHaveProperty("_count");
    });

    it("C1.6: after a failed send the result still has exactly those keys and carries neither the token nor the transport's error text", async () => {
      mockEmailSend.mockRejectedValue(
        new Error("Resend request failed (403): only owner@secret.example")
      );

      const result = await inviteStaff(input, "gm-1");

      expect(Object.keys(result).sort()).toEqual(RESPONSE_KEYS);
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain("raw-setup-token");
      expect(serialized).not.toContain("owner@secret.example");
      expect(serialized).not.toContain("Resend request failed");
    });

    it("C4.4: what logger.error receives carries no token or message body", async () => {
      mockEmailSend.mockRejectedValue(new Error("smtp down"));

      await inviteStaff(input, "gm-1");

      const serialized = JSON.stringify(mockLoggerError.mock.calls);
      expect(serialized).not.toContain("raw-setup-token");
      expect(serialized).not.toContain("Hi Jane");
    });

    it("T6: refuses a recipient outside the allowlist before the limiter: nothing created, no email", async () => {
      const result = inviteStaff(
        { ...input, email: "attacker@evil.example" },
        "gm-1"
      );

      await expect(result).rejects.toThrow(ValidationError);
      await expect(result).rejects.toMatchObject({ message: ALLOWLIST_MESSAGE });
      expect(mockInviteLimit).not.toHaveBeenCalled();
      expect(mockUserCreate).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("T7: refuses past the limit: nothing created, no email", async () => {
      mockInviteLimit.mockResolvedValue({ success: false });

      const result = inviteStaff(input, "gm-1");

      await expect(result).rejects.toThrow(RateLimitError);
      await expect(result).rejects.toMatchObject({ message: LIMIT_MESSAGE });
      expect(mockUserCreate).not.toHaveBeenCalled();
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("T3: spends the invite limiter keyed by the GM's id", async () => {
      await inviteStaff(input, "gm-1");

      expect(mockInviteLimit).toHaveBeenCalledTimes(1);
      expect(mockInviteLimit).toHaveBeenCalledWith("gm-1");
    });

    it("spends the global bucket (key 'global') after the per-GM one", async () => {
      await inviteStaff(input, "gm-1");

      expect(mockInviteGlobalLimit).toHaveBeenCalledTimes(1);
      expect(mockInviteGlobalLimit).toHaveBeenCalledWith("global");
      expect(mockInviteLimit.mock.invocationCallOrder[0]).toBeLessThan(
        mockInviteGlobalLimit.mock.invocationCallOrder[0]
      );
    });

    it("refuses past the global limit: nothing created, no email", async () => {
      mockInviteGlobalLimit.mockResolvedValue({ success: false });

      const result = inviteStaff(input, "gm-1");

      await expect(result).rejects.toThrow(RateLimitError);
      await expect(result).rejects.toMatchObject({ message: LIMIT_MESSAGE });
      expect(mockInviteLimit).toHaveBeenCalledWith("gm-1");
      expect(mockUserCreate).not.toHaveBeenCalled();
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("rejects a duplicate email with ConflictError after the limiter is spent: nothing created, no email", async () => {
      mockUserFindUnique.mockResolvedValue({
        id: "existing",
        email: input.email,
      });

      await expect(inviteStaff(input, "gm-1")).rejects.toThrow(ConflictError);

      expect(mockInviteLimit).toHaveBeenCalledTimes(1);
      expect(mockInviteLimit).toHaveBeenCalledWith("gm-1");
      expect(mockUserCreate).not.toHaveBeenCalled();
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
      expect(mockLoggerError).not.toHaveBeenCalled();
    });

    it("skips the per-GM limit when it is unconfigured (global still spends)", async () => {
      mockGetStaffInviteRateLimiter.mockReturnValue(null);

      await inviteStaff(input, "gm-1");

      expect(mockInviteLimit).not.toHaveBeenCalled();
      expect(mockInviteGlobalLimit).toHaveBeenCalledTimes(1);
      expect(mockInviteGlobalLimit).toHaveBeenCalledWith("global");
      expect(mockUserCreate).toHaveBeenCalledTimes(1);
      expect(mockEmailSend).toHaveBeenCalledTimes(1);
    });

    it("T12: allows any domain when the allowlist is unset", async () => {
      delete process.env.INVITE_DOMAIN_ALLOWLIST;

      await inviteStaff({ ...input, email: "anyone@anywhere.example" }, "gm-1");

      expect(mockUserCreate).toHaveBeenCalledTimes(1);
      expect(mockEmailSend).toHaveBeenCalledTimes(1);
    });
  });

  // ============================================================
  // resendInvite (moved from staff-mutations.test.ts)
  // ============================================================
  describe("resendInvite", () => {
    it("T9: issues a fresh token, audits STAFF_INVITE_RESENT, awaits one send and answers inviteEmailSent true", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      mockIssueSetupTokenForUser.mockResolvedValue("fresh-token");

      const result = await resendInvite("u1", "manager-1");

      expect(result).toStrictEqual({ inviteEmailSent: true });
      expect(mockUserFindUnique).toHaveBeenCalledWith({
        where: { id: "u1" },
        select: expect.objectContaining({ setupPending: true }),
      });
      expect(mockIssueSetupTokenForUser).toHaveBeenCalledWith(pendingInvitee());
      expect(createAuditLog).toHaveBeenCalledWith(
        "manager-1",
        "STAFF_INVITE_RESENT",
        "STAFF",
        "u1",
        expect.any(Object)
      );
      expect(mockEmailSend).toHaveBeenCalledTimes(1);
      const sent = mockEmailSend.mock.calls[0][0];
      expect(sent.to).toBe("invitee@hotel.test");
      expect(sent.text).toContain("Hi Ivy");
      expect(sent.text).toContain("fresh-token");
    });

    it("U7: binds the token to the same {id, email} it emails", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee("bound@hotel.test"));
      mockIssueSetupTokenForUser.mockResolvedValue("fresh-token");

      await resendInvite("u1", "manager-1");

      const recipient = mockIssueSetupTokenForUser.mock.calls[0][0];
      expect(recipient).toMatchObject({ id: "u1", email: "bound@hotel.test" });
      expect(mockEmailSend.mock.calls[0][0].to).toBe(recipient.email);
    });

    it("AC3: a successful send never logs an error", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());

      await resendInvite("u1", "manager-1");

      expect(mockLoggerError).not.toHaveBeenCalled();
    });

    it("AC3: does not resolve until the send has finished", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      const send = deferred<void>();
      mockEmailSend.mockReturnValue(send.promise);
      let settled = false;

      const call = resendInvite("u1", "manager-1").then((value) => {
        settled = true;
        return value;
      });

      await vi.waitFor(() => expect(mockEmailSend).toHaveBeenCalledTimes(1));
      await flush();
      expect(settled).toBe(false);

      send.resolve();
      const result = await call;

      expect(settled).toBe(true);
      expect(result).toStrictEqual({ inviteEmailSent: true });
    });

    it("T3.3 (control): propagates a stale-recipient ConflictError with no audit and no email sent", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      const stale = new ConflictError("This account's email changed. Refresh and try again.");
      mockIssueSetupTokenForUser.mockRejectedValue(stale);

      await expect(resendInvite("u1", "manager-1")).rejects.toBe(stale);

      expect(createAuditLog).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    describe.each(failureCases)("AC2: a failed send ($label)", (failure) => {
      beforeEach(() => {
        mockUserFindUnique.mockResolvedValue(pendingInvitee());
        mockIssueSetupTokenForUser.mockResolvedValue("fresh-token");
        failure.arrange(failure.error);
      });

      it("resolves with exactly { inviteEmailSent: false }, with the token issued and one audit row written", async () => {
        const result = await resendInvite("u1", "manager-1");

        expect(result).toStrictEqual({ inviteEmailSent: false });
        expect(mockIssueSetupTokenForUser).toHaveBeenCalledTimes(1);
        expect(createAuditLog).toHaveBeenCalledTimes(1);
      });

      it("logs once with the message as before, the original error and only the staff id", async () => {
        await resendInvite("u1", "manager-1");

        expect(mockLoggerError).toHaveBeenCalledTimes(1);
        const [message, logged, context] = mockLoggerError.mock.calls[0];
        expect(message).toBe("Failed to resend staff invite email");
        expect(logged).toBe(failure.error);
        expect(context).toStrictEqual({ staffId: "u1" });
      });
    });

    it("C2.1: a failed send runs lookup, both limits, token, one audit row, then the send", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      mockEmailSend.mockRejectedValue(new Error("smtp down"));

      await resendInvite("u1", "manager-1");

      const order = [
        mockUserFindUnique.mock.invocationCallOrder[0],
        mockInviteLimit.mock.invocationCallOrder[0],
        mockInviteGlobalLimit.mock.invocationCallOrder[0],
        mockIssueSetupTokenForUser.mock.invocationCallOrder[0],
        vi.mocked(createAuditLog).mock.invocationCallOrder[0],
        mockEmailSend.mock.invocationCallOrder[0],
      ];
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(createAuditLog).toHaveBeenCalledTimes(1);
    });

    it("C2.2: does not send when the audit write rejects after the token was issued", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      const auditError = new Error("audit down");
      vi.mocked(createAuditLog).mockRejectedValueOnce(auditError);

      await expect(resendInvite("u1", "manager-1")).rejects.toBe(auditError);

      expect(mockIssueSetupTokenForUser).toHaveBeenCalledTimes(1);
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("C1.5: a failed send keeps the limiter units it spent and refunds none", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      const refund = vi.fn();
      mockGetStaffInviteRateLimiter.mockReturnValue({
        limit: mockInviteLimit,
        resetUsedTokens: refund,
      });
      mockGetStaffInviteGlobalRateLimiter.mockReturnValue({
        limit: mockInviteGlobalLimit,
        resetUsedTokens: refund,
      });
      mockEmailSend.mockRejectedValue(new Error("smtp down"));

      await resendInvite("u1", "manager-1");

      expect(mockInviteLimit).toHaveBeenCalledTimes(1);
      expect(mockInviteGlobalLimit).toHaveBeenCalledTimes(1);
      expect(refund).not.toHaveBeenCalled();
    });

    it("C4.4: what logger.error receives carries no token or message body", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      mockIssueSetupTokenForUser.mockResolvedValue("fresh-token");
      mockEmailSend.mockRejectedValue(new Error("smtp down"));

      await resendInvite("u1", "manager-1");

      const serialized = JSON.stringify(mockLoggerError.mock.calls);
      expect(serialized).not.toContain("fresh-token");
      expect(serialized).not.toContain("Hi Ivy");
    });

    it("T1: refuses a pending invitee outside the allowlist: no token, audit or email", async () => {
      mockUserFindUnique.mockResolvedValue(
        pendingInvitee("attacker@evil.example")
      );

      const result = resendInvite("u1", "manager-1");

      await expect(result).rejects.toThrow(ValidationError);
      await expect(result).rejects.toMatchObject({ message: ALLOWLIST_MESSAGE });
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(createAuditLog).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("T2: refuses past the limit: no token, audit or email", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      mockInviteLimit.mockResolvedValue({ success: false });

      const result = resendInvite("u1", "manager-1");

      await expect(result).rejects.toThrow(RateLimitError);
      await expect(result).rejects.toMatchObject({ message: LIMIT_MESSAGE });
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(createAuditLog).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("T3: spends the same invite limiter, keyed by the GM's id", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());

      await resendInvite("u1", "manager-1");

      expect(mockGetStaffInviteRateLimiter).toHaveBeenCalled();
      expect(mockInviteLimit).toHaveBeenCalledTimes(1);
      expect(mockInviteLimit).toHaveBeenCalledWith("manager-1");
    });

    it("spends the global bucket (key 'global') after the per-GM one", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());

      await resendInvite("u1", "manager-1");

      expect(mockInviteGlobalLimit).toHaveBeenCalledTimes(1);
      expect(mockInviteGlobalLimit).toHaveBeenCalledWith("global");
      expect(mockInviteLimit.mock.invocationCallOrder[0]).toBeLessThan(
        mockInviteGlobalLimit.mock.invocationCallOrder[0]
      );
    });

    it("refuses past the global limit: no token, audit or email", async () => {
      mockUserFindUnique.mockResolvedValue(pendingInvitee());
      mockInviteGlobalLimit.mockResolvedValue({ success: false });

      const result = resendInvite("u1", "manager-1");

      await expect(result).rejects.toThrow(RateLimitError);
      await expect(result).rejects.toMatchObject({ message: LIMIT_MESSAGE });
      expect(mockInviteLimit).toHaveBeenCalledWith("manager-1");
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(createAuditLog).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("allows resend when the allowlist is unset", async () => {
      delete process.env.INVITE_DOMAIN_ALLOWLIST;
      mockUserFindUnique.mockResolvedValue(
        pendingInvitee("anyone@anywhere.example")
      );

      await resendInvite("u1", "manager-1");

      expect(mockIssueSetupTokenForUser).toHaveBeenCalledWith(
        pendingInvitee("anyone@anywhere.example")
      );
      expect(mockEmailSend).toHaveBeenCalledTimes(1);
    });

    it("throws NotFoundError for an unknown user", async () => {
      mockUserFindUnique.mockResolvedValue(null);

      await expect(resendInvite("ghost", "manager-1")).rejects.toThrow(
        NotFoundError
      );
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("throws BusinessRuleError for an already-active staff member", async () => {
      mockUserFindUnique.mockResolvedValue({
        id: "u1",
        email: "active@hotel.test",
        firstName: "Ann",
        isActive: true,
        setupPending: false,
      });

      const result = resendInvite("u1", "manager-1");
      await expect(result).rejects.toThrow(BusinessRuleError);
      await expect(result).rejects.toMatchObject({
        message:
          "Cannot resend invite: this staff member has already completed setup",
      });
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    it("refuses a deactivated user who completed setup: no token, no audit, no email", async () => {
      mockUserFindUnique.mockResolvedValue({
        id: "u2",
        email: "exemployee@hotel.test",
        firstName: "Eve",
        isActive: false,
        setupPending: false,
      });

      const result = resendInvite("u2", "manager-1");
      await expect(result).rejects.toThrow(BusinessRuleError);
      await expect(result).rejects.toMatchObject({
        message:
          "This account has been deactivated. Use Activate to restore access.",
      });
      expect(mockIssueSetupTokenForUser).not.toHaveBeenCalled();
      expect(createAuditLog).not.toHaveBeenCalled();
      expect(mockEmailSend).not.toHaveBeenCalled();
    });

    describe("T10: refusals do not spend the limiter", () => {
      it.each([
        ["not found", null],
        [
          "not pending (active)",
          { id: "u1", email: "a@hotel.test", firstName: "A", isActive: true, setupPending: false },
        ],
        [
          "not pending (deactivated)",
          { id: "u1", email: "a@hotel.test", firstName: "A", isActive: false, setupPending: false },
        ],
        ["allowlist", pendingInvitee("attacker@evil.example")],
      ])("%s", async (_label, row) => {
        mockUserFindUnique.mockResolvedValue(row);

        await expect(resendInvite("u1", "manager-1")).rejects.toThrow();
        expect(mockInviteLimit).not.toHaveBeenCalled();
        expect(mockInviteGlobalLimit).not.toHaveBeenCalled();
      });
    });
  });
});
