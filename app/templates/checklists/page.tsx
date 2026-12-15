import Link from "next/link";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { checklistTemplateList } from "@/lib/cohort-checklist";
import { AppShell, Card } from "@/components/app-shell";
import { Guide } from "@/components/ui";
import { ReadChecklistForm } from "@/app/checklist/checklist-forms";

/**
 * The provider's evidentiary checklists (D130): read from the provider's own
 * Word document, checked and confirmed once, then used on cohorts.
 */
export default async function ChecklistTemplatesPage() {
  const tenant = await requireTenant();
  const session = await requirePermission("checklist:manage");
  const { t, day } = await pageLocale();
  const templates = await checklistTemplateList(session);

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <Link href="/templates" className="text-sm text-[var(--muted)] hover:underline">
          ← {t("templates.title")}
        </Link>
        <h1 className="mt-2 text-xl font-semibold">{t("ckl.templates.title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-[var(--muted)]">{t("ckl.templates.intro")}</p>
      </div>

      <div className="space-y-6">
        <Card title={t("ckl.templates.yours")}>
          {templates.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">{t("ckl.templates.none")}</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] text-sm">
              {templates.map((one) => (
                <li key={one.id} className="flex flex-wrap items-baseline justify-between gap-3 py-2">
                  <span>
                    <Link href={`/templates/checklists/${one.id}`} className="font-medium text-[var(--brand-primary)] hover:underline">
                      {one.title}
                    </Link>
                    <span className="ml-2 text-xs text-[var(--muted)]">
                      {t("ckl.templates.items", { count: one.items })} · {t("ckl.templates.inUse", { count: one.inUse })} · {day(one.createdAt, { short: true })}
                    </span>
                  </span>
                  {one.confirmed ? (
                    <span style={{ color: "var(--success)" }}>{t("ckl.templates.confirmed")}</span>
                  ) : (
                    <Link href={`/templates/checklists/${one.id}`} className="text-amber-700 hover:underline">
                      {t("ckl.templates.draft")} →
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title={t("ckl.templates.upload")}
          guide={<Guide label={t("ckl.howItWorks")} points={[t("ckl.templates.step1"), t("ckl.templates.step2"), t("ckl.templates.step3")]} />}
        >
          <ReadChecklistForm />
        </Card>
      </div>
    </AppShell>
  );
}
