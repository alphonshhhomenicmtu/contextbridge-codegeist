import type { ContextEdge, ContextNode, JiraIssueRecord, TimelineEvent } from '../types';

export interface IncidentFixture {
  issue: JiraIssueRecord;
  nodes: ContextNode[];
  edges: ContextEdge[];
  timeline: TimelineEvent[];
}

const FIXTURES: Record<string, IncidentFixture> = {
  'INC-402': {
    issue: {
      key: 'INC-402',
      summary: 'Checkout API 503 Spike After Redis Pool Timeout Adjustment',
      status: 'Mitigated',
      severity: 'SEV-1',
      service: 'checkout-api',
      symptoms: ['503', 'redis', 'connection-pool', 'timeout', 'checkout'],
      assignee: 'Maya Lin',
      createdAt: '2026-11-24T09:14:00Z',
    },
    nodes: [
      {
        id: 'INC-402',
        type: 'incident',
        label: 'INC-402',
        title: 'Checkout API 503 Spike After Redis Pool Timeout Adjustment',
        url: 'https://example.atlassian.net/browse/INC-402',
        timestamp: '2026-11-24T09:14:00Z',
        metadata: {
          severity: 'SEV-1',
          service: 'checkout-api',
          symptoms: ['503', 'redis', 'connection-pool', 'timeout', 'checkout'],
          customerImpactPct: 18.4,
        },
      },
      {
        id: 'PR-1847',
        type: 'pull_request',
        label: 'PR #1847',
        title: 'perf(checkout): lower Redis socketTimeoutMs from 1200 to 250',
        url: 'https://bitbucket.org/acme/checkout-api/pull-requests/1847',
        timestamp: '2026-11-24T08:42:00Z',
        metadata: {
          author: 'Devon Brooks',
          service: 'checkout-api',
          filesChanged: ['src/cache/redisPool.ts', 'config/production.yaml'],
          linesChanged: 64,
        },
      },
      {
        id: 'PR-1790',
        type: 'pull_request',
        label: 'PR #1790',
        title: 'feat(checkout): migrate session lock to Redis Cluster v7',
        url: 'https://bitbucket.org/acme/checkout-api/pull-requests/1790',
        timestamp: '2026-11-12T16:20:00Z',
        metadata: {
          author: 'Maya Lin',
          service: 'checkout-api',
          filesChanged: ['src/cache/redisPool.ts', 'src/locks/sessionLock.ts'],
          linesChanged: 210,
        },
      },
      {
        id: 'PM-291',
        type: 'postmortem',
        label: 'PM-291',
        title: 'Postmortem: May Redis Failover Cascade on Checkout-API',
        url: 'https://example.atlassian.net/wiki/spaces/SRE/pages/291',
        timestamp: '2026-05-19T14:00:00Z',
        metadata: {
          service: 'checkout-api',
          symptoms: ['redis', 'connection-pool', 'timeout', '503'],
          decisionSummary: 'Keep socketTimeoutMs >= 800ms during cluster slot migration.',
        },
      },
      {
        id: 'RB-104',
        type: 'runbook',
        label: 'RB-104',
        title: 'Runbook: Checkout Redis Pool Exhaustion & Failover',
        url: 'https://example.atlassian.net/wiki/spaces/SRE/pages/104',
        timestamp: '2026-08-03T11:30:00Z',
        metadata: {
          service: 'checkout-api',
          lastVerifiedAt: '2026-08-03T11:30:00Z',
          referencedConfig: 'REDIS_SINGLE_NODE_URL',
          expectedFix: 'Update runbook for Redis Cluster v7 slot-drain flags and >=800ms timeout guard.',
        },
      },
      {
        id: 'RB-118',
        type: 'runbook',
        label: 'RB-118',
        title: 'Runbook: Payment Gateway Circuit Breaker Reset',
        url: 'https://example.atlassian.net/wiki/spaces/SRE/pages/118',
        timestamp: '2026-11-20T10:00:00Z',
        metadata: {
          service: 'payments-gateway',
          lastVerifiedAt: '2026-11-20T10:00:00Z',
          referencedConfig: 'CIRCUIT_BREAKER_THRESHOLD',
          expectedFix: 'Verified current.',
        },
      },
      {
        id: 'SVC-CHECKOUT',
        type: 'service',
        label: 'checkout-api',
        title: 'Checkout API Service (Tier-0)',
        timestamp: '2026-11-24T09:14:00Z',
        metadata: { tier: 0, sloTarget: '99.95%' },
      },
      {
        id: 'SVC-PAYMENTS',
        type: 'service',
        label: 'payments-gateway',
        title: 'Payments Gateway Service (Tier-0)',
        timestamp: '2026-11-24T09:14:00Z',
        metadata: { tier: 0, sloTarget: '99.99%' },
      },
      {
        id: 'OWNER-MAYA',
        type: 'owner',
        label: 'Maya Lin',
        title: 'Staff SRE — Checkout & Cache Reliability',
        timestamp: '2026-11-24T09:14:00Z',
        metadata: { team: 'Core Checkout', role: 'Incident Commander' },
      },
      {
        id: 'OWNER-DEVON',
        type: 'owner',
        label: 'Devon Brooks',
        title: 'Senior Backend Engineer — Checkout',
        timestamp: '2026-11-24T08:42:00Z',
        metadata: { team: 'Core Checkout', role: 'Change Author' },
      },
    ],
    edges: [
      {
        id: 'e1',
        source: 'INC-402',
        target: 'PR-1847',
        relation: 'CAUSED_BY',
        weight: 0.96,
        evidence: 'Deployed 32 minutes prior to 503 spike; lowered socketTimeoutMs to 250ms.',
      },
      {
        id: 'e2',
        source: 'PR-1847',
        target: 'PM-291',
        relation: 'REGRESSION_OF',
        weight: 0.89,
        evidence: 'Violates PM-291 guardrail requiring socketTimeoutMs >= 800ms.',
      },
      {
        id: 'e3',
        source: 'INC-402',
        target: 'SVC-CHECKOUT',
        relation: 'IMPACTS',
        weight: 1.0,
        evidence: '18.4% of checkout requests returned HTTP 503.',
      },
      {
        id: 'e4',
        source: 'SVC-CHECKOUT',
        target: 'SVC-PAYMENTS',
        relation: 'IMPACTS',
        weight: 0.72,
        evidence: 'Downstream payment intent retries spiked 3.4x.',
      },
      {
        id: 'e5',
        source: 'SVC-CHECKOUT',
        target: 'RB-104',
        relation: 'DOCUMENTED_IN',
        weight: 0.85,
        evidence: 'Primary recovery runbook for checkout-api Redis incidents.',
      },
      {
        id: 'e6',
        source: 'SVC-PAYMENTS',
        target: 'RB-118',
        relation: 'DOCUMENTED_IN',
        weight: 0.65,
        evidence: 'Circuit-breaker reset procedure for payments-gateway.',
      },
      {
        id: 'e7',
        source: 'INC-402',
        target: 'OWNER-MAYA',
        relation: 'OWNED_BY',
        weight: 0.9,
        evidence: 'Assigned Incident Commander on INC-402.',
      },
      {
        id: 'e8',
        source: 'PR-1847',
        target: 'OWNER-DEVON',
        relation: 'OWNED_BY',
        weight: 0.9,
        evidence: 'Author of PR #1847.',
      },
      {
        id: 'e9',
        source: 'PR-1790',
        target: 'RB-104',
        relation: 'SUPERSEDES',
        weight: 0.84,
        evidence: 'PR #1790 migrated to Redis Cluster v7 after RB-104 was last verified.',
      },
    ],
    timeline: [
      {
        timestamp: '2026-11-24T08:42:00Z',
        actor: 'Devon Brooks',
        source: 'git',
        summary: 'Merged PR #1847 lowering Redis socketTimeoutMs to 250ms',
        nodeId: 'PR-1847',
      },
      {
        timestamp: '2026-11-24T09:14:00Z',
        actor: 'PagerDuty',
        source: 'pager',
        summary: 'SEV-1 alert triggered: checkout-api 503 rate exceeded 15%',
        nodeId: 'INC-402',
      },
      {
        timestamp: '2026-11-24T09:21:00Z',
        actor: 'Maya Lin',
        source: 'confluence',
        summary: 'Attempted RB-104 recovery; discovered REDIS_SINGLE_NODE_URL step is obsolete',
        nodeId: 'RB-104',
      },
      {
        timestamp: '2026-11-24T09:33:00Z',
        actor: 'Maya Lin',
        source: 'git',
        summary: 'Reverted PR #1847; checkout-api 503 rate returned to baseline 0.02%',
        nodeId: 'INC-402',
      },
    ],
  },
  'INC-389': {
    issue: {
      key: 'INC-389',
      summary: 'Webhook Worker Queue Backlog on Shard B',
      status: 'Resolved',
      severity: 'SEV-2',
      service: 'webhook-dispatcher',
      symptoms: ['queue-lag', 'webhook', 'shard-b', 'retry-storm'],
      assignee: 'Elena Ortiz',
      createdAt: '2026-11-18T15:05:00Z',
    },
    nodes: [
      {
        id: 'INC-389',
        type: 'incident',
        label: 'INC-389',
        title: 'Webhook Worker Queue Backlog on Shard B',
        url: 'https://example.atlassian.net/browse/INC-389',
        timestamp: '2026-11-18T15:05:00Z',
        metadata: {
          severity: 'SEV-2',
          service: 'webhook-dispatcher',
          symptoms: ['queue-lag', 'webhook', 'shard-b', 'retry-storm'],
          customerImpactPct: 6.2,
        },
      },
      {
        id: 'PR-1602',
        type: 'pull_request',
        label: 'PR #1602',
        title: 'chore(webhooks): increase retry backoff jitter window',
        timestamp: '2026-11-18T14:10:00Z',
        metadata: {
          author: 'Sam Patel',
          service: 'webhook-dispatcher',
          filesChanged: ['src/workers/backoff.ts'],
          linesChanged: 38,
        },
      },
      {
        id: 'RB-088',
        type: 'runbook',
        label: 'RB-088',
        title: 'Runbook: Webhook Dead-Letter Queue Drain',
        timestamp: '2026-09-01T09:00:00Z',
        metadata: {
          service: 'webhook-dispatcher',
          lastVerifiedAt: '2026-09-01T09:00:00Z',
          expectedFix: 'Document new Shard B partition drain CLI flag.',
        },
      },
      {
        id: 'SVC-WEBHOOKS',
        type: 'service',
        label: 'webhook-dispatcher',
        title: 'Webhook Dispatcher Service (Tier-1)',
        timestamp: '2026-11-18T15:05:00Z',
        metadata: { tier: 1, sloTarget: '99.9%' },
      },
      {
        id: 'OWNER-ELENA',
        type: 'owner',
        label: 'Elena Ortiz',
        title: 'Senior SRE — Event Delivery',
        timestamp: '2026-11-18T15:05:00Z',
        metadata: { team: 'Event Delivery', role: 'Incident Commander' },
      },
    ],
    edges: [
      {
        id: 'w1',
        source: 'INC-389',
        target: 'PR-1602',
        relation: 'CAUSED_BY',
        weight: 0.88,
        evidence: 'Backoff jitter change amplified concurrent shard-B retries.',
      },
      {
        id: 'w2',
        source: 'INC-389',
        target: 'SVC-WEBHOOKS',
        relation: 'IMPACTS',
        weight: 0.9,
        evidence: 'Webhook delivery p99 latency increased to 42s.',
      },
      {
        id: 'w3',
        source: 'SVC-WEBHOOKS',
        target: 'RB-088',
        relation: 'DOCUMENTED_IN',
        weight: 0.8,
        evidence: 'Dead-letter queue drain guide for webhook-dispatcher.',
      },
      {
        id: 'w4',
        source: 'INC-389',
        target: 'OWNER-ELENA',
        relation: 'OWNED_BY',
        weight: 0.9,
        evidence: 'Assigned Incident Commander.',
      },
    ],
    timeline: [
      {
        timestamp: '2026-11-18T14:10:00Z',
        actor: 'Sam Patel',
        source: 'git',
        summary: 'Merged PR #1602 modifying retry backoff jitter',
        nodeId: 'PR-1602',
      },
      {
        timestamp: '2026-11-18T15:05:00Z',
        actor: 'PagerDuty',
        source: 'pager',
        summary: 'Queue depth exceeded 50k messages on Shard B',
        nodeId: 'INC-389',
      },
    ],
  },
};

