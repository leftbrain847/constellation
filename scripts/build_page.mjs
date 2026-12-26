#!/usr/bin/env node
// Inlines every local script into one self-contained page: dist/constellation.html. No dependencies.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export function build(root = ROOT) {
  return readFileSync(join(root, 'index.html'), 'utf8').replace(/<script src="([^"]+)"><\/script>/g, (_, src) => {
    const code = readFileSync(join(root, src), 'utf8');
    if (/<\/script/i.test(code)) throw new Error(`${src} contains a closing script tag`);
    return `<script>\n${code}\n</script>`;
  });
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  mkdirSync(join(ROOT, 'dist'), { recursive: true });
  const out = join(ROOT, 'dist', 'constellation.html');
  writeFileSync(out, build());
  console.log(out);
}
