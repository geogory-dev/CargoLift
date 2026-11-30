export function encodeCursor(firstSeen: string, id: string): string {
  return Buffer.from(`${firstSeen}|${id}`, 'utf8').toString('base64url');
}

export function decodeCursor(
  cursor: string,
): { firstSeen: string; id: string } | null {
  try {
    const text = Buffer.from(cursor, 'base64url').toString('utf8');
    const split = text.indexOf('|');
    if (split <= 0) return null;
    const firstSeen = text.slice(0, split);
    const id = text.slice(split + 1);
    if (!firstSeen || !id) return null;
    return { firstSeen, id };
  } catch {
    return null;
  }
}
