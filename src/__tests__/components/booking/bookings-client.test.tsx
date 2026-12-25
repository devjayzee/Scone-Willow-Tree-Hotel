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
import type { Booking, BookingStatus } from "@/types/booking";
import type { RoomSummary } from "@/types/room";

// Mock the server-state hook modules at their edge, as staffs-client.test
// does; useBookingManagement and the components stay real.
const makeMutation = () => ({ mutateAsync: vi.fn(), isPending: false });
const mockUseBookings = vi.fn();
vi.mock("@/hooks/booking", () => ({
  useBookings: (...args: unknown[]) => mockUseBookings(...args),
  useCreateBooking: () => makeMutation(),
  useUpdateBooking: () => makeMutation(),
  useDeleteBooking: () => makeMutation(),
  useCheckInBooking: () => makeMutation(),
  useCheckOutBooking: () => makeMutation(),
  useUndoCheckOutBooking: () => makeMutation(),
  useCancelBooking: () => makeMutation(),
  useUndoCancelBooking: () => makeMutation(),
  useTogglePayment: () => makeMutation(),
}));
// The (closed) booking dialog's form hook asks for available rooms.
vi.mock("@/hooks/room", () => ({
  useAvailableRooms: () => ({ data: undefined, isLoading: false }),
}));

import { BookingsClient } from "@/components/booking/bookings-client";

// jsdom lacks these; Radix Dialog and DropdownMenu touch them.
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

// Fixed "today" after the stay's check-out, so the Undo items never render.
const TODAY = new Date("2026-06-15T12:00:00");

const rooms: RoomSummary[] = [
  { id: "r-1", roomNumber: "101", capacity: 2, pricePerNight: "150.00", description: null },
];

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

// Each row renders a mobile card and a desktop row, so the menu exists
// twice; opening the first is enough.
async function openRowMenu(booking: Booking, canDeleteBookings: boolean) {
  mockUseBookings.mockReturnValue({
    data: [booking],
    error: null,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  render(
    <BookingsClient
      initialBookings={[booking]}
      initialRooms={rooms}
      canDeleteBookings={canDeleteBookings}
    />
  );
  const [trigger] = screen.getAllByRole("button", {
    name: `Actions for booking ${booking.bookingRef}`,
  });
  fireEvent.keyDown(trigger, { key: "Enter" });
  return screen.findByRole("menu");
}

describe("BookingsClient passes canDeleteBookings to the row menu (AC2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(TODAY);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Checked out, not Cancelled: the old menu already shows an enabled
  // Delete on a Cancelled booking, so only Checked out proves the flag
  // reaches the menu.
  it("canDeleteBookings=true: a Checked-out row's menu has an enabled Delete", async () => {
    const menu = await openRowMenu(makeBooking("CHECKED_OUT"), true);

    const item = within(menu).queryByRole("menuitem", { name: /^delete$/i });
    expect(item).toBeInTheDocument();
    expect(item).not.toHaveAttribute("aria-disabled");
  });

  it("canDeleteBookings=false: a Cancelled row's menu has no Delete", async () => {
    const menu = await openRowMenu(makeBooking("CANCELLED"), false);

    expect(
      within(menu).queryByRole("menuitem", { name: /^delete$/i })
    ).not.toBeInTheDocument();
  });
});
