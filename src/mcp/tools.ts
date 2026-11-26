import { buildIncidentContextGraph } from '../graph/contextEngine';
import {
  assertValidIssueKey,
  handleDetectStaleRunbooks,
  handleDraftConfluenceRca,
  handleGetIncidentContextGraph,
  type RovoActionDeps,
} from '../rovo/actions';
import type {
  McpJsonRpcRequest,
  McpJsonRpcResponse,
  McpToolDefinition,
  McpToolResult,
} from '../types';

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: 'list_incident_context',
    title: 'List Incident Context',
    description:
      'Returns the multi-hop incident context graph, blast-radius score, and Teamwork Graph edges for a Jira incident.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: {
          type: 'string',
          description: 'Jira incident key (e.g., INC-402).',
        },
        includeTeamworkGraph: {
          type: 'boolean',
          description: 'Include Teamwork Graph cross-product lineage edges.',
        },
      },
      required: ['issueKey'],
      additionalProperties: false,
    },
  },
  {
    name: 'trace_decision_lineage',
    title: 'Trace Decision Lineage',
    description:
      'Traces causal and architectural decision lineage across Jira issues, Confluence ADRs/postmortems, and pull requests.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: {
          type: 'string',
          description: 'Starting Jira issue key.',
        },
        targetType: {
          type: 'string',
          description: 'Optional node type filter.',
          enum: ['postmortem', 'pull_request', 'runbook', 'owner', 'service'],
        },
      },
      required: ['issueKey'],
      additionalProperties: false,
    },
  },
  {
    name: 'draft_postmortem_rca',
    title: 'Draft Postmortem RCA',
    description:
      'Produces a structured blameless RCA document (Markdown + ADF) and prioritized remediation tasks.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: {
          type: 'string',
          description: 'Jira incident key.',
        },
        spaceKey: {
          type: 'string',
          description: 'Confluence space key for the RCA draft.',
        },
      },
      required: ['issueKey'],
      additionalProperties: false,
    },
  },
  {
    name: 'audit_stale_runbooks',
    title: 'Audit Stale Runbooks',
    description:
      'Evaluates Confluence runbooks for drift against recent PRs and returns ranked remediation recommendations.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: {
          type: 'string',
          description: 'Jira incident key.',
        },
        driftThreshold: {
          type: 'number',
          description: 'Minimum drift score (0-100) to flag as stale.',
        },
      },
      required: ['issueKey'],
      additionalProperties: false,
    },
  },
];

export function validateMcpToolArgs(
  tool: McpToolDefinition,
  args: Record<string, unknown>,
): string | null {
  for (const req of tool.inputSchema.required) {
    if (args[req] === undefined || args[req] === null || args[req] === '') {
      return `Missing required parameter: ${req}`;
    }
  }

  for (const [key, value] of Object.entries(args)) {
    const prop = tool.inputSchema.properties[key];
    if (!prop) {
      if (tool.inputSchema.additionalProperties === false) {
        return `Unexpected parameter: ${key}`;
      }
      continue;
    }
    if (value === undefined) continue;

    if (prop.type === 'string' && typeof value !== 'string') {
      return `Parameter "${key}" must be a string.`;
    }
    if (prop.type === 'boolean' && typeof value !== 'boolean') {
      return `Parameter "${key}" must be a boolean.`;
    }
    if ((prop.type === 'number' || prop.type === 'integer') && typeof value !== 'number') {
      return `Parameter "${key}" must be a number.`;
    }
    if (prop.enum && typeof value === 'string' && !prop.enum.includes(value)) {
      return `Parameter "${key}" must be one of: ${prop.enum.join(', ')}.`;
    }
  }

  return null;
}

