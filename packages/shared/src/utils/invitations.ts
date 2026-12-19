import type { InviteSource } from '../types/index.js';

export function normalizeInviteSource(source: unknown): InviteSource {
  return source === 'whatsapp' || source === 'qr' ? source : 'direct';
}

export function inviteUrl(shareUrl: string, source: InviteSource): string {
  const url = new URL(shareUrl);
  if (source === 'direct') url.searchParams.delete('src');
  else url.searchParams.set('src', source);
  return url.toString();
}
