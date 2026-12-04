import { describe, expect, it } from 'vitest';
import {
  appendLedgerEntry,
  buildSeedLedgers,
  certifyContainerVgm,
  computeTrimAndStability,
  evaluateStowageGate,
  exportDepartureBriefAdf,
  exportDepartureBriefMarkdown,
  findSafeRelocationSlot,
  formatSlotLabel,
  getSegregationRequirement,
  isPairSegregationViolated,
  issueDepartureClearance,
  relocateContainer,
  stabilizeReeferPower,
  traceCargoImpact,
  verifyCustomsAndSeal,
  verifyLedgerChain
} from '../src/engine/portCustomsEngine';
import { APPROVER_DIRECTORY, cloneVoyages, findVoyageByKeyOrId } from '../src/engine/fixtures';
import { canonicalJson, sha256Hex } from '../src/engine/sha256';
import { executeMcpTool, handleMcpJsonRpcRequest, PORTCUSTOMS_MCP_TOOLS } from '../src/mcpHandler';
import type { ContainerUnit, VesselVoyageSnapshot } from '../src/engine/types';

function getVoyage(key: string): VesselVoyageSnapshot {
  const all = cloneVoyages();
  return findVoyageByKeyOrId(all, key);
}

describe('FIPS 180-4 SHA-256 & Canonical JSON', () => {
  it('matches NIST FIPS 180-4 vector for empty string', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('matches NIST FIPS 180-4 vector for "abc"', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('produces identical canonical JSON regardless of key order', () => {
    const a = canonicalJson({ b: 2, a: 1, nested: { z: true, y: [3, 1] } });
    const b = canonicalJson({ nested: { y: [3, 1], z: true }, a: 1, b: 2 });
    expect(a).toBe(b);
  });
});

describe('IMO IMDG Code Table 7.2.4 Hazmat Segregation Matrix', () => {
  it('requires Code 2 SEPARATED_FROM for Class 5.1 Oxidizer + Class 3 Flammable Liquid', () => {
    const req = getSegregationRequirement('5.1', '3');
    expect(req.code).toBe(2);
    expect(req.label).toBe('SEPARATED_FROM');
  });

  it('is symmetric for Class 3 + Class 5.1', () => {
    const req = getSegregationRequirement('3', '5.1');
    expect(req.code).toBe(2);
    expect(req.label).toBe('SEPARATED_FROM');
  });

  it('requires Code 2 SEPARATED_FROM for Class 8 Corrosive + Class 4.3 Dangerous-When-Wet', () => {
    const req = getSegregationRequirement('8', '4.3');
    expect(req.code).toBe(2);
    expect(req.label).toBe('SEPARATED_FROM');
  });

  it('requires Code 3 SEPARATED_BY_COMPLETE_COMPARTMENT for Class 4.3 + Class 3', () => {
    const req = getSegregationRequirement('4.3', '3');
    expect(req.code).toBe(3);
    expect(req.label).toBe('SEPARATED_BY_COMPLETE_COMPARTMENT');
  });

  it('requires Code 2 SEPARATED_FROM for Class 2.1 + Class 5.1 and Class 5.1 + Class 8', () => {
    expect(getSegregationRequirement('2.1', '5.1').code).toBe(2);
    expect(getSegregationRequirement('5.1', '8').code).toBe(2);
    expect(getSegregationRequirement('5.1', '4.3').code).toBe(2);
  });

  it('requires Code 1 AWAY_FROM for Class 2.1 + Class 3 and Class 6.1 + Class 3', () => {
    expect(getSegregationRequirement('2.1', '3').code).toBe(1);
    expect(getSegregationRequirement('6.1', '3').code).toBe(1);
  });

  it('marks same-class and general cargo pairs as compatible (Code 0)', () => {
    expect(getSegregationRequirement('3', '3').code).toBe(0);
    expect(getSegregationRequirement('5.1', 'NONE').code).toBe(0);
    expect(getSegregationRequirement('NONE', 'NONE').code).toBe(0);
  });

  it('blocks Code 1 AWAY_FROM when adjacent in same bay, allows across same bay with row gap >= 2', () => {
    const adjacent = isPairSegregationViolated(
      { bay: 6, row: 0, tier: 82, imdgClass: '3' },
      { bay: 6, row: 1, tier: 84, imdgClass: '6.1' }
    );
    expect(adjacent.violated).toBe(true);

    const separatedRow = isPairSegregationViolated(
      { bay: 6, row: 0, tier: 82, imdgClass: '3' },
      { bay: 6, row: 3, tier: 82, imdgClass: '6.1' }
    );
    expect(separatedRow.violated).toBe(false);
  });

  it('blocks Code 2 SEPARATED_FROM in same bay and passes when separated by >= 1 bay', () => {
    const sameBay = isPairSegregationViolated(
      { bay: 6, row: 0, tier: 84, imdgClass: '3' },
      { bay: 6, row: 3, tier: 82, imdgClass: '5.1' }
    );
    expect(sameBay.violated).toBe(true);

    const nextBay = isPairSegregationViolated(
      { bay: 6, row: 0, tier: 84, imdgClass: '3' },
      { bay: 10, row: 0, tier: 82, imdgClass: '5.1' }
    );
    expect(nextBay.violated).toBe(false);
  });

  it('enforces Code 3 SEPARATED_BY_COMPLETE_COMPARTMENT requiring >= 2 bay intervals', () => {
    const oneBayGap = isPairSegregationViolated(
      { bay: 2, row: 0, tier: 82, imdgClass: '4.3' },
      { bay: 6, row: 0, tier: 82, imdgClass: '3' }
    );
    expect(oneBayGap.violated).toBe(true);

    const twoBayGap = isPairSegregationViolated(
      { bay: 2, row: 0, tier: 82, imdgClass: '4.3' },
      { bay: 10, row: 0, tier: 82, imdgClass: '3' }
    );
    expect(twoBayGap.violated).toBe(false);
  });

  it('detects PORT-418 Class 5.1 / Class 3 conflict in Bay 06', () => {
    const v = getVoyage('PORT-418');
    const ev = evaluateStowageGate(v, true);
    expect(ev.verdict).toBe('BLOCKED');
    expect(ev.imdgConflicts).toHaveLength(1);
    expect(ev.imdgConflicts[0].requiredLabel).toBe('SEPARATED_FROM');
    expect([ev.imdgConflicts[0].containerAIso, ev.imdgConflicts[0].containerBIso]).toContain('MSCU 482910-4');
    expect([ev.imdgConflicts[0].containerAIso, ev.imdgConflicts[0].containerBIso]).toContain('CMAU 771204-8');
  });

  it('detects PORT-502 Class 8 / Class 4.3 conflict in Bay 02', () => {
    const v = getVoyage('PORT-502');
    const ev = evaluateStowageGate(v, true);
    expect(ev.imdgConflicts).toHaveLength(1);
    expect([ev.imdgConflicts[0].classA, ev.imdgConflicts[0].classB].sort()).toEqual(['4.3', '8']);
  });
});

describe('SOLAS Ch. VI VGM, ISO Mass, Stack Weight & Heavy-Over-Light Checks', () => {
  it('flags missing SOLAS VGM certificate on MAEU 903418-2 in PORT-418', () => {
    const v = getVoyage('PORT-418');
    const ev = evaluateStowageGate(v, true);
    expect(ev.vgmIssues.some((i) => i.isoCode === 'MAEU 903418-2' && i.kind === 'MISSING_VGM')).toBe(true);
  });

  it('flags container exceeding 30,480 kg ISO 668 gross mass limit', () => {
    const v = getVoyage('PORT-611');
    v.containers[0].grossMassKg = 31900;
    const ev = evaluateStowageGate(v, true);
    expect(ev.vgmIssues.some((i) => i.kind === 'OVERWEIGHT_ISO_MAX')).toBe(true);
  });

  it('flags heavy-over-light vertical stacking instability (> 2,000 kg upper excess)', () => {
    const v = getVoyage('PORT-611');
    const base = v.containers[0];
    base.grossMassKg = 14000;
    const upper: ContainerUnit = {
      ...base,
      containerId: 'cnt-heavy-top',
      isoCode: 'TEST 991022-8',
      tier: 84,
      grossMassKg: 26500
    };
    v.containers.push(upper);
    const ev = evaluateStowageGate(v, true);
    expect(ev.vgmIssues.some((i) => i.kind === 'HEAVY_OVER_LIGHT' && i.isoCode === 'TEST 991022-8')).toBe(true);
  });

  it('flags column stack weight overload exceeding 75,000 kg', () => {
    const v = getVoyage('PORT-611');
    const c1 = { ...v.containers[0], grossMassKg: 28000, tier: 82 as const };
    const c2 = { ...c1, containerId: 'col-2', isoCode: 'COLU 222222-2', tier: 84 as const, grossMassKg: 27000 };
    const c3 = { ...c1, containerId: 'col-3', isoCode: 'COLU 333333-3', tier: 86 as const, grossMassKg: 26000 };
    v.containers = [c1, c2, c3];
    const ev = evaluateStowageGate(v, true);
    expect(ev.vgmIssues.some((i) => i.kind === 'COLUMN_STACK_OVERLOAD')).toBe(true);
  });

  it('certifies weighbridge VGM cleanly and appends SHA-256 ledger entry', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const res = certifyContainerVgm(v, ledgers[v.vesselId], {
      containerId: 'cnt-pm-11',
      verifiedMassKg: 24600,
      certificateRef: 'VGM-CATLAI-9918',
      signatory: 'Cat Lai Weighbridge #02'
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.evaluation.vgmIssues).toHaveLength(0);
      expect(res.ledger[res.ledger.length - 1].eventType).toBe('VGM_CERTIFIED');
      expect(res.verification.valid).toBe(true);
    }
  });

  it('rejects VGM certification if verified weight exceeds 30,480 kg', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const res = certifyContainerVgm(v, ledgers[v.vesselId], {
      containerId: 'cnt-pm-11',
      verifiedMassKg: 32500
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('INVALID_VGM_MASS');
  });

  it('rejects VGM certification for unknown container ID', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const res = certifyContainerVgm(v, ledgers[v.vesselId], { containerId: 'unknown-cnt' });
    expect(res.ok).toBe(false);
  });
});

describe('Reefer Thermal Continuity & Cold-Chain Gate', () => {
  it('passes active reefers within +/-1.5 C and continuous power on PORT-418', () => {
    const v = getVoyage('PORT-418');
    const ev = evaluateStowageGate(v, true);
    expect(ev.reeferIssues).toHaveLength(0);
    expect(ev.reeferContainerCount).toBe(2);
  });

  it('blocks PORT-502 reefer OOLU 641820-9 for +2.6 C excursion and 42 min unpowered gap', () => {
    const v = getVoyage('PORT-502');
    const ev = evaluateStowageGate(v, true);
    expect(ev.reeferIssues).toHaveLength(1);
    expect(ev.reeferIssues[0].isoCode).toBe('OOLU 641820-9');
    expect(ev.reeferIssues[0].deltaC).toBe(2.6);
    expect(ev.reeferIssues[0].shorePlugConnected).toBe(false);
  });

  it('blocks negative thermal excursion below -1.5 C tolerance', () => {
    const v = getVoyage('PORT-611');
    const rf = v.containers.find((c) => c.isReefer)!;
    rf.actualTempC = (rf.setpointC ?? -24) - 2.2;
    const ev = evaluateStowageGate(v, true);
    expect(ev.reeferIssues).toHaveLength(1);
  });

  it('stabilizes reefer shore-to-ship power and clears cold-chain gate', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-502');
    const res = stabilizeReeferPower(v, ledgers[v.vesselId], { containerId: 'cnt-nh-05' });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.evaluation.reeferIssues).toHaveLength(0);
      expect(res.ledger[res.ledger.length - 1].eventType).toBe('REEFER_STABILIZED');
    }
  });

  it('rejects reefer stabilization on non-reefer dry container', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const res = stabilizeReeferPower(v, ledgers[v.vesselId], { containerId: 'cnt-pm-01' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('REEFER_NOT_FOUND');
  });
});

