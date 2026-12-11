// Fork: the classic and redesign apps share one T3 home but each knows settings the other
// does not. A save writes only the settings its build knows, so the rest of the stored file
// is carried over unchanged instead of being dropped.
export function keepUnknownSettings(
  written: Readonly<Record<string, unknown>>,
  stored: unknown,
  known: ReadonlySet<string>,
): Record<string, unknown> {
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return { ...written };
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(stored)) {
    if (!known.has(key) && !Object.hasOwn(written, key)) kept[key] = value;
  }
  return { ...kept, ...written };
}
