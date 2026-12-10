// Check the tracked working tree before changes are merged. Report paths only.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const privateFile =
  /(?:^|\/)(?:\.env(?:\.[^/]+)?|[^/]+\.(?:env|key|pem|p12|pfx)|google-client\.json|client_secret[^/]*\.json|data\.json(?:\.tmp)?|octet-collector\.js(?:\.sri)?|octet-edge(?:-linux-[^/]+)?)$/i;
const credential =
  /octet_(?:live|read)_v4\.public\.[A-Za-z0-9_-]{20,}|-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|GOCSPX-[\w-]{16,}|github_pat_[\w]{25,}|gh[pousr]_[\w]{25,}/;
for (const file of files) {
  if (
    !lstatSync(file).isFile() ||
    file.startsWith('.local/') ||
    privateFile.test(file) ||
    credential.test(readFileSync(file).toString('latin1'))
  ) {
    console.error(`Review sensitive file or credential in ${file}`);
    process.exitCode = 1;
  }
}
