import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  ValidationError,
  RateLimitError,
  ConflictError,
} from "@/lib/errors";

const mockGetServerSession = vi.fn();
const mockGetAllStaff = vi.fn();
const mockInviteStaff = vi.fn();

vi.mock("next-auth", () => ({
  getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}));

vi.mock("@/lib/services/staff", () => ({
  getAllStaff: (...args: unknown[]) => mockGetAllStaff(...args),
  inviteStaff: (...args: unknown[]) => mockInviteStaff(...args),
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

import * as staffsRoute from "@/app/api/staffs/route";
import { GET, POST } from "@/app/api/staffs/route";

describe("Staffs API", () => {
  const staffSession = {
    user: { id: "u1", email: "s@example.com", role: "STAFF" },
  };
  const managerSession = {
    user: { id: "u2", email: "m@example.com", role: "MANAGER" },
  };
  const gmSession = {
    user: { id: "u3", email: "gm@example.com", role: "GENERAL_MANAGER" },
  };

  const validCreateInput = {
    firstName: "Jane",
    lastName: "Smith",
    email: "jane.smith@example.com",
    role: "STAFF" as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /api/staffs", () => {
    it("returns 401 when not authenticated", async () => {
      mockGetServerSession.mockResolvedValue(null);

      const response = await GET();
      const data = await response.json();

      expect(response.status).toBe(401);
      expect(data.code).toBe("UNAUTHORIZED");
      expect(mockGetAllStaff).not.toHaveBeenCalled();
    });

    it("returns 403 when user is STAFF", async () => {
      mockGetServerSession.mockResolvedValue(staffSession);

      const response = await GET();
      const data = await response.json();

      expect(response.status).toBe(403);
      expect(data.code).toBe("FORBIDDEN");
      expect(mockGetAllStaff).not.toHaveBeenCalled();
    });

    it("returns 403 when user is MANAGER (GM-only endpoint)", async () => {
      mockGetServerSession.mockResolvedValue(managerSession);

      const response = await GET();
      const data = await response.json();

      expect(response.status).toBe(403);
      expect(data.code).toBe("FORBIDDEN");
      expect(mockGetAllStaff).not.toHaveBeenCalled();
    });

    it("returns staff list for GENERAL_MANAGER", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      const staffList = [{ id: "s1" }, { id: "s2" }];
      mockGetAllStaff.mockResolvedValue(staffList);

      const response = await GET();
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toEqual(staffList);
    });

    it("surfaces service errors as 500", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      mockGetAllStaff.mockRejectedValue(new Error("Database error"));

      const response = await GET();
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("POST /api/staffs", () => {
    const buildRequest = (body: unknown) =>
      new NextRequest("http://localhost/api/staffs", {
        method: "POST",
        body: JSON.stringify(body),
      });

    it("returns 401 when not authenticated", async () => {
      mockGetServerSession.mockResolvedValue(null);

      const response = await POST(buildRequest(validCreateInput));

      expect(response.status).toBe(401);
      expect(mockInviteStaff).not.toHaveBeenCalled();
    });

    it("returns 403 when user is STAFF", async () => {
      mockGetServerSession.mockResolvedValue(staffSession);

      const response = await POST(buildRequest(validCreateInput));
      const data = await response.json();

      expect(response.status).toBe(403);
      expect(data.code).toBe("FORBIDDEN");
      expect(mockInviteStaff).not.toHaveBeenCalled();
    });

    it("returns 403 when user is MANAGER (GM-only endpoint)", async () => {
      mockGetServerSession.mockResolvedValue(managerSession);

      const response = await POST(buildRequest(validCreateInput));
      const data = await response.json();

      expect(response.status).toBe(403);
      expect(data.code).toBe("FORBIDDEN");
      expect(mockInviteStaff).not.toHaveBeenCalled();
    });

    // What inviteStaff resolves to: the minimal row plus inviteEmailSent.
    const createdRow = (inviteEmailSent: boolean) => ({
      id: "new-staff",
      firstName: "Jane",
      lastName: "Smith",
      email: "jane.smith@example.com",
      role: "STAFF",
      isActive: false,
      setupPending: true,
      createdAt: new Date("2024-01-01T00:00:00.000Z"),
      updatedAt: new Date("2024-01-01T00:00:00.000Z"),
      inviteEmailSent,
    });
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

    it("delegates to inviteStaff with exactly the validated body and the GM id, and returns 201", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      mockInviteStaff.mockResolvedValue(createdRow(true));

      const response = await POST(buildRequest(validCreateInput));
      const data = await response.json();

      expect(response.status).toBe(201);
      expect(data.id).toBe("new-staff");
      // Response body must NOT include the raw setup token.
      expect(data.setupToken).toBeUndefined();

      expect(mockInviteStaff).toHaveBeenCalledTimes(1);
      // Exact arguments: any third argument (after() included) fails this.
      expect(mockInviteStaff).toHaveBeenCalledWith(
        validCreateInput,
        gmSession.user.id
      );
    });

    it("AC3: answers 201 with the created row and inviteEmailSent true", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      mockInviteStaff.mockResolvedValue(createdRow(true));

      const response = await POST(buildRequest(validCreateInput));

      expect(response.status).toBe(201);
      expect(await response.json()).toStrictEqual({
        id: "new-staff",
        firstName: "Jane",
        lastName: "Smith",
        email: "jane.smith@example.com",
        role: "STAFF",
        isActive: false,
        setupPending: true,
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-01T00:00:00.000Z",
        inviteEmailSent: true,
      });
    });

    it("AC1: answers 201 with inviteEmailSent false when the send failed", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      mockInviteStaff.mockResolvedValue(createdRow(false));

      const response = await POST(buildRequest(validCreateInput));
      const data = await response.json();

      expect(response.status).toBe(201);
      expect(data.inviteEmailSent).toBe(false);
      expect(data.id).toBe("new-staff");
    });

    it("C1.6: the 201 body has exactly the row keys plus inviteEmailSent: no token, wrapper, _count or error text", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      mockInviteStaff.mockResolvedValue(createdRow(false));

      const response = await POST(buildRequest(validCreateInput));
      const data = await response.json();

      expect(Object.keys(data).sort()).toEqual(RESPONSE_KEYS);
      expect(data).not.toHaveProperty("setupToken");
      expect(data).not.toHaveProperty("staff");
      expect(data).not.toHaveProperty("_count");
      expect(JSON.stringify(data)).not.toContain("raw-setup-token");
      expect(JSON.stringify(data)).not.toMatch(/Resend request failed/);
    });

    it("C1.4: passes the service's duplicate-email refusal through as 409", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      mockInviteStaff.mockRejectedValue(new ConflictError("Email already exists"));

      const response = await POST(buildRequest(validCreateInput));
      const data = await response.json();

      expect(response.status).toBe(409);
      expect(data.code).toBe("CONFLICT");
    });

    it("C4.6: exports maxDuration 30, so the worst case fits the function limit", () => {
      expect(staffsRoute.maxDuration).toBe(30);
    });

    it("C3.6: exports only the handlers and maxDuration, and no edge runtime", () => {
      expect(Object.keys(staffsRoute).sort()).toEqual([
        "GET",
        "POST",
        "maxDuration",
      ]);
      expect((staffsRoute as Record<string, unknown>).runtime).toBeUndefined();
    });

    it("returns 400 for invalid input", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);

      const response = await POST(
        buildRequest({ firstName: "Only", lastName: "Half" }),
      );
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.code).toBe("VALIDATION_ERROR");
      expect(mockInviteStaff).not.toHaveBeenCalled();
    });

    it("passes the service's allowlist refusal through as 400", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      mockInviteStaff.mockRejectedValue(
        new ValidationError(
          "Recipient email domain is not allowed on this deployment."
        )
      );

      const response = await POST(buildRequest(validCreateInput));
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.code).toBe("VALIDATION_ERROR");
      expect(data.error).toMatch(/domain is not allowed/i);
    });

    it("passes the service's rate-limit refusal through as 429", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      mockInviteStaff.mockRejectedValue(
        new RateLimitError("Too many staff invites. Try again later.")
      );

      const response = await POST(buildRequest(validCreateInput));
      const data = await response.json();

      expect(response.status).toBe(429);
      expect(data.code).toBe("RATE_LIMITED");
    });
  });

  describe("malformed JSON body", () => {
    it("POST /api/staffs returns 400 INVALID_JSON for a malformed body", async () => {
      mockGetServerSession.mockResolvedValue(gmSession);
      const request = new Request("http://localhost/api/staffs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not json",
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.code).toBe("INVALID_JSON");
      expect(data.error).toBe("Request body must be valid JSON");
      expect(mockInviteStaff).not.toHaveBeenCalled();
    });
  });
});
