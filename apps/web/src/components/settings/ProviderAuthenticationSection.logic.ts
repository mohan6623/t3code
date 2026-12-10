// Fork: helpers for the in-app Claude sign-in (see apps/server/src/provider/claudeLoginAuth.ts).

/** ESC ] 8 ; params ; target ST. Claude prints its sign-in link as one of these. */
const OSC8_LINK = /\u001b\]8;[^;\u0007\u001b]*;([^\u0007\u001b]*)(?:\u0007|\u001b\\)/g;
const OSC = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
const CSI = /\u001b\[[0-?]*[ -/]*([@-~])/g;
const SHORT_ESCAPE = /\u001b[@-Z\\-_]/g;
const URL_TEXT = /^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/;
/** Narrower rows are not a terminal edge, so a link there ends where it stops. */
const MIN_WRAPPED_ROW = 40;

/** Visible text of terminal output. Cursor moves become line breaks, so redrawn lines do not run together. */
function terminalText(output: string): string {
  return output
    .replace(OSC, "")
    .replace(CSI, (_sequence, final: string) =>
      final === "C" ? " " : "ABEFGHJdf".includes(final) ? "\n" : "",
    )
    .replace(SHORT_ESCAPE, "")
    .replace(/\r\n?/g, "\n");
}

/**
 * The last https link in sign-in terminal output. A link wrapped onto the
 * following lines (each line only link text, no spaces) is joined back.
 */
export function findTerminalSignInUrl(output: string): string | null {
  const hyperlinks = [...output.matchAll(OSC8_LINK)]
    .map((match) => match[1] ?? "")
    .filter((target) => target.startsWith("https://"));
  if (hyperlinks.length > 0) return hyperlinks.at(-1)!;

  const lines = terminalText(output).split("\n");
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]!;
    const start = line.lastIndexOf("https://");
    if (start < 0) continue;
    const rest = line.slice(start);
    let url = rest.split(/\s/, 1)[0]!;
    // The link ran to the edge of the terminal, so it may go on below.
    let wrapped = url.length === rest.trimEnd().length && line.trimEnd().length >= MIN_WRAPPED_ROW;
    for (let next = index + 1; wrapped && next < lines.length; next++) {
      const piece = lines[next]!.trim();
      if (!URL_TEXT.test(piece)) break;
      url += piece;
      wrapped = lines[next]!.trimEnd().length >= lines[next - 1]!.trimEnd().length;
    }
    return url.replace(/[.,;:!?'")\]>]+$/, "");
  }
  return null;
}
