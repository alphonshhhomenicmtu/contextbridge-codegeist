import { useEffect, useMemo, useState } from 'react';
import { buildIncidentContextGraph } from '../../../src/graph/contextEngine';
import { TeamworkGraphConnector } from '../../../src/graph/teamworkGraph';
import { executeMcpTool, MCP_TOOL_DEFINITIONS } from '../../../src/mcp/tools';
import { handleCreateFollowupTasks, handleDraftConfluenceRca } from '../../../src/rovo/actions';
import type {
  ContextNode,
  IncidentContextGraph,
  McpToolResult,
  NodeType,
  RcaDraft,
  TeamworkGraphPayload,
} from '../../../src/types';

type TabId = 'graph' | 'runbooks' | 'rca' | 'rovo' | 'mcp';

const NODE_COLORS: Record<NodeType, string> = {
  incident: '#DE350B',
  pull_request: '#0052CC',
  postmortem: '#5243AA',
  runbook: '#FF991F',
  service: '#00875A',
  owner: '#42526E',
};

const ROVO_STARTERS = [
  'Build the incident context graph and blast radius for this Jira issue',
  'Which Confluence runbooks are stale relative to recent PRs?',
  'Draft a blameless Confluence RCA with follow-up tasks',
  'Trace the decision lineage from past postmortems to this outage',
];

function computeNodePositions(nodes: ContextNode[]): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const center = { x: 340, y: 170 };
  const nonRoot = nodes.slice(1);
  if (nodes[0]) {
    positions.set(nodes[0].id, center);
  }
  const radiusX = 240;
  const radiusY = 125;
  nonRoot.forEach((node, idx) => {
    const angle = (idx / Math.max(1, nonRoot.length)) * Math.PI * 2 - Math.PI / 2;
    positions.set(node.id, {
      x: Math.round(center.x + Math.cos(angle) * radiusX),
      y: Math.round(center.y + Math.sin(angle) * radiusY),
    });
  });
  return positions;
}

