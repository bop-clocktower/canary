/**
 * `canary company-knowledge show` prints every field of `.canary/company.json`
 * (#2000, phase 2 of #1966): repository text, so each is planted with the
 * hostile value and must print inert. A normal value prints unchanged.
 */
import { describe, expect, it } from 'vitest';

import { Brand, CompanyKnowledge } from '../src/core/company-knowledge.js';
import { invokeCanary } from './canary-cli-testkit.js';
import { HOSTILE, expectInert } from './hostile-text-testkit.js';

const show = async (ck: CompanyKnowledge): Promise<string> => {
  const res = await invokeCanary(['company-knowledge', 'show'], {
    deps: { loadCompanyKnowledge: () => ck },
  });
  return `${res.stdout}\n${res.stderr}`;
};

describe('company-knowledge show (#2000)', () => {
  it('prints every hostile field inert', async () => {
    const list = [HOSTILE, 'B'];
    const out = await show(
      new CompanyKnowledge({
        confluence_spaces: list,
        jira_projects: list,
        internal_doc_urls: list,
        internal_domains: list,
        mcp_servers: list,
        claude_code_skills: list,
        dashboard_url: HOSTILE,
        otel_exporter_endpoint: HOSTILE,
        notes: HOSTILE,
        brand: new Brand({ company_name: HOSTILE }),
        warnings: [HOSTILE],
        sources: list,
        error: HOSTILE,
      }),
    );
    expect(out).toContain('Brand:');
    expectInert(out);
  });

  it('prints a hostile load error inert', async () => {
    expectInert(await show(new CompanyKnowledge({ error: HOSTILE })));
  });

  it('prints normal values unchanged', async () => {
    const out = await show(
      new CompanyKnowledge({ jira_projects: ['QA', 'PROJ'], notes: 'n b' }),
    );
    expect(out).toContain('Jira projects:     QA, PROJ');
    expect(out).toContain('Notes: n b');
  });
});
