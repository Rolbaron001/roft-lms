import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { ChecklistError, checklistTemplateDetail } from "@/lib/cohort-checklist";
import { AppShell, Card } from "@/components/app-shell";
import { ConfirmTemplateForm, ItemForm, RetireTemplateForm } from "@/app/checklist/checklist-forms";

/**
 * One evidentiary checklist as the platform read it (D130): each document
 * with who provides it, when, whether once per learner and whether only for
 * a learnership. Each was worked out from the wording, so it is checked and
 * corrected here, then confirmed once.
 */
export default async function ChecklistTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("checklist:manage");
  const { t, day } = await pageLocale();

  let detail;
  try {
    detail = await checklistTemplateDetail(session, id);
  } catch (error) {
    if (error instanceof ChecklistError) notFound();
    throw error;
  }
  const { template, items, inUse } = detail;
  const confirmed = template.confirmedAt !== null;

  const sections: { name: string; items: typeof items }[] = [];
  for (const item of items) {
    const last = sections[sections.length - 1];
    if (last && last.name === item.section) last.items.push(item);
    else sections.push({ name: item.section, items: [item] });
  }

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <Link href="/templates/checklists" className="text-sm text-[var(--muted)] hover:underline">
          ← {t("ckl.templates.title")}
        </Link>
        <h1 className="mt-2 text-xl font-semibold">{template.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-[var(--muted)]">
          {template.sourceFilename ? `${template.sourceFilename} · ` : ""}
          {confirmed ? t("ckl.template.confirmedOn", { date: day(template.confirmedAt!, { short: true }) }) : t("ckl.template.draftNote")}
        </p>
      </div>

      <div className="space-y-6">
        {sections.map((section) => (
          <Card key={section.name || "none"} title={section.name || undefined}>
            <ul className="divide-y divide-[var(--border)]">
              {section.items.map((item) => (
                <li key={item.id} className="py-3">
                  <p className="text-sm font-medium">{item.title}</p>
                  {item.purpose ? <p className="mt-0.5 text-xs text-[var(--muted)]">{item.purpose}</p> : null}
                  <div className="mt-2">
                    <ItemForm templateId={template.id} item={item} locked={inUse} />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}

        <Card title={confirmed ? t("ckl.template.inUseTitle") : t("ckl.template.confirmTitle")} description={inUse ? t("ckl.template.lockedNote") : confirmed ? undefined : t("ckl.template.confirmNote")}>
          <div className="flex flex-wrap gap-3">
            {confirmed ? null : <ConfirmTemplateForm templateId={template.id} />}
            <RetireTemplateForm templateId={template.id} />
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