export async function executeMcpTool(
  toolName: string,
  rawArgs: Record<string, unknown> = {},
  deps: RovoActionDeps = {},
): Promise<McpToolResult> {
  const tool = MCP_TOOL_DEFINITIONS.find((t) => t.name === toolName);
  if (!tool) {
    return {
      isError: true,
      content: [{ type: 'text', text: `Unknown MCP tool: ${toolName}` }],
      structuredContent: { error: 'TOOL_NOT_FOUND', toolName },
    };
  }

  const validationError = validateMcpToolArgs(tool, rawArgs);
  if (validationError) {
    return {
      isError: true,
      content: [{ type: 'text', text: validationError }],
      structuredContent: { error: 'INVALID_PARAMS', message: validationError },
    };
  }

  try {
    const issueKey = assertValidIssueKey(rawArgs.issueKey);

    switch (tool.name) {
      case 'list_incident_context': {
        const includeTw = rawArgs.includeTeamworkGraph !== false;
        const { graph, teamworkGraph } = await handleGetIncidentContextGraph(
          { issueKey, maxHops: 3 },
          deps,
        );
        const payload = {
          issueKey: graph.issueKey,
          summary: graph.summary,
          severity: graph.severity,
          metrics: graph.metrics,
          nodes: graph.nodes,
          edges: graph.edges,
          ...(includeTw ? { teamworkGraph } : {}),
        };
        return {
          content: [
            {
              type: 'text',
              text: `${graph.issueKey} (${graph.severity}): ${graph.metrics.totalNodes} nodes, ${graph.metrics.totalEdges} edges, blast radius ${graph.metrics.blastRadiusScore}/100, ${graph.metrics.staleRunbookCount} stale runbook(s).`,
            },
          ],
          structuredContent: payload,
        };
      }

      case 'trace_decision_lineage': {
        const graph = await buildIncidentContextGraph(issueKey, {
          maxHops: 3,
          apiClient: deps.apiClient,
          referenceTimeIso: deps.referenceTimeIso,
        });
        const targetType = typeof rawArgs.targetType === 'string' ? rawArgs.targetType : undefined;
        const matchingNodeIds = targetType
          ? new Set(graph.nodes.filter((n) => n.type === targetType).map((n) => n.id))
          : null;

        const lineage = matchingNodeIds
          ? graph.decisionLineage.filter(
              (step) => matchingNodeIds.has(step.fromId) || matchingNodeIds.has(step.toId),
            )
          : graph.decisionLineage;

        return {
          content: [
            {
              type: 'text',
              text: `Traced ${lineage.length} decision lineage step(s) for ${graph.issueKey}.`,
            },
          ],
          structuredContent: {
            issueKey: graph.issueKey,
            targetType: targetType ?? 'all',
            decisionLineage: lineage,
          },
        };
      }

      case 'draft_postmortem_rca': {
        const draft = await handleDraftConfluenceRca(
          { issueKey, spaceKey: rawArgs.spaceKey, publishDraft: false },
          deps,
        );
        return {
          content: [{ type: 'text', text: draft.markdown }],
          structuredContent: draft as unknown as Record<string, unknown>,
        };
      }

      case 'audit_stale_runbooks': {
        const audit = await handleDetectStaleRunbooks(
          { issueKey, driftThreshold: rawArgs.driftThreshold },
          deps,
        );
        return {
          content: [
            {
              type: 'text',
              text: `Audited ${audit.findings.length} runbook(s) for ${audit.issueKey}; ${audit.findings.filter((f) => f.isStale).length} flagged stale (threshold ${audit.driftThreshold}).`,
            },
          ],
          structuredContent: audit as unknown as Record<string, unknown>,
        };
      }

      default:
        return {
          isError: true,
          content: [{ type: 'text', text: `Unhandled MCP tool: ${toolName}` }],
          structuredContent: { error: 'UNHANDLED_TOOL' },
        };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      content: [{ type: 'text', text: message }],
      structuredContent: { error: 'EXECUTION_ERROR', message },
    };
  }
}

export async function handleMcpJsonRpc(
  request: McpJsonRpcRequest,
  deps: RovoActionDeps = {},
): Promise<McpJsonRpcResponse> {
  if (request.jsonrpc !== '2.0') {
    return {
      jsonrpc: '2.0',
      id: request.id ?? null,
      error: { code: -32600, message: 'Invalid Request: jsonrpc must be "2.0".' },
    };
  }

  if (request.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id: request.id,
      result: { tools: MCP_TOOL_DEFINITIONS },
    };
  }

  if (request.method === 'tools/call') {
    const params = request.params ?? {};
    const name = typeof params.name === 'string' ? params.name : '';
    const args =
      params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};

    if (!name) {
      return {
        jsonrpc: '2.0',
        id: request.id,
        error: { code: -32602, message: 'Invalid params: tool name is required.' },
      };
    }

    const result = await executeMcpTool(name, args, deps);
    return {
      jsonrpc: '2.0',
      id: request.id,
      result,
    };
  }

  return {
    jsonrpc: '2.0',
    id: request.id,
    error: { code: -32601, message: `Method not found: ${request.method}` },
  };
}