describe('Customs Manifest & ISPS ISO 17712 Security Seal Gate', () => {
  it('blocks tampered bolt seal and unverified HS code on HLCU 318842-1 in PORT-502', () => {
    const v = getVoyage('PORT-502');
    const ev = evaluateStowageGate(v, true);
    expect(ev.customsIssues).toHaveLength(1);
    expect(ev.customsIssues[0].sealStatus).toBe('TAMPERED');
    expect(ev.customsIssues[0].customsDeclarationStatus).toBe('UNVERIFIED_HS');
  });

  it('blocks missing bolt seal and DG manifest mismatch', () => {
    const v = getVoyage('PORT-611');
    v.containers[0].sealStatus = 'MISSING';
    v.containers[1].customsDeclarationStatus = 'DG_MANIFEST_MISMATCH';
    const ev = evaluateStowageGate(v, true);
    expect(ev.customsIssues).toHaveLength(2);
  });

  it('clears customs & ISPS gate after physical inspection and re-sealing', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-502');
    const res = verifyCustomsAndSeal(v, ledgers[v.vesselId], {
      containerId: 'cnt-nh-07',
      newSealNumber: 'BOLT-ISPS-8801'
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.evaluation.customsIssues).toHaveLength(0);
      expect(res.ledger[res.ledger.length - 1].eventType).toBe('CUSTOMS_SEAL_VERIFIED');
    }
  });
});

