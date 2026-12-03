/**
 * حارس الصلاحيات والجلسات المركزي لقنوات IPC (Central IPC Security Guard)
 * يضمن:
 * 1. وجود جلسة مصادقة نشطة قبل تنفيذ أي عملية حساسة
 * 2. رفض العمليات إذا كانت الشاشة مقفلة بالقفل التلقائي (AutoLock)
 * 3. التحقق من الصلاحية عبر rbacService (مع دعم رمز تفويض المدير لمرة واحدة overrideToken)
 * 4. التحقق الصارم من دور المالك أو المدير عند اللزوم
 */

import { Permission } from '../../shared/constants/permissions';
import { UserRole } from '../../shared/constants/roles';
import { SafeUser } from '../../shared/types/users.types';
import { sessionService } from '../services/session.service';
import { rbacService } from '../services/rbac.service';
import { autoLockService } from '../services/autolock.service';

export interface SecurityGuardOptions {
  allowWhenLocked?: boolean;
  overrideToken?: string;
  allowedRoles?: UserRole[];
}

/**
 * فحص الجلسة والقفل والصلاحية وإرجاع المستخدم الحالي الموثّق
 */
export function requireAuthAndPermission(
  permission?: Permission,
  options?: SecurityGuardOptions
): SafeUser {
  const currentUser = sessionService.getCurrentUser();
  if (!currentUser) {
    throw new Error('غير مصرح: يرجى تسجيل الدخول أولاً');
  }

  if (!options?.allowWhenLocked && autoLockService.getLockStatus()) {
    throw new Error('الشاشة مقفلة حالياً، يرجى إدخال رمز فك القفل للمتابعة');
  }

  if (options?.allowedRoles && options.allowedRoles.length > 0) {
    if (!options.allowedRoles.includes(currentUser.role)) {
      throw new Error('عذراً، هذه العملية محصورة بصلاحيات الإدارة العليا فقط');
    }
  }

  if (permission) {
    const auth = rbacService.authorize(permission, undefined, options?.overrideToken);
    if (!auth.allowed) {
      throw new Error(auth.reason || 'عذراً، لا تملك الصلاحية المطلوبة لتنفيذ هذا الإجراء');
    }
  }

  return currentUser;
}

/**
 * إخفاء حقول سعر التكلفة عن الكاشير في استجابات المنتجات والبحث
 */
export function stripCostForCashier<T>(data: T): T {
  const role = sessionService.getCurrentRole();
  if (role !== 'cashier' || !data) {
    return data;
  }

  const sanitizeProduct = (prod: any): any => {
    if (!prod || typeof prod !== 'object') return prod;
    const copy = { ...prod };
    if (Array.isArray(copy.variants)) {
      copy.variants = copy.variants.map((v: any) => {
        const vCopy = { ...v };
        delete vCopy.cost_price;
        if (Array.isArray(vCopy.batches)) {
          vCopy.batches = vCopy.batches.map((b: any) => {
            const { unit_cost: _hidden, ...rest } = b;
            return rest;
          });
        }
        return vCopy;
      });
    }
    if (copy.variant && typeof copy.variant === 'object') {
      const vCopy = { ...copy.variant };
      delete vCopy.cost_price;
      if (Array.isArray(vCopy.batches)) {
        vCopy.batches = vCopy.batches.map((b: any) => {
          const { unit_cost: _hidden, ...rest } = b;
          return rest;
        });
      }
      copy.variant = vCopy;
    }
    return copy;
  };

  if (Array.isArray(data)) {
    return data.map(sanitizeProduct) as unknown as T;
  }
  return sanitizeProduct(data) as T;
}
