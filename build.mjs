import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const [page, css, engine, fixtures, replay, app] = await Promise.all([
  'web/page.html', 'web/style.css', 'src/engine.mjs', 'src/scenarios.mjs', 'src/replay.mjs', 'web/app.mjs',
].map(read));
const script = '\n"use strict";\n' + [engine, fixtures, replay, app].map(source =>
  source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '').trim(),
).join('\n\n') + '\n';
if (/<\/script/i.test(script)) throw new Error('Unexpected closing script tag in the demo source');
const hash = createHash('sha256').update(script).digest('base64');
const result = page.replace('SCRIPT_HASH', () => hash)
  .replace('/* LAB_STYLE */', () => css.trim())
  .replace('/* LAB_SCRIPT */', () => script);
await writeFile(new URL('index.html', import.meta.url), result.replace(/\r\n/g, '\n'));
console.log('Built standalone index.html');
