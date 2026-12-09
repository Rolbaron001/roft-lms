/**
 * What the platform knows about the regulator's documents (job sheet D119).
 *
 * When the platform owner loads a file whose name is here, its title, issuer,
 * kind, reference and the part of the platform it governs are filled in from
 * this list rather than typed. A file not listed is still accepted, titled
 * from its name and marked for checking: the list is a convenience, not a
 * gate, and a new circular must never wait for a code change.
 *
 * Written from the documents themselves (Design/QCTO Docs and Pols, read on
 * 8 December 2026). Pure on purpose: no imports, so the upload form can use it
 * in the browser.
 */

export const REGULATOR_KINDS = [
  "policy",
  "guideline",
  "template",
  "form",
  "circular",
  "reference",
  "summary",
] as const;

export type RegulatorKind = (typeof REGULATOR_KINDS)[number];

export type CatalogueEntry = {
  title: string;
  issuer: string;
  kind: RegulatorKind;
  reference?: string;
  issuedOn?: string;
  governs: string;
};

/** Files in a regulator folder that are not documents to load. */
export const NOT_A_DOCUMENT = [
  ".ds_store",
  "thumbs.db",
  "desktop.ini",
  // Working files beside the at-a-glance summary.
  "at-a-glance-content.json",
  // An earlier two-page draft of the joint communiqué; the 25-page final is loaded.
  "draft joint communique 2023 doel and qcto v f.pdf",
];

