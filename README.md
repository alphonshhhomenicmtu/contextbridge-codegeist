# ContextBridge — Incident-to-PR Context Graph & Rovo/MCP Copilot

**Built for Atlassian Codegeist 2026** (*Apps for Software Teams* + *Best Rovo Agent* + *Best App with Atlassian MCP* + *Best Teamwork Graph Integration*).

- **Live Interactive Demo (GitHub Pages):** https://alphonshhhomenicmtu.github.io/contextbridge-codegeist/
- **8-Slide Architecture Deck (PDF):** https://alphonshhhomenicmtu.github.io/contextbridge-codegeist/contextbridge-deck.pdf (local: [`docs/contextbridge-deck.pdf`](./docs/contextbridge-deck.pdf))
- **GitHub Repository:** https://github.com/alphonshhhomenicmtu/contextbridge-codegeist

![ContextBridge Jira Issue Panel Preview](./docs/screenshot-preview.png)

ContextBridge connects Jira incidents, historical Confluence postmortems, Bitbucket/GitHub pull requests, and service runbooks into a deterministic multi-hop **Incident Context Graph** inside Jira, Rovo, and external MCP clients.

## What It Solves

During a SEV-1 outage, responders waste critical minutes jumping across Jira tickets, stale Confluence runbooks, old postmortems, and recent pull requests. ContextBridge indexes those cross-product relationships once and exposes them everywhere:

1. **Jira Issue Panel (`jira:issuePanel`)**: Interactive SVG Context Graph, Blast Radius & Runbook Drift KPIs, Timeline, Stale-Doc Detector, Rovo Prompt Simulator, and 1-click Confluence RCA Draft preview.
2. **Rovo Agent (`rovo:agent` + `action`)**: *ContextBridge Incident Copilot* with 4 grounded actions (`get-incident-context-graph`, `draft-confluence-rca`, `detect-stale-runbooks`, `create-followup-tasks`).
3. **Atlassian Forge MCP Server (`rovo:mcp`)**: 4 strictly typed MCP tools (`list_incident_context`, `trace_decision_lineage`, `draft_postmortem_rca`, `audit_stale_runbooks`) plus companion [`skill.md`](./skill.md).
4. **Teamwork Graph Connector (`src/graph/teamworkGraph.ts`)**: Maps Jira issues, Confluence pages, pull requests, Compass components, and owners into Teamwork Graph ARIs with graceful live-API and seeded-demo fallback.

## Project Structure

```text
manifest.yml                   # Atlassian Forge manifest (nodejs24.x, panel, rovo:agent, rovo:mcp)
skill.md                       # Open-source Atlassian MCP Agent Skill
DEPLOY_CHECKLIST.md            # 3-minute Forge CLI deploy & Devpost share-link steps
src/
  types.ts                     # Shared graph, Rovo, MCP, ADF, and Teamwork Graph types
  data/demoFixtures.ts         # Deterministic incident fixtures (INC-402, INC-389, fallback)
  graph/contextEngine.ts       # Multi-hop BFS traversal, blast-radius & stale-runbook scoring
  graph/teamworkGraph.ts       # Teamwork Graph ARI ingestion & cross-product density
  rovo/actions.ts              # Rovo action handlers + Markdown & ADF v1 RCA generator
  mcp/tools.ts                 # Typed MCP tool registry + JSON-RPC 2.0 handler
  resolvers/index.ts           # Forge Resolver & @forge/api live/demo adapter
static/panel/                  # React + Vite Custom UI (--base=./)
tests/                         # Vitest suite covering manifest, graph, Rovo, MCP, Teamwork Graph
```

## Quick Start

```bash
npm install
npm test        # Run Vitest suite
npm run build   # Typecheck backend + build Custom UI bundle to static/panel/dist
```

See [DEPLOY_CHECKLIST.md](./DEPLOY_CHECKLIST.md) for Atlassian Cloud deployment commands.

## License

MIT — see [LICENSE](./LICENSE).
