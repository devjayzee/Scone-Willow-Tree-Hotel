import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  setupMocks,
  createMockBooking,
  resetMocks,
  mockBookingFindUnique,
  mockBookingFindFirst,
  mockBookingUpdate,
} from "./test-utils";

// Setup mocks before importing services
setupMocks();

// Import after mocks are set up
import {
  checkInBooking,
  checkOutBooking,
  cancelBooking,
  undoCheckOutBooking,
  undoCancelBooking,
  updateBooking,
  NotFoundError,
  ConflictError,
  BusinessRuleError,
} from "@/lib/services/booking";

describe("Booking Status Operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMocks();
  });

  // ============================================================
  // checkInBooking
  // ============================================================
  describe("checkInBooking", () => {
    it("should check in a CONFIRMED booking", async () => {
      const confirmedBooking = { id: "booking-1", status: "CONFIRMED", bookingRef: "BK-001", guestName: "John" };
      const checkedInBooking = createMockBooking({ status: "CHECKED_IN" });
      mockBookingFindUnique.mockResolvedValue(confirmedBooking);
      mockBookingUpdate.mockResolvedValue(checkedInBooking);

      const result = await checkInBooking("booking-1");

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "booking-1" },
          data: { status: "CHECKED_IN" },
        })
      );
      expect(result.status).toBe("CHECKED_IN");
    });

    it("should throw NotFoundError when booking does not exist", async () => {
      mockBookingFindUnique.mockResolvedValue(null);

      await expect(checkInBooking("non-existent")).rejects.toThrow(NotFoundError);
    });

    it("should throw BusinessRuleError when booking is already checked in", async () => {
      const checkedInBooking = { id: "booking-1", status: "CHECKED_IN", bookingRef: "BK-001", guestName: "John" };
      mockBookingFindUnique.mockResolvedValue(checkedInBooking);

      await expect(checkInBooking("booking-1")).rejects.toThrow(BusinessRuleError);
      await expect(checkInBooking("booking-1")).rejects.toThrow(
        /Cannot change status from CHECKED_IN to CHECKED_IN/
      );
    });

    it("should throw BusinessRuleError when booking is cancelled", async () => {
      const cancelledBooking = { id: "booking-1", status: "CANCELLED", bookingRef: "BK-001", guestName: "John" };
      mockBookingFindUnique.mockResolvedValue(cancelledBooking);

      await expect(checkInBooking("booking-1")).rejects.toThrow(BusinessRuleError);
    });

    it("should allow check-in from CHECKED_OUT (undo checkout scenario)", async () => {
      // CHECKED_OUT -> CHECKED_IN is valid for undo checkout scenarios
      const checkedOutBooking = { id: "booking-1", status: "CHECKED_OUT", bookingRef: "BK-001", guestName: "John" };
      const checkedInBooking = createMockBooking({ status: "CHECKED_IN" });
      mockBookingFindUnique.mockResolvedValue(checkedOutBooking);
      mockBookingUpdate.mockResolvedValue(checkedInBooking);

      const result = await checkInBooking("booking-1");

      expect(result.status).toBe("CHECKED_IN");
    });
  });

  // ============================================================
  // checkOutBooking
  // ============================================================
  describe("checkOutBooking", () => {
    it("should check out a CHECKED_IN booking", async () => {
      const checkedInBooking = { id: "booking-1", status: "CHECKED_IN", bookingRef: "BK-001", guestName: "John" };
      const checkedOutBooking = createMockBooking({ status: "CHECKED_OUT" });
      mockBookingFindUnique.mockResolvedValue(checkedInBooking);
      mockBookingUpdate.mockResolvedValue(checkedOutBooking);

      const result = await checkOutBooking("booking-1");

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "booking-1" },
          data: { status: "CHECKED_OUT" },
        })
      );
      expect(result.status).toBe("CHECKED_OUT");
    });

    it("should throw NotFoundError when booking does not exist", async () => {
      mockBookingFindUnique.mockResolvedValue(null);

      await expect(checkOutBooking("non-existent")).rejects.toThrow(NotFoundError);
    });

    it("should throw BusinessRuleError when booking is CONFIRMED (not checked in)", async () => {
      const confirmedBooking = { id: "booking-1", status: "CONFIRMED", bookingRef: "BK-001", guestName: "John" };
      mockBookingFindUnique.mockResolvedValue(confirmedBooking);

      await expect(checkOutBooking("booking-1")).rejects.toThrow(BusinessRuleError);
      await expect(checkOutBooking("booking-1")).rejects.toThrow(
        /Cannot change status from CONFIRMED to CHECKED_OUT/
      );
    });

    it("should throw BusinessRuleError when booking is already checked out", async () => {
      const checkedOutBooking = { id: "booking-1", status: "CHECKED_OUT", bookingRef: "BK-001", guestName: "John" };
      mockBookingFindUnique.mockResolvedValue(checkedOutBooking);

      await expect(checkOutBooking("booking-1")).rejects.toThrow(BusinessRuleError);
    });
  });

  // ============================================================
  // cancelBooking
  // ============================================================
  describe("cancelBooking", () => {
    it("should cancel a CONFIRMED booking", async () => {
      const confirmedBooking = { id: "booking-1", status: "CONFIRMED", bookingRef: "BK-001", guestName: "John" };
      const cancelledBooking = createMockBooking({ status: "CANCELLED" });
      mockBookingFindUnique.mockResolvedValue(confirmedBooking);
      mockBookingUpdate.mockResolvedValue(cancelledBooking);

      const result = await cancelBooking("booking-1");

      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "booking-1" },
          data: { status: "CANCELLED" },
        })
      );
      expect(result.status).toBe("CANCELLED");
    });

    it("should cancel a CHECKED_IN booking", async () => {
      const checkedInBooking = { id: "booking-1", status: "CHECKED_IN", bookingRef: "BK-001", guestName: "John" };
      const cancelledBooking = createMockBooking({ status: "CANCELLED" });
      mockBookingFindUnique.mockResolvedValue(checkedInBooking);
      mockBookingUpdate.mockResolvedValue(cancelledBooking);

      const result = await cancelBooking("booking-1");

      expect(result.status).toBe("CANCELLED");
    });

    it("should throw NotFoundError when booking does not exist", async () => {
      mockBookingFindUnique.mockResolvedValue(null);

      await expect(cancelBooking("non-existent")).rejects.toThrow(NotFoundError);
    });

    it("should throw BusinessRuleError when booking is already cancelled", async () => {
      const cancelledBooking = { id: "booking-1", status: "CANCELLED", bookingRef: "BK-001", guestName: "John" };
      mockBookingFindUnique.mockResolvedValue(cancelledBooking);

      await expect(cancelBooking("booking-1")).rejects.toThrow(BusinessRuleError);
    });

    it("should throw BusinessRuleError when booking is checked out", async () => {
      const checkedOutBooking = { id: "booking-1", status: "CHECKED_OUT", bookingRef: "BK-001", guestName: "John" };
      mockBookingFindUnique.mockResolvedValue(checkedOutBooking);

      await expect(cancelBooking("booking-1")).rejects.toThrow(BusinessRuleError);
    });
  });

  // ============================================================
  // Status Transition Matrix Tests
  // ============================================================
  describe("Status Transition Validation", () => {
    const statusTransitionTests = [
      // Valid transitions
      { from: "CONFIRMED", to: "CHECKED_IN", valid: true },
      { from: "CONFIRMED", to: "CANCELLED", valid: true },
      { from: "CHECKED_IN", to: "CHECKED_OUT", valid: true },
      { from: "CHECKED_IN", to: "CANCELLED", valid: true },
      { from: "CHECKED_OUT", to: "CHECKED_IN", valid: true }, // Undo checkout
      { from: "CANCELLED", to: "CONFIRMED", valid: true }, // Undo cancel
      // Invalid transitions
      { from: "CONFIRMED", to: "CHECKED_OUT", valid: false },
      { from: "CHECKED_OUT", to: "CONFIRMED", valid: false },
      { from: "CHECKED_OUT", to: "CANCELLED", valid: false },
      { from: "CANCELLED", to: "CHECKED_IN", valid: false },
      { from: "CANCELLED", to: "CHECKED_OUT", valid: false },
    ];

    it.each(statusTransitionTests)(
      "transition from $from to $to should be $valid",
      async ({ from, to, valid }) => {
        const existingBooking = createMockBooking({ status: from, checkIn: new Date("2099-03-10"), checkOut: new Date("2099-03-15") });
        mockBookingFindUnique.mockResolvedValue(existingBooking);

        if (valid) {
          mockBookingUpdate.mockResolvedValue({ ...existingBooking, status: to });
          await expect(updateBooking("booking-1", { status: to as "CONFIRMED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED" })).resolves.toBeDefined();
        } else {
          await expect(updateBooking("booking-1", { status: to as "CONFIRMED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED" })).rejects.toThrow(
            BusinessRuleError
          );
        }
      }
    );
  });

  // ============================================================
  // Overlap check when re-entering an occupying status
  // (undo cancel, undo checkout, check-in from CHECKED_OUT)
  // ============================================================
  describe("overlap check when returning to an occupying status", () => {
    const futureCheckIn = new Date("2099-12-20");
    const futureCheckOut = new Date("2099-12-25");
    const pastCheckOut = new Date("2020-01-05");

    const clash = {
      bookingRef: "BK-20261214-001",
      guestName: "Priya Natarajan",
      checkIn: new Date("2099-12-22"),
      checkOut: new Date("2099-12-28"),
    };

    const seedTransitionBooking = (
      status: string,
      overrides: Partial<{ checkOut: Date }> = {}
    ) =>
      mockBookingFindUnique.mockResolvedValue({
        id: "booking-1",
        status,
        roomId: "room-7",
        checkIn: futureCheckIn,
        checkOut: futureCheckOut,
        bookingRef: "BK-20261201-004",
        guestName: "John",
        ...overrides,
      });

    const getAuditLogMock = async () =>
      (await import("@/lib/services/audit-service")).createAuditLog;

    const operations = [
      {
        name: "undoCancelBooking (CANCELLED -> CONFIRMED)",
        from: "CANCELLED",
        to: "CONFIRMED",
        run: () => undoCancelBooking("booking-1", "user-x"),
      },
      {
        name: "undoCheckOutBooking (CHECKED_OUT -> CHECKED_IN)",
        from: "CHECKED_OUT",
        to: "CHECKED_IN",
        run: () => undoCheckOutBooking("booking-1", "user-x"),
      },
      {
        name: "checkInBooking from CHECKED_OUT",
        from: "CHECKED_OUT",
        to: "CHECKED_IN",
        run: () => checkInBooking("booking-1", "user-x"),
      },
    ];

    describe.each(operations)("$name", ({ from, to, run }) => {
      it("is refused with a ConflictError naming the clashing booking's ref and guest", async () => {
        seedTransitionBooking(from);
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

        const error = await run().catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ConflictError);
        expect((error as ConflictError).statusCode).toBe(409);
        expect((error as ConflictError).message).toContain("BK-20261214-001");
        expect((error as ConflictError).message).toContain("Priya Natarajan");
      });

      it("writes nothing when refused: no update and no audit row", async () => {
        seedTransitionBooking(from);
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));
        const createAuditLog = await getAuditLogMock();

        await run().catch(() => undefined);

        expect(mockBookingUpdate).not.toHaveBeenCalled();
        expect(createAuditLog).not.toHaveBeenCalled();
      });

      it("asks for overlaps on its own room and dates, excluding itself", async () => {
        seedTransitionBooking(from);
        mockBookingFindFirst.mockResolvedValue(null);
        mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));

        await run();

        expect(mockBookingFindFirst).toHaveBeenCalledTimes(1);
        const { where } = mockBookingFindFirst.mock.calls[0][0];
        expect(where.roomId).toBe("room-7");
        expect(where.id).toEqual({ not: "booking-1" });
        // The booking's own check-in and check-out are what the query compares with.
        const clauses = JSON.stringify(where.OR);
        expect(clauses).toContain(futureCheckIn.toISOString());
        expect(clauses).toContain(futureCheckOut.toISOString());
      });

      it("still updates the status and writes the audit row when there is no clash", async () => {
        seedTransitionBooking(from);
        mockBookingFindFirst.mockResolvedValue(null);
        mockBookingUpdate.mockResolvedValue(createMockBooking({ status: to }));
        const createAuditLog = await getAuditLogMock();

        const result = await run();

        expect(mockBookingUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: "booking-1" },
            data: { status: to },
          })
        );
        expect(createAuditLog).toHaveBeenCalledTimes(1);
        expect(result.status).toBe(to);
      });
    });

    describe("regression guards: moves that must not run an overlap check", () => {
      it("checkInBooking from CONFIRMED does not query for overlaps", async () => {
        seedTransitionBooking("CONFIRMED");
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_IN" })
        );

        const result = await checkInBooking("booking-1", "user-x");

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(result.status).toBe("CHECKED_IN");
      });

      it("checkOutBooking does not query for overlaps", async () => {
        seedTransitionBooking("CHECKED_IN");
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_OUT" })
        );

        const result = await checkOutBooking("booking-1", "user-x");

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(result.status).toBe("CHECKED_OUT");
      });

      it.each(["CONFIRMED", "CHECKED_IN"])(
        "cancelBooking from %s does not query for overlaps",
        async (from) => {
          seedTransitionBooking(from);
          mockBookingFindFirst.mockResolvedValue(clash);
          mockBookingUpdate.mockResolvedValue(
            createMockBooking({ status: "CANCELLED" })
          );

          const result = await cancelBooking("booking-1", "no-show", "user-x");

          expect(mockBookingFindFirst).not.toHaveBeenCalled();
          expect(result.status).toBe("CANCELLED");
        }
      );
    });

    describe("regression guards: past check-out date on undo", () => {
      it("undoCancelBooking throws BusinessRuleError and runs no overlap query", async () => {
        seedTransitionBooking("CANCELLED", { checkOut: pastCheckOut });
        mockBookingFindFirst.mockResolvedValue(clash);

        const error = await undoCancelBooking("booking-1", "user-x").catch(
          (e: unknown) => e
        );

        expect(error).toBeInstanceOf(BusinessRuleError);
        expect((error as BusinessRuleError).statusCode).toBe(400);
        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(mockBookingUpdate).not.toHaveBeenCalled();
      });

      it("undoCheckOutBooking throws BusinessRuleError and runs no overlap query", async () => {
        seedTransitionBooking("CHECKED_OUT", { checkOut: pastCheckOut });
        mockBookingFindFirst.mockResolvedValue(clash);

        const error = await undoCheckOutBooking("booking-1", "user-x").catch(
          (e: unknown) => e
        );

        expect(error).toBeInstanceOf(BusinessRuleError);
        expect((error as BusinessRuleError).statusCode).toBe(400);
        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(mockBookingUpdate).not.toHaveBeenCalled();
      });
    });
  });

  // ============================================================
  // Check in on a Checked-out booking once its check-out date has
  // passed (AC4), and the moves that must stay as they are (AC5).
  // The clock is pinned to Monday 2026-06-15 12:00 server local time;
  // dates are built in local time, as the guard compares local days.
  // ============================================================
  describe("check in after the check-out date has passed", () => {
    const CHECK_IN_REFUSED = "Cannot check in after the checkout date has passed";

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

    const seed = (status: string, checkOut: Date) =>
      mockBookingFindUnique.mockResolvedValue({
        id: "booking-1",
        status,
        roomId: "room-7",
        checkIn: new Date(2026, 5, 10),
        checkOut,
        bookingRef: "BK-20260610-004",
        guestName: "John",
      });

    const getAuditLogMock = async () =>
      (await import("@/lib/services/audit-service")).createAuditLog;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    describe("AC4: refused once the saved check-out date has passed", () => {
      it("refuses Check in on a Checked-out booking with a 400 BusinessRuleError and the check-in message", async () => {
        seed("CHECKED_OUT", longPast);
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_IN" })
        );

        const error = await checkInBooking("booking-1", "user-x").catch(
          (e: unknown) => e
        );

        expect(error).toBeInstanceOf(BusinessRuleError);
        expect((error as BusinessRuleError).statusCode).toBe(400);
        expect((error as BusinessRuleError).message).toBe(CHECK_IN_REFUSED);
      });

      it("refuses before any overlap query and writes nothing: no update, no audit row", async () => {
        seed("CHECKED_OUT", longPast);
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_IN" })
        );
        const createAuditLog = await getAuditLogMock();

        await checkInBooking("booking-1", "user-x").catch(() => undefined);

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(mockBookingUpdate).not.toHaveBeenCalled();
        expect(createAuditLog).not.toHaveBeenCalled();
      });

      it("refuses when the check-out date was yesterday", async () => {
        seed("CHECKED_OUT", yesterday);
        mockBookingFindFirst.mockResolvedValue(null);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_IN" })
        );

        const error = await checkInBooking("booking-1", "user-x").catch(
          (e: unknown) => e
        );

        expect(error).toBeInstanceOf(BusinessRuleError);
        expect((error as BusinessRuleError).message).toBe(CHECK_IN_REFUSED);
        expect(mockBookingUpdate).not.toHaveBeenCalled();
      });
    });

    describe("AC5: what stays allowed", () => {
      it("allows Check in on a Checked-out booking on the check-out day itself, through the overlap check", async () => {
        seed("CHECKED_OUT", checkOutDay);
        mockBookingFindFirst.mockResolvedValue(null);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_IN" })
        );
        const createAuditLog = await getAuditLogMock();

        const result = await checkInBooking("booking-1", "user-x");

        expect(mockBookingFindFirst).toHaveBeenCalledTimes(1);
        expect(mockBookingUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: "booking-1" },
            data: { status: "CHECKED_IN" },
          })
        );
        expect(createAuditLog).toHaveBeenCalledTimes(1);
        expect(result.status).toBe("CHECKED_IN");
      });

      it("on the check-out day, a taken room is still a 409 ConflictError, not the date refusal", async () => {
        seed("CHECKED_OUT", checkOutDay);
        mockBookingFindFirst.mockResolvedValue(clash);

        const error = await checkInBooking("booking-1", "user-x").catch(
          (e: unknown) => e
        );

        expect(error).toBeInstanceOf(ConflictError);
        expect((error as ConflictError).statusCode).toBe(409);
        expect(mockBookingUpdate).not.toHaveBeenCalled();
      });

      it("allows Check in on a Checked-out booking whose check-out date is tomorrow", async () => {
        seed("CHECKED_OUT", tomorrow);
        mockBookingFindFirst.mockResolvedValue(null);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_IN" })
        );

        const result = await checkInBooking("booking-1", "user-x");

        expect(result.status).toBe("CHECKED_IN");
      });

      it("allows Check in on a Confirmed booking with a past check-out date, with no date check and no overlap query", async () => {
        seed("CONFIRMED", longPast);
        mockBookingFindFirst.mockResolvedValue(clash);
        mockBookingUpdate.mockResolvedValue(
          createMockBooking({ status: "CHECKED_IN" })
        );
        const createAuditLog = await getAuditLogMock();

        const result = await checkInBooking("booking-1", "user-x");

        expect(mockBookingFindFirst).not.toHaveBeenCalled();
        expect(mockBookingUpdate).toHaveBeenCalledTimes(1);
        expect(createAuditLog).toHaveBeenCalledTimes(1);
        expect(result.status).toBe("CHECKED_IN");
      });

      it("a Cancelled booking with a past check-out date still gets the invalid-transition message, not the date message", async () => {
        seed("CANCELLED", longPast);

        const error = await checkInBooking("booking-1", "user-x").catch(
          (e: unknown) => e
        );

        expect(error).toBeInstanceOf(BusinessRuleError);
        expect((error as BusinessRuleError).message).toBe(
          "Cannot change status from CANCELLED to CHECKED_IN"
        );
      });

      it("undoCheckOutBooking past the check-out date keeps its own message", async () => {
        seed("CHECKED_OUT", longPast);

        const error = await undoCheckOutBooking("booking-1", "user-x").catch(
          (e: unknown) => e
        );

        expect(error).toBeInstanceOf(BusinessRuleError);
        expect((error as BusinessRuleError).statusCode).toBe(400);
        expect((error as BusinessRuleError).message).toBe(
          "Cannot undo checkout after the checkout date has passed"
        );
      });

      it("undoCancelBooking past the check-out date keeps its own message", async () => {
        seed("CANCELLED", longPast);

        const error = await undoCancelBooking("booking-1", "user-x").catch(
          (e: unknown) => e
        );

        expect(error).toBeInstanceOf(BusinessRuleError);
        expect((error as BusinessRuleError).statusCode).toBe(400);
        expect((error as BusinessRuleError).message).toBe(
          "Cannot undo cancellation after the checkout date has passed"
        );
      });
    });
  });
});
