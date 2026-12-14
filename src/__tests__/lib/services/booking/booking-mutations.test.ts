import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Prisma } from "@prisma/client";
import {
  setupMocks,
  createMockBooking,
  resetMocks,
  mockBookingFindUnique,
  mockBookingFindFirst,
  mockBookingCreate,
  mockBookingUpdate,
  mockBookingDelete,
  mockRoomFindUnique,
} from "./test-utils";

// Reusable P2002 error for the bookingRef @unique column.
function bookingRefCollision() {
  return new Prisma.PrismaClientKnownRequestError(
    "Unique constraint failed on the fields: (`bookingRef`)",
    {
      code: "P2002",
      clientVersion: "test",
      meta: { target: ["bookingRef"] },
    },
  );
}

// Setup mocks before importing services
setupMocks();

// Import after mocks are set up
import {
  createBooking,
  updateBooking,
  deleteBooking,
  applyBookingAction,
  NotFoundError,
  ConflictError,
  BusinessRuleError,
} from "@/lib/services/booking";
import type { BookingActionInput } from "@/lib/validations/booking";

describe("Booking Mutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMocks();
  });

  // ============================================================
  // createBooking
  // ============================================================
  describe("createBooking", () => {
    const validInput = {
      roomId: "room-1",
      guestName: "Jane Smith",
      guestPhone: "0412345678",
      guestEmail: "jane@example.com",
      checkIn: "2024-03-20",
      checkOut: "2024-03-25",
    };

    it("should create a booking with unique booking reference", async () => {
      const createdBooking = createMockBooking({
        bookingRef: "BK-20240320-001",
        guestName: "Jane Smith",
      });
      mockBookingFindFirst.mockResolvedValue(null); // No overlapping booking
      mockRoomFindUnique.mockResolvedValue({ id: "room-1", roomNumber: "101" });
      mockBookingCreate.mockResolvedValue(createdBooking);

      const result = await createBooking(validInput, "user-1");

      expect(mockBookingCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            guestName: "Jane Smith",
            guestEmail: "jane@example.com",
            roomId: "room-1",
          }),
        })
      );
      expect(result.bookingRef).toMatch(/^BK-\d{8}-\d{3}$/);
    });

    it("should throw ConflictError when room has overlapping booking", async () => {
      const overlappingBooking = {
        bookingRef: "BK-20240301-001",
        guestName: "Existing Guest",
        checkIn: new Date("2024-03-18"),
        checkOut: new Date("2024-03-22"),
      };
      mockBookingFindFirst.mockResolvedValue(overlappingBooking);

      await expect(createBooking(validInput, "user-1")).rejects.toThrow(ConflictError);
      await expect(createBooking(validInput, "user-1")).rejects.toThrow(
        /Room is not available/
      );
      expect(mockBookingCreate).not.toHaveBeenCalled();
    });

    it("should throw NotFoundError when room does not exist", async () => {
      mockBookingFindFirst.mockResolvedValue(null); // No overlapping
      mockRoomFindUnique.mockResolvedValue(null); // Room not found

      await expect(createBooking(validInput, "user-1")).rejects.toThrow(NotFoundError);
      await expect(createBooking(validInput, "user-1")).rejects.toThrow("Room not found");
      expect(mockBookingCreate).not.toHaveBeenCalled();
    });

    it("retries the create on a bookingRef P2002 collision", async () => {
      mockBookingFindFirst.mockResolvedValue(null);
      mockRoomFindUnique.mockResolvedValue({ id: "room-1", roomNumber: "101" });
      const successful = createMockBooking({ bookingRef: "BK-20240320-002" });
      mockBookingCreate
        .mockRejectedValueOnce(bookingRefCollision())
        .mockResolvedValueOnce(successful);

      const result = await createBooking(validInput, "user-1");

      expect(mockBookingCreate).toHaveBeenCalledTimes(2);
      expect(result.bookingRef).toBe("BK-20240320-002");
    });

    it("throws ConflictError when all retries collide", async () => {
      mockBookingFindFirst.mockResolvedValue(null);
      mockRoomFindUnique.mockResolvedValue({ id: "room-1", roomNumber: "101" });
      mockBookingCreate
        .mockRejectedValueOnce(bookingRefCollision())
        .mockRejectedValueOnce(bookingRefCollision())
        .mockRejectedValueOnce(bookingRefCollision());

      await expect(createBooking(validInput, "user-1")).rejects.toThrow(
        ConflictError,
      );
      expect(mockBookingCreate).toHaveBeenCalledTimes(3);
    });

    it("snapshots the room's current pricePerNight onto booking.ratePerNight", async () => {
      mockBookingFindFirst.mockResolvedValue(null);
      mockRoomFindUnique.mockResolvedValue({
        id: "room-1",
        roomNumber: "101",
        pricePerNight: 217,
      });
      mockBookingCreate.mockResolvedValue(createMockBooking({ ratePerNight: 217 }));

      await createBooking(validInput, "user-1");

      // The room fetch must pull pricePerNight for the snapshot.
      expect(mockRoomFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({ pricePerNight: true }),
        }),
      );

      // The create payload carries the snapshot.
      expect(mockBookingCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ ratePerNight: 217 }),
        }),
      );
    });

    it("re-throws non-collision Prisma errors without retry", async () => {
      mockBookingFindFirst.mockResolvedValue(null);
      mockRoomFindUnique.mockResolvedValue({ id: "room-1", roomNumber: "101" });
      const other = new Prisma.PrismaClientKnownRequestError("boom", {
        code: "P2003", // foreign-key failure, unrelated
        clientVersion: "test",
      });
      mockBookingCreate.mockRejectedValue(other);

      await expect(createBooking(validInput, "user-1")).rejects.toThrow("boom");
      expect(mockBookingCreate).toHaveBeenCalledTimes(1);
    });

    it("should create booking with optional fields", async () => {
      const inputWithOptionals = {
        ...validInput,
        guestDateOfBirth: "1990-05-15",
        guestAddress: "456 Oak Ave",
        guestPhone: "0412345678",
        vehicleRego: "ABC123",
        additionalGuests: "Guest 2\nGuest 3",
        checkInTime: "15:00",
        checkOutTime: "11:00",
        bondDeposit: 200,
        notes: "Early check-in requested",
      };
      mockBookingFindFirst.mockResolvedValue(null);
      mockRoomFindUnique.mockResolvedValue({ id: "room-1", roomNumber: "101" });
      mockBookingCreate.mockResolvedValue(createMockBooking());

      await createBooking(inputWithOptionals, "user-1");

      expect(mockBookingCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            guestAddress: "456 Oak Ave",
            guestPhone: "0412345678",
            vehicleRego: "ABC123",
            bondDeposit: 200,
          }),
        })
      );
    });
  });

  // ============================================================
  // updateBooking
  // ============================================================
  describe("updateBooking", () => {
    const existingBooking = createMockBooking({
      id: "booking-1",
      status: "CONFIRMED",
    });

    it("never touches ratePerNight on update — snapshot semantics", async () => {
      mockBookingFindUnique.mockResolvedValue(existingBooking);
      mockBookingUpdate.mockResolvedValue(existingBooking);

      await updateBooking("booking-1", { roomId: "room-2" });

      const [call] = mockBookingUpdate.mock.calls;
      expect(call[0].data).not.toHaveProperty("ratePerNight");
    });

    it("should update booking when it exists", async () => {
      const updateData = { guestName: "Updated Name" };
      const updatedBooking = { ...existingBooking, ...updateData };
      mockBookingFindUnique.mockResolvedValue(existingBooking);
      mockBookingUpdate.mockResolvedValue(updatedBooking);

      const result = await updateBooking("booking-1", updateData);

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "booking-1" },
          data: expect.objectContaining({ guestName: "Updated Name" }),
        })
      );
      expect(result.guestName).toBe("Updated Name");
    });

    it("should throw NotFoundError when booking does not exist", async () => {
      mockBookingFindUnique.mockResolvedValue(null);

      await expect(updateBooking("non-existent", { guestName: "Test" })).rejects.toThrow(
        NotFoundError
      );
      expect(mockBookingUpdate).not.toHaveBeenCalled();
    });

    it("should validate status transitions", async () => {
      mockBookingFindUnique.mockResolvedValue(existingBooking);

      // CONFIRMED -> CHECKED_IN is valid
      mockBookingUpdate.mockResolvedValue({ ...existingBooking, status: "CHECKED_IN" });
      await expect(
        updateBooking("booking-1", { status: "CHECKED_IN" })
      ).resolves.toBeDefined();

      // Reset mocks for next test
      vi.clearAllMocks();
      mockBookingFindUnique.mockResolvedValue(existingBooking);

      // CONFIRMED -> CHECKED_OUT is invalid
      await expect(updateBooking("booking-1", { status: "CHECKED_OUT" })).rejects.toThrow(
        BusinessRuleError
      );
      await expect(updateBooking("booking-1", { status: "CHECKED_OUT" })).rejects.toThrow(
        /Cannot change status from CONFIRMED to CHECKED_OUT/
      );
    });

    it("should check for overlaps when dates change", async () => {
      const overlappingBooking = {
        bookingRef: "BK-20240301-002",
        guestName: "Other Guest",
        checkIn: new Date("2024-03-22"),
        checkOut: new Date("2024-03-28"),
      };
      mockBookingFindUnique.mockResolvedValue(existingBooking);
      mockBookingFindFirst.mockResolvedValue(overlappingBooking);

      await expect(
        updateBooking("booking-1", { checkIn: "2024-03-20", checkOut: "2024-03-25" })
      ).rejects.toThrow(ConflictError);
      expect(mockBookingUpdate).not.toHaveBeenCalled();
    });

    it("should allow date changes when no overlap exists", async () => {
      mockBookingFindUnique.mockResolvedValue(existingBooking);
      mockBookingFindFirst.mockResolvedValue(null); // No overlap
      mockBookingUpdate.mockResolvedValue({
        ...existingBooking,
        checkIn: new Date("2024-04-01"),
        checkOut: new Date("2024-04-05"),
      });

      const result = await updateBooking("booking-1", {
        checkIn: "2024-04-01",
        checkOut: "2024-04-05",
      });

      expect(mockBookingUpdate).toHaveBeenCalled();
      expect(result).toBeDefined();
    });
  });

  // ============================================================
  // deleteBooking
  // ============================================================
  describe("deleteBooking", () => {
    it("should delete a CANCELLED booking", async () => {
      const cancelledBooking = {
        id: "booking-1",
        bookingRef: "BK-001",
        guestName: "John",
        guestEmail: "john@example.com",
        status: "CANCELLED",
        room: { roomNumber: "101" },
      };
      mockBookingFindUnique.mockResolvedValue(cancelledBooking);
      mockBookingDelete.mockResolvedValue(undefined);

      const result = await deleteBooking("booking-1");

      expect(mockBookingDelete).toHaveBeenCalledWith({
        where: { id: "booking-1" },
      });
      expect(result.deleted).toBe(true);
      expect(result.message).toBe("Booking deleted successfully");
    });

    it("should delete a CHECKED_OUT booking", async () => {
      const checkedOutBooking = {
        id: "booking-1",
        bookingRef: "BK-001",
        guestName: "John",
        guestEmail: "john@example.com",
        status: "CHECKED_OUT",
        room: { roomNumber: "101" },
      };
      mockBookingFindUnique.mockResolvedValue(checkedOutBooking);
      mockBookingDelete.mockResolvedValue(undefined);

      const result = await deleteBooking("booking-1");

      expect(mockBookingDelete).toHaveBeenCalled();
      expect(result.deleted).toBe(true);
    });

    it("should throw NotFoundError when booking does not exist", async () => {
      mockBookingFindUnique.mockResolvedValue(null);

      await expect(deleteBooking("non-existent")).rejects.toThrow(NotFoundError);
      await expect(deleteBooking("non-existent")).rejects.toThrow("Booking not found");
      expect(mockBookingDelete).not.toHaveBeenCalled();
    });

    it("should throw BusinessRuleError when booking is CONFIRMED", async () => {
      const confirmedBooking = {
        id: "booking-1",
        bookingRef: "BK-001",
        guestName: "John",
        guestEmail: "john@example.com",
        status: "CONFIRMED",
        room: { roomNumber: "101" },
      };
      mockBookingFindUnique.mockResolvedValue(confirmedBooking);

      await expect(deleteBooking("booking-1")).rejects.toThrow(BusinessRuleError);
      await expect(deleteBooking("booking-1")).rejects.toThrow(
        /Cannot delete booking with status CONFIRMED/
      );
      expect(mockBookingDelete).not.toHaveBeenCalled();
    });

    it("should throw BusinessRuleError when booking is CHECKED_IN", async () => {
      const checkedInBooking = {
        id: "booking-1",
        bookingRef: "BK-001",
        guestName: "John",
        guestEmail: "john@example.com",
        status: "CHECKED_IN",
        room: { roomNumber: "101" },
      };
      mockBookingFindUnique.mockResolvedValue(checkedInBooking);

      await expect(deleteBooking("booking-1")).rejects.toThrow(BusinessRuleError);
      await expect(deleteBooking("booking-1")).rejects.toThrow(
        /Cancel or check out first/
      );
      expect(mockBookingDelete).not.toHaveBeenCalled();
    });
  });

  // ============================================================
  // applyBookingAction — dispatcher, per action variant
  // ============================================================
  describe("applyBookingAction", () => {
    // Far-future checkout so undo-checkout / undo-cancel pass their date guard.
    const futureCheckOut = new Date("2099-12-31");

    const seedTransitionBooking = (status: string) =>
      mockBookingFindUnique.mockResolvedValue({
        id: "booking-1",
        status,
        checkOut: futureCheckOut,
        bookingRef: "BK-001",
        guestName: "John",
      });

    it("dispatches check-in and updates status to CHECKED_IN", async () => {
      seedTransitionBooking("CONFIRMED");
      mockBookingUpdate.mockResolvedValue(
        createMockBooking({ status: "CHECKED_IN" })
      );

      await applyBookingAction(
        "booking-1",
        { action: "check-in" } as BookingActionInput,
        "user-x"
      );

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "booking-1" },
          data: { status: "CHECKED_IN" },
        })
      );
    });

    it("dispatches check-out and updates status to CHECKED_OUT", async () => {
      seedTransitionBooking("CHECKED_IN");
      mockBookingUpdate.mockResolvedValue(
        createMockBooking({ status: "CHECKED_OUT" })
      );

      await applyBookingAction(
        "booking-1",
        { action: "check-out" } as BookingActionInput,
        "user-x"
      );

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: "CHECKED_OUT" },
        })
      );
    });

    it("dispatches undo-checkout back to CHECKED_IN", async () => {
      seedTransitionBooking("CHECKED_OUT");
      mockBookingUpdate.mockResolvedValue(
        createMockBooking({ status: "CHECKED_IN" })
      );

      await applyBookingAction(
        "booking-1",
        { action: "undo-checkout" } as BookingActionInput,
        "user-x"
      );

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: "CHECKED_IN" },
        })
      );
    });

    it("dispatches undo-cancel back to CONFIRMED", async () => {
      seedTransitionBooking("CANCELLED");
      mockBookingUpdate.mockResolvedValue(
        createMockBooking({ status: "CONFIRMED" })
      );

      await applyBookingAction(
        "booking-1",
        { action: "undo-cancel" } as BookingActionInput,
        "user-x"
      );

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: "CONFIRMED" },
        })
      );
    });

    it("dispatches cancel and updates status to CANCELLED", async () => {
      seedTransitionBooking("CONFIRMED");
      mockBookingUpdate.mockResolvedValue(
        createMockBooking({ status: "CANCELLED" })
      );

      await applyBookingAction(
        "booking-1",
        { action: "cancel", reason: "guest no-show" } as BookingActionInput,
        "user-x"
      );

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: "CANCELLED" },
        })
      );
    });

    it("dispatches toggle-payment and flips isPaid", async () => {
      // togglePaymentStatus reads a different select shape (id, isPaid, ...)
      mockBookingFindUnique.mockResolvedValue({
        id: "booking-1",
        isPaid: false,
        bookingRef: "BK-001",
        guestName: "John",
      });
      mockBookingUpdate.mockResolvedValue(
        createMockBooking({ isPaid: true })
      );

      await applyBookingAction(
        "booking-1",
        { action: "toggle-payment" } as BookingActionInput,
        "user-x"
      );

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "booking-1" },
          data: { isPaid: true },
        })
      );
    });

    it("threads performedBy through to the transition function", async () => {
      seedTransitionBooking("CONFIRMED");
      mockBookingUpdate.mockResolvedValue(
        createMockBooking({ status: "CHECKED_IN" })
      );
      const { createAuditLog } = await import("@/lib/services/audit-service");

      await applyBookingAction(
        "booking-1",
        { action: "check-in" } as BookingActionInput,
        "user-42"
      );

      expect(createAuditLog).toHaveBeenCalledWith(
        "user-42",
        expect.anything(),
        expect.anything(),
        "booking-1",
        expect.anything()
      );
    });
  });

  // ============================================================
  // Overlap check when a status change re-enters an occupying status
  // (the edit path through updateBooking; the undo and check-in
  // actions are covered in booking-status.test.ts)
  // ============================================================
  describe("overlap check when returning to an occupying status", () => {
    const clash = {
      bookingRef: "BK-20261214-001",
      guestName: "Priya Natarajan",
      checkIn: new Date("2024-03-12"),
      checkOut: new Date("2024-03-18"),
    };

    const getAuditLogMock = async () =>
      (await import("@/lib/services/audit-service")).createAuditLog;

    describe("updateBooking with a status change and no date or room change", () => {
      const reactivations = [
        { from: "CANCELLED", to: "CONFIRMED" },
        { from: "CHECKED_OUT", to: "CHECKED_IN" },
      ] as const;

      describe.each(reactivations)("$from -> $to", ({ from, to }) => {
        const seed = () =>
          mockBookingFindUnique.mockResolvedValue(
            createMockBooking({
              id: "booking-1",
              status: from,
              roomId: "room-7",
              checkIn: new Date("2099-03-10"),
              checkOut: new Date("2099-03-15"),
            })
          );

        it("is refused with a ConflictError naming the clashing booking's ref and guest", async () => {
          seed();
          mockBookingFindFirst.mockResolvedValue(clash);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

          const error = await updateBooking("booking-1", { status: to }, "user-x").catch(
            (e: unknown) => e
          );

          expect(error).toBeInstanceOf(ConflictError);
          expect((error as ConflictError).statusCode).toBe(409);
          expect((error as ConflictError).message).toContain("BK-20261214-001");
          expect((error as ConflictError).message).toContain("Priya Natarajan");
        });

        it("writes nothing when refused: no update and no audit row", async () => {
          seed();
          mockBookingFindFirst.mockResolvedValue(clash);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));
          const createAuditLog = await getAuditLogMock();

          await updateBooking("booking-1", { status: to }, "user-x").catch(
            () => undefined
          );

          expect(mockBookingUpdate).not.toHaveBeenCalled();
          expect(createAuditLog).not.toHaveBeenCalled();
        });

        it("asks for overlaps on the booking's own room and dates, excluding itself", async () => {
          seed();
          mockBookingFindFirst.mockResolvedValue(null);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

          await updateBooking("booking-1", { status: to });

          expect(mockBookingFindFirst).toHaveBeenCalledTimes(1);
          const { where } = mockBookingFindFirst.mock.calls[0][0];
          expect(where.roomId).toBe("room-7");
          expect(where.id).toEqual({ not: "booking-1" });
          const clauses = JSON.stringify(where.OR);
          expect(clauses).toContain(new Date("2099-03-10").toISOString());
          expect(clauses).toContain(new Date("2099-03-15").toISOString());
        });

        it("still updates the status when there is no clash", async () => {
          seed();
          mockBookingFindFirst.mockResolvedValue(null);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

          const result = await updateBooking("booking-1", { status: to });

          expect(mockBookingUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
              where: { id: "booking-1" },
              data: expect.objectContaining({ status: to }),
            })
          );
          expect(result.status).toBe(to);
        });
      });
    });

    describe("updateBooking regression guards: edits that must not run a new overlap check", () => {
      it("a Confirmed -> Checked in edit does not query for overlaps", async () => {
        mockBookingFindUnique.mockResolvedValue(
          createMockBooking({ id: "booking-1", status: "CONFIRMED" })
        );
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_IN" })
        );

        const result = await updateBooking("booking-1", { status: "CHECKED_IN" });

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(result.status).toBe("CHECKED_IN");
      });

      it("a Checked in -> Cancelled edit does not query for overlaps", async () => {
        mockBookingFindUnique.mockResolvedValue(
          createMockBooking({ id: "booking-1", status: "CHECKED_IN" })
        );
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CANCELLED" })
        );

        const result = await updateBooking("booking-1", { status: "CANCELLED" });

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(result.status).toBe("CANCELLED");
      });

      it("an edit of a Cancelled booking that changes no status, date or room does not query for overlaps", async () => {
        mockBookingFindUnique.mockResolvedValue(
          createMockBooking({ id: "booking-1", status: "CANCELLED" })
        );
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CANCELLED", guestName: "Renamed Guest" })
        );

        const result = await updateBooking("booking-1", {
          guestName: "Renamed Guest",
        });

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(result.guestName).toBe("Renamed Guest");
      });

      it("an edit that repeats the current status does not query for overlaps", async () => {
        mockBookingFindUnique.mockResolvedValue(
          createMockBooking({ id: "booking-1", status: "CANCELLED" })
        );
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CANCELLED", notes: "note" })
        );

        await updateBooking("booking-1", { status: "CANCELLED", notes: "note" });

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(mockBookingUpdate).toHaveBeenCalled();
      });
    });
  });

  // ============================================================
  // Moving back into an occupying status once the saved check-out
  // date has passed (AC4), and what must stay as it is (AC5).
  // The clock is pinned to Monday 2026-06-15 12:00 server local time;
  // dates are built in local time, as the guard compares local days.
  // ============================================================
  describe("reactivation after the check-out date has passed", () => {
    const REACTIVATE_REFUSED =
      "Cannot reactivate a booking after the checkout date has passed";
    const longPast = new Date("2020-01-05");
    const yesterday = new Date(2026, 5, 14);
    const checkOutDay = new Date(2026, 5, 15);
    const tomorrow = new Date(2026, 5, 16);

    const clash = {
      bookingRef: "BK-20261214-001",
      guestName: "Priya Natarajan",
      checkIn: new Date(2026, 5, 12),
      checkOut: new Date(2026, 5, 18),
    };

    const seedBooking = (status: string, checkOut: Date) =>
      mockBookingFindUnique.mockResolvedValue(
        createMockBooking({
          id: "booking-1",
          status,
          roomId: "room-7",
          checkIn: new Date(2026, 5, 10),
          checkOut,
        })
      );

    const getAuditLogMock = async () =>
      (await import("@/lib/services/audit-service")).createAuditLog;

    // The shared mock reports no changed fields, so no audit row is ever
    // written. Report a change so "no audit row" can only hold because the
    // service refused, and "an audit row" shows the setup does write one.
    const getChangedFieldsMock = async () =>
      vi.mocked((await import("@/lib/services/audit-service")).getChangedFields);

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
      (await getChangedFieldsMock()).mockReturnValue(["status"]);
    });

    afterEach(async () => {
      vi.useRealTimers();
      (await getChangedFieldsMock()).mockImplementation(() => []);
    });

    const reactivations = [
      { from: "CANCELLED", to: "CONFIRMED" },
      { from: "CHECKED_OUT", to: "CHECKED_IN" },
    ] as const;

    describe.each(reactivations)("updateBooking $from -> $to", ({ from, to }) => {
      describe("AC4: refused once the saved check-out date has passed", () => {
        it("is refused with a 400 BusinessRuleError and the reactivate message", async () => {
          seedBooking(from, longPast);
          mockBookingFindFirst.mockResolvedValue(clash);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

          const error = await updateBooking(
            "booking-1",
            { status: to },
            "user-x"
          ).catch((e: unknown) => e);

          expect(error).toBeInstanceOf(BusinessRuleError);
          expect((error as BusinessRuleError).statusCode).toBe(400);
          expect((error as BusinessRuleError).message).toBe(REACTIVATE_REFUSED);
        });

        it("is refused before any overlap query and writes nothing: no update, no audit row", async () => {
          seedBooking(from, longPast);
          mockBookingFindFirst.mockResolvedValue(clash);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));
          const createAuditLog = await getAuditLogMock();

          await updateBooking("booking-1", { status: to }, "user-x").catch(
            () => undefined
          );

          expect(mockBookingFindFirst).not.toHaveBeenCalled();
          expect(mockBookingUpdate).not.toHaveBeenCalled();
          expect(createAuditLog).not.toHaveBeenCalled();
        });

        it("is refused when the saved check-out date was yesterday", async () => {
          seedBooking(from, yesterday);
          mockBookingFindFirst.mockResolvedValue(null);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

          const error = await updateBooking(
            "booking-1",
            { status: to },
            "user-x"
          ).catch((e: unknown) => e);

          expect(error).toBeInstanceOf(BusinessRuleError);
          expect((error as BusinessRuleError).message).toBe(REACTIVATE_REFUSED);
          expect(mockBookingUpdate).not.toHaveBeenCalled();
        });

        it("is refused when the edit sends a future check-out but the saved one has passed", async () => {
          seedBooking(from, longPast);
          mockBookingFindFirst.mockResolvedValue(null);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

          const error = await updateBooking(
            "booking-1",
            { status: to, checkOut: "2099-12-31" },
            "user-x"
          ).catch((e: unknown) => e);

          expect(error).toBeInstanceOf(BusinessRuleError);
          expect((error as BusinessRuleError).statusCode).toBe(400);
          expect((error as BusinessRuleError).message).toBe(REACTIVATE_REFUSED);
          expect(mockBookingFindFirst).not.toHaveBeenCalled();
          expect(mockBookingUpdate).not.toHaveBeenCalled();
        });
      });

      describe("AC5: what stays allowed", () => {
        it("is allowed on the check-out day itself, through the overlap check", async () => {
          seedBooking(from, checkOutDay);
          mockBookingFindFirst.mockResolvedValue(null);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));
          const createAuditLog = await getAuditLogMock();

          const result = await updateBooking(
            "booking-1",
            { status: to },
            "user-x"
          );

          expect(mockBookingFindFirst).toHaveBeenCalledTimes(1);
          expect(mockBookingUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
              where: { id: "booking-1" },
              data: expect.objectContaining({ status: to }),
            })
          );
          expect(createAuditLog).toHaveBeenCalledTimes(1);
          expect(result.status).toBe(to);
        });

        it("on the check-out day, a taken room is still a 409 ConflictError, not the date refusal", async () => {
          seedBooking(from, checkOutDay);
          mockBookingFindFirst.mockResolvedValue(clash);

          const error = await updateBooking(
            "booking-1",
            { status: to },
            "user-x"
          ).catch((e: unknown) => e);

          expect(error).toBeInstanceOf(ConflictError);
          expect((error as ConflictError).statusCode).toBe(409);
          expect(mockBookingUpdate).not.toHaveBeenCalled();
        });

        it("is allowed when the saved check-out date is tomorrow", async () => {
          seedBooking(from, tomorrow);
          mockBookingFindFirst.mockResolvedValue(null);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

          const result = await updateBooking("booking-1", { status: to });

          expect(result.status).toBe(to);
        });

        it("checks the saved check-out date, not the one sent: a past check-out in the edit does not refuse a booking that ends in the future", async () => {
          seedBooking(from, new Date("2099-12-31"));
          mockBookingFindFirst.mockResolvedValue(null);
          mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

          const result = await updateBooking("booking-1", {
            status: to,
            checkOut: "2020-01-05",
          });

          expect(mockBookingUpdate).toHaveBeenCalledTimes(1);
          expect(result.status).toBe(to);
        });
      });
    });

    describe("AC5: edits that do not reactivate run no date guard", () => {
      it("a guest-name edit on a Checked out booking with a past check-out date updates it", async () => {
        seedBooking("CHECKED_OUT", longPast);
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_OUT", guestName: "Renamed Guest" })
        );

        const result = await updateBooking("booking-1", {
          guestName: "Renamed Guest",
        });

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(mockBookingUpdate).toHaveBeenCalledTimes(1);
        expect(result.guestName).toBe("Renamed Guest");
      });

      it("a Checked in -> Checked out edit with a past check-out date updates it", async () => {
        seedBooking("CHECKED_IN", longPast);
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_OUT" })
        );

        const result = await updateBooking("booking-1", { status: "CHECKED_OUT" });

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(mockBookingUpdate).toHaveBeenCalledTimes(1);
        expect(result.status).toBe("CHECKED_OUT");
      });

      it("a move the status table forbids keeps the invalid-transition message on a past booking, not the date message", async () => {
        seedBooking("CANCELLED", longPast);

        const error = await updateBooking("booking-1", {
          status: "CHECKED_IN",
        }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(BusinessRuleError);
        expect((error as BusinessRuleError).message).toBe(
          "Cannot change status from CANCELLED to CHECKED_IN"
        );
      });
    });
  });
});
