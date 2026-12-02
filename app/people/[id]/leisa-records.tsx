import { pageLocale } from "@/lib/request";
import { LEISA_COLUMNS } from "@/lib/statutory-notification";
import { LEISA_PHASE_1, LEISA_PHASE_2, type LeisaColumn } from "@/lib/leisa-import";

/** The spreadsheet's own column letter, as the QCTO's instructions name them (A to AQ). */
function letter(column: LeisaColumn): string {
  const index = LEISA_COLUMNS.indexOf(column);
  return index < 26 ? String.fromCharCode(65 + index) : `A${String.fromCharCode(65 + index - 26)}`;
}

/**
 * A learner's LEISA as the provider submitted it (job sheet D72), in the two
 * stages the template's instructions set: enrolment (A to AJ, and the date
 * stamp in AQ) and readiness for the EISA (AK to AP, and AQ again).
 */
export async function LeisaRecords({
  records,
}: {
  records: { qualification: string; columns: Record<string, string>; filename: string; importedAt: string }[];
}) {
  const { t, day } = await pageLocale();
  const groups = [
    { title: t("leisaRecord.phase1"), columns: [...LEISA_PHASE_1, "DateStamp"] as LeisaColumn[] },
    { title: t("leisaRecord.phase2"), columns: [...LEISA_PHASE_2, "DateStamp"] as LeisaColumn[] },
  ];

  return (
    <div className="space-y-6">
      {records.map((record) => (
        <div key={record.qualification}>
          <p className="text-sm font-medium">{t("leisaRecord.qualification", { id: record.qualification })}</p>
          <p className="mb-3 text-xs text-[var(--muted)]">
            {t("leisaRecord.from", { file: record.filename, date: day(new Date(record.importedAt)) })}
          </p>
          <div className="grid gap-6 md:grid-cols-2">
            {groups.map((group) => (
              <div key={group.title}>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{group.title}</p>
                <table className="w-full text-sm">
                  <tbody>
                    {group.columns.map((column) => (
                      <tr key={column} className="border-t border-[var(--border)]">
                        <td className="py-1 pr-2 align-top font-mono text-xs text-[var(--muted)]">{letter(column)}</td>
                        <td className="py-1 pr-3 align-top text-xs">{column}</td>
                        <td className="py-1 align-top break-all">
                          {record.columns[column] ? record.columns[column] : <span className="text-[var(--muted)]">{t("leisaRecord.empty")}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
