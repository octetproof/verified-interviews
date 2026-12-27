// Print the page loads counted by lib/pageloads.mjs, newest day first.
//   node scripts/pageloads.mjs [FILE]
import { existsSync, readFileSync } from 'node:fs';

const file = process.argv[2] ?? '/var/lib/verified-interviews/pageloads.json';
const days = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
if (!Object.keys(days).length) console.log('No page loads counted yet.');
for (const day of Object.keys(days).sort().reverse()) {
  for (const [page, sites] of Object.entries(days[day])) {
    const from = Object.entries(sites).sort((a, b) => b[1] - a[1]);
    const total = from.reduce((n, [, c]) => n + c, 0);
    console.log(
      `${day}  ${page.padEnd(8)} ${String(total).padStart(5)}  ${from.map(([s, c]) => `${s} ${c}`).join(', ')}`,
    );
  }
}
