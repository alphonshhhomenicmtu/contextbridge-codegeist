import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';
import { listDemoIssueKeys } from '../data/demoFixtures';
import { executeMcpTool, handleMcpJsonRpc, MCP_TOOL_DEFINITIONS } from '../mcp/tools';
import {
  handleCreateFollowupTasks,
  handleDetectStaleRunbooks,
  handleDraftConfluenceRca,
  handleGetIncidentContextGraph,
} from '../rovo/actions';
import { confluenceDraftBody, isNumericSpaceId, resolveConfluenceSpaceId } from '../confluence/spaceId';
import type { AdfDocument, AtlassianApiClient, FollowupTask, JiraIssueRecord } from '../types';

export function createForgeApiClient(): AtlassianApiClient {
  return {
    async getJiraIssue(issueKey: string): Promise<JiraIssueRecord | null> {
      const response = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`);
      if (!response.ok) return null;
      const data = (await response.json()) as {
        key: string;
        fields?: {
          summary?: string;
          status?: { name?: string };
          priority?: { name?: string };
          assignee?: { displayName?: string };
          created?: string;
          labels?: string[];
        };
      };
      const priorityName = data.fields?.priority?.name ?? 'High';
      const severity =
        priorityName === 'Highest' ? 'SEV-1' : priorityName === 'High' ? 'SEV-2' : 'SEV-3';

      return {
        key: data.key,
        summary: data.fields?.summary ?? `Incident ${data.key}`,
        status: data.fields?.status?.name ?? 'Open',
        severity,
        service: data.fields?.labels?.[0] ?? 'platform-service',
        symptoms: data.fields?.labels ?? ['incident'],
        assignee: data.fields?.assignee?.displayName ?? 'On-Call SRE',
        createdAt: data.fields?.created ?? new Date().toISOString(),
      };
    },

    async createConfluencePage(spaceKey: string, title: string, adf: AdfDocument) {
      const wanted = spaceKey.trim();
      let spaceId = wanted;
      if (!isNumericSpaceId(wanted)) {
        const lookup = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?keys=${wanted}`);
        if (!lookup.ok) {
          throw new Error(`Confluence space lookup failed for "${wanted}" (${lookup.status}).`);
        }
        const listed = (await lookup.json()) as { results?: { id?: string; key?: string }[] };
        spaceId = resolveConfluenceSpaceId(wanted, listed.results ?? []);
      }
      const response = await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(confluenceDraftBody(spaceId, title, adf)),
      });
      if (!response.ok) {
        throw new Error(`Confluence page creation failed (${response.status})`);
      }
      const created = (await response.json()) as { id: string; _links?: { webui?: string } };
      return {
        id: created.id,
        url: created._links?.webui ?? '',
      };
    },

    async createJiraTask(projectKey: string, task: FollowupTask) {
      const response = await api.asApp().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            project: { key: projectKey },
            summary: task.summary,
            issuetype: { name: 'Task' },
            labels: task.labels,
          },
        }),
      });
      if (!response.ok) {
        throw new Error(`Jira task creation failed (${response.status})`);
      }
      const created = (await response.json()) as { key: string; self?: string };
      return {
        key: created.key,
        url: created.self ?? '',
      };
    },
  };
}

const resolver = new Resolver();
const forgeApiClient = createForgeApiClient();

resolver.define('getContextGraph', async (req) => {
  const payload = (req.payload ?? {}) as { issueKey?: string; maxHops?: number };
  const contextIssueKey =
    (req.context as { extension?: { issue?: { key?: string } } })?.extension?.issue?.key ?? 'INC-402';
  const issueKey = payload.issueKey ?? contextIssueKey;
  return handleGetIncidentContextGraph(
    { issueKey, maxHops: payload.maxHops ?? 2 },
    { apiClient: forgeApiClient },
  );
});

resolver.define('draftRca', async (req) => {
  const payload = (req.payload ?? {}) as {
    issueKey?: string;
    spaceKey?: string;
    publishDraft?: boolean;
  };
  return handleDraftConfluenceRca(
    {
      issueKey: payload.issueKey ?? 'INC-402',
      spaceKey: payload.spaceKey ?? 'SRE',
      publishDraft: Boolean(payload.publishDraft),
    },
    { apiClient: forgeApiClient },
  );
});

resolver.define('detectStaleRunbooks', async (req) => {
  const payload = (req.payload ?? {}) as { issueKey?: string; driftThreshold?: number };
  return handleDetectStaleRunbooks(
    {
      issueKey: payload.issueKey ?? 'INC-402',
      driftThreshold: payload.driftThreshold ?? 40,
    },
    { apiClient: forgeApiClient },
  );
});

resolver.define('listDemoIssues', async () => {
  return {
    issueKeys: listDemoIssueKeys(),
    mcpTools: MCP_TOOL_DEFINITIONS,
  };
});

export const handler = resolver.getDefinitions();

// Rovo Agent Action Handlers
export async function rovoGetContextGraph(payload?: Record<string, unknown>) {
  const safe = payload ?? {};
  return handleGetIncidentContextGraph(
    { issueKey: safe.issueKey, maxHops: safe.maxHops },
    { apiClient: forgeApiClient },
  );
}

export async function rovoDraftRca(payload?: Record<string, unknown>) {
  const safe = payload ?? {};
  return handleDraftConfluenceRca(
    {
      issueKey: safe.issueKey,
      spaceKey: safe.spaceKey,
      publishDraft: safe.publishDraft,
    },
    { apiClient: forgeApiClient },
  );
}

export async function rovoDetectStaleRunbooks(payload?: Record<string, unknown>) {
  const safe = payload ?? {};
  return handleDetectStaleRunbooks(
    { issueKey: safe.issueKey, driftThreshold: safe.driftThreshold },
    { apiClient: forgeApiClient },
  );
}

export async function rovoCreateFollowups(payload?: Record<string, unknown>) {
  const safe = payload ?? {};
  return handleCreateFollowupTasks(
    {
      issueKey: safe.issueKey,
      projectKey: safe.projectKey,
      allowCrossProject: safe.allowCrossProject,
    },
    { apiClient: forgeApiClient },
  );
}

// Atlassian Forge MCP Tool Handlers
export async function mcpListIncidentContext(payload?: Record<string, unknown>) {
  return executeMcpTool('list_incident_context', payload ?? {}, { apiClient: forgeApiClient });
}

export async function mcpTraceDecisionLineage(payload?: Record<string, unknown>) {
  return executeMcpTool('trace_decision_lineage', payload ?? {}, { apiClient: forgeApiClient });
}

export async function mcpDraftPostmortemRca(payload?: Record<string, unknown>) {
  return executeMcpTool('draft_postmortem_rca', payload ?? {}, { apiClient: forgeApiClient });
}

export async function mcpAuditStaleRunbooks(payload?: Record<string, unknown>) {
  return executeMcpTool('audit_stale_runbooks', payload ?? {}, { apiClient: forgeApiClient });
}

export async function mcpJsonRpcHandler(request: unknown) {
  return handleMcpJsonRpc(request, { apiClient: forgeApiClient });
}
