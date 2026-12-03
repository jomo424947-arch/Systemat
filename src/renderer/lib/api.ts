/**
 * غلاف الواجهة البرمجية (Type-safe client API wrapper)
 * - في بيئة سطح المكتب (Electron): يستخدم window.electron المحقون من Preload مباشرة
 * - في بيئة الويب (PWA) والأندرويد (Capacitor APK): يقوم تلقائياً بتفعيل الجسر السحابي/المحلي webBridge
 */

import type { ElectronAPI } from '../../preload';
import { createWebElectronBridge } from './webBridge';

declare global {
  interface Window {
    electron: ElectronAPI;
  }
}

if (typeof window !== 'undefined' && !(window as any).electron) {
  (window as any).electron = createWebElectronBridge();
}

export const api: ElectronAPI =
  typeof window !== 'undefined' ? window.electron : ({} as ElectronAPI);
