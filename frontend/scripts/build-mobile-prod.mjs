import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const rawOrigin = process.env.PARTEPRO_MOBILE_API_ORIGIN?.trim();
const origin = rawOrigin && URL.parse(rawOrigin);
if (
  !origin ||
  origin.protocol !== 'https:' ||
  origin.username ||
  origin.password ||
  origin.pathname !== '/' ||
  origin.search ||
  origin.hash
) {
  console.error('Define PARTEPRO_MOBILE_API_ORIGIN con un origen HTTPS, sin ruta ni credenciales.');
  process.exit(1);
}

const require = createRequire(import.meta.url);
const definition = 'PARTEPRO_MOBILE_API_BASE_URL=' + JSON.stringify(origin.origin + '/api/v1');
const result = spawnSync(
  process.execPath,
  [
    require.resolve('@angular/cli/bin/ng.js'),
    'build',
    '--configuration=production,mobile-prod',
    '--define',
    definition,
  ],
  { stdio: 'inherit' },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
