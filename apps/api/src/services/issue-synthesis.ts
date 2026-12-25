import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type {
  NielsenSeverity,
  ReplayNoteDto,
  StudyIssueDto,
  StudyIssueEvidenceDto,
  StudyIssueStatus,
  UnclusteredFindingDto,
} from '@utest/shared';
import { db } from '../db/index.js';
import {
  missionResults,
  missions,
  replayChunks,
  replayNotes,
  sessions,
  studyIssues,
} from '../db/schema.js';

export function formatOffsetClock(offsetMs: number): string {
  const totalSec = Math.max(0, Math.floor(offsetMs / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function getFirstEventTimestampsBySession(
  sessionIds: string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (sessionIds.length === 0) return map;

  const rows = await db
    .select({
      sessionId: replayChunks.sessionId,
      minTs: sql<number>`MIN(${replayChunks.firstTimestampMs})`,
    })
    .from(replayChunks)
    .where(inArray(replayChunks.sessionId, sessionIds))
    .groupBy(replayChunks.sessionId);

  for (const r of rows) {
    if (r.minTs !== null && r.minTs !== undefined) {
      map.set(r.sessionId, Number(r.minTs));
    }
  }
  return map;
}

export interface StudyIssuesPreloadedData {
  missions?: { id: string; orderIndex: number; title: string }[];
  sessions?: { id: string; participantSeq: number | null }[];
  missionResults?: {
    id: string;
    sessionId: string;
    missionId: string;
    usabilityIssue: string;
    researcherNote: string;
  }[];
}

export async function getStudyIssuesWithEvidence(
  studyId: string,
  preloaded?: StudyIssuesPreloadedData,
): Promise<{
  issues: StudyIssueDto[];
  unclusteredFindings: UnclusteredFindingDto[];
}> {
  const [studyMissions, issueRows, noteRows, studySessions] = await Promise.all([
    preloaded?.missions
      ? Promise.resolve(preloaded.missions)
      : db
          .select({ id: missions.id, orderIndex: missions.orderIndex, title: missions.title })
          .from(missions)
          .where(eq(missions.studyId, studyId))
          .orderBy(asc(missions.orderIndex)),
    db
      .select()
      .from(studyIssues)
      .where(eq(studyIssues.studyId, studyId))
      .orderBy(desc(studyIssues.severity), desc(studyIssues.createdAt)),
    db
      .select()
      .from(replayNotes)
      .where(eq(replayNotes.studyId, studyId))
      .orderBy(asc(replayNotes.timestampMs)),
    preloaded?.sessions
      ? Promise.resolve(preloaded.sessions)
      : db
          .select({ id: sessions.id, participantSeq: sessions.participantSeq })
          .from(sessions)
          .where(
            and(
              eq(sessions.studyId, studyId),
              eq(sessions.isPreview, false),
              eq(sessions.excludedFromStats, false),
            ),
          ),
  ]);

  const missionMap = new Map(studyMissions.map((m) => [m.id, m]));
  const sessionSeqMap = new Map(studySessions.map((s) => [s.id, s.participantSeq]));
  const sessionIds = studySessions.map((s) => s.id);
  const totalRespondents = studySessions.length;
  const firstTsBySession = await getFirstEventTimestampsBySession(sessionIds);

  const mrRows =
    sessionIds.length > 0
      ? preloaded?.missionResults
        ? preloaded.missionResults.map((r) => ({
            resultId: r.id,
            sessionId: r.sessionId,
            missionId: r.missionId,
            usabilityIssue: r.usabilityIssue,
            researcherNote: r.researcherNote,
          }))
        : await db
            .select({
              resultId: missionResults.id,
              sessionId: missionResults.sessionId,
              missionId: missionResults.missionId,
              usabilityIssue: missionResults.usabilityIssue,
              researcherNote: missionResults.researcherNote,
            })
            .from(missionResults)
            .where(inArray(missionResults.sessionId, sessionIds))
      : [];

  const affectedByTitle = new Map<string, Set<string>>();
  for (const r of mrRows) {
    const norm = r.usabilityIssue.trim().toLowerCase();
    if (!norm) continue;
    const set = affectedByTitle.get(norm) ?? new Set<string>();
    set.add(r.sessionId);
    affectedByTitle.set(norm, set);
  }

  const evidenceByIssue = new Map<string, StudyIssueEvidenceDto[]>();
  for (const n of noteRows) {
    if (!n.issueId) continue;
    const seq = sessionSeqMap.get(n.sessionId);
    if (seq === undefined) continue; // skip deleted, preview, or excluded sessions
    const firstTs = firstTsBySession.get(n.sessionId) ?? n.timestampMs;
    const offsetMs = Math.max(0, n.timestampMs - firstTs);
    const m = n.missionId ? missionMap.get(n.missionId) : undefined;
    const list = evidenceByIssue.get(n.issueId) ?? [];
    list.push({
      noteId: n.id,
      sessionId: n.sessionId,
      participantCode: `R${seq ?? '?'}`,
      missionOrderIndex: m?.orderIndex ?? null,
      timestampMs: n.timestampMs,
      offsetMs,
      note: n.note,
      tag: n.tag,
    });
    evidenceByIssue.set(n.issueId, list);
  }

  const issues: StudyIssueDto[] = issueRows.map((issue) => {
    const m = issue.missionId ? missionMap.get(issue.missionId) : undefined;
    const evidence = evidenceByIssue.get(issue.id) ?? [];
    const affectedSessions = new Set<string>();
    for (const ev of evidence) affectedSessions.add(ev.sessionId);
    const matchingMr = affectedByTitle.get(issue.title.trim().toLowerCase());
    if (matchingMr) {
      for (const sid of matchingMr) affectedSessions.add(sid);
    }
    const affectedParticipantCodes = Array.from(affectedSessions)
      .map((sid) => ({ sid, seq: sessionSeqMap.get(sid) ?? Number.MAX_SAFE_INTEGER }))
      .sort((a, b) => a.seq - b.seq)
      .map(({ seq }) => `R${seq === Number.MAX_SAFE_INTEGER ? '?' : seq}`);
    const affectedRespondentCount = affectedSessions.size;
    const affectedPct =
      totalRespondents > 0 ? Math.round((affectedRespondentCount / totalRespondents) * 1000) / 10 : 0;

    return {
      id: issue.id,
      studyId: issue.studyId,
      missionId: issue.missionId,
      missionOrderIndex: m?.orderIndex ?? null,
      missionTitle: m?.title ?? null,
      title: issue.title,
      description: issue.description,
      recommendation: issue.recommendation ?? '',
      severity: Math.max(0, Math.min(4, issue.severity)) as NielsenSeverity,
      status: (issue.status as StudyIssueStatus) || 'open',
      tag: issue.tag,
      evidenceCount: evidence.length,
      affectedRespondentCount,
      totalRespondents,
      affectedPct,
      affectedParticipantCodes,
      evidence,
      createdAt: issue.createdAt.toISOString(),
      updatedAt: issue.updatedAt.toISOString(),
    };
  });

  const existingTitleSet = new Set(issueRows.map((i) => i.title.trim().toLowerCase()));
  const unclusteredFindings: UnclusteredFindingDto[] = [];

  if (sessionIds.length > 0) {
    for (const r of mrRows) {
      const label = r.usabilityIssue.trim();
      if (!label) continue;
      if (existingTitleSet.has(label.toLowerCase())) continue;
      const m = missionMap.get(r.missionId);
      if (!m) continue;
      const seq = sessionSeqMap.get(r.sessionId);
      unclusteredFindings.push({
        resultId: r.resultId,
        sessionId: r.sessionId,
        participantCode: `R${seq ?? '?'}`,
        missionId: r.missionId,
        missionOrderIndex: m.orderIndex,
        missionTitle: m.title,
        usabilityIssue: label,
        researcherNote: r.researcherNote.trim(),
      });
    }
    unclusteredFindings.sort((a, b) => a.missionOrderIndex - b.missionOrderIndex);
  }

  return { issues, unclusteredFindings };
}

export async function getSessionReplayNotes(
  studyId: string,
  sessionId: string,
  participantCode: string,
  firstEventTs: number,
  preloaded?: {
    missions?: { id: string; orderIndex: number; title: string }[];
    issues?: { id: string; title: string; severity: number }[];
  },
): Promise<ReplayNoteDto[]> {
  const [noteRows, studyMissions, issueRows] = await Promise.all([
    db
      .select()
      .from(replayNotes)
      .where(and(eq(replayNotes.studyId, studyId), eq(replayNotes.sessionId, sessionId)))
      .orderBy(asc(replayNotes.timestampMs), asc(replayNotes.createdAt)),
    preloaded?.missions
      ? Promise.resolve(preloaded.missions)
      : db
          .select({ id: missions.id, orderIndex: missions.orderIndex, title: missions.title })
          .from(missions)
          .where(eq(missions.studyId, studyId)),
    preloaded?.issues
      ? Promise.resolve(preloaded.issues)
      : db
          .select({ id: studyIssues.id, title: studyIssues.title, severity: studyIssues.severity })
          .from(studyIssues)
          .where(eq(studyIssues.studyId, studyId)),
  ]);

  const missionMap = new Map(studyMissions.map((m) => [m.id, m]));
  const issueMap = new Map(issueRows.map((i) => [i.id, i]));

  return noteRows.map((n) => {
    const m = n.missionId ? missionMap.get(n.missionId) : undefined;
    const iss = n.issueId ? issueMap.get(n.issueId) : undefined;
    const baseTs = firstEventTs > 0 ? firstEventTs : n.timestampMs;
    return {
      id: n.id,
      studyId: n.studyId,
      sessionId: n.sessionId,
      participantCode,
      missionId: n.missionId,
      missionOrderIndex: m?.orderIndex ?? null,
      missionTitle: m?.title ?? null,
      issueId: n.issueId,
      issueTitle: iss?.title ?? null,
      issueSeverity: iss ? (Math.max(0, Math.min(4, iss.severity)) as NielsenSeverity) : null,
      timestampMs: n.timestampMs,
      offsetMs: Math.max(0, n.timestampMs - baseTs),
      note: n.note,
      tag: n.tag,
      createdAt: n.createdAt.toISOString(),
    };
  });
}
