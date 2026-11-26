import { buildIncidentContextGraph } from '../graph/contextEngine';
import {
  assertSafePlainObject,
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

export const MCP_PROTOCOL_VERSION = '2025-03-26';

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
  rawArgs: unknown,
): string | null {
  let args: Record<string, unknown>;
  try {
    args = assertSafePlainObject(rawArgs, `arguments for "${tool.name}"`);
  } catch (err) {
    return err instanceof Error ? err.message : 'Tool arguments must be a safe JSON object.';
  }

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
    if (prop.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return `Parameter "${key}" must be a finite number.`;
      }
      if (key === 'driftThreshold' && (value < 0 || value > 100)) {
        return `Parameter "${key}" must be between 0 and 100.`;
      }
    }
    if (prop.type === 'integer') {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        return `Parameter "${key}" must be an integer.`;
      }
    }
    if (prop.enum && typeof value === 'string' && !prop.enum.includes(value)) {
      return `Parameter "${key}" must be one of: ${prop.enum.join(', ')}.`;
    }
  }

  return null;
}

export async function executeMcpTool(
  toolName: string,
  rawArgs: unknown = {},
  deps: RovoActionDeps = {},
): Promise<McpToolResult> {
  if (typeof toolName !== 'string' || toolName.trim().length === 0 || toolName.length > 128) {
    return {
      isError: true,
      content: [{ type: 'text', text: 'Tool name must be a non-empty string.' }],
      structuredContent: { error: 'INVALID_PARAMS', message: 'Tool name must be a non-empty string.' },
    };
  }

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

  const args = rawArgs as Record<string, unknown>;

  try {
    const issueKey = assertValidIssueKey(args.issueKey);

    switch (tool.name) {
      case 'list_incident_context': {
        const includeTw = args.includeTeamworkGraph !== false;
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
        const targetType = typeof args.targetType === 'string' ? args.targetType : undefined;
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
          { issueKey, spaceKey: args.spaceKey, publishDraft: false },
          deps,
        );
        return {
          content: [{ type: 'text', text: draft.markdown }],
          structuredContent: draft as unknown as Record<string, unknown>,
        };
      }

      case 'audit_stale_runbooks': {
        const audit = await handleDetectStaleRunbooks(
          { issueKey, driftThreshold: args.driftThreshold },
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
          structuredContent: { error: 'TOOL_NOT_FOUND', toolName },
        };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isInputErr =
      err instanceof TypeError ||
      err instanceof RangeError ||
      /issueKey|spaceKey|driftThreshold|Forbidden property|maximum/i.test(message);
    return {
      isError: true,
      content: [{ type: 'text', text: message }],
      structuredContent: { error: isInputErr ? 'INVALID_PARAMS' : 'EXECUTION_ERROR', message },
    };
  }
}

function extractValidRpcId(rawId: unknown): { valid: boolean; id: string | number | null } {
  if (rawId === undefined || rawId === null) {
    return { valid: true, id: null };
  }
  if (typeof rawId === 'string') {
    return rawId.length <= 256 ? { valid: true, id: rawId } : { valid: false, id: null };
  }
  if (typeof rawId === 'number' && Number.isFinite(rawId)) {
    return { valid: true, id: rawId };
  }
  return { valid: false, id: null };
}

export async function handleMcpJsonRpc(
  request: McpJsonRpcRequest | unknown,
  deps: RovoActionDeps = {},
): Promise<McpJsonRpcResponse> {
  let id: string | number | null = null;
  try {
    let envelope: Record<string, unknown>;
    try {
      envelope = assertSafePlainObject(request, 'JSON-RPC request');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON-RPC request object.';
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: `Invalid Request: ${msg}` },
      };
    }

    const parsedId = extractValidRpcId(envelope.id);
    if (!parsedId.valid) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request: id must be a string, finite number, or null.' },
      };
    }
    id = parsedId.id;

    if (envelope.jsonrpc !== '2.0') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid Request: jsonrpc must be "2.0".' },
      };
    }

    if (
      typeof envelope.method !== 'string' ||
      envelope.method.trim().length === 0 ||
      envelope.method.length > 128
    ) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid Request: method must be a non-empty string.' },
      };
    }

    const method = envelope.method;

    if (method === 'initialize') {
      if (envelope.params !== undefined) {
        try {
          assertSafePlainObject(envelope.params, 'initialize params');
        } catch (err) {
          return {
            jsonrpc: '2.0',
            id,
            error: {
              code: -32602,
              message: `Invalid params: ${err instanceof Error ? err.message : 'params must be an object.'}`,
            },
          };
        }
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: 'contextbridge-mcp-server',
            version: '1.0.0',
          },
        },
      };
    }

    if (method === 'notifications/initialized') {
      return {
        jsonrpc: '2.0',
        id,
        result: { acknowledged: true },
      };
    }

    if (method === 'ping') {
      return {
        jsonrpc: '2.0',
        id,
        result: {},
      };
    }

    if (method === 'tools/list') {
      if (envelope.params !== undefined) {
        try {
          assertSafePlainObject(envelope.params, 'tools/list params');
        } catch (err) {
          return {
            jsonrpc: '2.0',
            id,
            error: {
              code: -32602,
              message: `Invalid params: ${err instanceof Error ? err.message : 'params must be an object.'}`,
            },
          };
        }
      }
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOL_DEFINITIONS },
      };
    }

    if (method === 'tools/call') {
      let params: Record<string, unknown>;
      try {
        params = assertSafePlainObject(envelope.params, 'tools/call params');
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32602,
            message: `Invalid params: ${err instanceof Error ? err.message : 'params must be a plain object.'}`,
          },
        };
      }

      const name = typeof params.name === 'string' ? params.name.trim() : '';
      if (!name) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: tool name is required.' },
        };
      }

      const rawArguments = params.arguments === undefined ? {} : params.arguments;
      let safeArgs: Record<string, unknown>;
      try {
        safeArgs = assertSafePlainObject(rawArguments, 'tools/call arguments');
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32602,
            message: `Invalid params: ${err instanceof Error ? err.message : 'arguments must be a plain object.'}`,
          },
        };
      }

      const result = await executeMcpTool(name, safeArgs, deps);
      if (result.isError) {
        const errCode = result.structuredContent.error;
        const message = result.content[0]?.text ?? 'MCP tool execution failed.';
        if (errCode === 'TOOL_NOT_FOUND') {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message, data: result.structuredContent },
          };
        }
        if (errCode === 'INVALID_PARAMS') {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Invalid params: ${message}`, data: result.structuredContent },
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32603, message, data: result.structuredContent },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        result,
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32603,
        message: err instanceof Error ? err.message : 'Internal JSON-RPC error.',
      },
    };
  }
}
