import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { DeleteStaffDialog } from "@/components/staff/delete-staff-dialog";
import type { Staff } from "@/types/staff";

// jsdom lacks these; Radix AlertDialog touches them.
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
    id: "s-1",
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

function renderDialog(staff: Staff | null) {
  return render(
    <DeleteStaffDialog
      open
      onOpenChange={vi.fn()}
      staff={staff}
      onConfirm={vi.fn()}
    />
  );
}

// The exact strings from contracts.md, "Delete dialog copy".
const COPY = {
  noBookings:
    "Are you sure you want to delete Alice Smith? This action cannot be undone.",
  setUpActive: (n: number) =>
    `Alice Smith has ${n} booking(s), so they will be deactivated instead of deleted. You can activate them again later.`,
  pending: (n: number) =>
    `Alice Smith has ${n} booking(s), so they will be kept and their invite cancelled. You can send a new one later with Resend invite.`,
  setUpInactive: (n: number) =>
    `Alice Smith has ${n} booking(s) and is already inactive, so nothing will change. Staff with bookings are kept, not deleted.`,
};

const dialog = () => screen.getByRole("alertdialog");

// The description is the dialog's accessible description, read across the
// name's own element.
function expectDescription(text: string) {
  expect(dialog()).toHaveAccessibleDescription(text);
  // The name sits in its own element inside the description.
  expect(within(dialog()).getByText("Alice Smith")).toBeInTheDocument();
}

function expectNoUndoWarning() {
  expect(dialog().textContent ?? "").not.toContain(
    "This action cannot be undone."
  );
}

describe("DeleteStaffDialog copy, judged from the staff prop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("C14: no bookings: asks to delete and warns it cannot be undone", () => {
    renderDialog(makeStaff({ _count: { bookings: 0 } }));

    expectDescription(COPY.noBookings);
  });

  it("C14: set up, active, with bookings: says they will be deactivated, without the undo warning", () => {
    renderDialog(
      makeStaff({ isActive: true, setupPending: false, _count: { bookings: 3 } })
    );

    expectDescription(COPY.setUpActive(3));
    expectNoUndoWarning();
  });

  it("C14: one booking renders '1 booking(s)'", () => {
    renderDialog(
      makeStaff({ isActive: true, setupPending: false, _count: { bookings: 1 } })
    );

    expectDescription(COPY.setUpActive(1));
  });

  it("C14/C15: Pending (setupPending true, isActive false) with bookings: shows the Pending copy, not the 'already inactive' one", () => {
    renderDialog(
      makeStaff({ isActive: false, setupPending: true, _count: { bookings: 2 } })
    );

    expectDescription(COPY.pending(2));
    expectNoUndoWarning();
  });

  it("C14: set up, already inactive, with bookings: says nothing will change, without the undo warning", () => {
    renderDialog(
      makeStaff({ isActive: false, setupPending: false, _count: { bookings: 4 } })
    );

    expectDescription(COPY.setUpInactive(4));
    expectNoUndoWarning();
  });

  it.each([
    ["no bookings", makeStaff()],
    ["set up active with bookings", makeStaff({ _count: { bookings: 2 } })],
    ["Pending with bookings", makeStaff({ isActive: false, setupPending: true, _count: { bookings: 2 } })],
    ["set up inactive with bookings", makeStaff({ isActive: false, _count: { bookings: 2 } })],
  ])("C14: %s keeps the title 'Delete Staff?' and the Delete button", (_label, staff) => {
    renderDialog(staff);

    expect(
      screen.getByRole("alertdialog", { name: "Delete Staff?" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("C16: renders with staff null without throwing", () => {
    expect(() => renderDialog(null)).not.toThrow();

    expect(
      screen.getByRole("alertdialog", { name: "Delete Staff?" })
    ).toBeInTheDocument();
  });

  // confirmDelete clears the selection on success while Radix is still fading
  // the dialog out. In jsdom Radix unmounts at once on open={false}, so the
  // fade-out is stood in for by staff={null} with open still true.
  it("C16: the selection becoming null while the dialog is still open keeps the last member's copy", () => {
    const { rerender } = renderDialog(
      makeStaff({ isActive: false, setupPending: false, _count: { bookings: 2 } })
    );

    expect(() =>
      rerender(
        <DeleteStaffDialog
          open
          onOpenChange={vi.fn()}
          staff={null}
          onConfirm={vi.fn()}
        />
      )
    ).not.toThrow();
    expectDescription(COPY.setUpInactive(2));
    expectNoUndoWarning();
  });

  // The app renders the dialog from the start, closed and with no selection,
  // so the member it is opened with arrives on a rerender, not on the mount.
  it("C16: first mounted with staff null, opened with a member, then cleared: keeps that member's copy", () => {
    const props = { onOpenChange: vi.fn(), onConfirm: vi.fn() };
    const { rerender } = render(
      <DeleteStaffDialog open={false} staff={null} {...props} />
    );

    rerender(
      <DeleteStaffDialog
        open
        staff={makeStaff({ isActive: false, setupPending: false, _count: { bookings: 2 } })}
        {...props}
      />
    );
    rerender(<DeleteStaffDialog open staff={null} {...props} />);

    expectDescription(COPY.setUpInactive(2));
    expectNoUndoWarning();
  });

  it("C14: a different member replaces the copy of the previous one", () => {
    const { rerender } = renderDialog(
      makeStaff({ isActive: false, setupPending: false, _count: { bookings: 2 } })
    );

    rerender(
      <DeleteStaffDialog
        open
        onOpenChange={vi.fn()}
        staff={makeStaff({ id: "s-2", firstName: "Bob", lastName: "Ray" })}
        onConfirm={vi.fn()}
      />
    );

    expect(dialog()).toHaveAccessibleDescription(
      "Are you sure you want to delete Bob Ray? This action cannot be undone."
    );
  });
});
