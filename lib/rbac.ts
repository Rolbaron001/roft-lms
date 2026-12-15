/**
 * Who may do what.
 *
 * Roles are named in the design document; permissions are named after the
 * action they allow. Code asks `can(session, "course:publish")` rather than
 * `session.roles.includes("instructor")`, so that changing which roles may
 * publish a course is a change to this file and nowhere else.
 *
 * Two rules are deliberately absent here because they are enforced in the
 * database instead: a moderator may not moderate their own decision, and no
 * role may amend the audit log. Permissions describe intent; the database
 * enforces the rules that must hold even if this file is wrong.
 */

import type { userRole } from "@/db/schema";

export type Role = (typeof userRole.enumValues)[number];

export const PERMISSIONS = [
  // Platform, across all tenants. Reserved for ROFT.
  "platform:manage_tenants",
  "platform:view_health",

  // This tenant's own configuration.
  "tenant:manage_settings",
  "tenant:manage_branding",

  // People.
  "user:read",
  "user:invite",
  "user:manage_roles",
  "user:anonymise",

  // Content.
  "course:read",
  "course:author",
  "course:publish",
  "qualification:manage",
  "competency:manage",

  // Enrolment.
  "enrolment:read_all",
  "enrolment:read_team",
  "enrolment:read_own",
  "enrolment:manage",

  // A cohort's evidentiary checklist (D130): managed by the provider, and
  // contributed to by the outside party the link was sent to.
  "checklist:manage",
  "checklist:contribute",

  // Delivery: the dated occasions a cohort meets, and who was there.
  //
  // Scheduling and taking a register are separated because they are done by
  // different people at different times. A coordinator lays out the term; the
  // facilitator standing in front of the cohort marks who came. Giving the
  // facilitator the power to reschedule as a side effect of marking a register
  // would be a permission granted by accident.
  "session:manage",
  "attendance:record",

  // Assessment.
  "assessment:author",
  "assessment:take",
  "assessment:assess",
  "assessment:moderate",
  "evidence:read_all",
  "evidence:read_own",
  "evidence:submit",

  // Work Integrated Learning.
  //
  // A work experience module is signed off by the learner's Workplace
  // Coach — somebody employed by the host employer, not by the provider — and
  // the curriculum requires it: "the supervisor must provide coaching and must
  // sign the logbook". Without a role for that person the sign-off has to be
  // faked by a member of staff, which is the one thing an external verifier
  // checks.
  "workplace:manage",
  "workplace:log",
  "workplace:sign",

  // The procedures that run when something has gone wrong.
  //
  // Lodging is separated from managing because a learner lodges their own
  // appeal and must not be able to see anybody else's, let alone acknowledge
  // or resolve one. Rolling them together would make every learner a
  // coordinator on the strength of being allowed to complain.
  "appeal:lodge",
  "appeal:manage",

  // Learner support, split in two on purpose.
  //
  // `support:act` is for the people who have to do the accommodating: the
  // facilitator who allows the breaks, the assessor who extends the time. They
  // get what to do. `support:read` additionally gets the health, disability or
  // financial circumstance behind it, and is deliberately narrow, because the
  // procedure requires the coordinator to inform a facilitator of the learner's
  // requirements and does not require telling them why.
  //
  // Rolling these together would make a diagnosis visible to everybody rostered
  // onto a cohort, which is a POPIA breach performed by an org chart.
  "support:act",
  "support:read",
  "support:manage",

  // Discipline and grievances.
  //
  // A learner lodges their own grievance and must not see anybody else's, so
  // lodging is separated from managing exactly as it is for appeals. Nobody
  // holds `conduct:manage` by virtue of teaching: a facilitator raises a
  // matter with a coordinator, and a facilitator who could issue a final
  // written warning to somebody who annoyed them this morning is a provider
  // with a dispute it will lose.
  "conduct:manage",
  "grievance:lodge",
  "grievance:manage",

  // Recognition of prior learning and credit transfer.
  //
  // Separate from assessing, because the judgement on an RPL module is made by
  // an assessor under `assessment:assess` and moderated under
  // `assessment:moderate` exactly as any other, while opening an application,
  // giving the advisory session and approving a credit transfer are
  // coordination. Rolling them together would let whoever gave the advice sign
  // off the mapping that follows from it.
  "recognition:manage",

  // The document library and the disposal register.
  //
  // Reading the library is not the same as reading every document in it: a
  // document marked visible to everybody is readable by anybody signed in
  // without this permission at all, and `records:read` is what opens the rest.
  // A code of conduct is meant to be read by learners; a facilitator's
  // contract is in the same library and is not.
  "records:read",
  "records:manage",

  // The regulator library (job sheet D119, 8 December 2026): the QCTO's own
  // policies, guidelines, templates and circulars, which the platform is built
  // to follow. One copy for the whole platform, loaded by the platform owner,
  // read by every provider's staff. Not learners, not guests, and not the
  // employer's people (workplace coach, line manager), who are not the
  // provider's staff. Uploading is `platform:manage_tenants`.
  "regulator:read",

  // Model assistance.
  //
  // Held by every member of the provider's own staff, not by administrators
  // alone. The extension is a tool somebody uses while doing their own work,
  // and a platform where only the administrator may switch it on is a platform
  // where only the administrator has it.
  //
  // Not the learner, whose work is the thing being assessed. Not the workplace
  // coach, who is the employer's employee rather than the provider's. Not the
  // external verifier, who is an auditor and reads rather than produces. And
  // not the platform owner, who holds no permission over a tenant's content at
  // all.
  "extension:use",

  // Certification.
  "certificate:issue",
  "certificate:read_all",
  "certificate:read_own",

  // Oversight.
  "report:tenant",
  "report:team",
  "report:own",
  "report:statutory",
  "audit:read",
  "verification:external_audit",

  // Quality assurance (job sheet D51). Placing a compliance hold stops results
  // being recorded or issued for a qualification or cohort, so it is a
  // permission of its own rather than part of reading the audit trail.
  "quality:hold",

  // A Guest's preview of the qualifications opened to guests (D51): the
  // learner's view, with nothing saved and no learner's data in it.
  "guest:preview",

  // Creating learners, and only learners, as a skills development facilitator
  // does when enrolling an employer's staff from a spreadsheet (Heidi's role
  // specifications, job sheet D52 (6), 18 November 2026). Narrower than
  // user:invite with user:manage_roles, which can create any role.
  "learner:create",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Every learner-facing permission that any signed-in person holds, because
 * every role belongs to someone who may also be assigned training.
 */
const SELF_SERVICE: Permission[] = [
  "course:read",
  "appeal:lodge",
  "grievance:lodge",
  "assessment:take",
  "workplace:log",
  "enrolment:read_own",
  "evidence:read_own",
  "evidence:submit",
  "certificate:read_own",
  "report:own",
];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  /**
   * ROFT. Manages tenants and sees platform health, but deliberately holds no
   * permission over a tenant's content or learner data. Section 3 of the
   * design document is explicit that the Platform Owner does not get to read
   * a client's records simply by virtue of hosting them.
   */
  platform_owner: ["platform:manage_tenants", "platform:view_health", "regulator:read"],

  tenant_admin: [
    "regulator:read",
    "extension:use",
    "checklist:manage",
    "appeal:manage",
    "records:read",
    "records:manage",
    "recognition:manage",
    "conduct:manage",
    "grievance:manage",
    "support:act",
    "support:read",
    "support:manage",
    "tenant:manage_settings",
    "tenant:manage_branding",
    "user:read",
    "user:invite",
    "user:manage_roles",
    "user:anonymise",
    "course:read",
    "course:author",
    "course:publish",
    "qualification:manage",
    "competency:manage",
    "enrolment:read_all",
    "enrolment:manage",
    "session:manage",
    "attendance:record",
    "assessment:author",
    "evidence:read_all",
    "certificate:issue",
    "certificate:read_all",
    "report:tenant",
    "report:statutory",
    "audit:read",
    "workplace:manage",
    ...SELF_SERVICE,
  ],

  /**
   * "Administrator View" (Roland, 10 October 2026): every screen an
   * administrator can open, and no change to anything. The permissions are
   * the administrator's so that every page opens; what stops a change is not
   * this list but the database, which refuses every write the person's
   * requests attempt (lib/view-only.ts, db/client.ts). The role is a lock on
   * the whole person: held alongside any other role, it still makes them
   * read-only. Not `extension:use`, which would store their credential.
   */
  tenant_viewer: [],

  /**
   * The learner's supervisor at the host employer. Deliberately the narrowest
   * role on the platform: they sign work experience logbooks for the learners
   * they have an agreement with, and can do nothing else. They are not the
   * provider's staff, and giving them a view of other learners would put one
   * employer's people in front of another's.
   *
   * Which learners they can see is decided by the workplace agreement, not by
   * this list — a permission cannot express "only mine".
   */
  workplace_coach: ["workplace:sign"],

  instructor: [
    "regulator:read",
    "extension:use",
    "appeal:manage",
    "records:read",
    "recognition:manage",
    "conduct:manage",
    "grievance:manage",
    "support:act",
    "support:read",
    "support:manage",
    "user:read",
    "course:read",
    "course:author",
    "course:publish",
    "competency:manage",
    "enrolment:read_all",
    "enrolment:manage",
    "session:manage",
    "attendance:record",
    "assessment:author",
    "report:tenant",
    ...SELF_SERVICE,
  ],

  /**
   * Marks evidence and records a competent / not-yet-competent judgement.
   * Reads evidence in order to do so; cannot author the assessment they mark,
   * and cannot issue the certificate that follows from it.
   */
  assessor: [
    "regulator:read",
    "extension:use",
    "support:act",
    "user:read",
    "course:read",
    "enrolment:read_all",
    "assessment:assess",
    "evidence:read_all",
    "report:team",
    ...SELF_SERVICE,
  ],

  /**
   * Independently reviews an assessor's decisions. Holds no authoring or
   * assessing permission at all: the separation is the point of the role.
   */
  moderator: [
    "regulator:read",
    "extension:use",
    "appeal:manage",
    "support:act",
    "user:read",
    "course:read",
    "enrolment:read_all",
    "assessment:moderate",
    "evidence:read_all",
    "audit:read",
    "report:tenant",
    ...SELF_SERVICE,
  ],

  line_manager: [
    "enrolment:read_team",
    "report:team",
    "course:read",
    ...SELF_SERVICE,
  ],

  learner: [...SELF_SERVICE],

  /**
   * Drives Workplace Skills Plan and Annual Training Report returns. Needs
   * workforce-wide training data and the statutory reports, but no authority
   * over content or assessment outcomes.
   */
  skills_development_facilitator: [
    "regulator:read",
    "extension:use",
    "checklist:manage",
    "support:act",
    "user:read",
    "course:read",
    "enrolment:read_all",
    "enrolment:manage",
    "session:manage",
    "attendance:record",
    "report:tenant",
    "report:statutory",
    "certificate:read_all",
    "learner:create",
    ...SELF_SERVICE,
  ],

  /**
   * A SETA, AQP or QCTO auditor. Read-only by construction: this role holds
   * no permission whose name implies a write.
   */
  external_verifier: [
    "regulator:read",
    "records:read",
    "course:read",
    "enrolment:read_all",
    "evidence:read_all",
    "certificate:read_all",
    "audit:read",
    "report:tenant",
    "verification:external_audit",
  ],

  /**
   * Heidi, 13 November 2026 (D51): "the custodian of institutional and
   * regulatory compliance". Reads every course, portfolio, assessment
   * instrument, moderation record and the audit trail; checks staff
   * credentials; places compliance holds. Writes nothing else. Not
   * `support:read`, the special personal information behind an
   * accommodation, which an audit does not need.
   */
  quality_assurer: [
    "regulator:read",
    "records:read",
    "course:read",
    "user:read",
    "enrolment:read_all",
    "evidence:read_all",
    "certificate:read_all",
    "audit:read",
    "report:tenant",
    "verification:external_audit",
    "quality:hold",
    ...SELF_SERVICE,
  ],

  /**
   * Heidi, 13 November 2026 (D51): "the architect of the learning
   * experience". Builds qualifications, courses, material and assessments,
   * and previews them as a learner. Holds nothing that opens a learner's
   * record or grades: no enrolment, people or evidence permission.
   */
  instructional_designer: [
    "regulator:read",
    "extension:use",
    "course:read",
    "course:author",
    "course:publish",
    "competency:manage",
    "assessment:author",
    "qualification:manage",
    ...SELF_SERVICE,
  ],

  /**
   * Heidi, 13 November 2026 (D51): a QCTO or QP verifier with temporary,
   * view-only access. Previews the qualifications opened to guests and
   * nothing else: no learner's data, grades, discussions or dashboards, and
   * none of the learner's own permissions, since a guest is not enrolled.
   * Their access ends on the date the administrator sets (users.accessEndsAt).
   * `course:read` reads course content (material, the theory guide) for the
   * preview; it opens no learner's record, and the menu leaves out the pages
   * it would otherwise offer (navigation.ts, `notWith`).
   */
  guest: ["guest:preview", "course:read", "report:own"],

  /**
   * The outside party who provides a cohort's evidentiary documents (D130).
   * The narrowest role there is: their own checklist and nothing else. Which
   * checklist is decided by the checklist itself (cohortChecklists.contactUserId),
   * and every page but /checklist and their own password is closed to them in
   * requireSession (lib/request.ts).
   */
  cohort_contact: ["checklist:contribute"],
};

