import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { structureFrom } from "./features";
import { z } from "zod";
import { withPlatformScope, withTenant } from "@/db/client";
import { organisations, userRoles, users } from "@/db/schema";
import { recordAudit } from "./audit";
import { hashPassword } from "./password";
import { generateInitialPassword } from "./people";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { clearTenantCache } from "./tenant";
import { DEFAULT_TIME_ZONE, isSupportedTimeZone } from "./timezone";
import { isDateStyle } from "./date-format";
import { TYPEFACES } from "./typefaces";
import { isLiveClassMethod, type LiveClassMethod } from "./classroom-rules";

/**
 * Provisioning client organisations — the Platform Owner's job.
 *
 * The design document is explicit that the Platform Owner "has visibility into
 * system health and usage across all tenants, but not into a tenant's private
 * content or learner data". That line is the whole reason a client would put
 * their people's assessment records on somebody else's platform, so it is
 * enforced rather than assumed:
 *
 *   - every function here returns counts and configuration, never a learner,
 *     a course, an assessment decision or a certificate;
 *   - the RBAC test suite asserts the Platform Owner role holds no permission
 *     to read tenant data;
 *   - row-level security still applies underneath, so even a mistake here
 *     could not casually spill one client's records into another's view.
 *
 * Creating a tenant necessarily crosses the tenant boundary, so it runs under
 * withPlatformScope with a written reason, which lands in the audit log.
 */

export class ProvisioningError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "not_found"
      | "duplicate"
      | "invalid_input"
      | "not_empty",
  ) {
    super(message);
    this.name = "ProvisioningError";
  }
}

/**
 * Reserved because they are, or could become, platform hostnames. A tenant
 * called "www" or "api" would be unreachable at best and would shadow a
 * platform route at worst.
 */
const RESERVED_SLUGS = new Set([
  "www", "api", "app", "admin", "mail", "smtp", "ftp", "ns", "ns1", "ns2",
  "verify", "status", "health", "assets", "static", "cdn", "docs", "support",
  "platform", "login", "signup", "billing", "help",
]);

/**
 * A logo address: either somewhere on the web, or a file served by this
 * application. The relative form matters — a tenant whose logo is hosted on
 * their own marketing site loses it the day that site is redesigned, so being
 * able to hold the file here is the more durable option.
 *
 * Anything else is refused. In particular a `javascript:` or `data:` address
 * has no business in a src attribute rendered for every user.
 */
const logoAddress = z
  .string()
  .trim()
  .max(2000)
  .refine(
    (value) =>
      value === "" ||
      value.startsWith("/") ||
      /^https?:\/\//i.test(value),
    { message: "Use a web address beginning http:// or https://, or a path beginning /." },
  )
  .optional()
  .or(z.literal(""));

export const tenantInput = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(40)
    .regex(
      /^[a-z0-9][a-z0-9-]*[a-z0-9]$/,
      "Use lower-case letters, numbers and hyphens. It forms part of the web address.",
    ),
  legalName: z.string().trim().min(2).max(300),
  displayName: z.string().trim().min(2).max(200),
  deploymentMode: z
    .enum(["shared_cloud", "dedicated_cloud", "on_premise"])
    .default("shared_cloud"),
  primaryColour: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #0D1E32.")
    .default("#0D1E32"),
  accentColour: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #B9975B.")
    .default("#B9975B"),
  logoUrl: logoAddress,
  customDomain: z.string().trim().max(255).optional().or(z.literal("")),
  accreditationNumber: z.string().trim().max(100).optional(),
  wardCode: z.string().trim().max(20).optional(),
  qualityAssurancePartner: z.string().trim().max(200).optional(),
  timezone: z
    .string()
    .trim()
    .refine(isSupportedTimeZone, "That is not a time zone this server knows.")
    .default(DEFAULT_TIME_ZONE),
  dataRetentionYears: z.coerce.number().int().min(1).max(50).default(5),
  /*
   * The capabilities this tenant has switched off.
   *
   * Partial and loose on purpose. A missing key means the capability is on,
   * which is what keeps every tenant created before this existed working
   * unchanged. See lib/features.ts.
   */
  featureFlags: z
    .record(z.string(), z.union([z.string(), z.boolean()]))
    .default({}),
});

