import { currentSession, said } from "@/lib/request";
import { searchStatssaAreas } from "@/lib/statssa-areas";

/**
 * Searches STATSSA's area codes for the enrolment form (D127). Anybody signed
 * in may search: the list is public and every learner fills in the form.
 */
export async function GET(request: Request) {
  const session = await currentSession();
  if (!session) return new Response(await said("Sign in first."), { status: 401 });
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").slice(0, 80);
  const province = url.searchParams.get("province");
  return Response.json(searchStatssaAreas(query, province));
}