describe('Vessel Transverse Trim, GM Stability & Safe Bay Relocation Solver', () => {
  it('detects Port transverse trim imbalance on initial PORT-418 bay plan (37,000 kg > 18,000 kg)', () => {
    const v = getVoyage('PORT-418');
    const trim = computeTrimAndStability(v);
    expect(trim.heavierSide).toBe('PORT');
    expect(trim.transverseDeltaKg).toBe(37000);
    expect(trim.withinTrimLimit).toBe(false);
  });

  it('flags GM below minimum stability threshold when baseGmMeters is low', () => {
    const v = getVoyage('PORT-611');
    v.baseGmMeters = 1.05;
    const ev = evaluateStowageGate(v, true);
    expect(ev.trimMetrics.withinGmLimit).toBe(false);
    expect(ev.gates.find((g) => g.gateId === 'VESSEL_TRIM_STABILITY_GATE')?.status).toBe('FAIL');
  });

  it('computes deterministic safe bay relocation for MSCU 482910-4 on PORT-418 that also balances trim', () => {
    const v = getVoyage('PORT-418');
    const slot = findSafeRelocationSlot(v, 'cnt-pm-08');
    expect(slot).not.toBeNull();
    expect(slot!.toBay).not.toBe(6);
    expect(slot!.toRow).toBeGreaterThanOrEqual(2); // Moves to Starboard to fix Port list!
    expect(slot!.resultingTrimDeltaKg).toBeLessThanOrEqual(v.maxTransverseTrimDeltaKg);
    expect(slot!.resultingTrimDeltaKg).toBe(600);
  });

  it('executes 1-click container relocation clearing IMDG conflict AND transverse trim simultaneously', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const res = relocateContainer(v, ledgers[v.vesselId], {
      containerId: 'cnt-pm-08',
      actorName: 'Gantry Crane GC-04'
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.evaluation.imdgConflicts).toHaveLength(0);
      expect(res.evaluation.trimMetrics.withinTrimLimit).toBe(true);
      expect(res.evaluation.trimMetrics.transverseDeltaKg).toBe(600);
      expect(res.ledger[res.ledger.length - 1].eventType).toBe('CONTAINER_RELOCATED');
    }
  });

  it('rejects relocation into an already occupied bay-row-tier slot', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const res = relocateContainer(v, ledgers[v.vesselId], {
      containerId: 'cnt-pm-08',
      targetBay: 2,
      targetRow: 0,
      targetTier: 82
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('SLOT_OCCUPIED');
  });

  it('rejects relocation for unknown container ID', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const res = relocateContainer(v, ledgers[v.vesselId], { containerId: 'nope' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('CONTAINER_NOT_FOUND');
  });

  it('invalidates prior departure clearance if a container is physically relocated afterwards', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-704');
    expect(v.departureClearance).not.toBeNull();
    const res = relocateContainer(v, ledgers[v.vesselId], {
      containerId: 'cnt-cv-01',
      targetBay: 6,
      targetRow: 0,
      targetTier: 82
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.snapshot.departureClearance).toBeNull();
      expect(res.evaluation.verdict).toBe('HOLD_FOR_QUORUM');
    }
  });

  it('formats bay-row-tier labels accurately', () => {
    expect(formatSlotLabel(6, 1, 84)).toBe('B06·P1·T84');
    expect(formatSlotLabel(14, 3, 82)).toBe('B14·S2·T82');
  });
});

