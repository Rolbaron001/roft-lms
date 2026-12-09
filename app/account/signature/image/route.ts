import { currentSession, said } from "@/lib/request";
import { readMySignature, SignatureError } from "@/lib/signatures";
import { errorResponse, fileResponse } from "@/app/api/lessons/[id]/media/route";

/** Your own signature image, and nobody else's (D109). */
export async function GET() {
  const session = await currentSession();
  if (!session) return new Response(await said("Sign in first."), { status: 401 });
  try {
    return fileResponse(await readMySignature(session));
  } catch (error) {
    if (error instanceof SignatureError) return new Response(null, { status: 404 });
    return errorResponse(error);
  }
}
