import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { BookingDetailsDialog } from "@/components/booking/booking-details-dialog";
import type { Booking } from "@/types/booking";

// The rate saved on the booking (150) differs from the room's current
// price (200), so every figure shows which one the dialog priced from.
// No other displayed field contains "200" (ref, phone, dates are chosen
// so), which lets the last test scan the whole dialog for it.
function makeBooking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: "b-1",
    bookingRef: "BK-TEST-0001",
    roomId: "r-1",
    guestName: "Jane Smith",
    guestEmail: "jane@example.com",
    guestPhone: "0400111333",
    checkIn: "2026-05-01",
    checkOut: "2026-05-03",
    ratePerNight: "150.00",
    bondDeposit: "50.00",
    status: "CONFIRMED",
    isPaid: false,
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
    room: { id: "r-1", roomNumber: "101", capacity: 2, pricePerNight: "200.00" },
    ...overrides,
  };
}

function renderDialog(booking: Booking) {
  render(
    <BookingDetailsDialog open onOpenChange={vi.fn()} booking={booking} />
  );
  return screen.getByRole("dialog", { name: booking.bookingRef });
}

// The Total row holds the "Total" label and its amount side by side.
function totalRow(dialog: HTMLElement) {
  return within(dialog).getByText("Total").parentElement as HTMLElement;
}

describe("BookingDetailsDialog pricing (AC1)", () => {
  it("header shows the booking's saved rate per night, not the room's current price", () => {
    const dialog = renderDialog(makeBooking());

    expect(
      within(dialog).getByText("$150/night · 2 nights")
    ).toBeInTheDocument();
  });

  it("price breakdown multiplies the booking's saved rate by the nights", () => {
    const dialog = renderDialog(makeBooking());

    expect(within(dialog).getByText("$150 × 2 nights")).toBeInTheDocument();
    expect(within(dialog).getByText("$300.00")).toBeInTheDocument();
  });

  it("grand total is the saved-rate room total plus the bond", () => {
    const dialog = renderDialog(makeBooking());

    expect(totalRow(dialog)).toHaveTextContent("$350.00");
  });

  it("shows no figure from the room's current price anywhere in the dialog", () => {
    const dialog = renderDialog(makeBooking());

    expect(dialog.textContent).not.toMatch(/200/);
  });

  it("prices from a numeric ratePerNight the same way", () => {
    const dialog = renderDialog(
      makeBooking({ ratePerNight: 175, bondDeposit: null })
    );

    expect(
      within(dialog).getByText("$175/night · 2 nights")
    ).toBeInTheDocument();
    expect(within(dialog).getByText("$175 × 2 nights")).toBeInTheDocument();
    expect(totalRow(dialog)).toHaveTextContent("$350.00");
  });
});
