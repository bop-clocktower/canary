/**
 * The ingest reporter's `::warning` cannot be forged by the server (#1963).
 *
 * The Actions runner reads every stdout line that starts with `::` as a
 * workflow command. The reporter quotes the ingest server's response body in
 * its warning, so a body holding `\n::error::forged` used to start a second
 * command in the consumer's CI, and ESC or bidi text reached the log raw.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const transport = require('../../dist/reporters/ingest/transport.js');

const FORGE = '\n::error::forged\r\n::notice title=x::y \u001b[2J\u202e';

let logs, realLog, realFetch, realEnv;
beforeEach(() => {
  logs = [];
  realLog = console.log;
  realFetch = globalThis.fetch;
  realEnv = process.env.GITHUB_ACTIONS;
  console.log = (...a) => logs.push(a.join(' '));
  process.env.GITHUB_ACTIONS = 'true';
});
afterEach(() => {
  console.log = realLog;
  globalThis.fetch = realFetch;
  if (realEnv === undefined) delete process.env.GITHUB_ACTIONS;
  else process.env.GITHUB_ACTIONS = realEnv;
});

const commands = () =>
  logs
    .join('\n')
    .split(/\r\n|\r|\n/)
    .filter((l) => l.startsWith('::'));

const CFG = { url: 'https://ingest.test', token: 't', retryDelaysMs: [] };

describe('ingest transport annotation', () => {
  it('a rejected push whose body forges commands emits exactly one', async () => {
    globalThis.fetch = async () => new Response(FORGE, { status: 400 });
    const ok = await transport.push(CFG, { results: [] });
    assert.equal(ok, false);
    const cmds = commands();
    assert.equal(cmds.length, 1, logs.join('\n'));
    assert.match(cmds[0], /^::warning title=canary ingest::push rejected/);
    assert.doesNotMatch(logs.join(''), /[\r\u001b\u202e]/);
  });

  it('a duplicate answer with a hostile id emits one inert command', async () => {
    const body = { id: `9${FORGE}`, duplicate: true, result_count: 5 };
    globalThis.fetch = async () => Response.json(body);
    await transport.push(CFG, { results: [] });
    assert.equal(commands().length, 1, logs.join('\n'));
    assert.doesNotMatch(logs.join(''), /[\r\u001b\u202e]/);
  });

  it('escapes the runner metacharacters % in the message', () => {
    transport.warn('100% done', { GITHUB_ACTIONS: 'true' });
    assert.equal(logs[0], '::warning title=canary ingest::100%25 done');
  });

  it('an ordinary warning reads as before', () => {
    transport.warn('run 7 was a duplicate.', { GITHUB_ACTIONS: 'true' });
    assert.equal(
      logs[0],
      '::warning title=canary ingest::run 7 was a duplicate.',
    );
    assert.equal(logs[1], '\ncanary ingest: WARNING — run 7 was a duplicate.');
  });
});
