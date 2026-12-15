import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Deployment mode per Section 5 of the design document. The same containers run
 * in all three; this column records which one a tenant is contracted for.
 */
export const deploymentMode = pgEnum("deployment_mode", [
  "shared_cloud",
  "dedicated_cloud",
  "on_premise",
]);

/**
 * How a live class is held (Roland, 29 October 2026): in the LMS's own
 * classroom, or at an outside meeting. The values are lib/classroom-rules.ts's
 * LIVE_CLASS_METHODS, which screens and rules read without the database.
 */
export const liveClassMethod = pgEnum("live_class_method", [
  "lms_classroom",
  "google_meet",
  "microsoft_teams",
  "meeting_link",
]);

export const tenantStatus = pgEnum("tenant_status", [
  "provisioning",
  "active",
  "suspended",
  "closed",
]);

/**
 * The seven roles from Section 3 of the design document, plus two the
 * occupational qualification workflow needs: Skills Development Facilitator
 * (drives WSP/ATR reporting) and External Verifier (read-only audit access for
 * a SETA, an Assessment Quality Partner or the QCTO). These two are titles
 * this platform uses to model the workflow, not role names any authority
 * prescribes. A user may hold several.
 */
export const userRole = pgEnum("user_role", [
  "platform_owner",
  "tenant_admin",
  "instructor",
  "assessor",
  "moderator",
  "line_manager",
  "learner",
  "skills_development_facilitator",
  "external_verifier",
  /**
   * The learner's supervisor at the host employer, who signs off work
   * experience. Employed by the employer rather than the provider, which is
   * why they hold almost no permissions and see only their own learners.
   */
  "workplace_coach",
  /**
   * "Administrator View": sees everything an administrator sees and changes
   * nothing. Roland, 10 October 2026, for somebody such as the hosting
   * contact who needs to see the platform working. Holding it makes every
   * request the person makes read-only in the database (lib/view-only.ts).
   */
  "tenant_viewer",
  /**
   * Heidi's role specifications, 13 November 2026 (job sheet D51). The
   * Quality Assurer audits everything read-only and may place compliance
   * holds; the Instructional Designer builds courses and sees no learner's
   * personal information or grades; the Guest (a QCTO or QP verifier) previews
   * the qualifications marked open to guests, sees no learner data, and loses
   * access on a date the administrator sets.
   */
  "quality_assurer",
  "instructional_designer",
  "guest",
  /**
   * Roland and Heidi, 15 December 2026 (job sheet D130): somebody outside the
   * provider, usually the employer's SDF or project manager, who provides a
   * cohort's evidentiary documents through a link. Sees that cohort's
   * checklist and nothing else; removed when the cohort is archived.
   */
  "cohort_contact",
]);

export const userStatus = pgEnum("user_status", [
  "invited",
  "active",
  "suspended",
  "anonymised",
]);

/**
 * A tenant: one client business or learning centre. Everything else in the
 * schema hangs off this, and every query is scoped to it by row-level security.
 */
