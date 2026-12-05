/**
 * خدمة التحقق من الصلاحيات والرقابة وتفويض المدير المؤقت (RBAC & Override Token Service)
 * - تطبق مصفوفة الصلاحيات بدقة وتمنع إلغاء الفواتير المحفوظة أو تجاوز الصلاحيات غير القابلة للتفويض
 * - تصدر رمز تفويض مؤقت لمرة واحدة (One-Time Override Token) صالح لـ 90 ثانية ومربوط بالمستخدم والصلاحية
 * - تفحص تجميد الحساب (locked_until) وتسجل المحاولات الفاشلة لمنع تخمين رمز الـ PIN
 */

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import { Permission, hasPermission, getRequiredOverride, PERMISSIONS } from '../../shared/constants/permissions';
import { UserRole } from '../../shared/constants/roles';
import { sessionService, SessionService } from './session.service';
import { auditService as globalAuditService, AuditService } from './audit.service';
import { authService as globalAuthService, AuthService } from './auth.service';

export interface AuthorizationResult {
  allowed: boolean;
  reason?: string;
  requiredOverride?: 'manager_pin' | 'owner_pin' | null;
}

interface OverrideGrant {
  token: string;
  permission: Permission;
  actorUserId: number | null;
  authorizerId: number;
  authorizerUsername: string;
  expiresAt: number;
}

export class RbacService {
  private db?: Database.Database;
  private sessionService: SessionService;
  private auditService: AuditService;
  private authService: AuthService;
  private activeGrants = new Map<string, OverrideGrant>();

