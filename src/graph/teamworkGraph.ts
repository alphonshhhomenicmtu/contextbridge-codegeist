import type {
  AtlassianApiClient,
  ContextEdge,
  ContextNode,
  TeamworkGraphEdge,
  TeamworkGraphObject,
  TeamworkGraphPayload,
} from '../types';

function mapNodeToAri(node: ContextNode): { ari: string; type: TeamworkGraphObject['type'] } {
  switch (node.type) {
    case 'incident':
      return { ari: `ari:cloud:jira::issue/${node.id}`, type: 'jira:issue' };
    case 'postmortem':
    case 'runbook':
      return { ari: `ari:cloud:confluence::page/${node.id}`, type: 'confluence:page' };
    case 'pull_request':
      return { ari: `ari:cloud:bitbucket::pull-request/${node.id}`, type: 'bitbucket:pull-request' };
    case 'owner':
      return { ari: `ari:cloud:identity::user/${node.id}`, type: 'atlassian:user' };
    case 'service':
      return { ari: `ari:cloud:compass::component/${node.id}`, type: 'compass:component' };
  }
}

function mapRelationToTeamworkVerb(relation: ContextEdge['relation']): string {
  switch (relation) {
    case 'CAUSED_BY':
      return 'issue-triggered-by-pr';
    case 'MITIGATED_BY':
      return 'issue-mitigated-by-change';
    case 'DOCUMENTED_IN':
      return 'component-documented-in-page';
    case 'OWNED_BY':
      return 'work-owned-by-user';
    case 'IMPACTS':
      return 'incident-impacts-component';
    case 'SUPERSEDES':
      return 'pr-supersedes-runbook';
    case 'REGRESSION_OF':
      return 'pr-regresses-postmortem';
  }
}

export class TeamworkGraphConnector {
  private readonly apiClient?: AtlassianApiClient;

  constructor(apiClient?: AtlassianApiClient) {
    this.apiClient = apiClient;
  }

  async ingestAndQuery(
    issueKey: string,
    nodes: ContextNode[],
    edges: ContextEdge[],
  ): Promise<TeamworkGraphPayload> {
    const rootAri = `ari:cloud:jira::issue/${issueKey.toUpperCase()}`;

    if (this.apiClient?.queryTeamworkGraph) {
      try {
        const liveResult = await this.apiClient.queryTeamworkGraph(rootAri);
        if (liveResult && liveResult.objects.length > 0) {
          return {
            rootAri,
            mode: 'live',
            objects: liveResult.objects,
            edges: liveResult.edges,
            crossProductDensity: this.computeCrossProductDensity(liveResult.objects, liveResult.edges),
          };
        }
      } catch {
        // Fall back to deterministic seeded Teamwork Graph mapping when live API is unavailable.
      }
    }

    const ariLookup = new Map<string, string>();
    const objects: TeamworkGraphObject[] = nodes.map((node) => {
      const mapped = mapNodeToAri(node);
      ariLookup.set(node.id, mapped.ari);
      return {
        ari: mapped.ari,
        type: mapped.type,
        displayName: `${node.label}: ${node.title}`,
        updatedAt: node.timestamp,
        attributes: {
          nodeId: node.id,
          nodeType: node.type,
        },
      };
    });

    const twEdges: TeamworkGraphEdge[] = edges
      .filter((edge) => ariLookup.has(edge.source) && ariLookup.has(edge.target))
      .map((edge) => ({
        fromAri: ariLookup.get(edge.source)!,
        toAri: ariLookup.get(edge.target)!,
        relationship: mapRelationToTeamworkVerb(edge.relation),
        confidence: edge.weight,
        discoveredVia: 'seeded-demo-graph',
      }));

    return {
      rootAri,
      mode: 'demo-fallback',
      objects,
      edges: twEdges,
      crossProductDensity: this.computeCrossProductDensity(objects, twEdges),
    };
  }

  computeCrossProductDensity(objects: TeamworkGraphObject[], edges: TeamworkGraphEdge[]): number {
    if (objects.length === 0) return 0;
    const distinctTypes = new Set(objects.map((o) => o.type)).size;
    const avgDegree = edges.length / objects.length;
    const rawScore = distinctTypes * 15 + avgDegree * 20;
    return Math.min(100, Math.round(rawScore));
  }
}
