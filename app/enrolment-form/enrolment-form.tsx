"use client";

import { useActionState, useState } from "react";
import {
  ALTERNATE_ID_TYPES,
  CITIZEN_RESIDENT_CODES,
  DISABILITY_RATING_CODES,
  DISABILITY_STATUS_CODES,
  EQUITY_CODES,
  GENDER_CODES,
  HOME_LANGUAGE_CODES,
  IMMIGRANT_STATUS_CODES,
  PROVINCE_CODES,
  SOCIOECONOMIC_CODES,
  ratingRequiredFor,
  type CodeOption,
} from "@/lib/learner-codes";
import { FLC_CODES, FLC_LABELS } from "@/lib/leisa-readiness";
import { saveEnrolmentFormAction, type FormState } from "./actions";
import { StatssaAreaField } from "./statssa-area-field";

/** The QCTO's eight FLC codes, in its own words (LEISA column AO, job sheet D114). */
const FLC_OPTIONS: CodeOption[] = FLC_CODES.map((code) => ({ code, label: FLC_LABELS[code] }));
import { useDay, useT } from "@/components/i18n";

/**
 * What the learner agrees to, in the words they agree to.
 *
 * Not in the phrase catalogue, on purpose: a statement somebody consents to is
 * not machine-translated, because a draft could say something they never
 * agreed to (job sheet D9, the same rule as the declaration a learner signs).
 * It is translated once a translator has checked it.
 */
const CONSENT =
  "I agree that these details may be held and submitted to the Quality Council for Trades and Occupations for my enrolment, as the Protection of Personal Information Act requires.";

const inputClass =
  "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent)]/30";

export type FormProfile = {
  title: string | null;
  middleName: string | null;
  alternateId: string | null;
  alternateIdType: string | null;
  homeLanguageCode: string | null;
  citizenResidentStatusCode: string | null;
  socioeconomicStatusCode: string | null;
  disabilityRating: string | null;
  immigrantStatus: string | null;
  homeAddress1: string | null;
  homeAddress2: string | null;
  homeAddress3: string | null;
  homeAddressPostalCode: string | null;
  postalAddress1: string | null;
  postalAddress2: string | null;
  postalAddress3: string | null;
  postalAddressPostalCode: string | null;
  phoneNumber: string | null;
  cellPhoneNumber: string | null;
  faxNumber: string | null;
  provinceCode: string | null;
  statssaAreaCode: string | null;
  flc: string | null;
  flcStatementNumber: string | null;
  employerName: string | null;
  confirmedAt: Date | null;
};

function Field({
  label,
  name,
  value,
  hint,
  type = "text",
}: {
  label: string;
  name: string;
  value: string | null;
  hint?: string;
  type?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={value ?? ""}
        className={inputClass}
      />
      {hint ? (
        <span className="block text-xs text-[var(--muted)]">{hint}</span>
      ) : null}
    </label>
  );
}

function Choice({
  label,
  name,
  value,
  options,
  hint,
  onChange,
}: {
  label: string;
  name: string;
  value: string | null;
  options: CodeOption[];
  hint?: string;
  onChange?: (value: string) => void;
}) {
  const t = useT();
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      <select
        name={name}
        defaultValue={value ?? ""}
        onChange={(event) => onChange?.(event.target.value)}
        className={inputClass}
      >
        <option value="">{t("enrolForm.notAnswered")}</option>
        {options.map((option) => (
          <option key={option.code} value={option.code}>
            {option.label}
          </option>
        ))}
      </select>
      {hint ? (
        <span className="block text-xs text-[var(--muted)]">{hint}</span>
      ) : null}
    </label>
  );
}

/**
 * The learner's own enrolment form.
 *
 * Written in a learner's words rather than the QCTO's. The return calls this
 * `HomeLanguageCode`; the person filling it in is being asked what language
 * they speak at home, and gets a list of languages rather than a list of codes.
 * The code is what is submitted and is never shown.
 *
 * What the platform already knows is filled in, not asked again: name,
 * identity number, date of birth and the rest are in their fields already,
 * for the learner to correct if something has changed (D104). The programme
 * and induction date are inherited from the cohort.
 */
