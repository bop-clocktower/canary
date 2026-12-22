// feed -- read and validate the canary.site/1 feed canary-barda builds from
// (#1151 phase 3b). An unreadable or invalid feed is a refusal, never a
// partial build.

import fs from 'node:fs';

import { validateText } from '../../../lib/contracts/document.mjs';
import {
  jsonErrorReason,
  systemErrorReason,
} from '../../../lib/hardening/errors.mjs';

/** {text, error}: a file's text, or why it cannot be read. */
export function readText(file) {
  try {
    // The validator accepts a byte order mark; JSON.parse does not.
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return { text, error: null };
  } catch (exc) {
    return {
      text: '',
      error: `cannot read ${file}: ${systemErrorReason(exc)}`,
    };
  }
}

/**
 * {value, error}: a file's parsed JSON, or why not. The reason never quotes
 * the file's bytes, which a Node 22 parse message does (#1965).
 */
export function readJson(file) {
  const { text, error } = readText(file);
  if (error) return { value: null, error };
  try {
    return { value: JSON.parse(text), error: null };
  } catch (exc) {
    return {
      value: null,
      error: `${file} is not JSON: ${jsonErrorReason(exc)}`,
    };
  }
}

/** {doc, errors}: doc is null when the feed is unreadable or invalid. */
export function readFeed(file) {
  const { text, error } = readText(file);
  if (error) return { doc: null, errors: [error] };
  const v = validateText(text, { layer: 'site' });
  if (!v.valid)
    return {
      doc: null,
      errors: v.errors.map((e) => `${e.path}: ${e.message}`),
    };
  return { doc: JSON.parse(text), errors: [] };
}
