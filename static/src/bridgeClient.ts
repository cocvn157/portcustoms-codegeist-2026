import {
  buildSeedLedgers,
  certifyContainerVgm,
  evaluateStowageGate,
  exportDepartureBriefAdf,
  exportDepartureBriefMarkdown,
  issueDepartureClearance,
  relocateContainer,
  stabilizeReeferPower,
  traceCargoImpact,
  verifyCustomsAndSeal,
  verifyLedgerChain
} from '@engine/portCustomsEngine';
import { APPROVER_DIRECTORY, cloneVoyages, findVoyageByKeyOrId } from '@engine/fixtures';
import { handleMcpJsonRpcRequest } from '@mcp';
import type {
  DepartureLedgerEntry,
  IssueClearanceInput,
  LedgerVerificationResult,
  MutationResult,
  StowageGateEvaluation,
  TeamworkCargoImpactGraph,
  VesselBay,
  VesselRowIndex,
  VesselTier,
  VesselVoyageSnapshot,
  VgmMethod,
  WorkspaceState
} from '@engine/types';

function isInsideForgeIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const win = window as unknown as { __BRIDGE__?: unknown; __bridge?: unknown };
    return window.self !== window.top && Boolean(win.__BRIDGE__ || win.__bridge);
  } catch {
    return false;
  }
}

async function invokeTyped<T>(fnName: string, payload?: object): Promise<T> {
  const { invoke } = await import('@forge/bridge');
  const raw = await invoke(fnName, payload as Record<string, unknown> | undefined);
  return raw as unknown as T;
}

export class PortCustomsClient {
  private snapshots: VesselVoyageSnapshot[];
  private ledgers: Record<string, DepartureLedgerEntry[]>;
  private activeVesselId: string;

  constructor() {
    this.snapshots = cloneVoyages();
    this.ledgers = buildSeedLedgers(this.snapshots);
    this.activeVesselId = this.snapshots[0].vesselId;
  }

  private buildLocalState(voyageOrIssueKey?: string): WorkspaceState {
    const active = findVoyageByKeyOrId(this.snapshots, voyageOrIssueKey ?? this.activeVesselId);
    this.activeVesselId = active.vesselId;

    const evaluations: Record<string, StowageGateEvaluation> = {};
    const impactGraphs: Record<string, TeamworkCargoImpactGraph> = {};
    const ledgerVerifications: Record<string, LedgerVerificationResult> = {};

    for (const snap of this.snapshots) {
      const ledger = this.ledgers[snap.vesselId] ?? [];
      const verification = verifyLedgerChain(ledger);
      const evaluation = evaluateStowageGate(snap, verification.valid);
      evaluations[snap.vesselId] = evaluation;
      impactGraphs[snap.vesselId] = traceCargoImpact(snap, evaluation);
      ledgerVerifications[snap.vesselId] = verification;
    }

    return {
      mode: 'standalone-demo',
      activeVesselId: active.vesselId,
      activeIssueKey: active.jiraIssueKey,
      activeProjectKey: active.projectKey,
      snapshots: this.snapshots,
      evaluations,
      impactGraphs,
      ledgers: this.ledgers,
      ledgerVerifications,
      approverDirectory: APPROVER_DIRECTORY
    };
  }

  private commitLocalMutation(res: MutationResult): MutationResult {
    if (res.ok) {
      this.snapshots = this.snapshots.map((s) =>
        s.vesselId === res.snapshot.vesselId ? res.snapshot : s
      );
      this.ledgers = {
        ...this.ledgers,
        [res.snapshot.vesselId]: res.ledger
      };
    }
    return res;
  }

  async getWorkspaceState(voyageOrIssueKey?: string): Promise<WorkspaceState> {
    if (isInsideForgeIframe()) {
      try {
        return await invokeTyped<WorkspaceState>('getWorkspaceState', { voyageOrIssueKey });
      } catch {
        return this.buildLocalState(voyageOrIssueKey);
      }
    }
    return this.buildLocalState(voyageOrIssueKey);
  }

  async relocateContainer(params: {
    voyageOrIssueKey: string;
    containerId: string;
    targetBay?: VesselBay;
    targetRow?: VesselRowIndex;
    targetTier?: VesselTier;
    actorName?: string;
  }): Promise<MutationResult> {
    if (isInsideForgeIframe()) {
      try {
        return await invokeTyped<MutationResult>('relocateContainer', params);
      } catch {
        // Fallback below
      }
    }
    const snap = findVoyageByKeyOrId(this.snapshots, params.voyageOrIssueKey);
    const ledger = this.ledgers[snap.vesselId] ?? [];
    return this.commitLocalMutation(relocateContainer(snap, ledger, params));
  }

  async certifyContainerVgm(params: {
    voyageOrIssueKey: string;
    containerId: string;
    verifiedMassKg?: number;
    method?: VgmMethod;
    certificateRef?: string;
    signatory?: string;
  }): Promise<MutationResult> {
    if (isInsideForgeIframe()) {
      try {
        return await invokeTyped<MutationResult>('certifyContainerVgm', params);
      } catch {
        // Fallback below
      }
    }
    const snap = findVoyageByKeyOrId(this.snapshots, params.voyageOrIssueKey);
    const ledger = this.ledgers[snap.vesselId] ?? [];
    return this.commitLocalMutation(certifyContainerVgm(snap, ledger, params));
  }