export const organisations = pgTable(
  "organisations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    legalName: text("legal_name").notNull(),
    displayName: text("display_name").notNull(),
    deploymentMode: deploymentMode("deployment_mode")
      .notNull()
      .default("shared_cloud"),
    status: tenantStatus("status").notNull().default("provisioning"),

    // White-labelling. Injected as CSS custom properties at request time so a
    // tenant's own identity renders without a separate build or deployment.
    //
    // A logo arrives one of two ways and `logoUrl` is what gets rendered
    // either way: an address somewhere else on the web, or — the usual case —
    // a file uploaded here, in which case the storage key and type below are
    // set and `logoUrl` points at this platform's own serving route. Holding
    // both means a tenant can change their logo whenever their brand changes
    // without needing anywhere to host the image first.
    logoUrl: text("logo_url"),
    logoStorageKey: text("logo_storage_key"),
    logoMimeType: text("logo_mime_type"),
    /**
     * A graphic for the sign-in page, and a line under it.
     *
     * Optional, and absent by default: the page falls back to the tenant's name
     * on their own colour. A client with artwork worth showing gets a page that
     * looks like theirs; one without still gets something composed rather than
     * a bare form on white.
     */
    signInGraphicUrl: text("sign_in_graphic_url"),

    /**
     * A small illustration for empty screens, or null to use the
     * deployment's own.
     *
     * The illustration was a deployment-wide setting - one environment
     * variable, one picture for everybody on that server. That was right while
     * a deployment served one operator, and wrong as soon as it serves
     * several: one tenant having a mascot must not put that mascot in another
     * tenant's product.
     *
     * Roland asked for graphics to be settable as part of tenant branding on
     * 16 September. Null means "whatever this deployment is configured with",
     * so nothing changes for a tenant that never sets one.
     */
    illustrationUrl: text("illustration_url"),
    strapline: text("strapline"),

    primaryColour: text("primary_colour").notNull().default("#0D1E32"),
    accentColour: text("accent_colour").notNull().default("#B9975B"),
    /** The page behind the cards, or null for the platform's light grey (D42). */
    backgroundColour: text("background_colour"),
    /** The provider's typeface (lib/typefaces.ts), or null for the platform's own. */
    typeface: text("typeface"),
    customDomain: text("custom_domain"),

    /**
     * How this tenant names its material files.
     *
     * "CA 121151 SU1 WB1 AG.docx" tells the classifier the provider, the
     * qualification, the study unit, the artefact and that this one is the
     * memorandum. Curiosa files that way; another tenant drafting its own
     * material will not, and a pattern built into the code would be a pattern
     * they have to work around.
     *
     * Null means no convention: the reviewer fills the details in by hand,
     * which is slower but never blocked.
     */
    /**
     * How this provider wants the menu arranged, or null for the built-in one.
     *
     * Stored as headings and the pages under them, by href. Not as a copy of
     * the whole navigation: a provider who reorganised the bar in March must
     * still get a page added in July, and a stored copy would silently freeze
     * the menu at the day it was edited. So what is kept is the arrangement,
     * and anything the platform knows about that the arrangement does not
     * mention is appended rather than hidden.
     *
     * Per tenant rather than per person. A provider's staff talk to each other
     * about where things are, and a menu that differs per user makes "it is
     * under People" untrue for the person being helped.
     */
    navigation: jsonb("navigation").$type<
      { label: string | null; items: string[] }[]
    >(),

    /**
     * What this provider calls things, where it differs from the default.
     *
     * Only the words the platform owns, or that the sector uses without any
     * body owning them - see lib/terms.ts. A term a regulator defines is not
     * in the registry and cannot be stored here, because a provider who
     * renamed "qualification" would have broken their own QCTO submission
     * without the platform saying a word.
     *
     * Stored as overrides rather than a full vocabulary, so a term added to
     * the platform later reaches a provider who customised theirs in March
     * instead of arriving blank. Same reasoning as `navigation` above.
     */
    terminology: jsonb("terminology").$type<
      Record<string, { one: string; many: string }>
    >(),

    namingConvention: jsonb("naming_convention").$type<{
      pattern: string;
      artefactCodes: Record<string, string>;
      memorandumMarker: string;
    }>(),

    /**
     * The other spellings this provider's documents use for a module code.
     *
     * Roland, 21 September: "The codes differ in the documents. Not an
     * importer fault. But it would be good if the system could read
     * permutations of the codes ... This type of fault is going to be
     * continuous and will also affect Tenants who use different codes."
     *
     * One module is KM01 in the curriculum, KM-01 in the alignment table and
     * K1 in a workbook filename, written by different people at different
     * times, and none of the documents is wrong. Punctuation and case were
     * already crossed; a dropped leading zero or a shortened prefix was not,
     * and that failed all fifteen modules of 121151 at once.
     *
     * Canonical code to accepted spellings. Stored here rather than in a table
     * of its own for the same reason as `terminology` and `namingConvention`
     * above: it is a small per-tenant convention read whole, edited whole and
     * never queried across tenants, and a jsonb column inherits this row's
     * isolation instead of needing its own policy.
     *
     * Generated by lib/module-codes.ts and confirmed by a person - see the
     * module codes section in Settings. Ambiguous spellings are withheld with
     * a reason rather than dropped silently, because the first thing somebody
     * does with a missing row is add it back by hand.
     */
    moduleCodeAliases: jsonb("module_code_aliases").$type<
      Record<string, string[]>
    >(),

    /**
     * Which modules this tenant sees. An internal corporate client gets the
     * training modules only; an accredited Skills Development Provider also
     * gets the portfolio-of-evidence and statutory reporting modules.
     * Read through lib/features.ts rather than touched directly.
     */
    /**
     * The shape of this tenant's platform.
     *
     * Two choices and two switches, read through lib/features.ts. Loosely
     * typed on purpose: an absent key means "as it has always been", which is
     * what keeps every tenant created before this existed working unchanged.
     * See DEFAULT_STRUCTURE.
     */
    featureFlags: jsonb("feature_flags")
      .notNull()
      .$type<Record<string, string | boolean>>()
      .default({}),

    // Provider identity, used by the NLRD Provider Record export.
    accreditationNumber: text("accreditation_number"),
    wardCode: text("ward_code"),
    physicalAddress: jsonb("physical_address").$type<{
      line1?: string;
      line2?: string;
      city?: string;
      province?: string;
      postalCode?: string;
      country?: string;
    }>(),
    qualityAssurancePartner: text("quality_assurance_partner"),
    /**
     * The provider's telephone number, for the contact line of the QCTO's
     * skills programme form (D125; Roland, 11 December 2026: if the platform
     * will need it later, hold it).
     */
    telephone: text("telephone"),

    /**
     * The provider's own clock, as an IANA zone name.
     *
     * A timetable says "09:00" and means 09:00 where the provider is. Turning
     * that into an instant needs a zone, and the server's is not it. Stored as
     * a zone rather than an offset from UTC so that a tenant in a country that
     * observes daylight saving is not an hour out for half the year.
     */
    timezone: text("timezone").notNull().default("Africa/Johannesburg"),

    /**
     * How dates are written (lib/date-format.ts): "long" (8 October 2026),
     * "numeric" (08/10/2026), "iso" (2026-10-08), or "device", each reader's
     * own regional setting. Roland, 8 October 2026.
     */
    dateStyle: text("date_style").notNull().default("long"),

    /**
     * The provider's own target for the LEISA, in hours after the induction,
     * shown beside the regulator's limit (job sheet D19: Curiosa send it
     * within 48 hours although the rule allows longer). None by default.
     */
    leisaTargetHours: integer("leisa_target_hours"),

    /**
     * How this provider usually holds a live class (job sheet D41; Roland, 29
     * October 2026): the LMS classroom, Google Meet, Microsoft Teams or another
     * meeting link. Every online session is held this way unless it has a way
     * of its own. A meeting link until the provider chooses, which is how
     * sessions were held before the classroom existed.
     *
     * Replaced `classroom_enabled` on 29 October 2026. No provider on either
     * server had switched the classroom on, so nothing was carried across.
     */
    liveClassMethod: liveClassMethod("live_class_method").notNull().default("meeting_link"),
    /**
     * How many classes this provider may hold in the LMS classroom at once,
     * set by the platform operator. The classroom's capacity is shared by
     * every provider on the deployment, so one provider's busy evening must
     * not leave another without room. Null: no allowance of its own, only the
     * deployment's limit (CLASSROOM_CAPACITY). Nought: the classroom is not
     * offered to this provider.
     */
    classroomAllowance: integer("classroom_allowance"),
    /** Cameras in the class (the design's Option 1); off is audio only (Option 2). */
    classroomCameras: boolean("classroom_cameras").notNull().default(true),
    /** The share of the class a learner must attend to be counted present. */
    classroomPresentPercent: integer("classroom_present_percent").notNull().default(75),
    /**
     * Classes transcribed for their notes (phase B). Off until the provider
     * switches it on, because it needs a notice in their learner agreement
     * first: voices are captured, transcribed on the media server, and
     * deleted once the notes are published.
     */
    classroomTranscribe: boolean("classroom_transcribe").notNull().default(false),
    /**
     * The attendance a learner must reach over the whole programme, as a
     * percentage (Heidi, 23 October 2026: 90% at Curiosa), or none. Learners
     * below it are flagged on the cohort's attendance.
     */
    attendanceTargetPercent: integer("attendance_target_percent"),

    /**
     * Facilitator and assessor as one role, "Facilitator / Assessor" (Heidi,
     * 13 November 2026). Underneath they stay two roles, since a provider may
     * keep a facilitator who does not assess; with this on, holding either is
     * holding both, and the screens show one (lib/roles.ts).
     */
    combinedFacilitatorAssessor: boolean("combined_facilitator_assessor").notNull().default(false),

    /**
     * The language this provider's people read the platform in unless they
     * choose their own (job sheet D9). A code from lib/i18n/locales.ts.
     */
    defaultLocale: text("default_locale").notNull().default("en"),

    /**
     * Whose public holidays the provider's working-day deadlines observe.
     *
     * A statutory clock counted in working days has to skip public holidays,
     * and which days those are is a fact about the country rather than about
     * the platform. South Africa is the default because that is where the
     * first tenants are; it is a column rather than a constant so a provider
     * elsewhere is not silently given the wrong calendar.
     *
     * See lib/public-holidays.ts for the calendars the platform can compute.
     */
    holidayCalendar: text("holiday_calendar").notNull().default("ZA"),

    /**
     * Whether this provider's learners may work offline.
     *
     * Off, and off is the whole point. Roland set the constraint on
     * 10 September: "the platform works as it is and must not change. Offline
     * is additional functionality for tenants that need it - off by default,
     * invisible to every tenant that does not turn it on, and adding nothing
     * to the path an online learner already takes."
     *
     * So this flag gates everything: the service worker is not registered, no
     * manifest is served, nothing is cached and nothing is queued for a tenant
     * that has not asked for it.
     */
    offlineEnabled: boolean("offline_enabled").notNull().default(false),

    /**
     * Statutory retention window. Personal identifiers may be anonymised on
     * request once this has elapsed; achievement records are kept permanently.
     */
    dataRetentionYears: integer("data_retention_years").notNull().default(5),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("organisations_slug_idx").on(t.slug),
    uniqueIndex("organisations_custom_domain_idx").on(t.customDomain),
  ],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),

    email: text("email").notNull(),
    passwordHash: text("password_hash"),

    /**
     * Set whenever somebody other than the account holder chose the password:
     * an invitation, an administrator's reset, a reset from the server.
     *
     * Until there is a mail server, a new password has to be read out or
     * messaged, which means it is known to at least two people from the moment
     * it exists. Forcing a change at the next sign-in is what keeps that
     * window to a single use rather than for as long as the account lives.
     */
    mustChangePassword: boolean("must_change_password").notNull().default(false),

    /**
     * The programme studio, for this person (Roland, 15 December 2026: "this
     * app will only be available for her use, it mustn't be visible to other
     * users of the LMS"). A grant to one person, not a role: a role would
     * show it to every instructional designer at every provider. Off for
     * everyone, and set only from the server (scripts/studio-access.mts), so
     * nobody can switch it on from inside the platform.
     */
    programmeStudio: boolean("programme_studio").notNull().default(false),

    /**
     * When this person's access ends, or null for no end (Heidi, 13 November
     * 2026: a Guest's access "expires automatically after a set timeframe
     * configured by the administrator"). From then they cannot sign in, and a
     * session already open stops working. Any person may be given one.
     */
    accessEndsAt: timestamp("access_ends_at", { withTimezone: true }),

    /**
     * The address this person holds *on the platform*, distinct from `email`.
     *
     * `email` is who they are when signing in, and is often their own work
     * address. This is the mailbox learners and assessors write to and from —
     * n.mahlangu@lms.roftbusiness.org — so the conversation lands inside the
     * learner's record rather than in somebody's private inbox, where it is
     * outside the audit log, outside the backup, and lost when they leave.
     *
     * Null for anyone who has no need of one.
     */
    mailboxAddress: text("mailbox_address"),

    /** The language this person chose (job sheet D9); null follows the provider's. */
    locale: text("locale"),

    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    status: userStatus("status").notNull().default("invited"),

    // Workforce placement, used for reporting by team, site and role.
    jobTitle: text("job_title"),
    team: text("team"),
    site: text("site"),
    lineManagerId: uuid("line_manager_id"),

    /**
     * OFO code (Organising Framework for Occupations). Required for WSP/ATR
     * returns and for benchmarking a role against an occupational standard.
     */
    ofoCode: text("ofo_code"),

    /**
     * Demographic fields required by the NLRD Person Record. Held separately
     * from achievement data so they can be anonymised under POPIA without
     * destroying the academic record.
     */
    nationalId: text("national_id"),
    dateOfBirth: timestamp("date_of_birth", { withTimezone: false }),
    gender: text("gender"),
    equityCode: text("equity_code"),
    disabilityCode: text("disability_code"),
    nationality: text("nationality"),

    // POPIA consent, captured at onboarding.
    consentGivenAt: timestamp("consent_given_at", { withTimezone: true }),
    consentVersion: text("consent_version"),

    /**
     * Step-by-step guidance shown: the next step with the mascot, and the help
     * on hover (Roland, 2 December 2026, job sheet D77). On unless the person
     * turns it off in their own settings.
     */
    guidance: boolean("guidance").notNull().default(true),

    /**
     * The person's own signature, for documents they sign on the platform
     * (D109, 9 December 2026). Heidi asked for one made only for the LMS, so
     * it can be told apart from her ordinary signature. Used only when this
     * person signs; each use is recorded in the audit trail. Replacing it
     * stores a new image and leaves the old one, which documents already
     * signed still show.
     */
    signatureStorageKey: text("signature_storage_key"),
    signatureMimeType: text("signature_mime_type"),
    /** Printed under the signature: "Academic Manager", "Principal". */
    signatureDesignation: text("signature_designation"),
    signatureUploadedAt: timestamp("signature_uploaded_at", { withTimezone: true }),

    anonymisedAt: timestamp("anonymised_at", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Email is unique within a tenant, not across the platform: the same person
    // may legitimately hold accounts at two client businesses.
    uniqueIndex("users_org_email_idx").on(t.organisationId, t.email),
    // Unique across the whole platform, not per tenant: a mailbox address is
    // a real destination on the internet, and two tenants cannot both own one.
    uniqueIndex("users_mailbox_address_idx").on(t.mailboxAddress),
    index("users_org_idx").on(t.organisationId),
    index("users_line_manager_idx").on(t.lineManagerId),
  ],
);

