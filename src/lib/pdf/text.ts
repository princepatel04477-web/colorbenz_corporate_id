/** Characters the built-in PDF fonts have outside Latin-1 (WinAnsiEncoding). */
const WIN_ANSI_EXTRA: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87,
  "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91,
  "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98,
  "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

function winAnsiCode(char: string): number | null {
  const code = char.codePointAt(0) ?? 0;
  if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
    return code;
  }
  return WIN_ANSI_EXTRA[char] ?? null;
}

/** Characters in `text` that the card fonts cannot print, without repeats. */
export function unprintableCharacters(text: string): string[] {
  const chars = Array.from(new Set(Array.from(text.normalize("NFC"))));
  return chars.filter((char) => winAnsiCode(char) === null);
}

/** Text for a PDF string, one Latin-1 character per byte. */
export function escapePdfText(text: string): string {
  return Array.from(text.normalize("NFC"))
    .map((char) => {
      const code = winAnsiCode(char);
      if (code === null) return "?";
      if (char === "\\" || char === "(" || char === ")") return `\\${char}`;
      return String.fromCharCode(code);
    })
    .join("");
}
