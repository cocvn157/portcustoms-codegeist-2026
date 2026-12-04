export type ImdgClass = 'NONE' | '2.1' | '3' | '4.3' | '5.1' | '6.1' | '8';

export type SegregationCode = 0 | 1 | 2 | 3;

export type SegregationLabel =
  | 'COMPATIBLE'
  | 'AWAY_FROM'
  | 'SEPARATED_FROM'
  | 'SEPARATED_BY_COMPLETE_COMPARTMENT';

export type VesselBay = 2 | 6 | 10 | 14;
export type VesselRowIndex = 0 | 1 | 2 | 3; // 0 = P2 (Port outer), 1 = P1 (Port inner), 2 = S1 (Stbd inner), 3 = S2 (Stbd outer)
export type VesselTier = 82 | 84 | 86; // On-deck tiers: 82 (base), 84 (mid), 86 (top)

export type ContainerSizeType = '40HC' | '40RF' | '20DV' | '40DV';

export type VgmMethod = 'METHOD_1_WEIGHBRIDGE' | 'METHOD_2_CALCULATED';

export type SealStatus = 'INTACT' | 'TAMPERED' | 'MISSING';

export type CustomsDeclarationStatus =
  | 'VERIFIED'
  | 'UNVERIFIED_HS'
  | 'DG_MANIFEST_MISMATCH';

export type GateId =
  | 'IMDG_SEGREGATION_MATRIX'
  | 'SOLAS_VGM_WEIGHT_GATE'
  | 'REEFER_COLD_CHAIN_GATE'
  | 'CUSTOMS_ISPS_SEAL_GATE'
  | 'VESSEL_TRIM_STABILITY_GATE'
  | 'DUAL_QUORUM_DEPARTURE_GATE';

export type GateStatus = 'PASS' | 'FAIL';

export type DepartureVerdict =
  | 'BLOCKED'
  | 'HOLD_FOR_QUORUM'
  | 'CLEARED_FOR_DEPARTURE';

export type OfficerRole = 'PORT_CAPTAIN' | 'CHIEF_OFFICER' | 'STOWAGE_PLANNER';

export interface ApproverProfile {
  accountId: string;
  displayName: string;
  role: OfficerRole;
  licenseCode: string;
  teamName: string;
  teamworkGraphUserUrn: string;
}

export interface CargoOwnerGraphLink {
  jiraTicketKey: string;
  jiraTicketSummary: string;
  ticketUrn: string;
  cargoOwnerTeam: string;
  teamUrn: string;
  freightForwarder: string;
  customsBroker: string;
  slaImpactHours: number;
  confluenceSopTitle: string;
  confluenceSopUrn: string;
}

export interface ContainerUnit {
  containerId: string;
  isoCode: string;
  sizeType: ContainerSizeType;
  bay: VesselBay;
  row: VesselRowIndex;
  tier: VesselTier;
  cargoDescription: string;
  hsCode: string;
  imdgClass: ImdgClass;
  unNumber: string | null;
  packingGroup: 'I' | 'II' | 'III' | null;
  grossMassKg: number;
  vgmCertified: boolean;
  vgmCertificateRef: string | null;
  vgmMethod: VgmMethod | null;
  shipperSignatory: string | null;
  isReefer: boolean;
  setpointC: number | null;
  actualTempC: number | null;
  shorePlugConnected: boolean;
  powerGapMinutes: number;
  sealNumber: string;
  sealType: 'ISO_17712_HIGH_SECURITY';
  sealStatus: SealStatus;
  customsDeclarationStatus: CustomsDeclarationStatus;
  graphLink: CargoOwnerGraphLink;
}

export interface DepartureClearanceRecord {
  clearanceId: string;
  issuedAt: string;
  portCaptainId: string;
  portCaptainName: string;
  chiefOfficerId: string;
  chiefOfficerName: string;
  clearanceRemarks: string;
  receiptHash: string;
}

export interface VesselVoyageSnapshot {
  vesselId: string;
  vesselName: string;
  imoNumber: string;
  callSign: string;
  voyageNumber: string;
  jiraIssueKey: string;
  projectKey: string;
  terminalBerth: string;
  portOfLoading: string;
  portOfDischarge: string;
  scheduledDepartureUtc: string;
  vesselUrn: string;
  plannerAuthorId: string;
  plannerAuthorName: string;
  maxContainerGrossKg: number;
  maxColumnStackKg: number;
  maxHeavyOverLightDeltaKg: number;
  maxReeferExcursionC: number;
  maxReeferPowerGapMin: number;
  maxTransverseTrimDeltaKg: number;
  minGmMeters: number;
  baseGmMeters: number;
  containers: ContainerUnit[];
  departureClearance: DepartureClearanceRecord | null;
}

export interface ImdgConflict {
  conflictId: string;
  containerAId: string;
  containerAIso: string;
  classA: ImdgClass;
  slotA: string;
  containerBId: string;
  containerBIso: string;
  classB: ImdgClass;
  slotB: string;
  requiredCode: SegregationCode;
  requiredLabel: SegregationLabel;
  baySeparation: number;
  reason: string;
  recommendedSlot: SafeRelocationSlot | null;
}

export interface SafeRelocationSlot {
  containerId: string;
  containerIso: string;
  fromBay: VesselBay;
  fromRow: VesselRowIndex;
  fromTier: VesselTier;
  toBay: VesselBay;
  toRow: VesselRowIndex;
  toTier: VesselTier;
  fromSlotLabel: string;
  toSlotLabel: string;
  resultingTrimDeltaKg: number;
}

