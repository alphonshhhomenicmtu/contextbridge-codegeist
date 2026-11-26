import { describe, expect, it } from 'vitest';
import { getDemoFixture } from '../src/data/demoFixtures';
import { TeamworkGraphConnector } from '../src/graph/teamworkGraph';
import type { AtlassianApiClient } from '../src/types';

describe('TeamworkGraphConnector', () => {
  it('maps Jira, Confluence, Bitbucket PR, Compass, and User nodes to Teamwork Graph ARIs', async () => {
    const fixture = getDemoFixture('INC-402');
    const connector = new TeamworkGraphConnector();
    const payload = await connector.ingestAndQuery('INC-402', fixture.nodes, fixture.edges);

    expect(payload.mode).toBe('demo-fallback');
    expect(payload.objects.some((o) => o.type === 'jira:issue')).toBe(true);
    expect(payload.objects.some((o) => o.type === 'confluence:page')).toBe(true);
    expect(payload.objects.some((o) => o.type === 'bitbucket:pull-request')).toBe(true);
    expect(payload.objects.some((o) => o.type === 'compass:component')).toBe(true);
    expect(payload.crossProductDensity).toBeGreaterThan(50);
  });

  it('uses live Teamwork Graph API when provided and falls back on failure', async () => {
    const fixture = getDemoFixture('INC-389');
    const liveClient: AtlassianApiClient = {
      async getJiraIssue() {
        return null;
      },
      async createConfluencePage() {
        return { id: '1', url: '' };
      },
      async createJiraTask() {
        return { key: 'X-1', url: '' };
      },
      async queryTeamworkGraph(rootAri) {
        return {
          objects: [
            {
              ari: rootAri,
              type: 'jira:issue',
              displayName: 'Live TW Issue',
              updatedAt: '2026-11-26T00:00:00Z',
              attributes: {},
            },
          ],
          edges: [],
        };
      },
    };

    const liveConnector = new TeamworkGraphConnector(liveClient);
    const livePayload = await liveConnector.ingestAndQuery('INC-389', fixture.nodes, fixture.edges);
    expect(livePayload.mode).toBe('live');
    expect(livePayload.objects[0].displayName).toBe('Live TW Issue');

    const failingClient: AtlassianApiClient = {
      ...liveClient,
      async queryTeamworkGraph() {
        throw new Error('GraphQL timeout');
      },
    };
    const fallbackConnector = new TeamworkGraphConnector(failingClient);
    const fallbackPayload = await fallbackConnector.ingestAndQuery(
      'INC-389',
      fixture.nodes,
      fixture.edges,
    );
    expect(fallbackPayload.mode).toBe('demo-fallback');
    expect(fallbackPayload.edges.length).toBe(fixture.edges.length);
  });
});
