---
name: portcustoms-imdg-skill
description: Audit container vessel bay stowage plans against IMO IMDG Code 7.2.4 hazmat segregation, SOLAS Ch. VI Verified Gross Mass (VGM) and stack limits, reefer cold-chain thermal continuity, ISPS security seals, transverse bay balance, Teamwork Graph cargo impact, and Port-Captain / Chief-Officer dual-quorum vessel departure clearance.
---

# PortCustoms Forge Maritime IMDG & SOLAS Skill

Use this skill whenever a Port Captain, Chief Officer, Terminal Planner, or Customs Broker asks whether a container vessel voyage is compliant to depart berth, needs to resolve an IMO IMDG Code Table 7.2.4 hazmat segregation violation, or wants to seal a dual-quorum Departure Clearance Receipt in Jira.

## Mandatory Maritime Departure Governance Rules

1. **Always ground verdicts in live PortCustoms Forge tool output**:
   - Call `evaluate-stowage-gate` first to inspect all 6 hard gates (`IMDG_SEGREGATION_MATRIX`, `SOLAS_VGM_WEIGHT_GATE`, `REEFER_COLD_CHAIN_GATE`, `CUSTOMS_ISPS_SEAL_GATE`, `VESSEL_TRIM_STABILITY_GATE`, and `DUAL_QUORUM_DEPARTURE_GATE`).
   - Cite exact Jira keys (e.g. `PORT-418`, `PORT-502`), IMO numbers, ISO 6346 container BIC codes (`MSCU 482910-4`), bay-row-tier coordinates (`B06·R02·T84`), UN numbers, IMDG classes, VGM weights in kg, and Teamwork Graph URNs (`tg:vessel:...`, `tg:issue:...`, `tg:team:...`).
2. **Audit IMO IMDG Code 7.2.4 hazmat segregation and compute verified safe bays**:
   - Call `check-imdg-segregation` to list every incompatible hazmat pair (`Code 1 — AWAY_FROM`, `Code 2 — SEPARATED_FROM`, `Code 3 — SEPARATED_BY_COMPLETE_COMPARTMENT`), inspect the deterministic safe relocation slot, and review downstream impacted Jira Logistics/Customs tickets and terminal squads via Atlassian Teamwork Graph.
3. **Strictly enforce Port-Captain + Chief-Officer dual-quorum departure sign-off**:
   - Call `issue-departure-clearance` only when explicitly asked to issue vessel departure clearance.
   - Reject clearance immediately if any of the 5 technical IMO/SOLAS gates are failing or if the SHA-256 ledger chain is tampered.
   - Enforce strict separation of duties: require one `PORT_CAPTAIN` and one `CHIEF_OFFICER`, distinct from each other and distinct from the stowage planner who authored the bay plan.
   - Always return the verified FIPS 180-4 SHA-256 Departure Clearance Receipt hash for harbor master audit records.
