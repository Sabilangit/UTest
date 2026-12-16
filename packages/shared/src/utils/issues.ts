import type { AutoIssueFlagInput } from '../types/index.js';

export function buildAutoIssueFlags(input: AutoIssueFlagInput): string[] {
  const flags: string[] = [];

  if (input.usedHint) {
    switch (input.hintSource) {
      case 'manual':
        flags.push('Hint Manual');
        break;
      case 'auto_strict_guard':
        flags.push('Auto-Hint: Salah Klik');
        break;
      case 'auto_friction':
        flags.push('Auto-Hint: Friksi');
        break;
      case 'auto_off_path':
        flags.push('Auto-Hint: Nyasar URL');
        break;
      default:
        flags.push('Hint Manual');
        break;
    }
  }

  if (input.wrongClickCount >= 1) {
    flags.push(`Salah Klik (${input.wrongClickCount}x)`);
  }

  if (input.offPathCount >= 1) {
    flags.push(`Nyasar Halaman (${input.offPathCount}x)`);
  }

  if (input.rageClickCount >= 1) {
    flags.push(`Rage Click (${input.rageClickCount}x)`);
  }

  if (input.deadClickCount >= 2) {
    flags.push(`Dead Click (${input.deadClickCount}x)`);
  }

  if (input.status === 'give_up') {
    flags.push('Menyerah');
  } else if (input.status === 'drop_off') {
    flags.push('Drop-off');
  }

  if (input.seqScore !== null && input.seqScore <= 2) {
    flags.push('Skor Kemudahan Rendah');
  }

  return flags;
}
