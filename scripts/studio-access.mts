/**
 * Grants or withdraws the programme studio for one person (job sheet D133).
 *
 *   npx tsx scripts/studio-access.mts someone@example.org --on  [--org slug]
 *   npx tsx scripts/studio-access.mts someone@example.org --off [--org slug]
 *   npx tsx scripts/studio-access.mts --list
 *
 * Roland, 15 December 2026: the studio is for Heidi's use only and must not be
 * visible to anyone else. So it is not a role and has no switch inside the
 * platform: it is granted here, on the server, one person at a time. The
 * person also needs a role that may build qualifications.
 */
import { config } from "dotenv";
import { and, eq } from "drizzle-orm";

config({ path: ".env.local" });

const { withPlatformScope, withTenant } = await import("../db/client");
const { users, organisations } = await import("../db/schema");
const { recordAudit } = await import("../lib/audit");

const args = process.argv.slice(2);
const orgIndex = args.indexOf("--org");
const orgSlug = orgIndex === -1 ? undefined : args[orgIndex + 1];

if (args.includes("--list")) {
  const granted = await withPlatformScope("listing who has the programme studio", (tx) =>
    tx
      .select({ email: users.email, org: organisations.slug })
      .from(users)
      .innerJoin(organisations, eq(organisations.id, users.organisationId))
      .where(eq(users.programmeStudio, true)),
  );
  console.log(granted.length ? granted.map((g) => `${g.email} (${g.org})`).join("\n") : "Nobody has the programme studio.");
  process.exit(0);
}

const email = args.find((a) => !a.startsWith("--") && a !== orgSlug)?.trim().toLowerCase();
const on = args.includes("--on");
const off = args.includes("--off");
if (!email || on === off) {
  console.error("Give the email address and --on or --off:\n  npx tsx scripts/studio-access.mts someone@example.org --on [--org slug]\n");
  process.exit(1);
}

const matches = await withPlatformScope("granting the programme studio from the server", (tx) =>
  tx
    .select({ id: users.id, organisationId: users.organisationId, orgSlug: organisations.slug })
    .from(users)
    .innerJoin(organisations, eq(organisations.id, users.organisationId))
    .where(orgSlug ? and(eq(users.email, email), eq(organisations.slug, orgSlug)) : eq(users.email, email)),
);
if (matches.length !== 1) {
  console.error(matches.length ? `That address is in ${matches.length} tenants; add --org ${matches.map((m) => m.orgSlug).join(" or --org ")}.` : "No account with that address.");
  process.exit(1);
}
const person = matches[0];
await withTenant(person.organisationId, async (tx) => {
  await tx.update(users).set({ programmeStudio: on }).where(eq(users.id, person.id));
  await recordAudit(tx, {
    organisationId: person.organisationId,
    actorId: null,
    action: on ? "user.studio_granted_from_server" : "user.studio_withdrawn_from_server",
    entityType: "user",
    entityId: person.id,
  });
});
console.log(`Programme studio ${on ? "granted to" : "withdrawn from"} ${email} (${person.orgSlug}). It shows from their next page.`);
process.exit(0);
