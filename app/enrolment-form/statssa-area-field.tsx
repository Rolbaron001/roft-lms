"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/i18n";

type Area = { code: string; area: string; town: string; municipality: string; province: string };

/**
 * The STATSSA area code, chosen from STATSSA's list (D127). The learner types
 * the place they live; the list offers matching areas in every province, and
 * choosing one fills in the code. The code itself stays in an ordinary field,
 * so a coordinator who knows it can type it straight in.
 *
 * Not narrowed to the province above: that is the province of work, and the
 * area code is the home's (Roland, 11 December 2026).
 */
export function StatssaAreaField({ value, inputClass }: { value: string | null; inputClass: string }) {
  const t = useT();
  const [code, setCode] = useState(value ?? "");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Area[]>([]);
  const [chosen, setChosen] = useState<Area | null>(null);
  // A short query shows nothing, without clearing state from the effect.
  const shown = query.trim().length >= 2 ? found : [];

  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: query });
      fetch(`/api/statssa-areas?${params}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : []))
        .then((areas: Area[]) => setFound(areas))
        .catch(() => undefined);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <div className="space-y-1.5 sm:col-span-2">
      <span className="block text-sm font-medium">{t("enrolForm.statssa")}</span>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("enrolForm.statssaFind")}
          aria-label={t("enrolForm.statssaFind")}
          className={inputClass}
        />
        <input
          name="statssaAreaCode"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setChosen(null);
          }}
          aria-label={t("enrolForm.statssa")}
          className={inputClass}
        />
      </div>
      {shown.length > 0 ? (
        <ul className="max-h-56 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--surface)] text-sm">
          {shown.map((area) => (
            <li key={area.code}>
              <button
                type="button"
                onClick={() => {
                  setCode(area.code);
                  setChosen(area);
                  setQuery("");
                  setFound([]);
                }}
                className="block w-full px-3 py-1.5 text-left hover:bg-[var(--brand-accent)]/10"
              >
                {area.area}
                <span className="text-[var(--muted)]">
                  {" "}
                  {area.town !== area.area ? `${area.town}, ` : ""}
                  {area.municipality}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <span className="block text-xs text-[var(--muted)]">
        {chosen ? t("enrolForm.statssaChosen", { area: chosen.area, municipality: chosen.municipality }) : t("enrolForm.statssaHint")}
      </span>
    </div>
  );
}
