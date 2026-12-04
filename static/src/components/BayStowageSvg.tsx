import React from 'react';
import {
  IMDG_CLASS_META,
  ROW_LABELS,
  VESSEL_BAYS,
  VESSEL_ROWS,
  VESSEL_TIERS
} from '@engine/portCustomsEngine';
import type {
  ContainerUnit,
  StowageGateEvaluation,
  VesselBay,
  VesselRowIndex,
  VesselTier,
  VesselVoyageSnapshot
} from '@engine/types';

interface BayStowageSvgProps {
  snapshot: VesselVoyageSnapshot;
  evaluation: StowageGateEvaluation;
  selectedContainerId: string | null;
  onSelectContainer: (containerId: string) => void;
}

const BAY_X: Record<VesselBay, number> = {
  2: 46,
  6: 252,
  10: 458,
  14: 664
};

const BAY_TITLES: Record<VesselBay, string> = {
  2: 'Bay 02 · Fore',
  6: 'Bay 06 · Mid-Fore',
  10: 'Bay 10 · Mid-Aft',
  14: 'Bay 14 · Aft'
};

const CELL_W = 44;
const CELL_H = 54;
const ROW_GAP = 4;
const CENTERLINE_GAP = 8;

const TIER_Y: Record<VesselTier, number> = {
  86: 74,
  84: 134,
  82: 194
};

function getCellRect(bay: VesselBay, row: VesselRowIndex, tier: VesselTier) {
  const baseX = BAY_X[bay];
  const extraCenter = row >= 2 ? CENTERLINE_GAP : 0;
  const x = baseX + row * (CELL_W + ROW_GAP) + extraCenter;
  const y = TIER_Y[tier];
  return { x, y, w: CELL_W, h: CELL_H, cx: x + CELL_W / 2, cy: y + CELL_H / 2 };
}

function getContainerIssues(container: ContainerUnit, evaluation: StowageGateEvaluation) {
  const hasImdg = evaluation.imdgConflicts.some(
    (c) => c.containerAId === container.containerId || c.containerBId === container.containerId
  );
  const hasVgm = evaluation.vgmIssues.some((v) => v.containerId === container.containerId);
  const hasReefer = evaluation.reeferIssues.some((r) => r.containerId === container.containerId);
  const hasCustoms = evaluation.customsIssues.some((s) => s.containerId === container.containerId);
  return { hasImdg, hasVgm, hasReefer, hasCustoms, anyIssue: hasImdg || hasVgm || hasReefer || hasCustoms };
}

