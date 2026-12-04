# Atlassian Codegeist 2026 Submission — PortCustoms Forge

- **App Name:** PortCustoms Forge
- **Primary Track:** Track 3 — Apps for Specialized Industries (`$120,000` cash prize pool)
- **Bonus Categories Targeted (`$1,500` each):**
  - Best Rovo Agent & Skill (`rovo:agent` + `rovo:skill`)
  - Best Rovo MCP Server Integration (`rovo:mcp` + `webtrigger` MCP JSON-RPC 2.0 endpoint + 3 typed Forge `action` modules)
  - Best Teamwork Graph Integration (`read:graph:issue:jira`, `read:graph:issue-comment:jira`, `read:graph:issue-remote-link:jira`, `read:graph:project:jira`, `read:graph:page:confluence`, `read:graph:team:atlassian`, `read:graph:user:atlassian`)
- **Submission Deadline:** December 23, 2026 (`03:00 VN`)

## Problem Statement

Maritime port terminals and liner shipping operations coordinate container vessel departures across dozens of Jira logistics, customs, dangerous-goods, and cold-chain tickets, yet Jira has no deterministic enforcement of international maritime safety regulations before berth release. Stowing an IMO Class `5.1` Oxidizer in the same bay as a Class `3` Flammable Liquid, sailing with an uncertified SOLAS Ch. VI Verified Gross Mass (VGM) container or heavy-over-light stack, missing a pharma reefer shore-power excursion, or letting a stowage planner self-approve departure creates catastrophic fire, capsizing, detention, and cold-chain loss risks.

## What PortCustoms Forge Delivers

1. **Deterministic 6-Gate IMO & SOLAS Compliance Engine (`jira:issuePanel` + `jira:globalPage`):**
   - Evaluates container vessel bay plans across 6 hard maritime safety gates (`IMDG_SEGREGATION_MATRIX`, `SOLAS_VGM_WEIGHT_GATE`, `REEFER_COLD_CHAIN_GATE`, `CUSTOMS_ISPS_SEAL_GATE`, `VESSEL_TRIM_STABILITY_GATE`, `DUAL_QUORUM_DEPARTURE_GATE`), computing an auditable verdict (`BLOCKED`, `HOLD_FOR_QUORUM`, `CLEARED_FOR_DEPARTURE`) and `0–100` compliance score.
2. **Interactive SVG Container Vessel Bay Stowage & IMDG Segregation Plan with 1-Click Safe-Bay Solver:**
   - Renders Bays `02`, `06`, `10`, and `14` (Port `P2/P1` and Starboard `S1/S2`, On-Deck Tiers `82/84/86`) with rotated IMO hazard diamond placards, live vermilion segregation conflict arcs (`IMDG 7.2.4 Code 2`), transverse Port/Starboard balance gauge, and a deterministic Safe Bay Relocation Solver. Moving `MSCU 482910-4` (Class `5.1` Oxidizer) to `B14·S2·T82` clears the IMDG conflict AND rebalances vessel transverse trim from `37.0 t PORT` down to `0.6 t Balanced` live on the diagram.
3. **Teamwork Graph Cargo Impact Drawer:**
   - Links the vessel (`tg:vessel:...`) and every held container directly to downstream Jira Logistics/Customs/Reefer tickets (`HAZ-119`, `CUST-312`, `COLD-311`), owning terminal squads (`tg:team:...`), freight forwarders, SLA hours, and Confluence SOP playbooks (`tg:page:...`).
4. **Port-Captain + Chief-Officer Dual-Quorum Departure Desk:**
   - Enforces strict hardware-style safety interlock and Separation of Duties: locked until all 5 IMO/SOLAS technical gates pass and SHA-256 ledger integrity verifies; requires two distinct officers (`PORT_CAPTAIN` + `CHIEF_OFFICER`) and blocks stowage-planner self-approval.
5. **Rovo Agent (`PortCustoms Maritime Co-Pilot`), Rovo Skill, Forge Trigger & MCP JSON-RPC 2.0 Server:**
   - Exposes `evaluate_stowage_gate`, `check_imdg_segregation`, and `issue_departure_clearance` via `rovo:mcp`, typed Forge `action` modules, and an HTTP POST `webtrigger` supporting `initialize`, `tools/list`, and `tools/call`, plus an automated Jira `trigger` (`avi:jira:created:issue`, `avi:jira:updated:issue`).
6. **FIPS 180-4 SHA-256 Tamper-Evident Departure Clearance Ledger:**
   - Chains every manifest ingestion, physical re-stow, VGM weighbridge certification, reefer power recovery, ISPS re-seal, and dual-quorum clearance in `@forge/kvs`, includes an interactive **Tamper Drill** verifying fail-closed `BLOCKED` defense (`0/100`), and exports signed Markdown briefs, Clearance JSON packets, and Jira ADF v1 comments.

## Forge Deployment Steps (Shared 90-Day Developer Site — PowerShell)

PortCustoms Forge ships with a synthetic placeholder app ID (`ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000000`) and deploys cleanly alongside other apps on your shared 90-day Atlassian developer site:

```powershell
# 1. Authenticate Forge CLI (skip if already signed in)
forge login

# 2. Build Custom UI bundle, run 68 Vitest tests & Forge AST lint
npm.cmd run build
npx.cmd vitest run
npm.cmd run validate:manifest

# 3. Register a new Forge App ID into manifest.yml, deploy, and install into Jira
forge register --name "PortCustoms Forge"
forge deploy -e development
forge install --site <your-90day-site>.atlassian.net --product jira --environment development
```

## Links

- **GitHub Repository:** https://github.com/cocvn157/portcustoms-codegeist-2026
- **Live Standalone App (GitHub Pages):** https://cocvn157.github.io/portcustoms-codegeist-2026/
- **HD Demo Video (Direct CDN):** https://cdn.jsdelivr.net/gh/cocvn157/portcustoms-codegeist-2026@media/portcustoms-demo.mp4