/**
 * A link that lets a person set their own password, sent in a cohort's
 * welcome (job sheet D91, Roland, 3 December 2026). Replaces handing the
 * administrator a list of passwords to remember and pass on: no password is
 * kept or shown anywhere. Only the token's hash is stored; the link works
 * once, for seven days, and a newer one replaces it.
 */
export const passwordSetTokens = pgTable(
  "password_set_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    /** The cohort whose welcome sent it, when it came from one. */
    cohortId: uuid("cohort_id"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("password_set_tokens_hash_idx").on(t.tokenHash),
    index("password_set_tokens_user_idx").on(t.organisationId, t.userId),
  ],
);

export const userRoles = pgTable(
  "user_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: userRole("role").notNull(),

    /**
     * Registration number with the relevant body, for an assessor or moderator
     * whose standing has to be verifiable at audit. The NLRD Achievement Record
     * export validates that this is present and current.
     */
    registrationNumber: text("registration_number"),
    registrationExpiresAt: timestamp("registration_expires_at", {
      withTimezone: true,
    }),

    grantedAt: timestamp("granted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("user_roles_unique_idx").on(t.userId, t.role),
    index("user_roles_org_idx").on(t.organisationId),
  ],
);

/**
 * Login sessions.
 *
 * Held in the database rather than in a self-contained signed token, because a
 * token cannot be withdrawn. Suspending an assessor has to end their access
 * immediately, not whenever their token happens to lapse, and an accreditation
 * reviewer is entitled to ask which sessions were live at a given moment.
 *
 * The cookie carries a random token; only its SHA-256 hash is stored here, so
 * a copy of this table does not hand anyone a working session.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    tokenHash: text("token_hash").notNull(),

    /** Hard ceiling. The session ends here however active the user has been. */
    absoluteExpiresAt: timestamp("absolute_expires_at", {
      withTimezone: true,
    }).notNull(),
    /** Rolling window, extended on use. Ends an abandoned session sooner. */
    idleExpiresAt: timestamp("idle_expires_at", {
      withTimezone: true,
    }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdIp: text("created_ip"),
    userAgent: text("user_agent"),

    /**
     * When the AI extension was switched on in this sitting, or null for off.
     *
     * On the session rather than the person, which is the whole point. Signing
     * in never carries a switch forward: a person who used it yesterday starts
     * today with it off, turns it on for the job that needs it, and turns it
     * off again. Signing out switches it off explicitly before the session is
     * revoked, so one left on by accident cannot outlive the sitting.
     *
     * A timestamp rather than a flag because when it went on is worth knowing
     * afterwards, and because null is an unambiguous off.
     */
    aiOnSince: timestamp("ai_on_since", { withTimezone: true }),

    /**
     * The one role the person chose to work in, from the badges on their home
     * page (Heidi, 30 October 2026), or null for all their roles. On the
     * session for the same reason as the extension switch: signing in again
     * starts with every role, whatever was chosen last time.
     */
    actingRole: userRole("acting_role"),

    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),
  },
  (t) => [
    uniqueIndex("sessions_token_hash_idx").on(t.tokenHash),
    index("sessions_user_idx").on(t.userId),
    index("sessions_org_idx").on(t.organisationId),
  ],
);

