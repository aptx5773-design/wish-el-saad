import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'firebase-public');
if (output !== path.join(root, 'firebase-public')) throw new Error('Invalid Hosting output path');

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ['index.html', 'style.css', 'menu.js', 'image-credits.html']) {
  const source = path.join(root, file);
  if (!(await stat(source)).isFile()) throw new Error(`Missing Hosting source: ${file}`);
  await cp(source, path.join(output, file));
}
await cp(path.join(root, 'public/images'), path.join(output, 'images'), { recursive: true });
await rm(path.join(output, 'images/image-manifest.json'), { force: true });
await rm(path.join(output, 'images/مصادر-الصور.txt'), { force: true });
console.log('Prepared Firebase Hosting files in firebase-public/.');
