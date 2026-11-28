export type NodeType =
  | 'incident'
  | 'postmortem'
  | 'pull_request'
  | 'runbook'
  | 'owner'
  | 'service';

export type EdgeRelation =
  | 'CAUSED_BY'
  | 'MITIGATED_BY'
  | 'DOCUMENTED_IN'
  | 'OWNED_BY'
  | 'IMPACTS'
  | 'SUPERSEDES'
  | 'REGRESSION_OF';

export interface ContextNode {
  id: string;
  type: NodeType;
  label: string;
  title: string;
  url?: string;
  timestamp: string;
  metadata: Record<string, string | number | boolean | string[]>;
}

export interface ContextEdge {
  id: string;
  source: string;
  target: string;
  relation: EdgeRelation;
  weight: number;
  evidence: string;
}

export interface TimelineEvent {
  timestamp: string;
  actor: string;
  source: 'jira' | 'confluence' | 'git' | 'pager';
  summary: string;
  nodeId: string;
}

export interface StaleRunbookFinding {
  runbookId: string;
  title: string;
  url?: string;
  service: string;
  lastVerifiedAt: string;
  driftScore: number;
  isStale: boolean;
  newerPrIds: string[];
  driftReasons: string[];
  recommendedUpdate: string;
}

export interface IncidentMetrics {
  blastRadiusScore: number;
  recurringSimilarityScore: number;
  maxRunbookDriftScore: number;
  staleRunbookCount: number;
  impactedServiceCount: number;
  totalNodes: number;
  totalEdges: number;
}

export interface DecisionLineageStep {
  hop: number;
  fromId: string;
  relation: EdgeRelation;
  toId: string;
  rationale: string;
}

export interface IncidentContextGraph {
  issueKey: string;
  summary: string;
  severity: 'SEV-1' | 'SEV-2' | 'SEV-3';
  status: string;
  mode: 'live' | 'demo-fallback' | 'live-jira-only';
  /** Where the nodes and edges came from. Unverified Jira reads do not invent PRs or runbooks. */
  provenance: 'verified-fixture' | 'seeded-demo-fixture' | 'jira-issue-fields-only';
  generatedAt: string;
  maxHops: number;
  nodes: ContextNode[];
  edges: ContextEdge[];
  timeline: TimelineEvent[];
  staleRunbooks: StaleRunbookFinding[];
  decisionLineage: DecisionLineageStep[];
  metrics: IncidentMetrics;
}

export interface TeamworkGraphObject {
  ari: string;
  type: 'jira:issue' | 'confluence:page' | 'bitbucket:pull-request' | 'atlassian:user' | 'compass:component';
  displayName: string;
  updatedAt: string;
  attributes: Record<string, string | number | boolean>;
}

export interface TeamworkGraphEdge {
  fromAri: string;
  toAri: string;
  relationship: string;
  confidence: number;
  discoveredVia: 'teamwork-graph-api' | 'seeded-demo-graph';
}

export interface TeamworkGraphPayload {
  rootAri: string;
  mode: 'live' | 'demo-fallback';
  objects: TeamworkGraphObject[];
  edges: TeamworkGraphEdge[];
  crossProductDensity: number;
}

export interface AdfNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

export interface AdfDocument {
  version: 1;
  type: 'doc';
  content: AdfNode[];
}

export interface FollowupTask {
  summary: string;
  priority: 'Highest' | 'High' | 'Medium';
  assignee: string;
  labels: string[];
  description: string;
  sourceNodeId: string;
}

export interface RcaDraft {
  issueKey: string;
  spaceKey: string;
  title: string;
  markdown: string;
  adf: AdfDocument;
  followupTasks: FollowupTask[];
  published: boolean;
  pageId?: string;
  pageUrl?: string;
}

export interface McpJsonSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean';
  description: string;
  enum?: string[];
}

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, McpJsonSchemaProperty>;
    required: string[];
    additionalProperties: boolean;
  };
}

export interface McpToolResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: Record<string, unknown>;
  isError?: boolean;
}

export interface McpJsonRpcRequest {
  jsonrpc: '2.0';
  id: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpJsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface JiraIssueRecord {
  key: string;
  summary: string;
  status: string;
  severity: 'SEV-1' | 'SEV-2' | 'SEV-3';
  service: string;
  symptoms: string[];
  assignee: string;
  createdAt: string;
}

export interface AtlassianApiClient {
  getJiraIssue(issueKey: string): Promise<JiraIssueRecord | null>;
  createConfluencePage(spaceKey: string, title: string, adf: AdfDocument): Promise<{ id: string; url: string }>;
  createJiraTask(projectKey: string, task: FollowupTask): Promise<{ key: string; url: string }>;
  queryTeamworkGraph?(rootAri: string): Promise<{ objects: TeamworkGraphObject[]; edges: TeamworkGraphEdge[] } | null>;
}
