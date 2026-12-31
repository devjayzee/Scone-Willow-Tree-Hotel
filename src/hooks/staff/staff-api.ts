"use client";

import type { Staff, Role } from "@/types/staff";

/**
 * Create payload — no password. Staff receive an invite email
 * and set their own on /setup-password.
 */
export interface CreateStaffData {
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
}

export interface UpdateStaffData {
  firstName?: string;
  lastName?: string;
  email?: string;
  password?: string;
  role?: Role;
  isActive?: boolean;
}

/**
 * Carries the response's status and the server's error `code`, so the edit
 * dialog can tell a stale write (`STALE_WRITE`) from a duplicate email
 * (`CONFLICT`); both are 409. Same pattern as `AuthApiError`.
 */
export class StaffApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message);
    this.name = "StaffApiError";
  }
}

async function throwStaffApiError(
  response: Response,
  fallback: string
): Promise<never> {
  const data = await response.json().catch(() => ({}));
  throw new StaffApiError(
    response.status,
    data?.error || fallback,
    data?.code
  );
}

export async function fetchStaffs(): Promise<Staff[]> {
  const response = await fetch("/api/staffs");
  if (!response.ok) {
    throw new Error("Failed to fetch staffs");
  }
  return response.json();
}

export async function createStaff(data: CreateStaffData): Promise<Staff> {
  const response = await fetch("/api/staffs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to create staff");
  }

  return response.json();
}

export async function resendInvite(id: string): Promise<{ ok: true }> {
  const response = await fetch(`/api/staffs/${id}/resend-invite`, {
    method: "POST",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to resend invite");
  }

  return response.json();
}

export async function updateStaff({
  id,
  data,
}: {
  id: string;
  data: UpdateStaffData;
}): Promise<Staff> {
  const response = await fetch(`/api/staffs/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    await throwStaffApiError(response, "Failed to update staff");
  }

  return response.json();
}

export async function deleteStaff(
  id: string
): Promise<{ message: string; deactivated?: boolean }> {
  const response = await fetch(`/api/staffs/${id}`, {
    method: "DELETE",
  });

  if (!response.ok) {
    await throwStaffApiError(response, "Failed to delete staff");
  }

  return response.json();
}
