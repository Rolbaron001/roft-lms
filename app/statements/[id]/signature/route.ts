import { currentSession, said } from "@/lib/request";
import { statementSignature, StatementError } from "@/lib/statement-of-results";
import { errorResponse, fileResponse } from "@/app/api/lessons/[id]/media/route";

/**
 * The signature a released statement carries, to whoever may read the
 * statement (D108). The copy made at release, not the signer's current one.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await currentSession();
  if (!session) return new Response(await said("Sign in first."), { status: 401 });
  const { id } = await params;
  try {
    return fileResponse(await statementSignature(session, id));
  } catch (error) {
    if (error instanceof StatementError) return new Response(null, { status: 404 });
    return errorResponse(error);
  }
}