export type TenantInput = z.input<typeof tenantInput>;

export const administratorInput = z.object({
  email: z.string().trim().toLowerCase().email(),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
});

export type TenantSummary = {
  id: string;
  slug: string;
  displayName: string;
  legalName: string;
  status: string;
  deploymentMode: string;
  customDomain: string | null;
  createdAt: Date;
  /** How it holds live classes, and its allowance in the shared classroom. */
  liveClassMethod: LiveClassMethod;
  classroomAllowance: number | null;
  /** Counts only. Never the records themselves. */
  people: number;
  enrolments: number;
  certificates: number;
  administrators: number;
};

export async function listTenants(
  session: AuthenticatedSession,
): Promise<TenantSummary[]> {
  assertSessionCan(session, "platform:manage_tenants");

  return withPlatformScope(
    "Platform Owner listing tenants and their usage counts",
    (tx) =>
      tx
        .select({
          id: organisations.id,
          slug: organisations.slug,
          displayName: organisations.displayName,
          legalName: organisations.legalName,
          status: organisations.status,
          deploymentMode: organisations.deploymentMode,
          customDomain: organisations.customDomain,
          createdAt: organisations.createdAt,
          liveClassMethod: organisations.liveClassMethod,
          classroomAllowance: organisations.classroomAllowance,
          people: sql<number>`(
            select count(*)::int from users u
            where u.organisation_id = organisations.id and u.status = 'active'
          )`,
          enrolments: sql<number>`(
            select count(*)::int from enrolments e
            where e.organisation_id = organisations.id
          )`,
          certificates: sql<number>`(
            select count(*)::int from certificates c
            where c.organisation_id = organisations.id and c.revoked_at is null
          )`,
          administrators: sql<number>`(
            select count(*)::int from user_roles r
            where r.organisation_id = organisations.id
              and r.role = 'tenant_admin' and r.revoked_at is null
          )`,
        })
        .from(organisations)
        .orderBy(asc(organisations.displayName)),
  );
}

export async function getTenant(
  session: AuthenticatedSession,
  tenantId: string,
) {
  assertSessionCan(session, "platform:manage_tenants");

  return withPlatformScope(
    "Platform Owner reading a tenant's configuration",
    async (tx) => {
      const [tenant] = await tx
        .select()
        .from(organisations)
        .where(eq(organisations.id, tenantId));

      if (!tenant) {
        throw new ProvisioningError("Organisation not found.", "not_found");
      }

      // Names of the administrators only, so the Platform Owner knows who to
      // contact. Not a directory of the client's people.
      const administrators = await tx
        .select({
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
          status: users.status,
        })
        .from(userRoles)
        .innerJoin(users, eq(users.id, userRoles.userId))
        .where(
          sql`${userRoles.organisationId} = ${tenantId}
              and ${userRoles.role} = 'tenant_admin'
              and ${userRoles.revokedAt} is null`,
        );

      return { tenant, administrators };
    },
  );
}

/**
 * Creates an organisation and its first administrator together.
 *
 * Deliberately one operation. A tenant without an administrator cannot be
 * handed over — somebody would have to go back into the database to finish it
 * — and a half-provisioned client is the state most likely to be forgotten.
 */
