import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchStaffs,
  createStaff,
  resendInvite,
  updateStaff,
  deleteStaff,
  StaffApiError,
} from "@/hooks/staff/staff-api";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("staff-api", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  describe("fetchStaffs", () => {
    it("GETs /api/staffs and returns the parsed list", async () => {
      const staffs = [{ id: "s1" }, { id: "s2" }];
      fetchSpy.mockResolvedValueOnce(jsonResponse(staffs));

      const result = await fetchStaffs();

      expect(fetchSpy).toHaveBeenCalledWith("/api/staffs");
      expect(result).toEqual(staffs);
    });

    it("throws a plain Error when the response is not ok", async () => {
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 500 }));
      await expect(fetchStaffs()).rejects.toThrow("Failed to fetch staffs");
    });
  });

  describe("createStaff", () => {
    it("POSTs to /api/staffs with the payload and returns the created staff", async () => {
      const data = {
        firstName: "Alice",
        lastName: "Smith",
        email: "alice@example.com",
        role: "STAFF" as const,
      };
      // POST /api/staffs 201 body (contracts.md).
      const created = {
        id: "s1",
        ...data,
        isActive: false,
        setupPending: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        inviteEmailSent: true,
      };
      fetchSpy.mockResolvedValueOnce(jsonResponse(created, 201));

      const result = await createStaff(data);

      expect(fetchSpy).toHaveBeenCalledWith("/api/staffs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      expect(result).toEqual(created);
    });

    it("AC1: returns a 201 body with inviteEmailSent false as given, without throwing", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse(
          {
            id: "s1",
            firstName: "Alice",
            lastName: "Smith",
            email: "alice@example.com",
            role: "STAFF",
            isActive: false,
            setupPending: true,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            inviteEmailSent: false,
          },
          201,
        ),
      );

      const result = await createStaff({
        firstName: "Alice",
        lastName: "Smith",
        email: "alice@example.com",
        role: "STAFF",
      });

      expect(result).toEqual({
        id: "s1",
        firstName: "Alice",
        lastName: "Smith",
        email: "alice@example.com",
        role: "STAFF",
        isActive: false,
        setupPending: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        inviteEmailSent: false,
      });
    });

    it("surfaces the server's error message on failure", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Email domain not allowed" }, 400),
      );
      await expect(
        createStaff({
          firstName: "Alice",
          lastName: "Smith",
          email: "alice@bad.com",
          role: "STAFF",
        }),
      ).rejects.toThrow("Email domain not allowed");
    });

    it("propagates network errors", async () => {
      fetchSpy.mockRejectedValueOnce(new Error("network down"));
      await expect(
        createStaff({
          firstName: "Alice",
          lastName: "Smith",
          email: "alice@example.com",
          role: "STAFF",
        }),
      ).rejects.toThrow("network down");
    });
  });

  describe("resendInvite", () => {
    it("POSTs to /api/staffs/:id/resend-invite", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ ok: true, inviteEmailSent: true }),
      );

      const result = await resendInvite("s1");

      expect(fetchSpy).toHaveBeenCalledWith("/api/staffs/s1/resend-invite", {
        method: "POST",
      });
      expect(result).toEqual({ ok: true, inviteEmailSent: true });
    });

    it("AC2: returns { ok: true, inviteEmailSent: false } as given, without throwing", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ ok: true, inviteEmailSent: false }),
      );

      const result = await resendInvite("s1");

      expect(result).toEqual({ ok: true, inviteEmailSent: false });
    });

    it("surfaces the server's error message on failure", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Staff already active" }, 400),
      );
      await expect(resendInvite("s1")).rejects.toThrow("Staff already active");
    });
  });

  describe("updateStaff", () => {
    it("PUTs to /api/staffs/:id with the payload and returns the updated staff", async () => {
      const data = { firstName: "Alicia" };
      const updated = { id: "s1", ...data };
      fetchSpy.mockResolvedValueOnce(jsonResponse(updated));

      const result = await updateStaff({ id: "s1", data });

      expect(fetchSpy).toHaveBeenCalledWith("/api/staffs/s1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      expect(result).toEqual(updated);
    });

    it("surfaces the server's error message on failure", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Staff not found" }, 404),
      );
      await expect(
        updateStaff({ id: "missing", data: { firstName: "Alicia" } }),
      ).rejects.toThrow("Staff not found");
    });
  });

  describe("deleteStaff", () => {
    it("DELETEs /api/staffs/:id and returns the response body", async () => {
      const body = { message: "Staff deactivated", deactivated: true };
      fetchSpy.mockResolvedValueOnce(jsonResponse(body));

      const result = await deleteStaff("s1");

      expect(fetchSpy).toHaveBeenCalledWith("/api/staffs/s1", {
        method: "DELETE",
      });
      expect(result).toEqual(body);
    });

    it("surfaces the server's error message on failure", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Only managers can delete staff" }, 403),
      );
      await expect(deleteStaff("s1")).rejects.toThrow(
        "Only managers can delete staff",
      );
    });
  });

  // Condition 27: the error carries the response's status and code, so the
  // edit dialog can tell a stale write from a duplicate email (both 409).
  describe("updateStaff error carries status and code", () => {
    const call = () => updateStaff({ id: "s1", data: { lastName: "Smythe" } });

    it("rejects a stale-write 409 with status 409, code STALE_WRITE and the server's message", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse(
          {
            error: "This account changed while you were editing. Try again.",
            code: "STALE_WRITE",
          },
          409,
        ),
      );

      await expect(call()).rejects.toMatchObject({
        status: 409,
        code: "STALE_WRITE",
        message: "This account changed while you were editing. Try again.",
      });
    });

    it("rejects a duplicate-email 409 with status 409 and code CONFLICT", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Email already exists", code: "CONFLICT" }, 409),
      );

      await expect(call()).rejects.toMatchObject({
        status: 409,
        code: "CONFLICT",
        message: "Email already exists",
      });
    });

    it("rejects a proxy 429 that has no code with status 429 and code undefined", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Too many requests. Try again later." }, 429),
      );

      const error = await call().catch((e: unknown) => e);

      expect(error).toMatchObject({
        status: 429,
        message: "Too many requests. Try again later.",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });

    it("gives the fallback message, the status and no code for a 502 HTML body", async () => {
      fetchSpy.mockResolvedValueOnce(
        new Response("<html><body>Bad Gateway</body></html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        }),
      );

      const error = await call().catch((e: unknown) => e);

      expect(error).toMatchObject({
        status: 502,
        message: "Failed to update staff",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });

    it("gives the fallback message, the status and no code for an empty body", async () => {
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 500 }));

      const error = await call().catch((e: unknown) => e);

      expect(error).toMatchObject({
        status: 500,
        message: "Failed to update staff",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });

    it("lets a network TypeError pass through unchanged", async () => {
      const networkError = new TypeError("Failed to fetch");
      fetchSpy.mockRejectedValueOnce(networkError);

      await expect(call()).rejects.toBe(networkError);
    });
  });

  // Conditions 19 and 21: delete errors carry status and code, and a body
  // that is not JSON never surfaces a SyntaxError text.
  describe("deleteStaff error carries status and code", () => {
    it("rejects a stale-write 409 with status 409, code STALE_WRITE and the server's message", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse(
          {
            error: "This account changed while you were deleting. Try again.",
            code: "STALE_WRITE",
          },
          409,
        ),
      );

      await expect(deleteStaff("s1")).rejects.toMatchObject({
        status: 409,
        code: "STALE_WRITE",
        message: "This account changed while you were deleting. Try again.",
      });
    });

    it("rejects a 404 with status 404, code NOT_FOUND and the server's message", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Staff not found", code: "NOT_FOUND" }, 404),
      );

      await expect(deleteStaff("s1")).rejects.toMatchObject({
        status: 404,
        code: "NOT_FOUND",
        message: "Staff not found",
      });
    });

    it("gives 'Failed to delete staff', the status and no code for a 502 HTML body", async () => {
      fetchSpy.mockResolvedValueOnce(
        new Response("<html><body>Bad Gateway</body></html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        }),
      );

      const error = await deleteStaff("s1").catch((e: unknown) => e);

      expect(error).toMatchObject({
        status: 502,
        message: "Failed to delete staff",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });

    it("gives 'Failed to delete staff', the status and no code for an empty body", async () => {
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 500 }));

      const error = await deleteStaff("s1").catch((e: unknown) => e);

      expect(error).toMatchObject({
        status: 500,
        message: "Failed to delete staff",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });
  });

  // Create errors carry status and code, and a body that is not JSON never
  // surfaces a SyntaxError text.
  describe("createStaff error carries status and code", () => {
    const call = () =>
      createStaff({
        firstName: "Alice",
        lastName: "Smith",
        email: "alice@example.com",
        role: "STAFF",
      });

    it("rejects a duplicate-email 409 with a StaffApiError of status 409, code CONFLICT and the server's message", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Email already exists", code: "CONFLICT" }, 409),
      );

      const error = await call().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(StaffApiError);
      expect(error).toMatchObject({
        status: 409,
        code: "CONFLICT",
        message: "Email already exists",
      });
    });

    it("rejects a proxy 429 that has no code with status 429 and code undefined", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Too many requests. Try again later." }, 429),
      );

      const error = await call().catch((e: unknown) => e);

      expect(error).toMatchObject({
        status: 429,
        message: "Too many requests. Try again later.",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });

    it("gives 'Failed to create staff', the status and no code for a 502 HTML body", async () => {
      fetchSpy.mockResolvedValueOnce(
        new Response("<html><body>Bad Gateway</body></html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        }),
      );

      const error = await call().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(StaffApiError);
      expect(error).toMatchObject({
        status: 502,
        message: "Failed to create staff",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });

    it("gives 'Failed to create staff', the status and no code for an empty body", async () => {
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 500 }));

      const error = await call().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(StaffApiError);
      expect(error).toMatchObject({
        status: 500,
        message: "Failed to create staff",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });
  });

  // Resend errors carry status and code (the refusals in
  // staff-invites.ts), and a body that is not JSON never surfaces a
  // SyntaxError text.
  describe("resendInvite error carries status and code", () => {
    it("rejects an already-set-up 400 with a StaffApiError of status 400, code BUSINESS_RULE_VIOLATION and the server's message", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse(
          {
            error:
              "Cannot resend invite: this staff member has already completed setup",
            code: "BUSINESS_RULE_VIOLATION",
          },
          400,
        ),
      );

      const error = await resendInvite("s1").catch((e: unknown) => e);

      expect(error).toBeInstanceOf(StaffApiError);
      expect(error).toMatchObject({
        status: 400,
        code: "BUSINESS_RULE_VIOLATION",
        message:
          "Cannot resend invite: this staff member has already completed setup",
      });
    });

    it("rejects a proxy 429 that has no code with status 429 and code undefined", async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: "Too many requests. Try again later." }, 429),
      );

      const error = await resendInvite("s1").catch((e: unknown) => e);

      expect(error).toMatchObject({
        status: 429,
        message: "Too many requests. Try again later.",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });

    it("gives 'Failed to resend invite', the status and no code for a 502 HTML body", async () => {
      fetchSpy.mockResolvedValueOnce(
        new Response("<html><body>Bad Gateway</body></html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        }),
      );

      const error = await resendInvite("s1").catch((e: unknown) => e);

      expect(error).toBeInstanceOf(StaffApiError);
      expect(error).toMatchObject({
        status: 502,
        message: "Failed to resend invite",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });

    it("gives 'Failed to resend invite', the status and no code for an empty body", async () => {
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 500 }));

      const error = await resendInvite("s1").catch((e: unknown) => e);

      expect(error).toBeInstanceOf(StaffApiError);
      expect(error).toMatchObject({
        status: 500,
        message: "Failed to resend invite",
      });
      expect((error as { code?: unknown }).code).toBeUndefined();
    });
  });
});
