import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Staff } from "@/types/staff";

const makeMutation = () => ({ mutateAsync: vi.fn(), isPending: false });
const mockUseStaffs = vi.fn();
// Shared so a test can drive the request; isPending stays false, so the real
// useStaffManagement's own guard and close logic are what run.
const mockUpdate = makeMutation();
const mockResend = makeMutation();
// The Resend invite tests use the real useResendInvite (real isPending, real
// toasts, fetch mocked); every other test keeps the plain mock and renders
// without a QueryClientProvider. The choice is fixed for a whole test, so
// one component never switches between the two.
const resendMode = vi.hoisted(() => ({ real: false }));
vi.mock("@/hooks/staff", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/staff")>();
  return {
    useStaffs: (...args: unknown[]) => mockUseStaffs(...args),
    useCreateStaff: () => makeMutation(),
    useUpdateStaff: () => mockUpdate,
    useDeleteStaff: () => makeMutation(),
    useToggleStaffActive: () => makeMutation(),
    useResendInvite: () => {
      const impl = resendMode.real ? actual.useResendInvite : () => mockResend;
      return impl();
    },
  };
});

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

import { StaffsClient } from "@/components/staff/staffs-client";

// jsdom lacks these; Radix Dialog, Select and DropdownMenu touch them.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => {};
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function makeStaff(overrides: Partial<Staff> = {}): Staff {
  return {
    id: "other",
    firstName: "Alice",
    lastName: "Smith",
    email: "alice@example.com",
    role: "STAFF",
    isActive: true,
    setupPending: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    _count: { bookings: 0 },
    ...overrides,
  };
}

const me = makeStaff({ id: "me", firstName: "Gina", lastName: "Manager" });
const other = makeStaff();

async function editRowAndChangeEmail(name: string) {
  // Each row renders a mobile card and a desktop row, so the menu exists twice.
  const [trigger] = screen.getAllByRole("button", {
    name: `Actions for ${name}`,
  });
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /edit/i }));
  fireEvent.change(await screen.findByRole("textbox", { name: /email/i }), {
    target: { value: "right.person@example.com" },
  });
}

describe("StaffsClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseStaffs.mockReturnValue({
      data: [me, other],
      error: null,
      isLoading: false,
      isFetching: false,
      refetch: vi.fn(),
    });
  });

  it("passes currentUserId to the dialog: editing your own row shows no access-reset warning", async () => {
    render(<StaffsClient initialStaffs={[me, other]} currentUserId="me" />);

    await editRowAndChangeEmail("Gina Manager");

    expect(screen.queryByRole("status")?.textContent ?? "").not.toContain(
      "resets access"
    );
    expect(
      screen.getByRole("button", { name: "Save Changes" })
    ).toBeInTheDocument();
  });

  it("guard: editing someone else's row shows the warning", async () => {
    render(<StaffsClient initialStaffs={[me, other]} currentUserId="me" />);

    await editRowAndChangeEmail("Alice Smith");

    expect(screen.getByRole("status")).toHaveTextContent("resets access");
    expect(
      screen.getByRole("button", { name: "Save and reset access" })
    ).toBeInTheDocument();
  });
});

async function openMenuOf(name: string) {
  // Each row renders a mobile card and a desktop row, so the menu exists twice.
  const [trigger] = screen.getAllByRole("button", { name: `Actions for ${name}` });
  fireEvent.keyDown(trigger, { key: "Enter" });
  return screen.findByRole("menu");
}

async function resendItemOf(name: string) {
  await openMenuOf(name);
  return screen.findByRole("menuitem", { name: /resend invite/i });
}

