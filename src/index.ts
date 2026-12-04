import Resolver from '@forge/resolver';
import {
  evaluateStowageGate,
  exportDepartureBriefAdf,
  exportDepartureBriefMarkdown,
  traceCargoImpact,
  verifyLedgerChain
} from './engine/portCustomsEngine';
import { findVoyageByKeyOrId } from './engine/fixtures';
import {
  buildForgeWorkspaceState,
  loadVoyagesAndLedgers,
  persistContainerRelocation,
  persistCustomsSealVerification,
  persistDepartureClearance,
  persistReeferStabilization,
  persistVgmCertification,
  persistVoyageAndLedger
} from './forgeDataService';
import { executeMcpTool, handleMcpJsonRpcRequest } from './mcpHandler';
import type {
  IssueClearanceInput,
  VesselBay,
  VesselRowIndex,
  VesselTier,
  VgmMethod
} from './engine/types';

const resolver = new Resolver();

resolver.define('getWorkspaceState', async (req) => {
  const payload = (req.payload ?? {}) as { voyageOrIssueKey?: string };
  const ctx = (req.context ?? {}) as {
    extension?: {
      issue?: { key?: string };
      project?: { key?: string };
    };
  };
  return buildForgeWorkspaceState({
    voyageOrIssueKey: payload.voyageOrIssueKey,
    issueKey: ctx.extension?.issue?.key ?? null,
    projectKey: ctx.extension?.project?.key ?? null
  });
});

resolver.define('relocateContainer', async (req) => {
  const payload = (req.payload ?? {}) as {
    voyageOrIssueKey: string;
    containerId: string;
    targetBay?: VesselBay;
    targetRow?: VesselRowIndex;
    targetTier?: VesselTier;
    actorName?: string;
  };
  return persistContainerRelocation(payload);
});

resolver.define('certifyContainerVgm', async (req) => {
  const payload = (req.payload ?? {}) as {
    voyageOrIssueKey: string;
    containerId: string;
    verifiedMassKg?: number;
    method?: VgmMethod;
    certificateRef?: string;
    signatory?: string;
  };
  return persistVgmCertification(payload);
});

resolver.define('stabilizeReeferPower', async (req) => {
  const payload = (req.payload ?? {}) as {
    voyageOrIssueKey: string;
    containerId: string;
    actorName?: string;
  };
  return persistReeferStabilization(payload);
});

resolver.define('verifyCustomsAndSeal', async (req) => {
  const payload = (req.payload ?? {}) as {
    voyageOrIssueKey: string;
    containerId: string;
    newSealNumber?: string;
    actorName?: string;
  };
  return persistCustomsSealVerification(payload);
});

resolver.define('issueDepartureClearance', async (req) => {
  const payload = (req.payload ?? {}) as IssueClearanceInput & { postJiraComment?: boolean };
  return persistDepartureClearance(payload);
});

resolver.define('runMcpJsonRpc', async (req) => {
  const payload = (req.payload ?? {}) as { requestBody?: string };
  const store = await loadVoyagesAndLedgers();
  const outcome = handleMcpJsonRpcRequest(payload.requestBody ?? '{}', store);
  if (outcome.updatedSnapshot && outcome.updatedLedger) {
    await persistVoyageAndLedger(outcome.updatedSnapshot, outcome.updatedLedger, store.snapshots);
  }
  return outcome.response;
});

resolver.define('runMcpTool', async (req) => {
  const payload = (req.payload ?? {}) as {
    tool?: string;
    args?: Record<string, unknown>;
  };
  const store = await loadVoyagesAndLedgers();
  const outcome = executeMcpTool(payload.tool ?? 'evaluate_stowage_gate', payload.args ?? {}, store);
  if (outcome.updatedSnapshot && outcome.updatedLedger) {
    await persistVoyageAndLedger(outcome.updatedSnapshot, outcome.updatedLedger, store.snapshots);
  }
  return outcome.execution;
});

resolver.define('exportClearancePacket', async (req) => {
  const payload = (req.payload ?? {}) as { voyageOrIssueKey?: string };
  const { snapshots, ledgers } = await loadVoyagesAndLedgers();
  const snapshot = findVoyageByKeyOrId(snapshots, payload.voyageOrIssueKey);
  const ledger = ledgers[snapshot.vesselId] ?? [];
  const verification = verifyLedgerChain(ledger);
  const evaluation = evaluateStowageGate(snapshot, verification.valid);
  const impact = traceCargoImpact(snapshot, evaluation);

  return {
    vesselId: snapshot.vesselId,
    jiraIssueKey: snapshot.jiraIssueKey,
    markdown: exportDepartureBriefMarkdown(snapshot, evaluation, impact, ledger, verification),
    adf: exportDepartureBriefAdf(snapshot, evaluation, impact, ledger, verification),
    ledger,
    verification
  };
});

export const handler = resolver.getDefinitions();
export {
  checkImdgSegregationAction,
  evaluateStowageGateAction,
  issueDepartureClearanceAction,
  mcpWebtriggerHandler,
  onJiraIssueEvent
} from './rovoActions';