  constructor(
    db?: Database.Database,
    session?: SessionService,
    audit?: AuditService,
    auth?: AuthService
  ) {
    this.db = db;
    this.sessionService = session ?? sessionService;
    this.auditService = audit ?? (db ? new AuditService(db) : globalAuditService);
    this.authService = auth ?? (db ? new AuthService(db, this.auditService) : globalAuthService);
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  private pruneExpiredGrants(): void {
    const now = Date.now();
    for (const [key, grant] of this.activeGrants.entries()) {
      if (grant.expiresAt <= now) {
        this.activeGrants.delete(key);
      }
    }
  }

  /**
   * استهلاك تفويض المدير/المالك المؤقت الصالح لنفس المستخدم ونفس الصلاحية (أو عبر توكن صريح)
   */
  consumeOverrideGrant(permission: Permission, actorUserId?: number | null, overrideToken?: string): OverrideGrant | null {
    this.pruneExpiredGrants();

    if (overrideToken && this.activeGrants.has(overrideToken)) {
      const g = this.activeGrants.get(overrideToken)!;
      if (g.permission === permission && (!g.actorUserId || !actorUserId || g.actorUserId === actorUserId)) {
        this.activeGrants.delete(overrideToken);
        return g;
      }
    }

    // دعم التفويض المباشر لنفس جلسة الموظف النشط خلال نافذة الـ 90 ثانية بعد نجاح SYSTEM_OVERRIDE_PIN
    const currentId = actorUserId ?? this.sessionService.getCurrentUserId();
    for (const [tok, g] of this.activeGrants.entries()) {
      if (g.permission === permission && g.actorUserId === currentId) {
        this.activeGrants.delete(tok);
        return g;
      }
    }

    return null;
  }

  getUserRole(userId: number): UserRole | null {
    const db = this.getDb();
    const row = db.prepare('SELECT role FROM users WHERE id = ? AND is_active = 1').get(userId) as
      | { role: UserRole }
      | undefined;
    return row?.role ?? null;
  }

  authorize(permission: Permission, userId?: number, overrideToken?: string): AuthorizationResult {
    const effectiveUserId = userId ?? this.sessionService.getCurrentUserId();
    const role: UserRole | null = effectiveUserId
      ? this.getUserRole(effectiveUserId)
      : this.sessionService.getCurrentRole();

    if (!role) {
      return {
        allowed: false,
        reason: 'لم يتم العثور على جلسة مستخدم نشطة أو المستخدم غير نشط',
      };
    }

    // منع الحذف والإلغاء المباشر للفواتير المحفوظة بشكل مطلق لجميع الأدوار (كما في سياسة النزاهة المالية)
    if (permission === PERMISSIONS.POS_VOID_SAVED_SALE) {
      this.auditService.log({
        userId: effectiveUserId || 0,
        action: 'SECURITY_BLOCKED_VOID_SALE',
        entityType: 'sales',
        details: { reason: 'فواتير البيع المكتملة لا يمكن إلغاؤها إلا عبر مرتجع' },
      });
      return {
        allowed: false,
        reason: 'فواتير البيع المكتملة لا يمكن إلغاؤها مباشرة — الإجراء متاح فقط عبر المرتجعات',
      };
    }

    if (hasPermission(role, permission)) {
      return { allowed: true };
    }

    // التحقق إن كان المستخدم قد حصل للتو على تفويض PIN صالح من المدير/المالك لهذه الصلاحية
    const consumed = this.consumeOverrideGrant(permission, effectiveUserId, overrideToken);
    if (consumed) {
      return { allowed: true };
    }

    const override = getRequiredOverride(role, permission);
    if (override) {
      return {
        allowed: false,
        reason: override === 'owner_pin' ? 'يتطلب إذن ورمز PIN للمالك' : 'يتطلب إذن ورمز PIN للمدير',
        requiredOverride: override,
      };
    }

    if (effectiveUserId) {
      this.auditService.log({
        userId: effectiveUserId,
        action: 'SECURITY_ACCESS_DENIED',
        entityType: 'permission',
        details: { permission, role },
      });
    }

    return {
      allowed: false,
      reason: 'ليس لديك الصلاحية الكافية لتنفيذ هذا الإجراء',
    };
  }

  /**
   * تنفيذ تجاوز الصلاحية بواسطة رمز PIN للمدير أو المالك وإصدار تفويض مؤقت لمرة واحدة
   */
  async authorizeWithOverridePin(
    permission: Permission,
    pin: string,
    actorUserId?: number
  ): Promise<{ success: boolean; error?: string; authorizedBy?: string; overrideToken?: string }> {
    if (permission === PERMISSIONS.POS_VOID_SAVED_SALE) {
      this.auditService.log({
        userId: actorUserId ?? 0,
        action: 'SECURITY_BLOCKED_VOID_SALE',
        entityType: 'sales',
        details: { attemptedVia: 'override_pin' },
      });
      return {
        success: false,
        error: 'فواتير البيع المكتملة غير قابلة للإلغاء حتى بتفويض المدير — استخدم المرتجعات',
      };
    }

    const effectiveActorId = actorUserId ?? this.sessionService.getCurrentUserId();
    const role = effectiveActorId ? this.getUserRole(effectiveActorId) : this.sessionService.getCurrentRole();

    if (!role) {
      return {
        success: false,
        error: 'لا توجد جلسة مستخدم نشطة لتقديم طلب التفويض',
      };
    }

    if (!hasPermission(role, permission) && !getRequiredOverride(role, permission)) {
      this.auditService.log({
        userId: effectiveActorId ?? 0,
        action: 'SECURITY_OVERRIDE_DENIED_NON_OVERRIDABLE',
        entityType: 'permission',
        details: { permission, role },
      });
      return {
        success: false,
        error: 'هذه الصلاحية الإدارية لا تقبل التفويض المؤقت بالـ PIN',
      };
    }

    const requiredOverride = role ? getRequiredOverride(role, permission) || 'manager_pin' : 'manager_pin';
    const db = this.getDb();
    const nowMs = Date.now();

    const roleFilter = requiredOverride === 'owner_pin' ? "role = 'owner'" : "role IN ('owner', 'manager')";
    const candidates = db
      .prepare(
        `SELECT id, username, role, pin_hash, failed_login_count, locked_until
         FROM users
         WHERE ${roleFilter} AND is_active = 1 AND pin_hash IS NOT NULL`
      )
      .all() as Array<{
      id: number;
      username: string;
      role: string;
      pin_hash: string | null;
      failed_login_count?: number;
      locked_until?: string | null;
    }>;

    let authorizedUser: (typeof candidates)[number] | undefined;
    let hadLockedCandidate = false;

    for (const candidate of candidates) {
      if (candidate.locked_until && new Date(candidate.locked_until).getTime() > nowMs) {
        hadLockedCandidate = true;
        continue;
      }
      if (candidate.pin_hash && this.authService.verifyPin(pin, candidate.pin_hash)) {
        authorizedUser = candidate;
        break;
      }
    }

    if (!authorizedUser) {
      // تسجيل محاولة فاشلة على حسابات الإدارة النشطة لمنع هجمات التخمين المتكرر (Brute-Force)
      for (const candidate of candidates) {
        if (!candidate.locked_until || new Date(candidate.locked_until).getTime() <= nowMs) {
          this.authService.recordPinFailureById(candidate.id);
        }
      }

      this.auditService.log({
        userId: effectiveActorId ?? 0,
        action: 'SECURITY_OVERRIDE_FAILED',
        entityType: 'permission',
        details: { permission, requiredOverride },
      });

      return {
        success: false,
        error: hadLockedCandidate
          ? 'حساب المدير/المالك مجمد مؤقتاً لتكرار المحاولات الخاطئة'
          : 'رمز PIN غير صحيح أو غير مصرح له بهذه الموافقة',
      };
    }

    // تصفير عداد الفشل للمدير المفوِّض وإصدار توكن تفويض صالح لمدة 90 ثانية
    db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?').run(authorizedUser.id);

    this.pruneExpiredGrants();
    const overrideToken = crypto.randomBytes(16).toString('hex');
    this.activeGrants.set(overrideToken, {
      token: overrideToken,
      permission,
      actorUserId: effectiveActorId ?? null,
      authorizerId: authorizedUser.id,
      authorizerUsername: authorizedUser.username,
      expiresAt: Date.now() + 90 * 1000,
    });

    this.auditService.log({
      userId: authorizedUser.id,
      action: 'SECURITY_OVERRIDE_GRANTED',
      entityType: 'permission',
      details: {
        permission,
        actorUserId: effectiveActorId,
        authorizer: authorizedUser.username,
        authorizerRole: authorizedUser.role,
      },
    });

    return {
      success: true,
      authorizedBy: authorizedUser.username,
      overrideToken,
    };
  }
}

export const rbacService = new RbacService();