describe('Port-Captain + Chief-Officer Dual-Quorum Clearance & Separation of Duties', () => {
  it('blocks departure clearance while PORT-418 has unresolved IMDG/VGM violations', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const res = issueDepartureClearance(v, ledgers[v.vesselId], {
      voyageOrIssueKey: 'PORT-418',
      portCaptainId: 'usr-captain-duc',
      portCaptainName: 'Capt. Nguyen Minh Duc',
      chiefOfficerId: 'usr-chief-elena',
      chiefOfficerName: 'C/O Elena Lindqvist',
      clearanceRemarks: 'Attempting early release before re-stowage.'
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('TECHNICAL_GATES_BLOCKED');
  });

  it('rejects same officer acting as both Port Captain and Chief Officer', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-611');
    const res = issueDepartureClearance(v, ledgers[v.vesselId], {
      voyageOrIssueKey: 'PORT-611',
      portCaptainId: 'usr-captain-duc',
      portCaptainName: 'Capt. Nguyen Minh Duc',
      chiefOfficerId: 'usr-captain-duc',
      chiefOfficerName: 'Capt. Nguyen Minh Duc',
      clearanceRemarks: 'Verified harbor pilotage and draft markings.'
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('SEPARATION_OF_DUTIES_SAME_OFFICER');
  });

  it('rejects stowage planner self-approving as Port Captain', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-611');
    const res = issueDepartureClearance(v, ledgers[v.vesselId], {
      voyageOrIssueKey: 'PORT-611',
      portCaptainId: v.plannerAuthorId,
      portCaptainName: v.plannerAuthorName,
      chiefOfficerId: 'usr-chief-elena',
      chiefOfficerName: 'C/O Elena Lindqvist',
      clearanceRemarks: 'Planner self-sign attempt.'
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('SEPARATION_OF_DUTIES_PLANNER_SELF_APPROVAL');
  });

  it('rejects stowage planner self-approving as Chief Officer', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-611');
    const res = issueDepartureClearance(v, ledgers[v.vesselId], {
      voyageOrIssueKey: 'PORT-611',
      portCaptainId: 'usr-captain-duc',
      portCaptainName: 'Capt. Nguyen Minh Duc',
      chiefOfficerId: v.plannerAuthorId,
      chiefOfficerName: v.plannerAuthorName,
      clearanceRemarks: 'Planner co-sign attempt.'
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('SEPARATION_OF_DUTIES_PLANNER_SELF_APPROVAL');
  });

  it('rejects departure clearance with short/missing remarks', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-611');
    const res = issueDepartureClearance(v, ledgers[v.vesselId], {
      voyageOrIssueKey: 'PORT-611',
      portCaptainId: 'usr-captain-duc',
      portCaptainName: 'Capt. Nguyen Minh Duc',
      chiefOfficerId: 'usr-chief-elena',
      chiefOfficerName: 'C/O Elena Lindqvist',
      clearanceRemarks: 'OK'
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('INSUFFICIENT_REMARKS');
  });

  it('seals dual-quorum clearance cleanly on PORT-611 and returns 64-char SHA-256 receipt', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-611');
    const res = issueDepartureClearance(v, ledgers[v.vesselId], {
      voyageOrIssueKey: 'PORT-611',
      portCaptainId: 'usr-captain-duc',
      portCaptainName: 'Capt. Nguyen Minh Duc',
      chiefOfficerId: 'usr-chief-elena',
      chiefOfficerName: 'C/O Elena Lindqvist',
      clearanceRemarks: 'Tug escort ready, pilot boarded, VGM and IMDG manifests verified.'
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.evaluation.verdict).toBe('CLEARED_FOR_DEPARTURE');
      expect(res.evaluation.complianceScore).toBe(100);
      expect(res.snapshot.departureClearance?.receiptHash).toMatch(/^[0-9a-f]{64}$/);
      expect(res.verification.valid).toBe(true);
    }
  });

  it('supports full end-to-end remediation of PORT-418: Relocate -> Certify VGM -> Dual-Quorum Clearance', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v0 = findVoyageByKeyOrId(all, 'PORT-418');

    const step1 = relocateContainer(v0, ledgers[v0.vesselId], { containerId: 'cnt-pm-08' });
    expect(step1.ok).toBe(true);
    if (!step1.ok) return;
    expect(step1.evaluation.imdgConflicts).toHaveLength(0);
    expect(step1.evaluation.trimMetrics.withinTrimLimit).toBe(true);

    const step2 = certifyContainerVgm(step1.snapshot, step1.ledger, { containerId: 'cnt-pm-11' });
    expect(step2.ok).toBe(true);
    if (!step2.ok) return;
    expect(step2.evaluation.technicalGatesPassed).toBe(true);
    expect(step2.evaluation.verdict).toBe('HOLD_FOR_QUORUM');

    const step3 = issueDepartureClearance(step2.snapshot, step2.ledger, {
      voyageOrIssueKey: 'PORT-418',
      portCaptainId: 'usr-captain-duc',
      portCaptainName: 'Capt. Nguyen Minh Duc',
      chiefOfficerId: 'usr-chief-elena',
      chiefOfficerName: 'C/O Elena Lindqvist',
      clearanceRemarks: 'All 6 IMO/SOLAS gates green; berth B12 departure approved.'
    });
    expect(step3.ok).toBe(true);
    if (!step3.ok) return;
    expect(step3.evaluation.verdict).toBe('CLEARED_FOR_DEPARTURE');
    expect(step3.evaluation.complianceScore).toBe(100);
    expect(step3.ledger).toHaveLength(4);
    expect(step3.verification.valid).toBe(true);
  });

  it('supports full end-to-end remediation of PORT-502 (IMDG + Reefer + ISPS Seal -> Clearance)', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v0 = findVoyageByKeyOrId(all, 'PORT-502');

    const s1 = relocateContainer(v0, ledgers[v0.vesselId], { containerId: 'cnt-nh-04' });
    expect(s1.ok).toBe(true);
    if (!s1.ok) return;

    const s2 = stabilizeReeferPower(s1.snapshot, s1.ledger, { containerId: 'cnt-nh-05' });
    expect(s2.ok).toBe(true);
    if (!s2.ok) return;

    const s3 = verifyCustomsAndSeal(s2.snapshot, s2.ledger, { containerId: 'cnt-nh-07' });
    expect(s3.ok).toBe(true);
    if (!s3.ok) return;
    expect(s3.evaluation.technicalGatesPassed).toBe(true);
    expect(s3.evaluation.verdict).toBe('HOLD_FOR_QUORUM');
  });
});

describe('Atlassian Teamwork Graph Cargo Impact Mapping', () => {
  it('maps impacted containers on PORT-418 to downstream Jira Logistics/Customs tickets and teams', () => {
    const v = getVoyage('PORT-418');
    const ev = evaluateStowageGate(v, true);
    const impact = traceCargoImpact(v, ev);

    expect(impact.vesselUrn).toBe('tg:vessel:imo-9841276');
    expect(impact.impactedContainerCount).toBe(3); // Class 5.1, Class 3, Missing VGM
    expect(impact.impactedTeams.length).toBeGreaterThanOrEqual(2);
    expect(impact.impactedTickets[0].severity).toBe('CRITICAL');
    expect(impact.impactedTickets.some((t) => t.jiraTicketKey === 'HAZ-119')).toBe(true);
    expect(impact.impactedTickets.some((t) => t.jiraTicketKey === 'CUST-312')).toBe(true);
  });

  it('reports 0 impacted containers on already-cleared PORT-704', () => {
    const all = cloneVoyages();
    buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-704');
    const ev = evaluateStowageGate(v, true);
    const impact = traceCargoImpact(v, ev);
    expect(ev.verdict).toBe('CLEARED_FOR_DEPARTURE');
    expect(impact.impactedContainerCount).toBe(0);
    expect(impact.impactedTeams).toHaveLength(0);
  });
});

describe('SHA-256 Tamper-Evident Departure Clearance Ledger', () => {
  it('builds valid hash-chained seed ledgers for all 4 voyages', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    for (const v of all) {
      const check = verifyLedgerChain(ledgers[v.vesselId]);
      expect(check.valid).toBe(true);
      expect(check.latestHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('detects payload tampering and forces fail-closed BLOCKED verdict (score 0)', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-704');
    const tampered = ledgers[v.vesselId].map((entry, idx) =>
      idx === 1 ? { ...entry, summary: 'FORGED CLEARANCE SUMMARY' } : entry
    );
    const check = verifyLedgerChain(tampered);
    expect(check.valid).toBe(false);
    expect(check.tamperedSequence).toBe(2);

    const ev = evaluateStowageGate(v, check.valid);
    expect(ev.verdict).toBe('BLOCKED');
    expect(ev.complianceScore).toBe(0);
    expect(ev.ledgerIntact).toBe(false);
  });

  it('detects broken prevHash chain links', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-704');
    const broken = ledgers[v.vesselId].map((entry, idx) =>
      idx === 1 ? { ...entry, prevHash: 'f'.repeat(64) } : entry
    );
    const check = verifyLedgerChain(broken);
    expect(check.valid).toBe(false);
    expect(check.reason).toContain('prevHash');
  });

  it('detects sequence number tampering and empty ledgers', () => {
    expect(verifyLedgerChain([]).valid).toBe(false);
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-704');
    const badSeq = ledgers[v.vesselId].map((e, i) => (i === 0 ? { ...e, sequence: 9 } : e));
    expect(verifyLedgerChain(badSeq).valid).toBe(false);
  });

  it('refuses departure clearance if ledger chain is already tampered', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-611');
    const tampered = ledgers[v.vesselId].map((e) => ({ ...e, summary: 'Tampered entry' }));
    const res = issueDepartureClearance(v, tampered, {
      voyageOrIssueKey: 'PORT-611',
      portCaptainId: 'usr-captain-duc',
      portCaptainName: 'Capt. Nguyen Minh Duc',
      chiefOfficerId: 'usr-chief-elena',
      chiefOfficerName: 'C/O Elena Lindqvist',
      clearanceRemarks: 'Clearance attempt on tampered chain.'
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('LEDGER_TAMPERED');
  });

  it('links newly appended entries to previous entryHash', () => {
    const first = appendLedgerEntry([], {
      vesselId: 'v1',
      jiraIssueKey: 'PORT-1',
      timestamp: '2026-12-04T00:00:00Z',
      eventType: 'VOYAGE_MANIFEST_INGESTED',
      actorSummary: 'Test',
      summary: 'Init',
      verdictAfter: 'BLOCKED',
      payload: { a: 1 }
    });
    const second = appendLedgerEntry(first, {
      vesselId: 'v1',
      jiraIssueKey: 'PORT-1',
      timestamp: '2026-12-04T00:05:00Z',
      eventType: 'JIRA_TRIGGER_AUDIT',
      actorSummary: 'Trigger',
      summary: 'Audit',
      verdictAfter: 'BLOCKED',
      payload: { b: 2 }
    });
    expect(second[1].prevHash).toBe(first[0].entryHash);
    expect(verifyLedgerChain(second).valid).toBe(true);
  });
});

describe('Rovo MCP JSON-RPC 2.0 Server & Tool Handlers', () => {
  function makeStore() {
    const snapshots = cloneVoyages();
    const ledgers = buildSeedLedgers(snapshots);
    return { snapshots, ledgers };
  }

  it('exposes exact 3 required MCP tools', () => {
    expect(PORTCUSTOMS_MCP_TOOLS.map((t) => t.name)).toEqual([
      'evaluate_stowage_gate',
      'check_imdg_segregation',
      'issue_departure_clearance'
    ]);
  });

  it('handles JSON-RPC 2.0 initialize handshake', () => {
    const out = handleMcpJsonRpcRequest(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
      makeStore()
    );
    expect(out.response.error).toBeUndefined();
    expect((out.response.result?.serverInfo as { name: string }).name).toBe('portcustoms-forge-mcp');
  });

  it('handles JSON-RPC 2.0 tools/list', () => {
    const out = handleMcpJsonRpcRequest(
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      makeStore()
    );
    expect(Array.isArray(out.response.result?.tools)).toBe(true);
    expect((out.response.result?.tools as unknown[]).length).toBe(3);
  });

  it('executes evaluate_stowage_gate via tools/call for PORT-418', () => {
    const out = handleMcpJsonRpcRequest(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'evaluate_stowage_gate', arguments: { voyageOrIssueKey: 'PORT-418' } }
      }),
      makeStore()
    );
    expect(out.response.error).toBeUndefined();
    const sc = out.response.result?.structuredContent as Record<string, unknown>;
    expect(sc.verdict).toBe('BLOCKED');
    expect(sc.jiraIssueKey).toBe('PORT-418');
  });

  it('executes check_imdg_segregation with and without ISO container filter', () => {
    const store = makeStore();
    const allConflicts = executeMcpTool('check-imdg-segregation', { voyageOrIssueKey: 'PORT-418' }, store);
    expect(allConflicts.execution.ok).toBe(true);
    expect(allConflicts.execution.structuredContent.imdgConflictCount).toBe(1);

    const filtered = executeMcpTool(
      'check_imdg_segregation',
      { voyageOrIssueKey: 'PORT-418', containerIsoCode: 'MSCU 482910-4' },
      store
    );
    expect(filtered.execution.structuredContent.imdgConflictCount).toBe(1);

    const noMatch = executeMcpTool(
      'check_imdg_segregation',
      { voyageOrIssueKey: 'PORT-418', containerIsoCode: 'TCLU 228190-6' },
      store
    );
    expect(noMatch.execution.structuredContent.imdgConflictCount).toBe(0);
  });

  it('executes issue_departure_clearance via JSON-RPC 2.0 and returns updated snapshot & ledger', () => {
    const store = makeStore();
    const out = handleMcpJsonRpcRequest(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'issue_departure_clearance',
          arguments: {
            voyageOrIssueKey: 'PORT-611',
            portCaptainId: 'usr-captain-duc',
            portCaptainName: 'Capt. Nguyen Minh Duc',
            chiefOfficerId: 'usr-chief-elena',
            chiefOfficerName: 'C/O Elena Lindqvist',
            clearanceRemarks: 'Verified pilotage and berth release via Rovo MCP.'
          }
        }
      }),
      store
    );
    expect(out.response.error).toBeUndefined();
    expect(out.response.result?.isError).toBe(false);
    expect(out.updatedSnapshot?.departureClearance).not.toBeNull();
    expect(out.updatedLedger?.length).toBe(2);
  });

  it('returns isError=true when issue_departure_clearance violates separation of duties', () => {
    const out = handleMcpJsonRpcRequest(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'issue_departure_clearance',
          arguments: {
            voyageOrIssueKey: 'PORT-611',
            portCaptainId: 'usr-planner-tran',
            portCaptainName: 'Tran Gia Huy',
            chiefOfficerId: 'usr-chief-elena',
            chiefOfficerName: 'C/O Elena Lindqvist',
            clearanceRemarks: 'Invalid planner self-approval attempt.'
          }
        }
      }),
      makeStore()
    );
    expect(out.response.result?.isError).toBe(true);
    expect(out.updatedSnapshot).toBeUndefined();
  });

  it('returns JSON-RPC -32700 parse error on malformed JSON', () => {
    const out = handleMcpJsonRpcRequest('{bad-json', makeStore());
    expect(out.response.error?.code).toBe(-32700);
  });

  it('returns JSON-RPC -32600 invalid request when jsonrpc != 2.0', () => {
    const out = handleMcpJsonRpcRequest(JSON.stringify({ jsonrpc: '1.0', method: 'initialize' }), makeStore());
    expect(out.response.error?.code).toBe(-32600);
  });

  it('returns JSON-RPC -32602 when tools/call omits tool name', () => {
    const out = handleMcpJsonRpcRequest(
      JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: {} }),
      makeStore()
    );
    expect(out.response.error?.code).toBe(-32602);
  });

  it('returns JSON-RPC -32601 for unknown method or unknown tool', () => {
    const unknownMethod = handleMcpJsonRpcRequest(
      JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'unknown/op' }),
      makeStore()
    );
    expect(unknownMethod.response.error?.code).toBe(-32601);

    const unknownTool = handleMcpJsonRpcRequest(
      JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'bad_tool' } }),
      makeStore()
    );
    expect(unknownTool.response.error?.code).toBe(-32601);
  });
});