/** What the platform already holds on the person, filled into the form (D104). */
export type FormPerson = {
  firstName: string;
  lastName: string;
  email: string;
  nationalId: string | null;
  /** YYYY-MM-DD. */
  dateOfBirth: string | null;
  gender: string | null;
  equityCode: string | null;
  disabilityCode: string | null;
};

export function EnrolmentForm({
  learnerId,
  profile,
  person,
  popiaAgreedAt,
  readOnlyReason,
}: {
  learnerId: string;
  profile: FormProfile;
  person: FormPerson;
  popiaAgreedAt: Date | null;
  readOnlyReason: string | null;
}) {
  const t = useT();
  const { day } = useDay();
  const [state, save, saving] = useActionState<FormState, FormData>(
    saveEnrolmentFormAction,
    {},
  );

  // Kept in state because the rating below appears only when a difficulty is
  // recorded. Asking everybody how much difficulty they have with a disability
  // they do not have is the sort of question that makes a form feel careless.
  const [disability, setDisability] = useState(person.disabilityCode ?? "");
  const needsRating = ratingRequiredFor(disability);
  // The STATSSA area list is offered within the province chosen (D127).
  const [province, setProvince] = useState(profile.provinceCode ?? "");

  return (
    <form action={save} className="space-y-8">
      <input type="hidden" name="learnerId" value={learnerId} />

      <section className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
          {t("enrolForm.about")}
        </h2>
        {/*
          What is already on record, filled in rather than shown apart, so the
          learner reads it once and changes what has changed (Roland, 6
          December 2026). The email is how they sign in, so it is shown only.
        */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("enrolForm.firstName")} name="firstName" value={person.firstName} />
          <Field label={t("enrolForm.lastName")} name="lastName" value={person.lastName} />
          <Field label={t("enrolForm.idNumber")} name="nationalId" value={person.nationalId} hint={t("enrolForm.idHint")} />
          <Field label={t("enrolForm.birth")} name="dateOfBirth" value={person.dateOfBirth} type="date" />
          <Choice label={t("enrolForm.gender")} name="gender" value={person.gender} options={GENDER_CODES} />
          <Choice label={t("enrolForm.population")} name="equityCode" value={person.equityCode} options={EQUITY_CODES} />
          <Choice
            label={t("enrolForm.disability")}
            name="disabilityCode"
            value={person.disabilityCode}
            options={DISABILITY_STATUS_CODES}
            onChange={setDisability}
          />
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">{t("enrolForm.email")}</span>
            <p className="py-2 text-sm">{person.email}</p>
            <span className="block text-xs text-[var(--muted)]">{t("enrolForm.emailHint")}</span>
          </div>
          <Field label={t("enrolForm.title")} name="title" value={profile.title} hint={t("enrolForm.titleHint")} />
          <Field
            label={t("enrolForm.middle")}
            name="middleName"
            value={profile.middleName}
            hint={t("enrolForm.middleHint")}
          />
          <Choice
            label={t("enrolForm.homeLanguage")}
            name="homeLanguageCode"
            value={profile.homeLanguageCode}
            options={HOME_LANGUAGE_CODES}
          />
          <Choice
            label={t("enrolForm.citizenship")}
            name="citizenResidentStatusCode"
            value={profile.citizenResidentStatusCode}
            options={CITIZEN_RESIDENT_CODES}
          />
          <Choice
            label={t("enrolForm.working")}
            name="socioeconomicStatusCode"
            value={profile.socioeconomicStatusCode}
            options={SOCIOECONOMIC_CODES}
          />
          <Choice
            label={t("enrolForm.immigrant")}
            name="immigrantStatus"
            value={profile.immigrantStatus}
            options={IMMIGRANT_STATUS_CODES}
          />
        </div>

        {needsRating ? (
          <Choice
            label={t("enrolForm.difficulty")}
            name="disabilityRating"
            value={profile.disabilityRating}
            options={DISABILITY_RATING_CODES}
            hint={t("enrolForm.difficultyHint")}
          />
        ) : null}
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
          {t("enrolForm.noId")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Choice
            label={t("enrolForm.instead")}
            name="alternateIdType"
            value={profile.alternateIdType}
            options={ALTERNATE_ID_TYPES}
          />
          <Field
            label={t("enrolForm.itsNumber")}
            name="alternateId"
            value={profile.alternateId}
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
          {t("enrolForm.live")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("enrolForm.address", { number: 1 })} name="homeAddress1" value={profile.homeAddress1} />
          <Field label={t("enrolForm.address", { number: 2 })} name="homeAddress2" value={profile.homeAddress2} />
          <Field label={t("enrolForm.address", { number: 3 })} name="homeAddress3" value={profile.homeAddress3} />
          <Field
            label={t("enrolForm.postalCode")}
            name="homeAddressPostalCode"
            value={profile.homeAddressPostalCode}
          />
        </div>

        <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
          {t("enrolForm.post")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("enrolForm.postal", { number: 1 })} name="postalAddress1" value={profile.postalAddress1} />
          <Field label={t("enrolForm.postal", { number: 2 })} name="postalAddress2" value={profile.postalAddress2} />
          <Field label={t("enrolForm.postal", { number: 3 })} name="postalAddress3" value={profile.postalAddress3} />
          <Field
            label={t("enrolForm.postalCode")}
            name="postalAddressPostalCode"
            value={profile.postalAddressPostalCode}
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
          {t("enrolForm.reach")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("enrolForm.cell")}
            name="cellPhoneNumber"
            value={profile.cellPhoneNumber}
            type="tel"
          />
          <Field
            label={t("enrolForm.phone")}
            name="phoneNumber"
            value={profile.phoneNumber}
            type="tel"
          />
          <Field label={t("enrolForm.fax")} name="faxNumber" value={profile.faxNumber} hint={t("enrolForm.faxHint")} />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
          {t("enrolForm.work")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("enrolForm.employer")} name="employerName" value={profile.employerName} />
          <Choice
            label={t("enrolForm.province")}
            name="provinceCode"
            value={profile.provinceCode}
            options={PROVINCE_CODES}
            hint={t("enrolForm.provinceHint")}
            onChange={setProvince}
          />
          <StatssaAreaField value={profile.statssaAreaCode} province={province} inputClass={inputClass} />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
          {t("enrolForm.flc")}
        </h2>
        <p className="text-sm text-[var(--muted)]">{t("enrolForm.flcNote")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Choice label={t("enrolForm.flcShort")} name="flc" value={profile.flc} options={FLC_OPTIONS} />
          <Field
            label={t("enrolForm.flcNumber")}
            name="flcStatementNumber"
            value={profile.flcStatementNumber}
            hint={t("enrolForm.flcNumberHint")}
          />
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-sm font-semibold">{t("enrolForm.permission")}</h2>
        {popiaAgreedAt ? (
          <p className="text-sm text-[var(--muted)]">
            {t("enrolForm.agreedOn", {
              date: day(popiaAgreedAt),
            })}
          </p>
        ) : (
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" name="popiaAgreed" className="mt-1" />
            <span className="text-sm">
              {CONSENT}
              <span className="mt-1 block text-xs text-[var(--muted)]">{t("enrolForm.agreedDate")}</span>
            </span>
          </label>
        )}
      </section>

      {state.error ? (
        <p
          role="alert"
          className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger)]/5 px-3 py-2 text-sm text-[var(--danger)]"
        >
          {state.error}
        </p>
      ) : null}
      {state.notice ? (
        <p className="rounded-md border border-[var(--success)]/30 bg-[var(--success)]/5 px-3 py-2 text-sm text-[var(--success)]">
          {state.notice}
        </p>
      ) : null}

      {readOnlyReason ? (
        <p className="text-sm text-[var(--muted)]">{readOnlyReason}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            name="intent"
            value="confirm"
            disabled={saving}
            className="rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            style={{ background: "var(--brand-primary)" }}
          >
            {saving ? t("common.saving") : t("enrolForm.confirm")}
          </button>
          <button
            type="submit"
            name="intent"
            value="save"
            disabled={saving}
            className="rounded-md border border-[var(--border)] px-4 py-2 text-sm disabled:opacity-60"
          >
            {t("enrolForm.later")}
          </button>
        </div>
      )}
    </form>
  );
}
