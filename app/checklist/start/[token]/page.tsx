import { notFound } from "next/navigation";
import Link from "next/link";
import { currentTenant, localeFor } from "@/lib/request";
import { catalogueFor, translator } from "@/lib/i18n";
import { I18nProvider } from "@/components/i18n";
import { TenantLogo } from "@/components/tenant-logo";
import { DeploymentBanner } from "@/components/deployment-banner";
import { typefaceStyle } from "@/lib/typefaces";
import { inviteState } from "@/lib/cohort-checklist";
import { IdentifyForm } from "../../checklist-forms";

/**
 * Where the link to a cohort's checklist leads (D130). Open without signing
 * in, since the link is the proof. The person says who they are, chooses a
 * password and is taken to the checklist; from then they sign in as anyone
 * does.
 */
export default async function ChecklistStartPage({ params }: { params: Promise<{ token: string }> }) {
  const tenant = await currentTenant();
  if (!tenant) notFound();
  const { token } = await params;
  const link = await inviteState(tenant.id, token);
  const locale = localeFor(tenant, null);
  const t = translator(locale);

  return (
    <main
      className="min-h-screen"
      style={
        {
          "--brand-primary": tenant.primaryColour,
          "--brand-accent": tenant.accentColour,
          ...(tenant.backgroundColour ? { "--background": tenant.backgroundColour, background: tenant.backgroundColour } : {}),
          ...typefaceStyle(tenant.typeface),
        } as React.CSSProperties
      }
    >
      <DeploymentBanner />
      <section className="mx-auto w-full max-w-xl px-6 py-16">
        <div className="mb-8">
          {tenant.logoUrl ? (
            <div className="mb-5 flex">
              <TenantLogo logoUrl={tenant.logoUrl} displayName={tenant.displayName} height={72} />
            </div>
          ) : null}
          <h1 className="text-2xl font-semibold tracking-tight">{t("ckl.start.title")}</h1>
          <p className="mt-1.5 text-sm text-[var(--muted)]">
            {link.state === "ok" ? t("ckl.start.for", { cohort: link.cohortName, provider: tenant.displayName }) : tenant.displayName}
          </p>
        </div>
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          {link.state === "ok" ? (
            <>
              <p className="mb-4 text-sm">{t(link.hasPassword ? "ckl.start.introAgain" : "ckl.start.intro")}</p>
              <I18nProvider messages={catalogueFor(locale)}>
                <IdentifyForm
                  token={token}
                  email={link.email}
                  hasPassword={link.hasPassword}
                  values={{ firstName: link.firstName, lastName: link.lastName, ...link.details }}
                />
              </I18nProvider>
            </>
          ) : (
            <div className="space-y-4 text-sm">
              <p>{link.state === "used" ? t("ckl.start.used") : t("ckl.start.expired")}</p>
              <Link href="/login" className="font-medium text-[var(--brand-primary)] hover:underline">
                {t("setPassword.signIn")} →
              </Link>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