export function hasVerifiedIncidentFixture(issueKey: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIXTURES, issueKey.trim().toUpperCase());
}

/**
 * Issue card from a live Jira read when this repo has no verified PR/runbook graph.
 * Edges stay empty. No invented pull request, impact percent, or runbook.
 */
export function buildLiveJiraOnlyFixture(issue: JiraIssueRecord): IncidentFixture {
  const key = issue.key.trim().toUpperCase();
  return {
    issue: { ...issue, key },
    nodes: [
      {
        id: key,
        type: 'incident',
        label: key,
        title: issue.summary,
        timestamp: issue.createdAt,
        metadata: {
          severity: issue.severity,
          service: issue.service,
          symptoms: issue.symptoms,
          provenance: 'jira-issue-fields-only',
        },
      },
    ],
    edges: [],
    timeline: [
      {
        timestamp: issue.createdAt,
        actor: issue.assignee,
        source: 'jira',
        summary: `Jira issue ${key} fields only. No verified pull request or runbook graph is on record.`,
        nodeId: key,
      },
    ],
  };
}

export function getDemoFixture(issueKey: string, liveIssue?: JiraIssueRecord | null): IncidentFixture {
  const normalized = issueKey.trim().toUpperCase();
  if (FIXTURES[normalized]) {
    const base = FIXTURES[normalized];
    if (!liveIssue) return base;
    return {
      ...base,
      issue: { ...liveIssue, key: normalized },
    };
  }

  if (liveIssue) {
    return buildLiveJiraOnlyFixture({ ...liveIssue, key: normalized });
  }

  const issue: JiraIssueRecord = liveIssue ?? {
    key: normalized,
    summary: `Service Latency & Error Budget Alert (${normalized})`,
    status: 'Investigating',
    severity: 'SEV-2',
    service: 'platform-gateway',
    symptoms: ['latency', '5xx', 'gateway'],
    assignee: 'On-Call SRE',
    createdAt: '2026-11-25T12:00:00Z',
  };

  return {
    issue,
    nodes: [
      {
        id: normalized,
        type: 'incident',
        label: normalized,
        title: issue.summary,
        timestamp: issue.createdAt,
        metadata: {
          severity: issue.severity,
          service: issue.service,
          symptoms: issue.symptoms,
          customerImpactPct: 4.5,
        },
      },
      {
        id: `PR-${normalized.replace(/[^0-9]/g, '') || '101'}`,
        type: 'pull_request',
        label: `PR #${normalized.replace(/[^0-9]/g, '') || '101'}`,
        title: `fix(${issue.service}): adjust upstream timeout & retry budget`,
        timestamp: issue.createdAt,
        metadata: {
          author: 'Platform Team',
          service: issue.service,
          linesChanged: 42,
        },
      },
      {
        id: `RB-${normalized}`,
        type: 'runbook',
        label: `RB-${normalized}`,
        title: `Runbook: ${issue.service} Degradation Triage`,
        timestamp: '2026-07-15T10:00:00Z',
        metadata: {
          service: issue.service,
          lastVerifiedAt: '2026-07-15T10:00:00Z',
          expectedFix: `Review ${issue.service} runbook thresholds against recent deployment.`,
        },
      },
      {
        id: `SVC-${issue.service.toUpperCase()}`,
        type: 'service',
        label: issue.service,
        title: `${issue.service} Service`,
        timestamp: issue.createdAt,
        metadata: { tier: 1 },
      },
      {
        id: `OWNER-${normalized}`,
        type: 'owner',
        label: issue.assignee,
        title: `${issue.assignee} — Service Owner`,
        timestamp: issue.createdAt,
        metadata: { role: 'Incident Commander' },
      },
    ],
    edges: [
      {
        id: `${normalized}-e1`,
        source: normalized,
        target: `PR-${normalized.replace(/[^0-9]/g, '') || '101'}`,
        relation: 'CAUSED_BY',
        weight: 0.82,
        evidence: 'Recent configuration change preceding incident alert.',
      },
      {
        id: `${normalized}-e2`,
        source: normalized,
        target: `SVC-${issue.service.toUpperCase()}`,
        relation: 'IMPACTS',
        weight: 0.9,
        evidence: `Elevated error rate observed on ${issue.service}.`,
      },
      {
        id: `${normalized}-e3`,
        source: `SVC-${issue.service.toUpperCase()}`,
        target: `RB-${normalized}`,
        relation: 'DOCUMENTED_IN',
        weight: 0.78,
        evidence: `Primary triage runbook for ${issue.service}.`,
      },
      {
        id: `${normalized}-e4`,
        source: normalized,
        target: `OWNER-${normalized}`,
        relation: 'OWNED_BY',
        weight: 0.9,
        evidence: `Assigned owner: ${issue.assignee}.`,
      },
    ],
    timeline: [
      {
        timestamp: issue.createdAt,
        actor: issue.assignee,
        source: 'jira',
        summary: `Incident ${normalized} opened for ${issue.service}`,
        nodeId: normalized,
      },
    ],
  };
}

export function listDemoIssueKeys(): string[] {
  return Object.keys(FIXTURES);
}
