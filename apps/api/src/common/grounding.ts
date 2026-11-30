function addNumber(value: unknown, out: Set<string>) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.add(String(value));
    return;
  }
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value))
    out.add(value);
}

export function collectNumbers(value: unknown, out: Set<string>) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectNumbers(item, out));
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach((item) =>
      collectNumbers(item, out),
    );
    return;
  }
  addNumber(value, out);
}

export function numbersInText(text: string): string[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((item) =>
    item.replace(/,/g, ''),
  );
}

export function ungroundedNumbers(
  answer: string,
  question: string,
  toolResults: unknown[],
): string[] {
  const allowed = new Set<string>();
  toolResults.forEach((result) => collectNumbers(result, allowed));
  numbersInText(question).forEach((item) => allowed.add(item));
  for (const value of [...allowed]) {
    if (value.includes('.')) allowed.add(value.replace(/\.0+$/, ''));
  }
  const stripped = answer.replace(/\d{4}-\d{2}-\d{2}/g, ' ');
  return numbersInText(stripped).filter((item) => {
    const bare = item.replace(/\.0+$/, '');
    return !allowed.has(item) && !allowed.has(bare);
  });
}
