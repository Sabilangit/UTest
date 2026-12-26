import type {
  ProfileFieldDef,
  SegmentCrossTabGroup,
  StudyIssueDto,
  TaskScenarioRow,
  UsabilityMetricsSummary,
} from '@utest/shared';
import type { CustomSurveySummary, SusAndProfileProps } from '../components/SusReportTables.js';
import type { TaskTableData } from '../components/TaskReportTables.js';

export interface PrintReportData {
  study: {
    id: string;
    title: string;
    description?: string;
    baseUrl: string;
    targetType?: 'web' | 'prototype';
    profileFields: ProfileFieldDef[];
  };
  narrativeSummary: string;
  profiles: SusAndProfileProps['profiles'];
  taskScenarios?: TaskScenarioRow[];
  usabilityMetrics?: UsabilityMetricsSummary;
  tasks: TaskTableData[];
  sus: SusAndProfileProps['sus'];
  customSurvey?: CustomSurveySummary[];
  issues?: StudyIssueDto[];
  crossTabs?: SegmentCrossTabGroup[];
}

export interface PrintAnalyticsData {
  analytics: {
    totalSessions: number;
    completedCount: number;
    overallCompletionRate: number;
    avgTaskDurationSec: number;
    usabilityMetrics?: UsabilityMetricsSummary;
    funnel: {
      orderIndex: number;
      title: string;
      totalAttempts: number;
      unassistedSuccess: number;
      assistedSuccess: number;
      giveUp: number;
      dropOff: number;
    }[];
  };
}

export type ReportFormatMode = 'executive' | 'academic' | 'summary';
export type ReportMarginPreset = 'standard' | 'kampus_4433';

export interface ReportHeatmapPoint {
  xPct: number;
  yPct: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
}

export interface ReportTaskVisual {
  missionId: string;
  orderIndex: number;
  title: string;
  surfaceLabel: string;
  imageUrl: string;
  width: number;
  height: number;
  totalClicks: number;
  issueClicks: number;
  points: ReportHeatmapPoint[];
}

export interface AcademicAuthor {
  name: string;
  id: string;
}

export interface AcademicReportMeta {
  reportTitle: string;
  groupName: string;
  authorsText: string;
  supervisorLabel: string;
  supervisorName: string;
  institutionLines: string;
  reportDate: string;
  logoDataUrl: string;
  backgroundText: string;
  introductionText: string;
  conclusionText: string;
  taskObjectives: Record<string, string>;
  marginPreset: ReportMarginPreset;
  includeReferences: boolean;
  includeStatistics: boolean;
  includeHeatmapThumbnails: boolean;
}

export const HINT_LABEL: Record<string, string> = {
  none: 'Tidak',
  manual: 'Hint Manual',
  auto_strict_guard: 'Auto: Salah Klik',
  auto_friction: 'Auto: Friksi',
  auto_off_path: 'Auto: Nyasar',
};

export function createDefaultAcademicMeta(studyTitle: string): AcademicReportMeta {
  const today = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const normalizedTitle = studyTitle.trim();
  const reportTitle = /^evaluasi\s+ui\/ux\b/i.test(normalizedTitle)
    ? `${normalizedTitle}\ndengan Usability Testing dan System Usability Scale (SUS)`
    : `Evaluasi UI/UX ${normalizedTitle}\ndengan Usability Testing dan System Usability Scale (SUS)`;
  return {
    reportTitle,
    groupName: '',
    authorsText: '',
    supervisorLabel: 'Dosen Pengampu:',
    supervisorName: '',
    institutionLines: '',
    reportDate: today,
    logoDataUrl: '',
    backgroundText: '',
    introductionText: '',
    conclusionText: '',
    taskObjectives: {},
    marginPreset: 'standard',
    includeReferences: true,
    includeStatistics: true,
    includeHeatmapThumbnails: true,
  };
}

function getStorageKey(studyId: string): string {
  return `utest_academic_report_meta:${studyId}`;
}

export function loadAcademicMeta(studyId: string, studyTitle: string): AcademicReportMeta {
  const fallback = createDefaultAcademicMeta(studyTitle);
  if (!studyId || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(getStorageKey(studyId));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AcademicReportMeta>;
    return {
      ...fallback,
      ...parsed,
      taskObjectives:
        parsed.taskObjectives && typeof parsed.taskObjectives === 'object'
          ? parsed.taskObjectives
          : {},
    };
  } catch {
    return fallback;
  }
}

export function saveAcademicMeta(studyId: string, meta: AcademicReportMeta): void {
  if (!studyId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(studyId), JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors (e.g. large logo)
  }
}

export function parseAcademicAuthors(authorsText: string): AcademicAuthor[] {
  return authorsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      if (line.includes('|')) {
        const [namePart, ...rest] = line.split('|');
        return {
          name: (namePart ?? '').trim(),
          id: rest.join('|').trim(),
        };
      }
      const parenMatch = line.match(/^(.+?)\s*\(([^()]+)\)$/);
      if (parenMatch) {
        return {
          name: parenMatch[1].trim(),
          id: parenMatch[2].trim(),
        };
      }
      return { name: line, id: '' };
    })
    .filter((a) => a.name.length > 0);
}

export function fmtDec(val: number | null | undefined, digits = 2, comma = true): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const fixed = val.toFixed(digits);
  return comma ? fixed.replace('.', ',') : fixed;
}

export function formatOffsetMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatMissionStatusLabel(status: string): string {
  if (status === 'success') return 'Sukses';
  if (status === 'give_up') return 'Menyerah';
  if (status === 'drop_off') return 'Drop-off';
  return 'Berjalan';
}
