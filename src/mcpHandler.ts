import {
  evaluateStowageGate,
  issueDepartureClearance,
  traceCargoImpact,
  verifyLedgerChain
} from './engine/portCustomsEngine';
import { findVoyageByKeyOrId } from './engine/fixtures';
import type { DepartureLedgerEntry, VesselVoyageSnapshot } from './engine/types';

export interface McpStoreContext {
  snapshots: VesselVoyageSnapshot[];
  ledgers: Record<string, DepartureLedgerEntry[]>;
}

export interface McpToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolExecutionResult {
  tool: string;
  ok: boolean;
  summary: string;
  structuredContent: Record<string, unknown>;
}

export interface McpJsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export const PORTCUSTOMS_MCP_TOOLS: McpToolSpec[] = [
  {
    name: 'evaluate_stowage_gate',
    description:
      'Evaluates a container vessel voyage across all 6 IMO and SOLAS departure gates (IMDG 7.2.4 hazmat segregation, SOLAS Ch. VI VGM & stack weight, reefer thermal continuity, ISPS security seals, transverse trim/GM stability, and Port-Captain + Chief-Officer dual-quorum clearance).',
    inputSchema: {
      type: 'object',
      required: ['voyageOrIssueKey'],
      properties: {
        voyageOrIssueKey: {
          type: 'string',
          description: 'Vessel ID, voyage number, or Jira departure ticket key (e.g. PORT-418, PORT-502, PORT-611, PORT-704).'
        }
      }
    }
  },
  {
    name: 'check_imdg_segregation',
    description:
      'Audits all dangerous-goods container pairs against IMO IMDG Code Table 7.2.4, computes deterministic conflict-free bay relocation slots, and maps impacted Jira Logistics/Customs tickets and terminal squads via Atlassian Teamwork Graph.',
    inputSchema: {
      type: 'object',
      required: ['voyageOrIssueKey'],
      properties: {
        voyageOrIssueKey: {
          type: 'string',
          description: 'Vessel ID, voyage number, or Jira departure ticket key.'
        },
        containerIsoCode: {
          type: 'string',
          description: 'Optional ISO 6346 container BIC code (e.g. MSCU 482910-4) to filter results.'
        }
      }
    }
  },
  {
    name: 'issue_departure_clearance',
    description:
      'Seals a Port-Captain and Chief-Officer dual-quorum Vessel Departure Clearance into the FIPS 180-4 SHA-256 ledger once all 5 technical IMO/SOLAS gates pass, strictly blocking planner self-approval.',
    inputSchema: {
      type: 'object',
      required: [
        'voyageOrIssueKey',
        'portCaptainId',
        'portCaptainName',
        'chiefOfficerId',
        'chiefOfficerName',
        'clearanceRemarks'
      ],
      properties: {
        voyageOrIssueKey: { type: 'string' },
        portCaptainId: { type: 'string' },
        portCaptainName: { type: 'string' },
        chiefOfficerId: { type: 'string' },
        chiefOfficerName: { type: 'string' },
        clearanceRemarks: { type: 'string' },
        postJiraComment: { type: 'boolean' }
      }
    }
  }
];

function normalizeToolName(rawName: string): string {
  return rawName.trim().toLowerCase().replace(/-/g, '_');
}

