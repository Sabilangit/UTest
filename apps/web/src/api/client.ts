import type {
  MissionGuardrailConfig,
  MissionSuccessType,
  ProfileFieldDef,
  ScreeningRule,
  SegmentQuota,
  PrototypeConfig,
  StudyDevicePolicy,
  StudyStatus,
  StudyTargetType,
  SurveyQuestionType,
} from '@utest/shared';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data?.error?.code ?? 'INTERNAL_ERROR';
    const message = data?.error?.message ?? 'Permintaan gagal diproses.';
    throw new ApiError(res.status, code, message);
  }
  return data as T;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface StudyListItem {
  id: string;
  shortCode: string;
  title: string;
  description: string;
  projectName?: string;
  isArchived?: boolean;
  baseUrl: string;
  targetType?: StudyTargetType;
  prototypeConfig?: PrototypeConfig | null;
  status: StudyStatus;
  maxRespondents: number | null;
  verifiedAt: string | null;
  missionCount?: number;
  openIssueCount?: number;
  firstScreenImageUrl?: string | null;
  lastResponseAt?: string | null;
  sessionCount: number;
  completedCount: number;
  completionRate: number;
  avgSusScore: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MissionItem {
  id: string;
  studyId: string;
  orderIndex: number;
  title: string;
  contextText: string;
  instruction: string;
  hintText: string;
  guardrailConfig: MissionGuardrailConfig;
  startUrl: string;
  successType: MissionSuccessType;
  successValue: string;
  postSeqEnabled: boolean;
  postSeqPrompt: string;
  postTextEnabled: boolean;
  postTextPrompt: string;
}

export interface SurveyQuestionItem {
  id: string;
  studyId: string;
  orderIndex: number;
  questionType: SurveyQuestionType;
  prompt: string;
  options: string[];
  isRequired: boolean;
}

export interface StudyDetail {
  id: string;
  userId: string;
  shortCode: string;
  title: string;
  description: string;
  projectName?: string;
  isArchived?: boolean;
  baseUrl: string;
  targetOrigin: string;
  targetType?: StudyTargetType;
  prototypeConfig?: PrototypeConfig | null;
  status: StudyStatus;
  maxRespondents: number | null;
  welcomeTitle: string;
  welcomeMessage: string;
  collectParticipantName: boolean;
  profileFields: ProfileFieldDef[];
  screeningRules?: ScreeningRule[];
  segmentQuota?: SegmentQuota | null;
  thankYouTitle: string;
  thankYouMessage: string;
  demoAccountEnabled: boolean;
  demoAccountLabel: string;
  demoAccountEmail: string;
  demoAccountPassword: string;
  demoAccountNote: string;
  enableClickTracking: boolean;
  enableSessionReplay: boolean;
  enableSus: boolean;
  enableWarmup?: boolean;
  consentEnabled?: boolean;
  consentText?: string;
  devicePolicy?: StudyDevicePolicy;
  oneResponsePerDevice?: boolean;
  verifiedAt: string | null;
  previewRunAt: string | null;
  missions: MissionItem[];
  surveyQuestions: SurveyQuestionItem[];
  snippets: {
    html: string;
    nextjs: string;
  };
  shareUrl: string;
}
