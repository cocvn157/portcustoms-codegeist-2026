import {
  loadVoyagesAndLedgers,
  persistDepartureClearance,
  persistVoyageAndLedger,
  recordJiraTriggerAudit
} from './forgeDataService';
import { executeMcpTool, handleMcpJsonRpcRequest } from './mcpHandler';

function extractPayload(event: unknown): Record<string, unknown> {
  if (!event || typeof event !== 'object') return {};
  const obj = event as Record<string, unknown>;
  if (obj.payload && typeof obj.payload === 'object') {
    return obj.payload as Record<string, unknown>;
  }
  return obj;
}

export async function evaluateStowageGateAction(event: unknown) {
  const args = extractPayload(event);
  const store = await loadVoyagesAndLedgers();
  return executeMcpTool('evaluate_stowage_gate', args, store).execution;
}

export async function checkImdgSegregationAction(event: unknown) {
  const args = extractPayload(event);
  const store = await loadVoyagesAndLedgers();
  return executeMcpTool('check_imdg_segregation', args, store).execution;
}

export async function issueDepartureClearanceAction(event: unknown) {
  const args = extractPayload(event);
  const persisted = await persistDepartureClearance({
    voyageOrIssueKey: String(args.voyageOrIssueKey ?? 'PORT-418'),
    portCaptainId: String(args.portCaptainId ?? ''),
    portCaptainName: String(args.portCaptainName ?? ''),
    chiefOfficerId: String(args.chiefOfficerId ?? ''),
    chiefOfficerName: String(args.chiefOfficerName ?? ''),
    clearanceRemarks: String(args.clearanceRemarks ?? ''),
    postJiraComment: Boolean(args.postJiraComment)
  });

  const store = await loadVoyagesAndLedgers();
  if (!persisted.ok) {
    return executeMcpTool('issue_departure_clearance', args, store).execution;
  }

  return executeMcpTool(
    'evaluate_stowage_gate',
    { voyageOrIssueKey: persisted.snapshot.vesselId },
    store
  ).execution;
}

export async function onJiraIssueEvent(event: unknown) {
  const payload = extractPayload(event);
  const issueObj = (payload.issue ?? {}) as { key?: string };
  const issueKey = typeof issueObj.key === 'string' ? issueObj.key : 'PORT-418';
  return recordJiraTriggerAudit(issueKey);
}

export async function mcpWebtriggerHandler(request: {
  method?: string;
  body?: string;
}) {
  if (request.method && request.method.toUpperCase() !== 'POST') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': ['application/json'] },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Method Not Allowed: POST JSON-RPC 2.0 required' }
      })
    };
  }

  const store = await loadVoyagesAndLedgers();
  const outcome = handleMcpJsonRpcRequest(request.body ?? '', store);

  if (outcome.updatedSnapshot && outcome.updatedLedger) {
    await persistVoyageAndLedger(outcome.updatedSnapshot, outcome.updatedLedger, store.snapshots);
  }

  return {
    statusCode: outcome.response.error ? 400 : 200,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify(outcome.response)
  };
}
