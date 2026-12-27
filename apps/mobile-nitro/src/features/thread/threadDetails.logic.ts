/** The pop-up's text: the whole thread name, then one line for each detail that is known. */
export function threadDetailsText(
  title: string,
  details: ReadonlyArray<readonly [label: string, value: string | null | undefined]>,
): string {
  const lines = details.flatMap(([label, value]) => (value ? [`${label}: ${value}`] : []));
  return lines.length === 0 ? title : `${title}\n\n${lines.join("\n")}`;
}
