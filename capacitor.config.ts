import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.systemat.platform',
  appName: 'Systemat',
  webDir: 'dist',
  backgroundColor: '#EFF2F5',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#EFF2F5',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
