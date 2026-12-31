import type { Role } from "@prisma/client";

// Re-export Role for convenience
export type { Role };

// Staff type for API responses
export interface Staff {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  isActive: boolean;
  setupPending: boolean;
  createdAt: string;
  updatedAt: string;
  _count: {
    bookings: number;
  };
}

/** POST /api/staffs 201 body: the created row (no _count) plus whether the invite email went out. */
export type CreateStaffResponse = Omit<Staff, "_count"> & {
  inviteEmailSent: boolean;
};

/** POST /api/staffs/[id]/resend-invite 200 body. */
export interface ResendInviteResponse {
  ok: true;
  inviteEmailSent: boolean;
}

