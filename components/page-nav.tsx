"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/i18n";

/**
 * What is on this page, and where you are in it, kept in view.
 *
 * Roland, 19 September: "A floating navigation bar or sub-menu would work
 * better for such long pages." The qualification page runs to fifteen modules,
 * five hundred curriculum lines and eighty documents; by the time somebody is
 * reading a criterion, every heading and every tab is a screen and a half
 * above them, and the only way back is the scrollbar.
 *
 * This is the same idea as the Settings list - which came from the same
 * complaint a day earlier - with one difference that matters: it sticks. A
 * list at the top answers "what is on this page" once, on arrival. A long page
 * needs it answered again at the point somebody gets lost, which is never at
 * the top.
 *
 * Built from what the page actually rendered, not from a second list kept
 * alongside. Two lists drift, and the way they drift is a section added below
 * and never named above - which is the original complaint again, one release
 * later. Mark a section with `data-page-section="Its name"` and it appears.
 */
export function PageNav({
  label,
  attribute = "data-page-section",
  ariaLabel,
  auto = false,
}: {
  /** The heading above the list. */
  label?: string;
  /** Which attribute marks a section, so Settings can keep its own. */
  attribute?: string;
  ariaLabel?: string;
  /**
   * The one every page gets from the page frame (Roland, 3 December 2026:
   * "Have a look if the sidebar can't carry through to all pages"). It stands
   * aside where the page has its own list, lists the page's headings where
   * nothing is marked, and shows only in the wide margin: on a narrow screen
   * a page that did not ask for a list does not get a bar added to it.
   */
  auto?: boolean;
}) {
  const t = useT();
  const [sections, setSections] = useState<{ id: string; label: string }[]>([]);
  const [here, setHere] = useState<string | null>(null);

  useEffect(() => {
    function discover(): HTMLElement[] {
      if (!auto) return Array.from(document.querySelectorAll<HTMLElement>(`[${attribute}]`));
      if (document.querySelector('nav[data-page-nav="own"]')) return [];
      const marked = Array.from(document.querySelectorAll<HTMLElement>("main [data-page-section][id]"));
      if (marked.length >= 2) return marked;
      const headings = Array.from(document.querySelectorAll<HTMLElement>("main h2")).filter(
        (heading) => heading.offsetParent !== null && heading.textContent?.trim() && !heading.closest("nav, dialog, [role=dialog]"),
      );
      headings.forEach((heading, index) => {
        if (!heading.id) heading.id = `section-${index + 1}`;
        heading.style.scrollMarginTop = "6rem";
      });
      return headings;
    }

    function labelOf(node: HTMLElement): string {
      const named = node.getAttribute(auto ? "data-page-section" : attribute);
      const text = named ?? node.textContent?.trim() ?? node.id;
      return text.length > 60 ? `${text.slice(0, 57)}...` : text;
    }

    function mark() {
      const nodes = discover();

      /*
       * Read on the same pass rather than in a second effect: the sections are
       * already in hand, and setting state twice on mount makes React render
       * twice for nothing.
       *
       * Only when it has actually changed, though. This runs on every scroll
       * event, and handing React a fresh array each time re-renders the whole
       * list sixty times a second for a list that has not moved.
       */
      const found = nodes.map((node) => ({
        id: node.id,
        label: labelOf(node),
      }));

      setSections((current) =>
        current.length === found.length &&
        current.every(
          (one, index) =>
            one.id === found[index].id && one.label === found[index].label,
        )
          ? current
          : found,
      );

      // The last one whose top has passed under the header. Filtering rather
      // than finding the first below: "where am I" is the section you are
      // reading, which is the one you have most recently scrolled into.
      const current = nodes
        .filter((node) => node.getBoundingClientRect().top <= 120)
        .pop();
      setHere(current?.id ?? nodes[0]?.id ?? null);
    }

    /*
     * A timer rather than requestAnimationFrame.
     *
     * rAF does not fire in a tab the browser is not painting, so the list
     * never appeared at all when the window was behind another one - it waited
     * for a frame that was never drawn. A timer fires either way, throttled at
     * worst, and the list is not animation.
     */
    // The page frame's own list looks a moment later, once a page's own list has drawn.
    const first = setTimeout(mark, auto ? 60 : 0);
    // A second look, for sections that arrive after the first paint.
    const second = setTimeout(mark, 800);
    window.addEventListener("scroll", mark, { passive: true });
    window.addEventListener("resize", mark, { passive: true });

    return () => {
      clearTimeout(first);
      clearTimeout(second);
      window.removeEventListener("scroll", mark);
      window.removeEventListener("resize", mark);
    };
  }, [attribute, auto]);

  // One section is not a menu. Nothing is gained by listing it.
  if (sections.length < 2) return null;

  /*
   * Roland, 3 December 2026: the row of names "is messy. It takes up too much
   * space. Make it a drop-down menu, even a left-hand sidebar". So: a list
   * down the left margin where the screen is wide enough to have one beside
   * the page, and a single drop-down line everywhere else. The row of names
   * is gone at every width.
   */
  const dropDown = (
    <div className="flex items-center gap-2">
      <span className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">
        {label ?? t("pageNav.label")}
      </span>
      <select
        aria-label={ariaLabel ?? t("pageNav.label")}
        value={here ?? ""}
        onChange={(event) => {
          window.location.hash = event.target.value;
        }}
        className="min-w-0 max-w-md flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-sm"
      >
        {sections.map((section) => (
          <option key={section.id} value={section.id}>
            {section.label}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      {auto ? null : (
        <nav
          data-page-nav="own"
          aria-label={ariaLabel ?? t("pageNav.label")}
          className="sticky top-0 z-30 -mx-4 mb-6 border-b border-[var(--border)] bg-[var(--background)]/95 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-[var(--background)]/80 min-[1440px]:hidden"
        >
          {dropDown}
        </nav>
      )}
      {/* The page column is 64rem wide and centred; the list sits in the margin to its left. */}
      <nav
        data-page-nav={auto ? "auto" : "own"}
        aria-label={ariaLabel ?? t("pageNav.label")}
        className="fixed top-24 z-30 hidden max-h-[calc(100vh-8rem)] w-48 overflow-y-auto min-[1440px]:block"
        style={{ left: "max(0.5rem, calc((100vw - 64rem) / 2 - 12.5rem))" }}
      >
        <p className="mb-2 px-2.5 text-xs font-medium uppercase tracking-wide text-[var(--muted)]">{label ?? t("pageNav.label")}</p>
        <ul className="space-y-0.5 border-l border-[var(--border)] text-sm">
          {sections.map((section) => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                aria-current={here === section.id ? "true" : undefined}
                className={`-ml-px block border-l-2 px-2.5 py-1 leading-snug ${
                  here === section.id
                    ? "border-[var(--brand-primary)] font-medium text-[var(--brand-primary)]"
                    : "border-transparent text-[var(--foreground)] hover:border-[var(--border)] hover:text-[var(--brand-primary)]"
                }`}
              >
                {section.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
