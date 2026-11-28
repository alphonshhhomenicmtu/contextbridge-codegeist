import {
  buildLiveJiraOnlyFixture,
  getDemoFixture,
  hasVerifiedIncidentFixture,
} from '../data/demoFixtures';
import type {
  AtlassianApiClient,
  ContextEdge,
  ContextNode,
  DecisionLineageStep,
  IncidentContextGraph,
  StaleRunbookFinding,
} from '../types';

export interface BuildGraphOptions {
  maxHops?: number;
  driftThreshold?: number;
  apiClient?: AtlassianApiClient;
  referenceTimeIso?: string;
}

const DEFAULT_MAX_HOPS = 2;
const DEFAULT_DRIFT_THRESHOLD = 40;

function clampHops(maxHops?: number): number {
  if (typeof maxHops !== 'number' || Number.isNaN(maxHops)) {
    return DEFAULT_MAX_HOPS;
  }
  return Math.max(1, Math.min(4, Math.floor(maxHops)));
}

function traverseMultiHop(
  rootId: string,
  allNodes: ContextNode[],
  allEdges: ContextEdge[],
  maxHops: number,
): { nodes: ContextNode[]; edges: ContextEdge[]; depthByNode: Map<string, number> } {
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  const depthByNode = new Map<string, number>();
  const queue: string[] = [];

  if (nodeMap.has(rootId)) {
    depthByNode.set(rootId, 0);
    queue.push(rootId);
  }

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const currentDepth = depthByNode.get(currentId) ?? 0;
    if (currentDepth >= maxHops) continue;

    for (const edge of allEdges) {
      let neighbor: string | null = null;
      if (edge.source === currentId) neighbor = edge.target;
      else if (edge.target === currentId) neighbor = edge.source;

      if (neighbor && nodeMap.has(neighbor) && !depthByNode.has(neighbor)) {
        depthByNode.set(neighbor, currentDepth + 1);
        queue.push(neighbor);
      }
    }
  }

  // Include 2nd-order PR -> Runbook or PR -> Postmortem edges whose endpoints are in scope
  const includedNodes = allNodes.filter((n) => depthByNode.has(n.id));
  const includedIds = new Set(includedNodes.map((n) => n.id));
  const includedEdges = allEdges.filter(
    (e) => includedIds.has(e.source) && includedIds.has(e.target),
  );

  return { nodes: includedNodes, edges: includedEdges, depthByNode };
}

function computeSymptomSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a.map((s) => s.toLowerCase()));
  const setB = new Set(b.map((s) => s.toLowerCase()));
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : Math.round((intersection / union) * 100);
}

export function evaluateStaleRunbooks(
  nodes: ContextNode[],
  edges: ContextEdge[],
  driftThreshold: number,
  referenceTimeIso: string,
): StaleRunbookFinding[] {
  const refMs = Date.parse(referenceTimeIso);
  const runbooks = nodes.filter((n) => n.type === 'runbook');
  const prs = nodes.filter((n) => n.type === 'pull_request');

  return runbooks
    .map((rb) => {
      const lastVerified = String(rb.metadata.lastVerifiedAt ?? rb.timestamp);
      const verifiedMs = Date.parse(lastVerified);
      const ageDays = Number.isNaN(refMs) || Number.isNaN(verifiedMs)
        ? 0
        : Math.max(0, Math.floor((refMs - verifiedMs) / (1000 * 60 * 60 * 24)));

      const service = String(rb.metadata.service ?? 'unknown');
      const newerPrs = prs.filter((pr) => {
        const prService = String(pr.metadata.service ?? '');
        const prMs = Date.parse(pr.timestamp);
        const isNewer = !Number.isNaN(prMs) && !Number.isNaN(verifiedMs) && prMs > verifiedMs;
        const supersedesEdge = edges.some(
          (e) => e.source === pr.id && e.target === rb.id && e.relation === 'SUPERSEDES',
        );
        return (prService === service && isNewer) || supersedesEdge;
      });

      const reasons: string[] = [];
      if (ageDays > 60) {
        reasons.push(`Runbook has not been verified in ${ageDays} days.`);
      }
      if (newerPrs.length > 0) {
        reasons.push(
          `${newerPrs.length} newer PR(s) (${newerPrs.map((p) => p.label).join(', ')}) modified ${service} after last verification.`,
        );
      }
      if (rb.metadata.referencedConfig) {
        reasons.push(`References potentially obsolete config key: ${String(rb.metadata.referencedConfig)}.`);
      }

      const ageScore = Math.min(45, Math.round(ageDays * 0.4));
      const prDriftScore = Math.min(45, newerPrs.length * 22);
      const supersedeBonus = edges.some((e) => e.target === rb.id && e.relation === 'SUPERSEDES') ? 15 : 0;
      const driftScore = Math.min(100, ageScore + prDriftScore + supersedeBonus);

      return {
        runbookId: rb.id,
        title: rb.title,
        url: rb.url,
        service,
        lastVerifiedAt: lastVerified,
        driftScore,
        isStale: driftScore >= driftThreshold,
        newerPrIds: newerPrs.map((p) => p.id),
        driftReasons: reasons.length > 0 ? reasons : ['Runbook verified recently with no conflicting PRs.'],
        recommendedUpdate: String(rb.metadata.expectedFix ?? `Verify ${rb.label} against recent ${service} changes.`),
      };
    })
    .sort((a, b) => b.driftScore - a.driftScore);
}