export async function createTenant(
  session: AuthenticatedSession,
  input: TenantInput,
  administrator: z.infer<typeof administratorInput>,
): Promise<{ tenantId: string; initialPassword: string }> {
  assertSessionCan(session, "platform:manage_tenants");

  const parsed = tenantInput.parse(input);
  const admin = administratorInput.parse(administrator);

  if (RESERVED_SLUGS.has(parsed.slug)) {
    throw new ProvisioningError(
      `"${parsed.slug}" is reserved for the platform itself. Choose another.`,
      "invalid_input",
    );
  }

  const initialPassword = generateInitialPassword();
  const passwordHash = await hashPassword(initialPassword);

  const tenantId = await withPlatformScope(
    "Platform Owner provisioning a new client organisation",
    async (tx) => {
      const [existing] = await tx
        .select({ id: organisations.id })
        .from(organisations)
        .where(eq(organisations.slug, parsed.slug));

      if (existing) {
        throw new ProvisioningError(
          `The address "${parsed.slug}" is already in use.`,
          "duplicate",
        );
      }

      const [organisation] = await tx
        .insert(organisations)
        .values({
          slug: parsed.slug,
          legalName: parsed.legalName,
          displayName: parsed.displayName,
          deploymentMode: parsed.deploymentMode,
          status: "active",
          primaryColour: parsed.primaryColour,
          accentColour: parsed.accentColour,
          logoUrl: parsed.logoUrl || null,
          customDomain: parsed.customDomain || null,
          accreditationNumber: parsed.accreditationNumber ?? null,
          wardCode: parsed.wardCode ?? null,
          qualityAssurancePartner: parsed.qualityAssurancePartner ?? null,
          timezone: parsed.timezone,
          dataRetentionYears: parsed.dataRetentionYears,
          featureFlags: parsed.featureFlags,
        })
        .returning({ id: organisations.id });

      const [created] = await tx
        .insert(users)
        .values({
          organisationId: organisation.id,
          email: admin.email,
          passwordHash,
          firstName: admin.firstName,
          lastName: admin.lastName,
          status: "active",
        })
        .returning({ id: users.id });

      await tx.insert(userRoles).values({
        organisationId: organisation.id,
        userId: created.id,
        role: "tenant_admin",
      });

      // Written into the new tenant's own audit log, so their record begins
      // with who set them up and when.
      await recordAudit(tx, {
        organisationId: organisation.id,
        actorId: session.userId,
        actorRole: "platform_owner",
        action: "tenant.provisioned",
        entityType: "organisation",
        entityId: organisation.id,
        after: {
          slug: parsed.slug,
          legalName: parsed.legalName,
          deploymentMode: parsed.deploymentMode,
          firstAdministrator: admin.email,
        },
      });

      return organisation.id;
    },
  );

  // A newly created tenant must be reachable straight away, not after the
  // hostname cache expires.
  clearTenantCache();

  return { tenantId, initialPassword };
}

export async function updateTenant(
  session: AuthenticatedSession,
  tenantId: string,
  input: TenantInput,
) {
  assertSessionCan(session, "platform:manage_tenants");
  const parsed = tenantInput.parse(input);

  const result = await withPlatformScope(
    "Platform Owner updating a tenant's configuration",
    async (tx) => {
      const [before] = await tx
        .select()
        .from(organisations)
        .where(eq(organisations.id, tenantId));

      if (!before) {
        throw new ProvisioningError("Organisation not found.", "not_found");
      }

      if (parsed.slug !== before.slug && RESERVED_SLUGS.has(parsed.slug)) {
        throw new ProvisioningError(
          `"${parsed.slug}" is reserved for the platform itself.`,
          "invalid_input",
        );
      }

      const [updated] = await tx
        .update(organisations)
        .set({
          slug: parsed.slug,
          legalName: parsed.legalName,
          displayName: parsed.displayName,
          deploymentMode: parsed.deploymentMode,
          primaryColour: parsed.primaryColour,
          accentColour: parsed.accentColour,
          logoUrl: parsed.logoUrl || null,
          customDomain: parsed.customDomain || null,
          accreditationNumber: parsed.accreditationNumber ?? null,
          wardCode: parsed.wardCode ?? null,
          qualityAssurancePartner: parsed.qualityAssurancePartner ?? null,
          timezone: parsed.timezone,
          dataRetentionYears: parsed.dataRetentionYears,
          featureFlags: parsed.featureFlags,
          updatedAt: new Date(),
        })
        .where(eq(organisations.id, tenantId))
        .returning();

      await recordAudit(tx, {
        organisationId: tenantId,
        actorId: session.userId,
        actorRole: "platform_owner",
        action: "tenant.updated",
        entityType: "organisation",
        entityId: tenantId,
        before,
        after: updated,
      });

      return updated;
    },
  );

  clearTenantCache();
  return result;
}

