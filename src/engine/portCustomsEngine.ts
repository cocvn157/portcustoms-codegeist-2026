import { canonicalJson, sha256Hex } from './sha256';
import type {
  CargoImpactNode,
  ContainerUnit,
  CustomsSealIssue,
  DepartureLedgerEntry,
  DepartureVerdict,
  GateCheckResult,
  ImdgClass,
  ImdgConflict,
  IssueClearanceInput,
  LedgerEventType,
  LedgerVerificationResult,
  MutationResult,
  ReeferThermalIssue,
  SafeRelocationSlot,
  SegregationCode,
  SegregationLabel,
  SolasVgmIssue,
  StowageGateEvaluation,
  TeamworkCargoImpactGraph,
  TrimStabilityMetrics,
  VesselBay,
  VesselRowIndex,
  VesselTier,
  VesselVoyageSnapshot,
  VgmMethod
} from './types';

export const VESSEL_BAYS: VesselBay[] = [2, 6, 10, 14];
export const VESSEL_ROWS: VesselRowIndex[] = [0, 1, 2, 3];
export const VESSEL_TIERS: VesselTier[] = [82, 84, 86];

export const ROW_LABELS: Record<VesselRowIndex, string> = {
  0: 'P2',
  1: 'P1',
  2: 'S1',
  3: 'S2'
};

export const IMDG_CLASS_META: Record<
  ImdgClass,
  { name: string; shortLabel: string; color: string; bg: string }
> = {
  NONE: { name: 'General Cargo', shortLabel: 'GEN', color: '#475569', bg: '#F1F5F9' },
  '2.1': { name: 'Flammable Gas', shortLabel: '2.1', color: '#B91C1C', bg: '#FEE2E2' },
  '3': { name: 'Flammable Liquid', shortLabel: '3', color: '#C81E1E', bg: '#FEE2E2' },
  '4.3': { name: 'Dangerous When Wet', shortLabel: '4.3', color: '#1D4ED8', bg: '#DBEAFE' },
  '5.1': { name: 'Oxidizing Substance', shortLabel: '5.1', color: '#B45309', bg: '#FEF3C7' },
  '6.1': { name: 'Toxic Substance', shortLabel: '6.1', color: '#334155', bg: '#E2E8F0' },
  '8': { name: 'Corrosive Substance', shortLabel: '8', color: '#0F172A', bg: '#E2E8F0' }
};

export function formatSlotLabel(bay: VesselBay, row: VesselRowIndex, tier: VesselTier): string {
  return `B${String(bay).padStart(2, '0')}·${ROW_LABELS[row]}·T${tier}`;
}

export function getSegregationRequirement(
  classA: ImdgClass,
  classB: ImdgClass
): { code: SegregationCode; label: SegregationLabel; ruleNote: string } {
  if (classA === 'NONE' || classB === 'NONE' || classA === classB) {
    return { code: 0, label: 'COMPATIBLE', ruleNote: 'Compatible stowage under IMDG Table 7.2.4' };
  }
  const pair = [classA, classB].sort().join('|');
  switch (pair) {
    case '3|4.3':
      return {
        code: 3,
        label: 'SEPARATED_BY_COMPLETE_COMPARTMENT',
        ruleNote: 'IMDG 7.2.4 Code 3: Class 3 Flammable Liquid and Class 4.3 Dangerous-When-Wet require >= 2 bays separation'
      };
    case '3|5.1':
      return {
        code: 2,
        label: 'SEPARATED_FROM',
        ruleNote: 'IMDG 7.2.4 Code 2: Class 5.1 Oxidizer and Class 3 Flammable Liquid must be separated by at least 1 full bay'
      };
    case '4.3|8':
      return {
        code: 2,
        label: 'SEPARATED_FROM',
        ruleNote: 'IMDG 7.2.4 Code 2: Class 8 Corrosive and Class 4.3 Dangerous-When-Wet must be separated by at least 1 full bay'
      };
    case '4.3|5.1':
      return {
        code: 2,
        label: 'SEPARATED_FROM',
        ruleNote: 'IMDG 7.2.4 Code 2: Class 5.1 Oxidizer and Class 4.3 Dangerous-When-Wet must be separated by at least 1 full bay'
      };
    case '2.1|5.1':
      return {
        code: 2,
        label: 'SEPARATED_FROM',
        ruleNote: 'IMDG 7.2.4 Code 2: Class 2.1 Flammable Gas and Class 5.1 Oxidizer must be separated by at least 1 full bay'
      };
    case '5.1|8':
      return {
        code: 2,
        label: 'SEPARATED_FROM',
        ruleNote: 'IMDG 7.2.4 Code 2: Class 5.1 Oxidizer and Class 8 Corrosive must be separated by at least 1 full bay'
      };
    case '2.1|3':
      return {
        code: 1,
        label: 'AWAY_FROM',
        ruleNote: 'IMDG 7.2.4 Code 1: Class 2.1 Flammable Gas and Class 3 Flammable Liquid must not occupy adjacent row/tier slots'
      };
    case '3|6.1':
      return {
        code: 1,
        label: 'AWAY_FROM',
        ruleNote: 'IMDG 7.2.4 Code 1: Class 3 Flammable Liquid and Class 6.1 Toxic must not occupy adjacent row/tier slots'
      };
    default:
      return { code: 0, label: 'COMPATIBLE', ruleNote: 'Compatible stowage under IMDG Table 7.2.4' };
  }
}

export function isPairSegregationViolated(
  a: Pick<ContainerUnit, 'bay' | 'row' | 'tier' | 'imdgClass'>,
  b: Pick<ContainerUnit, 'bay' | 'row' | 'tier' | 'imdgClass'>
): { violated: boolean; code: SegregationCode; label: SegregationLabel; bayGap: number; ruleNote: string } {
  const req = getSegregationRequirement(a.imdgClass, b.imdgClass);
  const bayGap = Math.abs(a.bay - b.bay) / 4; // Bays step by 4 (02, 06, 10, 14) -> integer bay intervals

  if (req.code === 0) {
    return { violated: false, code: 0, label: req.label, bayGap, ruleNote: req.ruleNote };
  }
  if (req.code === 1) {
    const tierGap = Math.abs(a.tier - b.tier) / 2;
    const rowGap = Math.abs(a.row - b.row);
    const violated = bayGap === 0 && rowGap <= 1 && tierGap <= 1;
    return { violated, code: 1, label: req.label, bayGap, ruleNote: req.ruleNote };
  }
  if (req.code === 2) {
    const violated = bayGap < 1;
    return { violated, code: 2, label: req.label, bayGap, ruleNote: req.ruleNote };
  }
  const violated = bayGap < 2;
  return { violated, code: 3, label: req.label, bayGap, ruleNote: req.ruleNote };
}

