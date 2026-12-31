import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { createStaffSchema } from "@/lib/validations/staff";
import { getAllStaff, inviteStaff } from "@/lib/services/staff";
import {
  handleApiError,
  UnauthorizedError,
  ForbiddenError,
} from "@/lib/api-error-handler";
import { withRequestAuditContext } from "@/lib/utils/with-request-audit-context";
import { readJsonBody } from "@/lib/utils/read-json-body";

// POST waits for the invite email (bounded at 10 s by the transport), so
// the route gets more room than the platform default.
export const maxDuration = 30;

// GET /api/staffs - Get all staff members
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      throw new UnauthorizedError();
    }

    if (session.user.role !== "GENERAL_MANAGER") {
      throw new ForbiddenError("Only general managers can view staff list");
    }

    const staffs = await getAllStaff();
    return NextResponse.json(staffs);
  } catch (error) {
    return handleApiError(error, "fetching staffs");
  }
}

// POST /api/staffs - Create a new staff member and send their setup invite;
// the 201 body says whether the invite email went out (inviteEmailSent)
export async function POST(request: Request) {
  return withRequestAuditContext(request, async () => {
    try {
      const session = await getServerSession(authOptions);
      if (!session?.user) {
        throw new UnauthorizedError();
      }

      if (session.user.role !== "GENERAL_MANAGER") {
        throw new ForbiddenError("Only general managers can create staff");
      }

      const body = await readJsonBody(request);
      const validation = createStaffSchema.safeParse(body);

      if (!validation.success) {
        return handleApiError(validation.error, "creating staff");
      }

      const result = await inviteStaff(validation.data, session.user.id);

      return NextResponse.json(result, { status: 201 });
    } catch (error) {
      return handleApiError(error, "creating staff");
    }
  });
}
