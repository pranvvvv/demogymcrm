/**
 * Test, deploy, check the live app, and put the previous version back if the check fails.
 * Cloudflare runs this for every merge to main: Workers & Pages > gymcrm > Settings > Build > Deploy command: npm run deploy
 */
import { spawnSync } from 'node:child_process';

const APP = (process.env.LIVE_URL || 'https://gymcrm.pranavdevlpr18.workers.dev').replace(/\/$/, '');
const run = (cmd, ...args) => spawnSync(cmd, args, { stdio: 'inherit' }).status === 0;
const CHECKS = [
  ['/', 200, 'GymOS'], ['/app', 200, 'app.js'], ['/app.js', 200, 'getData'], ['/api/health', 200, '"ok":true'],
  ['/api/me', 401, 'signed_out'], // the sign-in lock must be on
  ['/iclock/getrequest?SN=HEALTHCHECK', 403, 'not added'], // machines are heard, strangers are refused
];
async function broken() {
  for (const [path, status, text] of CHECKS) {
    const res = await fetch(APP + path, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(15000) }).catch((e) => ({ status: e.message, text: () => '' }));
    if (res.status !== status || !(await res.text()).includes(text)) return `${path} answered ${res.status}`;
  }
  return '';
}

if (!run('npm', 'test')) { console.error('Tests failed. Nothing was deployed.'); process.exit(1); }
if (!run('npx', 'wrangler', 'deploy')) process.exit(1);

let problem;
for (let i = 0; i < 6; i++) { // a new version can take a moment to reach every location
  await new Promise((r) => setTimeout(r, 5000));
  problem = await broken();
  if (!problem) { console.log('Live and healthy.'); process.exit(0); }
  console.log('Not healthy yet: ' + problem);
}
console.error('The new version is not healthy. Putting the previous one back.');
if (!run('npx', 'wrangler', 'rollback', '--yes', '--message', 'Automatic: ' + problem)) console.error('Rollback failed. Roll back by hand in Cloudflare > Deployments.');
process.exit(1);
