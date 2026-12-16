export const SKILL_CHIP_ICON_SVG = `<svg width="100%" height="100%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`;

export function middleTruncateAttachmentName(name: string, maxCharacters = 36): string {
  const characters = Array.from(name);
  if (characters.length <= maxCharacters) return name;
  if (maxCharacters <= 0) return "";
  if (maxCharacters === 1) return "…";
  const available = maxCharacters - 1;
  const suffixLength = Math.min(available - 1, available >= 18 ? 14 : Math.ceil(available / 2));
  const prefixLength = available - suffixLength;
  const suffix = suffixLength === 0 ? "" : characters.slice(-suffixLength).join("");
  return `${characters.slice(0, prefixLength).join("")}…${suffix}`;
}

/**
 * Fork: a file chip's label as the part that may be cut and the end that always shows: the
 * extension and the few characters before it, so "checkout-revision-2.pdf" can read "che…n-2.pdf".
 */
export function splitAttachmentNameTail(name: string): readonly [head: string, tail: string] {
  const characters = Array.from(name);
  if (characters.length <= 8) return [name, ""];
  const dot = name.lastIndexOf(".");
  const extensionLength =
    dot > 0 && name.length - dot <= 8 ? Array.from(name.slice(dot)).length : 0;
  const tailLength = Math.min(characters.length - 1, extensionLength + (extensionLength ? 3 : 4));
  return [
    characters.slice(0, -tailLength).join(""),
    characters.slice(-tailLength).join(""),
  ] as const;
}
