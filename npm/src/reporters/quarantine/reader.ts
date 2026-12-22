// The quarantine ledger's rows, read by canary-katana's own reader (#1321).
// Apart from quarantine.ts, which tags results, so neither file pulls in the
// other's dependencies.
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { errText } from "../ingest/transport.js";

const KATANA_LEDGER = ["agents", "skills", "claude-code", "canary-katana", "scripts", "ledger.mjs"];

/**
 * katana's own reader, never a copy: `load()` is also where a v1 `ticket`
 * migrates onto `issue`, so a second parser would drift exactly there. It is
 * `<pkg>/agents/skills` in the published package (staged by build-engine,
 * #757) and `<repo>/agents/skills` in a checkout. A checkout (a `.git` beside
 * the package) tries the repo first: its staged copy is gitignored and goes
 * stale between builds, silently shadowing edits to the source (#1588).
 */
function katanaLedgerModule(): string {
  const pkg = path.resolve(__dirname, "../../..");
  const repo = path.dirname(pkg);
  for (const root of fs.existsSync(path.join(repo, ".git")) ? [repo, pkg] : [pkg, repo]) {
    const candidate = path.join(root, ...KATANA_LEDGER);
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("canary-katana's ledger reader (agents/skills/claude-code/canary-katana) is not installed.");
}

/**
 * The ledger's rows, or a throw. katana's `load()` reads a missing file as an
 * empty ledger, which here would turn a typo'd path into "nothing is
 * quarantined", so absence is checked first.
 */
export async function loadLedgerRows<Row>(file: string): Promise<Row[]> {
  if (!fs.existsSync(file)) throw new Error(`quarantine ledger ${file} not found.`);
  if (!fs.statSync(file).isFile()) throw new Error(`quarantine ledger ${file} is not a file.`);
  try {
    const katana = (await import(pathToFileURL(katanaLedgerModule()).href)) as {
      load(filePath: string): { entries: Row[] };
    };
    return katana.load(file).entries;
  } catch (err) {
    throw new Error(`cannot read the quarantine ledger: ${errText(err)}`);
  }
}
