/**
 * Words people say to coding agents that a general speech model mishears ("type script", "work
 * tree"). Ordinary words do not belong here: each phrase pulls similar sounds towards itself.
 */
const CODING_PHRASES = [
  "GitHub",
  "TypeScript",
  "JavaScript",
  "Playwright",
  "Postgres",
  "Docker",
  "webhook",
  "Claude",
  "Codex",
  "worktree",
  "frontend",
  "backend",
  "refactor",
  "nightly",
  "sidebar",
  "OAuth",
  "localhost",
  "Tailwind",
  "Next.js",
  "JSON",
  "APK",
  "pull request",
  "auth token",
  "screenshot",
  "dark mode",
];

const MAX_PROJECTS = 50;

/** The phrases TinyASR favours: coding words, and the names of the person's projects. */
export function speechPhrases(projectTitles: ReadonlyArray<string>): string[] {
  const titles = projectTitles
    // "IndiaShipments" and "my-app" are said as separate words.
    .map((title) =>
      title
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/[^\p{L}\p{N}.']+/gu, " ")
        .trim(),
    )
    .filter((title) => title.length > 2);
  return [...new Set([...CODING_PHRASES, ...[...new Set(titles)].slice(0, MAX_PROJECTS)])];
}