/**
 * Suspending an organisation makes its hostname stop resolving, so nobody
 * there can even reach a login form. Nothing is deleted: a client who has
 * stopped paying may well start again, and their assessment records have to
 * survive the gap.
 */
export async function setTenantStatus(
  session: AuthenticatedSession,
  tenantId: string,
  status: "active" | "suspended" | "closed",
  reason: string,
) {
  assertSessionCan(session, "platform:manage_tenants");

  if (reason.trim().length < 5) {
    throw new ProvisioningError(
      "Give the reason for suspending access.",
      "invalid_input",
    );
  }

  await withPlatformScope(
    "Platform Owner changing a tenant's status",
    async (tx) => {
      const [before] = await tx
        .select({ status: organisations.status })
        .from(organisations)
        .where(eq(organisations.id, tenantId));

      if (!before) {
        throw new ProvisioningError("Organisation not found.", "not_found");
      }

      await tx
        .update(organisations)
        .set({ status, updatedAt: new Date() })
        .where(eq(organisations.id, tenantId));

      await recordAudit(tx, {
        organisationId: tenantId,
        actorId: session.userId,
        actorRole: "platform_owner",
        action: `tenant.${status}`,
        entityType: "organisation",
        entityId: tenantId,
        before: { status: before.status },
        after: { status, reason },
      });
    },
  );

  clearTenantCache();
}

export type PlatformHealth = {
  tenants: number;
  activeTenants: number;
  people: number;
  enrolments: number;
  certificates: number;
  tenantsWithoutAdministrator: number;
};

/** Platform-wide totals. Aggregates only — no tenant is identified here. */
export async function platformHealth(
  session: AuthenticatedSession,
): Promise<PlatformHealth> {
  assertSessionCan(session, "platform:view_health");

  return withPlatformScope(
    "Platform Owner reading platform-wide health totals",
    async (tx) => {
      const [row] = await tx
        .select({
          tenants: sql<number>`(select count(*)::int from organisations)`,
          activeTenants: sql<number>`(
            select count(*)::int from organisations where status = 'active'
          )`,
          people: sql<number>`(
            select count(*)::int from users where status = 'active'
          )`,
          enrolments: sql<number>`(select count(*)::int from enrolments)`,
          certificates: sql<number>`(
            select count(*)::int from certificates where revoked_at is null
          )`,
          tenantsWithoutAdministrator: sql<number>`(
            select count(*)::int from organisations o
            where o.status = 'active'
              and not exists (
                select 1 from user_roles r
                where r.organisation_id = o.id
                  and r.role = 'tenant_admin'
                  and r.revoked_at is null
              )
          )`,
        })
        .from(sql`(select 1) as one`);

      return row;
    },
  );
}

/**
 * A tenant administrator changing their own organisation's appearance.
 *
 * Separate from `updateTenant` because it is a different job with different
 * authority: a client may restyle their own portal, but not change their
 * accreditation number, deployment mode or web address.
 */
export const brandingInput = z.object({
  displayName: z.string().trim().min(2).max(200),
  primaryColour: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #0D1E32."),
  accentColour: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #B9975B."),
  logoUrl: logoAddress,
  /** A graphic for the sign-in page, and a line under it. Both optional. */
  signInGraphicUrl: logoAddress,
  /**
   * The picture on an empty screen, per tenant rather than per deployment.
   *
   * Validated by the same rule as a logo, which is the point: a tenant sets a
   * picture the same way whatever the picture is for, and it can only be an
   * address this platform will actually serve.
   */
  illustrationUrl: logoAddress,
  strapline: z.string().trim().max(120).optional().or(z.literal("")),
  /**
   * The page behind the cards (job sheet D42): a provider's own tint, such as
   * the Curiosa Foundation's Blush, or empty for the platform's light grey.
   */
  backgroundColour: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #FBF3F2, or leave it empty.")
    .optional()
    .or(z.literal("")),
  /** The provider's typeface (lib/typefaces.ts), or empty for the platform's own. */
  typeface: z.enum(TYPEFACES).optional().or(z.literal("")),
});