export function computeTrimAndStability(snapshot: VesselVoyageSnapshot): TrimStabilityMetrics {
  let portTotalKg = 0;
  let starboardTotalKg = 0;
  let upperTierKg = 0;
  let totalCargoMassKg = 0;

  for (const c of snapshot.containers) {
    totalCargoMassKg += c.grossMassKg;
    if (c.row <= 1) {
      portTotalKg += c.grossMassKg;
    } else {
      starboardTotalKg += c.grossMassKg;
    }
    if (c.tier >= 84) {
      upperTierKg += c.grossMassKg;
    }
  }

  const transverseDeltaKg = Math.abs(portTotalKg - starboardTotalKg);
  const heavierSide: TrimStabilityMetrics['heavierSide'] =
    portTotalKg > starboardTotalKg
      ? 'PORT'
      : starboardTotalKg > portTotalKg
        ? 'STARBOARD'
        : 'BALANCED';

  const estimatedHeelDeg = Number(((transverseDeltaKg / 14500) * 1.15).toFixed(2));
  const upperTierMassRatio = totalCargoMassKg > 0 ? upperTierKg / totalCargoMassKg : 0;
  const trimPenalty = transverseDeltaKg > snapshot.maxTransverseTrimDeltaKg ? 0.18 : 0;
  const computedGmMeters = Number(
    Math.max(0.65, snapshot.baseGmMeters - upperTierMassRatio * 0.72 - trimPenalty).toFixed(2)
  );

  return {
    portTotalKg,
    starboardTotalKg,
    transverseDeltaKg,
    heavierSide,
    estimatedHeelDeg,
    computedGmMeters,
    upperTierMassRatio: Number(upperTierMassRatio.toFixed(3)),
    totalCargoMassKg,
    withinTrimLimit: transverseDeltaKg <= snapshot.maxTransverseTrimDeltaKg,
    withinGmLimit: computedGmMeters >= snapshot.minGmMeters
  };
}

export function findSafeRelocationSlot(
  snapshot: VesselVoyageSnapshot,
  containerId: string
): SafeRelocationSlot | null {
  const target = snapshot.containers.find((c) => c.containerId === containerId);
  if (!target) return null;

  const others = snapshot.containers.filter((c) => c.containerId !== containerId);
  const occupied = new Set(others.map((c) => `${c.bay}:${c.row}:${c.tier}`));

  let best: { slot: SafeRelocationSlot; score: number } | null = null;

  for (const bay of VESSEL_BAYS) {
    for (const row of VESSEL_ROWS) {
      for (const tier of VESSEL_TIERS) {
        if (bay === target.bay && row === target.row && tier === target.tier) continue;
        if (occupied.has(`${bay}:${row}:${tier}`)) continue;

        // Require base support if tier > 82
        if (tier > 82) {
          const belowTier = (tier - 2) as VesselTier;
          const below = others.find((c) => c.bay === bay && c.row === row && c.tier === belowTier);
          if (!below) continue;
          // Enforce SOLAS heavy-over-light check
          if (target.grossMassKg - below.grossMassKg > snapshot.maxHeavyOverLightDeltaKg) continue;
        }

        // Check column stack weight
        const colWeight =
          others
            .filter((c) => c.bay === bay && c.row === row)
            .reduce((sum, c) => sum + c.grossMassKg, 0) + target.grossMassKg;
        if (colWeight > snapshot.maxColumnStackKg) continue;

        // Check zero IMDG conflicts against all other containers
        const candidate: ContainerUnit = { ...target, bay, row, tier };
        const hasImdgViolation = others.some(
          (other) => isPairSegregationViolated(candidate, other).violated
        );
        if (hasImdgViolation) continue;

        // Compute resulting trim delta
        const testSnapshot: VesselVoyageSnapshot = {
          ...snapshot,
          containers: [...others, candidate]
        };
        const trim = computeTrimAndStability(testSnapshot);
        // Prefer lower transverse trim delta, lower tier (better GM), and larger bay separation
        const tierPenalty = (tier - 82) * 1200;
        const score = trim.transverseDeltaKg + tierPenalty;

        if (!best || score < best.score) {
          best = {
            score,
            slot: {
              containerId: target.containerId,
              containerIso: target.isoCode,
              fromBay: target.bay,
              fromRow: target.row,
              fromTier: target.tier,
              toBay: bay,
              toRow: row,
              toTier: tier,
              fromSlotLabel: formatSlotLabel(target.bay, target.row, target.tier),
              toSlotLabel: formatSlotLabel(bay, row, tier),
              resultingTrimDeltaKg: trim.transverseDeltaKg
            }
          };
        }
      }
    }
  }

  return best?.slot ?? null;
}

