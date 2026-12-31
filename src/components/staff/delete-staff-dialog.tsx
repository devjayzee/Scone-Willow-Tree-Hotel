"use client";

import { useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Staff } from "@/types/staff";

interface DeleteStaffDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  staff: Staff | null;
  onConfirm: () => void;
  isLoading?: boolean;
}

export function DeleteStaffDialog({
  open,
  onOpenChange,
  staff,
  onConfirm,
  isLoading = false,
}: DeleteStaffDialogProps) {
  // The selection is cleared when a delete succeeds, while the dialog is
  // still animating closed; keep showing the last row until then.
  const [lastStaff, setLastStaff] = useState(staff);
  if (staff && staff !== lastStaff) setLastStaff(staff);
  const shown = staff ?? lastStaff;

  const name = (
    <span className="font-medium text-gray-900">
      {shown?.firstName} {shown?.lastName}
    </span>
  );

  // Judged from the row the dialog opened with; Pending comes before
  // inactive, since a Pending row is also inactive.
  let description: ReactNode;
  if (!shown || shown._count.bookings === 0) {
    description = (
      <>
        Are you sure you want to delete {name}? This action cannot be undone.
      </>
    );
  } else if (shown.setupPending) {
    description = (
      <>
        {name} has {shown._count.bookings} booking(s), so they will be kept
        and their invite cancelled. You can send a new one later with Resend
        invite.
      </>
    );
  } else if (shown.isActive) {
    description = (
      <>
        {name} has {shown._count.bookings} booking(s), so they will be
        deactivated instead of deleted. You can activate them again later.
      </>
    );
  } else {
    description = (
      <>
        {name} has {shown._count.bookings} booking(s) and is already inactive,
        so nothing will change. Staff with bookings are kept, not deleted.
      </>
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Staff?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isLoading}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            disabled={isLoading}
            className="bg-destructive hover:bg-destructive/90"
          >
            {isLoading ? "Deleting..." : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