/**
 * Signing in with an organisation's Google or Microsoft account, per provider.
 * Job sheet D7, 27 September 2026.
 *
 * Each provider registers the platform with its own Google or Microsoft
 * account and enters the result here, so the consent screen carries the
 * provider's name and the platform holds nothing of anyone else's. The secret
 * is sealed as the AI tokens are. Passwords keep working beside it.
 */
export const signInProviders = pgTable(
  "sign_in_providers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    /** "google" or "microsoft". */
    kind: text("kind").notNull(),
    clientId: text("client_id").notNull(),
    clientSecretSealed: text("client_secret_sealed").notNull(),
    secretHint: text("secret_hint").notNull(),
    /**
     * Microsoft only, and required there: the organisation's directory
     * (tenant) id. Microsoft does not say whether an address was verified, so
     * an address is trusted only from the directory of the organisation that
     * controls it.
     */
    directoryId: text("directory_id"),
    /** Addresses allowed to sign in this way, by domain: "curiosa.academy". Empty allows any. */
    allowedDomains: text("allowed_domains").array().notNull().default(sql`'{}'::text[]`),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sign_in_providers_kind_idx").on(t.organisationId, t.kind)],
);

/**
 * A person's account with Google or Microsoft, pinned to their account here
 * the first time they sign in with it.
 *
 * Matched by email that first time, and by the provider's own identifier ever
 * after, so a person who changes the address on their Google account is still
 * themselves, and somebody who later takes over an old address is not.
 */
