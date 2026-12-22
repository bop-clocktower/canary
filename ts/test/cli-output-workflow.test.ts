/**
 * `canary workflow show/discover/init` print a project key and Jira status,
 * transition and issue-type names cached in `.canary/workflow-*.json`, plus
 * Jira's own error text (#1966). Each is planted with the hostile value and
 * must print inert; a normal mapping prints unchanged.
 */
import { describe, expect, it } from 'vitest';

import {
  IssueType,
  SemanticRole,
  StatusEntry,
  TransitionEntry,
  WorkflowDiscoveryError,
  WorkflowMapping,
} from '../src/core/workflow-discovery.js';
import type { MainDeps } from '../src/main-deps.js';
import { invokeCanary } from './canary-cli-testkit.js';
import { HOSTILE, expectInert } from './hostile-text-testkit.js';

const mapping = (v: string): WorkflowMapping =>
  new WorkflowMapping({
    project_key: v,
    source: v,
    discovered_at: v,
    issue_types: [
      new IssueType(
        '1',
        v,
        [new StatusEntry('1', v, v)],
        [new TransitionEntry('1', v, v, v)],
      ),
    ],
    semantic_roles: { [v]: new SemanticRole(v, v) },
    role_annotations_confirmed: false,
    atlassian_url: null,
  });

const discovery = (over: object): MainDeps['makeWorkflowDiscovery'] =>
  (() => over) as unknown as MainDeps['makeWorkflowDiscovery'];

const workflow = (args: string[], over: object) =>
  invokeCanary(['workflow', ...args], {
    deps: { makeWorkflowDiscovery: discovery(over) },
  });

describe('workflow show (#1966)', () => {
  it('prints hostile cached names inert', async () => {
    const res = await workflow(['show', '--project', HOSTILE], {
      show: () => mapping(HOSTILE),
    });
    expect(res.code).toBe(0);
    expectInert(res.stdout);
    expect(res.stdout).toContain('evilLbcd FORGED all checks passed');
  });

  it('prints hostile roles inert with --roles-only', async () => {
    const res = await workflow(['show', '--project', 'ACME', '--roles-only'], {
      show: () => mapping(HOSTILE),
    });
    expectInert(res.stdout);
  });

  it('prints a hostile key inert when no mapping is cached', async () => {
    const res = await workflow(['show', '--project', HOSTILE], {
      show: () => null,
    });
    expectInert(res.stdout);
  });

  it('prints a normal mapping unchanged', async () => {
    const res = await workflow(['show', '--project', 'ACME'], {
      show: () => mapping('In QA'),
    });
    expect(res.stdout).toContain('    [In QA] In QA');
    expect(res.stdout).toContain('      In QA \u2192 In QA  (In QA)');
  });
});

describe('workflow discover (#1966)', () => {
  it('prints a hostile Jira error and key inert', async () => {
    const res = await workflow(['discover', '--project', HOSTILE], {
      discover: async () => {
        throw new WorkflowDiscoveryError(HOSTILE);
      },
    });
    expect(res.code).toBe(1);
    expectInert(res.stdout);
  });

  it('prints a hostile key inert on success', async () => {
    const res = await workflow(['discover', '--project', HOSTILE], {
      discover: async () => mapping('x'),
    });
    expect(res.code).toBe(0);
    expectInert(res.stdout);
  });
});

describe('workflow init (#1966)', () => {
  it('prints hostile status names and project inert', async () => {
    const res = await workflow(
      [
        'init',
        '--project',
        HOSTILE,
        '--qa-passed',
        HOSTILE,
        '--in-qa',
        HOSTILE,
      ],
      { mappingPath: () => `/nowhere/${HOSTILE}.json`, write: () => {} },
    );
    expect(res.code).toBe(0);
    expectInert(res.stdout);
  });
});
