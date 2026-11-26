import { buildIncidentContextGraph } from '../graph/contextEngine';
import { TeamworkGraphConnector } from '../graph/teamworkGraph';
import type {
  AdfDocument,
  AtlassianApiClient,
  FollowupTask,
  IncidentContextGraph,
  RcaDraft,
  StaleRunbookFinding,
} from '../types';

export interface RovoActionDeps {
  apiClient?: AtlassianApiClient;
  referenceTimeIso?: string;
}

export function assertValidIssueKey(issueKey: unknown): string {
  if (typeof issueKey !== 'string' || !/^[A-Za-z][A-Za-z0-9]+-\d+$/.test(issueKey.trim())) {
    throw new Error('issueKey must be a valid Jira key such as INC-402.');
  }
  return issueKey.trim().toUpperCase();
}

export function buildRcaMarkdown(graph: IncidentContextGraph, followups: FollowupTask[]): string {
  const causingPrs = graph.nodes.filter((n) => n.type === 'pull_request');
  const postmortems = graph.nodes.filter((n) => n.type === 'postmortem');
  const owners = graph.nodes.filter((n) => n.type === 'owner');
  const services = graph.nodes.filter((n) => n.type === 'service');

  const lines: string[] = [
    `# Postmortem RCA: ${graph.issueKey} — ${graph.summary}`,
    '',
    `- **Severity**: ${graph.severity}`,
    `- **Status**: ${graph.status}`,
    `- **Blast Radius Score**: ${graph.metrics.blastRadiusScore}/100`,
    `- **Recurring Pattern Similarity**: ${graph.metrics.recurringSimilarityScore}%`,
    `- **Impacted Services**: ${services.map((s) => s.label).join(', ') || 'None identified'}`,
    `- **Responders & Authors**: ${owners.map((o) => o.label).join(', ') || 'Unassigned'}`,
    '',
    '## 1. Root Cause & Decision Lineage',
    ...graph.decisionLineage.slice(0, 5).map(
      (step) => `- **Hop ${step.hop}**: \`${step.fromId}\` —[${step.relation}]→ \`${step.toId}\`: ${step.rationale}`,
    ),
    '',
    '## 2. Related Changes & Historical Precedent',
    ...causingPrs.map((pr) => `- **${pr.label}**: ${pr.title}`),
    ...(postmortems.length > 0
      ? postmortems.map((pm) => `- **Historical Precedent (${pm.label})**: ${pm.title}`)
      : ['- No prior postmortems matched in graph traversal.']),
    '',
    '## 3. Stale Runbook Audit',
    ...(graph.staleRunbooks.length > 0
      ? graph.staleRunbooks.map(
          (rb) =>
            `- **${rb.title}** (Drift ${rb.driftScore}/100${rb.isStale ? ' — STALE' : ''}): ${rb.recommendedUpdate}`,
        )
      : ['- No runbooks linked in traversal scope.']),
    '',
    '## 4. Follow-up Remediation Tasks',
    ...followups.map(
      (task, idx) => `${idx + 1}. **[${task.priority}]** ${task.summary} _(Owner: ${task.assignee})_`,
    ),
  ];

  return lines.join('\n');
}

export function buildRcaAdf(graph: IncidentContextGraph, followups: FollowupTask[]): AdfDocument {
  return {
    version: 1,
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1 },
        content: [{ type: 'text', text: `Postmortem RCA: ${graph.issueKey} — ${graph.summary}` }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: `Severity: ${graph.severity} | Status: ${graph.status} | Blast Radius: ${graph.metrics.blastRadiusScore}/100 | Recurring Similarity: ${graph.metrics.recurringSimilarityScore}%`,
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Decision Lineage' }],
      },
      {
        type: 'bulletList',
        content: graph.decisionLineage.slice(0, 5).map((step) => ({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: `Hop ${step.hop}: ${step.fromId} [${step.relation}] ${step.toId} — ${step.rationale}`,
                },
              ],
            },
          ],
        })),
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Follow-up Remediation Tasks' }],
      },
      {
        type: 'bulletList',
        content: followups.map((task) => ({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: `[${task.priority}] ${task.summary} (Owner: ${task.assignee})`,
                },
              ],
            },
          ],
        })),
      },
    ],
  };
}

export function deriveFollowupTasks(graph: IncidentContextGraph): FollowupTask[] {
  const tasks: FollowupTask[] = [];
  const primaryOwner = graph.nodes.find((n) => n.type === 'owner')?.label ?? 'On-Call SRE';

  for (const rb of graph.staleRunbooks.filter((r) => r.isStale)) {
    tasks.push({
      summary: `[${graph.issueKey}] Update stale runbook ${rb.runbookId} (${rb.service})`,
      priority: rb.driftScore >= 70 ? 'Highest' : 'High',
      assignee: primaryOwner,
      labels: ['contextbridge', 'runbook-drift', graph.issueKey.toLowerCase()],
      description: `${rb.recommendedUpdate}\n\nDrift score: ${rb.driftScore}/100. Reasons: ${rb.driftReasons.join(' ')}`,
      sourceNodeId: rb.runbookId,
    });
  }

  const regressions = graph.decisionLineage.filter((d) => d.relation === 'REGRESSION_OF');
  for (const reg of regressions) {
    tasks.push({
      summary: `[${graph.issueKey}] Add CI guardrail for ${reg.fromId} regression of ${reg.toId}`,
      priority: 'Highest',
      assignee: primaryOwner,
      labels: ['contextbridge', 'guardrail', graph.issueKey.toLowerCase()],
      description: `Automated check to prevent recurrence of ${reg.toId}: ${reg.rationale}`,
      sourceNodeId: reg.fromId,
    });
  }

  if (tasks.length === 0) {
    tasks.push({
      summary: `[${graph.issueKey}] Review telemetry alerts and SLO thresholds`,
      priority: 'Medium',
      assignee: primaryOwner,
      labels: ['contextbridge', 'postmortem'],
      description: `Verify alert thresholds and error budget burn rate for ${graph.issueKey}.`,
      sourceNodeId: graph.issueKey,
    });
  }

  return tasks;
}

