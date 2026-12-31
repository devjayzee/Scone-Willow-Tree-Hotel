import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const makeMutation = () => ({
  mutateAsync: vi.fn(),
  isPending: false,
});
const mockUseStaffs = vi.fn();
const mockCreate = makeMutation();
const mockUpdate = makeMutation();
const mockDelete = makeMutation();
const mockToggleActive = makeMutation();
const mockResendInvite = makeMutation();

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

vi.mock("@/hooks/staff", () => ({
  useStaffs: (...args: unknown[]) => mockUseStaffs(...args),
  useCreateStaff: () => mockCreate,
  useUpdateStaff: () => mockUpdate,
  useDeleteStaff: () => mockDelete,
  useToggleStaffActive: () => mockToggleActive,
  useResendInvite: () => mockResendInvite,
}));

import type { Staff } from "@/types/staff";
import type { StaffFormData } from "@/components/staff/staff-dialog";
import { useStaffManagement } from "@/hooks/use-staff-management";

function makeStaff(overrides: Partial<Staff> = {}): Staff {
  return {
    id: "s-1",
    firstName: "Jane",
    lastName: "Smith",
    email: "jane@sconewillowtree.com",
    role: "STAFF",
    isActive: true,
    setupPending: false,
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
    _count: { bookings: 0 },
    ...overrides,
  };
}

const formData = {
  firstName: "New",
  lastName: "Hire",
  email: "new.hire@sconewillowtree.com",
  role: "STAFF" as const,
};

