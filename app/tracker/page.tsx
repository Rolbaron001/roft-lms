import { redirect } from "next/navigation";

/**
 * The separate tracker page is gone (Roland, 6 December 2026, D105: "Tracker
 * as a separate page/screen doesn't make sense"). Each cohort's stage and next
 * step now show on the cohorts list, and the full tracker on each cohort's
 * overview. The old address still leads to the list.
 */
export default function OldTracker() {
  redirect("/cohorts");
}
