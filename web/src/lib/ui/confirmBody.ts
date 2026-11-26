/**
 * A confirm body cut at its `{name}` tokens: the text, and the pictures it
 * names (Confirm.svelte draws `{gold}` as `icons.gold`). A token with no icon
 * stays as its text, so a missing picture never eats a word.
 */
export type ConfirmPart = { text: string } | { icon: string };

export function confirmBodyParts(body: string, icons: Readonly<Record<string, string>> = {}): ConfirmPart[] {
  return body.split(/(\{\w+\})/).filter(Boolean).map((part) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return key && icons[key] ? { icon: icons[key] } : { text: part };
  });
}
