/**
 * Reads the example tables in examples/README.md, so the site and the repo
 * show the same list.
 */
const ROW =
  /^\|\s*\[([^\]]+)\]\(([^)]+?)\/?\)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$/;

/** @returns {{name: string, path: string, type: string, framework: string, about: string}[]} */
export function readExamples(markdown) {
  const examples = markdown.split('\n').flatMap((line) => {
    const row = ROW.exec(line);
    if (!row) return [];
    const [, name, path, type, framework, about] = row;
    return [{ name, path, type, framework, about: about.replaceAll('`', '') }];
  });
  if (examples.length === 0)
    throw new Error('examples/README.md has no example table rows');
  return examples;
}