describe('Fixture Lookup, Approver Directory & Audit Export Generators', () => {
  it('resolves voyages by Jira key, vessel ID, voyage number, IMO number, or partial name', () => {
    const all = cloneVoyages();
    expect(findVoyageByKeyOrId(all, 'PORT-502').vesselName).toBe('MV Nordic Horizon');
    expect(findVoyageByKeyOrId(all, 'VOY-2619S').jiraIssueKey).toBe('PORT-611');
    expect(findVoyageByKeyOrId(all, 'IMO 9804912').jiraIssueKey).toBe('PORT-704');
    expect(findVoyageByKeyOrId(all, 'pacific').jiraIssueKey).toBe('PORT-418');
    expect(findVoyageByKeyOrId(all, undefined).jiraIssueKey).toBe('PORT-418');
  });

  it('includes Port Captains, Chief Officers, and Stowage Planner in approver directory', () => {
    expect(APPROVER_DIRECTORY.some((a) => a.role === 'PORT_CAPTAIN')).toBe(true);
    expect(APPROVER_DIRECTORY.some((a) => a.role === 'CHIEF_OFFICER')).toBe(true);
    expect(APPROVER_DIRECTORY.some((a) => a.role === 'STOWAGE_PLANNER')).toBe(true);
  });

  it('exports Markdown brief and valid Jira ADF v1 document', () => {
    const all = cloneVoyages();
    const ledgers = buildSeedLedgers(all);
    const v = findVoyageByKeyOrId(all, 'PORT-418');
    const verification = verifyLedgerChain(ledgers[v.vesselId]);
    const ev = evaluateStowageGate(v, verification.valid);
    const impact = traceCargoImpact(v, ev);

    const md = exportDepartureBriefMarkdown(v, ev, impact, ledgers[v.vesselId], verification);
    expect(md).toContain('PortCustoms Forge Departure Compliance Brief');
    expect(md).toContain('MV Pacific Meridian');
    expect(md).toContain('IMDG 7.2.4 Hazmat Segregation');

    const adf = exportDepartureBriefAdf(v, ev, impact, ledgers[v.vesselId], verification);
    expect(adf.type).toBe('doc');
    expect(adf.version).toBe(1);
    expect(Array.isArray(adf.content)).toBe(true);
  });
});