export function executeMcpTool(
  rawToolName: string,
  args: Record<string, unknown>,
  store: McpStoreContext
): {
  execution: McpToolExecutionResult;
  updatedSnapshot?: VesselVoyageSnapshot;
  updatedLedger?: DepartureLedgerEntry[];
} {
  const tool = normalizeToolName(rawToolName);
  const voyageKey = typeof args.voyageOrIssueKey === 'string' ? args.voyageOrIssueKey : 'PORT-418';
  const snapshot = findVoyageByKeyOrId(store.snapshots, voyageKey);
  const existingLedger = store.ledgers[snapshot.vesselId] ?? [];
  const ledgerVerification = verifyLedgerChain(existingLedger);

  if (tool === 'evaluate_stowage_gate') {
    const evaluation = evaluateStowageGate(snapshot, ledgerVerification.valid);
    const impact = traceCargoImpact(snapshot, evaluation);
    return {
      execution: {
        tool: 'evaluate_stowage_gate',
        ok: true,
        summary: `${snapshot.vesselName} (${snapshot.jiraIssueKey}) -> ${evaluation.verdict} (${evaluation.complianceScore}/100): ${evaluation.imdgConflicts.length} IMDG conflict(s), ${evaluation.vgmIssues.length} VGM hold(s), ${evaluation.reeferIssues.length} reefer alert(s), trim delta ${evaluation.trimMetrics.transverseDeltaKg} kg.`,
        structuredContent: {
          vesselId: snapshot.vesselId,
          vesselName: snapshot.vesselName,
          imoNumber: snapshot.imoNumber,
          voyageNumber: snapshot.voyageNumber,
          jiraIssueKey: snapshot.jiraIssueKey,
          verdict: evaluation.verdict,
          complianceScore: evaluation.complianceScore,
          technicalGatesPassed: evaluation.technicalGatesPassed,
          gates: evaluation.gates,
          trimMetrics: evaluation.trimMetrics,
          blockingReasons: evaluation.blockingReasons,
          impactedTeamworkTeams: impact.impactedTeams,
          ledgerHash: ledgerVerification.latestHash,
          ledgerValid: ledgerVerification.valid
        }
      }
    };
  }

  if (tool === 'check_imdg_segregation') {
    const evaluation = evaluateStowageGate(snapshot, ledgerVerification.valid);
    const impact = traceCargoImpact(snapshot, evaluation);
    const filterIso =
      typeof args.containerIsoCode === 'string' && args.containerIsoCode.trim().length > 0
        ? args.containerIsoCode.trim().toLowerCase()
        : null;

    const conflicts = filterIso
      ? evaluation.imdgConflicts.filter(
          (c) =>
            c.containerAIso.toLowerCase().includes(filterIso) ||
            c.containerBIso.toLowerCase().includes(filterIso)
        )
      : evaluation.imdgConflicts;

    const impactedTickets = filterIso
      ? impact.impactedTickets.filter((t) => t.isoCode.toLowerCase().includes(filterIso))
      : impact.impactedTickets.filter((t) => t.severity !== 'NOMINAL');

    return {
      execution: {
        tool: 'check_imdg_segregation',
        ok: true,
        summary:
          conflicts.length === 0
            ? `${snapshot.vesselName} (${snapshot.jiraIssueKey}): 0 IMDG Code 7.2.4 hazmat segregation violations.`
            : `${snapshot.vesselName} (${snapshot.jiraIssueKey}): ${conflicts.length} IMDG Code 7.2.4 violation(s) detected; safe relocation computed for ${conflicts[0].recommendedSlot?.containerIso ?? 'flagged unit'} -> ${conflicts[0].recommendedSlot?.toSlotLabel ?? 'manual review'}.`,
        structuredContent: {
          vesselId: snapshot.vesselId,
          vesselName: snapshot.vesselName,
          vesselUrn: snapshot.vesselUrn,
          jiraIssueKey: snapshot.jiraIssueKey,
          imdgConflictCount: conflicts.length,
          imdgConflicts: conflicts,
          recommendedRelocations: evaluation.recommendedRelocations,
          impactedTeamworkTickets: impactedTickets,
          impactedTeams: impact.impactedTeams
        }
      }
    };
  }

  if (tool === 'issue_departure_clearance') {
    const result = issueDepartureClearance(snapshot, existingLedger, {
      voyageOrIssueKey: voyageKey,
      portCaptainId: String(args.portCaptainId ?? ''),
      portCaptainName: String(args.portCaptainName ?? ''),
      chiefOfficerId: String(args.chiefOfficerId ?? ''),
      chiefOfficerName: String(args.chiefOfficerName ?? ''),
      clearanceRemarks: String(args.clearanceRemarks ?? ''),
      postJiraComment: Boolean(args.postJiraComment)
    });

    if (!result.ok) {
      return {
        execution: {
          tool: 'issue_departure_clearance',
          ok: false,
          summary: `Clearance rejected (${result.errorCode}): ${result.message}`,
          structuredContent: {
            errorCode: result.errorCode,
            message: result.message,
            vesselId: snapshot.vesselId,
            jiraIssueKey: snapshot.jiraIssueKey
          }
        }
      };
    }

    return {
      execution: {
        tool: 'issue_departure_clearance',
        ok: true,
        summary: `${result.message} — ${result.snapshot.vesselName} verdict is now ${result.evaluation.verdict}.`,
        structuredContent: {
          vesselId: result.snapshot.vesselId,
          jiraIssueKey: result.snapshot.jiraIssueKey,
          verdict: result.evaluation.verdict,
          complianceScore: result.evaluation.complianceScore,
          clearance: result.snapshot.departureClearance,
          ledgerHash: result.verification.latestHash,
          ledgerValid: result.verification.valid
        }
      },
      updatedSnapshot: result.snapshot,
      updatedLedger: result.ledger
    };
  }

  return {
    execution: {
      tool: rawToolName,
      ok: false,
      summary: `Unknown MCP tool: ${rawToolName}`,
      structuredContent: {
        availableTools: PORTCUSTOMS_MCP_TOOLS.map((t) => t.name)
      }
    }
  };
}

