import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const out = 'out';
async function listFiles(directory) {
  const files = [];
  for (const entry of await readdir(join(out, directory), { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) files.push(...await listFiles(path));
    else if (entry.isFile() && !path.endsWith('.map')) files.push(path);
  }
  return files;
}

const files = ['index.html', 'icon.svg', 'manifest.webmanifest',
  ...await listFiles('_next/static'), ...await listFiles('plates')].sort();
const template = await readFile('public/sw.js', 'utf8');
const hash = createHash('sha256').update(template);
for (const path of files) hash.update(path).update(await readFile(join(out, path)));
const revision = hash.digest('hex').slice(0, 20);
const urls = files.map(path => path === 'index.html' ? './' : path.split('/').map(encodeURIComponent).join('/'));
const worker = template.replace('__EXPORT_REVISION__', revision)
  .replace(/\/\* EXPORTED_FILES \*\/ \[[^\n]*\]/, JSON.stringify(urls));
await writeFile(join(out, 'sw.js'), worker);
console.log(`Prepared offline workspace: ${files.length} files, revision ${revision}`);
