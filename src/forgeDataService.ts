import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import {
  appendLedgerEntry,
  buildSeedLedgers,
  certifyContainerVgm,
  evaluateStowageGate,
  exportDepartureBriefAdf,
  issueDepartureClearance,
  relocateContainer,
  stabilizeReeferPower,
  traceCargoImpact,
  verifyCustomsAndSeal,
  verifyLedgerChain
} from './engine/portCustomsEngine';
import { APPROVER_DIRECTORY, cloneVoyages, findVoyageByKeyOrId } from './engine/fixtures';
import type {
  DepartureLedgerEntry,
  IssueClearanceInput,
  LedgerVerificationResult,
  StowageGateEvaluation,
  TeamworkCargoImpactGraph,
  VesselBay,
  VesselRowIndex,
  VesselTier,
  VesselVoyageSnapshot,
  VgmMethod,
  WorkspaceState
} from './engine/types';

const KVS_VOYAGES_KEY = 'portcustoms:voyages:v1';
const ledgerStorageKey = (vesselId: string): string => `portcustoms:ledger:${vesselId}:v1`;

export async function loadVoyagesAndLedgers(): Promise<{
  snapshots: VesselVoyageSnapshot[];
  ledgers: Record<string, DepartureLedgerEntry[]>;
}> {
  let snapshots: VesselVoyageSnapshot[] = cloneVoyages();
  try {
    const stored = await kvs.get<VesselVoyageSnapshot[]>(KVS_VOYAGES_KEY);
    if (Array.isArray(stored) && stored.length > 0) {
      snapshots = stored;
    } else {
      await kvs.set(KVS_VOYAGES_KEY, snapshots);
    }
  } catch {
    // Graceful fallback outside Forge KVS runtime
  }

  const defaults = buildSeedLedgers(snapshots);
  const ledgers: Record<string, DepartureLedgerEntry[]> = {};

  for (const snapshot of snapshots) {
    try {
      const storedLedger = await kvs.get<DepartureLedgerEntry[]>(
        ledgerStorageKey(snapshot.vesselId)
      );
      if (Array.isArray(storedLedger) && storedLedger.length > 0) {
        ledgers[snapshot.vesselId] = storedLedger;
      } else {
        ledgers[snapshot.vesselId] = defaults[snapshot.vesselId] ?? [];
        await kvs.set(ledgerStorageKey(snapshot.vesselId), ledgers[snapshot.vesselId]);
      }
    } catch {
      ledgers[snapshot.vesselId] = defaults[snapshot.vesselId] ?? [];
    }
  }

  return { snapshots, ledgers };
}

export async function persistVoyageAndLedger(
  updatedSnapshot: VesselVoyageSnapshot,
  updatedLedger: DepartureLedgerEntry[],
  allSnapshots: VesselVoyageSnapshot[]
): Promise<VesselVoyageSnapshot[]> {
  const nextSnapshots = allSnapshots.map((s) =>
    s.vesselId === updatedSnapshot.vesselId ? updatedSnapshot : s
  );
  try {
    await kvs.set(KVS_VOYAGES_KEY, nextSnapshots);
    await kvs.set(ledgerStorageKey(updatedSnapshot.vesselId), updatedLedger);
  } catch {
    // Graceful fallback outside Forge KVS runtime
  }
  return nextSnapshots;
}

export async function enrichVoyageFromJira(
  snapshot: VesselVoyageSnapshot,
  issueKey?: string | null
): Promise<VesselVoyageSnapshot> {
  if (!issueKey) return snapshot;
  try {
    const response = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) return snapshot;
    const issueJson = (await response.json()) as {
      key?: string;
      fields?: { project?: { key?: string } };
    };
    return {
      ...snapshot,
      jiraIssueKey: issueJson.key ?? snapshot.jiraIssueKey,
      projectKey: issueJson.fields?.project?.key ?? snapshot.projectKey
    };
  } catch {
    return snapshot;
  }
}

export async function buildForgeWorkspaceState(options: {
  voyageOrIssueKey?: string;
  issueKey?: string | null;
  projectKey?: string | null;
}): Promise<WorkspaceState> {
  const { snapshots, ledgers } = await loadVoyagesAndLedgers();
  const targetKey = options.voyageOrIssueKey ?? options.issueKey ?? 'PORT-418';
  const baseActive = findVoyageByKeyOrId(snapshots, targetKey);
  const enrichedActive = await enrichVoyageFromJira(baseActive, options.issueKey);

  const resolvedSnapshots = snapshots.map((s) =>
    s.vesselId === enrichedActive.vesselId ? enrichedActive : s
  );

  const evaluations: Record<string, StowageGateEvaluation> = {};
  const impactGraphs: Record<string, TeamworkCargoImpactGraph> = {};
  const ledgerVerifications: Record<string, LedgerVerificationResult> = {};

  for (const snapshot of resolvedSnapshots) {
    const ledger = ledgers[snapshot.vesselId] ?? [];
    const verification = verifyLedgerChain(ledger);
    const evaluation = evaluateStowageGate(snapshot, verification.valid);
    evaluations[snapshot.vesselId] = evaluation;
    impactGraphs[snapshot.vesselId] = traceCargoImpact(snapshot, evaluation);
    ledgerVerifications[snapshot.vesselId] = verification;
  }

  return {
    mode: 'forge-live',
    activeVesselId: enrichedActive.vesselId,
    activeIssueKey: options.issueKey ?? null,
    activeProjectKey: options.projectKey ?? null,
    snapshots: resolvedSnapshots,
    evaluations,
    impactGraphs,
    ledgers,
    ledgerVerifications,
    approverDirectory: APPROVER_DIRECTORY
  };
}

