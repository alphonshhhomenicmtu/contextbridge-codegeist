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

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_PAYLOAD_BYTES = 65_536;
const MAX_STRING_LENGTH = 16_384;
const MAX_OBJECT_KEYS = 50;
const MAX_NESTING_DEPTH = 8;

function inspectValueSafety(value: unknown, depth: number, pathLabel: string): void {
  if (depth > MAX_NESTING_DEPTH) {
    throw new RangeError(`${pathLabel} exceeds maximum nesting depth (${MAX_NESTING_DEPTH}).`);
  }
  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) {
      throw new RangeError(
        `${pathLabel} exceeds maximum string length (${MAX_STRING_LENGTH} characters).`,
      );
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_OBJECT_KEYS) {
      throw new RangeError(`${pathLabel} exceeds maximum array length (${MAX_OBJECT_KEYS}).`);
    }
    for (let i = 0; i < value.length; i++) {
      inspectValueSafety(value[i], depth + 1, `${pathLabel}[${i}]`);
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    const ownKeys = Object.getOwnPropertyNames(value);
    if (ownKeys.length > MAX_OBJECT_KEYS) {
      throw new RangeError(`${pathLabel} exceeds maximum key count (${MAX_OBJECT_KEYS}).`);
    }
    for (const key of ownKeys) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new Error(`Forbidden property key "${key}" detected in ${pathLabel}.`);
      }
      inspectValueSafety((value as Record<string, unknown>)[key], depth + 1, `${pathLabel}.${key}`);
    }
  }
}