export function evaluateStowageGate(
  snapshot: VesselVoyageSnapshot,
  ledgerIntact = true
): StowageGateEvaluation {
  // 1. IMDG Code 7.2.4 Hazmat Segregation Matrix
  const imdgConflicts: ImdgConflict[] = [];
  for (let i = 0; i < snapshot.containers.length; i += 1) {
    for (let j = i + 1; j < snapshot.containers.length; j += 1) {
      const a = snapshot.containers[i];
      const b = snapshot.containers[j];
      const check = isPairSegregationViolated(a, b);
      if (check.violated) {
        const slotA = findSafeRelocationSlot(snapshot, a.containerId);
        const slotB = findSafeRelocationSlot(snapshot, b.containerId);
        let recommendedSlot = slotA ?? slotB;
        if (slotA && slotB) {
          recommendedSlot =
            slotB.resultingTrimDeltaKg < slotA.resultingTrimDeltaKg ? slotB : slotA;
        }
        imdgConflicts.push({
          conflictId: `IMDG-${a.containerId}-${b.containerId}`,
          containerAId: a.containerId,
          containerAIso: a.isoCode,
          classA: a.imdgClass,
          slotA: formatSlotLabel(a.bay, a.row, a.tier),
          containerBId: b.containerId,
          containerBIso: b.isoCode,
          classB: b.imdgClass,
          slotB: formatSlotLabel(b.bay, b.row, b.tier),
          requiredCode: check.code,
          requiredLabel: check.label,
          baySeparation: check.bayGap,
          reason: check.ruleNote,
          recommendedSlot
        });
      }
    }
  }

  // 2. SOLAS Ch. VI VGM & Stack Weight Gate
  const vgmIssues: SolasVgmIssue[] = [];
  const columnMap = new Map<string, ContainerUnit[]>();

  for (const c of snapshot.containers) {
    const slotLabel = formatSlotLabel(c.bay, c.row, c.tier);
    if (!c.vgmCertified || !c.vgmCertificateRef || !c.shipperSignatory) {
      vgmIssues.push({
        containerId: c.containerId,
        isoCode: c.isoCode,
        slotLabel,
        kind: 'MISSING_VGM',
        detail: `${c.isoCode} (${slotLabel}) lacks signed SOLAS Ch. VI VGM weighbridge certificate`,
        grossMassKg: c.grossMassKg
      });
    }
    if (c.grossMassKg > snapshot.maxContainerGrossKg) {
      vgmIssues.push({
        containerId: c.containerId,
        isoCode: c.isoCode,
        slotLabel,
        kind: 'OVERWEIGHT_ISO_MAX',
        detail: `${c.isoCode} (${c.grossMassKg.toLocaleString('en-US')} kg) exceeds ISO 668 max gross mass (${snapshot.maxContainerGrossKg.toLocaleString('en-US')} kg)`,
        grossMassKg: c.grossMassKg
      });
    }
    const colKey = `${c.bay}:${c.row}`;
    const list = columnMap.get(colKey) ?? [];
    list.push(c);
    columnMap.set(colKey, list);
  }

  for (const [, colUnits] of columnMap.entries()) {
    const sorted = [...colUnits].sort((a, b) => a.tier - b.tier);
    const colSum = sorted.reduce((acc, item) => acc + item.grossMassKg, 0);
    if (colSum > snapshot.maxColumnStackKg) {
      const topUnit = sorted[sorted.length - 1];
      vgmIssues.push({
        containerId: topUnit.containerId,
        isoCode: topUnit.isoCode,
        slotLabel: formatSlotLabel(topUnit.bay, topUnit.row, topUnit.tier),
        kind: 'COLUMN_STACK_OVERLOAD',
        detail: `Bay ${String(topUnit.bay).padStart(2, '0')} ${ROW_LABELS[topUnit.row]} stack mass ${colSum.toLocaleString('en-US')} kg exceeds ${snapshot.maxColumnStackKg.toLocaleString('en-US')} kg deck limit`,
        grossMassKg: colSum
      });
    }
    for (let k = 1; k < sorted.length; k += 1) {
      const lower = sorted[k - 1];
      const upper = sorted[k];
      if (upper.grossMassKg - lower.grossMassKg > snapshot.maxHeavyOverLightDeltaKg) {
        vgmIssues.push({
          containerId: upper.containerId,
          isoCode: upper.isoCode,
          slotLabel: formatSlotLabel(upper.bay, upper.row, upper.tier),
          kind: 'HEAVY_OVER_LIGHT',
          detail: `${upper.isoCode} (${upper.grossMassKg.toLocaleString('en-US')} kg at T${upper.tier}) stowed over lighter ${lower.isoCode} (${lower.grossMassKg.toLocaleString('en-US')} kg at T${lower.tier})`,
          grossMassKg: upper.grossMassKg
        });
      }
    }
  }

  // 3. Reefer Thermal Continuity Gate
  const reeferIssues: ReeferThermalIssue[] = [];
  for (const c of snapshot.containers) {
    if (!c.isReefer) continue;
    const setpoint = c.setpointC ?? 0;
    const actual = c.actualTempC ?? 0;
    const delta = Number((actual - setpoint).toFixed(1));
    const absDelta = Math.abs(delta);
    const thermalExceeded = absDelta > snapshot.maxReeferExcursionC;
    const powerFailed = !c.shorePlugConnected || c.powerGapMinutes > snapshot.maxReeferPowerGapMin;

    if (thermalExceeded || powerFailed) {
      const parts: string[] = [];
      if (thermalExceeded) {
        parts.push(`thermal excursion ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} C (limit +/-${snapshot.maxReeferExcursionC.toFixed(1)} C)`);
      }
      if (!c.shorePlugConnected) {
        parts.push('shore-to-ship power plug disconnected');
      }
      if (c.powerGapMinutes > snapshot.maxReeferPowerGapMin) {
        parts.push(`unpowered gap ${c.powerGapMinutes} min (max ${snapshot.maxReeferPowerGapMin} min)`);
      }
      reeferIssues.push({
        containerId: c.containerId,
        isoCode: c.isoCode,
        slotLabel: formatSlotLabel(c.bay, c.row, c.tier),
        setpointC: setpoint,
        actualTempC: actual,
        deltaC: delta,
        shorePlugConnected: c.shorePlugConnected,
        powerGapMinutes: c.powerGapMinutes,
        detail: `${c.isoCode} (${formatSlotLabel(c.bay, c.row, c.tier)}): ${parts.join('; ')}`
      });
    }
  }

  // 4. Customs Manifest & ISPS Security Seal Gate
  const customsIssues: CustomsSealIssue[] = [];
  for (const c of snapshot.containers) {
    if (c.sealStatus !== 'INTACT' || c.customsDeclarationStatus !== 'VERIFIED') {
      const reasons: string[] = [];
      if (c.sealStatus !== 'INTACT') {
        reasons.push(`ISO 17712 bolt seal ${c.sealNumber} status is ${c.sealStatus}`);
      }
      if (c.customsDeclarationStatus !== 'VERIFIED') {
        reasons.push(`Customs HS ${c.hsCode} declaration is ${c.customsDeclarationStatus}`);
      }
      customsIssues.push({
        containerId: c.containerId,
        isoCode: c.isoCode,
        slotLabel: formatSlotLabel(c.bay, c.row, c.tier),
        sealNumber: c.sealNumber,
        sealStatus: c.sealStatus,
        customsDeclarationStatus: c.customsDeclarationStatus,
        hsCode: c.hsCode,
        detail: `${c.isoCode}: ${reasons.join('; ')}`
      });
    }
  }

  // 5. Vessel Transverse Trim & GM Stability Gate
  const trimMetrics = computeTrimAndStability(snapshot);
  const trimViolations: string[] = [];
  if (!trimMetrics.withinTrimLimit) {
    trimViolations.push(
      `Transverse imbalance ${trimMetrics.transverseDeltaKg.toLocaleString('en-US')} kg toward ${trimMetrics.heavierSide} exceeds ${snapshot.maxTransverseTrimDeltaKg.toLocaleString('en-US')} kg threshold (heel ${trimMetrics.estimatedHeelDeg} deg)`
    );
  }
  if (!trimMetrics.withinGmLimit) {
    trimViolations.push(
      `Computed metacentric height GM ${trimMetrics.computedGmMeters} m is below minimum ${snapshot.minGmMeters} m stability margin`
    );
  }

  const technicalGatesPassed =
    imdgConflicts.length === 0 &&
    vgmIssues.length === 0 &&
    reeferIssues.length === 0 &&
    customsIssues.length === 0 &&
    trimViolations.length === 0 &&
    ledgerIntact;

  // 6. Dual-Quorum Departure Gate (Port Captain + Chief Officer, separated from stowage planner)
  const clearance = snapshot.departureClearance;
  const dualQuorumViolations: string[] = [];
  if (!ledgerIntact) {
    dualQuorumViolations.push('SHA-256 Departure Clearance Ledger integrity check FAILED — fail-closed lock engaged');
  }
  if (!technicalGatesPassed) {
    dualQuorumViolations.push('Dual-quorum sign-off locked until all 5 IMO/SOLAS technical gates pass');
  }
  if (!clearance) {
    dualQuorumViolations.push('Awaiting independent Port Captain and Chief Officer departure clearance signatures');
  } else {
    if (clearance.portCaptainId === clearance.chiefOfficerId) {
      dualQuorumViolations.push('Separation of duties violation: Port Captain and Chief Officer must be distinct officers');
    }
    if (
      clearance.portCaptainId === snapshot.plannerAuthorId ||
      clearance.chiefOfficerId === snapshot.plannerAuthorId
    ) {
      dualQuorumViolations.push('Separation of duties violation: stowage planner cannot self-approve departure clearance');
    }
  }

  const dualQuorumPassed = technicalGatesPassed && clearance !== null && dualQuorumViolations.length === 0;

  const gates: GateCheckResult[] = [
    {
      gateId: 'IMDG_SEGREGATION_MATRIX',
      title: 'IMDG 7.2.4 Hazmat Segregation',
      standardRef: 'IMO IMDG Code 7.2.4',
      status: imdgConflicts.length === 0 ? 'PASS' : 'FAIL',
      summary:
        imdgConflicts.length === 0
          ? 'All dangerous-goods pairs satisfy Table 7.2.4 separation codes'
          : `${imdgConflicts.length} incompatible hazmat pair${imdgConflicts.length > 1 ? 's' : ''} blocking berth departure`,
      violationCount: imdgConflicts.length,
      violations: imdgConflicts.map(
        (c) => `${c.containerAIso} (Class ${c.classA} @ ${c.slotA}) vs ${c.containerBIso} (Class ${c.classB} @ ${c.slotB}) — ${c.requiredLabel}`
      )
    },
    {
      gateId: 'SOLAS_VGM_WEIGHT_GATE',
      title: 'SOLAS Ch. VI VGM & Stack Weight',
      standardRef: 'SOLAS Ch. VI Reg. 2',
      status: vgmIssues.length === 0 ? 'PASS' : 'FAIL',
      summary:
        vgmIssues.length === 0
          ? `All ${snapshot.containers.length} units VGM-verified within ISO & stack limits`
          : `${vgmIssues.length} VGM or stack-weight block${vgmIssues.length > 1 ? 's' : ''} requiring verification`,
      violationCount: vgmIssues.length,
      violations: vgmIssues.map((v) => v.detail)
    },
    {
      gateId: 'REEFER_COLD_CHAIN_GATE',
      title: 'Reefer Thermal Continuity',
      standardRef: 'GDP Cold-Chain +/-1.5 C',
      status: reeferIssues.length === 0 ? 'PASS' : 'FAIL',
      summary:
        reeferIssues.length === 0
          ? 'All active reefers within +/-1.5 C setpoint and continuous power'
          : `${reeferIssues.length} reefer thermal or shore-power excursion${reeferIssues.length > 1 ? 's' : ''}`,
      violationCount: reeferIssues.length,
      violations: reeferIssues.map((r) => r.detail)
    },
    {
      gateId: 'CUSTOMS_ISPS_SEAL_GATE',
      title: 'Customs Manifest & ISPS Seals',
      standardRef: 'ISPS Code / ISO 17712',
      status: customsIssues.length === 0 ? 'PASS' : 'FAIL',
      summary:
        customsIssues.length === 0
          ? 'All ISO 17712 bolt seals intact and HS/DG declarations verified'
          : `${customsIssues.length} seal tamper or customs manifest mismatch`,
      violationCount: customsIssues.length,
      violations: customsIssues.map((c) => c.detail)
    },
    {
      gateId: 'VESSEL_TRIM_STABILITY_GATE',
      title: 'Transverse Trim & GM Stability',
      standardRef: 'IMO IS Code 2008',
      status: trimViolations.length === 0 ? 'PASS' : 'FAIL',
      summary:
        trimViolations.length === 0
          ? `Trim delta ${trimMetrics.transverseDeltaKg.toLocaleString('en-US')} kg, GM ${trimMetrics.computedGmMeters} m within margin`
          : `Port/Starboard delta ${trimMetrics.transverseDeltaKg.toLocaleString('en-US')} kg (${trimMetrics.heavierSide}) exceeds ${snapshot.maxTransverseTrimDeltaKg.toLocaleString('en-US')} kg`,
      violationCount: trimViolations.length,
      violations: trimViolations
    },
    {
      gateId: 'DUAL_QUORUM_DEPARTURE_GATE',
      title: 'Port-Captain + Chief-Officer Quorum',
      standardRef: 'Harbor Master SoD Policy',
      status: dualQuorumPassed ? 'PASS' : 'FAIL',
      summary: dualQuorumPassed
        ? `Cleared by ${clearance?.portCaptainName} & ${clearance?.chiefOfficerName}`
        : technicalGatesPassed
          ? 'All 5 technical gates green — ready for dual-quorum sign-off'
          : 'Locked until technical IMO/SOLAS blocks clear',
      violationCount: dualQuorumViolations.length,
      violations: dualQuorumViolations
    }
  ];

  const blockingReasons = gates.flatMap((g) => (g.status === 'FAIL' ? g.violations : []));

  let verdict: DepartureVerdict = 'BLOCKED';
  if (dualQuorumPassed) {
    verdict = 'CLEARED_FOR_DEPARTURE';
  } else if (technicalGatesPassed) {
    verdict = 'HOLD_FOR_QUORUM';
  }

  // Deterministic compliance score (0-100)
  const techPassedCount = gates.slice(0, 5).filter((g) => g.status === 'PASS').length;
  let complianceScore = techPassedCount * 17;
  if (dualQuorumPassed) complianceScore = 100;
  else if (technicalGatesPassed) complianceScore = 88;
  if (!ledgerIntact) complianceScore = 0;

  const recommendedRelocations = imdgConflicts
    .map((c) => c.recommendedSlot)
    .filter((s): s is SafeRelocationSlot => s !== null);

  return {
    vesselId: snapshot.vesselId,
    jiraIssueKey: snapshot.jiraIssueKey,
    verdict,
    complianceScore,
    technicalGatesPassed,
    ledgerIntact,
    gates,
    imdgConflicts,
    vgmIssues,
    reeferIssues,
    customsIssues,
    trimMetrics,
    blockingReasons,
    recommendedRelocations,
    hazmatContainerCount: snapshot.containers.filter((c) => c.imdgClass !== 'NONE').length,
    reeferContainerCount: snapshot.containers.filter((c) => c.isReefer).length,
    totalContainers: snapshot.containers.length
  };
}

