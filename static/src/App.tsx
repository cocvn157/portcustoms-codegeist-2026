import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Lock,
  Network,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Thermometer,
  XCircle
} from 'lucide-react';
import { formatSlotLabel, IMDG_CLASS_META } from '@engine/portCustomsEngine';
import type { ContainerUnit, WorkspaceState } from '@engine/types';
import { PortCustomsClient } from './bridgeClient';
import { BayStowageSvg } from './components/BayStowageSvg';

type SideTab = 'quorum' | 'graph' | 'mcp';

function verdictLabel(verdict: string): string {
  if (verdict === 'CLEARED_FOR_DEPARTURE') return 'Cleared for departure';
  if (verdict === 'HOLD_FOR_QUORUM') return 'Hold for dual-quorum';
  return 'Blocked at berth';
}

function verdictClass(verdict: string): 'blocked' | 'hold' | 'cleared' {
  if (verdict === 'CLEARED_FOR_DEPARTURE') return 'cleared';
  if (verdict === 'HOLD_FOR_QUORUM') return 'hold';
  return 'blocked';
}

export const App: React.FC = () => {
  const clientRef = useRef<PortCustomsClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = new PortCustomsClient();
  }

  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [selectedContainerId, setSelectedContainerId] = useState<string | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>('quorum');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Dual-quorum form state
  const [portCaptainId, setPortCaptainId] = useState('usr-captain-duc');
  const [chiefOfficerId, setChiefOfficerId] = useState('usr-chief-elena');
  const [clearanceRemarks, setClearanceRemarks] = useState(
    'Pilotage confirmed, tug escort standing by, all IMDG segregation and SOLAS VGM slips verified.'
  );
  const [postJiraComment, setPostJiraComment] = useState(true);

  // MCP live console state
  const [mcpRequestText, setMcpRequestText] = useState(
    JSON.stringify(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'evaluate_stowage_gate',
          arguments: { voyageOrIssueKey: 'PORT-418' }
        }
      },
      null,
      2
    )
  );
  const [mcpResponseText, setMcpResponseText] = useState<string>(
    '// Click "Send JSON-RPC" to invoke PortCustoms Forge MCP server live'
  );

  const loadState = async (voyageOrIssueKey?: string) => {
    const next = await clientRef.current!.getWorkspaceState(voyageOrIssueKey);
    setWorkspace(next);
    const activeSnap =
      next.snapshots.find((s) => s.vesselId === next.activeVesselId) ?? next.snapshots[0];
    const activeEval = next.evaluations[activeSnap.vesselId];
    // Default selection to first conflicted or held container
    const flaggedId =
      activeEval.imdgConflicts[0]?.containerBId ??
      activeEval.vgmIssues[0]?.containerId ??
      activeEval.reeferIssues[0]?.containerId ??
      activeEval.customsIssues[0]?.containerId ??
      activeSnap.containers[0]?.containerId ??
      null;
    setSelectedContainerId(flaggedId);
  };

  useEffect(() => {
    void loadState('PORT-418');
  }, []);

  const activeSnapshot = useMemo(() => {
    if (!workspace) return null;
    return (
      workspace.snapshots.find((s) => s.vesselId === workspace.activeVesselId) ??
      workspace.snapshots[0]
    );
  }, [workspace]);

  const activeEval = useMemo(() => {
    if (!workspace || !activeSnapshot) return null;
    return workspace.evaluations[activeSnapshot.vesselId];
  }, [workspace, activeSnapshot]);

  const activeImpact = useMemo(() => {
    if (!workspace || !activeSnapshot) return null;
    return workspace.impactGraphs[activeSnapshot.vesselId];
  }, [workspace, activeSnapshot]);

  const activeLedger = useMemo(() => {
    if (!workspace || !activeSnapshot) return [];
    return workspace.ledgers[activeSnapshot.vesselId] ?? [];
  }, [workspace, activeSnapshot]);

  const activeVerification = useMemo(() => {
    if (!workspace || !activeSnapshot) return null;
    return workspace.ledgerVerifications[activeSnapshot.vesselId];
  }, [workspace, activeSnapshot]);

  const selectedContainer: ContainerUnit | null = useMemo(() => {
    if (!activeSnapshot) return null;
    return (
      activeSnapshot.containers.find((c) => c.containerId === selectedContainerId) ??
      activeSnapshot.containers[0] ??
      null
    );
  }, [activeSnapshot, selectedContainerId]);

  if (!workspace || !activeSnapshot || !activeEval || !activeImpact || !activeVerification) {
    return (
      <div className="app-shell">
        <div className="main-wrap">Loading PortCustoms Forge maritime ledger...</div>
      </div>
    );
  }

  const handleSelectVoyage = async (vesselId: string) => {
    setNotice(null);
    const snap = workspace.snapshots.find((s) => s.vesselId === vesselId);
    if (snap) {
      setMcpRequestText(
        JSON.stringify(
          {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: {
              name: 'evaluate_stowage_gate',
              arguments: { voyageOrIssueKey: snap.jiraIssueKey }
            }
          },
          null,
          2
        )
      );
    }
    await loadState(vesselId);
  };

  const handleRelocateContainer = async (containerId: string) => {
    setBusy(true);
    try {
      const res = await clientRef.current!.relocateContainer({
        voyageOrIssueKey: activeSnapshot.vesselId,
        containerId,
        actorName: 'Gantry Crane GC-04 · Terminal Ops'
      });
      if (res.ok) {
        setNotice({ kind: 'ok', text: res.message });
        const refreshed = await clientRef.current!.getWorkspaceState(activeSnapshot.vesselId);
        setWorkspace(refreshed);
      } else {
        setNotice({ kind: 'error', text: res.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCertifyVgm = async (containerId: string) => {
    setBusy(true);
    try {
      const res = await clientRef.current!.certifyContainerVgm({
        voyageOrIssueKey: activeSnapshot.vesselId,
        containerId,
        signatory: 'Cat Lai Weighbridge Scale #04'
      });
      if (res.ok) {
        setNotice({ kind: 'ok', text: res.message });
        const refreshed = await clientRef.current!.getWorkspaceState(activeSnapshot.vesselId);
        setWorkspace(refreshed);
      } else {
        setNotice({ kind: 'error', text: res.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleStabilizeReefer = async (containerId: string) => {
    setBusy(true);
    try {
      const res = await clientRef.current!.stabilizeReeferPower({
        voyageOrIssueKey: activeSnapshot.vesselId,
        containerId,
        actorName: 'Shipboard Electrical Officer'
      });
      if (res.ok) {
        setNotice({ kind: 'ok', text: res.message });
        const refreshed = await clientRef.current!.getWorkspaceState(activeSnapshot.vesselId);
        setWorkspace(refreshed);
      } else {
        setNotice({ kind: 'error', text: res.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyCustoms = async (containerId: string) => {
    setBusy(true);
    try {
      const res = await clientRef.current!.verifyCustomsAndSeal({
        voyageOrIssueKey: activeSnapshot.vesselId,
        containerId,
        actorName: 'ISPS Port Security & Customs Officer'
      });
      if (res.ok) {
        setNotice({ kind: 'ok', text: res.message });
        const refreshed = await clientRef.current!.getWorkspaceState(activeSnapshot.vesselId);
        setWorkspace(refreshed);
      } else {
        setNotice({ kind: 'error', text: res.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleIssueClearance = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const cap = workspace.approverDirectory.find((a) => a.accountId === portCaptainId);
      const chief = workspace.approverDirectory.find((a) => a.accountId === chiefOfficerId);
      const res = await clientRef.current!.issueDepartureClearance({
        voyageOrIssueKey: activeSnapshot.vesselId,
        portCaptainId,
        portCaptainName: cap?.displayName ?? portCaptainId,
        chiefOfficerId,
        chiefOfficerName: chief?.displayName ?? chiefOfficerId,
        clearanceRemarks,
        postJiraComment
      });
      if (res.ok) {
        setNotice({ kind: 'ok', text: res.message });
        const refreshed = await clientRef.current!.getWorkspaceState(activeSnapshot.vesselId);
        setWorkspace(refreshed);
      } else {
        setNotice({ kind: 'error', text: `${res.errorCode}: ${res.message}` });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTamperDrill = () => {
    const next = clientRef.current!.simulateTamperOnVessel(activeSnapshot.vesselId);
    setWorkspace(next);
    setNotice({
      kind: 'error',
      text: 'Tamper drill injected into SHA-256 ledger — fail-closed departure lock engaged (score 0/100)'
    });
  };

  const handleRestoreLedger = () => {
    const next = clientRef.current!.restoreVerifiedLedger(activeSnapshot.vesselId);
    setWorkspace(next);
    setNotice({ kind: 'ok', text: 'Restored verified SHA-256 Departure Clearance Ledger chain' });
  };

  const handleCopyMarkdown = async () => {
    const { markdown } = clientRef.current!.exportBrief(activeSnapshot.vesselId);
    try {
      await navigator.clipboard.writeText(markdown);
      setNotice({ kind: 'info', text: 'Copied Markdown departure brief to clipboard' });
    } catch {
      setNotice({ kind: 'info', text: 'Generated Markdown departure brief (clipboard restricted)' });
    }
  };

  const handleDownloadJson = () => {
    const { jsonPacket } = clientRef.current!.exportBrief(activeSnapshot.vesselId);
    const blob = new Blob([jsonPacket], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `portcustoms-${activeSnapshot.jiraIssueKey.toLowerCase()}-clearance.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice({ kind: 'info', text: `Downloaded ${a.download}` });
  };

  const handleRunMcp = async () => {
    setBusy(true);
    try {
      const response = await clientRef.current!.runMcpJsonRpc(mcpRequestText);
      setMcpResponseText(JSON.stringify(response, null, 2));
      const refreshed = await clientRef.current!.getWorkspaceState(activeSnapshot.vesselId);
      setWorkspace(refreshed);
    } finally {
      setBusy(false);
    }
  };

  const setMcpPreset = (preset: 'init' | 'list' | 'eval' | 'imdg' | 'clear') => {
    const key = activeSnapshot.jiraIssueKey;
    if (preset === 'init') {
      setMcpRequestText(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }, null, 2));
    } else if (preset === 'list') {
      setMcpRequestText(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, null, 2));
    } else if (preset === 'eval') {
      setMcpRequestText(
        JSON.stringify(
          {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: { name: 'evaluate_stowage_gate', arguments: { voyageOrIssueKey: key } }
          },
          null,
          2
        )
      );
    } else if (preset === 'imdg') {
      setMcpRequestText(
        JSON.stringify(
          {
            jsonrpc: '2.0',
            id: 4,
            method: 'tools/call',
            params: { name: 'check_imdg_segregation', arguments: { voyageOrIssueKey: key } }
          },
          null,
          2
        )
      );
    } else {
      setMcpRequestText(
        JSON.stringify(
          {
            jsonrpc: '2.0',
            id: 5,
            method: 'tools/call',
            params: {
              name: 'issue_departure_clearance',
              arguments: {
                voyageOrIssueKey: key,
                portCaptainId: 'usr-captain-duc',
                portCaptainName: 'Capt. Nguyen Minh Duc',
                chiefOfficerId: 'usr-chief-elena',
                chiefOfficerName: 'C/O Elena Lindqvist',
                clearanceRemarks: 'Verified via Rovo MCP departure tool; berth clearance sealed.'
              }
            }
          },
          null,
          2
        )
      );
    }
  };

  // Determine active issues on selected container
  const selectedImdgConflict = selectedContainer
    ? activeEval.imdgConflicts.find(
        (c) =>
          c.containerAId === selectedContainer.containerId ||
          c.containerBId === selectedContainer.containerId
      ) ?? null
    : null;
  const selectedVgmIssue = selectedContainer
    ? activeEval.vgmIssues.find((v) => v.containerId === selectedContainer.containerId) ?? null
    : null;
  const selectedReeferIssue = selectedContainer
    ? activeEval.reeferIssues.find((r) => r.containerId === selectedContainer.containerId) ?? null
    : null;
  const selectedCustomsIssue = selectedContainer
    ? activeEval.customsIssues.find((s) => s.containerId === selectedContainer.containerId) ?? null
    : null;

  const firstImdgConflict = activeEval.imdgConflicts[0] ?? null;
  const firstVgmIssue = activeEval.vgmIssues[0] ?? null;
  const firstReeferIssue = activeEval.reeferIssues[0] ?? null;
  const firstCustomsIssue = activeEval.customsIssues[0] ?? null;

  return (
    <div className="app-shell">
      {/* Top Operational Bar */}
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand-group">
            <img src="./icon.svg" alt="" className="brand-mark" />
            <div className="brand-text">
              <span className="brand-title">PortCustoms Forge</span>
              <span className="brand-subtitle">Maritime IMDG &amp; SOLAS Departure Ledger</span>
            </div>
          </div>

          <nav className="voyage-switcher" aria-label="Vessel voyages">
            {workspace.snapshots.map((snap) => {
              const ev = workspace.evaluations[snap.vesselId];
              const vCls = verdictClass(ev.verdict);
              const isActive = snap.vesselId === activeSnapshot.vesselId;
              return (
                <button
                  key={snap.vesselId}
                  type="button"
                  className={`voyage-pill${isActive ? ' active' : ''}`}
                  onClick={() => void handleSelectVoyage(snap.vesselId)}
                >
                  <span className={`status-dot ${vCls}`} />
                  <span className="mono">{snap.jiraIssueKey}</span>
                  <span>{snap.vesselName}</span>
                </button>
              );
            })}
          </nav>

          <div className="top-meta">
            <span className="mode-chip">
              {workspace.mode === 'forge-live' ? 'Forge Live' : 'Standalone'}
            </span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="main-wrap">
        {/* Vessel Header */}
        <section className="vessel-header">
          <div className="vessel-title-block">
            <div className="vessel-heading-row">
              <h1 className="vessel-name">
                {activeSnapshot.vesselName} · {activeSnapshot.voyageNumber}
              </h1>
              <span className={`verdict-tag ${verdictClass(activeEval.verdict)}`}>
                {activeEval.verdict === 'CLEARED_FOR_DEPARTURE' ? (
                  <ShieldCheck size={15} strokeWidth={1.6} />
                ) : (
                  <ShieldAlert size={15} strokeWidth={1.6} />
                )}
                {verdictLabel(activeEval.verdict)}
              </span>
            </div>
            <div className="vessel-submeta">
              <span className="mono">{activeSnapshot.jiraIssueKey}</span>
              <span className="meta-sep">/</span>
              <span className="mono">{activeSnapshot.imoNumber}</span>
              <span className="meta-sep">/</span>
              <span>
                {activeSnapshot.portOfLoading} to {activeSnapshot.portOfDischarge}
              </span>
              <span className="meta-sep">/</span>
              <span>{activeSnapshot.terminalBerth}</span>
            </div>
          </div>

          <div className="header-actions">
            <button type="button" className="btn btn-sm" onClick={() => void handleCopyMarkdown()}>
              <ClipboardCopy size={15} strokeWidth={1.6} />
              Copy brief
            </button>
            <button type="button" className="btn btn-sm" onClick={handleDownloadJson}>
              <Download size={15} strokeWidth={1.6} />
              Export clearance JSON
            </button>
          </div>
        </section>

        {notice ? (
          <div className={`notice-bar ${notice.kind}`} role="status">
            <span>{notice.text}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setNotice(null)}
              style={{ height: 26, padding: '0 8px' }}
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* 4 Compact Operational Metric Cards */}
        <section className="metrics-grid" aria-label="Vessel compliance summary">
          <div className="metric-card">
            <span className="metric-label">Departure compliance score</span>
            <span
              className={`metric-value ${
                activeEval.complianceScore === 100
                  ? 'ok'
                  : activeEval.technicalGatesPassed
                    ? 'warn'
                    : 'danger'
              }`}
            >
              {activeEval.complianceScore} / 100
            </span>
            <span className="metric-sub">
              {activeEval.gates.filter((g) => g.status === 'PASS').length} of 6 IMO/SOLAS gates passed
            </span>
          </div>

          <div className="metric-card">
            <span className="metric-label">IMDG 7.2.4 hazmat conflicts</span>
            <span className={`metric-value ${activeEval.imdgConflicts.length > 0 ? 'danger' : 'ok'}`}>
              {activeEval.imdgConflicts.length} active
            </span>
            <span className="metric-sub">
              {activeEval.hazmatContainerCount} hazmat units across {activeEval.totalContainers} containers
            </span>
          </div>

          <div className="metric-card">
            <span className="metric-label">Transverse trim &amp; stability</span>
            <span
              className={`metric-value ${
                activeEval.trimMetrics.withinTrimLimit && activeEval.trimMetrics.withinGmLimit
                  ? 'ok'
                  : 'danger'
              }`}
            >
              {(activeEval.trimMetrics.transverseDeltaKg / 1000).toFixed(1)} t
            </span>
            <span className="metric-sub">
              {activeEval.trimMetrics.heavierSide === 'BALANCED'
                ? 'Balanced'
                : `${activeEval.trimMetrics.heavierSide} bias`}{' '}
              vs {(activeSnapshot.maxTransverseTrimDeltaKg / 1000).toFixed(0)} t cap · GM{' '}
              {activeEval.trimMetrics.computedGmMeters} m
            </span>
          </div>

          <div className="metric-card">
            <span className="metric-label">SHA-256 ledger integrity</span>
            <span className={`metric-value ${activeVerification.valid ? 'ok' : 'danger'}`}>
              {activeVerification.valid ? 'Verified' : 'Tampered'}
            </span>
            <span className="metric-sub mono">
              {activeVerification.latestHash.slice(0, 14)} · {activeVerification.entryCount}{' '}
              {activeVerification.entryCount === 1 ? 'entry' : 'entries'}
            </span>
          </div>
        </section>

        {/* Two-Column Operational Workspace */}
        <section className="workspace-grid">
          {/* Left Primary Column: SVG Bay Plan + Container Remediation + 6 Safety Gates */}
          <div className="primary-column">
            <div className="panel">
              <div className="panel-header">
                <div className="panel-title-wrap">
                  <h2 className="panel-title">Vessel bay stowage &amp; IMDG segregation plan</h2>
                  <p className="panel-subtitle">
                    Interactive cross-section across Bays 02–14 with live IMO Table 7.2.4 conflict arcs and safe-bay solver
                  </p>
                </div>

                {/* Quick 1-Click Primary Remediation Shortcut */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {firstImdgConflict?.recommendedSlot ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void handleRelocateContainer(firstImdgConflict.recommendedSlot!.containerId)
                      }
                    >
                      <ArrowRightLeft size={14} strokeWidth={1.6} />
                      Relocate {firstImdgConflict.recommendedSlot.containerIso} to{' '}
                      {firstImdgConflict.recommendedSlot.toSlotLabel}
                    </button>
                  ) : null}

                  {firstVgmIssue && firstVgmIssue.kind === 'MISSING_VGM' ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => void handleCertifyVgm(firstVgmIssue.containerId)}
                    >
                      <Scale size={14} strokeWidth={1.6} />
                      Certify VGM ({firstVgmIssue.isoCode})
                    </button>
                  ) : null}

                  {firstReeferIssue ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => void handleStabilizeReefer(firstReeferIssue.containerId)}
                    >
                      <Thermometer size={14} strokeWidth={1.6} />
                      Restore reefer bus ({firstReeferIssue.isoCode})
                    </button>
                  ) : null}

                  {firstCustomsIssue ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => void handleVerifyCustoms(firstCustomsIssue.containerId)}
                    >
                      <Lock size={14} strokeWidth={1.6} />
                      Re-seal &amp; verify ({firstCustomsIssue.isoCode})
                    </button>
                  ) : null}
                </div>
              </div>

              <BayStowageSvg
                snapshot={activeSnapshot}
                evaluation={activeEval}
                selectedContainerId={selectedContainer?.containerId ?? null}
                onSelectContainer={(id) => setSelectedContainerId(id)}
              />

              {/* Selected Container Inspector */}
              {selectedContainer ? (
                <div className="inspector-bar">
                  <div className="inspector-top">
                    <div className="inspector-id-row">
                      <span className="mono" style={{ fontWeight: 600, fontSize: 14 }}>
                        {selectedContainer.isoCode}
                      </span>
                      <span className="slot-stamp">
                        {formatSlotLabel(
                          selectedContainer.bay,
                          selectedContainer.row,
                          selectedContainer.tier
                        )}
                      </span>
                      <span className="mono" style={{ color: '#64788B', fontSize: 12 }}>
                        {selectedContainer.sizeType}
                      </span>
                      {selectedContainer.imdgClass !== 'NONE' ? (
                        <span
                          className="slot-stamp"
                          style={{
                            backgroundColor: IMDG_CLASS_META[selectedContainer.imdgClass].bg,
                            color: IMDG_CLASS_META[selectedContainer.imdgClass].color
                          }}
                        >
                          IMDG {selectedContainer.imdgClass} · {selectedContainer.unNumber}
                        </span>
                      ) : null}
                    </div>
                    <span className="mono" style={{ fontSize: 12, color: '#3D5266' }}>
                      Jira {selectedContainer.graphLink.jiraTicketKey} ·{' '}
                      {selectedContainer.graphLink.cargoOwnerTeam}
                    </span>
                  </div>

                  <div className="inspector-specs">
                    <div className="spec-cell">
                      <span className="spec-label">Cargo &amp; HS code</span>
                      <span className="spec-val">
                        {selectedContainer.cargoDescription} ({selectedContainer.hsCode})
                      </span>
                    </div>
                    <div className="spec-cell">
                      <span className="spec-label">SOLAS Ch. VI VGM</span>
                      <span className="spec-val mono">
                        {selectedContainer.grossMassKg.toLocaleString('en-US')} kg ·{' '}
                        {selectedContainer.vgmCertified
                          ? selectedContainer.vgmCertificateRef
                          : 'Missing VGM'}
                      </span>
                    </div>
                    <div className="spec-cell">
                      <span className="spec-label">Reefer thermal telemetry</span>
                      <span className="spec-val mono">
                        {selectedContainer.isReefer
                          ? `${selectedContainer.actualTempC} C (set ${selectedContainer.setpointC} C · gap ${selectedContainer.powerGapMinutes}m)`
                          : 'Dry cargo container'}
                      </span>
                    </div>
                    <div className="spec-cell">
                      <span className="spec-label">ISPS bolt seal &amp; customs</span>
                      <span className="spec-val mono">
                        {selectedContainer.sealNumber} ({selectedContainer.sealStatus})
                      </span>
                    </div>
                  </div>

                  {selectedImdgConflict ? (
                    <div className="remediation-row">
                      <div className="remediation-text">
                        <strong>IMDG 7.2.4 violation:</strong> {selectedImdgConflict.reason}
                      </div>
                      {selectedImdgConflict.recommendedSlot ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void handleRelocateContainer(
                              selectedImdgConflict.recommendedSlot!.containerId
                            )
                          }
                        >
                          <ArrowRightLeft size={14} strokeWidth={1.6} />
                          Relocate to {selectedImdgConflict.recommendedSlot.toSlotLabel}
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {selectedVgmIssue ? (
                    <div className="remediation-row warn">
                      <div className="remediation-text">
                        <strong>SOLAS VGM hold:</strong> {selectedVgmIssue.detail}
                      </div>
                      {selectedVgmIssue.kind === 'MISSING_VGM' ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() => void handleCertifyVgm(selectedContainer.containerId)}
                        >
                          <Scale size={14} strokeWidth={1.6} />
                          Certify weighbridge VGM
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {selectedReeferIssue ? (
                    <div className="remediation-row">
                      <div className="remediation-text">
                        <strong>Cold-chain excursion:</strong> {selectedReeferIssue.detail}
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => void handleStabilizeReefer(selectedContainer.containerId)}
                      >
                        <Thermometer size={14} strokeWidth={1.6} />
                        Stabilize shore-to-ship power
                      </button>
                    </div>
                  ) : null}

                  {selectedCustomsIssue ? (
                    <div className="remediation-row warn">
                      <div className="remediation-text">
                        <strong>ISPS / Customs hold:</strong> {selectedCustomsIssue.detail}
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => void handleVerifyCustoms(selectedContainer.containerId)}
                      >
                        <Lock size={14} strokeWidth={1.6} />
                        Inspect &amp; fit ISO 17712 seal
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* 6 Deterministic IMO / SOLAS Safety Gates Panel */}
            <div className="panel">
              <div className="panel-header">
                <div className="panel-title-wrap">
                  <h2 className="panel-title">Deterministic IMO &amp; SOLAS departure gates</h2>
                  <p className="panel-subtitle">
                    All 5 technical gates and SHA-256 chain integrity must pass before dual-quorum clearance unlocks
                  </p>
                </div>
                <span className="mono" style={{ fontSize: 12, color: '#64788B' }}>
                  {activeEval.gates.filter((g) => g.status === 'PASS').length}/6 passed
                </span>
              </div>

              <div className="gates-list">
                {activeEval.gates.map((gate) => (
                  <div key={gate.gateId} className="gate-row">
                    <div className="gate-left">
                      {gate.status === 'PASS' ? (
                        <CheckCircle2 size={17} strokeWidth={1.6} className="gate-icon pass" />
                      ) : (
                        <XCircle size={17} strokeWidth={1.6} className="gate-icon fail" />
                      )}
                      <div className="gate-content">
                        <div className="gate-title-line">
                          <span className="gate-title">{gate.title}</span>
                          <span className="gate-ref">{gate.standardRef}</span>
                        </div>
                        <span className="gate-summary">{gate.summary}</span>
                        {gate.status === 'FAIL' && gate.violations.length > 0 ? (
                          <ul className="gate-violations">
                            {gate.violations.map((v, idx) => (
                              <li key={idx}>{v}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    </div>
                    <span className={`gate-status-label ${gate.status === 'PASS' ? 'pass' : 'fail'}`}>
                      {gate.status === 'PASS' ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Control Column: Quorum & Ledger / Teamwork Graph / Rovo MCP */}
          <aside className="side-column">
            <div className="side-tabs" role="tablist" aria-label="Control desk views">
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'quorum'}
                className={`side-tab${sideTab === 'quorum' ? ' active' : ''}`}
                onClick={() => setSideTab('quorum')}
              >
                <Anchor size={14} strokeWidth={1.6} />
                Quorum
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'graph'}
                className={`side-tab${sideTab === 'graph' ? ' active' : ''}`}
                onClick={() => setSideTab('graph')}
              >
                <Network size={14} strokeWidth={1.6} />
                Graph ({activeImpact.impactedContainerCount})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'mcp'}
                className={`side-tab${sideTab === 'mcp' ? ' active' : ''}`}
                onClick={() => setSideTab('mcp')}
              >
                <Terminal size={14} strokeWidth={1.6} />
                Rovo MCP
              </button>
            </div>

            {sideTab === 'quorum' ? (
              <>
                {/* Dual-Quorum Departure Sign-Off Panel */}
                <div className="panel">
                  <div className="panel-header">
                    <div className="panel-title-wrap">
                      <h2 className="panel-title">Port-Captain + Chief-Officer quorum</h2>
                      <p className="panel-subtitle">
                        Planner {activeSnapshot.plannerAuthorName} is excluded by separation of duties
                      </p>
                    </div>
                  </div>
                  <div className="panel-body">
                    {activeSnapshot.departureClearance && activeEval.verdict === 'CLEARED_FOR_DEPARTURE' ? (
                      <div className="receipt-card">
                        <div className="receipt-title">
                          <ShieldCheck size={16} strokeWidth={1.6} />
                          Vessel departure clearance sealed
                        </div>
                        <div className="receipt-meta">
                          <span className="mono">
                            ID: {activeSnapshot.departureClearance.clearanceId}
                          </span>
                          <span>
                            Port Captain: {activeSnapshot.departureClearance.portCaptainName}
                          </span>
                          <span>
                            Chief Officer: {activeSnapshot.departureClearance.chiefOfficerName}
                          </span>
                          <span className="mono" style={{ fontSize: 11, color: '#047857' }}>
                            SHA-256: {activeSnapshot.departureClearance.receiptHash.slice(0, 24)}...
                          </span>
                          <span style={{ color: '#3D5266', marginTop: 4 }}>
                            {activeSnapshot.departureClearance.clearanceRemarks}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <form className="form-stack" onSubmit={(e) => void handleIssueClearance(e)}>
                        <div className="field-group">
                          <label className="field-label" htmlFor="port-captain-select">
                            Port Captain signatory
                          </label>
                          <select
                            id="port-captain-select"
                            className="field-select"
                            value={portCaptainId}
                            onChange={(e) => setPortCaptainId(e.target.value)}
                          >
                            {workspace.approverDirectory.map((a) => (
                              <option key={a.accountId} value={a.accountId}>
                                {a.displayName} ({a.role.replace(/_/g, ' ')})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label className="field-label" htmlFor="chief-officer-select">
                            Chief Officer signatory
                          </label>
                          <select
                            id="chief-officer-select"
                            className="field-select"
                            value={chiefOfficerId}
                            onChange={(e) => setChiefOfficerId(e.target.value)}
                          >
                            {workspace.approverDirectory.map((a) => (
                              <option key={a.accountId} value={a.accountId}>
                                {a.displayName} ({a.role.replace(/_/g, ' ')})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label className="field-label" htmlFor="clearance-remarks">
                            Harbor pilotage &amp; berth release remarks
                          </label>
                          <textarea
                            id="clearance-remarks"
                            className="field-textarea"
                            rows={3}
                            value={clearanceRemarks}
                            onChange={(e) => setClearanceRemarks(e.target.value)}
                          />
                        </div>

                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={postJiraComment}
                            onChange={(e) => setPostJiraComment(e.target.checked)}
                          />
                          Post signed ADF clearance brief to Jira {activeSnapshot.jiraIssueKey}
                        </label>

                        <button
                          type="submit"
                          className="btn btn-primary"
                          disabled={busy || !activeEval.technicalGatesPassed}
                        >
                          <ShieldCheck size={16} strokeWidth={1.6} />
                          {activeEval.technicalGatesPassed
                            ? 'Seal departure clearance'
                            : 'Clear IMO/SOLAS blocks first'}
                        </button>
                      </form>
                    )}
                  </div>
                </div>

                {/* SHA-256 Tamper-Evident Departure Ledger */}
                <div className="panel">
                  <div className="panel-header">
                    <div className="panel-title-wrap">
                      <h2 className="panel-title">SHA-256 departure clearance ledger</h2>
                      <p className="panel-subtitle">
                        FIPS 180-4 hash-chained audit trail with fail-closed tamper detection
                      </p>
                    </div>
                  </div>
                  <div className="panel-body">
                    <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                      {activeVerification.valid ? (
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={handleTamperDrill}
                        >
                          <AlertTriangle size={14} strokeWidth={1.6} />
                          Run tamper drill
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={handleRestoreLedger}
                        >
                          <ShieldCheck size={14} strokeWidth={1.6} />
                          Restore verified chain
                        </button>
                      )}
                      <span
                        className="mono"
                        style={{
                          fontSize: 11,
                          color: activeVerification.valid ? '#047857' : '#C81E1E',
                          alignSelf: 'center'
                        }}
                      >
                        {activeVerification.reason}
                      </span>
                    </div>

                    <div className="ledger-list">
                      {[...activeLedger].reverse().map((entry) => {
                        const isTampered =
                          !activeVerification.valid &&
                          activeVerification.tamperedSequence === entry.sequence;
                        return (
                          <div
                            key={entry.sequence}
                            className={`ledger-entry${isTampered ? ' tampered' : ''}`}
                          >
                            <div className="ledger-top">
                              <span className="ledger-event">
                                #{entry.sequence} · {entry.eventType}
                              </span>
                              <span className="ledger-hash">{entry.entryHash.slice(0, 12)}</span>
                            </div>
                            <span className="ledger-summary">{entry.summary}</span>
                            <span className="ledger-actor">
                              {entry.actorSummary} · prev {entry.prevHash.slice(0, 10)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            {sideTab === 'graph' ? (
              <div className="panel">
                <div className="panel-header">
                  <div className="panel-title-wrap">
                    <h2 className="panel-title">Teamwork Graph cargo impact</h2>
                    <p className="panel-subtitle mono">{activeImpact.vesselUrn}</p>
                  </div>
                </div>
                <div className="panel-body">
                  {activeImpact.impactedTeams.length > 0 ? (
                    <div className="team-chips">
                      {activeImpact.impactedTeams.map((team) => (
                        <div key={team.teamUrn} className="team-row">
                          <div>
                            <div style={{ fontWeight: 500, fontSize: 13 }}>{team.teamName}</div>
                            <div className="mono" style={{ fontSize: 11, color: '#64788B' }}>
                              {team.teamUrn}
                            </div>
                          </div>
                          <span className="slot-stamp">{team.ticketCount} held</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="notice-bar ok" style={{ marginBottom: 14 }}>
                      Zero downstream Jira logistics squads blocked for this voyage
                    </div>
                  )}

                  <div className="ticket-list">
                    {activeImpact.impactedTickets.slice(0, 8).map((node) => (
                      <div
                        key={node.containerId}
                        className={`ticket-card ${node.severity.toLowerCase()}`}
                        onClick={() => setSelectedContainerId(node.containerId)}
                        style={{ cursor: 'pointer' }}
                      >
                        <div className="ticket-top">
                          <span className="ticket-key">{node.jiraTicketKey}</span>
                          <span className="slot-stamp">
                            {node.isoCode} · {node.slotLabel}
                          </span>
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>
                          {node.jiraTicketSummary}
                        </div>
                        <div style={{ fontSize: 12, color: '#3D5266' }}>{node.issueSummary}</div>
                        <div className="mono" style={{ fontSize: 11, color: '#64788B' }}>
                          {node.freightForwarder} · SLA {node.slaImpactHours}h · {node.confluenceSopUrn}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {sideTab === 'mcp' ? (
              <div className="panel">
                <div className="panel-header">
                  <div className="panel-title-wrap">
                    <h2 className="panel-title">Rovo MCP JSON-RPC 2.0 console</h2>
                    <p className="panel-subtitle">
                      Live invocations against portcustoms-mcp-server webtrigger
                    </p>
                  </div>
                </div>
                <div className="panel-body">
                  <div className="mcp-presets">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setMcpPreset('init')}
                    >
                      initialize
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setMcpPreset('list')}
                    >
                      tools/list
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setMcpPreset('eval')}
                    >
                      evaluate_stowage_gate
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setMcpPreset('imdg')}
                    >
                      check_imdg_segregation
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setMcpPreset('clear')}
                    >
                      issue_departure_clearance
                    </button>
                  </div>

                  <div className="form-stack">
                    <div className="field-group">
                      <label className="field-label" htmlFor="mcp-payload">
                        JSON-RPC 2.0 request body
                      </label>
                      <textarea
                        id="mcp-payload"
                        className="field-textarea mono"
                        rows={8}
                        value={mcpRequestText}
                        onChange={(e) => setMcpRequestText(e.target.value)}
                      />
                    </div>

                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => void handleRunMcp()}
                    >
                      <Terminal size={15} strokeWidth={1.6} />
                      Send JSON-RPC
                    </button>

                    <div className="field-group">
                      <span className="field-label">Live MCP response</span>
                      <pre className="code-block">{mcpResponseText}</pre>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </aside>
        </section>
      </main>
    </div>
  );
};
