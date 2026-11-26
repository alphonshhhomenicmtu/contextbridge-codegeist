---
name: contextbridge-incident-copilot
description: Query Jira incident context graphs, Teamwork Graph decision lineage, stale Confluence runbooks, and blameless RCA drafts via ContextBridge Atlassian Forge MCP tools.
---

# ContextBridge Engineering MCP Skill (`skill.md`)

Use this skill when investigating production incidents, reviewing pull request regressions, auditing stale Confluence runbooks, or drafting blameless postmortem RCAs connected to Atlassian Forge.

## Exposed MCP Tools (`rovo:mcp`)

1. **`list_incident_context`**
   - **Inputs**: `issueKey` (required, e.g. `INC-402`), `includeTeamworkGraph` (optional boolean, default `true`).
   - **Returns**: Multi-hop context graph nodes, causal edges, blast-radius score (`0–100`), recurring similarity score, and Teamwork Graph cross-product ARIs.

2. **`trace_decision_lineage`**
   - **Inputs**: `issueKey` (required), `targetType` (optional: `postmortem` | `pull_request` | `runbook` | `owner` | `service`).
   - **Returns**: Ordered hop-by-hop causal and architectural decision chain linking past postmortems, pull requests, and service owners.

3. **`audit_stale_runbooks`**
   - **Inputs**: `issueKey` (required), `driftThreshold` (optional number `0–100`, default `40`).
   - **Returns**: Ranked runbook drift findings highlighting newer PRs that superseded verified runbook steps, plus concrete update recommendations.

4. **`draft_postmortem_rca`**
   - **Inputs**: `issueKey` (required), `spaceKey` (optional Confluence space key, default `SRE`).
   - **Returns**: Blameless RCA in both Markdown and Atlassian Document Format (ADF v1), along with prioritized remediation follow-up tasks.

## Recommended Agent Workflow

1. Call `list_incident_context` with the active Jira `issueKey` to establish blast radius and impacted services.
2. Call `trace_decision_lineage` with `targetType: "postmortem"` to check whether the incident repeats a documented historical failure mode.
3. Call `audit_stale_runbooks` to identify any recovery docs that drifted behind recent PRs.
4. Call `draft_postmortem_rca` to produce a grounded, blameless RCA and actionable Jira follow-ups.