export const externalIdentities = pgTable(
  "external_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    /** The provider's `sub`, which never changes for the account. */
    subject: text("subject").notNull(),
    emailAtLink: text("email_at_link").notNull(),
    linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("external_identities_subject_idx").on(t.organisationId, t.provider, t.subject),
    uniqueIndex("external_identities_user_idx").on(t.organisationId, t.userId, t.provider),
  ],
);

/**
 * Failed sign-in attempts, used to slow down password guessing. Recorded per
 * tenant and per email address, including addresses that do not exist, so a
 * response time cannot be used to discover who holds an account.
 */
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    succeeded: boolean("succeeded").notNull(),
    ipAddress: text("ip_address"),
    attemptedAt: timestamp("attempted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("login_attempts_lookup_idx").on(
      t.organisationId,
      t.email,
      t.attemptedAt,
    ),
  ],
);

export const notificationChannel = pgEnum("notification_channel", [
  "in_app",
  "email",
]);

export const notificationStatus = pgEnum("notification_status", [
  "pending",
  "sent",
  "failed",
  "suppressed",
]);

/**
 * Notifications, held as an outbox rather than sent as they arise.
 *
 * Writing the message down first and delivering it separately means a failure
 * to send never loses the message, and a mail server that does not exist yet
 * is not a reason to skip recording that somebody should have been told. When
 * SMTP is configured, everything queued in the meantime goes out.
 *
 * In-app notifications are the same rows with a different channel: an assessor
 * who signs in and sees three submissions waiting has been notified perfectly
 * well without an email.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    channel: notificationChannel("channel").notNull().default("in_app"),
    status: notificationStatus("status").notNull().default("pending"),

    /** Dot-namespaced: "enrolment.overdue", "moderation.waiting". */
    kind: text("kind").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    /** Where the notification points, so it is actionable rather than noise. */
    linkPath: text("link_path"),

    entityType: text("entity_type"),
    entityId: uuid("entity_id"),

    /**
     * Stops the same message being raised twice.
     *
     * A nightly job that scans for overdue training would otherwise send the
     * same reminder every night until the training is done, which teaches
     * people to ignore it. The key carries a period, so a reminder repeats on
     * a chosen cadence rather than daily or never.
     */
    dedupeKey: text("dedupe_key").notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_idx").on(
      t.userId,
      t.channel,
      t.dedupeKey,
    ),
    index("notifications_inbox_idx").on(t.userId, t.readAt, t.createdAt),
    index("notifications_outbox_idx").on(t.channel, t.status, t.createdAt),
    index("notifications_org_idx").on(t.organisationId),
  ],
);

