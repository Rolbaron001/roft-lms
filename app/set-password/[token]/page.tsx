import { notFound } from "next/navigation";
import Link from "next/link";
import { currentTenant, localeFor } from "@/lib/request";
import { catalogueFor, translator } from "@/lib/i18n";
import { I18nProvider } from "@/components/i18n";
import { TenantLogo } from "@/components/tenant-logo";
import { DeploymentBanner } from "@/components/deployment-banner";
import { typefaceStyle } from "@/lib/typefaces";
import { linkState } from "@/lib/welcome";
import { SetPasswordForm } from "./set-password-form";

/**
 * Where the link in a cohort's welcome leads (job sheet D91): the learner
 * chooses their own password, then signs in. Open without signing in, since
 * the link itself is the proof; it works once, within seven days.
 */
export default async function SetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const tenant = await currentTenant();
  if (!tenant) notFound();
  const { token } = await params;
  const link = await linkState(tenant.id, token);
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
      <section className="mx-auto w-full max-w-sm px-6 py-16">
        <div className="mb-8">
          {tenant.logoUrl ? (
            <div className="mb-5 flex">
              <TenantLogo logoUrl={tenant.logoUrl} displayName={tenant.displayName} height={72} />
            </div>
          ) : null}
          <h1 className="text-2xl font-semibold tracking-tight">{t("setPassword.title")}</h1>
          <p className="mt-1.5 text-sm text-[var(--muted)]">{tenant.displayName}</p>
        </div>
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          {link.state === "ok" ? (
            <I18nProvider messages={catalogueFor(locale)}>
              <SetPasswordForm token={token} email={link.email} />
            </I18nProvider>
          ) : (
            <div className="space-y-4 text-sm">
              <p>{link.state === "used" ? t("setPassword.used") : t("setPassword.expired")}</p>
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
