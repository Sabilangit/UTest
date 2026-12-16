export async function copyTableToClipboard(
  headers: string[],
  rows: (string | number)[][],
): Promise<void> {
  const tsv = [
    headers.join('\t'),
    ...rows.map((r) => r.map((c) => String(c ?? '').replace(/\t|\n/g, ' ')).join('\t')),
  ].join('\n');
  await navigator.clipboard.writeText(tsv);
}
