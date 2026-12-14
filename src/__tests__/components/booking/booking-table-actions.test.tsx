import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  beforeEach,
  afterEach,
} from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { BookingTableActions } from "@/components/booking/booking-table-actions";
import type { Booking, BookingStatus } from "@/types/booking";

// jsdom lacks these; Radix DropdownMenu touches them when opening.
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

// Fixed "today" well after the stay's check-out, so the Undo items never
// render and the menu is the same on every run.
const TODAY = new Date("2026-06-15T12:00:00");

function makeBooking(status: BookingStatus): Booking {
  return {
    id: "b-1",
    bookingRef: "BK-TEST-0001",
    roomId: "r-1",
    guestName: "Jane Smith",
    guestPhone: "0400111333",
    checkIn: "2026-05-01",
    checkOut: "2026-05-03",
    ratePerNight: "150.00",
    status,
    isPaid: false,
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
    room: { id: "r-1", roomNumber: "101", capacity: 2, pricePerNight: "150.00" },
  };
}

const handlers = {
  onView: vi.fn(),
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  onTogglePayment: vi.fn(),
  onCheckIn: vi.fn(),
  onCheckOut: vi.fn(),
  onUndoCheckOut: vi.fn(),
  onCancel: vi.fn(),
  onUndoCancel: vi.fn(),
};

async function openMenu(booking: Booking, canDelete: boolean) {
  render(
    <BookingTableActions booking={booking} canDelete={canDelete} {...handlers} />
  );
  fireEvent.keyDown(
    screen.getByRole("button", {
      name: `Actions for booking ${booking.bookingRef}`,
    }),
    { key: "Enter" }
  );
  return screen.findByRole("menu");
}

function deleteItem(menu: HTMLElement) {
  return within(menu).queryByRole("menuitem", { name: /^delete$/i });
}

describe("BookingTableActions Delete item (AC2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(TODAY);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("GM (canDelete=true)", () => {
    it("guard: Cancelled booking shows an enabled Delete that calls onDelete with the booking", async () => {
      const booking = makeBooking("CANCELLED");
      const menu = await openMenu(booking, true);

      const item = deleteItem(menu);
      expect(item).toBeInTheDocument();
      expect(item).not.toHaveAttribute("aria-disabled");

      fireEvent.click(item as HTMLElement);
      expect(handlers.onDelete).toHaveBeenCalledTimes(1);
      expect(handlers.onDelete).toHaveBeenCalledWith(booking);
    });

    it("Checked-out booking shows an enabled Delete that calls onDelete with the booking", async () => {
      const booking = makeBooking("CHECKED_OUT");
      const menu = await openMenu(booking, true);

      const item = deleteItem(menu);
      expect(item).toBeInTheDocument();
      expect(item).not.toHaveAttribute("aria-disabled");

      fireEvent.click(item as HTMLElement);
      expect(handlers.onDelete).toHaveBeenCalledTimes(1);
      expect(handlers.onDelete).toHaveBeenCalledWith(booking);
    });

    it.each<BookingStatus>(["CONFIRMED", "CHECKED_IN"])(
      "%s booking has no Delete item and no trailing separator",
      async (status) => {
        const menu = await openMenu(makeBooking(status), true);

        expect(deleteItem(menu)).not.toBeInTheDocument();
        expect(within(menu).getAllByRole("separator")).toHaveLength(1);
        expect(menu.lastElementChild).not.toHaveAttribute("role", "separator");
      }
    );
  });

  describe("Manager or Staff (canDelete=false)", () => {
    it.each<BookingStatus>([
      "CANCELLED",
      "CHECKED_OUT",
      "CONFIRMED",
      "CHECKED_IN",
    ])(
      "%s booking has no Delete item and no trailing separator",
      async (status) => {
        const menu = await openMenu(makeBooking(status), false);

        expect(deleteItem(menu)).not.toBeInTheDocument();
        expect(within(menu).getAllByRole("separator")).toHaveLength(1);
        expect(menu.lastElementChild).not.toHaveAttribute("role", "separator");
      }
    );
  });
});
