import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { organisations } from "@/db/schema";
import { getObject } from "./storage";
import { toLearningMaterial, type StyleResult } from "./document-style";
import { houseLook } from "./house-look";
import type { Look } from "./studio/ooxml";

/**
 * The look a provider's documents are given, or null where the provider has no
 * house style of its own (its documents are its own: build for every tenant).
 * The Foundation typeface stands for the Foundation look, as in the Studio:
 * the crest and book icon shipped in /public, and the material's owner.
 * Kept apart from lib/document-style.ts so that the restyler itself reads no
 * database and can be bundled into the Learning Material Claude Skill.
 */
export async function documentLook(organisationId: string): Promise<Look | null> {
  const [org] = await withTenant(organisationId, (tx) => tx.select().from(organisations).where(eq(organisations.id, organisationId)).limit(1));
  if (!org) return null;
  let logoPng: Uint8Array | null = null;
  if (org.logoStorageKey && org.logoMimeType === "image/png") logoPng = await getObject(org.logoStorageKey).catch(() => null);
  else if (org.logoUrl?.startsWith("/") && org.logoUrl.toLowerCase().endsWith(".png")) {
    logoPng = await readFile(join(process.cwd(), "public", org.logoUrl.slice(1))).then((b) => new Uint8Array(b)).catch(() => null);
  }
  const isPng = !!logoPng && logoPng.length > 24 && logoPng[1] === 0x50;
  const view = isPng ? new DataView(logoPng!.buffer, logoPng!.byteOffset) : null;
  const montserrat = org.typeface === "montserrat-open-sans";
  const house = houseLook(org.typeface);
  // The same picture as house.crest, its path written out so the bundler sees one file rather than a pattern.
  const sealPng = house ? await readFile(join(process.cwd(), "public", "curiosa-logo.png")).then((b) => new Uint8Array(b)).catch(() => null) : null;
  return {
    providerName: org.displayName ?? "",
    primary: org.primaryColour ?? "#0D1E32",
    accent: org.accentColour ?? "#B9975B",
    soft: org.backgroundColour ?? "#F4F1EC",
    headingFont: montserrat ? "Montserrat" : "Calibri",
    bodyFont: montserrat ? "Open Sans" : "Calibri",
    // The Foundation's Brown and Charcoal (Curious Clara, 18 December 2026), and
    // the owner the footer names (Heidi's example, 21 December 2026).
    ...(house ? { secondary: "#74423F", text: "#1C1C1C", ownerName: house.owner, sealPng, sealAspect: 1 } : {}),
    logoPng: isPng ? logoPng : null,
    logoAspect: view ? view.getUint32(16) / view.getUint32(20) : 1,
  };
}

/** Whether a provider's uploads are put into the Learning Material style: those with a house look of their own. */
export function restylesUploads(look: Look | null): look is Look {
  return !!look?.ownerName;
}

/** An uploaded programme document in the provider's Learning Material style, for the upload paths. */
export async function inProviderStyle(organisationId: string, filename: string, bytes: Uint8Array, line: string): Promise<StyleResult> {
  const look = await documentLook(organisationId);
  if (!restylesUploads(look)) return { bytes, changed: false, reason: "no house style" };
  return toLearningMaterial(bytes, filename, look, line, `© ${new Date().getFullYear()} ${look.ownerName}`);
}