export function traceCargoImpact(
  snapshot: VesselVoyageSnapshot,
  evaluation: StowageGateEvaluation
): TeamworkCargoImpactGraph {
  const issueMap = new Map<string, { severity: 'CRITICAL' | 'HIGH'; summaries: string[] }>();

  const registerIssue = (containerId: string, severity: 'CRITICAL' | 'HIGH', text: string) => {
    const existing = issueMap.get(containerId) ?? { severity, summaries: [] };
    if (severity === 'CRITICAL') existing.severity = 'CRITICAL';
    existing.summaries.push(text);
    issueMap.set(containerId, existing);
  };

  for (const c of evaluation.imdgConflicts) {
    registerIssue(c.containerAId, 'CRITICAL', `IMDG ${c.requiredLabel} conflict with ${c.containerBIso}`);
    registerIssue(c.containerBId, 'CRITICAL', `IMDG ${c.requiredLabel} conflict with ${c.containerAIso}`);
  }
  for (const v of evaluation.vgmIssues) {
    registerIssue(v.containerId, 'CRITICAL', v.detail);
  }
  for (const r of evaluation.reeferIssues) {
    registerIssue(r.containerId, 'CRITICAL', r.detail);
  }
  for (const s of evaluation.customsIssues) {
    registerIssue(s.containerId, 'HIGH', s.detail);
  }

  const impactedTickets: CargoImpactNode[] = snapshot.containers.map((c) => {
    const found = issueMap.get(c.containerId);
    return {
      containerId: c.containerId,
      isoCode: c.isoCode,
      slotLabel: formatSlotLabel(c.bay, c.row, c.tier),
      imdgClass: c.imdgClass,
      issueSummary: found ? found.summaries.join(' | ') : 'Compliant stowage — no departure hold',
      severity: found ? found.severity : 'NOMINAL',
      jiraTicketKey: c.graphLink.jiraTicketKey,
      jiraTicketSummary: c.graphLink.jiraTicketSummary,
      ticketUrn: c.graphLink.ticketUrn,
      cargoOwnerTeam: c.graphLink.cargoOwnerTeam,
      teamUrn: c.graphLink.teamUrn,
      freightForwarder: c.graphLink.freightForwarder,
      customsBroker: c.graphLink.customsBroker,
      slaImpactHours: c.graphLink.slaImpactHours,
      confluenceSopTitle: c.graphLink.confluenceSopTitle,
      confluenceSopUrn: c.graphLink.confluenceSopUrn
    };
  });

  // Sort critical/high first
  const severityOrder = { CRITICAL: 0, HIGH: 1, NOMINAL: 2 };
  impactedTickets.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  const teamCounts = new Map<string, { teamName: string; teamUrn: string; ticketCount: number }>();
  for (const node of impactedTickets) {
    if (node.severity === 'NOMINAL') continue;
    const prev = teamCounts.get(node.teamUrn) ?? {
      teamName: node.cargoOwnerTeam,
      teamUrn: node.teamUrn,
      ticketCount: 0
    };
    prev.ticketCount += 1;
    teamCounts.set(node.teamUrn, prev);
  }

  return {
    vesselId: snapshot.vesselId,
    vesselName: snapshot.vesselName,
    vesselUrn: snapshot.vesselUrn,
    jiraIssueKey: snapshot.jiraIssueKey,
    impactedContainerCount: issueMap.size,
    impactedTeams: Array.from(teamCounts.values()),
    impactedTickets
  };
}