export async function updateOwnBranding(
  session: AuthenticatedSession,
  input: z.infer<typeof brandingInput>,
) {
  assertSessionCan(session, "tenant:manage_branding");
  const parsed = brandingInput.parse(input);

  const result = await withTenant(session.organisationId, async (tx) => {
    const [before] = await tx
      .select()
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));

    const [updated] = await tx
      .update(organisations)
      .set({
        displayName: parsed.displayName,
        primaryColour: parsed.primaryColour,
        accentColour: parsed.accentColour,
        logoUrl: parsed.logoUrl || null,
        signInGraphicUrl: parsed.signInGraphicUrl || null,
        illustrationUrl: parsed.illustrationUrl || null,
        strapline: parsed.strapline || null,
        backgroundColour: parsed.backgroundColour || null,
        typeface: parsed.typeface || null,
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, session.organisationId))
      .returning();

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "tenant.branding_updated",
      entityType: "organisation",
      entityId: session.organisationId,
      before: {
        displayName: before.displayName,
        primaryColour: before.primaryColour,
        accentColour: before.accentColour,
      },
      after: {
        displayName: updated.displayName,
        primaryColour: updated.primaryColour,
        accentColour: updated.accentColour,
      },
    });

    return updated;
  });

  clearTenantCache();
  return result;
}

/**
 * Sets the provider's own clock.
 *
 * Its own function and its own permission, deliberately. This is the setting
 * that decides whether a candidate arriving at 09:05 is admitted to a 09:00
 * sitting, so moving it is not the same kind of act as changing a logo, and it
 * is audited like the other things that change what the record means.
 */
export async function setTenantTimeZone(
  session: AuthenticatedSession,
  timezone: string,
) {
  assertSessionCan(session, "tenant:manage_settings");
  const parsed = z
    .string()
    .trim()
    .refine(isSupportedTimeZone, "That is not a time zone this server knows.")
    .parse(timezone);

  const result = await withTenant(session.organisationId, async (tx) => {
    const [before] = await tx
      .select({ timezone: organisations.timezone })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));

    const [updated] = await tx
      .update(organisations)
      .set({ timezone: parsed, updatedAt: new Date() })
      .where(eq(organisations.id, session.organisationId))
      .returning();

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "tenant.timezone_updated",
      entityType: "organisation",
      entityId: session.organisationId,
      before: { timezone: before?.timezone ?? null },
      after: { timezone: updated.timezone },
    });

    return updated;
  });

  clearTenantCache();
  return result;
}

/** How this provider's dates are written (lib/date-format.ts). */
export async function setTenantDateStyle(session: AuthenticatedSession, style: string) {
  assertSessionCan(session, "tenant:manage_settings");
  if (!isDateStyle(style)) throw new z.ZodError([{ code: "custom", path: ["dateStyle"], message: "Choose one of the date styles offered." }]);

  await withTenant(session.organisationId, async (tx) => {
    const [before] = await tx.select({ dateStyle: organisations.dateStyle }).from(organisations).where(eq(organisations.id, session.organisationId));
    await tx.update(organisations).set({ dateStyle: style, updatedAt: new Date() }).where(eq(organisations.id, session.organisationId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "tenant.date_style_updated",
      entityType: "organisation",
      entityId: session.organisationId,
      before: { dateStyle: before?.dateStyle ?? null },
      after: { dateStyle: style },
    });
  });
  clearTenantCache();
}

/**
 * The provider's own LEISA target, in hours after the induction (D19), or
 * none. Three weeks is the most it may be, since a target later than that is
 * no target.
 */
