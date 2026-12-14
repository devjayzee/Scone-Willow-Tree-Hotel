import { requireSession } from "@/lib/auth-guard";
import { getAllBookings } from "@/lib/services/booking";
import { getAllRooms } from "@/lib/services/room-service";
import { BookingsClient } from "@/components/booking/bookings-client";
import type { Booking } from "@/types/booking";
import type { RoomSummary } from "@/types/room";
import { serializeRoom } from "@/lib/utils/serialize";

// Disable caching - always fetch fresh data
export const dynamic = "force-dynamic";

export default async function BookingsPage() {
  // Track when data was fetched for cache freshness
  const fetchTime = Date.now();

  const session = await requireSession();

  // Fetch data server-side
  const [bookings, rooms] = await Promise.all([
    getAllBookings(),
    getAllRooms(),
  ]);

  // Serialize dates for client component
  const serializedBookings: Booking[] = bookings.map((booking) => ({
    id: booking.id,
    bookingRef: booking.bookingRef,
    roomId: booking.roomId,
    guestName: booking.guestName,
    guestDateOfBirth: booking.guestDateOfBirth?.toISOString() ?? null,
    guestAddress: booking.guestAddress,
    guestEmail: booking.guestEmail,
    guestPhone: booking.guestPhone,
    vehicleRego: booking.vehicleRego,
    additionalGuests: booking.additionalGuests,
    checkIn: booking.checkIn.toISOString(),
    checkInTime: booking.checkInTime,
    checkOut: booking.checkOut.toISOString(),
    checkOutTime: booking.checkOutTime,
    bondDeposit: booking.bondDeposit?.toString() ?? null,
    ratePerNight: booking.ratePerNight.toString(),
    status: booking.status,
    isPaid: booking.isPaid,
    notes: booking.notes,
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
    room: {
      id: booking.room.id,
      roomNumber: booking.room.roomNumber,
      capacity: booking.room.capacity,
      pricePerNight: booking.room.pricePerNight.toString(),
    },
    createdBy: booking.createdBy
      ? {
          firstName: booking.createdBy.firstName,
          lastName: booking.createdBy.lastName,
        }
      : undefined,
  }));

  // Serialize rooms for client component
  const serializedRooms: RoomSummary[] = rooms.map(serializeRoom);

  return (
    <BookingsClient
      initialBookings={serializedBookings}
      initialRooms={serializedRooms}
      fetchTime={fetchTime}
      canDeleteBookings={session.user.role === "GENERAL_MANAGER"}
    />
  );
}
