import type { CapacitorConfig } from '@capacitor/cli';

const isDebugBuild = process.env['CAPACITOR_DEBUG'] === 'true';

const config: CapacitorConfig = {
  appId: isDebugBuild ? 'com.partepro.app' : 'com.partenova.app',
  appName: 'ParteNova',
  webDir: 'dist/partenova-frontend/browser',
  server: {
    androidScheme: 'https',
    cleartext: isDebugBuild,
  },
  android: {
    allowMixedContent: isDebugBuild,
  },
};

export default config;
