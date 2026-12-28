import { describe, expect, it } from 'vitest';

import {
  commandsOf,
  joinDir,
  type Command,
} from '../src/coverage-map/ci/shell.js';

describe('commandsOf (wildcat D5)', () => {
  it('splits on newlines, &&, ||, ; and |', () => {
    expect(
      commandsOf(
        'pnpm install\npnpm test && echo ok || exit 1; cat a | wc -l',
        '.',
      ),
    ).toEqual<Command[]>([
      { words: ['pnpm', 'install'], dir: '.' },
      { words: ['pnpm', 'test'], dir: '.' },
      { words: ['echo', 'ok'], dir: '.' },
      { words: ['exit', '1'], dir: '.' },
      { words: ['cat', 'a'], dir: '.' },
      { words: ['wc', '-l'], dir: '.' },
    ]);
  });

  it('follows cd for the rest of the script, from the step directory', () => {
    expect(
      commandsOf('cd apps/web && npx vitest run\ncd ../.. && jest', 'services'),
    ).toEqual([
      { words: ['vitest', 'run'], dir: 'services/apps/web' },
      { words: ['jest'], dir: 'services' },
    ]);
  });

  it('drops env assignments and wrappers so the runner is the first word', () => {
    expect(
      commandsOf('CI=1 xvfb-run --auto-servernum npx -y playwright test', '.'),
    ).toEqual([{ words: ['playwright', 'test'], dir: '.' }]);
    expect(commandsOf('pnpm exec vitest run', 'apps/web')).toEqual([
      { words: ['vitest', 'run'], dir: 'apps/web' },
    ]);
    expect(commandsOf('env NODE_ENV=test time yarn dlx jest', '.')).toEqual([
      { words: ['jest'], dir: '.' },
    ]);
  });

  it('joins a line continuation and unquotes words', () => {
    expect(
      commandsOf('npx playwright test \\\n  "e2e/login.spec.ts"', '.'),
    ).toEqual([
      { words: ['playwright', 'test', 'e2e/login.spec.ts'], dir: '.' },
    ]);
  });
});

describe('joinDir', () => {
  it.each([
    ['.', 'apps/web/', 'apps/web'],
    ['apps/web', '..', 'apps'],
    ['apps/web', '$GITHUB_WORKSPACE/console/admin', 'console/admin'],
    // Built so no string literal holds `${` (no-template-curly-in-string).
    ['apps/web', '$' + '{{ github.workspace }}', '.'],
    ['.', '/opt/app', '/opt/app'],
    ['.', '$ACME_DIR/x', '$ACME_DIR/x'],
  ])('%s + %s is %s', (base, sub, want) => {
    expect(joinDir(base, sub)).toBe(want);
  });
});
