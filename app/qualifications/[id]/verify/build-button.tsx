import { buildSources } from "@/lib/build-sources";
import { pageDates } from "@/lib/request";
import type { AuthenticatedSession } from "@/lib/session";
import { BuildForm } from "./verify-forms";

/**
 * The build button with the files it reads (D78), for every page that offers
 * it: the qualification, each study unit, the map and the check page. The
 * list is loaded only when building again, since a first build has nothing
 * filed to show beyond the folder just uploaded.
 */
export async function BuildButton({
  session,
  qualificationId,
  again,
}: {
  session: AuthenticatedSession;
  qualificationId: string;
  again: boolean;
}) {
  const mayBuild = session.permissions.includes("course:author");
  const { day } = await pageDates();
  const sources = again && mayBuild ? await buildSources(session, qualificationId) : [];
  return (
    <BuildForm
      qualificationId={qualificationId}
      again={again}
      files={sources.map((source) => ({
        id: source.id,
        filename: source.filename,
        unit: source.studyUnitCode,
        filed: day(source.filedAt),
      }))}
    />
  );
}
