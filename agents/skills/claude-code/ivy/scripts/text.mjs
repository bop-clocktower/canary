// text -- canary-ivy's clamp, bound to the shared hardening module.
//
// Test names, file paths, fixture bodies, coverage keys and history fields are
// text a hostile branch controls. Every one passes through `plain` (JSON,
// terminal) or `md` (Markdown) from lib/hardening/text.mjs (ADR 0051, #1906),
// which owns the character policy. This file only fixes ivy's own default
// clamp, 160 code points, as ADR 0051 asks: a skill passes its clamp, it does
// not copy the escaper.

import {
  md as sharedMd,
  plain as sharedPlain,
} from '../../../lib/hardening/text.mjs';

/** Default clamp, in code points. */
export const MAX_TEXT = 160;

/**
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export const plain = (value, max = MAX_TEXT) => sharedPlain(value, max);

/**
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export const md = (value, max = MAX_TEXT) => sharedMd(value, max);