export default function App() {
  const [issueKey, setIssueKey] = useState('INC-402');
  const [maxHops, setMaxHops] = useState(2);
  const [activeTab, setActiveTab] = useState<TabId>('graph');
  const [graph, setGraph] = useState<IncidentContextGraph | null>(null);
  const [teamworkGraph, setTeamworkGraph] = useState<TeamworkGraphPayload | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [rcaDraft, setRcaDraft] = useState<RcaDraft | null>(null);
  const [rovoReply, setRovoReply] = useState<string>('');
  const [selectedMcpTool, setSelectedMcpTool] = useState(MCP_TOOL_DEFINITIONS[0].name);
  const [mcpResult, setMcpResult] = useState<McpToolResult | null>(null);
  const [copyStatus, setCopyStatus] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const g = await buildIncidentContextGraph(issueKey, { maxHops });
      const tw = await new TeamworkGraphConnector().ingestAndQuery(issueKey, g.nodes, g.edges);
      const rca = await handleDraftConfluenceRca({ issueKey, spaceKey: 'SRE', publishDraft: false });
      if (!cancelled) {
        setGraph(g);
        setTeamworkGraph(tw);
        setRcaDraft(rca);
        setSelectedNodeId(g.nodes[0]?.id ?? null);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [issueKey, maxHops]);

  const positions = useMemo(() => computeNodePositions(graph?.nodes ?? []), [graph]);
  const selectedNode = useMemo(
    () => graph?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph, selectedNodeId],
  );

  async function runRovoPrompt(prompt: string) {
    if (!graph) return;
    if (prompt.toLowerCase().includes('stale')) {
      const stale = graph.staleRunbooks.filter((r) => r.isStale);
      setRovoReply(
        stale.length > 0
          ? `Found ${stale.length} stale runbook(s): ${stale.map((s) => `${s.runbookId} (drift ${s.driftScore}/100) — ${s.recommendedUpdate}`).join(' | ')}`
          : 'All linked runbooks are within the freshness threshold.',
      );
    } else if (prompt.toLowerCase().includes('rca')) {
      const draft = await handleDraftConfluenceRca({ issueKey, spaceKey: 'SRE', publishDraft: false });
      const followups = await handleCreateFollowupTasks({ issueKey });
      setRcaDraft(draft);
      setRovoReply(
        `Generated blameless RCA "${draft.title}" with ${followups.createdTasks.length} follow-up task(s) in ${followups.projectKey} (${followups.graphMode}). ${followups.detail}`,
      );
    } else if (prompt.toLowerCase().includes('lineage')) {
      const steps = graph.decisionLineage.slice(0, 3).map((d) => `${d.fromId} -[${d.relation}]-> ${d.toId}`);
      setRovoReply(`Decision lineage: ${steps.join(' ; ')}`);
    } else {
      setRovoReply(
        `${graph.issueKey} (${graph.severity}): Blast radius ${graph.metrics.blastRadiusScore}/100 across ${graph.metrics.impactedServiceCount} service(s), ${graph.metrics.recurringSimilarityScore}% recurring similarity.`,
      );
    }
  }

  async function runMcpExplorer(toolName: string) {
    const res = await executeMcpTool(toolName, { issueKey });
    setMcpResult(res);
  }

  function copyMcpCall() {
    const snippet = JSON.stringify(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: selectedMcpTool, arguments: { issueKey } },
      },
      null,
      2,
    );
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(snippet);
    }
    setCopyStatus('Copied MCP JSON-RPC call!');
    setTimeout(() => setCopyStatus(''), 2000);
  }

  if (!graph) {
    return <div className="cb-shell">Loading ContextBridge Incident Graph...</div>;
  }

  return (
    <div className="cb-shell">
      <header className="cb-header">
        <div className="cb-brand">
          <div className="cb-logo">CB</div>
          <div>
            <h1 className="cb-title">ContextBridge Incident Graph</h1>
            <p className="cb-subtitle">
              {graph.issueKey} · {graph.summary} · Mode: {graph.mode}
            </p>
          </div>
        </div>
        <div className="cb-controls">
          <select
            aria-label="Select Incident"
            className="cb-select"
            value={issueKey}
            onChange={(e) => setIssueKey(e.target.value)}
          >
            <option value="INC-402">INC-402 (SEV-1 Redis Spike)</option>
            <option value="INC-389">INC-389 (SEV-2 Webhook Backlog)</option>
          </select>
          <select
            aria-label="Max Hops"
            className="cb-select"
            value={maxHops}
            onChange={(e) => setMaxHops(Number(e.target.value))}
          >
            <option value={1}>1 Hop</option>
            <option value={2}>2 Hops</option>
            <option value={3}>3 Hops</option>
          </select>
          <button
            type="button"
            className="cb-btn cb-btn-primary"
            onClick={() => setActiveTab('rca')}
          >
            Draft Confluence RCA
          </button>
          <button type="button" className="cb-btn" onClick={copyMcpCall}>
            {copyStatus || 'Copy MCP Tool Call'}
          </button>
        </div>
      </header>

      <section className="cb-kpis">
        <div className="cb-kpi">
          <div className="cb-kpi-label">Blast Radius Score</div>
          <div className="cb-kpi-value">{graph.metrics.blastRadiusScore}/100</div>
        </div>
        <div className="cb-kpi">
          <div className="cb-kpi-label">Recurring Similarity</div>
          <div className="cb-kpi-value">{graph.metrics.recurringSimilarityScore}%</div>
        </div>
        <div className="cb-kpi">
          <div className="cb-kpi-label">Max Runbook Drift</div>
          <div className="cb-kpi-value">{graph.metrics.maxRunbookDriftScore}/100</div>
        </div>
        <div className="cb-kpi">
          <div className="cb-kpi-label">Teamwork Graph Density</div>
          <div className="cb-kpi-value">{teamworkGraph?.crossProductDensity ?? 0}/100</div>
        </div>
      </section>

      <nav className="cb-tabs" role="tablist">
        {(
          [
            ['graph', 'Context Graph & Timeline'],
            ['runbooks', `Stale Runbooks (${graph.metrics.staleRunbookCount})`],
            ['rca', 'Confluence RCA Draft'],
            ['rovo', 'Rovo Copilot'],
            ['mcp', 'Atlassian MCP Explorer'],
          ] as Array<[TabId, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={`cb-tab ${activeTab === id ? 'active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeTab === 'graph' && (
        <div className="cb-grid">
          <div className="cb-card">
            <h3>Multi-Hop Incident Context Graph ({graph.nodes.length} nodes, {graph.edges.length} edges)</h3>
            <div className="cb-svg-wrap">
              <svg viewBox="0 0 680 340" width="100%" height="320" role="img" aria-label="Incident Context Graph">
                {graph.edges.map((edge) => {
                  const s = positions.get(edge.source);
                  const t = positions.get(edge.target);
                  if (!s || !t) return null;
                  const midX = (s.x + t.x) / 2;
                  const midY = (s.y + t.y) / 2;
                  return (
                    <g key={edge.id}>
                      <line x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke="#C1C7D0" strokeWidth={1.8} />
                      <text x={midX} y={midY - 4} fontSize="9" fill="#5E6C84" textAnchor="middle">
                        {edge.relation}
                      </text>
                    </g>
                  );
                })}
                {graph.nodes.map((node) => {
                  const pos = positions.get(node.id);
                  if (!pos) return null;
                  const isSelected = node.id === selectedNodeId;
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedNodeId(node.id)}
                    >
                      <circle
                        r={isSelected ? 24 : 20}
                        fill={NODE_COLORS[node.type]}
                        stroke={isSelected ? '#172B4D' : '#FFFFFF'}
                        strokeWidth={isSelected ? 3 : 2}
                      />
                      <text y={34} fontSize="11" fontWeight="600" fill="#172B4D" textAnchor="middle">
                        {node.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          <div className="cb-card">
            <h3>Node Inspector &amp; Timeline</h3>
            {selectedNode && (
              <div className="cb-item" style={{ marginBottom: 12 }}>
                <span className="cb-badge cb-badge-info">{selectedNode.type.toUpperCase()}</span>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{selectedNode.title}</div>
                <div style={{ fontSize: 12, color: '#5E6C84', marginTop: 4 }}>
                  ID: {selectedNode.id} · {selectedNode.timestamp}
                </div>
              </div>
            )}
            <div className="cb-list">
              {graph.timeline.map((evt) => (
                <div key={`${evt.timestamp}-${evt.nodeId}`} className="cb-item">
                  <div style={{ fontSize: 11, color: '#5E6C84' }}>
                    {evt.timestamp} · {evt.actor}
                  </div>
                  <div style={{ fontSize: 13 }}>{evt.summary}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'runbooks' && (
        <div className="cb-card">
          <h3>Stale-Runbook Drift Detector</h3>
          <div className="cb-list">
            {graph.staleRunbooks.map((rb) => (
              <div key={rb.runbookId} className="cb-item">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{rb.title}</strong>
                  <span className={`cb-badge ${rb.isStale ? 'cb-badge-danger' : 'cb-badge-success'}`}>
                    Drift {rb.driftScore}/100 {rb.isStale ? '· STALE' : '· CURRENT'}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#5E6C84', marginTop: 4 }}>
                  Service: {rb.service} · Last verified: {rb.lastVerifiedAt}
                </div>
                <div style={{ marginTop: 6 }}>{rb.recommendedUpdate}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'rca' && rcaDraft && (
        <div className="cb-card">
          <h3>Confluence Blameless RCA Preview ({rcaDraft.spaceKey} Space)</h3>
          <pre className="cb-pre">{rcaDraft.markdown}</pre>
        </div>
      )}

      {activeTab === 'rovo' && (
        <div className="cb-card">
          <h3>Rovo Incident Copilot Simulator</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {ROVO_STARTERS.map((starter) => (
              <button
                key={starter}
                type="button"
                className="cb-btn"
                onClick={() => void runRovoPrompt(starter)}
              >
                {starter}
              </button>
            ))}
          </div>
          {rovoReply && <div className="cb-item">{rovoReply}</div>}
        </div>
      )}

      {activeTab === 'mcp' && (
        <div className="cb-card">
          <h3>Atlassian Forge MCP Tool Explorer (rovo:mcp)</h3>
          <div className="cb-controls" style={{ marginBottom: 12 }}>
            <select
              aria-label="MCP Tool"
              className="cb-select"
              value={selectedMcpTool}
              onChange={(e) => setSelectedMcpTool(e.target.value)}
            >
              {MCP_TOOL_DEFINITIONS.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name} — {t.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="cb-btn cb-btn-primary"
              onClick={() => void runMcpExplorer(selectedMcpTool)}
            >
              Execute MCP Tool
            </button>
          </div>
          {mcpResult && (
            <pre className="cb-pre">{JSON.stringify(mcpResult.structuredContent, null, 2)}</pre>
          )}
        </div>
      )}
    </div>
  );
}
