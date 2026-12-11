import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const publicEnv = new Set(['.env.example', '.env.production.example', 'backend/.env.example']);
const publicSql = 'infra/mariadb/init.sql';
const excludedPaths = /(^|\/)(?:SCOPE\.md|entrega-local|backups|vendor|node_modules|dist|\.auth)(?:\/|$)|\.(?:apk|aab|pem|key|p12|jks|keystore|sql(?:\.gz)?)$/i;
const excludedValues = /(?:A[KS]IA[A-Z0-9]{16}|-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|APP_KEY=base64:[A-Za-z0-9+/]{40,}|X-Amz-Signature=[0-9a-f]{64}|https?:\/\/[^/\s]+\.sslip\.io)/i;
const binary = /\.(?:png|jpe?g|webp|ico|jar)$/i;
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
  encoding: 'utf8',
}).split('\0').filter(Boolean);
const flagged = [];

for (const file of files) {
  if ((!publicEnv.has(file) && /(^|\/)\.env(?:\.|$)/i.test(file))
      || (file !== publicSql && excludedPaths.test(file))
      || (!binary.test(file) && excludedValues.test(readFileSync(file, 'utf8')))) {
    flagged.push(file);
  }
}

if (files.length === 0 || flagged.length > 0) {
  throw new Error('Revisa los archivos de la entrega: ' + flagged.join(', '));
}

console.log('Árbol público revisado: ' + files.length + ' archivos.');