export async function setTenantLeisaTarget(session: AuthenticatedSession, hours: number | null) {
  assertSessionCan(session, "tenant:manage_settings");
  if (hours !== null && (!Number.isInteger(hours) || hours < 1 || hours > 504)) {
    throw new z.ZodError([{ code: "custom", path: ["hours"], message: "Give a whole number of hours from 1 to 504, or leave it empty." }]);
  }

  await withTenant(session.organisationId, async (tx) => {
    const [before] = await tx.select({ hours: organisations.leisaTargetHours }).from(organisations).where(eq(organisations.id, session.organisationId));
    await tx.update(organisations).set({ leisaTargetHours: hours, updatedAt: new Date() }).where(eq(organisations.id, session.organisationId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "tenant.leisa_target_updated",
      entityType: "organisation",
      entityId: session.organisationId,
      before: { leisaTargetHours: before?.hours ?? null },
      after: { leisaTargetHours: hours },
    });
  });
  clearTenantCache();
}

/** The provider's statutory identity, as the NLRD provider record and the LEISA use it. */
export type ProviderDetails = {
  accreditationNumber: string | null;
  qualityAssurancePartner: string | null;
  wardCode: string | null;
  telephone: string | null;
  physicalAddress: { line1?: string; line2?: string; city?: string; province?: string; postalCode?: string } | null;
};

/** The provider's own statutory details, for its Settings page. */
export async function providerDetails(session: AuthenticatedSession): Promise<ProviderDetails> {
  assertSessionCan(session, "tenant:manage_settings");
  return withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .select({
        accreditationNumber: organisations.accreditationNumber,
        qualityAssurancePartner: organisations.qualityAssurancePartner,
        wardCode: organisations.wardCode,
        telephone: organisations.telephone,
        physicalAddress: organisations.physicalAddress,
      })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));
    return {
      accreditationNumber: row?.accreditationNumber ?? null,
      qualityAssurancePartner: row?.qualityAssurancePartner ?? null,
      wardCode: row?.wardCode ?? null,
      telephone: row?.telephone ?? null,
      physicalAddress: row?.physicalAddress ?? null,
    };
  });
}

/**
 * Records the provider's statutory details (6 December 2026). Until now they
 * could be given only when the platform operator created the provider, so a
 * statutory return held up by "The provider accreditation number is missing"
 * had nowhere to be put right.
 */
export async function setProviderDetails(session: AuthenticatedSession, input: ProviderDetails) {
  assertSessionCan(session, "tenant:manage_settings");
  const clean = (value: string | null | undefined, max: number) => {
    const text = (value ?? "").trim();
    if (text.length > max) throw new z.ZodError([{ code: "custom", path: [], message: `Keep each entry to ${max} characters.` }]);
    return text === "" ? null : text;
  };
  const address = input.physicalAddress
    ? Object.fromEntries(Object.entries(input.physicalAddress).map(([key, value]) => [key, clean(value, 120) ?? undefined]).filter(([, value]) => value !== undefined))
    : {};
  const next = {
    accreditationNumber: clean(input.accreditationNumber, 60),
    qualityAssurancePartner: clean(input.qualityAssurancePartner, 120),
    wardCode: clean(input.wardCode, 20),
    telephone: clean(input.telephone, 40),
    physicalAddress: Object.keys(address).length > 0 ? address : null,
  };

  await withTenant(session.organisationId, async (tx) => {
    const before = await tx
      .select({
        accreditationNumber: organisations.accreditationNumber,
        qualityAssurancePartner: organisations.qualityAssurancePartner,
        wardCode: organisations.wardCode,
        telephone: organisations.telephone,
        physicalAddress: organisations.physicalAddress,
      })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));
    await tx.update(organisations).set({ ...next, updatedAt: new Date() }).where(eq(organisations.id, session.organisationId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "tenant.provider_details_updated",
      entityType: "organisation",
      entityId: session.organisationId,
      before: before[0] ?? null,
      after: next,
    });
  });
  clearTenantCache();
}

/**
 * Facilitator and assessor as one role (Heidi, 13 November 2026; D50).
 * Switching it on gives everyone who holds one of the pair the other as well,
 * so every list of facilitators or assessors includes them. Switching it off
 * takes nothing away: the people keep both, now shown apart, and a person can
 * be given one again on their own page.
 */
