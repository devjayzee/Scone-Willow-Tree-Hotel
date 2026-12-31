import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { resendInvite } from "@/lib/services/staff";
import {
  handleApiError,
  UnauthorizedError,
  ForbiddenError,
} from "@/lib/api-error-handler";
import { withRequestAuditContext } from "@/lib/utils/with-request-audit-context";

// The send is awaited and bounded at 10 s by the transport; maxDuration
// leaves room for it.
export const maxDuration = 30;

// POST /api/staffs/[id]/resend-invite — reissue a setup invite for a
// pending staff member. The service applies the recipient-domain
// allowlist and the per-GM invite limit, voids the previous token (so the
// old email link 404s immediately) and waits for the email, so the response
// says whether it went out (inviteEmailSent).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withRequestAuditContext(request, async () => {
    try {
      const session = await getServerSession(authOptions);
      if (!session?.user) {
        throw new UnauthorizedError();
      }
      if (session.user.role !== "GENERAL_MANAGER") {
        throw new ForbiddenError("Only general managers can resend staff invites");
      }

      const { id } = await params;
      const { inviteEmailSent } = await resendInvite(id, session.user.id);

      return NextResponse.json({ ok: true, inviteEmailSent });
    } catch (error) {
      return handleApiError(error, "resending staff invite");
    }
  });
}
