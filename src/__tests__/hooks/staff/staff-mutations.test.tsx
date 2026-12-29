import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import type { ReactNode } from "react";

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

const mockInvalidateWithRelated = vi.fn();
vi.mock("@/lib/query-invalidation", () => ({
  invalidateWithRelated: (...args: unknown[]) =>
    mockInvalidateWithRelated(...args),
}));

const mockCreateStaff = vi.fn();
const mockUpdateStaff = vi.fn();
const mockDeleteStaff = vi.fn();
const mockResendInvite = vi.fn();
vi.mock("@/hooks/staff/staff-api", () => ({
  createStaff: (...args: unknown[]) => mockCreateStaff(...args),
  updateStaff: (...args: unknown[]) => mockUpdateStaff(...args),
  deleteStaff: (...args: unknown[]) => mockDeleteStaff(...args),
  resendInvite: (...args: unknown[]) => mockResendInvite(...args),
}));

import type { Staff, Role } from "@/types/staff";
import { staffKeys } from "@/hooks/staff/staff-keys";
import {
  useCreateStaff,
  useUpdateStaff,
  useDeleteStaff,
  useToggleStaffActive,
  useResendInvite,
} from "@/hooks/staff/staff-mutations";

function makeStaff(overrides: Partial<Staff> = {}): Staff {
  return {
    id: "s-1",
    firstName: "Alice",
    lastName: "Smith",
    email: "alice@example.com",
    role: "STAFF" as Role,
    isActive: true,
    setupPending: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    _count: { bookings: 0 },
    ...overrides,
  };
}

const createInput = {
  firstName: "Bob",
  lastName: "Jones",
  email: "bob@example.com",
  role: "STAFF" as Role,
};