export const BayStowageSvg: React.FC<BayStowageSvgProps> = ({
  snapshot,
  evaluation,
  selectedContainerId,
  onSelectContainer
}) => {
  const containerBySlot = new Map<string, ContainerUnit>();
  for (const c of snapshot.containers) {
    containerBySlot.set(`${c.bay}:${c.row}:${c.tier}`, c);
  }

  const recommendedSlot = evaluation.recommendedRelocations[0] ?? null;
  const trim = evaluation.trimMetrics;
  const totalMass = Math.max(1, trim.portTotalKg + trim.starboardTotalKg);
  const portRatio = trim.portTotalKg / totalMass;
  const barW = 300;
  const barX = 290;
  const barY = 304;
  const indicatorX = barX + portRatio * barW;

  return (
    <div className="svg-stage">
      <div className="svg-scroll">
        <svg
          className="bay-svg"
          viewBox="0 0 880 348"
          role="img"
          aria-label={`Container bay stowage and IMDG segregation diagram for ${snapshot.vesselName}`}
        >
          {/* Tier Axis Labels */}
          {VESSEL_TIERS.map((tier) => (
            <text
              key={tier}
              x={16}
              y={TIER_Y[tier] + CELL_H / 2 + 4}
              fill="#64788B"
              fontSize="11"
              fontFamily="IBM Plex Mono, monospace"
            >
              T{tier}
            </text>
          ))}

          {/* Bay Frames & Empty Slots */}
          {VESSEL_BAYS.map((bay) => {
            const bayWidth = 4 * CELL_W + 3 * ROW_GAP + CENTERLINE_GAP;
            const centerLineX = BAY_X[bay] + 2 * CELL_W + ROW_GAP + CENTERLINE_GAP / 2 + 2;
            return (
              <g key={bay}>
                <text
                  x={BAY_X[bay] + bayWidth / 2}
                  y={42}
                  textAnchor="middle"
                  fill="#0F2537"
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="IBM Plex Sans, sans-serif"
                >
                  {BAY_TITLES[bay]}
                </text>

                {/* Port / Stbd Centerline Divider */}
                <line
                  x1={centerLineX}
                  y1={64}
                  x2={centerLineX}
                  y2={256}
                  stroke="#CBD5E1"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />

                {/* Row Header Labels */}
                {VESSEL_ROWS.map((row) => {
                  const rect = getCellRect(bay, row, 86);
                  return (
                    <text
                      key={`${bay}-${row}`}
                      x={rect.cx}
                      y={60}
                      textAnchor="middle"
                      fill="#64788B"
                      fontSize="10"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {ROW_LABELS[row]}
                    </text>
                  );
                })}

                {/* Slot Grid */}
                {VESSEL_ROWS.map((row) =>
                  VESSEL_TIERS.map((tier) => {
                    const slotKey = `${bay}:${row}:${tier}`;
                    const rect = getCellRect(bay, row, tier);
                    const isRecTarget =
                      recommendedSlot &&
                      recommendedSlot.toBay === bay &&
                      recommendedSlot.toRow === row &&
                      recommendedSlot.toTier === tier;

                    if (containerBySlot.has(slotKey)) return null;

                    return (
                      <g key={slotKey}>
                        <rect
                          x={rect.x}
                          y={rect.y}
                          width={rect.w}
                          height={rect.h}
                          rx={5}
                          fill={isRecTarget ? '#E6F3F3' : '#F8FAFC'}
                          stroke={isRecTarget ? '#0D6E6E' : '#DCE4EA'}
                          strokeWidth={isRecTarget ? 1.5 : 1}
                          strokeDasharray={isRecTarget ? '4 2' : undefined}
                        />
                        {isRecTarget ? (
                          <>
                            <text
                              x={rect.cx}
                              y={rect.y + 24}
                              textAnchor="middle"
                              fill="#0D6E6E"
                              fontSize="9"
                              fontWeight="600"
                              fontFamily="IBM Plex Sans, sans-serif"
                            >
                              Safe
                            </text>
                            <text
                              x={rect.cx}
                              y={rect.y + 36}
                              textAnchor="middle"
                              fill="#0D6E6E"
                              fontSize="9"
                              fontFamily="IBM Plex Mono, monospace"
                            >
                              {ROW_LABELS[row]}·T{tier}
                            </text>
                          </>
                        ) : null}
                      </g>
                    );
                  })
                )}
              </g>
            );
          })}

          {/* Steel Hull Deck Plate & Transverse Balance Keel */}
          <path
            d="M 34 256 L 866 256 L 848 286 L 52 286 Z"
            fill="#0F2537"
          />
          <text
            x={64}
            y={275}
            fill="#CBD5E1"
            fontSize="11"
            fontFamily="IBM Plex Mono, monospace"
          >
            PORT {Math.round(trim.portTotalKg / 100) / 10} t
          </text>
          <text
            x={440}
            y={275}
            textAnchor="middle"
            fill={trim.withinTrimLimit ? '#6EE7B7' : '#FCA5A5'}
            fontSize="11"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
          >
            {trim.withinTrimLimit
              ? `Trim Balanced (Δ ${(trim.transverseDeltaKg / 1000).toFixed(1)} t · GM ${trim.computedGmMeters} m)`
              : `Trim Exceeded: Δ ${(trim.transverseDeltaKg / 1000).toFixed(1)} t ${trim.heavierSide} (Limit ${(snapshot.maxTransverseTrimDeltaKg / 1000).toFixed(0)} t)`}
          </text>
          <text
            x={836}
            y={275}
            textAnchor="end"
            fill="#CBD5E1"
            fontSize="11"
            fontFamily="IBM Plex Mono, monospace"
          >
            STBD {Math.round(trim.starboardTotalKg / 100) / 10} t
          </text>

          {/* Transverse Balance Gauge */}
          <rect x={barX} y={barY} width={barW} height={8} rx={4} fill="#E2E8F0" />
          <line
            x1={barX + barW / 2}
            y1={barY - 4}
            x2={barX + barW / 2}
            y2={barY + 12}
            stroke="#64788B"
            strokeWidth="1.5"
          />
          <circle
            cx={Math.max(barX + 6, Math.min(barX + barW - 6, indicatorX))}
            cy={barY + 4}
            r={6}
            fill={trim.withinTrimLimit ? '#047857' : '#C81E1E'}
            stroke="#FFFFFF"
            strokeWidth="2"
          />
          <text
            x={barX - 10}
            y={barY + 8}
            textAnchor="end"
            fill="#64788B"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
          >
            Port List
          </text>
          <text
            x={barX + barW + 10}
            y={barY + 8}
            fill="#64788B"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
          >
            Stbd List
          </text>
          <text
            x={440}
            y={332}
            textAnchor="middle"
            fill="#64788B"
            fontSize="10.5"
            fontFamily="IBM Plex Mono, monospace"
          >
            {snapshot.imoNumber} · {snapshot.voyageNumber} · Heel {trim.estimatedHeelDeg}° · Click any container cell to inspect or remediate
          </text>

          {/* Occupied Containers */}
          {snapshot.containers.map((c) => {
            const rect = getCellRect(c.bay, c.row, c.tier);
            const issues = getContainerIssues(c, evaluation);
            const isSelected = selectedContainerId === c.containerId;
            const meta = IMDG_CLASS_META[c.imdgClass];

            let fill = '#FFFFFF';
            let stroke = '#94A3B8';
            if (c.isReefer) {
              fill = '#EEF7F7';
              stroke = '#0D6E6E';
            }
            if (issues.hasVgm || issues.hasCustoms || issues.hasReefer) {
              fill = '#FFFBEB';
              stroke = '#B45309';
            }
            if (issues.hasImdg) {
              fill = '#FEF2F2';
              stroke = '#C81E1E';
            }
            if (isSelected) {
              stroke = '#0D6E6E';
            }

            const shortPrefix = c.isoCode.slice(0, 4);
            const shortNum = c.isoCode.slice(5, 9);
            const tons = (c.grossMassKg / 1000).toFixed(1);

            return (
              <g
                key={c.containerId}
                onClick={() => onSelectContainer(c.containerId)}
                style={{ cursor: 'pointer' }}
                role="button"
                tabIndex={0}
                aria-label={`Container ${c.isoCode} in Bay ${c.bay} ${ROW_LABELS[c.row]} Tier ${c.tier}`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectContainer(c.containerId);
                  }
                }}
              >
                <rect
                  x={rect.x}
                  y={rect.y}
                  width={rect.w}
                  height={rect.h}
                  rx={5}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isSelected ? 2.4 : issues.anyIssue ? 1.8 : 1.1}
                />

                {/* Top Container Corrugation Accent Line */}
                <line
                  x1={rect.x + 4}
                  y1={rect.y + 4}
                  x2={rect.x + rect.w - 4}
                  y2={rect.y + 4}
                  stroke={issues.hasImdg ? '#C81E1E' : issues.anyIssue ? '#B45309' : '#CBD5E1'}
                  strokeWidth="1.5"
                />

                {/* ISO Prefix & Number */}
                <text
                  x={rect.x + 4}
                  y={rect.y + 16}
                  fill="#0F2537"
                  fontSize="8.5"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {shortPrefix}
                </text>
                <text
                  x={rect.x + 4}
                  y={rect.y + 26}
                  fill="#3D5266"
                  fontSize="8"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {shortNum}
                </text>

                {/* Mass in metric tons */}
                <text
                  x={rect.x + 4}
                  y={rect.y + 47}
                  fill={issues.hasVgm ? '#B45309' : '#64788B'}
                  fontSize="8.5"
                  fontWeight={issues.hasVgm ? '600' : '500'}
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {issues.hasVgm ? 'NO VGM' : `${tons}t`}
                </text>

                {/* Rotated IMO Hazard Diamond Placard */}
                {c.imdgClass !== 'NONE' ? (
                  <g transform={`translate(${rect.x + rect.w - 11}, ${rect.y + 33})`}>
                    <rect
                      x={-7.5}
                      y={-7.5}
                      width={15}
                      height={15}
                      rx={1.5}
                      transform="rotate(45)"
                      fill={meta.color}
                      stroke="#FFFFFF"
                      strokeWidth="1"
                    />
                    <text
                      x={0}
                      y={3}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="7"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {c.imdgClass}
                    </text>
                  </g>
                ) : c.isReefer ? (
                  <g>
                    <rect
                      x={rect.x + rect.w - 22}
                      y={rect.y + 26}
                      width={19}
                      height={12}
                      rx={3}
                      fill={issues.hasReefer ? '#C81E1E' : '#0D6E6E'}
                    />
                    <text
                      x={rect.x + rect.w - 12.5}
                      y={rect.y + 34.5}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="7"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {c.actualTempC !== null ? `${Math.round(c.actualTempC)}°` : 'RF'}
                    </text>
                  </g>
                ) : null}

                {/* Small Status Marker Dot for Seal / VGM issues */}
                {issues.hasCustoms ? (
                  <circle cx={rect.x + rect.w - 6} cy={rect.y + 10} r={3.5} fill="#C81E1E" />
                ) : null}
              </g>
            );
          })}

          {/* Safe Relocation Trajectory Guide */}
          {recommendedSlot ? (() => {
            const fromR = getCellRect(
              recommendedSlot.fromBay,
              recommendedSlot.fromRow,
              recommendedSlot.fromTier
            );
            const toR = getCellRect(
              recommendedSlot.toBay,
              recommendedSlot.toRow,
              recommendedSlot.toTier
            );
            const midX = (fromR.cx + toR.cx) / 2;
            const ctrlY = Math.min(fromR.y, toR.y) - 42;
            return (
              <g pointerEvents="none">
                <path
                  d={`M ${fromR.cx} ${fromR.y} Q ${midX} ${ctrlY} ${toR.cx} ${toR.y}`}
                  fill="none"
                  stroke="#0D6E6E"
                  strokeWidth="1.6"
                  strokeDasharray="5 4"
                />
                <circle cx={toR.cx} cy={toR.y} r={3.5} fill="#0D6E6E" />
              </g>
            );
          })() : null}

          {/* Active IMDG Segregation Conflict Arcs */}
          {evaluation.imdgConflicts.map((conflict) => {
            const unitA = snapshot.containers.find((c) => c.containerId === conflict.containerAId);
            const unitB = snapshot.containers.find((c) => c.containerId === conflict.containerBId);
            if (!unitA || !unitB) return null;
            const rA = getCellRect(unitA.bay, unitA.row, unitA.tier);
            const rB = getCellRect(unitB.bay, unitB.row, unitB.tier);
            const midX = (rA.cx + rB.cx) / 2;
            const peakY = Math.min(rA.y, rB.y) - 34;

            return (
              <g key={conflict.conflictId} pointerEvents="none">
                <path
                  d={`M ${rA.cx} ${rA.y} Q ${midX} ${peakY} ${rB.cx} ${rB.y}`}
                  fill="none"
                  stroke="#C81E1E"
                  strokeWidth="2.4"
                  strokeDasharray="4 3"
                />
                <circle cx={rA.cx} cy={rA.y} r={4} fill="#C81E1E" stroke="#FFFFFF" strokeWidth="1.5" />
                <circle cx={rB.cx} cy={rB.y} r={4} fill="#C81E1E" stroke="#FFFFFF" strokeWidth="1.5" />
                <rect
                  x={midX - 96}
                  y={peakY - 12}
                  width={192}
                  height={20}
                  rx={5}
                  fill="#C81E1E"
                />
                <text
                  x={midX}
                  y={peakY + 1.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  IMDG 7.2.4 Code {conflict.requiredCode} · Class {conflict.classA}/{conflict.classB}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="bay-legend">
        <div className="legend-items">
          <span className="legend-item">
            <span className="legend-diamond" style={{ backgroundColor: '#C81E1E' }} />
            Class 3 Flammable
          </span>
          <span className="legend-item">
            <span className="legend-diamond" style={{ backgroundColor: '#B45309' }} />
            Class 5.1 Oxidizer
          </span>
          <span className="legend-item">
            <span className="legend-diamond" style={{ backgroundColor: '#1D4ED8' }} />
            Class 4.3 Wet-Reactive
          </span>
          <span className="legend-item">
            <span className="legend-diamond" style={{ backgroundColor: '#0F172A' }} />
            Class 8 Corrosive
          </span>
          <span className="legend-item">
            <span className="legend-diamond" style={{ backgroundColor: '#334155' }} />
            Class 6.1 Toxic
          </span>
        </div>
        <span className="mono" style={{ color: '#64788B', fontSize: 11 }}>
          ISO 6346 · SOLAS Ch. VI · IMDG 7.2.4
        </span>
      </div>
    </div>
  );
};