function setup(initialStaffs: Staff[] = []) {
  mockUseStaffs.mockReturnValue({
    data: initialStaffs,
    error: null,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  return renderHook(() => useStaffManagement({ initialStaffs }));
}

describe("useStaffManagement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.isPending = false;
    mockUpdate.isPending = false;
    mockDelete.isPending = false;
    mockToggleActive.isPending = false;
  });

  describe("dialog open callbacks", () => {
    it("openAddDialog clears selection and opens the staff dialog", () => {
      const { result } = setup();
      act(() => result.current.openAddDialog());

      expect(result.current.selectedStaff).toBeNull();
      expect(result.current.staffDialogOpen).toBe(true);
    });

    it("openEditDialog selects a staff member and opens the staff dialog", () => {
      const staff = makeStaff();
      const { result } = setup();
      act(() => result.current.openEditDialog(staff));

      expect(result.current.selectedStaff).toBe(staff);
      expect(result.current.staffDialogOpen).toBe(true);
    });

    it("openDeleteDialog selects a staff member and opens the delete dialog", () => {
      const staff = makeStaff();
      const { result } = setup();
      act(() => result.current.openDeleteDialog(staff));

      expect(result.current.selectedStaff).toBe(staff);
      expect(result.current.deleteDialogOpen).toBe(true);
    });
  });

  describe("saveStaff", () => {
    it("calls createMutation (no password) when no staff is selected", async () => {
      mockCreate.mutateAsync.mockResolvedValue(makeStaff());
      const { result } = setup();

      await act(async () => {
        await result.current.saveStaff(formData);
      });

      expect(mockCreate.mutateAsync).toHaveBeenCalledWith(formData);
      expect(mockUpdate.mutateAsync).not.toHaveBeenCalled();
      expect(result.current.staffDialogOpen).toBe(false);
      expect(result.current.selectedStaff).toBeNull();
    });

    it("calls updateMutation with the selected staff's id, excluding password rotation", async () => {
      mockUpdate.mutateAsync.mockResolvedValue(makeStaff());
      const existing = makeStaff({ id: "s-existing" });
      const { result } = setup();
      act(() => result.current.openEditDialog(existing));

      await act(async () => {
        await result.current.saveStaff(formData);
      });

      // Role is unchanged (STAFF on both), so it is not sent.
      expect(mockUpdate.mutateAsync).toHaveBeenCalledWith({
        id: "s-existing",
        data: {
          firstName: "New",
          lastName: "Hire",
          email: "new.hire@sconewillowtree.com",
        },
      });
      expect(mockCreate.mutateAsync).not.toHaveBeenCalled();
      expect(result.current.staffDialogOpen).toBe(false);
      expect(result.current.selectedStaff).toBeNull();
    });
  });

  describe("saveStaff email payload on update", () => {
    const edit = {
      firstName: "Janet",
      lastName: "Smythe",
      role: "MANAGER" as const,
    };

    it.each([
      ["unchanged", "jane@sconewillowtree.com"],
      ["case-only changed", "  JANE@SconeWillowTree.com "],
    ])("omits the email when it is %s", async (_label, email) => {
      mockUpdate.mutateAsync.mockResolvedValue(makeStaff());
      const { result } = setup();
      act(() => result.current.openEditDialog(makeStaff({ id: "s-9" })));

      await act(async () => {
        await result.current.saveStaff({ ...edit, email });
      });

      const arg = mockUpdate.mutateAsync.mock.calls[0][0];
      expect(arg.data).not.toHaveProperty("email");
      expect(arg).toEqual({ id: "s-9", data: edit });
    });

    it("sends the email when it really changed", async () => {
      mockUpdate.mutateAsync.mockResolvedValue(makeStaff());
      const { result } = setup();
      act(() => result.current.openEditDialog(makeStaff({ id: "s-9" })));

      await act(async () => {
        await result.current.saveStaff({
          ...edit,
          email: "right.person@sconewillowtree.com",
        });
      });

      expect(mockUpdate.mutateAsync).toHaveBeenCalledWith({
        id: "s-9",
        data: { ...edit, email: "right.person@sconewillowtree.com" },
      });
    });
  });

  // Conditions 22 to 26: only the fields that differ from the row the dialog
  // opened with are sent.
  describe("saveStaff sends only the changed fields", () => {
    const row = () =>
      makeStaff({
        id: "s-7",
        firstName: "Ann",
        lastName: "Lee",
        email: "ann@x.com",
        role: "STAFF",
      });
    const unchangedForm: StaffFormData = {
      firstName: "Ann",
      lastName: "Lee",
      email: "ann@x.com",
      role: "STAFF",
    };

    beforeEach(() => {
      mockUpdate.mutateAsync.mockReset();
    });
    afterEach(() => {
      mockUpdate.mutateAsync.mockReset();
    });

    async function save(form: StaffFormData, selected: Staff = row()) {
      mockUpdate.mutateAsync.mockResolvedValue(selected);
      const hook = setup();
      act(() => hook.result.current.openEditDialog(selected));
      await act(async () => {
        await hook.result.current.saveStaff(form);
      });
      return hook;
    }

    it("C22: a role-only change sends exactly { role }", async () => {
      await save({ ...unchangedForm, role: "MANAGER" });

      expect(mockUpdate.mutateAsync.mock.calls[0][0]).toEqual({
        id: "s-7",
        data: { role: "MANAGER" },
      });
    });

    it("C22: an email and role change sends exactly { email, role }", async () => {
      await save({ ...unchangedForm, email: "ann.lee@x.com", role: "MANAGER" });

      expect(mockUpdate.mutateAsync.mock.calls[0][0]).toEqual({
        id: "s-7",
        data: { email: "ann.lee@x.com", role: "MANAGER" },
      });
    });

    it("C22: a last-name edit from a stale row (role STAFF, server MANAGER) sends exactly { lastName }, so the other GM's role survives", async () => {
      // The cached row still says STAFF; another GM made them MANAGER. The
      // dialog was filled from the stale row, so its role field says STAFF.
      await save({ ...unchangedForm, lastName: "Leigh" });

      expect(mockUpdate.mutateAsync).toHaveBeenCalledTimes(1);
      expect(mockUpdate.mutateAsync.mock.calls[0][0]).toEqual({
        id: "s-7",
        data: { lastName: "Leigh" },
      });
    });

    it("C23: names are compared exactly, so ' Ann' versus 'Ann' sends { firstName: ' Ann' }", async () => {
      await save({ ...unchangedForm, firstName: " Ann" });

      expect(mockUpdate.mutateAsync.mock.calls[0][0]).toEqual({
        id: "s-7",
        data: { firstName: " Ann" },
      });
    });

    it("C24: an email that differs only by case and spaces counts as nothing changed: no request, dialog closed, selection cleared", async () => {
      const { result } = await save({ ...unchangedForm, email: " ANN@x.com " });

      expect(mockUpdate.mutateAsync).not.toHaveBeenCalled();
      expect(result.current.staffDialogOpen).toBe(false);
      expect(result.current.selectedStaff).toBeNull();
    });

    it("C24: a real email change is sent as typed", async () => {
      await save({ ...unchangedForm, email: " Ann.Lee@X.com " });

      expect(mockUpdate.mutateAsync.mock.calls[0][0]).toEqual({
        id: "s-7",
        data: { email: " Ann.Lee@X.com " },
      });
    });

    it("C25: nothing changed: no request, dialog closed, selection cleared", async () => {
      const { result } = await save(unchangedForm);

      expect(mockUpdate.mutateAsync).not.toHaveBeenCalled();
      expect(mockCreate.mutateAsync).not.toHaveBeenCalled();
      expect(result.current.staffDialogOpen).toBe(false);
      expect(result.current.selectedStaff).toBeNull();
    });

    it("C26: own row, a role change sends exactly { role }; the 400 refusal is rethrown and the dialog stays open with the selection", async () => {
      const own = makeStaff({ id: "me", firstName: "Gina", lastName: "Manager", email: "gina@x.com", role: "GENERAL_MANAGER" });
      const refusal = Object.assign(new Error("Cannot change your own role"), {
        status: 400,
        code: "BUSINESS_RULE_VIOLATION",
      });
      mockUpdate.mutateAsync.mockRejectedValue(refusal);
      const { result } = setup();
      act(() => result.current.openEditDialog(own));

      let outcome: unknown = "unset";
      await act(async () => {
        outcome = await result.current
          .saveStaff({ firstName: "Gina", lastName: "Manager", email: "gina@x.com", role: "MANAGER" })
          .then(() => "resolved", (e: unknown) => e);
      });

      expect(mockUpdate.mutateAsync.mock.calls[0][0]).toEqual({
        id: "me",
        data: { role: "MANAGER" },
      });
      expect(outcome).toBe(refusal);
      expect(result.current.staffDialogOpen).toBe(true);
      expect(result.current.selectedStaff).toBe(own);
    });
  });

  // Conditions 28 and 29: a STALE_WRITE 409 closes the dialog; every other
  // error keeps it open. Decided by `code`, not by status.
  describe("saveStaff errors", () => {
    const selected = () => makeStaff({ id: "s-8", lastName: "Smith" });
    const changedForm = {
      firstName: "Jane",
      lastName: "Smythe",
      email: "jane@sconewillowtree.com",
      role: "STAFF" as const,
    };
    const apiError = (message: string, status?: number, code?: string) =>
      Object.assign(new Error(message), { status, code });

    beforeEach(() => {
      mockUpdate.mutateAsync.mockReset();
    });
    afterEach(() => {
      mockUpdate.mutateAsync.mockReset();
    });

    async function saveRejecting(error: Error) {
      mockUpdate.mutateAsync.mockRejectedValue(error);
      const staff = selected();
      const hook = setup();
      act(() => hook.result.current.openEditDialog(staff));
      let outcome: unknown = "unset";
      await act(async () => {
        outcome = await hook.result.current
          .saveStaff(changedForm)
          .then(() => "resolved", (e: unknown) => e);
      });
      return { ...hook, staff, outcome };
    }

    it("C28: a 409 STALE_WRITE resolves (no rethrow), closes the dialog and clears the selection", async () => {
      const { result, outcome } = await saveRejecting(
        apiError("This account changed while you were editing. Try again.", 409, "STALE_WRITE")
      );

      expect(mockUpdate.mutateAsync).toHaveBeenCalledTimes(1);
      expect(outcome).toBe("resolved");
      expect(result.current.staffDialogOpen).toBe(false);
      expect(result.current.selectedStaff).toBeNull();
    });

    // Every non-STALE_WRITE error takes the same branch: one row with the
    // same status as a stale write, one with no code at all.
    it.each([
      ["409 CONFLICT", apiError("Email already exists", 409, "CONFLICT")],
      ["429 with no code", apiError("Too many requests. Try again later.", 429)],
    ])("C29: %s is rethrown and keeps the dialog open with the selection", async (_label, error) => {
      const { result, staff, outcome } = await saveRejecting(error);

      expect(outcome).toBe(error);
      expect(result.current.staffDialogOpen).toBe(true);
      expect(result.current.selectedStaff).toBe(staff);
    });
  });

  describe("confirmDelete", () => {
    it("C19: a delete error adds no toast of its own (the mutation's onError shows the one toast)", async () => {
      mockDelete.mutateAsync.mockRejectedValueOnce(
        Object.assign(new Error("Staff not found"), { status: 404, code: "NOT_FOUND" })
      );
      const { result } = setup();
      act(() => result.current.openDeleteDialog(makeStaff()));

      await act(async () => {
        await result.current.confirmDelete();
      });

      expect(mockToastError).not.toHaveBeenCalled();
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    it("does nothing when no staff is selected", async () => {
      const { result } = setup();

      await act(async () => {
        await result.current.confirmDelete();
      });

      expect(mockDelete.mutateAsync).not.toHaveBeenCalled();
    });

    it("deletes the selected staff and closes the delete dialog", async () => {
      mockDelete.mutateAsync.mockResolvedValue(undefined);
      const staff = makeStaff();
      const { result } = setup();
      act(() => result.current.openDeleteDialog(staff));

      await act(async () => {
        await result.current.confirmDelete();
      });

      expect(mockDelete.mutateAsync).toHaveBeenCalledWith(staff.id);
      expect(result.current.deleteDialogOpen).toBe(false);
      expect(result.current.selectedStaff).toBeNull();
    });

    it("swallows a delete error (handled by the mutation's onError)", async () => {
      mockDelete.mutateAsync.mockRejectedValue(new Error("boom"));
      const staff = makeStaff();
      const { result } = setup();
      act(() => result.current.openDeleteDialog(staff));

      await act(async () => {
        await result.current.confirmDelete();
      });

      expect(result.current.deleteDialogOpen).toBe(true);
    });
  });

  describe("toggleActive", () => {
    it("flips isActive via the toggle mutation", async () => {
      const staff = makeStaff({ isActive: true });
      const { result } = setup();

      await act(async () => {
        await result.current.toggleActive(staff);
      });

      expect(mockToggleActive.mutateAsync).toHaveBeenCalledWith({
        id: staff.id,
        isActive: false,
      });
    });

    it("resolves when the request fails (the mutation's onError already toasted)", async () => {
      mockToggleActive.mutateAsync.mockRejectedValueOnce(new Error("boom"));
      const staff = makeStaff({ isActive: true });
      const { result } = setup();

      let outcome: unknown = "unset";
      await act(async () => {
        outcome = await result.current.toggleActive(staff).then(
          () => "resolved",
          (e: unknown) => e
        );
      });

      expect(mockToggleActive.mutateAsync).toHaveBeenCalledTimes(1);
      expect(outcome).toBe("resolved");
    });
  });

  describe("resendInvite", () => {
    it("resends an invite for the given staff id", async () => {
      const staff = makeStaff({ isActive: false });
      const { result } = setup();

      await act(async () => {
        await result.current.resendInvite(staff);
      });

      expect(mockResendInvite.mutateAsync).toHaveBeenCalledWith(staff.id);
    });

    it("resolves when the request fails (the mutation's onError already toasted)", async () => {
      mockResendInvite.mutateAsync.mockRejectedValueOnce(new Error("boom"));
      const staff = makeStaff({ isActive: false });
      const { result } = setup();

      let outcome: unknown = "unset";
      await act(async () => {
        outcome = await result.current.resendInvite(staff).then(
          () => "resolved",
          (e: unknown) => e
        );
      });

      expect(mockResendInvite.mutateAsync).toHaveBeenCalledTimes(1);
      expect(outcome).toBe("resolved");
    });
  });

  // Conditions 32 to 35: one resend at a time, across all rows. Unless a test
  // sets it, mockResendInvite.isPending stays false, so the guard against a
  // second call cannot rely on it.
  describe("resendInvite guard", () => {
    const rowA = () => makeStaff({ id: "a", isActive: false, setupPending: true });
    const rowB = () => makeStaff({ id: "b", isActive: false, setupPending: true });

    function deferred() {
      let resolve!: (value: { ok: true }) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<{ ok: true }>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    beforeEach(() => {
      mockResendInvite.mutateAsync.mockReset();
      mockResendInvite.isPending = false;
    });
    afterEach(() => {
      mockResendInvite.mutateAsync.mockReset();
      mockResendInvite.isPending = false;
    });

    it("C32: two calls in the same tick, with the first still pending, send one request", async () => {
      const request = deferred();
      mockResendInvite.mutateAsync.mockReturnValue(request.promise);
      const { result } = setup();

      let first!: Promise<void>;
      let second!: Promise<void>;
      act(() => {
        first = result.current.resendInvite(rowA());
        second = result.current.resendInvite(rowA());
      });

      expect(mockResendInvite.mutateAsync).toHaveBeenCalledTimes(1);

      await act(async () => {
        request.resolve({ ok: true });
        await Promise.all([first, second]);
      });
    });

    it("C33: while row A's resend is pending, a resend for row B sends nothing", async () => {
      const request = deferred();
      mockResendInvite.mutateAsync.mockReturnValue(request.promise);
      const { result } = setup();

      let first!: Promise<void>;
      act(() => {
        first = result.current.resendInvite(rowA());
      });
      // A re-render has happened; row A's request is still pending.
      let second!: Promise<void>;
      act(() => {
        second = result.current.resendInvite(rowB());
      });

      expect(mockResendInvite.mutateAsync).toHaveBeenCalledTimes(1);
      expect(mockResendInvite.mutateAsync).toHaveBeenCalledWith("a");

      await act(async () => {
        request.resolve({ ok: true });
        await Promise.all([first, second]);
      });
    });

    // isResendingInvite follows the resend mutation's isPending.
    it("C35: isResendingInvite is true while the resend mutation is pending", () => {
      mockResendInvite.isPending = true;
      const { result } = setup();

      expect(result.current.isResendingInvite).toBe(true);
    });

    it("C34/C35: isResendingInvite goes back to false when the resend mutation settles", () => {
      mockResendInvite.isPending = true;
      const { result, rerender } = setup();
      expect(result.current.isResendingInvite).toBe(true);

      mockResendInvite.isPending = false;
      rerender();

      expect(result.current.isResendingInvite).toBe(false);
    });

    it.each([
      ["500", Object.assign(new Error("Internal server error"), { status: 500, code: "INTERNAL_ERROR" })],
      ["429", Object.assign(new Error("Too many staff invites. Try again later."), { status: 429 })],
      ["a network failure", new TypeError("Failed to fetch")],
    ])("C34: after the first request rejects with %s, the next call sends", async (_label, error) => {
      mockResendInvite.mutateAsync.mockRejectedValueOnce(error);
      mockResendInvite.mutateAsync.mockResolvedValueOnce({ ok: true });
      const { result } = setup();

      await act(async () => {
        await result.current.resendInvite(rowA());
      });
      await act(async () => {
        await result.current.resendInvite(rowB());
      });

      expect(mockResendInvite.mutateAsync).toHaveBeenCalledTimes(2);
      expect(mockResendInvite.mutateAsync).toHaveBeenLastCalledWith("b");
    });

    it("C34: after the first request resolves, the next call sends", async () => {
      mockResendInvite.mutateAsync.mockResolvedValue({ ok: true });
      const { result } = setup();

      await act(async () => {
        await result.current.resendInvite(rowA());
      });
      await act(async () => {
        await result.current.resendInvite(rowB());
      });

      expect(mockResendInvite.mutateAsync).toHaveBeenCalledTimes(2);
      expect(mockResendInvite.mutateAsync).toHaveBeenLastCalledWith("b");
    });
  });

  describe("search filtering", () => {
    it("filters staff by first name, last name, or email, case-insensitively", () => {
      const staffs = [
        makeStaff({ id: "s-1", firstName: "Alice", lastName: "Baker", email: "alice@x.com" }),
        makeStaff({ id: "s-2", firstName: "Bob", lastName: "Carter", email: "bob@x.com" }),
      ];
      const { result } = setup(staffs);

      act(() => result.current.updateSearch("alice"));
      expect(result.current.filteredStaffs).toEqual([staffs[0]]);

      act(() => result.current.updateSearch("carter"));
      expect(result.current.filteredStaffs).toEqual([staffs[1]]);

      act(() => result.current.updateSearch(""));
      expect(result.current.filteredStaffs).toEqual(staffs);
    });
  });

  describe("isProcessing", () => {
    it("is true when any mutation is pending", () => {
      mockToggleActive.isPending = true;
      const { result } = setup();

      expect(result.current.isProcessing).toBe(true);
    });
  });
});
