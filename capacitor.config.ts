import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.systemat.platform',
  appName: 'Systemat',
  webDir: 'dist',
  backgroundColor: '#EFF1F4',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#EFF1F4',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
