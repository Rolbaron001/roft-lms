import { currentSession, said } from "@/lib/request";
import { can } from "@/lib/rbac";
import { buildLeisa, leisaFilename, leisaXlsx } from "@/lib/statutory-notification";
import {
  buildSkillsProgrammeWorkbook,
  isSkillsProgrammeSubmission,
  skillsProgrammeFilename,
  skillsProgrammeXlsx,
} from "@/lib/skills-programme-enrolment";

/**
 * The LEISA workbook for one submission, as a file.
 *
 * Produced even when learners are short, unlike the NLRD return next door.
 * They are different situations: an NLRD file with a blocking problem will be
 * rejected outright, while a LEISA with two learners missing a STATSSA code is
 * a file a coordinator wants in front of them, because seeing the gaps in the
 * spreadsheet is often how they get filled.
 *
 * The gaps are listed on the page. What is downloaded is what would be sent:
 * an Excel workbook of text cells, named as the QCTO's guideline names it
 * (job sheet D118, 8 December 2026). It was a CSV named with part of an
 * internal identifier until then, which the QCTO does not accept.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await currentSession();
  if (!session) return new Response(await said("Sign in first."), { status: 401 });

  if (!can(session, "report:statutory")) {
    return new Response(await said("Not permitted."), { status: 403 });
  }

  const { id } = await params;
  let filename: string;
  let bytes: Uint8Array;
  // A skills programme goes in the QCTO's own skills-programme form, in two
  // stages, not the LEISA (job sheet D125).
  if (await isSkillsProgrammeSubmission(session, id)) {
    const stage = new URL(request.url).searchParams.get("stage") === "2" ? 2 : 1;
    const workbook = await buildSkillsProgrammeWorkbook(session, id, stage);
    filename = skillsProgrammeFilename(workbook.providerName || "Provider", stage);
    bytes = await skillsProgrammeXlsx(workbook);
  } else {
    const workbook = await buildLeisa(session, id);
    filename = leisaFilename(workbook.providerName || "Provider");
    bytes = await leisaXlsx(workbook);
  }

  // The provider's name may carry characters a plain header cannot: the
  // UTF-8 form is what browsers use, the plain one a fallback.
  const plain = filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new Response(bytes as BodyInit, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}
