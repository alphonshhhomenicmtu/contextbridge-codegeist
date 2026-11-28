import { describe, expect, it } from 'vitest';
import {
  handleCreateFollowupTasks,
  handleDetectStaleRunbooks,
  handleDraftConfluenceRca,
  handleGetIncidentContextGraph,
} from '../src/rovo/actions';
import type { AtlassianApiClient } from '../src/types';

describe('Rovo Agent Action Handlers', () => {
  it('getIncidentContextGraph returns graph and Teamwork Graph payload', async () => {
    const res = await handleGetIncidentContextGraph({ issueKey: 'inc-402', maxHops: 2 });
    expect(res.graph.issueKey).toBe('INC-402');
    expect(res.teamworkGraph.rootAri).toBe('ari:cloud:jira::issue/INC-402');
    expect(res.teamworkGraph.objects.length).toBe(res.graph.nodes.length);
  });

  it('draftConfluenceRca generates Markdown and valid ADF v1 document in dry-run mode', async () => {
    const draft = await handleDraftConfluenceRca({
      issueKey: 'INC-402',
      spaceKey: 'sre',
      publishDraft: false,
    });

    expect(draft.spaceKey).toBe('SRE');
    expect(draft.published).toBe(false);
    expect(draft.markdown).toContain('# Postmortem RCA: INC-402');
    expect(draft.adf.version).toBe(1);
    expect(draft.adf.type).toBe('doc');
    expect(draft.followupTasks.length).toBeGreaterThanOrEqual(2);
  });

  it('draftConfluenceRca publishes to Confluence when publishDraft=true and apiClient is provided', async () => {
    const mockClient: AtlassianApiClient = {
      async getJiraIssue() {
        return null;
      },
      async createConfluencePage(spaceKey, title) {
        return {
          id: '4242',
          url: `https://example.atlassian.net/wiki/spaces/${spaceKey}/pages/4242?title=${encodeURIComponent(title)}`,
        };
      },
      async createJiraTask() {
        return { key: 'SRE-10', url: 'https://example.atlassian.net/browse/SRE-10' };
      },
    };

    const draft = await handleDraftConfluenceRca(
      { issueKey: 'INC-402', spaceKey: 'SRE', publishDraft: true },
      { apiClient: mockClient },
    );
    expect(draft.published).toBe(true);
    expect(draft.pageId).toBe('4242');
  });

  it('detectStaleRunbooks filters by custom driftThreshold', async () => {
    const highThreshold = await handleDetectStaleRunbooks({
      issueKey: 'INC-389',
      driftThreshold: 95,
    });
    expect(highThreshold.findings.every((f) => !f.isStale)).toBe(true);
  });

  it('createFollowupTasks returns dry-run tasks when no apiClient is present', async () => {
    const res = await handleCreateFollowupTasks({
      issueKey: 'INC-389',
      projectKey: 'OPS',
      allowCrossProject: true,
    });
    expect(res.projectKey).toBe('OPS');
    expect(res.createdTasks.length).toBeGreaterThanOrEqual(1);
    expect(res.createdTasks[0].mode).toBe('dry-run');
    expect(res.createdTasks[0].key).toMatch(/^OPS-NEW-/);
  });
});