export function computeLedgerEntryHash(
  entry: Omit<DepartureLedgerEntry, 'entryHash'>
): string {
  return sha256Hex(canonicalJson(entry));
}

export function appendLedgerEntry(
  existing: DepartureLedgerEntry[],
  input: {
    vesselId: string;
    jiraIssueKey: string;
    timestamp: string;
    eventType: LedgerEventType;
    actorSummary: string;
    summary: string;
    verdictAfter: DepartureVerdict;
    payload: Record<string, unknown>;
  }
): DepartureLedgerEntry[] {
  const prevHash = existing.length > 0 ? existing[existing.length - 1].entryHash : '0'.repeat(64);
  const sequence = existing.length + 1;
  const unsigned: Omit<DepartureLedgerEntry, 'entryHash'> = {
    sequence,
    vesselId: input.vesselId,
    jiraIssueKey: input.jiraIssueKey,
    timestamp: input.timestamp,
    eventType: input.eventType,
    actorSummary: input.actorSummary,
    summary: input.summary,
    verdictAfter: input.verdictAfter,
    payload: input.payload,
    prevHash
  };
  const entryHash = computeLedgerEntryHash(unsigned);
  return [...existing, { ...unsigned, entryHash }];
}

export function verifyLedgerChain(entries: DepartureLedgerEntry[]): LedgerVerificationResult {
  if (entries.length === 0) {
    return {
      valid: false,
      entryCount: 0,
      latestHash: '0'.repeat(64),
      tamperedSequence: 1,
      reason: 'Departure ledger is empty'
    };
  }

  let expectedPrev = '0'.repeat(64);
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.sequence !== i + 1) {
      return {
        valid: false,
        entryCount: entries.length,
        latestHash: entries[entries.length - 1].entryHash,
        tamperedSequence: entry.sequence,
        reason: `Sequence mismatch at index ${i} (expected ${i + 1}, got ${entry.sequence})`
      };
    }
    if (entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        entryCount: entries.length,
        latestHash: entries[entries.length - 1].entryHash,
        tamperedSequence: entry.sequence,
        reason: `Broken prevHash link at entry #${entry.sequence}`
      };
    }
    const { entryHash, ...unsigned } = entry;
    const recomputed = computeLedgerEntryHash(unsigned);
    if (recomputed !== entryHash) {
      return {
        valid: false,
        entryCount: entries.length,
        latestHash: entries[entries.length - 1].entryHash,
        tamperedSequence: entry.sequence,
        reason: `SHA-256 digest mismatch at entry #${entry.sequence} (payload altered)`
      };
    }
    expectedPrev = entryHash;
  }

  return {
    valid: true,
    entryCount: entries.length,
    latestHash: entries[entries.length - 1].entryHash,
    tamperedSequence: null,
    reason: `Verified ${entries.length} SHA-256 chained ledger entries`
  };
}

