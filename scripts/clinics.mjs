import { parseEnv } from 'node:util';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const base = new URL(process.argv[2]);
assert(['localhost','127.0.0.1'].includes(base.hostname) || base.protocol === 'https:');
const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = parseEnv(readFileSync('.env.local','utf8'));
const headers = { 'Content-Type': 'application/json' };
async function call(path, data, extra) {
  const response = await fetch(new URL(path, base), {
    method: data ? 'POST' : 'GET', body: JSON.stringify(data), headers: {...headers, ...extra}, redirect:'error'
  });
  assert(response.ok, path + ' HTTP ' + response.status);
  return response;
}
const login = await call('/api/auth/login', {email, password});
headers.cookie = login.headers.get('set-cookie').split(';')[0];
console.log('Login', login.status);
mkdirSync('qa-results',{recursive:true});
for (const [site, businessName] of [['delandsmiles.com','DeLand Smiles'],['woodlanddentalcarefl.com','Woodland Dental Care'],['battendental.com','Batten Dental']]) {
  const r = await call('/api/audits',{url:'https://'+site,businessName},{accept:'application/x-ndjson'});
  const events = (await r.text()).trim().split('\n').map(line=>JSON.parse(line));
  const {id,slug,type} = events.at(-1);
  assert.equal(type,'done');
  const path = '/api/audits/'+id;
  const initial = await (await call(path)).json();
  assert.equal(initial.speedState,'pending');
  await call(path+'/speed',{});
  const audit = await (await call(path)).json();
  console.log(site, slug, events.length, initial.speedState, audit.speedState, audit.checks.map(c=>c.id+'='+c.status));
  writeFileSync('qa-results/'+site+'.json',JSON.stringify({events,audit},null,2));
  if (audit.speedState !== 'done') process.exitCode = 1;
}
