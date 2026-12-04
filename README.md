# PortCustoms Forge

**Deterministic Maritime IMDG Code Hazmat Segregation, SOLAS Verified Gross Mass (VGM) Gate, Reefer Cold-Chain Audit, Teamwork Graph Cargo Impact Mapper & Port-Captain / Chief-Officer Dual-Quorum Vessel Departure Ledger on Atlassian Forge.**

Built for **Atlassian Codegeist 2026 — Track 3: Apps for Specialized Industries** (plus **Best Rovo Agent / Skill**, **Best Rovo MCP Server**, and **Best Teamwork Graph Integration**).

- **Live Standalone App (GitHub Pages):** https://cocvn157.github.io/portcustoms-codegeist-2026/
- **HD Demo Video (Direct CDN):** https://cdn.jsdelivr.net/gh/cocvn157/portcustoms-codegeist-2026@media/portcustoms-demo.mp4
- **GitHub Repository:** https://github.com/cocvn157/portcustoms-codegeist-2026

![PortCustoms Forge — Maritime IMDG & SOLAS Departure Compliance Desk](demo/screenshot.png)

## Why PortCustoms Forge

Container vessel berth departures sit at the intersection of maritime safety regulations, customs inspections, cold-chain SLAs, and multi-team terminal dispatch inside Jira. A single incompatible dangerous-goods pair stowed in the same bay (for example, IMO Class `5.1` Oxidizer adjacent to Class `3` Flammable Liquid), an uncertified SOLAS Ch. VI Verified Gross Mass (VGM) box, an unpowered pharma reefer excursion, a tampered ISO 17712 bolt seal, or a severe port/starboard trim imbalance can trigger vessel detention, catastrophic cargo fires, or broken cold-chain batches.

**PortCustoms Forge** embeds a deterministic 6-gate IMO & SOLAS departure engine directly inside Jira (`jira:issuePanel` + `jira:globalPage`), Rovo (`rovo:agent` + `rovo:skill` + `rovo:mcp`), Forge `trigger`, and an MCP JSON-RPC 2.0 `webtrigger`.

## 6 Deterministic IMO & SOLAS Safety Gates

| # | Gate ID | Regulatory Standard | What It Deterministically Blocks |
|---|---------|---------------------|----------------------------------|
| 1 | `IMDG_SEGREGATION_MATRIX` | IMO IMDG Code Table 7.2.4 | `Code 1 (AWAY_FROM)`, `Code 2 (SEPARATED_FROM)` (e.g. Class `5.1` Oxidizer + Class `3` Flammable Liquid, Class `8` Corrosive + Class `4.3` Dangerous-When-Wet), and `Code 3 (SEPARATED_BY_COMPLETE_COMPARTMENT)` violations across Bays 02–14 |
| 2 | `SOLAS_VGM_WEIGHT_GATE` | SOLAS Ch. VI Reg. 2 / ISO 668 | Missing signed shipper VGM certificate, container gross mass `> 30,480 kg`, heavy-over-light vertical stacking instability (`> 2,000 kg` upper excess), and column stack overload (`> 75,000 kg`) |
| 3 | `REEFER_COLD_CHAIN_GATE` | GDP Cold-Chain Continuity | Active refrigerated containers exceeding `±1.5 °C` setpoint excursion, disconnected shore-to-ship power plug, or unpowered gap `> 30 min` |
| 4 | `CUSTOMS_ISPS_SEAL_GATE` | ISPS Code / ISO 17712 | `TAMPERED` or `MISSING` high-security bolt seals, `UNVERIFIED_HS` tariff codes, or `DG_MANIFEST_MISMATCH` holds |
| 5 | `VESSEL_TRIM_STABILITY_GATE` | IMO IS Code 2008 | Port vs. Starboard transverse bay mass imbalance exceeding vessel limit (`> 18,000 kg`) or metacentric height `GM < 1.25 m` |
| 6 | `DUAL_QUORUM_DEPARTURE_GATE` | Harbor Master SoD Policy | Blocks departure until all 5 technical gates pass, SHA-256 ledger integrity is intact, and two distinct officers (`PORT_CAPTAIN` + `CHIEF_OFFICER`, excluding the stowage planner) seal clearance |

## Key Capabilities