export function assertSafePlainObject(
  value: unknown,
  label = 'input',
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${label} must be a plain JSON object.`);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) {
    throw new TypeError(`${label} must be a plain JSON object.`);
  }
  inspectValueSafety(value, 0, label);
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError(`${label} must be JSON-serializable.`);
  }
  if (serialized.length > MAX_PAYLOAD_BYTES) {
    throw new RangeError(
      `${label} exceeds maximum serialized payload size (${MAX_PAYLOAD_BYTES} bytes).`,
    );
  }
  return value as Record<string, unknown>;
}

export function assertValidIssueKey(issueKey: unknown): string {
  if (typeof issueKey !== 'string') {
    throw new Error('issueKey must be a valid Jira key such as INC-402.');
  }
  const trimmed = issueKey.trim();
  if (trimmed.length === 0 || trimmed.length > 64 || !/^[A-Za-z][A-Za-z0-9]{0,19}-\d{1,10}$/.test(trimmed)) {
    throw new Error('issueKey must be a valid Jira key such as INC-402.');
  }
  return trimmed.toUpperCase();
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
  const safeInput = assertSafePlainObject(input, 'getIncidentContextGraph input');
  const issueKey = assertValidIssueKey(safeInput.issueKey);
  let maxHops = 2;
  if (safeInput.maxHops !== undefined) {
    if (
      typeof safeInput.maxHops !== 'number' ||
      !Number.isFinite(safeInput.maxHops) ||
      !Number.isInteger(safeInput.maxHops) ||
      safeInput.maxHops < 1 ||
      safeInput.maxHops > 4
    ) {
      throw new RangeError('maxHops must be an integer between 1 and 4.');
    }
    maxHops = safeInput.maxHops;
  }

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
  const safeInput = assertSafePlainObject(input, 'draftConfluenceRca input');
  const issueKey = assertValidIssueKey(safeInput.issueKey);

  let spaceKey = 'SRE';
  if (safeInput.spaceKey !== undefined) {
    if (typeof safeInput.spaceKey !== 'string') {
      throw new TypeError('spaceKey must be a string.');
    }
    const trimmedSpace = safeInput.spaceKey.trim();
    if (trimmedSpace.length > 0) {
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(trimmedSpace)) {
        throw new Error('spaceKey must contain 1-32 alphanumeric, underscore, or hyphen characters.');
      }
      spaceKey = trimmedSpace.toUpperCase();
    }
  }

  if (safeInput.publishDraft !== undefined && typeof safeInput.publishDraft !== 'boolean') {
    throw new TypeError('publishDraft must be a boolean.');
  }
  const publishDraft = Boolean(safeInput.publishDraft);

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
  const safeInput = assertSafePlainObject(input, 'detectStaleRunbooks input');
  const issueKey = assertValidIssueKey(safeInput.issueKey);

  let driftThreshold = 40;
  if (safeInput.driftThreshold !== undefined) {
    if (
      typeof safeInput.driftThreshold !== 'number' ||
      !Number.isFinite(safeInput.driftThreshold) ||
      safeInput.driftThreshold < 0 ||
      safeInput.driftThreshold > 100
    ) {
      throw new RangeError('driftThreshold must be a finite number between 0 and 100.');
    }
    driftThreshold = safeInput.driftThreshold;
  }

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

/** Jira Cloud project keys are 2–10 characters, starting with a letter, uppercase alphanumeric. */
const JIRA_PROJECT_KEY = /^[A-Z][A-Z0-9]{1,9}$/;

export function resolveFollowupProjectKey(
  issueKey: string,
  requested: unknown,
  allowCrossProject: unknown,
): string {
  const incidentProject = issueKey.split('-')[0] ?? '';
  if (!JIRA_PROJECT_KEY.test(incidentProject)) {
    throw new Error(`projectKey derived from ${issueKey} is not a Jira project key.`);
  }
  if (requested === undefined || (typeof requested === 'string' && requested.trim().length === 0)) {
    return incidentProject;
  }
  if (typeof requested !== 'string') {
    throw new TypeError('projectKey must be a string.');
  }
  const projectKey = requested.trim().toUpperCase();
  if (!JIRA_PROJECT_KEY.test(projectKey)) {
    throw new Error(
      'projectKey must be a Jira project key: 2-10 uppercase letters or digits, starting with a letter.',
    );
  }
  if (projectKey !== incidentProject && allowCrossProject !== true) {
    throw new Error(
      `projectKey ${projectKey} does not match incident project ${incidentProject}. Pass allowCrossProject: true to authorize another project.`,
    );
  }
  return projectKey;
}

export async function handleCreateFollowupTasks(
  input: { issueKey: unknown; projectKey?: unknown; allowCrossProject?: unknown },
  deps: RovoActionDeps = {},
) {
  const safeInput = assertSafePlainObject(input, 'createFollowupTasks input');
  const issueKey = assertValidIssueKey(safeInput.issueKey);
  const projectKey = resolveFollowupProjectKey(
    issueKey,
    safeInput.projectKey,
    safeInput.allowCrossProject,
  );

  const graph = await buildIncidentContextGraph(issueKey, {
    maxHops: 3,
    apiClient: deps.apiClient,
    referenceTimeIso: deps.referenceTimeIso,
  });

  if (graph.mode === 'live-jira-only') {
    return {
      issueKey,
      projectKey,
      graphMode: graph.mode,
      provenance: graph.provenance,
      tasks: [],
      createdTasks: [] as Array<{
        summary: string;
        key: string;
        url?: string;
        mode: 'live' | 'dry-run' | 'live-jira-only';
      }>,
      detail:
        'Jira issue fields only. No verified pull request or runbook graph, so no follow-up issues were created.',
    };
  }

  const tasks = deriveFollowupTasks(graph);
  const writeLive = graph.mode === 'live' && Boolean(deps.apiClient);

  const createdTasks: Array<{
    summary: string;
    key: string;
    url?: string;
    mode: 'live' | 'dry-run' | 'live-jira-only';
  }> = [];
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    if (writeLive && deps.apiClient) {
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
    graphMode: graph.mode,
    provenance: graph.provenance,
    tasks,
    createdTasks,
    detail:
      graph.mode === 'live'
        ? 'Follow-ups come from the verified incident fixture.'
        : 'Dry-run labels only. This graph is the seeded demo fixture, not a live verified write.',
  };
}