function buildDecisionLineage(
  rootId: string,
  edges: ContextEdge[],
  depthByNode: Map<string, number>,
): DecisionLineageStep[] {
  const priorityOrder: Record<ContextEdge['relation'], number> = {
    CAUSED_BY: 1,
    REGRESSION_OF: 2,
    SUPERSEDES: 3,
    IMPACTS: 4,
    DOCUMENTED_IN: 5,
    MITIGATED_BY: 6,
    OWNED_BY: 7,
  };

  return [...edges]
    .sort((a, b) => {
      const depthDiff =
        (depthByNode.get(a.source) ?? 99) - (depthByNode.get(b.source) ?? 99);
      if (depthDiff !== 0) return depthDiff;
      return priorityOrder[a.relation] - priorityOrder[b.relation];
    })
    .map((edge) => ({
      hop: Math.max(depthByNode.get(edge.source) ?? 0, depthByNode.get(edge.target) ?? 0) || (edge.source === rootId ? 1 : 2),
      fromId: edge.source,
      relation: edge.relation,
      toId: edge.target,
      rationale: edge.evidence,
    }));
}

export async function buildIncidentContextGraph(
  issueKey: string,
  options: BuildGraphOptions = {},
): Promise<IncidentContextGraph> {
  const normalizedKey = issueKey.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]+-\d+$/.test(normalizedKey)) {
    throw new Error(`Invalid Jira issue key "${issueKey}". Expected format like INC-402.`);
  }

  const maxHops = clampHops(options.maxHops);
  const driftThreshold = options.driftThreshold ?? DEFAULT_DRIFT_THRESHOLD;
  const referenceTimeIso = options.referenceTimeIso ?? '2026-11-27T00:00:00Z';

  let liveIssue = null;
  let mode: IncidentContextGraph['mode'] = 'demo-fallback';
  let provenance: IncidentContextGraph['provenance'] = 'seeded-demo-fixture';
  const verifiedFixture = hasVerifiedIncidentFixture(normalizedKey);

  if (options.apiClient) {
    try {
      liveIssue = await options.apiClient.getJiraIssue(normalizedKey);
      if (liveIssue && verifiedFixture) {
        mode = 'live';
        provenance = 'verified-fixture';
      } else if (liveIssue) {
        mode = 'live-jira-only';
        provenance = 'jira-issue-fields-only';
      }
    } catch {
      mode = 'demo-fallback';
      provenance = 'seeded-demo-fixture';
    }
  }

  const fixture =
    mode === 'live-jira-only' && liveIssue
      ? buildLiveJiraOnlyFixture({ ...liveIssue, key: normalizedKey })
      : getDemoFixture(normalizedKey, liveIssue);
  const { nodes, edges, depthByNode } = traverseMultiHop(
    fixture.issue.key,
    fixture.nodes,
    fixture.edges,
    maxHops,
  );

  // Use full fixture PRs & runbooks for drift evaluation so runbooks aren't missed at hop=1
  const staleRunbooks = evaluateStaleRunbooks(
    nodes,
    edges,
    driftThreshold,
    referenceTimeIso,
  );

  const postmortems = nodes.filter((n) => n.type === 'postmortem');
  const recurringSimilarityScore = postmortems.reduce((maxSim, pm) => {
    const pmSymptoms = Array.isArray(pm.metadata.symptoms)
      ? pm.metadata.symptoms.map(String)
      : [];
    const sim = computeSymptomSimilarity(fixture.issue.symptoms, pmSymptoms);
    return Math.max(maxSim, sim);
  }, 0);

  const impactedServices = nodes.filter((n) => n.type === 'service');
  const severityBase =
    fixture.issue.severity === 'SEV-1' ? 45 : fixture.issue.severity === 'SEV-2' ? 28 : 15;
  const blastRadiusScore = Math.min(
    100,
    severityBase +
      impactedServices.length * 18 +
      (recurringSimilarityScore > 50 ? 12 : 0) +
      staleRunbooks.filter((r) => r.isStale).length * 8,
  );

  const maxRunbookDriftScore = staleRunbooks.reduce(
    (max, item) => Math.max(max, item.driftScore),
    0,
  );

  return {
    issueKey: fixture.issue.key,
    summary: fixture.issue.summary,
    severity: fixture.issue.severity,
    status: fixture.issue.status,
    mode,
    provenance,
    generatedAt: referenceTimeIso,
    maxHops,
    nodes,
    edges,
    timeline: fixture.timeline,
    staleRunbooks,
    decisionLineage: buildDecisionLineage(fixture.issue.key, edges, depthByNode),
    metrics: {
      blastRadiusScore,
      recurringSimilarityScore,
      maxRunbookDriftScore,
      staleRunbookCount: staleRunbooks.filter((r) => r.isStale).length,
      impactedServiceCount: impactedServices.length,
      totalNodes: nodes.length,
      totalEdges: edges.length,
    },
  };
}
