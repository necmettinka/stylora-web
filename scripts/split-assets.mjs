import { readFile, writeFile, unlink } from 'node:fs/promises';
const paths = JSON.parse(await readFile(new URL('../src/offline/split-assets.json', import.meta.url), 'utf8'));

for (const path of paths) {
  const file = 'dist' + path;
  const data = await readFile(file);
  const middle = Math.ceil(data.length / 2);
  await writeFile(file + '.part0', data.subarray(0, middle));
  await writeFile(file + '.part1', data.subarray(middle));
  await unlink(file);
}