const CATALOGUE: Record<string, CatalogueEntry> = {
  "accreditation policy_rev june 2022.pdf": {
    title: "Accreditation Policy",
    issuer: "QCTO",
    kind: "policy",
    reference: "11/P/1, version 2.0",
    issuedOn: "2022-06",
    governs: "Accreditation records, the scope a provider may deliver and the warnings before an accreditation expires.",
  },
  "application for replacement occupational certificate - 2026.pdf": {
    title: "Request for replacement or re-issue of an occupational certificate: information",
    issuer: "QCTO",
    kind: "form",
    issuedOn: "2026",
    governs: "What a provider supplies when a learner asks for a replacement certificate.",
  },
  "occupationalcertificatereplacementapplicationform approved 2022 23.docx": {
    title: "Occupational certificate replacement application form",
    issuer: "QCTO",
    kind: "form",
    issuedOn: "2022",
    governs: "The form completed for a replacement certificate.",
  },
  "approved fraud prevention policy 22 march 2023.pdf": {
    title: "Fraud Prevention Policy",
    issuer: "QCTO",
    kind: "policy",
    issuedOn: "2023-03-22",
    governs: "Background for staff. The audit trail and the evidence integrity checks are what the platform contributes.",
  },
  "approved qcto whistleblowing policy 22 march 2023.pdf": {
    title: "Whistle Blowing Policy",
    issuer: "QCTO",
    kind: "policy",
    issuedOn: "2023-03-10",
    governs: "Background for staff: how a concern is reported to the QCTO.",
  },
  "assessment policy _rev aug 2022.pdf": {
    title: "Assessment Policy",
    issuer: "QCTO",
    kind: "policy",
    issuedOn: "2022-08-04",
    governs: "Internal assessment, moderation, appeals and when a learner is ready for the EISA.",
  },
  "cat policy_rev aug 2022.pdf": {
    title: "Credit Accumulation and Transfer (CAT) Policy",
    issuer: "QCTO",
    kind: "policy",
    issuedOn: "2022-08-04",
    governs: "Recognising credits a learner already holds: credit transfer on the recognition screens.",
  },
  "delegationofqualificationsassessmenttoaqps.pdf": {
    title: "Revised Policy on Delegation of Qualification Assessment to Assessment Quality Partners (AQPs)",
    issuer: "QCTO",
    kind: "policy",
    reference: "AQP Delegation 002/14",
    issuedOn: "2016-03-09",
    governs: "Who sets and conducts the EISA for a qualification and what the provider sends them.",
  },
  "draft joint communique 2023 doel & qcto (002) final 23 october 2023.pdf": {
    title: "Joint Communiqué 1 of 2023: accreditation of providers offering regulatory skills programmes",
    issuer: "DoEL and QCTO",
    kind: "circular",
    issuedOn: "2023-10-23",
    governs: "Skills programmes required by the Occupational Health and Safety Act and its regulations.",
  },
  "eisa.pdf": {
    title: "External Integrated Summative Assessment (EISA)",
    issuer: "QCTO",
    kind: "guideline",
    governs: "EISA readiness, registration with the assessment centre and the LEISA return.",
  },
  "language_policy.pdf": {
    title: "Language Policy",
    issuer: "QCTO",
    kind: "policy",
    governs: "Background for staff: the languages of instruction and assessment.",
  },
  "learner enrolments.xlsx": {
    title: "Learner enrolments workbook",
    issuer: "QCTO",
    kind: "template",
    governs: "The learner enrolment return the platform produces from enrolment records.",
  },
  "leisayyyymmdd-sdporac name.xlsx": {
    title: "LEISA workbook template",
    issuer: "QCTO",
    kind: "template",
    governs: "The LEISA the platform produces: its columns, its sheet, its file name and text-formatted cells.",
  },
  "qcto learner enrolments guideline  july 2022.pdf": {
    title: "Learner Enrolments Guideline: data load specifications for SDPs and assessment centres",
    issuer: "QCTO",
    kind: "guideline",
    issuedOn: "2022-07",
    governs: "Every code and format in the LEISA: dates as yyyymmdd, the alternative ID codes, POPIA and the file name.",
  },
  "qcto leisa file capacitation workshop presentation - final.pptx": {
    title: "LEISA file capacitation workshop",
    issuer: "QCTO",
    kind: "guideline",
    governs: "How the QCTO checks a LEISA on upload and the mistakes that get one rejected.",
  },
  "monitoring of curriculum implementation - full qualification.docx": {
    title: "Monitoring of Curriculum Implementation: full qualification",
    issuer: "QCTO",
    kind: "form",
    governs: "What a monitoring visit asks a provider to show; the platform's monitoring view follows it.",
  },
  "new form 5_pre-populated_online.docx": {
    title: "Form 5 (pre-populated, online)",
    issuer: "QCTO",
    kind: "form",
    governs: "Information a provider submits to the QCTO online.",
  },
  "oqm oqa file plan.pdf": {
    title: "File plan: Occupational Quality Assurance and Occupational Qualifications Management",
    issuer: "QCTO",
    kind: "reference",
    governs: "How long each class of record is kept, read with the disposal authority; the retention and disposal register.",
  },
  "qcto disposal authority.pdf": {
    title: "Standing Disposal Authority F5/13-S2NA",
    issuer: "National Archives and Records Service",
    kind: "reference",
    reference: "F5/13-S2NA",
    governs: "Which records may be destroyed and which are kept for archives; the disposal register.",
  },
  "oqsf policy 2021.pdf": {
    title: "Occupational Qualifications Sub-Framework (OQSF) Policy, 2021",
    issuer: "DHET",
    kind: "policy",
    reference: "Government Gazette 45401, notice 1463",
    issuedOn: "2021-10-29",
    governs: "Qualification types, NQF levels and credits: how a qualification, part qualification and skills programme are built.",
  },
  "policy on development and review of occupational ualifications_04 march 2022.pdf": {
    title: "Policy on development and review of occupational qualifications, part qualifications and skills programmes",
    issuer: "QCTO",
    kind: "policy",
    reference: "11/P/3, QCTO-001/21 V02.1",
    issuedOn: "2022-03-04",
    governs: "The structure of curricula the platform reads: knowledge, practical and workplace modules.",
  },
  "policynaccreditationofassessmentcentres.pdf": {
    title: "Policy on Accreditation of Assessment Centres",
    issuer: "QCTO",
    kind: "policy",
    reference: "QCTO AC 001/16",
    issuedOn: "2016-03-09",
    governs: "Assessment centre details held for the EISA and the LEISA.",
  },
  "qcto certification policy revised nov 2022 council approved-signed.pdf": {
    title: "Certification Policy",
    issuer: "QCTO",
    kind: "policy",
    reference: "QCTO CERT 002/18",
    issuedOn: "2022-11",
    governs: "Statements of Results, certification and replacement certificates.",
  },
  "qcto circular 1 of 2026_extension of the lifespan of listed skills programmes previously scheduled to expire in 2024 2025 and 2026.pdf": {
    title: "Circular 1 of 2026: extension of the lifespan of listed skills programmes",
    issuer: "QCTO",
    kind: "circular",
    reference: "11/1/1/4",
    // The date on its signature line.
    issuedOn: "2026-06-03",
    governs: "Each listed skills programme's registration with the QCTO: its end date, the last date for first-time learners to enrol and the last date for achievement. Applied on the programme's page.",
  },
  "qcto circular 2 of 2026 - confirmation of approved occupational certificates for re-registration and de-registration - responding to government gazette 54859.pdf": {
    title: "Circular 2 of 2026: re-registration and de-registration of occupational certificates",
    issuer: "QCTO",
    kind: "circular",
    reference: "9/3, Government Gazette 54859",
    // Signed 3 December 2026; 17 June 2026 is the Gazette it implements.
    issuedOn: "2026-12-03",
    governs: "Each listed occupational certificate's registration with the QCTO: a new registration end date, or deregistration. Applied on the qualification's page.",
  },
  "qcto contacts for fisa and eisa.png": {
    title: "QCTO contacts for FISA and EISA",
    issuer: "QCTO",
    kind: "reference",
    governs: "Who at the QCTO to contact about an EISA or FISA.",
  },
  "qcto flc framework.pdf": {
    title: "Foundational Learning Competence (FLC) Framework",
    issuer: "QCTO",
    kind: "policy",
    governs: "The Foundational Learning Competence requirement for occupational qualifications.",
  },
  "qcto sor template.docx": {
    title: "Statement of Results template",
    issuer: "QCTO",
    kind: "template",
    governs: "The Statement of Results the platform produces.",
  },
  "qcto_the road to success.pdf": {
    title: "The Road to Success: a guide to accreditation",
    issuer: "QCTO",
    kind: "guideline",
    governs: "The accreditation journey from choosing a qualification to delivering it.",
  },
  "qcto_sworn_affidavit_workplace_exposure_sdps.pdf": {
    title: "Sworn affidavit: workplace exposure for learners",
    issuer: "QCTO",
    kind: "form",
    reference: "Version 1, 07/02/2020",
    governs: "The provider's undertaking of workplace exposure; the workplace agreements and logbooks.",
  },
  "quality assurance policy_04 march 2022.pdf": {
    title: "Quality Assurance Policy (Monitoring and Evaluation)",
    issuer: "QCTO",
    kind: "policy",
    reference: "10/2/P, version 1.0",
    issuedOn: "2022-03-04",
    governs: "Monitoring visits and the quality records a provider keeps.",
  },
  "rpl policy_rev aug 2022.pdf": {
    title: "Recognition of Prior Learning (RPL) Policy",
    issuer: "QCTO",
    kind: "policy",
    issuedOn: "2022-08-04",
    governs: "Recognition of prior learning on the recognition screens.",
  },
  "revisedpolicyone-assessment.pdf": {
    title: "General principles and minimum requirements on e-assessment",
    issuer: "QCTO",
    kind: "policy",
    reference: "E-EISA 001/16",
    issuedOn: "2016-11-09",
    governs: "Online assessment: identity, invigilation and the security of a sitting.",
  },
  "statssa_areacodes.xls": {
    title: "STATSSA area codes",
    issuer: "Statistics South Africa",
    kind: "reference",
    governs: "The STATSSA area code on each learner's LEISA row.",
  },
  "qcto submissions and deadlines - at a glance.docx": {
    title: "QCTO submissions and deadlines: at a glance",
    issuer: "Platform summary",
    kind: "summary",
    issuedOn: "2026-12-08",
    governs: "A summary of what is sent to the QCTO, when and in what form, drawn from the documents in this library.",
  },
};

