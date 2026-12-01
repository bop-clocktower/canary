/*
 * #1741: structured shapes the run rules miss -- a secret too short for BARE,
 * split below its threshold by a `/`, or read as an email (which leaked the
 * user name of `user:pw@host`). Byte-for-byte with the history redactor
 * (ts/src/util/redact.ts; ts/test/redact-parity.test.ts). Each pattern starts
 * at a fixed literal or behind a lookbehind and its classes do not overlap,
 * so every one stays linear (CWE-1333). A module of its own so redact.ts
 * stays under the perf file-length threshold; redactText applies it.
 */
/** A PEM private key, END line optional: a cut can drop it (body is no `-`). */
const PEM =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[A-Za-z0-9+/=\s\\]*(?:-----END [A-Z0-9 ]*PRIVATE KEY-----)?/g;
/** `scheme://user:pw@`, either side possibly empty; host and port are kept. */
const USERINFO =
  /(?<![A-Za-z0-9+.-])([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^\s/?#@:]*:[^\s/?#@]*@/g;
/** `key=value` for a key that only ever carries a secret. */
const SECRET_PARAM =
  /(?<![A-Za-z0-9])((?:access|refresh|id)_token|client_secret|api_?key|passw(?:or)?d)=(["']?)[^\s&#;,'"<>]+/gi;
const BEARER = /(?<![A-Za-z0-9_-])(Bearer\s+)([A-Za-z0-9._~+/-]+=*)/gi;
const AWS_KEY_ID = /(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])/g;
/** Exactly 40 base64 characters: an AWS secret access key. */
const AWS_SECRET = /(?<![A-Za-z0-9/+=])[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+=])/g;
const HAS_DIGIT = /[0-9]/;
const MIXED_CASE_DIGIT = /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])/;

/** `Bearer undefined` stays readable; anything with a digit, or long, goes. */
const bearer = (m: string, head: string, tok: string): string =>
  HAS_DIGIT.test(tok) || tok.length >= 20 ? `${head}<token>` : m;

/** Only a `/`-split run: one without `/` is BARE's, a path has no mix. */
const awsSecret = (m: string): string =>
  m.includes('/') &&
  !m.startsWith('/') &&
  !m.endsWith('/') &&
  !m.includes('//') &&
  MIXED_CASE_DIGIT.test(m)
    ? '<token>'
    : m;

export function redactShapes(text: string): string {
  return text
    .replace(PEM, '<token>')
    .replace(USERINFO, '$1<token>@')
    .replace(SECRET_PARAM, '$1=$2<token>')
    .replace(BEARER, bearer)
    .replace(AWS_KEY_ID, '<token>')
    .replace(AWS_SECRET, awsSecret);
}