export async function persistContainerRelocation(params: {
  voyageOrIssueKey: string;
  containerId: string;
  targetBay?: VesselBay;
  targetRow?: VesselRowIndex;
  targetTier?: VesselTier;
  actorName?: string;
}) {
  const { snapshots, ledgers } = await loadVoyagesAndLedgers();
  const snapshot = findVoyageByKeyOrId(snapshots, params.voyageOrIssueKey);
  const existingLedger = ledgers[snapshot.vesselId] ?? [];
  const result = relocateContainer(snapshot, existingLedger, params);
  if (!result.ok) return result;
  await persistVoyageAndLedger(result.snapshot, result.ledger, snapshots);
  return result;
}

export async function persistVgmCertification(params: {
  voyageOrIssueKey: string;
  containerId: string;
  verifiedMassKg?: number;
  method?: VgmMethod;
  certificateRef?: string;
  signatory?: string;
}) {
  const { snapshots, ledgers } = await loadVoyagesAndLedgers();
  const snapshot = findVoyageByKeyOrId(snapshots, params.voyageOrIssueKey);
  const existingLedger = ledgers[snapshot.vesselId] ?? [];
  const result = certifyContainerVgm(snapshot, existingLedger, params);
  if (!result.ok) return result;
  await persistVoyageAndLedger(result.snapshot, result.ledger, snapshots);
  return result;
}

export async function persistReeferStabilization(params: {
  voyageOrIssueKey: string;
  containerId: string;
  actorName?: string;
}) {
  const { snapshots, ledgers } = await loadVoyagesAndLedgers();
  const snapshot = findVoyageByKeyOrId(snapshots, params.voyageOrIssueKey);
  const existingLedger = ledgers[snapshot.vesselId] ?? [];
  const result = stabilizeReeferPower(snapshot, existingLedger, params);
  if (!result.ok) return result;
  await persistVoyageAndLedger(result.snapshot, result.ledger, snapshots);
  return result;
}

export async function persistCustomsSealVerification(params: {
  voyageOrIssueKey: string;
  containerId: string;
  newSealNumber?: string;
  actorName?: string;
}) {
  const { snapshots, ledgers } = await loadVoyagesAndLedgers();
  const snapshot = findVoyageByKeyOrId(snapshots, params.voyageOrIssueKey);
  const existingLedger = ledgers[snapshot.vesselId] ?? [];
  const result = verifyCustomsAndSeal(snapshot, existingLedger, params);
  if (!result.ok) return result;
  await persistVoyageAndLedger(result.snapshot, result.ledger, snapshots);
  return result;
}

export async function persistDepartureClearance(
  input: IssueClearanceInput & { postJiraComment?: boolean }
) {
  const { snapshots, ledgers } = await loadVoyagesAndLedgers();
  const snapshot = findVoyageByKeyOrId(snapshots, input.voyageOrIssueKey);
  const existingLedger = ledgers[snapshot.vesselId] ?? [];
  const result = issueDepartureClearance(snapshot, existingLedger, input);
  if (!result.ok) return result;

  await persistVoyageAndLedger(result.snapshot, result.ledger, snapshots);

  if (input.postJiraComment) {
    try {
      const impact = traceCargoImpact(result.snapshot, result.evaluation);
      const adfBody = exportDepartureBriefAdf(
        result.snapshot,
        result.evaluation,
        impact,
        result.ledger,
        result.verification
      );
      await api
        .asApp()
        .requestJira(route`/rest/api/3/issue/${result.snapshot.jiraIssueKey}/comment`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ body: adfBody })
        });
    } catch {
      // Best-effort Jira comment outside live Jira context
    }
  }

  return result;
}

export async function recordJiraTriggerAudit(issueKey: string): Promise<{
  vesselId: string;
  jiraIssueKey: string;
  verdict: string;
  ledgerHash: string;
}> {
  const { snapshots, ledgers } = await loadVoyagesAndLedgers();
  const snapshot = findVoyageByKeyOrId(snapshots, issueKey);
  const existingLedger = ledgers[snapshot.vesselId] ?? [];
  const verification = verifyLedgerChain(existingLedger);
  const evaluation = evaluateStowageGate(snapshot, verification.valid);

  const nextLedger = appendLedgerEntry(existingLedger, {
    vesselId: snapshot.vesselId,
    jiraIssueKey: snapshot.jiraIssueKey,
    timestamp: new Date().toISOString(),
    eventType: 'JIRA_TRIGGER_AUDIT',
    actorSummary: 'Forge Issue Trigger',
    summary: `Automated Jira issue trigger re-audited ${snapshot.vesselName} (${snapshot.voyageNumber}) -> ${evaluation.verdict} (${evaluation.complianceScore}/100)`,
    verdictAfter: evaluation.verdict,
    payload: {
      triggeredIssueKey: issueKey,
      complianceScore: evaluation.complianceScore,
      blockingCount: evaluation.blockingReasons.length
    }
  });

  await persistVoyageAndLedger(snapshot, nextLedger, snapshots);
  const nextVerification = verifyLedgerChain(nextLedger);
  return {
    vesselId: snapshot.vesselId,
    jiraIssueKey: snapshot.jiraIssueKey,
    verdict: evaluation.verdict,
    ledgerHash: nextVerification.latestHash
  };
}
