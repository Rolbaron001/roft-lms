import { ArchiveError, learnerPortfolio, portfolioStream } from "@/lib/cohort-archive";
import { PermissionDeniedError } from "@/lib/rbac";
import { currentSession, said } from "@/lib/request";

/**
 * One learner's portfolio as a zip, to take to another provider (job sheet
 * D129). Streamed as it is written: the files are read from storage one at a
 * time, so nothing large sits in memory.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; learnerId: string }> },
) {
  const session = await currentSession();
  if (!session) return new Response(await said("Sign in first."), { status: 401 });

  const { id, learnerId } = await params;

  try {
    const portfolio = await learnerPortfolio(session, id, learnerId);
    const ascii = portfolio.filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
    return new Response(portfolioStream(portfolio.entries), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(portfolio.filename)}`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return Response.json(await said({ error: "Not permitted." }), { status: 403 });
    }
    if (error instanceof ArchiveError) {
      return Response.json(await said({ error: error.message }), { status: 404 });
    }
    throw error;
  }
}