export function handleMcpJsonRpcRequest(
  rawBody: string,
  store: McpStoreContext
): {
  response: McpJsonRpcResponse;
  updatedSnapshot?: VesselVoyageSnapshot;
  updatedLedger?: DepartureLedgerEntry[];
} {
  let parsed: {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  try {
    parsed = JSON.parse(rawBody || '{}');
  } catch {
    return {
      response: {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON payload' }
      }
    };
  }

  const reqId = parsed.id ?? null;
  if (parsed.jsonrpc !== '2.0' || typeof parsed.method !== 'string') {
    return {
      response: {
        jsonrpc: '2.0',
        id: reqId,
        error: { code: -32600, message: 'Invalid Request: expected JSON-RPC 2.0 object with method' }
      }
    };
  }

  if (parsed.method === 'initialize') {
    return {
      response: {
        jsonrpc: '2.0',
        id: reqId,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: { listChanged: false } },
          serverInfo: {
            name: 'portcustoms-forge-mcp',
            version: '1.0.0'
          }
        }
      }
    };
  }

  if (parsed.method === 'tools/list') {
    return {
      response: {
        jsonrpc: '2.0',
        id: reqId,
        result: {
          tools: PORTCUSTOMS_MCP_TOOLS
        }
      }
    };
  }

  if (parsed.method === 'tools/call') {
    const params = parsed.params ?? {};
    const name = typeof params.name === 'string' ? params.name : '';
    const args =
      params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};

    if (!name) {
      return {
        response: {
          jsonrpc: '2.0',
          id: reqId,
          error: { code: -32602, message: 'Invalid params: tools/call requires tool name' }
        }
      };
    }

    const outcome = executeMcpTool(name, args, store);
    if (!PORTCUSTOMS_MCP_TOOLS.some((t) => t.name === normalizeToolName(name))) {
      return {
        response: {
          jsonrpc: '2.0',
          id: reqId,
          error: { code: -32601, message: `Method/tool not found: ${name}` }
        }
      };
    }

    return {
      response: {
        jsonrpc: '2.0',
        id: reqId,
        result: {
          isError: !outcome.execution.ok,
          content: [
            {
              type: 'text',
              text: outcome.execution.summary
            }
          ],
          structuredContent: outcome.execution.structuredContent
        }
      },
      updatedSnapshot: outcome.updatedSnapshot,
      updatedLedger: outcome.updatedLedger
    };
  }

  return {
    response: {
      jsonrpc: '2.0',
      id: reqId,
      error: { code: -32601, message: `Unsupported JSON-RPC method: ${parsed.method}` }
    }
  };
}