/**
 * Append-only. Nothing in the application updates or deletes from this table,
 * and a database trigger enforces that, because an audit trail an administrator
 * can quietly edit is not an audit trail.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id").notNull(),
    actorId: uuid("actor_id"),
    actorRole: userRole("actor_role"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("audit_log_org_time_idx").on(t.organisationId, t.occurredAt),
    index("audit_log_entity_idx").on(t.entityType, t.entityId),
  ],
);

/**
 * Competency frameworks, per Section 4.6. A course that is not tagged to a
 * competency cannot be reported on as capability coverage, which is the whole
 * point of the platform, so tagging happens at authoring time.
 */
export const competencyFrameworks = pgTable(
  "competency_frameworks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    version: text("version").notNull().default("1.0"),
    /** Where this came from: ROFT advisory work, the client's own model, or an
     * external standard such as ESCO, O*NET or OFO. */
    source: text("source"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("competency_frameworks_org_idx").on(t.organisationId)],
);

export const competencies = pgTable(
  "competencies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    frameworkId: uuid("framework_id")
      .notNull()
      .references(() => competencyFrameworks.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /** Named proficiency levels, ordered lowest to highest. */
    proficiencyLevels: jsonb("proficiency_levels")
      .notNull()
      .$type<string[]>()
      .default([]),
    externalReference: text("external_reference"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("competencies_framework_code_idx").on(t.frameworkId, t.code),
    index("competencies_org_idx").on(t.organisationId),
  ],
);

/**
 * Mail held by the platform.
 *
 * The point of holding it here rather than in somebody's Outlook is that an
 * exchange about an assessment is part of the record. A learner who says they
 * sent their evidence, an assessor who says they asked twice for it — both are
 * answerable from the same place as the assessment itself, inside the audit
 * log and inside the backup.
 *
 * Inbound and outbound sit in one table because a conversation is one thing.
 * Splitting them would mean assembling a thread from two places every time it
 * is displayed.
 */
export const mailDirection = pgEnum("mail_direction", ["inbound", "outbound"]);

export const mailMessages = pgTable(
  "mail_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),

    /** Whose mailbox this belongs to — the platform user, either end. */
    mailboxUserId: uuid("mailbox_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    direction: mailDirection("direction").notNull(),

    /**
     * The RFC 5322 Message-ID, and the headers that thread a conversation.
     * Kept as the sender wrote them: rewriting them breaks threading in every
     * mail client the other party might be using.
     */
    messageId: text("message_id"),
    inReplyTo: text("in_reply_to"),
    references: text("references"),

    fromAddress: text("from_address").notNull(),
    fromName: text("from_name"),
    toAddresses: text("to_addresses").notNull(),
    subject: text("subject"),
    bodyText: text("body_text"),

    /**
     * The envelope sender, which is where a bounce goes and is often not the
     * From address. Worth keeping separately: forged From headers are ordinary
     * and this is the address the connecting server actually claimed.
     */
    envelopeFrom: text("envelope_from"),
    remoteIp: text("remote_ip"),

    sizeBytes: integer("size_bytes"),
    readAt: timestamp("read_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("mail_messages_org_idx").on(t.organisationId),
    index("mail_messages_mailbox_idx").on(t.mailboxUserId),
    index("mail_messages_thread_idx").on(t.inReplyTo),
    // A retried delivery must not create the message twice. Null message ids
    // are left alone, which is why this is not a plain unique index.
    uniqueIndex("mail_messages_message_id_idx").on(
      t.mailboxUserId,
      t.messageId,
    ),
  ],
);

/**
 * What came attached.
 *
 * Stored the same way evidence is — hashed on arrival, held in object storage
 * — because an attachment on a message from a learner is very often the
 * evidence itself, and moving it into the Portfolio should be a decision
 * rather than a re-upload.
 */
export const mailAttachments = pgTable(
  "mail_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => mailMessages.id, { onDelete: "cascade" }),

    filename: text("filename").notNull(),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
  },
  (t) => [
    index("mail_attachments_org_idx").on(t.organisationId),
    index("mail_attachments_message_idx").on(t.messageId),
  ],
);

// ---------------------------------------------------------------------------
// Document templates
// ---------------------------------------------------------------------------

/**
 * Which document a template is for.
 *
 * Mirrors `DOCUMENT_KINDS` in lib/document-fields.ts, which is the pure copy a
 * browser form imports. Two lists rather than one because a client component
 * that reached in here would drag the Postgres driver into the bundle with it;
 * a test asserts they stay in step.
 */
export const documentTemplateKind = pgEnum("document_template_kind", [
  "statement_of_results",
  "certificate",
  "workplace_statement",
  /** The completed enrolment form, which a QCTO monitor asks to see. */
  "enrolment_form",
]);

export const documentTemplateStatus = pgEnum("document_template_status", [
  "draft",
  "active",
  "archived",
]);

/**
 * A tenant's own version of a document the platform produces.
 *
 * The platform serves many providers, so it cannot dictate how a Statement of
 * Results looks: the letterhead, the wording and the order are the provider's.
 * What it can dictate is that the sentences a regulator requires appear on it,
 * and those are rendered from `STATUTORY_BLOCKS` after the template rather than
 * being written into it. A tenant cannot delete what they were never given to
 * edit.
 *
 * A tenant with no template gets the platform's built-in layout, which is what
 * every tenant had before this table existed. Nothing changes for them.
 */
export const documentTemplates = pgTable(
  "document_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),

    kind: documentTemplateKind("kind").notNull(),
    /** The provider's own name for it, shown in their list. */
    name: text("name").notNull(),

    /**
     * The template itself: text with {{ placeholders }} the platform fills.
     *
     * Held as the provider's own markup rather than as an uploaded file, so
     * that the placeholders can be checked when it is saved rather than
     * discovered blank on a learner's document.
     */
    body: text("body").notNull(),

    status: documentTemplateStatus("status").notNull().default("draft"),

    /**
     * Superseded rather than overwritten.
     *
     * A document already issued was rendered from the template as it stood, and
     * somebody asking a year later why a certificate reads the way it does
     * needs the version that produced it, not the one that replaced it.
     */
    version: integer("version").notNull().default(1),
    supersedesId: uuid("supersedes_id"),

    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("document_templates_org_idx").on(t.organisationId),
    index("document_templates_kind_idx").on(t.organisationId, t.kind),
    /**
     * One active template per kind, per tenant.
     *
     * Partial, because drafts and archived versions accumulate by design and
     * only one of them can be the one documents are produced from. Without the
     * condition, keeping last year's version would mean deleting it.
     */
    uniqueIndex("document_templates_active_idx")
      .on(t.organisationId, t.kind)
      .where(sql`status = 'active'`),
  ],
);