export async function setTenantCombinedRoles(session: AuthenticatedSession, combined: boolean): Promise<{ granted: number }> {
  assertSessionCan(session, "tenant:manage_settings");

  const granted = await withTenant(session.organisationId, async (tx) => {
    const [before] = await tx
      .select({ combined: organisations.combinedFacilitatorAssessor })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));
    await tx.update(organisations).set({ combinedFacilitatorAssessor: combined, updatedAt: new Date() }).where(eq(organisations.id, session.organisationId));

    let added = 0;
    if (combined) {
      const held = await tx
        .select({ userId: userRoles.userId, role: userRoles.role })
        .from(userRoles)
        .where(and(inArray(userRoles.role, ["instructor", "assessor"]), isNull(userRoles.revokedAt)));
      const byPerson = new Map<string, Set<string>>();
      for (const row of held) byPerson.set(row.userId, (byPerson.get(row.userId) ?? new Set()).add(row.role));
      for (const [userId, roles] of byPerson) {
        for (const role of ["instructor", "assessor"] as const) {
          if (roles.has(role)) continue;
          // A revoked row for the same role would block the insert (one row per person and role).
          await tx.delete(userRoles).where(and(eq(userRoles.userId, userId), eq(userRoles.role, role)));
          await tx.insert(userRoles).values({ organisationId: session.organisationId, userId, role });
          added += 1;
        }
      }
    }

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "tenant.combined_roles_set",
      entityType: "organisation",
      entityId: session.organisationId,
      before: { combinedFacilitatorAssessor: before?.combined ?? false },
      after: { combinedFacilitatorAssessor: combined, rolesAdded: added },
    });
    return added;
  });
  clearTenantCache();
  return { granted };
}

/**
 * Live classes (job sheet D41): how the provider usually holds them (Roland,
 * 29 October 2026), whether cameras are allowed in the LMS classroom (off is
 * audio only), and the share of a class a learner must attend to be counted
 * present.
 */
export async function setTenantClassroom(
  session: AuthenticatedSession,
  settings: { method: LiveClassMethod; cameras: boolean; presentPercent: number; attendanceTarget: number | null; transcribe: boolean },
) {
  assertSessionCan(session, "tenant:manage_settings");
  if (!isLiveClassMethod(settings.method)) {
    throw new z.ZodError([{ code: "custom", path: ["method"], message: "Choose how your live classes are held." }]);
  }
  if (!Number.isInteger(settings.presentPercent) || settings.presentPercent < 1 || settings.presentPercent > 100) {
    throw new z.ZodError([{ code: "custom", path: ["presentPercent"], message: "Give a whole percentage from 1 to 100." }]);
  }
  const target = settings.attendanceTarget;
  if (target !== null && (!Number.isInteger(target) || target < 1 || target > 100)) {
    throw new z.ZodError([{ code: "custom", path: ["attendanceTarget"], message: "Give the attendance target as a whole percentage from 1 to 100, or leave it empty." }]);
  }

  await withTenant(session.organisationId, async (tx) => {
    const [before] = await tx
      .select({
        method: organisations.liveClassMethod,
        allowance: organisations.classroomAllowance,
        cameras: organisations.classroomCameras,
        presentPercent: organisations.classroomPresentPercent,
        attendanceTarget: organisations.attendanceTargetPercent,
        transcribe: organisations.classroomTranscribe,
      })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));
    if (settings.method === "lms_classroom" && before?.allowance === 0) {
      throw new z.ZodError([{ code: "custom", path: ["method"], message: "The LMS classroom is not offered to you. Choose an outside meeting." }]);
    }
    await tx
      .update(organisations)
      .set({
        liveClassMethod: settings.method,
        classroomCameras: settings.cameras,
        classroomPresentPercent: settings.presentPercent,
        attendanceTargetPercent: target,
        classroomTranscribe: settings.transcribe,
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, session.organisationId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "tenant.classroom_updated",
      entityType: "organisation",
      entityId: session.organisationId,
      before: before ?? null,
      after: settings,
    });
  });
  clearTenantCache();
}