export interface SolasVgmIssue {
  containerId: string;
  isoCode: string;
  slotLabel: string;
  kind: 'MISSING_VGM' | 'OVERWEIGHT_ISO_MAX' | 'HEAVY_OVER_LIGHT' | 'COLUMN_STACK_OVERLOAD';
  detail: string;
  grossMassKg: number;
}

export interface ReeferThermalIssue {
  containerId: string;
  isoCode: string;
  slotLabel: string;
  setpointC: number;
  actualTempC: number;
  deltaC: number;
  shorePlugConnected: boolean;
  powerGapMinutes: number;
  detail: string;
}

export interface CustomsSealIssue {
  containerId: string;
  isoCode: string;
  slotLabel: string;
  sealNumber: string;
  sealStatus: SealStatus;
  customsDeclarationStatus: CustomsDeclarationStatus;
  hsCode: string;
  detail: string;
}

export interface TrimStabilityMetrics {
  portTotalKg: number;
  starboardTotalKg: number;
  transverseDeltaKg: number;
  heavierSide: 'PORT' | 'STARBOARD' | 'BALANCED';
  estimatedHeelDeg: number;
  computedGmMeters: number;
  upperTierMassRatio: number;
  totalCargoMassKg: number;
  withinTrimLimit: boolean;
  withinGmLimit: boolean;
}

export interface GateCheckResult {
  gateId: GateId;
  title: string;
  standardRef: string;
  status: GateStatus;
  summary: string;
  violationCount: number;
  violations: string[];
}

export interface StowageGateEvaluation {
  vesselId: string;
  jiraIssueKey: string;
  verdict: DepartureVerdict;
  complianceScore: number;
  technicalGatesPassed: boolean;
  ledgerIntact: boolean;
  gates: GateCheckResult[];
  imdgConflicts: ImdgConflict[];
  vgmIssues: SolasVgmIssue[];
  reeferIssues: ReeferThermalIssue[];
  customsIssues: CustomsSealIssue[];
  trimMetrics: TrimStabilityMetrics;
  blockingReasons: string[];
  recommendedRelocations: SafeRelocationSlot[];
  hazmatContainerCount: number;
  reeferContainerCount: number;
  totalContainers: number;
}

export interface CargoImpactNode {
  containerId: string;
  isoCode: string;
  slotLabel: string;
  imdgClass: ImdgClass;
  issueSummary: string;
  severity: 'CRITICAL' | 'HIGH' | 'NOMINAL';
  jiraTicketKey: string;
  jiraTicketSummary: string;
  ticketUrn: string;
  cargoOwnerTeam: string;
  teamUrn: string;
  freightForwarder: string;
  customsBroker: string;
  slaImpactHours: number;
  confluenceSopTitle: string;
  confluenceSopUrn: string;
}

export interface TeamworkCargoImpactGraph {
  vesselId: string;
  vesselName: string;
  vesselUrn: string;
  jiraIssueKey: string;
  impactedContainerCount: number;
  impactedTeams: Array<{ teamName: string; teamUrn: string; ticketCount: number }>;
  impactedTickets: CargoImpactNode[];
}

export type LedgerEventType =
  | 'VOYAGE_MANIFEST_INGESTED'
  | 'CONTAINER_RELOCATED'
  | 'VGM_CERTIFIED'
  | 'REEFER_STABILIZED'
  | 'CUSTOMS_SEAL_VERIFIED'
  | 'DEPARTURE_CLEARANCE_ISSUED'
  | 'JIRA_TRIGGER_AUDIT';

export interface DepartureLedgerEntry {
  sequence: number;
  vesselId: string;
  jiraIssueKey: string;
  timestamp: string;
  eventType: LedgerEventType;
  actorSummary: string;
  summary: string;
  verdictAfter: DepartureVerdict;
  payload: Record<string, unknown>;
  prevHash: string;
  entryHash: string;
}

export interface LedgerVerificationResult {
  valid: boolean;
  entryCount: number;
  latestHash: string;
  tamperedSequence: number | null;
  reason: string;
}

export interface IssueClearanceInput {
  voyageOrIssueKey: string;
  portCaptainId: string;
  portCaptainName: string;
  chiefOfficerId: string;
  chiefOfficerName: string;
  clearanceRemarks: string;
  postJiraComment?: boolean;
}

export interface MutationSuccessResult {
  ok: true;
  snapshot: VesselVoyageSnapshot;
  ledger: DepartureLedgerEntry[];
  evaluation: StowageGateEvaluation;
  verification: LedgerVerificationResult;
  message: string;
}

export interface MutationErrorResult {
  ok: false;
  errorCode: string;
  message: string;
}

export type MutationResult = MutationSuccessResult | MutationErrorResult;

export interface WorkspaceState {
  mode: 'forge-live' | 'standalone-demo';
  activeVesselId: string;
  activeIssueKey: string | null;
  activeProjectKey: string | null;
  snapshots: VesselVoyageSnapshot[];
  evaluations: Record<string, StowageGateEvaluation>;
  impactGraphs: Record<string, TeamworkCargoImpactGraph>;
  ledgers: Record<string, DepartureLedgerEntry[]>;
  ledgerVerifications: Record<string, LedgerVerificationResult>;
  approverDirectory: ApproverProfile[];
}