1. **Interactive SVG Container Vessel Bay Stowage & IMDG Segregation Plan:**
   - Naval-architecture cross-section across Bays `02`, `06`, `10`, and `14` (Port `P2/P1` & Starboard `S1/S2`, Tiers `82/84/86`) with rotated IMO hazard diamond placards, live vermilion segregation conflict arcs, and a dashed marine-teal trajectory to the solver's verified safe bay.
   - **1-Click Safe Bay Relocation Solver:** Relocating `MSCU 482910-4` (Class `5.1` Oxidizer) from `B06·P1·T84` to `B14·S2·T82` clears the IMDG Code 2 conflict AND rebalances vessel transverse trim from `37.0 t PORT` down to `0.6 t Balanced` in one deterministic operation.
2. **Atlassian Teamwork Graph Cargo Impact Drawer:**
   - Maps vessel (`tg:vessel:...`) and flagged containers to downstream Jira Logistics/Customs/Reefer tickets (`HAZ-119`, `CUST-312`, `COLD-311`), owning terminal squads (`tg:team:...`), freight forwarders, SLA impact hours, and Confluence SOP pages (`tg:page:...`).
3. **Rovo Agent, Rovo Skill & MCP JSON-RPC 2.0 Server:**
   - Exposes `evaluate_stowage_gate`, `check_imdg_segregation`, and `issue_departure_clearance` across `rovo:agent` (`PortCustoms Maritime Co-Pilot`), `rovo:skill` (`skills/portcustoms-imdg-skill/SKILL.md`), `rovo:mcp` (`portcustoms-mcp-server`), Forge `action` modules, and an HTTP POST `webtrigger` implementing MCP JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`).
4. **FIPS 180-4 SHA-256 Tamper-Evident Departure Clearance Ledger:**
   - Chains every manifest ingestion, bay relocation, VGM certification, reefer stabilization, ISPS re-seal, Jira trigger audit, and dual-quorum clearance into `@forge/kvs` with interactive **Tamper Drill** (verifying fail-closed `BLOCKED` lock and `0/100` score on payload alteration) plus Markdown, JSON, and Jira ADF v1 export.

## Architecture

```text
manifest.yml                     Atlassian Forge descriptor (nodejs22.x, jira:issuePanel,
                                 jira:globalPage, rovo:agent, rovo:skill, rovo:mcp,
                                 3 typed action modules, trigger, webtrigger, TG scopes)
skills/portcustoms-imdg-skill/   Rovo domain governance skill (SKILL.md)
src/
  engine/
    sha256.ts                    Pure FIPS 180-4 SHA-256 + canonical JSON serializer
    types.ts                     Maritime stowage, IMDG, SOLAS, Teamwork Graph & ledger types
    fixtures.ts                  4 seeded voyages (PORT-418, PORT-502, PORT-611, PORT-704)
    portCustomsEngine.ts         6-gate IMO/SOLAS engine, safe-bay solver, ledger & exports
  mcpHandler.ts                  MCP JSON-RPC 2.0 protocol handler & 3 typed tools
  forgeDataService.ts            @forge/kvs persistence + @forge/api Jira enrichment/ADF
  rovoActions.ts                 Forge action handlers, Jira issue trigger & MCP webtrigger
  index.ts                       @forge/resolver entrypoint + exported Forge functions
static/                          React 19 + Vite Custom UI (dual Forge Bridge & Standalone)
  public/icon.svg                Flat maritime container-hull Forge module icon
  src/components/BayStowageSvg.tsx Interactive SVG Vessel Bay & IMDG Segregation Plan
tests/portcustoms.test.ts        68 Vitest unit & integration tests
scripts/validate-manifest.mjs    @forge/manifest + @forge/lint client-side AST validator
```

## Quick Start & Forge Deployment

```powershell
# 1. Install dependencies, build Custom UI (static/dist/), run 68 Vitest tests & Forge AST lint
npm.cmd install
npm.cmd run build
npx.cmd vitest run
npm.cmd run validate:manifest

# 2. Deploy to your Atlassian Forge developer site (PowerShell)
forge login
forge register --name "PortCustoms Forge"
forge deploy -e development
forge install --site <your-90day-site>.atlassian.net --product jira --environment development
```

## Verification Summary

- **TypeScript:** `npx.cmd tsc --noEmit` — `0` errors
- **Unit & Integration Tests:** `npx.cmd vitest run` — `68 / 68` passed
- **Atlassian Forge Validation:** `npm.cmd run validate:manifest` — `0` manifest errors, `0` warnings, `0` Forge client-side AST lint errors
- **Browser QA:** Chrome headless `1280×720` desktop & `390×844` mobile — `0` console errors, `0` page errors, `0px` horizontal overflow

## License

MIT — see [LICENSE](LICENSE).
