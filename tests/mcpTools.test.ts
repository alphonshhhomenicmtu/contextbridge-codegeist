import { describe, expect, it } from 'vitest';
import { executeMcpTool, handleMcpJsonRpc, MCP_TOOL_DEFINITIONS } from '../src/mcp/tools';

describe('Atlassian Forge MCP Tools & JSON-RPC', () => {
  it('exposes 4 strictly typed MCP tool definitions', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(4);
    const names = MCP_TOOL_DEFINITIONS.map((t) => t.name);
    expect(names).toEqual([
      'list_incident_context',
      'trace_decision_lineage',
      'draft_postmortem_rca',
      'audit_stale_runbooks',
    ]);
  });

  it('executes list_incident_context and includes Teamwork Graph', async () => {
    const res = await executeMcpTool('list_incident_context', {
      issueKey: 'INC-402',
      includeTeamworkGraph: true,
    });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.issueKey).toBe('INC-402');
    expect(res.structuredContent.teamworkGraph).toBeDefined();
  });

  it('executes trace_decision_lineage with targetType filter', async () => {
    const res = await executeMcpTool('trace_decision_lineage', {
      issueKey: 'INC-402',
      targetType: 'postmortem',
    });
    expect(res.isError).toBeUndefined();
    const lineage = res.structuredContent.decisionLineage as Array<{ toId: string }>;
    expect(lineage.some((s) => s.toId === 'PM-291')).toBe(true);
  });

  it('rejects invalid MCP parameters with structured error', async () => {
    const missing = await executeMcpTool('audit_stale_runbooks', {});
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent.error).toBe('INVALID_PARAMS');

    const badEnum = await executeMcpTool('trace_decision_lineage', {
      issueKey: 'INC-402',
      targetType: 'unknown_type',
    });
    expect(badEnum.isError).toBe(true);
  });

  it('handles JSON-RPC 2.0 tools/list, tools/call, and unknown methods', async () => {
    const listResp = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect((listResp.result as { tools: unknown[] }).tools).toHaveLength(4);

    const callResp = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'draft_postmortem_rca', arguments: { issueKey: 'INC-402' } },
    });
    expect(callResp.error).toBeUndefined();
    expect((callResp.result as { content: Array<{ text: string }> }).content[0].text).toContain(
      'INC-402',
    );

    const badMethod = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 3, method: 'unknown/method' });
    expect(badMethod.error?.code).toBe(-32601);
  });
});
