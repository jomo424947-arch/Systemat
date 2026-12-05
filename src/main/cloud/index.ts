/**
 * نقطة تصدير وتهيئة وحدة الخدمات السحابية والمزامنة لمنصة سيستمات (Systemat)
 */

export * from './env-loader';
export * from './supabase-client';
export * from './cloud-crypto';
export * from './license.service';
export * from './cloud-backup.service';
export * from './cloud-restore.service';
export * from './retry-queue.service';

import { loadCloudEnv } from './env-loader';
import { ensureCloudSession } from './supabase-client';
import { cloudBackupService } from './cloud-backup.service';
import { cloudRetryQueueService } from './retry-queue.service';
import { syncEngineService } from '../sync';
import { tenantAuthService } from '../services/tenant-auth.service';

/**
 * تهيئة الخدمات السحابية والمزامنة غير المتزامنة عند إقلاع التطبيق
 * تفشل بصمت وأمان تام إذا كان الجهاز أوفلاين دون إعاقة أي عملية بيع
 */
export async function initializeCloudFeatures(): Promise<void> {
  const config = loadCloudEnv();
  if (!config.isConfigured) {
    console.log('[Systemat Cloud] المتغيرات السحابية غير مضبوطة - النظام يعمل 100% أوفلاين');
    return;
  }

  console.log('[Systemat Cloud] جاري تهيئة الجلسة السحابية ومحرك المزامنة اللحظي...');

  // ربط خطافات التحقق الفوري والحذف عند الحظر بين محرك المزامنة وخدمة المتجر
  syncEngineService.setRevocationHooks({
    verifyAccess: () => tenantAuthService.verifyTenantAccessOnline(),
    onRevoked: (reason, message) => tenantAuthService.enforceRemoteRevocationAndWipe(reason, message),
  });

  // 1. فحص فوري للحظر/الحذف + استعادة الجلسة السحابية المشفرة وتحديث ملف المتجر
  try {
    const access = await tenantAuthService.verifyTenantAccessOnline();
    if (!access.allowed) {
      console.warn('[Systemat Cloud] تم رصد حساب محظور أو محذوف — تم مسح البيانات المحلية فوراً.');
      return;
    }

    const sessionInfo = await ensureCloudSession();
    if (sessionInfo.revoked) {
      await tenantAuthService.enforceRemoteRevocationAndWipe(
        sessionInfo.revokedReason || 'ACCOUNT_BANNED',
        sessionInfo.revokedMessage
      );
      return;
    }

    if (sessionInfo.authenticated) {
      const refreshed = await tenantAuthService.refreshTenantProfileOnline();
      if (refreshed) {
        console.log(
          `[Systemat Cloud] متجر متصل: ${refreshed.store_name} (${refreshed.business_type} | ${refreshed.subscription_status})`
        );
        syncEngineService.startRealtimeWatch(refreshed.id);
      }
      // 2. تشغيل دورة مزامنة أولية (Push + Pull)
      syncEngineService.syncNow().catch((err) => {
        console.warn('[Systemat Sync] تعذر المزامنة الأولية (أوفلاين):', err);
      });
    } else {
      console.log('[Systemat Cloud] لا توجد جلسة سحابية نشطة بعد أو الجهاز أوفلاين');
    }
  } catch (err) {
    console.warn('[Systemat Cloud] استمرار العمل بالوضع الأوفلاين:', err);
  }

  // 3. تشغيل عامل المزامنة والفحص الخلفي السريع (كل 15 ثانية + Realtime لحظي)
  try {
    syncEngineService.startBackgroundWorker(15000);
  } catch (err) {
    console.warn('[Systemat Sync] تعذر تشغيل عامل المزامنة الدوري:', err);
  }

  // 4. جدولة النسخ السحابي المشفر وطابور إعادة المحاولة
  try {
    cloudBackupService.setupAutoBackupScheduler();
    cloudRetryQueueService.startWorker();
  } catch (err) {
    console.warn('[Systemat Cloud] تعذر إعداد جدولة النسخ الاحتياطي:', err);
  }
}
