import { redirect } from "next/navigation";
import { pageLocale, requireSession, requireTenant } from "@/lib/request";
import { mySignature } from "@/lib/signatures";
import { AppShell, Card } from "@/components/app-shell";
import { SignatureForm } from "./signature-form";

/**
 * Your own signature, for documents you sign on the platform (D109).
 */
export default async function SignaturePage() {
  const tenant = await requireTenant();
  const session = await requireSession();
  if (!session.roles.some((role) => role !== "learner")) redirect("/not-permitted");
  const { t, day } = await pageLocale();
  const signature = await mySignature(session);

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{t("sign.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("sign.intro")}</p>
      </div>
      <Card>
        {signature.has ? (
          <div className="mb-5">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private image served by the platform */}
            <img
              src={`/account/signature/image?v=${signature.uploadedAt?.getTime() ?? 0}`}
              alt={t("sign.yours")}
              className="max-h-24 rounded border border-[var(--border)] bg-white p-2"
            />
            <p className="mt-2 text-xs text-[var(--muted)]">
              {t("sign.added", { date: signature.uploadedAt ? day(signature.uploadedAt) : "" })}
            </p>
          </div>
        ) : null}
        <SignatureForm has={signature.has} designation={signature.designation} />
      </Card>
    </AppShell>
  );
}