describe("staff mutation hooks", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  describe("useCreateStaff", () => {
    it("prepends an optimistic staff with a temp id", async () => {
      const existing = makeStaff({ id: "existing", firstName: "Existing" });
      queryClient.setQueryData<Staff[]>(staffKeys.list(), [existing]);

      mockCreateStaff.mockResolvedValue(
        makeStaff({ id: "server-1", firstName: "Bob", email: "bob@example.com" })
      );

      const { result } = renderHook(() => useCreateStaff(), { wrapper });
      const promise = result.current.mutateAsync(createInput);

      await waitFor(() => {
        const cache = queryClient.getQueryData<Staff[]>(staffKeys.list());
        expect(cache?.length).toBe(2);
        expect(cache?.[0].id).toMatch(/^temp-/);
        expect(cache?.[0].firstName).toBe("Bob");
        expect(cache?.[1]).toEqual(existing);
      });

      await promise;

      await waitFor(() => {
        expect(mockToastSuccess).toHaveBeenCalledWith("Invite sent to bob@example.com");
      });
      expect(mockInvalidateWithRelated).toHaveBeenCalledWith(queryClient, "staffs");
    });

    it("marks the optimistic staff as a pending invite", async () => {
      queryClient.setQueryData<Staff[]>(staffKeys.list(), []);
      mockCreateStaff.mockResolvedValue(makeStaff({ id: "server-2" }));

      const { result } = renderHook(() => useCreateStaff(), { wrapper });
      const promise = result.current.mutateAsync(createInput);

      await waitFor(() => {
        const cache = queryClient.getQueryData<Staff[]>(staffKeys.list());
        expect(cache?.[0].id).toMatch(/^temp-/);
        expect(cache?.[0].isActive).toBe(false);
        expect(cache?.[0].setupPending).toBe(true);
      });

      await promise;
    });

    it("rolls back the optimistic staff on error", async () => {
      const snapshot = [makeStaff({ id: "snap" })];
      queryClient.setQueryData<Staff[]>(staffKeys.list(), snapshot);

      mockCreateStaff.mockRejectedValue(new Error("create failed"));

      const { result } = renderHook(() => useCreateStaff(), { wrapper });

      await expect(result.current.mutateAsync(createInput)).rejects.toThrow(
        "create failed"
      );

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("create failed");
      });
      expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual(snapshot);
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });
  });

  describe("useUpdateStaff", () => {
    it("optimistically merges field changes and settles on resolve", async () => {
      const original = makeStaff({ id: "u-1", firstName: "Old" });
      queryClient.setQueryData<Staff[]>(staffKeys.list(), [original]);

      mockUpdateStaff.mockResolvedValue(makeStaff({ id: "u-1", firstName: "New" }));

      const { result } = renderHook(() => useUpdateStaff(), { wrapper });
      const promise = result.current.mutateAsync({
        id: "u-1",
        data: { firstName: "New" },
      });

      await waitFor(() => {
        const cache = queryClient.getQueryData<Staff[]>(staffKeys.list());
        expect(cache?.[0].firstName).toBe("New");
      });

      await promise;

      expect(mockInvalidateWithRelated).toHaveBeenCalledWith(queryClient, "staffs");
    });

    it("rolls back on error", async () => {
      const snapshot = [makeStaff({ id: "u-1", firstName: "Original" })];
      queryClient.setQueryData<Staff[]>(staffKeys.list(), snapshot);

      mockUpdateStaff.mockRejectedValue(new Error("update failed"));

      const { result } = renderHook(() => useUpdateStaff(), { wrapper });

      await expect(
        result.current.mutateAsync({ id: "u-1", data: { firstName: "New" } })
      ).rejects.toThrow("update failed");

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("update failed");
      });
      expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual(snapshot);
    });

    describe("list cache after a successful save", () => {
      // The service returns a minimal row: no _count.
      const { _count: _omit, ...minimal } = makeStaff({
        id: "u-1",
        email: "right@example.com",
        setupPending: true,
        isActive: false,
      });
      void _omit;

      it("C1: merges the returned row into the list cache at once, keeping _count", async () => {
        const other = makeStaff({ id: "u-2", firstName: "Other" });
        queryClient.setQueryData<Staff[]>(staffKeys.list(), [
          makeStaff({
            id: "u-1",
            email: "wrong@example.com",
            _count: { bookings: 3 },
          }),
          other,
        ]);
        mockUpdateStaff.mockResolvedValue(minimal);

        const { result } = renderHook(() => useUpdateStaff(), { wrapper });
        await result.current.mutateAsync({
          id: "u-1",
          data: { email: "right@example.com" },
        });

        // invalidateWithRelated is mocked, so no refetch has replaced the cache.
        const cache = queryClient.getQueryData<Staff[]>(staffKeys.list());
        expect(cache?.[0]).toMatchObject({
          id: "u-1",
          email: "right@example.com",
          setupPending: true,
          isActive: false,
          _count: { bookings: 3 },
        });
        expect(cache?.[1]).toEqual(other);
      });

      it("C1 (guard): an empty cache stays empty and does not throw", async () => {
        mockUpdateStaff.mockResolvedValue(minimal);

        const { result } = renderHook(() => useUpdateStaff(), { wrapper });
        await result.current.mutateAsync({
          id: "u-1",
          data: { email: "right@example.com" },
        });

        expect(queryClient.getQueryData(staffKeys.list())).toBeUndefined();
      });
    });

    describe("email-change toast", () => {
      const TOAST = "Email changed. Use Resend invite to send a setup link.";

      async function run(
        cached: Staff[] | undefined,
        returned: Staff,
        data: { firstName?: string; email?: string }
      ) {
        if (cached) queryClient.setQueryData<Staff[]>(staffKeys.list(), cached);
        mockUpdateStaff.mockResolvedValue(returned);
        const { result } = renderHook(() => useUpdateStaff(), { wrapper });
        await result.current.mutateAsync({ id: "u-1", data });
        await waitFor(() => {
          expect(mockInvalidateWithRelated).toHaveBeenCalled();
        });
      }

      it("H1: toasts when the result is pending and its email differs from the cached one", async () => {
        await run(
          [makeStaff({ id: "u-1", email: "wrong@example.com" })],
          makeStaff({
            id: "u-1",
            email: "right@example.com",
            setupPending: true,
            isActive: false,
          }),
          { email: "right@example.com" }
        );

        expect(mockToastSuccess).toHaveBeenCalledTimes(1);
        expect(mockToastSuccess).toHaveBeenCalledWith(TOAST);
      });

      it("H2 (guard): no toast for a name-only edit", async () => {
        await run(
          [makeStaff({ id: "u-1", firstName: "Old" })],
          makeStaff({ id: "u-1", firstName: "New" }),
          { firstName: "New" }
        );

        expect(mockToastSuccess).not.toHaveBeenCalled();
      });

      it("H2 (guard): no toast when the email changed but the result is not pending", async () => {
        await run(
          [makeStaff({ id: "u-1", email: "alice@example.com" })],
          makeStaff({ id: "u-1", email: "me@example.com", setupPending: false }),
          { email: "me@example.com" }
        );

        expect(mockToastSuccess).not.toHaveBeenCalled();
      });

      it("H2 (guard): no toast when the pending result has only a case-different email", async () => {
        await run(
          [makeStaff({ id: "u-1", email: "Alice@Example.com" })],
          makeStaff({
            id: "u-1",
            email: "alice@example.com",
            setupPending: true,
          }),
          { firstName: "Alice" }
        );

        expect(mockToastSuccess).not.toHaveBeenCalled();
      });

      it("H1: toasts once when an email was sent and the result is pending, with no cached entry for the id", async () => {
        await run(
          [makeStaff({ id: "someone-else", email: "wrong@example.com" })],
          makeStaff({
            id: "u-1",
            email: "right@example.com",
            setupPending: true,
          }),
          { email: "right@example.com" }
        );

        expect(mockToastSuccess).toHaveBeenCalledTimes(1);
        expect(mockToastSuccess).toHaveBeenCalledWith(TOAST);
      });

      it("H1: toasts once when an email was sent and the result is pending, with the list not cached at all", async () => {
        await run(
          undefined,
          makeStaff({
            id: "u-1",
            email: "right@example.com",
            setupPending: true,
          }),
          { email: "right@example.com" }
        );

        expect(mockToastSuccess).toHaveBeenCalledTimes(1);
        expect(mockToastSuccess).toHaveBeenCalledWith(TOAST);
      });

      // Condition 30: the rule is "the save sent an email and the returned row
      // is Pending", not "the returned email differs from the cache".
      it("C30: no toast for a name-only save whose pending result has an email that differs from the stale cache", async () => {
        await run(
          [makeStaff({ id: "u-1", email: "stale@example.com", setupPending: true, isActive: false })],
          makeStaff({
            id: "u-1",
            firstName: "Ann",
            email: "changed.by.other.gm@example.com",
            setupPending: true,
            isActive: false,
          }),
          { firstName: "Ann" }
        );

        expect(mockToastSuccess).not.toHaveBeenCalled();
      });

      it("C30: toasts once when an email was sent and the pending result's email equals the cached one", async () => {
        await run(
          [makeStaff({ id: "u-1", email: "right@example.com", setupPending: true, isActive: false })],
          makeStaff({
            id: "u-1",
            email: "right@example.com",
            setupPending: true,
            isActive: false,
          }),
          { email: "right@example.com" }
        );

        expect(mockToastSuccess).toHaveBeenCalledTimes(1);
        expect(mockToastSuccess).toHaveBeenCalledWith(TOAST);
      });
    });

    // Condition 28 (mutation half) and 29: one error toast per failure, and
    // the optimistic change is rolled back, whatever the code.
    describe("errors with status and code", () => {
      const apiError = (message: string, status: number, code?: string) =>
        Object.assign(new Error(message), { status, code });

      it.each([
        [
          "409 STALE_WRITE",
          apiError("This account changed while you were editing. Try again.", 409, "STALE_WRITE"),
        ],
        ["409 CONFLICT", apiError("Email already exists", 409, "CONFLICT")],
        ["429 with no code", apiError("Too many requests. Try again later.", 429)],
        ["network TypeError", new TypeError("Failed to fetch")],
      ])("%s: rolls back and shows exactly one error toast with the message", async (_label, error) => {
        const snapshot = [makeStaff({ id: "u-1", lastName: "Smith" })];
        queryClient.setQueryData<Staff[]>(staffKeys.list(), snapshot);
        mockUpdateStaff.mockRejectedValue(error);

        const { result } = renderHook(() => useUpdateStaff(), { wrapper });
        await expect(
          result.current.mutateAsync({ id: "u-1", data: { lastName: "Smythe" } })
        ).rejects.toBe(error);

        await waitFor(() => {
          expect(mockToastError).toHaveBeenCalledTimes(1);
        });
        expect(mockToastError).toHaveBeenCalledWith(error.message);
        expect(mockToastSuccess).not.toHaveBeenCalled();
        expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual(snapshot);
      });
    });
  });

  describe("useDeleteStaff", () => {
    it("removes the staff optimistically and toasts on delete", async () => {
      const keep = makeStaff({ id: "keep" });
      const drop = makeStaff({ id: "drop" });
      queryClient.setQueryData<Staff[]>(staffKeys.list(), [keep, drop]);

      mockDeleteStaff.mockResolvedValue({
        message: "Staff deleted successfully",
        deactivated: false,
      });

      const { result } = renderHook(() => useDeleteStaff(), { wrapper });
      const promise = result.current.mutateAsync("drop");

      await waitFor(() => {
        expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual([keep]);
      });

      await promise;

      await waitFor(() => {
        expect(mockToastSuccess).toHaveBeenCalledWith("Staff deleted successfully");
      });
    });

    it("uses the deactivated toast when the API reports deactivation", async () => {
      queryClient.setQueryData<Staff[]>(staffKeys.list(), [makeStaff({ id: "d-1" })]);

      mockDeleteStaff.mockResolvedValue({
        message: "Staff deactivated (has bookings)",
        deactivated: true,
      });

      const { result } = renderHook(() => useDeleteStaff(), { wrapper });
      await result.current.mutateAsync("d-1");

      await waitFor(() => {
        expect(mockToastSuccess).toHaveBeenCalledWith(
          "Staff deactivated (has bookings)"
        );
      });
    });

    it("rolls back on error", async () => {
      const snapshot = [makeStaff({ id: "keep" }), makeStaff({ id: "drop" })];
      queryClient.setQueryData<Staff[]>(staffKeys.list(), snapshot);

      mockDeleteStaff.mockRejectedValue(new Error("delete failed"));

      const { result } = renderHook(() => useDeleteStaff(), { wrapper });

      await expect(result.current.mutateAsync("drop")).rejects.toThrow(
        "delete failed"
      );

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("delete failed");
      });
      expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual(snapshot);
    });

    // Condition 17: the optimistic removal is decided by the cached row.
    describe("optimistic list, by the cached row", () => {
      function deferred<T>() {
        let resolve!: (value: T) => void;
        const promise = new Promise<T>((r) => {
          resolve = r;
        });
        return { promise, resolve };
      }

      it("C17: keeps a cached row with bookings, unchanged, while the delete is in flight", async () => {
        const other = makeStaff({ id: "other" });
        const booked = makeStaff({ id: "booked", isActive: true, _count: { bookings: 2 } });
        queryClient.setQueryData<Staff[]>(staffKeys.list(), [other, booked]);
        const request = deferred<{ message: string; deactivated: boolean }>();
        mockDeleteStaff.mockReturnValue(request.promise);

        const { result } = renderHook(() => useDeleteStaff(), { wrapper });
        const promise = result.current.mutateAsync("booked");

        // mutationFn runs only after onMutate has finished.
        await waitFor(() => {
          expect(mockDeleteStaff).toHaveBeenCalledTimes(1);
        });
        expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual([
          makeStaff({ id: "other" }),
          makeStaff({ id: "booked", isActive: true, _count: { bookings: 2 } }),
        ]);

        request.resolve({ message: "Staff deactivated (has bookings)", deactivated: true });
        await promise;
      });

      it("C17: keeps a cached row with bookings after success, until the refetch replaces it", async () => {
        const booked = makeStaff({ id: "booked", isActive: false, _count: { bookings: 1 } });
        queryClient.setQueryData<Staff[]>(staffKeys.list(), [booked]);
        mockDeleteStaff.mockResolvedValue({
          message: "Staff already inactive (has bookings)",
          deactivated: false,
        });

        const { result } = renderHook(() => useDeleteStaff(), { wrapper });
        await result.current.mutateAsync("booked");

        // invalidateWithRelated is mocked, so no refetch has replaced the cache.
        expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual([
          makeStaff({ id: "booked", isActive: false, _count: { bookings: 1 } }),
        ]);
      });

      it("C17: leaves the cache unchanged and does not throw when the id is not cached", async () => {
        queryClient.setQueryData<Staff[]>(staffKeys.list(), [makeStaff({ id: "keep" })]);
        mockDeleteStaff.mockResolvedValue({
          message: "Staff deleted successfully",
          deactivated: false,
        });

        const { result } = renderHook(() => useDeleteStaff(), { wrapper });
        await result.current.mutateAsync("missing");

        expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual([
          makeStaff({ id: "keep" }),
        ]);
      });

      it("C17: leaves an uncached list undefined and does not throw", async () => {
        mockDeleteStaff.mockResolvedValue({
          message: "Staff deleted successfully",
          deactivated: false,
        });

        const { result } = renderHook(() => useDeleteStaff(), { wrapper });
        await result.current.mutateAsync("missing");

        expect(queryClient.getQueryData(staffKeys.list())).toBeUndefined();
      });

      // Condition 18: a stale cache says "no bookings", the server disagrees.
      it("C18: removes a 0-bookings row at once, then toasts the server's 'already inactive' message and invalidates", async () => {
        const keep = makeStaff({ id: "keep" });
        const stale = makeStaff({ id: "stale", isActive: false, _count: { bookings: 0 } });
        queryClient.setQueryData<Staff[]>(staffKeys.list(), [keep, stale]);
        const request = deferred<{ message: string; deactivated: boolean }>();
        mockDeleteStaff.mockReturnValue(request.promise);

        const { result } = renderHook(() => useDeleteStaff(), { wrapper });
        const promise = result.current.mutateAsync("stale");

        await waitFor(() => {
          expect(mockDeleteStaff).toHaveBeenCalledTimes(1);
        });
        expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual([
          makeStaff({ id: "keep" }),
        ]);

        request.resolve({
          message: "Staff already inactive (has bookings)",
          deactivated: false,
        });
        await promise;

        await waitFor(() => {
          expect(mockInvalidateWithRelated).toHaveBeenCalledWith(queryClient, "staffs");
        });
        expect(mockToastSuccess).toHaveBeenCalledTimes(1);
        expect(mockToastSuccess).toHaveBeenCalledWith(
          "Staff already inactive (has bookings)"
        );
      });
    });

    // Condition 20: exactly one success toast, the server's message as given.
    // "Staff deleted successfully" and "Staff deactivated (has bookings)" are
    // the two tests above.
    it.each([
      ["Invite cancelled (has bookings)", true],
      ["Staff already inactive (has bookings)", false],
    ])("C20: shows exactly one success toast with the server's message %j", async (message, deactivated) => {
      queryClient.setQueryData<Staff[]>(staffKeys.list(), [
        makeStaff({ id: "d-1", _count: { bookings: 3 } }),
      ]);
      const body = { message, deactivated };
      mockDeleteStaff.mockResolvedValue(body);

      const { result } = renderHook(() => useDeleteStaff(), { wrapper });
      await result.current.mutateAsync("d-1");

      await waitFor(() => {
        expect(mockToastSuccess).toHaveBeenCalledTimes(1);
      });
      expect(mockToastSuccess.mock.calls[0][0]).toBe(body.message);
      expect(mockToastError).not.toHaveBeenCalled();
    });

    // Condition 19: every error restores a removed row and shows one toast.
    it.each([
      ["409 CONFLICT", "This staff member now has bookings. Try again.", 409, "CONFLICT"],
      ["409 STALE_WRITE", "This account changed while you were deleting. Try again.", 409, "STALE_WRITE"],
      ["404 NOT_FOUND", "Staff not found", 404, "NOT_FOUND"],
      ["429 with no code", "Too many requests. Try again later.", 429, undefined],
    ])("C19: %s restores the removed row and shows exactly one error toast with the server's error", async (_label, message, status, code) => {
      const snapshot = [makeStaff({ id: "keep" }), makeStaff({ id: "drop" })];
      queryClient.setQueryData<Staff[]>(staffKeys.list(), snapshot);
      mockDeleteStaff.mockRejectedValue(Object.assign(new Error(message), { status, code }));

      const { result } = renderHook(() => useDeleteStaff(), { wrapper });
      await expect(result.current.mutateAsync("drop")).rejects.toThrow(message);

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledTimes(1);
      });
      expect(mockToastError).toHaveBeenCalledWith(message);
      expect(mockToastSuccess).not.toHaveBeenCalled();
      expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual([
        makeStaff({ id: "keep" }),
        makeStaff({ id: "drop" }),
      ]);
    });
  });

  describe("useToggleStaffActive", () => {
    it("composes updateStaff with { id, data: { isActive } } and toasts activated", async () => {
      queryClient.setQueryData<Staff[]>(staffKeys.list(), [
        makeStaff({ id: "t-1", isActive: false }),
      ]);

      mockUpdateStaff.mockResolvedValue(makeStaff({ id: "t-1", isActive: true }));

      const { result } = renderHook(() => useToggleStaffActive(), { wrapper });
      await result.current.mutateAsync({ id: "t-1", isActive: true });

      expect(mockUpdateStaff).toHaveBeenCalledWith({
        id: "t-1",
        data: { isActive: true },
      });

      await waitFor(() => {
        expect(mockToastSuccess).toHaveBeenCalledWith("Staff activated");
      });
    });

    it("toasts deactivated when flipping active off", async () => {
      queryClient.setQueryData<Staff[]>(staffKeys.list(), [
        makeStaff({ id: "t-1", isActive: true }),
      ]);

      mockUpdateStaff.mockResolvedValue(makeStaff({ id: "t-1", isActive: false }));

      const { result } = renderHook(() => useToggleStaffActive(), { wrapper });
      await result.current.mutateAsync({ id: "t-1", isActive: false });

      await waitFor(() => {
        expect(mockToastSuccess).toHaveBeenCalledWith("Staff deactivated");
      });
    });

    it("rolls back on error", async () => {
      const snapshot = [makeStaff({ id: "t-1", isActive: true })];
      queryClient.setQueryData<Staff[]>(staffKeys.list(), snapshot);

      mockUpdateStaff.mockRejectedValue(new Error("toggle failed"));

      const { result } = renderHook(() => useToggleStaffActive(), { wrapper });

      await expect(
        result.current.mutateAsync({ id: "t-1", isActive: false })
      ).rejects.toThrow("toggle failed");

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("toggle failed");
      });
      expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual(snapshot);
    });

    // Condition 31: the toggle shares updateStaff and is not affected.
    it("C31: a 409 STALE_WRITE still rolls back and shows exactly one error toast with the server's message", async () => {
      const snapshot = [makeStaff({ id: "t-1", isActive: true })];
      queryClient.setQueryData<Staff[]>(staffKeys.list(), snapshot);
      const message = "This account changed while you were editing. Try again.";
      mockUpdateStaff.mockRejectedValue(
        Object.assign(new Error(message), { status: 409, code: "STALE_WRITE" })
      );

      const { result } = renderHook(() => useToggleStaffActive(), { wrapper });
      await expect(
        result.current.mutateAsync({ id: "t-1", isActive: false })
      ).rejects.toThrow(message);

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledTimes(1);
      });
      expect(mockToastError).toHaveBeenCalledWith(message);
      expect(queryClient.getQueryData<Staff[]>(staffKeys.list())).toEqual([
        makeStaff({ id: "t-1", isActive: true }),
      ]);
    });
  });

  describe("useResendInvite", () => {
    it("toasts the error message when the resend request fails", async () => {
      mockResendInvite.mockRejectedValue(new Error("Too many staff invites. Try again later."));

      const { result } = renderHook(() => useResendInvite(), { wrapper });

      await expect(result.current.mutateAsync("s-1")).rejects.toThrow(
        "Too many staff invites. Try again later."
      );

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith(
          "Too many staff invites. Try again later."
        );
      });
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });
  });
});
