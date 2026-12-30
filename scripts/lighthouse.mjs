import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const url = new URL(process.argv[2]);
assert(/^\/r\/(compare\/)?[\w-]{22}$/.test(url.pathname));
mkdirSync('qa-results', {recursive:true});
for (const mode of ['mobile','desktop']) {
  const file = 'qa-results/'+mode+'.json';
  const result = spawnSync(process.execPath, [
    'node_modules/lighthouse/cli/index.js',url.href,'--quiet','--output=json','--output-path='+file,
    '--only-categories=performance,accessibility',
    // CHROME_DEBUG_PORT: attach to a Chrome you started yourself with --remote-debugging-port (needed where
    // Lighthouse cannot launch Chrome, such as this project's sandbox; see docs/lighthouse.md).
    ...(process.env.CHROME_DEBUG_PORT ? ['--port='+process.env.CHROME_DEBUG_PORT] : ['--chrome-flags=--headless']),
    ...(mode==='desktop' ? ['--preset=desktop'] : [])
  ], {stdio:'inherit',env:{...process.env,CHROME_PATH:chromium.executablePath()}});
  assert.equal(result.status,0);
  const report = JSON.parse(readFileSync(file,'utf8'));
  assert(!report.runtimeError && report.finalDisplayedUrl===url.href);
  for (const key of ['performance','accessibility']) {
    const score = Math.round(report.categories[key].score*100);
    console.log(mode,key,score);
    if(score<90) process.exitCode=1;
  }
}
