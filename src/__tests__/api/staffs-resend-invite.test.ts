import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  NotFoundError,
  BusinessRuleError,
  ValidationError,
  RateLimitError,
  ConflictError,
} from "@/lib/errors";

const mockGetServerSession = vi.fn();
const mockResendInvite = vi.fn();

vi.mock("next-auth", () => ({
  getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}));

vi.mock("@/lib/services/staff", () => ({
  resendInvite: (...args: unknown[]) => mockResendInvite(...args),
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

import * as resendInviteRoute from "@/app/api/staffs/[id]/resend-invite/route";
import { POST } from "@/app/api/staffs/[id]/resend-invite/route";

const makeRequest = () =>
  new NextRequest("http://localhost/api/staffs/u1/resend-invite", {
    method: "POST",
  });
const makeParams = (id: string) => ({ params: Promise.resolve({ id }) });

describe("POST /api/staffs/[id]/resend-invite", () => {
  const staffSession = {
    user: { id: "u-staff", role: "STAFF" as const },
  };
  const managerSession = {
    user: { id: "u-manager", role: "MANAGER" as const },
  };
  const gmSession = {
    user: { id: "u-gm", role: "GENERAL_MANAGER" as const },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    mockGetServerSession.mockResolvedValue(null);

    const response = await POST(makeRequest(), makeParams("u1"));

    expect(response.status).toBe(401);
    expect(mockResendInvite).not.toHaveBeenCalled();
  });

  it("returns 403 for STAFF", async () => {
    mockGetServerSession.mockResolvedValue(staffSession);

    const response = await POST(makeRequest(), makeParams("u1"));

    expect(response.status).toBe(403);
    expect(mockResendInvite).not.toHaveBeenCalled();
  });

  it("returns 403 for MANAGER (GM-only)", async () => {
    mockGetServerSession.mockResolvedValue(managerSession);

    const response = await POST(makeRequest(), makeParams("u1"));

    expect(response.status).toBe(403);
    expect(mockResendInvite).not.toHaveBeenCalled();
  });

  it("delegates to resendInvite with exactly the id and the GM id, and returns 200", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockResolvedValue({ inviteEmailSent: true });

    const response = await POST(makeRequest(), makeParams("u1"));

    expect(response.status).toBe(200);
    expect(mockResendInvite).toHaveBeenCalledTimes(1);
    // Exact arguments: any third argument (after() included) fails this.
    expect(mockResendInvite).toHaveBeenCalledWith("u1", "u-gm");
  });

  it("AC3: answers { ok: true, inviteEmailSent: true } after a successful send", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockResolvedValue({ inviteEmailSent: true });

    const response = await POST(makeRequest(), makeParams("u1"));

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      ok: true,
      inviteEmailSent: true,
    });
  });

  it("AC2/C2.5: answers 200 with exactly { ok: true, inviteEmailSent: false } when the send failed", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockResolvedValue({ inviteEmailSent: false });

    const response = await POST(makeRequest(), makeParams("u1"));

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      ok: true,
      inviteEmailSent: false,
    });
  });

  it("C2.3: passes the service's stale-email refusal through as 409", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockRejectedValue(
      new ConflictError("This account's email changed. Refresh and try again.")
    );

    const response = await POST(makeRequest(), makeParams("u1"));
    const data = await response.json();

    expect(response.status).toBe(409);
    expect(data.code).toBe("CONFLICT");
  });

  it("C4.6: exports maxDuration 30, so the worst case fits the function limit", () => {
    expect(resendInviteRoute.maxDuration).toBe(30);
  });

  it("C3.6: exports only POST and maxDuration, and no edge runtime", () => {
    expect(Object.keys(resendInviteRoute).sort()).toEqual([
      "POST",
      "maxDuration",
    ]);
    expect(
      (resendInviteRoute as Record<string, unknown>).runtime
    ).toBeUndefined();
  });

  it("returns 404 when the user doesn't exist", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockRejectedValue(new NotFoundError("Staff not found"));

    const response = await POST(makeRequest(), makeParams("ghost"));

    expect(response.status).toBe(404);
  });

  it("returns 400 when the staff member is already active", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockRejectedValue(
      new BusinessRuleError(
        "Cannot resend invite — this staff member has already completed setup"
      )
    );

    const response = await POST(makeRequest(), makeParams("u1"));

    expect(response.status).toBe(400);
  });

  it("passes the service deactivated-account refusal through as 400 BUSINESS_RULE_VIOLATION", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockRejectedValue(
      new BusinessRuleError(
        "This account has been deactivated. Use Activate to restore access."
      )
    );

    const response = await POST(makeRequest(), makeParams("u1"));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(JSON.stringify(data)).toContain("BUSINESS_RULE_VIOLATION");
  });

  it("passes the service's allowlist refusal through as 400", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockRejectedValue(
      new ValidationError(
        "Recipient email domain is not allowed on this deployment."
      )
    );

    const response = await POST(makeRequest(), makeParams("u1"));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.code).toBe("VALIDATION_ERROR");
  });

  it("passes the service's rate-limit refusal through as 429", async () => {
    mockGetServerSession.mockResolvedValue(gmSession);
    mockResendInvite.mockRejectedValue(
      new RateLimitError("Too many staff invites. Try again later.")
    );

    const response = await POST(makeRequest(), makeParams("u1"));
    const data = await response.json();

    expect(response.status).toBe(429);
    expect(data.code).toBe("RATE_LIMITED");
  });
});
