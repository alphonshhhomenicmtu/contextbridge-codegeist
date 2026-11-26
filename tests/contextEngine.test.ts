import { describe, expect, it } from 'vitest';
import { buildIncidentContextGraph } from '../src/graph/contextEngine';
import type { AtlassianApiClient } from '../src/types';

describe('ContextEngine multi-hop graph & drift detection', () => {
  it('builds a multi-hop context graph for INC-402 with blast radius and lineage', async () => {
    const graph = await buildIncidentContextGraph('INC-402', { maxHops: 3 });

    expect(graph.issueKey).toBe('INC-402');
    expect(graph.mode).toBe('demo-fallback');
    expect(graph.nodes.length).toBeGreaterThanOrEqual(8);
    expect(graph.edges.length).toBeGreaterThanOrEqual(7);
    expect(graph.metrics.blastRadiusScore).toBeGreaterThanOrEqual(70);
    expect(graph.metrics.recurringSimilarityScore).toBeGreaterThanOrEqual(60);
    expect(graph.decisionLineage[0].fromId).toBe('INC-402');
  });

  it('flags RB-104 as stale due to age and newer Redis Cluster PR #1790', async () => {
    const graph = await buildIncidentContextGraph('INC-402', {
      maxHops: 3,
      driftThreshold: 40,
      referenceTimeIso: '2026-11-27T00:00:00Z',
    });

    const rb104 = graph.staleRunbooks.find((r) => r.runbookId === 'RB-104');
    const rb118 = graph.staleRunbooks.find((r) => r.runbookId === 'RB-118');

    expect(rb104).toBeDefined();
    expect(rb104?.isStale).toBe(true);
    expect(rb104?.driftScore).toBeGreaterThanOrEqual(70);
    expect(rb118?.isStale).toBe(false);
  });

  it('respects maxHops=1 boundary by excluding deeper 2-hop nodes', async () => {
    const hop1 = await buildIncidentContextGraph('INC-402', { maxHops: 1 });
    const hop3 = await buildIncidentContextGraph('INC-402', { maxHops: 3 });

    expect(hop1.nodes.length).toBeLessThan(hop3.nodes.length);
    expect(hop1.nodes.some((n) => n.id === 'RB-104')).toBe(false);
  });

  it('uses live AtlassianApiClient when available and falls back gracefully on error', async () => {
    const liveClient: AtlassianApiClient = {
      async getJiraIssue(key) {
        return {
          key,
          summary: 'Live Jira Incident Summary',
          status: 'In Progress',
          severity: 'SEV-1',
          service: 'checkout-api',
          symptoms: ['503', 'redis'],
          assignee: 'Live Commander',
          createdAt: '2026-11-26T10:00:00Z',
        };
      },
      async createConfluencePage() {
        return { id: '999', url: 'https://example.atlassian.net/wiki/pages/999' };
      },
      async createJiraTask() {
        return { key: 'INC-500', url: 'https://example.atlassian.net/browse/INC-500' };
      },
    };

    const liveGraph = await buildIncidentContextGraph('INC-402', { apiClient: liveClient });
    expect(liveGraph.mode).toBe('live');
    expect(liveGraph.summary).toBe('Live Jira Incident Summary');

    const failingClient: AtlassianApiClient = {
      ...liveClient,
      async getJiraIssue() {
        throw new Error('Simulated 503');
      },
    };
    const fallbackGraph = await buildIncidentContextGraph('INC-402', { apiClient: failingClient });
    expect(fallbackGraph.mode).toBe('demo-fallback');
  });

  it('rejects malformed Jira issue keys', async () => {
    await expect(buildIncidentContextGraph('not_a_key')).rejects.toThrow(/Invalid Jira issue key/);
  });
});
