#!/usr/bin/env node
/**
 * Prints prunerr.json with each hook's code inline (`scriptContent`) instead of
 * a path into the catalog (`script`), for pasting into HexOS's Custom Install
 * before the script is in the catalog. See README.md.
 */
import { readFileSync } from 'node:fs';

const here = (path) => new URL(path, import.meta.url);
const script = JSON.parse(readFileSync(here('./prunerr.json'), 'utf8'));
for (const hook of script.hooks ?? []) {
  if (typeof hook.script !== 'string') continue;
  hook.scriptContent = readFileSync(here(`./${hook.script}`), 'utf8');
  delete hook.script;
}
process.stdout.write(`${JSON.stringify(script, null, 2)}\n`);
