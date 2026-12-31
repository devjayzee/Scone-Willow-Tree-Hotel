"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { invalidateWithRelated } from "@/lib/query-invalidation";
import type { Staff } from "@/types/staff";
import {
  createStaff,
  deleteStaff,
  resendInvite,
  updateStaff,
} from "./staff-api";
import { staffKeys } from "./staff-keys";

export function useCreateStaff() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createStaff,
    onMutate: async (newStaffData) => {
      await queryClient.cancelQueries({ queryKey: staffKeys.list() });

      const previousStaffs = queryClient.getQueryData<Staff[]>(staffKeys.list());

      const optimisticStaff: Staff = {
        id: `temp-${Date.now()}`,
        firstName: newStaffData.firstName,
        lastName: newStaffData.lastName,
        email: newStaffData.email,
        role: newStaffData.role,
        // Invited users are pending and inactive until they set a password.
        isActive: false,
        setupPending: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        _count: { bookings: 0 },
      };

      queryClient.setQueryData<Staff[]>(staffKeys.list(), (old) => {
        if (!old) return [optimisticStaff];
        return [optimisticStaff, ...old];
      });

      return { previousStaffs };
    },
    onError: (error: Error, _newStaff, context) => {
      if (context?.previousStaffs) {
        queryClient.setQueryData(staffKeys.list(), context.previousStaffs);
      }
      toast.error(error.message);
    },
    onSuccess: (created, variables) => {
      // A missing or non-boolean flag counts as a failed send.
      const email =
        typeof created.email === "string" ? created.email : variables.email;
      if (created.inviteEmailSent === true) {
        toast.success(`Invite sent to ${email}`);
      } else {
        toast.warning(
          `${email} was added, but the invite email couldn't be sent. Use Resend invite to try again.`,
          { duration: 10000 }
        );
      }
    },
    onSettled: () => {
      invalidateWithRelated(queryClient, "staffs");
    },
  });
}

export function useResendInvite() {
  return useMutation({
    mutationFn: resendInvite,
    onError: (error: Error) => {
      toast.error(error.message);
    },
    onSuccess: (result) => {
      if (result.inviteEmailSent === true) {
        toast.success("Invite resent");
      } else {
        toast.error(
          "The invite email couldn't be sent. Try Resend invite again later.",
          { duration: 10000 }
        );
      }
    },
  });
}

export function useUpdateStaff() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateStaff,
    onMutate: async ({ id, data }) => {
      await queryClient.cancelQueries({ queryKey: staffKeys.list() });

      const previousStaffs = queryClient.getQueryData<Staff[]>(staffKeys.list());

      queryClient.setQueryData<Staff[]>(staffKeys.list(), (old) => {
        if (!old) return old;
        return old.map((staff) =>
          staff.id === id
            ? {
                ...staff,
                firstName: data.firstName ?? staff.firstName,
                lastName: data.lastName ?? staff.lastName,
                email: data.email ?? staff.email,
                role: data.role ?? staff.role,
                isActive: data.isActive ?? staff.isActive,
                updatedAt: new Date().toISOString(),
              }
            : staff
        );
      });

      return { previousStaffs };
    },
    onError: (error: Error, _variables, context) => {
      if (context?.previousStaffs) {
        queryClient.setQueryData(staffKeys.list(), context.previousStaffs);
      }
      toast.error(error.message);
    },
    onSuccess: (staff, variables) => {
      queryClient.setQueryData<Staff[]>(staffKeys.list(), (old) =>
        old?.map((s) => (s.id === staff.id ? { ...s, ...staff } : s))
      );
      if (variables.data.email !== undefined && staff.setupPending === true) {
        toast.success("Email changed. Use Resend invite to send a setup link.");
      }
    },
    onSettled: () => {
      invalidateWithRelated(queryClient, "staffs");
    },
  });
}

export function useDeleteStaff() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteStaff,
    onMutate: async (deletedId) => {
      await queryClient.cancelQueries({ queryKey: staffKeys.list() });

      const previousStaffs = queryClient.getQueryData<Staff[]>(staffKeys.list());

      // Only a row with no bookings is really deleted; one with bookings is
      // kept by the server, so it stays until the refetch shows its state.
      queryClient.setQueryData<Staff[]>(staffKeys.list(), (old) => {
        if (!old) return old;
        return old.filter(
          (staff) => staff.id !== deletedId || staff._count.bookings > 0
        );
      });

      return { previousStaffs };
    },
    onError: (error: Error, _deletedId, context) => {
      if (context?.previousStaffs) {
        queryClient.setQueryData(staffKeys.list(), context.previousStaffs);
      }
      toast.error(error.message);
    },
    onSuccess: (result) => {
      toast.success(result.message);
    },
    onSettled: () => {
      invalidateWithRelated(queryClient, "staffs");
    },
  });
}

export function useToggleStaffActive() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      return updateStaff({ id, data: { isActive } });
    },
    onMutate: async ({ id, isActive }) => {
      await queryClient.cancelQueries({ queryKey: staffKeys.list() });

      const previousStaffs = queryClient.getQueryData<Staff[]>(staffKeys.list());

      queryClient.setQueryData<Staff[]>(staffKeys.list(), (old) => {
        if (!old) return old;
        return old.map((staff) =>
          staff.id === id
            ? { ...staff, isActive, updatedAt: new Date().toISOString() }
            : staff
        );
      });

      return { previousStaffs };
    },
    onError: (error: Error, _variables, context) => {
      if (context?.previousStaffs) {
        queryClient.setQueryData(staffKeys.list(), context.previousStaffs);
      }
      toast.error(error.message);
    },
    onSuccess: (_data, variables) => {
      toast.success(variables.isActive ? "Staff activated" : "Staff deactivated");
    },
    onSettled: () => {
      invalidateWithRelated(queryClient, "staffs");
    },
  });
}