/**
 * How many classes a provider may hold in the LMS classroom at once (Roland,
 * 29 October 2026). The operator's to set, because the classroom's capacity
 * is shared by every provider on the deployment. Null: the deployment's limit
 * only. Nought: the classroom is not offered to the provider.
 */
export async function setClassroomAllowance(session: AuthenticatedSession, organisationId: string, allowance: number | null) {
  assertSessionCan(session, "platform:manage_tenants");
  if (allowance !== null && (!Number.isInteger(allowance) || allowance < 0 || allowance > 1000)) {
    throw new z.ZodError([{ code: "custom", path: ["allowance"], message: "Give a whole number of classes, 0 or more, or leave it empty." }]);
  }
  await withPlatformScope("setting a provider's allowance in the shared LMS classroom", async (tx) => {
    const [before] = await tx
      .select({ allowance: organisations.classroomAllowance })
      .from(organisations)
      .where(eq(organisations.id, organisationId));
    if (!before) throw new z.ZodError([{ code: "custom", path: ["organisationId"], message: "That provider was not found." }]);
    await tx.update(organisations).set({ classroomAllowance: allowance, updatedAt: new Date() }).where(eq(organisations.id, organisationId));
    await recordAudit(tx, {
      organisationId,
      actorId: session.userId,
      action: "tenant.classroom_allowance_set",
      entityType: "organisation",
      entityId: organisationId,
      before,
      after: { allowance },
    });
  });
  clearTenantCache();
}

export { RESERVED_SLUGS };

/**
 * Which capabilities this tenant's platform has.
 *
 * Roland, 21 September 2026: "please apply it, but in such a way that it is
 * seen to be applied and can be changed. Not hard-coded for Curiosa."
 *
 * The switches existed only on the tenant creation form until now, which meant
 * a tenant already running could not see what it had or change any of it. A
 * setting nobody can see is indistinguishable from a setting that does not
 * work, and the whole point of the five is that a provider chooses.
 *
 * Its own permission, alongside the clock rather than alongside the logo.
 * Switching a capability off changes what the platform is for this provider,
 * not how it looks.
 *
 * Nothing is deleted. A capability switched off hides its screens and refuses
 * its addresses; the qualifications, the returns and the workplace records
 * stay exactly where they are, and switching it back on brings them back. That
 * is what makes this safe to try, and the screen says so.
 */
export async function setTenantCapabilities(
  session: AuthenticatedSession,
  chosen: {
    award?: string | null;
    delivery?: string | null;
    statutory_reporting?: boolean;
    workplace_experience?: boolean;
    /**
     * Working without a signal. Its own column rather than a feature flag,
     * because it came first. Left unchanged when not given.
     *
     * Until 26 September nothing in the platform could switch it on: the
     * service worker, the downloads and the capture were all built and all
     * behind a switch no screen wrote, so no provider could reach any of it.
     */
    offline?: boolean;
  },
) {
  assertSessionCan(session, "tenant:manage_settings");
  /*
   * Read back through structureOf, which refuses a shape that cannot exist:
   * study units with no qualification above them correct themselves to
   * courses rather than being stored as a platform nobody can navigate.
   */
  const flags = structureFrom(chosen);

  const result = await withTenant(session.organisationId, async (tx) => {
    const [before] = await tx
      .select({
        featureFlags: organisations.featureFlags,
        offlineEnabled: organisations.offlineEnabled,
      })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));

    const [updated] = await tx
      .update(organisations)
      .set({
        featureFlags: flags,
        ...(chosen.offline === undefined ? {} : { offlineEnabled: chosen.offline }),
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, session.organisationId))
      .returning({
        featureFlags: organisations.featureFlags,
        offlineEnabled: organisations.offlineEnabled,
      });

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "tenant.capabilities_updated",
      entityType: "organisation",
      entityId: session.organisationId,
      before: { featureFlags: before?.featureFlags ?? null, offline: before?.offlineEnabled ?? false },
      after: { featureFlags: updated.featureFlags, offline: updated.offlineEnabled },
    });

    return updated.featureFlags;
  });

  clearTenantCache();
  return result;
}
