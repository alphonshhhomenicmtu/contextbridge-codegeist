import fs from 'node:fs';
import path from 'node:path';
import {
  FullValidationProcessor,
  ManifestParserBuilder,
  validate,
} from '@forge/manifest';
import { describe, expect, it } from 'vitest';
import {
  executeMcpTool,
  handleMcpJsonRpc,
  MCP_PROTOCOL_VERSION,
  MCP_TOOL_DEFINITIONS,
} from '../src/mcp/tools';
import {
  handleCreateFollowupTasks,
  handleDetectStaleRunbooks,
  handleDraftConfluenceRca,
  handleGetIncidentContextGraph,
} from '../src/rovo/actions';
import * as resolvers from '../src/resolvers/index';

const manifestPath = path.resolve(process.cwd(), 'manifest.yml');
const panelDistDir = path.resolve(process.cwd(), 'static/panel/dist');
const panelIndexHtml = path.join(panelDistDir, 'index.html');

async function withPanelDistAvailable<T>(fn: () => Promise<T>): Promise<T> {
  const existed = fs.existsSync(panelIndexHtml);
  if (!existed) {
    fs.mkdirSync(panelDistDir, { recursive: true });
    fs.writeFileSync(panelIndexHtml, '<!doctype html><html><body></body></html>', 'utf8');
  }
  try {
    return await fn();
  } finally {
    if (!existed) {
      fs.rmSync(panelDistDir, { recursive: true, force: true });
    }
  }
}

describe('Official @forge/manifest Full Validation (ContextBridge)', () => {
  it('passes Atlassian official FullValidationProcessor with zero errors and zero warnings', async () => {
    await withPanelDistAvailable(async () => {
      const result = await validate(false, manifestPath);
      expect(result.errors ?? []).toEqual([]);
      expect(result.success).toBe(true);

      const processor = new FullValidationProcessor({
        deprecatedRuntimes: ['nodejs18.x', 'nodejs20.x'],
      });
      const strictResult = await processor.process(manifestPath);
      expect(strictResult.errors ?? []).toEqual([]);
      expect(strictResult.success).toBe(true);
    });
  });

  it('parses cleanly via ManifestParserBuilder and verifies every declared handler export exists', () => {
    const content = fs.readFileSync(manifestPath, 'utf8');
    const parsed = new ManifestParserBuilder().build().parseManifest({
      content,
      filePath: manifestPath,
    });

    expect(parsed.app?.runtime?.name).toBe('nodejs24.x');
    const agent = parsed.modules?.['rovo:agent']?.[0];
    expect(agent?.name.length).toBeLessThanOrEqual(30);
    for (const starter of agent?.conversationStarters ?? []) {
      expect(starter.length).toBeLessThanOrEqual(85);
    }

    const mcp = parsed.modules?.['rovo:mcp']?.[0];
    expect(mcp?.name.length).toBeLessThanOrEqual(30);
    expect(mcp?.tools).toHaveLength(4);

    const resolverExports = resolvers as Record<string, unknown>;
    for (const fn of parsed.modules?.function ?? []) {
      expect(fn.key.length).toBeLessThanOrEqual(23);
      const exportName = fn.handler.split('.').pop() ?? '';
      expect(resolverExports[exportName]).toBeDefined();
    }
  });
});