/**
 * The administrator's, less three. `extension:use` would store the person's
 * credential. `support:read` opens the health, disability or financial
 * circumstance behind a learner's accommodation, special personal information
 * under POPIA that nobody needs in order to see the platform working; the
 * accommodation itself stays visible through `support:act`. `conduct:manage`
 * marks who runs a disciplinary matter, and who is told of one.
 */
ROLE_PERMISSIONS.tenant_viewer = ROLE_PERMISSIONS.tenant_admin.filter(
  (permission) => !["extension:use", "support:read", "conduct:manage"].includes(permission),
);

/** The roles that make a person read-only everywhere, whatever else they hold. */
export const VIEW_ONLY_ROLES: Role[] = ["tenant_viewer"];

/** Whether this person may look at everything and change nothing. */
export function isViewOnly(subject: PermissionSubject): boolean {
  return subject.roles.some((role) => VIEW_ONLY_ROLES.includes(role));
}

export type PermissionSubject = {
  roles: Role[];
};

/** True when any of the subject's roles grants the permission. */
export function can(subject: PermissionSubject, permission: Permission): boolean {
  return subject.roles.some((role) =>
    ROLE_PERMISSIONS[role]?.includes(permission),
  );
}

export function canAny(
  subject: PermissionSubject,
  permissions: Permission[],
): boolean {
  return permissions.some((permission) => can(subject, permission));
}

export function canAll(
  subject: PermissionSubject,
  permissions: Permission[],
): boolean {
  return permissions.every((permission) => can(subject, permission));
}

/** Every permission the subject holds, deduplicated. */
export function permissionsFor(subject: PermissionSubject): Permission[] {
  const granted = new Set<Permission>();
  for (const role of subject.roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) {
      granted.add(permission);
    }
  }
  return [...granted];
}

/** Thrown when an action is attempted without the permission it requires. */
export class PermissionDeniedError extends Error {
  constructor(public readonly permission: Permission) {
    super(`Permission denied: ${permission}`);
    this.name = "PermissionDeniedError";
  }
}

/**
 * A change refused by the database because the person holds "Administrator
 * View" (db/client.ts). A kind of permission refusal, so every action that
 * already answers "Your role does not allow that" says so here too.
 */
export class ViewOnlyError extends PermissionDeniedError {
  constructor() {
    super("tenant:manage_settings");
    this.message = "Administrator View can see this but not change it.";
    this.name = "ViewOnlyError";
  }
}

export function assertCan(
  subject: PermissionSubject,
  permission: Permission,
): void {
  if (!can(subject, permission)) {
    throw new PermissionDeniedError(permission);
  }
}