  async stabilizeReeferPower(params: {
    voyageOrIssueKey: string;
    containerId: string;
    actorName?: string;
  }): Promise<MutationResult> {
    if (isInsideForgeIframe()) {
      try {
        return await invokeTyped<MutationResult>('stabilizeReeferPower', params);
      } catch {
        // Fallback below
      }
    }
    const snap = findVoyageByKeyOrId(this.snapshots, params.voyageOrIssueKey);
    const ledger = this.ledgers[snap.vesselId] ?? [];
    return this.commitLocalMutation(stabilizeReeferPower(snap, ledger, params));
  }

  async verifyCustomsAndSeal(params: {
    voyageOrIssueKey: string;
    containerId: string;
    newSealNumber?: string;
    actorName?: string;
  }): Promise<MutationResult> {
    if (isInsideForgeIframe()) {
      try {
        return await invokeTyped<MutationResult>('verifyCustomsAndSeal', params);
      } catch {
        // Fallback below
      }
    }
    const snap = findVoyageByKeyOrId(this.snapshots, params.voyageOrIssueKey);
    const ledger = this.ledgers[snap.vesselId] ?? [];
    return this.commitLocalMutation(verifyCustomsAndSeal(snap, ledger, params));
  }

  async issueDepartureClearance(
    input: IssueClearanceInput & { postJiraComment?: boolean }
  ): Promise<MutationResult> {
    if (isInsideForgeIframe()) {
      try {
        return await invokeTyped<MutationResult>('issueDepartureClearance', input);
      } catch {
        // Fallback below
      }
    }
    const snap = findVoyageByKeyOrId(this.snapshots, input.voyageOrIssueKey);
    const ledger = this.ledgers[snap.vesselId] ?? [];
    return this.commitLocalMutation(issueDepartureClearance(snap, ledger, input));
  }

  async runMcpJsonRpc(requestBody: string): Promise<Record<string, unknown>> {
    if (isInsideForgeIframe()) {
      try {
        return await invokeTyped<Record<string, unknown>>('runMcpJsonRpc', { requestBody });
      } catch {
        // Fallback below
      }
    }
    const outcome = handleMcpJsonRpcRequest(requestBody, {
      snapshots: this.snapshots,
      ledgers: this.ledgers
    });
    if (outcome.updatedSnapshot && outcome.updatedLedger) {
      this.snapshots = this.snapshots.map((s) =>
        s.vesselId === outcome.updatedSnapshot!.vesselId ? outcome.updatedSnapshot! : s
      );
      this.ledgers = {
        ...this.ledgers,
        [outcome.updatedSnapshot.vesselId]: outcome.updatedLedger
      };
    }
    return outcome.response as unknown as Record<string, unknown>;
  }

  simulateTamperOnVessel(vesselId: string): WorkspaceState {
    const ledger = this.ledgers[vesselId] ?? [];
    if (ledger.length > 0) {
      const targetIdx = ledger.length - 1;
      const tampered = ledger.map((entry, idx) =>
        idx === targetIdx
          ? {
              ...entry,
              summary: `[TAMPERED PAYLOAD] Unauthorized manifest override on ${entry.jiraIssueKey}`
            }
          : entry
      );
      this.ledgers = {
        ...this.ledgers,
        [vesselId]: tampered
      };
    }
    return this.buildLocalState(vesselId);
  }

  restoreVerifiedLedger(vesselId: string): WorkspaceState {
    const freshVoyages = cloneVoyages();
    const freshLedgers = buildSeedLedgers(freshVoyages);
    const currentSnap = this.snapshots.find((s) => s.vesselId === vesselId);
    if (!currentSnap) return this.buildLocalState(vesselId);

    // Rebuild clean valid ledger matching current snapshot state
    const cleanSeed = freshLedgers[vesselId] ?? [];
    const lastValid = this.ledgers[vesselId]?.filter((e) => !e.summary.startsWith('[TAMPERED PAYLOAD]'));
    if (lastValid && lastValid.length > 0 && verifyLedgerChain(lastValid).valid) {
      this.ledgers = { ...this.ledgers, [vesselId]: lastValid };
    } else {
      // Re-anchor cleanly from fresh seed if the latest entry was tampered
      this.snapshots = this.snapshots.map((s) =>
        s.vesselId === vesselId ? freshVoyages.find((f) => f.vesselId === vesselId) ?? s : s
      );
      this.ledgers = { ...this.ledgers, [vesselId]: cleanSeed };
    }
    return this.buildLocalState(vesselId);
  }

  exportBrief(vesselId: string): { markdown: string; jsonPacket: string } {
    const snap = findVoyageByKeyOrId(this.snapshots, vesselId);
    const ledger = this.ledgers[snap.vesselId] ?? [];
    const verification = verifyLedgerChain(ledger);
    const evaluation = evaluateStowageGate(snap, verification.valid);
    const impact = traceCargoImpact(snap, evaluation);

    const markdown = exportDepartureBriefMarkdown(snap, evaluation, impact, ledger, verification);
    const adf = exportDepartureBriefAdf(snap, evaluation, impact, ledger, verification);
    const jsonPacket = JSON.stringify(
      {
        vessel: snap,
        evaluation,
        impact,
        ledgerVerification: verification,
        ledger,
        jiraAdfComment: adf
      },
      null,
      2
    );
    return { markdown, jsonPacket };
  }
}