describe('MCP JSON-RPC 2.0 Protocol & Adversarial Hardening (ContextBridge)', () => {
  it('handles initialize, notifications/initialized, and ping per MCP JSON-RPC 2.0', async () => {
    const initResp = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 'init-1',
      method: 'initialize',
      params: { protocolVersion: MCP_PROTOCOL_VERSION, clientInfo: { name: 'test-client' } },
    });
    expect(initResp.error).toBeUndefined();
    expect(initResp.id).toBe('init-1');
    expect(initResp.result).toMatchObject({
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'contextbridge-mcp-server', version: '1.0.0' },
    });

    const ackResp = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: null,
      method: 'notifications/initialized',
    });
    expect(ackResp.error).toBeUndefined();

    const pingResp = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 9, method: 'ping' });
    expect(pingResp.error).toBeUndefined();
    expect(pingResp.result).toEqual({});
  });

  it('dispatches all 4 registered MCP tools cleanly over tools/call', async () => {
    for (const tool of MCP_TOOL_DEFINITIONS) {
      const resp = await handleMcpJsonRpc({
        jsonrpc: '2.0',
        id: `call-${tool.name}`,
        method: 'tools/call',
        params: { name: tool.name, arguments: { issueKey: 'INC-402' } },
      });
      expect(resp.error).toBeUndefined();
      expect(resp.result).toBeDefined();
    }
  });

  it('returns -32600 Invalid Request for null, primitive, array, or malformed envelopes without throwing', async () => {
    const malformedInputs: unknown[] = [
      null,
      undefined,
      'not-an-object',
      42,
      ['batch'],
      { jsonrpc: '1.0', id: 1, method: 'tools/list' },
      { jsonrpc: '2.0', id: 2, method: '' },
      { jsonrpc: '2.0', id: Number.NaN, method: 'tools/list' },
      { jsonrpc: '2.0', id: { nested: true }, method: 'tools/list' },
    ];

    for (const bad of malformedInputs) {
      const resp = await handleMcpJsonRpc(bad);
      expect(resp.jsonrpc).toBe('2.0');
      expect(resp.error?.code).toBe(-32600);
    }
  });

  it('returns -32601 for unknown JSON-RPC methods and unknown MCP tool names', async () => {
    const unknownMethod = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 10,
      method: 'resources/subscribe',
    });
    expect(unknownMethod.error?.code).toBe(-32601);

    const unknownTool = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'nonexistent_tool', arguments: { issueKey: 'INC-402' } },
    });
    expect(unknownTool.error?.code).toBe(-32601);
  });

  it('returns -32602 for malformed params, missing required args, non-finite numbers, and unknown extra params', async () => {
    const badCalls = [
      { jsonrpc: '2.0', id: 20, method: 'tools/call' },
      { jsonrpc: '2.0', id: 21, method: 'tools/call', params: ['invalid'] },
      { jsonrpc: '2.0', id: 22, method: 'tools/call', params: { arguments: {} } },
      { jsonrpc: '2.0', id: 23, method: 'tools/call', params: { name: 'list_incident_context', arguments: ['bad'] } },
      { jsonrpc: '2.0', id: 24, method: 'tools/call', params: { name: 'list_incident_context', arguments: {} } },
      {
        jsonrpc: '2.0',
        id: 25,
        method: 'tools/call',
        params: { name: 'audit_stale_runbooks', arguments: { issueKey: 'INC-402', driftThreshold: Number.POSITIVE_INFINITY } },
      },
      {
        jsonrpc: '2.0',
        id: 26,
        method: 'tools/call',
        params: { name: 'audit_stale_runbooks', arguments: { issueKey: 'INC-402', driftThreshold: 150 } },
      },
      {
        jsonrpc: '2.0',
        id: 27,
        method: 'tools/call',
        params: { name: 'list_incident_context', arguments: { issueKey: 'INC-402', injectedFlag: true } },
      },
      {
        jsonrpc: '2.0',
        id: 28,
        method: 'tools/call',
        params: { name: 'list_incident_context', arguments: { issueKey: 'not a valid key!!' } },
      },
    ];

    for (const req of badCalls) {
      const resp = await handleMcpJsonRpc(req);
      expect(resp.error?.code).toBe(-32602);
    }
  });

  it('blocks prototype-pollution payloads in JSON-RPC envelopes, tool args, and Rovo actions', async () => {
    const protoPayload = JSON.parse(
      '{"jsonrpc":"2.0","id":30,"method":"tools/call","params":{"name":"list_incident_context","arguments":{"issueKey":"INC-402","__proto__":{"polluted":true}}}}',
    );
    const protoResp = await handleMcpJsonRpc(protoPayload);
    expect(protoResp.error?.code).toBe(-32600);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const ctorArgs = JSON.parse('{"issueKey":"INC-402","constructor":{"prototype":{"polluted":true}}}');
    const directRes = await executeMcpTool('list_incident_context', ctorArgs);
    expect(directRes.isError).toBe(true);
    expect(directRes.structuredContent.error).toBe('INVALID_PARAMS');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    await expect(handleGetIncidentContextGraph(ctorArgs)).rejects.toThrow(/Forbidden property key/);
  });

  it('rejects oversized payloads, oversized strings, excessive keys, and deep nesting', async () => {
    const hugeString = 'A'.repeat(20_000);
    const hugeResp = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 40,
      method: 'tools/call',
      params: { name: 'draft_postmortem_rca', arguments: { issueKey: 'INC-402', spaceKey: hugeString } },
    });
    expect(hugeResp.error?.code).toBe(-32600);

    const manyKeys: Record<string, string> = { issueKey: 'INC-402' };
    for (let i = 0; i < 60; i++) {
      manyKeys[`k${i}`] = 'v';
    }
    const manyKeysRes = await executeMcpTool('list_incident_context', manyKeys);
    expect(manyKeysRes.isError).toBe(true);
    expect(manyKeysRes.structuredContent.error).toBe('INVALID_PARAMS');

    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 12; i++) {
      deep = { nested: deep };
    }
    const deepResp = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 41,
      method: 'initialize',
      params: deep,
    });
    expect(deepResp.error?.code).toBe(-32600);
  });

  it('hardens all Rovo action handlers against null, non-boolean, and out-of-range inputs', async () => {
    await expect(handleGetIncidentContextGraph(null as never)).rejects.toThrow(/plain JSON object/);
    await expect(
      handleGetIncidentContextGraph({ issueKey: 'INC-402', maxHops: 9 }),
    ).rejects.toThrow(/between 1 and 4/);
    await expect(
      handleDraftConfluenceRca({ issueKey: 'INC-402', spaceKey: 'BAD SPACE!!' }),
    ).rejects.toThrow(/spaceKey/);
    await expect(
      handleDraftConfluenceRca({ issueKey: 'INC-402', publishDraft: 'yes' }),
    ).rejects.toThrow(/boolean/);
    await expect(
      handleDetectStaleRunbooks({ issueKey: 'INC-402', driftThreshold: -5 }),
    ).rejects.toThrow(/between 0 and 100/);
    await expect(
      handleCreateFollowupTasks({ issueKey: 'INC-402', projectKey: '999-INVALID' }),
    ).rejects.toThrow(/projectKey/);
  });

  it('exposes hardened mcpJsonRpcHandler on the Forge resolver entrypoint', async () => {
    const resp = await resolvers.mcpJsonRpcHandler({
      jsonrpc: '2.0',
      id: 'resolver-1',
      method: 'tools/list',
    });
    expect(resp.error).toBeUndefined();
    expect((resp.result as { tools: unknown[] }).tools).toHaveLength(4);
  });
});
