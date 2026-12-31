/**
 * Turns one repo Markdown file into a Starlight page: frontmatter in, H1 out,
 * relative links pointed at the site or at GitHub.
 */
import { posix } from 'node:path';

const REPO = 'https://github.com/bop-clocktower/canary';
const FRONTMATTER = /^---\n[\s\S]*?\n---\n/;
const FENCE_OPEN = /^\s*(`{3,}|~{3,})/;

// Inline code comes first, so a link shown as an example is left alone.
const TOKENS =
  /(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)|(\]\()([^)\s]+)|^( {0,3}\[[^\]\n]+\]:\s+)(\S+)/gm;

/** Splits into runs of prose and fenced code, keeping every line. */
function splitFences(markdown) {
  const runs = [{ code: false, lines: [] }];
  let fence = null;
  for (const line of markdown.split('\n')) {
    const mark = FENCE_OPEN.exec(line)?.[1];
    if (!fence && mark) {
      fence = mark;
      runs.push({ code: true, lines: [line] });
      continue;
    }
    runs.at(-1).lines.push(line);
    const closes = fence && mark?.startsWith(fence) && line.trim() === mark;
    if (closes) {
      fence = null;
      runs.push({ code: false, lines: [] });
    }
  }
  return runs.map(({ code, lines }) => ({ code, text: lines.join('\n') }));
}

/**
 * `urls` maps a published file to its address on the site. `kindOf` answers
 * 'file', 'dir' or null for a repo path.
 */
export function convertPage(markdown, page, { urls, kindOf }) {
  const problems = [];

  const resolve = (target) => {
    if (/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(target)) return target;
    const [path, hash] = target.split('#');
    const file = posix
      .join(posix.dirname(page.src), decodeURI(path))
      .replace(/\/$/, '');
    const anchor = hash === undefined ? '' : `#${hash}`;
    const url = urls.get(file);
    if (url) return url + anchor;
    const kind = file.startsWith('..') ? null : kindOf(file);
    if (!kind) {
      problems.push(`${page.src}: ${target} is not in the repo`);
      return target;
    }
    return `${REPO}/${kind === 'dir' ? 'tree' : 'blob'}/main/${file}${anchor}`;
  };

  const body = splitFences(markdown.replace(FRONTMATTER, ''))
    .map(({ code, text }) =>
      code
        ? text
        : text.replace(TOKENS, (all, _ticks, open, inline, label, ref) => {
            if (open) return open + resolve(inline);
            if (label) return label + resolve(ref);
            return all;
          }),
    )
    .join('\n');

  // Starlight prints the title, so the file's own heading would be a second one.
  const withoutTitle = body.replace(/^\s*# .*\n+/, '');
  if (withoutTitle === body)
    problems.push(`${page.src}: does not start with a # heading`);
  if (problems.length) throw new Error(problems.join('\n'));

  const frontmatter = {
    title: page.title,
    description: page.about,
    editUrl: `${REPO}/edit/main/${page.src}`,
  };
  // A JSON string is a valid YAML string.
  const yaml = Object.entries(frontmatter)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join('\n');
  const note = page.newerThan
    ? `:::note\nThis needs a version of Canary newer than ${page.newerThan}.\n:::\n\n`
    : '';
  return `---\n${yaml}\n---\n\n${note}${withoutTitle}`;
}