export async function handleGetIncidentContextGraph(
  input: { issueKey: unknown; maxHops?: unknown },
  deps: RovoActionDeps = {},
) {
  const issueKey = assertValidIssueKey(input.issueKey);
  const maxHops = typeof input.maxHops === 'number' ? input.maxHops : 2;
  const graph = await buildIncidentContextGraph(issueKey, {
    maxHops,
    apiClient: deps.apiClient,
    referenceTimeIso: deps.referenceTimeIso,
  });
  const twConnector = new TeamworkGraphConnector(deps.apiClient);
  const teamworkGraph = await twConnector.ingestAndQuery(issueKey, graph.nodes, graph.edges);

  return {
    graph,
    teamworkGraph,
  };
}

export async function handleDraftConfluenceRca(
  input: { issueKey: unknown; spaceKey?: unknown; publishDraft?: unknown },
  deps: RovoActionDeps = {},
): Promise<RcaDraft> {
  const issueKey = assertValidIssueKey(input.issueKey);
  const spaceKey =
    typeof input.spaceKey === 'string' && input.spaceKey.trim().length > 0
      ? input.spaceKey.trim().toUpperCase()
      : 'SRE';
  const publishDraft = Boolean(input.publishDraft);

  const graph = await buildIncidentContextGraph(issueKey, {
    maxHops: 3,
    apiClient: deps.apiClient,
    referenceTimeIso: deps.referenceTimeIso,
  });
  const followupTasks = deriveFollowupTasks(graph);
  const title = `RCA: ${graph.issueKey} — ${graph.summary}`;
  const markdown = buildRcaMarkdown(graph, followupTasks);
  const adf = buildRcaAdf(graph, followupTasks);

  let published = false;
  let pageId: string | undefined;
  let pageUrl: string | undefined;

  if (publishDraft && deps.apiClient) {
    const created = await deps.apiClient.createConfluencePage(spaceKey, title, adf);
    published = true;
    pageId = created.id;
    pageUrl = created.url;
  }

  return {
    issueKey: graph.issueKey,
    spaceKey,
    title,
    markdown,
    adf,
    followupTasks,
    published,
    pageId,
    pageUrl,
  };
}

export async function handleDetectStaleRunbooks(
  input: { issueKey: unknown; driftThreshold?: unknown },
  deps: RovoActionDeps = {},
): Promise<{ issueKey: string; driftThreshold: number; findings: StaleRunbookFinding[] }> {
  const issueKey = assertValidIssueKey(input.issueKey);
  const driftThreshold =
    typeof input.driftThreshold === 'number' && !Number.isNaN(input.driftThreshold)
      ? Math.max(0, Math.min(100, input.driftThreshold))
      : 40;

  const graph = await buildIncidentContextGraph(issueKey, {
    maxHops: 3,
    driftThreshold,
    apiClient: deps.apiClient,
    referenceTimeIso: deps.referenceTimeIso,
  });

  return {
    issueKey: graph.issueKey,
    driftThreshold,
    findings: graph.staleRunbooks,
  };
}

export async function handleCreateFollowupTasks(
  input: { issueKey: unknown; projectKey?: unknown },
  deps: RovoActionDeps = {},
) {
  const issueKey = assertValidIssueKey(input.issueKey);
  const defaultProject = issueKey.split('-')[0];
  const projectKey =
    typeof input.projectKey === 'string' && input.projectKey.trim().length > 0
      ? input.projectKey.trim().toUpperCase()
      : defaultProject;

  const graph = await buildIncidentContextGraph(issueKey, {
    maxHops: 3,
    apiClient: deps.apiClient,
    referenceTimeIso: deps.referenceTimeIso,
  });
  const tasks = deriveFollowupTasks(graph);

  const createdTasks: Array<{ summary: string; key: string; url?: string; mode: 'live' | 'dry-run' }> = [];
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    if (deps.apiClient) {
      const created = await deps.apiClient.createJiraTask(projectKey, task);
      createdTasks.push({
        summary: task.summary,
        key: created.key,
        url: created.url,
        mode: 'live',
      });
    } else {
      createdTasks.push({
        summary: task.summary,
        key: `${projectKey}-NEW-${i + 1}`,
        mode: 'dry-run',
      });
    }
  }

  return {
    issueKey,
    projectKey,
    tasks,
    createdTasks,
  };
}