export function buildSeedLedgers(
  snapshots: VesselVoyageSnapshot[]
): Record<string, DepartureLedgerEntry[]> {
  const result: Record<string, DepartureLedgerEntry[]> = {};
  for (const snapshot of snapshots) {
    const baseSnapshot: VesselVoyageSnapshot = { ...snapshot, departureClearance: null };
    const initialEval = evaluateStowageGate(baseSnapshot, true);
    let ledger = appendLedgerEntry([], {
      vesselId: snapshot.vesselId,
      jiraIssueKey: snapshot.jiraIssueKey,
      timestamp: '2026-12-04T10:00:00Z',
      eventType: 'VOYAGE_MANIFEST_INGESTED',
      actorSummary: `${snapshot.plannerAuthorName} (Stowage Planner)`,
      summary: `Ingested BAPLIE bay plan for ${snapshot.vesselName} (${snapshot.voyageNumber}): ${snapshot.containers.length} containers, ${initialEval.imdgConflicts.length} IMDG conflicts, ${initialEval.vgmIssues.length} VGM holds`,
      verdictAfter: initialEval.verdict,
      payload: {
        imoNumber: snapshot.imoNumber,
        voyageNumber: snapshot.voyageNumber,
        containerCount: snapshot.containers.length,
        imdgConflicts: initialEval.imdgConflicts.length,
        vgmIssues: initialEval.vgmIssues.length
      }
    });

    if (snapshot.departureClearance) {
      const finalEval = evaluateStowageGate(snapshot, true);
      ledger = appendLedgerEntry(ledger, {
        vesselId: snapshot.vesselId,
        jiraIssueKey: snapshot.jiraIssueKey,
        timestamp: snapshot.departureClearance.issuedAt,
        eventType: 'DEPARTURE_CLEARANCE_ISSUED',
        actorSummary: `${snapshot.departureClearance.portCaptainName} + ${snapshot.departureClearance.chiefOfficerName}`,
        summary: `Dual-quorum departure clearance sealed for ${snapshot.vesselName} (${snapshot.voyageNumber})`,
        verdictAfter: finalEval.verdict,
        payload: {
          clearanceId: snapshot.departureClearance.clearanceId,
          portCaptainId: snapshot.departureClearance.portCaptainId,
          chiefOfficerId: snapshot.departureClearance.chiefOfficerId,
          clearanceRemarks: snapshot.departureClearance.clearanceRemarks
        }
      });
      snapshot.departureClearance.receiptHash = ledger[ledger.length - 1].entryHash;
    }

    result[snapshot.vesselId] = ledger;
  }
  return result;
}

export function relocateContainer(
  snapshot: VesselVoyageSnapshot,
  existingLedger: DepartureLedgerEntry[],
  params: {
    containerId: string;
    targetBay?: VesselBay;
    targetRow?: VesselRowIndex;
    targetTier?: VesselTier;
    actorName?: string;
  }
): MutationResult {
  const container = snapshot.containers.find((c) => c.containerId === params.containerId);
  if (!container) {
    return {
      ok: false,
      errorCode: 'CONTAINER_NOT_FOUND',
      message: `Container ${params.containerId} not found on ${snapshot.vesselName}`
    };
  }

  let toBay = params.targetBay;
  let toRow = params.targetRow;
  let toTier = params.targetTier;

  if (toBay === undefined || toRow === undefined || toTier === undefined) {
    const bestSlot = findSafeRelocationSlot(snapshot, container.containerId);
    if (!bestSlot) {
      return {
        ok: false,
        errorCode: 'NO_SAFE_SLOT',
        message: `No conflict-free relocation slot available for ${container.isoCode}`
      };
    }
    toBay = bestSlot.toBay;
    toRow = bestSlot.toRow;
    toTier = bestSlot.toTier;
  } else {
    const occupied = snapshot.containers.some(
      (c) =>
        c.containerId !== container.containerId &&
        c.bay === toBay &&
        c.row === toRow &&
        c.tier === toTier
    );
    if (occupied) {
      return {
        ok: false,
        errorCode: 'SLOT_OCCUPIED',
        message: `Target slot ${formatSlotLabel(toBay, toRow, toTier)} is already occupied`
      };
    }
  }

  const fromLabel = formatSlotLabel(container.bay, container.row, container.tier);
  const toLabel = formatSlotLabel(toBay, toRow, toTier);

  const nextSnapshot: VesselVoyageSnapshot = {
    ...snapshot,
    departureClearance: null, // Any physical re-stow invalidates prior departure clearance
    containers: snapshot.containers.map((c) =>
      c.containerId === container.containerId ? { ...c, bay: toBay, row: toRow, tier: toTier } : c
    )
  };

  const preVerification = verifyLedgerChain(existingLedger);
  const nextEval = evaluateStowageGate(nextSnapshot, preVerification.valid);
  const nextLedger = appendLedgerEntry(existingLedger, {
    vesselId: nextSnapshot.vesselId,
    jiraIssueKey: nextSnapshot.jiraIssueKey,
    timestamp: new Date().toISOString(),
    eventType: 'CONTAINER_RELOCATED',
    actorSummary: params.actorName ?? 'Terminal Crane Control',
    summary: `Relocated ${container.isoCode} (Class ${container.imdgClass}) from ${fromLabel} -> ${toLabel}; trim delta now ${nextEval.trimMetrics.transverseDeltaKg.toLocaleString('en-US')} kg`,
    verdictAfter: nextEval.verdict,
    payload: {
      containerId: container.containerId,
      isoCode: container.isoCode,
      fromSlot: fromLabel,
      toSlot: toLabel,
      imdgConflictsRemaining: nextEval.imdgConflicts.length,
      trimDeltaKg: nextEval.trimMetrics.transverseDeltaKg
    }
  });
  const verification = verifyLedgerChain(nextLedger);
  const evaluation = evaluateStowageGate(nextSnapshot, verification.valid);

  return {
    ok: true,
    snapshot: nextSnapshot,
    ledger: nextLedger,
    evaluation,
    verification,
    message: `Relocated ${container.isoCode} from ${fromLabel} to ${toLabel}`
  };
}

