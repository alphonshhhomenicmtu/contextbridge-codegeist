import { describe, expect, it, vi } from 'vitest';
import { buildIncidentContextGraph } from '../src/graph/contextEngine';
import { handleCreateFollowupTasks } from '../src/rovo/actions';
import type { AtlassianApiClient } from '../src/types';

describe('P1-CB-1 live Jira read does not invent a PR graph', () => {
  const pay77Client: AtlassianApiClient = {
    async getJiraIssue(key) {
      return {
        key,
        summary: 'Judge confidential payroll incident',
        status: 'Open',
        severity: 'SEV-2',
        service: 'payroll-api',
        symptoms: ['timeout'],
        assignee: 'Restricted Owner',
        createdAt: '2026-11-20T12:00:00.000Z',
      };
    },
    async createConfluencePage() {
      return { id: '1', url: 'https://example/wiki' };
    },
    async createJiraTask() {
      return { key: 'SEC-9', url: 'https://example/browse/SEC-9' };
    },
  };

  it('returns live-jira-only for PAY-77 with empty unverified edges', async () => {
    const graph = await buildIncidentContextGraph('PAY-77', {
      apiClient: pay77Client,
      referenceTimeIso: '2026-11-27T00:00:00Z',
    });

    expect(graph.mode).toBe('live-jira-only');
    expect(graph.provenance).toBe('jira-issue-fields-only');
    expect(graph.summary).toBe('Judge confidential payroll incident');
    expect(graph.edges).toEqual([]);
    expect(graph.staleRunbooks).toEqual([]);
    expect(graph.nodes.map((node) => node.type)).toEqual(['incident']);
    expect(graph.nodes.some((node) => node.type === 'pull_request' || node.type === 'runbook')).toBe(
      false,
    );
    expect(JSON.stringify(graph)).not.toContain('PR-77');
    expect(JSON.stringify(graph)).not.toContain('CAUSED_BY');
    expect(JSON.stringify(graph)).not.toContain('customerImpactPct');
    expect(JSON.stringify(graph)).not.toContain('4.5');
    expect(graph.timeline[0]?.summary).toMatch(/No verified pull request or runbook graph/);
  });

  it('does not write follow-ups for PAY-77 and rejects a different projectKey', async () => {
    const createJiraTask = vi.fn(pay77Client.createJiraTask);
    const client: AtlassianApiClient = { ...pay77Client, createJiraTask };

    await expect(
      handleCreateFollowupTasks(
        { issueKey: 'PAY-77', projectKey: 'SEC' },
        { apiClient: client, referenceTimeIso: '2026-11-27T00:00:00Z' },
      ),
    ).rejects.toThrow(/projectKey SEC does not match incident project PAY/);

    const sameProject = await handleCreateFollowupTasks(
      { issueKey: 'PAY-77', projectKey: 'PAY' },
      { apiClient: client, referenceTimeIso: '2026-11-27T00:00:00Z' },
    );
    expect(sameProject.graphMode).toBe('live-jira-only');
    expect(sameProject.createdTasks).toEqual([]);
    expect(sameProject.tasks).toEqual([]);
    expect(createJiraTask).not.toHaveBeenCalled();

    const authorizedOtherProject = await handleCreateFollowupTasks(
      { issueKey: 'PAY-77', projectKey: 'SEC', allowCrossProject: true },
      { apiClient: client, referenceTimeIso: '2026-11-27T00:00:00Z' },
    );
    expect(authorizedOtherProject.projectKey).toBe('SEC');
    expect(authorizedOtherProject.graphMode).toBe('live-jira-only');
    expect(authorizedOtherProject.createdTasks).toEqual([]);
    expect(createJiraTask).not.toHaveBeenCalled();
  });
});