// ---------------------------------------------------------------------------
// The statutory learner record
// ---------------------------------------------------------------------------

/**
 * What a QCTO learner enrolment return needs, and nothing else does.
 *
 * The LEISA workbook has forty-three columns. Twelve of them the platform
 * already held on `users` - name, identity number, date of birth, equity,
 * disability, nationality, POPIA consent - because the platform itself uses
 * them. The rest exist for one annual submission and are read nowhere else:
 * a fax number, a postal address, a STATSSA area code.
 *
 * Held here rather than added to `users` for that reason. `users` is on the
 * path of every request, and widening it by twenty-two columns that only an
 * export reads would make every page in the platform carry a learner's postal
 * address around with it. The split is by purpose, not by tidiness.
 *
 * One row per learner, created when the enrolment form is first filled in.
 * Absent is the ordinary state for anybody who is not a learner.
 */
export const learnerProfiles = pgTable(
  "learner_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    /**
     * For a learner with no South African identity number: a passport, a work
     * permit or an asylum permit, and which of those it is.
     */
    alternateId: text("alternate_id"),
    alternateIdType: text("alternate_id_type"),

    title: text("title"),
    middleName: text("middle_name"),

    // Coded exactly as the data-loading specification defines them. See
    // lib/learner-codes.ts, which carries the allowed values and their labels.
    homeLanguageCode: text("home_language_code"),
    citizenResidentStatusCode: text("citizen_resident_status_code"),
    socioeconomicStatusCode: text("socioeconomic_status_code"),
    /** Required whenever a disability status other than "none" is recorded. */
    disabilityRating: text("disability_rating"),
    immigrantStatus: text("immigrant_status"),

    homeAddress1: text("home_address_1"),
    homeAddress2: text("home_address_2"),
    homeAddress3: text("home_address_3"),
    homeAddressPostalCode: text("home_address_postal_code"),

    postalAddress1: text("postal_address_1"),
    postalAddress2: text("postal_address_2"),
    postalAddress3: text("postal_address_3"),
    postalAddressPostalCode: text("postal_address_postal_code"),

    phoneNumber: text("phone_number"),
    cellPhoneNumber: text("cell_phone_number"),
    faxNumber: text("fax_number"),

    /** Where the learner works, which is not always where they live. */
    provinceCode: text("province_code"),
    statssaAreaCode: text("statssa_area_code"),

    /**
     * Foundational Learning Competence, and the statement number that proves
     * it. Required at NQF levels 3 and 4, which is why the Statement of Results
     * asks for the same evidence.
     */
    flc: text("flc"),
    flcStatementNumber: text("flc_statement_number"),

    /** The employer named on the form, which the cohort does not always know. */
    employerName: text("employer_name"),

    /**
     * When the learner last confirmed their own details.
     *
     * The QCTO monitors ask for the enrolment form as evidence, and a form
     * nobody has looked at since 2024 is evidence of very little. Recorded so a
     * coordinator can see whose details are stale rather than assuming.
     */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    confirmedById: uuid("confirmed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /**
     * The learner's LEISA rows as the provider submitted them, all 43 columns,
     * one per qualification (keyed by its SAQA identifier), with the file and
     * when it was read (Heidi, 1 December 2026, job sheet D72: the QCTO's
     * monitors check every column against the learner's record). The fields
     * above are filled from it where empty; this keeps the row exactly as
     * received, phase 2 (EISA readiness) included.
     */
    leisaRecords: jsonb("leisa_records").$type<
      Record<string, { columns: Record<string, string>; filename: string; importedAt: string }>
    >(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("learner_profiles_org_idx").on(t.organisationId),
    /** One per learner. A second would be two answers to the same question. */
    uniqueIndex("learner_profiles_user_idx").on(t.userId),
  ],
);
