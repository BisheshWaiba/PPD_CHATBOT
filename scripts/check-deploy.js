// Does the site that is online behave?   npm run check:deploy -- https://your-site.vercel.app
//
// It only reads: nobody is signed in and nothing is created. Exit code 1 when something is wrong.
import { checkDeployment } from '../util/deployCheck.js';

const address = process.argv[2];

if (!/^https?:\/\//.test(address || '')) {
  console.error('Give the full address of the site: npm run check:deploy -- https://your-site.vercel.app');
  process.exitCode = 1;
} else {
  const results = await checkDeployment(address);
  for (const item of results) {
    console.log(`${item.ok ? 'ok    ' : 'FIX   '} ${item.title}`);
    if (item.detail && !item.ok) console.log(`       ${item.detail}`);
  }
  const wrong = results.filter(item => !item.ok).length;
  console.log(wrong ? `\n${wrong} to fix.` : '\nAll good.');
  process.exitCode = wrong ? 1 : 0;
}