export function certifyContainerVgm(
  snapshot: VesselVoyageSnapshot,
  existingLedger: DepartureLedgerEntry[],
  params: {
    containerId: string;
    verifiedMassKg?: number;
    method?: VgmMethod;
    certificateRef?: string;
    signatory?: string;
  }
): MutationResult {
  const container = snapshot.containers.find((c) => c.containerId === params.containerId);
  if (!container) {
    return {
      ok: false,
      errorCode: 'CONTAINER_NOT_FOUND',
      message: `Container ${params.containerId} not found`
    };
  }

  const massKg = params.verifiedMassKg ?? container.grossMassKg;
  if (massKg <= 0 || massKg > snapshot.maxContainerGrossKg) {
    return {
      ok: false,
      errorCode: 'INVALID_VGM_MASS',
      message: `Verified mass ${massKg} kg exceeds SOLAS/ISO limit (${snapshot.maxContainerGrossKg} kg)`
    };
  }

  const certRef = params.certificateRef?.trim() || `VGM-WB-${container.isoCode.replace(/[^A-Z0-9]/g, '').slice(-6)}`;
  const signatory = params.signatory?.trim() || 'Terminal Weighbridge Scale #04';
  const method: VgmMethod = params.method ?? 'METHOD_1_WEIGHBRIDGE';

  const nextSnapshot: VesselVoyageSnapshot = {
    ...snapshot,
    containers: snapshot.containers.map((c) =>
      c.containerId === container.containerId
        ? {
            ...c,
            grossMassKg: massKg,
            vgmCertified: true,
            vgmCertificateRef: certRef,
            vgmMethod: method,
            shipperSignatory: signatory
          }
        : c
    )
  };

  const preVerification = verifyLedgerChain(existingLedger);
  const nextEval = evaluateStowageGate(nextSnapshot, preVerification.valid);
  const nextLedger = appendLedgerEntry(existingLedger, {
    vesselId: nextSnapshot.vesselId,
    jiraIssueKey: nextSnapshot.jiraIssueKey,
    timestamp: new Date().toISOString(),
    eventType: 'VGM_CERTIFIED',
    actorSummary: signatory,
    summary: `Certified SOLAS Ch. VI VGM for ${container.isoCode}: ${massKg.toLocaleString('en-US')} kg (${certRef})`,
    verdictAfter: nextEval.verdict,
    payload: {
      containerId: container.containerId,
      isoCode: container.isoCode,
      grossMassKg: massKg,
      certificateRef: certRef,
      method
    }
  });
  const verification = verifyLedgerChain(nextLedger);
  const evaluation = evaluateStowageGate(nextSnapshot, verification.valid);

  return {
    ok: true,
    snapshot: nextSnapshot,
    ledger: nextLedger,
    evaluation,
    verification,
    message: `SOLAS VGM certified for ${container.isoCode} (${certRef})`
  };
}

export function stabilizeReeferPower(
  snapshot: VesselVoyageSnapshot,
  existingLedger: DepartureLedgerEntry[],
  params: {
    containerId: string;
    actorName?: string;
  }
): MutationResult {
  const container = snapshot.containers.find((c) => c.containerId === params.containerId);
  if (!container || !container.isReefer) {
    return {
      ok: false,
      errorCode: 'REEFER_NOT_FOUND',
      message: `Active reefer container ${params.containerId} not found`
    };
  }

  const targetTemp = Number(((container.setpointC ?? 2.0) + 0.2).toFixed(1));
  const nextSnapshot: VesselVoyageSnapshot = {
    ...snapshot,
    containers: snapshot.containers.map((c) =>
      c.containerId === container.containerId
        ? {
            ...c,
            shorePlugConnected: true,
            powerGapMinutes: 6,
            actualTempC: targetTemp
          }
        : c
    )
  };

  const preVerification = verifyLedgerChain(existingLedger);
  const nextEval = evaluateStowageGate(nextSnapshot, preVerification.valid);
  const nextLedger = appendLedgerEntry(existingLedger, {
    vesselId: nextSnapshot.vesselId,
    jiraIssueKey: nextSnapshot.jiraIssueKey,
    timestamp: new Date().toISOString(),
    eventType: 'REEFER_STABILIZED',
    actorSummary: params.actorName ?? 'Shipboard Electrical Officer',
    summary: `Restored 440V reefer bus power on ${container.isoCode}; core temp stabilized at ${targetTemp} C (setpoint ${container.setpointC} C)`,
    verdictAfter: nextEval.verdict,
    payload: {
      containerId: container.containerId,
      isoCode: container.isoCode,
      actualTempC: targetTemp,
      setpointC: container.setpointC
    }
  });
  const verification = verifyLedgerChain(nextLedger);
  const evaluation = evaluateStowageGate(nextSnapshot, verification.valid);

  return {
    ok: true,
    snapshot: nextSnapshot,
    ledger: nextLedger,
    evaluation,
    verification,
    message: `Reefer ${container.isoCode} stabilized at ${targetTemp} C on shipboard power`
  };
}

export function verifyCustomsAndSeal(
  snapshot: VesselVoyageSnapshot,
  existingLedger: DepartureLedgerEntry[],
  params: {
    containerId: string;
    newSealNumber?: string;
    actorName?: string;
  }
): MutationResult {
  const container = snapshot.containers.find((c) => c.containerId === params.containerId);
  if (!container) {
    return {
      ok: false,
      errorCode: 'CONTAINER_NOT_FOUND',
      message: `Container ${params.containerId} not found`
    };
  }

  const sealNumber = params.newSealNumber?.trim() || `${container.sealNumber}-R`;
  const nextSnapshot: VesselVoyageSnapshot = {
    ...snapshot,
    containers: snapshot.containers.map((c) =>
      c.containerId === container.containerId
        ? {
            ...c,
            sealNumber,
            sealStatus: 'INTACT',
            customsDeclarationStatus: 'VERIFIED'
          }
        : c
    )
  };

  const preVerification = verifyLedgerChain(existingLedger);
  const nextEval = evaluateStowageGate(nextSnapshot, preVerification.valid);
  const nextLedger = appendLedgerEntry(existingLedger, {
    vesselId: nextSnapshot.vesselId,
    jiraIssueKey: nextSnapshot.jiraIssueKey,
    timestamp: new Date().toISOString(),
    eventType: 'CUSTOMS_SEAL_VERIFIED',
    actorSummary: params.actorName ?? 'Customs ISPS Inspector',
    summary: `Completed physical customs inspection & fitted ISO 17712 bolt seal ${sealNumber} on ${container.isoCode}`,
    verdictAfter: nextEval.verdict,
    payload: {
      containerId: container.containerId,
      isoCode: container.isoCode,
      sealNumber,
      hsCode: container.hsCode
    }
  });
  const verification = verifyLedgerChain(nextLedger);
  const evaluation = evaluateStowageGate(nextSnapshot, verification.valid);

  return {
    ok: true,
    snapshot: nextSnapshot,
    ledger: nextLedger,
    evaluation,
    verification,
    message: `Customs & ISPS bolt seal ${sealNumber} verified on ${container.isoCode}`
  };
}