// Conditions 35 and 36, through the real hook and the real useResendInvite: a
// click on a disabled Resend invite item still runs its onClick in jsdom, so
// the hook's guard has to hold, and each request shows exactly one toast.
describe("StaffsClient Resend invite while a resend is in flight", () => {
  const ann = makeStaff({ id: "a", firstName: "Ann", lastName: "Lee", isActive: false, setupPending: true });
  const bob = makeStaff({ id: "b", firstName: "Bob", lastName: "Ray", isActive: false, setupPending: true });

  let fetchSpy: ReturnType<typeof vi.spyOn>;

  const okResponse = () =>
    new Response(JSON.stringify({ ok: true, inviteEmailSent: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  const emailNotSentResponse = () =>
    new Response(JSON.stringify({ ok: true, inviteEmailSent: false }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  const failedResponse = () =>
    new Response(JSON.stringify({ error: "Failed to resend invite" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });

  // Every request waits until the gate opens, then gets its own response.
  function gatedFetch(respond: () => Response) {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    fetchSpy.mockImplementation(async () => {
      await gate;
      return respond();
    });
    return open;
  }

  function renderClient() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <StaffsClient initialStaffs={[me, ann, bob]} currentUserId="me" />
      </QueryClientProvider>
    );
  }

  const openResendItem = () =>
    screen.getByRole("menuitem", { name: /resend invite/i });

  beforeEach(() => {
    vi.clearAllMocks();
    resendMode.real = true;
    fetchSpy = vi.spyOn(globalThis, "fetch");
    mockUseStaffs.mockReturnValue({
      data: [me, ann, bob],
      error: null,
      isLoading: false,
      isFetching: false,
      refetch: vi.fn(),
    });
  });

  afterEach(() => {
    resendMode.real = false;
    fetchSpy.mockRestore();
  });

  it("C35: after one Resend invite click, another row's Resend invite item is disabled", async () => {
    const open = gatedFetch(okResponse);
    renderClient();

    fireEvent.click(await resendItemOf("Ann Lee"));
    await resendItemOf("Bob Ray");

    await waitFor(() => {
      expect(openResendItem()).toHaveAttribute("aria-disabled", "true");
    });
    expect(openResendItem()).toHaveAttribute("data-disabled");

    await act(async () => {
      open();
    });
  });

  it("C35/C36: a click on a disabled Resend invite item sends no second request and adds no toast", async () => {
    const open = gatedFetch(okResponse);
    renderClient();

    fireEvent.click(await resendItemOf("Ann Lee"));
    await resendItemOf("Bob Ray");
    await waitFor(() => {
      expect(openResendItem()).toHaveAttribute("aria-disabled", "true");
    });
    fireEvent.click(openResendItem());

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith("/api/staffs/a/resend-invite", {
      method: "POST",
    });

    await act(async () => {
      open();
    });
    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledTimes(1);
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("Invite resent");
    expect(mockToastError).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["succeeds", okResponse, () => mockToastSuccess, "Invite resent"],
    ["fails", failedResponse, () => mockToastError, "Failed to resend invite"],
  ])("C35/C36: after the resend %s, it shows one toast, the items are enabled and the next click sends", async (_label, respond, toastFn, toastText) => {
    const open = gatedFetch(respond);
    renderClient();

    fireEvent.click(await resendItemOf("Ann Lee"));
    await resendItemOf("Bob Ray");
    await waitFor(() => {
      expect(openResendItem()).toHaveAttribute("aria-disabled", "true");
    });

    await act(async () => {
      open();
    });

    await waitFor(() => {
      expect(openResendItem()).not.toHaveAttribute("aria-disabled");
    });
    expect(toastFn()).toHaveBeenCalledTimes(1);
    expect(toastFn()).toHaveBeenCalledWith(toastText);

    fetchSpy.mockImplementation(async () => okResponse());
    fireEvent.click(openResendItem());

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
    expect(fetchSpy).toHaveBeenLastCalledWith("/api/staffs/b/resend-invite", {
      method: "POST",
    });
  });

  // AC2 and C2.7: a failed send (200, inviteEmailSent false) shows the Q3
  // error once and leaves Resend invite usable, so "Try Resend invite
  // again" works.
  it("C2.7: after the resend answers inviteEmailSent false, it shows one error toast, the items are enabled and the next click sends", async () => {
    const open = gatedFetch(emailNotSentResponse);
    renderClient();

    fireEvent.click(await resendItemOf("Ann Lee"));
    await resendItemOf("Bob Ray");
    await waitFor(() => {
      expect(openResendItem()).toHaveAttribute("aria-disabled", "true");
    });

    await act(async () => {
      open();
    });

    await waitFor(() => {
      expect(openResendItem()).not.toHaveAttribute("aria-disabled");
    });
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith(
      "The invite email couldn't be sent. Try Resend invite again later.",
      { duration: 10000 }
    );
    expect(mockToastSuccess).not.toHaveBeenCalled();

    fetchSpy.mockImplementation(async () => okResponse());
    fireEvent.click(openResendItem());

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
    expect(fetchSpy).toHaveBeenLastCalledWith("/api/staffs/b/resend-invite", {
      method: "POST",
    });
  });
});

// Conditions 28 and 29 on the screen: StaffDialog shows saveStaff's rejection
// inline, so only a STALE_WRITE 409 may close the dialog without one.
describe("StaffsClient edit dialog errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mutateAsync.mockReset();
    mockUseStaffs.mockReturnValue({
      data: [me, other],
      error: null,
      isLoading: false,
      isFetching: false,
      refetch: vi.fn(),
    });
  });

  async function editLastNameAndSave(value: string) {
    await openMenuOf("Alice Smith");
    fireEvent.click(await screen.findByRole("menuitem", { name: /edit/i }));
    fireEvent.change(await screen.findByLabelText(/last name/i), {
      target: { value },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  }

  it("C28: a 409 STALE_WRITE closes the dialog with no inline message", async () => {
    const message = "This account changed while you were editing. Try again.";
    mockUpdate.mutateAsync.mockRejectedValue(
      Object.assign(new Error(message), { status: 409, code: "STALE_WRITE" })
    );
    render(<StaffsClient initialStaffs={[me, other]} currentUserId="me" />);

    await editLastNameAndSave("Smythe");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it("C29: a 409 CONFLICT keeps the dialog open with the typed value and the inline message", async () => {
    mockUpdate.mutateAsync.mockRejectedValue(
      Object.assign(new Error("Email already exists"), { status: 409, code: "CONFLICT" })
    );
    render(<StaffsClient initialStaffs={[me, other]} currentUserId="me" />);

    await editLastNameAndSave("Smythe");

    expect(await screen.findByText("Email already exists")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Edit Staff" })).toBeInTheDocument();
    expect(screen.getByLabelText(/last name/i)).toHaveValue("Smythe");
  });
});
