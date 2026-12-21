// A `node --test` reporter that writes JUnit XML with a file on every test.
//
// Node's built-in `junit` reporter leaves the file out, so `canary history
// record` stores rows nobody can place and `canary-starling` leaves the whole
// run out of the QA site (#1151). Use it as
// `node --test --test-reporter=<this file> --test-reporter-destination=<xml>`.
//
// A failure carries no message: the site that reads this is public.

import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ESCAPES[c]);

function outcome(type, data) {
  // A todo may fail without failing the run, so it is not a failure here.
  if (data.skip !== undefined || data.todo !== undefined) return '<skipped/>';
  return type === 'test:fail' ? '<failure/>' : '';
}

function testcase(type, data, parents) {
  const attrs = {
    ...(parents.length ? { classname: parents.join(' > ') } : {}),
    name: data.name,
    file: relative(REPO_ROOT, data.file ?? data.name),
    time: ((data.details?.duration_ms ?? 0) / 1000).toFixed(6),
  };
  const text = Object.entries(attrs).map(([k, v]) => `${k}="${escape(v)}"`);
  return `<testcase ${text.join(' ')}>${outcome(type, data)}</testcase>\n`;
}

/**
 * A name seen twice in one file is two tests: node has no retries. Readers of
 * JUnit take a repeat for a retry, which would hide the first one's failure.
 */
function uniqueNames() {
  const seen = new Map();
  return ({ file, name }, parents) => {
    const key = JSON.stringify([file, ...parents, name]);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n === 1 ? name : `${name} (${n})`;
  };
}

/** The reporter itself: node passes the run's events and writes what it yields. */
export default async function* nodeJunitReporter(events) {
  yield '<?xml version="1.0" encoding="utf-8"?>\n<testsuites>\n';
  // Names of the tests and suites now open, by nesting. A result arrives after
  // its children, so its parents are whatever is still open above it.
  const open = [];
  const unique = uniqueNames();
  for await (const { type, data } of events) {
    if (type === 'test:start') {
      open.length = data.nesting;
      open.push(data.name);
    } else if (type === 'test:pass' || type === 'test:fail') {
      // A suite is the sum of its tests, unless it was skipped whole.
      if (data.details?.type === 'suite' && data.skip === undefined) continue;
      const parents = open.slice(0, data.nesting);
      yield testcase(type, { ...data, name: unique(data, parents) }, parents);
    }
  }
  yield '</testsuites>\n';
}
