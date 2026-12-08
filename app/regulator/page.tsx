import { redirect } from "next/navigation";

/**
 * Regulator documents became a shelf of the library on 8 December 2026
 * (Roland: "Regulator documents would merely be a shelf within the larger
 * library"). The address stays for anyone who kept it.
 */
export default function RegulatorPage() {
  redirect("/library?shelf=regulator");
}
