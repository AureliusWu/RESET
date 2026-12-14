import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

// The Web ZIP takes the entire dist directory. Check the directory and the
// manifest in both directions before trusting any declared asset or worker.
export async function verifyReleaseInventory(dist, files) {
  if (!Array.isArray(files) || files.length === 0) throw new Error('Missing release file inventory');
  const pending = new Map();
  for (const file of files) {
    if (typeof file?.name !== 'string' || !file.name) throw new Error('Invalid release file name');
    if (pending.has(file.name)) throw new Error(`Duplicate release entry: ${file.name}`);
    pending.set(file.name, file);
  }

  const verified = new Set();
  for (const entry of await readdir(dist, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = relative(dist, path).split(sep).join('/');
    if (!entry.isFile()) throw new Error(`Unexpected release entry: ${name}`);
    if (name === 'build-manifest.json') continue; // The manifest cannot hash itself.
    const record = pending.get(name);
    if (!record) throw new Error(`Unlisted release file: ${name}`);

    const digest = createHash('sha256');
    let size = 0;
    for await (const chunk of createReadStream(path)) {
      size += chunk.length;
      digest.update(chunk);
    }
    if (record.size !== size || record.sha256 !== digest.digest('hex')) {
      throw new Error(`Release size or SHA-256 mismatch: ${name}`);
    }
    pending.delete(name);
    verified.add(name);
  }
  if (pending.size) throw new Error(`Missing release file: ${pending.keys().next().value}`);
  return verified;
}