export function issueDepartureClearance(
  snapshot: VesselVoyageSnapshot,
  existingLedger: DepartureLedgerEntry[],
  input: IssueClearanceInput
): MutationResult {
  const ledgerCheck = verifyLedgerChain(existingLedger);
  if (!ledgerCheck.valid) {
    return {
      ok: false,
      errorCode: 'LEDGER_TAMPERED',
      message: 'Cannot issue departure clearance: SHA-256 ledger integrity check failed'
    };
  }

  const currentEval = evaluateStowageGate(snapshot, true);
  if (!currentEval.technicalGatesPassed) {
    return {
      ok: false,
      errorCode: 'TECHNICAL_GATES_BLOCKED',
      message: `Cannot issue departure clearance while IMO/SOLAS blocks remain (${currentEval.blockingReasons[0] ?? 'technical gate failed'})`
    };
  }

  const capId = input.portCaptainId.trim();
  const chiefId = input.chiefOfficerId.trim();
  if (!capId || !chiefId) {
    return {
      ok: false,
      errorCode: 'MISSING_APPROVERS',
      message: 'Both Port Captain and Chief Officer account IDs are required'
    };
  }
  if (capId === chiefId) {
    return {
      ok: false,
      errorCode: 'SEPARATION_OF_DUTIES_SAME_OFFICER',
      message: 'Separation of duties violated: Port Captain and Chief Officer must be two distinct officers'
    };
  }
  if (capId === snapshot.plannerAuthorId || chiefId === snapshot.plannerAuthorId) {
    return {
      ok: false,
      errorCode: 'SEPARATION_OF_DUTIES_PLANNER_SELF_APPROVAL',
      message: `Separation of duties violated: stowage planner (${snapshot.plannerAuthorName}) cannot sign departure clearance`
    };
  }
  if (!input.clearanceRemarks || input.clearanceRemarks.trim().length < 10) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_REMARKS',
      message: 'Departure clearance remarks must be at least 10 characters'
    };
  }

  const issuedAt = new Date().toISOString();
  const clearanceId = `CLR-${snapshot.jiraIssueKey.replace(/[^A-Z0-9]/g, '')}-${Date.now().toString().slice(-6)}`;

  const nextLedger = appendLedgerEntry(existingLedger, {
    vesselId: snapshot.vesselId,
    jiraIssueKey: snapshot.jiraIssueKey,
    timestamp: issuedAt,
    eventType: 'DEPARTURE_CLEARANCE_ISSUED',
    actorSummary: `${input.portCaptainName} + ${input.chiefOfficerName}`,
    summary: `Dual-quorum departure clearance ${clearanceId} sealed for ${snapshot.vesselName} (${snapshot.voyageNumber})`,
    verdictAfter: 'CLEARED_FOR_DEPARTURE',
    payload: {
      clearanceId,
      portCaptainId: capId,
      portCaptainName: input.portCaptainName,
      chiefOfficerId: chiefId,
      chiefOfficerName: input.chiefOfficerName,
      clearanceRemarks: input.clearanceRemarks.trim()
    }
  });

  const receiptHash = nextLedger[nextLedger.length - 1].entryHash;

  const nextSnapshot: VesselVoyageSnapshot = {
    ...snapshot,
    departureClearance: {
      clearanceId,
      issuedAt,
      portCaptainId: capId,
      portCaptainName: input.portCaptainName,
      chiefOfficerId: chiefId,
      chiefOfficerName: input.chiefOfficerName,
      clearanceRemarks: input.clearanceRemarks.trim(),
      receiptHash
    }
  };

  const verification = verifyLedgerChain(nextLedger);
  const evaluation = evaluateStowageGate(nextSnapshot, verification.valid);

  return {
    ok: true,
    snapshot: nextSnapshot,
    ledger: nextLedger,
    evaluation,
    verification,
    message: `Departure clearance ${clearanceId} sealed with SHA-256 receipt ${receiptHash.slice(0, 12)}`
  };
}

export function exportDepartureBriefMarkdown(
  snapshot: VesselVoyageSnapshot,
  evaluation: StowageGateEvaluation,
  impact: TeamworkCargoImpactGraph,
  ledger: DepartureLedgerEntry[],
  verification: LedgerVerificationResult
): string {
  const lines = [
    `# PortCustoms Forge Departure Compliance Brief — ${snapshot.vesselName} (${snapshot.voyageNumber})`,
    '',
    `- **Jira Departure Ticket:** ${snapshot.jiraIssueKey}`,
    `- **Vessel / IMO:** ${snapshot.vesselName} (${snapshot.imoNumber}, Call Sign ${snapshot.callSign})`,
    `- **Route / Berth:** ${snapshot.portOfLoading} -> ${snapshot.portOfDischarge} · ${snapshot.terminalBerth}`,
    `- **Verdict:** **${evaluation.verdict}** (Compliance Score: ${evaluation.complianceScore}/100)`,
    `- **SHA-256 Ledger Integrity:** ${verification.valid ? 'VERIFIED' : 'TAMPERED'} (${verification.entryCount} entries, head \`${verification.latestHash.slice(0, 16)}\`)`,
    '',
    '## 6 IMO / SOLAS Safety Gates',
    ...evaluation.gates.map(
      (g) => `- **[${g.status}] ${g.title}** (${g.standardRef}): ${g.summary}`
    ),
    '',
    '## Vessel Transverse Trim & Stability',
    `- Port Mass: ${evaluation.trimMetrics.portTotalKg.toLocaleString('en-US')} kg | Starboard Mass: ${evaluation.trimMetrics.starboardTotalKg.toLocaleString('en-US')} kg | Delta: ${evaluation.trimMetrics.transverseDeltaKg.toLocaleString('en-US')} kg (${evaluation.trimMetrics.heavierSide})`,
    `- Computed Metacentric Height (GM): ${evaluation.trimMetrics.computedGmMeters} m (Min ${snapshot.minGmMeters} m) | Heel: ${evaluation.trimMetrics.estimatedHeelDeg} deg`,
    '',
    '## Teamwork Graph Cargo Impact',
    `- Impacted Containers: ${impact.impactedContainerCount} / ${snapshot.containers.length}`,
    ...impact.impactedTeams.map(
      (t) => `- Team **${t.teamName}** (\`${t.teamUrn}\`): ${t.ticketCount} held ticket(s)`
    ),
    '',
    '## Departure Clearance Ledger Tail',
    ...ledger.slice(-4).map(
      (e) => `- #${e.sequence} [${e.eventType}] ${e.summary} (\`${e.entryHash.slice(0, 14)}\`)`
    )
  ];
  return lines.join('\n');
}

export function exportDepartureBriefAdf(
  snapshot: VesselVoyageSnapshot,
  evaluation: StowageGateEvaluation,
  impact: TeamworkCargoImpactGraph,
  ledger: DepartureLedgerEntry[],
  verification: LedgerVerificationResult
): Record<string, unknown> {
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [
          {
            type: 'text',
            text: `PortCustoms Forge — ${snapshot.vesselName} (${snapshot.voyageNumber}) [${evaluation.verdict}]`
          }
        ]
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: `IMO ${snapshot.imoNumber} | Route ${snapshot.portOfLoading} -> ${snapshot.portOfDischarge} | Score ${evaluation.complianceScore}/100 | Impacted Tickets: ${impact.impactedContainerCount} | Ledger SHA-256: ${verification.latestHash.slice(0, 16)} (${verification.valid ? 'VERIFIED' : 'TAMPERED'}, ${ledger.length} entries).`
          }
        ]
      },
      {
        type: 'bulletList',
        content: evaluation.gates.map((gate) => ({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: `[${gate.status}] ${gate.title} (${gate.standardRef}): ${gate.summary}`
                }
              ]
            }
          ]
        }))
      }
    ]
  };
}
