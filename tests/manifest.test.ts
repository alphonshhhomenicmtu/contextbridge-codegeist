import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

interface ForgeManifest {
  app: {
    id: string;
    description?: string;
    runtime: { name: string };
  };
  modules: {
    'jira:issuePanel': Array<{ key: string; resource: string; title: string; resolver: { function: string } }>;
    'rovo:agent': Array<{ key: string; name: string; actions: string[]; conversationStarters: string[] }>;
    action: Array<{ key: string; name: string; function: string; actionVerb: string }>;
    'rovo:mcp': Array<{ key: string; name: string; tools: string[] }>;
    function: Array<{ key: string; handler: string }>;
  };
  resources: Array<{ key: string; path: string }>;
  permissions: { scopes: string[] };
}

const manifestPath = path.resolve(process.cwd(), 'manifest.yml');
const manifest = yaml.load(fs.readFileSync(manifestPath, 'utf8')) as ForgeManifest;

describe('Forge manifest.yml compliance', () => {
  it('uses supported Node.js 24 native runtime and valid app metadata', () => {
    expect(manifest.app.runtime.name).toBe('nodejs24.x');
    expect(manifest.app.id).toMatch(/^ari:cloud:ecosystem::app\/\S+$/);
    expect(manifest.app.description).toBeTruthy();
  });

  it('declares jira:issuePanel, rovo:agent, action, and rovo:mcp modules', () => {
    expect(manifest.modules['jira:issuePanel']).toHaveLength(1);
    expect(manifest.modules['rovo:agent']).toHaveLength(1);
    expect(manifest.modules.action).toHaveLength(8);
    expect(manifest.modules['rovo:mcp']).toHaveLength(1);
    expect(manifest.modules['rovo:mcp'][0].tools).toEqual([
      'list-incident-context',
      'trace-decision-lineage',
      'draft-postmortem-rca',
      'audit-stale-runbooks',
    ]);
  });

  it('links every agent action, MCP tool, and resolver to declared actions and functions', () => {
    const fnKeys = new Set(manifest.modules.function.map((f) => f.key));
    const actionKeys = new Set(manifest.modules.action.map((a) => a.key));

    for (const ref of manifest.modules['rovo:agent'][0].actions) {
      expect(actionKeys.has(ref)).toBe(true);
    }
    for (const toolRef of manifest.modules['rovo:mcp'][0].tools) {
      expect(actionKeys.has(toolRef)).toBe(true);
    }
    for (const act of manifest.modules.action) {
      expect(fnKeys.has(act.function)).toBe(true);
    }
    for (const fn of manifest.modules.function) {
      expect(fn.key.length).toBeLessThanOrEqual(23);
    }
    expect(fnKeys.has(manifest.modules['jira:issuePanel'][0].resolver.function)).toBe(true);
  });

  it('wires panel resource to static/panel/dist and includes Jira/Confluence scopes', () => {
    const resourceKeys = new Set(manifest.resources.map((r) => r.key));
    expect(resourceKeys.has(manifest.modules['jira:issuePanel'][0].resource)).toBe(true);
    expect(manifest.resources[0].path).toBe('static/panel/dist');
    expect(manifest.permissions.scopes).toContain('read:jira-work');
    expect(manifest.permissions.scopes).toContain('write:confluence-content');
  });
});