/** The catalogue entry for a file name, matched without regard to case. */
export function catalogueEntry(filename: string): CatalogueEntry | null {
  return CATALOGUE[filename.trim().toLowerCase()] ?? null;
}

export function isNotADocument(filename: string): boolean {
  return NOT_A_DOCUMENT.includes(filename.trim().toLowerCase());
}

/**
 * A title from a file name, for a file the catalogue does not know:
 * "QCTO_Circular 3 of 2027.pdf" becomes "QCTO Circular 3 of 2027".
 */
export function titleFromFilename(filename: string): string {
  return filename
    .replace(/\.[A-Za-z0-9]{2,5}$/, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Whether a browser can show the file itself, so it opens in a tab rather
 * than downloading (Roland, 8 December: "if I just quickly want to view
 * something and don't want to have to download it first"). PDFs and pictures.
 * Not SVG, which can carry script.
 */
export function viewableInBrowser(mimeType: string): boolean {
  return ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"].includes(mimeType);
}

/** The content type for a file name, for files loaded from a folder. */
export function mimeTypeFor(filename: string): string {
  const extension = filename.toLowerCase().split(".").pop() ?? "";
  const types: Record<string, string> = {
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    xls: "application/vnd.ms-excel",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    doc: "application/msword",
    csv: "text/csv",
  };
  return types[extension] ?? "application/octet-stream";
}
