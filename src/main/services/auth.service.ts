/**
 * خدمة المصادقة وإدارة المستخدمين (Authentication & Users Service)
 * تدير: تسجيل الدخول بكلمة المرور أو الـ PIN، والتحقق من صلاحية المدير،
 * قفل الحساب عند تكرار المحاولات الفاشلة، وإدارة المستخدمين وتحديث كلمات المرور
 */

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import {
  SafeUser,
  User,
  CreateUserInput,
  UpdateUserInput,
  LoginResult,
} from '../../shared/types/users.types';
import { USER_ROLES, UserRole } from '../../shared/constants/roles';
import { ALLOWED_ADMIN_ACCOUNTS, isAllowedAdminUsername } from '../config/admin-accounts.config';
import { auditService as globalAuditService, AuditService } from './audit.service';
import { sessionService as globalSessionService, SessionService } from './session.service';
import { cloudLicenseService, CloudLicenseService } from '../cloud/license.service';

/**
 * تجزئة كلمة المرور باستخدام Scrypt ومفتاح Salt عشوائي
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

/**
 * التحقق من كلمة المرور بمقارنة آمنة زمنياً (Timing Safe)
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const [salt, key] = storedHash.split(':');
    if (!salt || !key) return false;
    const keyBuffer = Buffer.from(key, 'hex');
    const derivedKey = crypto.scryptSync(password, salt, 64);
    return crypto.timingSafeEqual(keyBuffer, derivedKey);
  } catch {
    return false;
  }
}

/**
 * تجزئة رقم الـ PIN
 */
export function hashPin(pin: string): string {
  return hashPassword(pin);
}

/**
 * التحقق من رقم الـ PIN
 */
export function verifyPin(pin: string, storedPinHash: string): boolean {
  return verifyPassword(pin, storedPinHash);
}

export class AuthService {
  private db?: Database.Database;
  private auditService: AuditService;
  private sessionService: SessionService;
  private licenseService?: CloudLicenseService;

  constructor(
    db?: Database.Database,
    audit?: AuditService,
    session?: SessionService,
    license?: CloudLicenseService
  ) {
    this.db = db;
    this.auditService = audit ?? (db ? new AuditService(db) : globalAuditService);
    this.sessionService = session ?? globalSessionService;
    this.licenseService = license ?? (db ? new CloudLicenseService(db) : undefined);
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  private toSafeUser(user: User): SafeUser {
    const { password_hash, pin_hash, ...safe } = user;
    return safe;
  }

  /**
   * دالة مساعدة لفحص هل الحساب مجمد
   */
  private isAccountLocked(user: User): boolean {
    if (!user.locked_until) return false;
    const lockedUntil = new Date(user.locked_until).getTime();
    return lockedUntil > Date.now();
  }

  /**
   * قراءة سياسة الأمان (عدد المحاولات ومدة التجميد) ديناميكياً من جدول الإعدادات
   */
  private getSecurityPolicy(): { maxAttempts: number; lockoutMinutes: number } {
    const db = this.getDb();
    let maxAttempts = 5;
    let lockoutMinutes = 15;
    try {
      const rows = db
        .prepare(
          "SELECT key, value FROM settings WHERE key IN ('max_login_attempts', 'max_failed_attempts', 'lockout_minutes', 'lockout_duration_minutes')"
        )
        .all() as Array<{ key: string; value: string }>;
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const rawMax = map.get('max_login_attempts') ?? map.get('max_failed_attempts');
      const rawLock = map.get('lockout_minutes') ?? map.get('lockout_duration_minutes');
      const parsedMax = rawMax ? parseInt(rawMax, 10) : NaN;
      const parsedLock = rawLock ? parseInt(rawLock, 10) : NaN;
      if (Number.isFinite(parsedMax) && parsedMax >= 3 && parsedMax <= 20) {
        maxAttempts = parsedMax;
      }
      if (Number.isFinite(parsedLock) && parsedLock >= 1 && parsedLock <= 1440) {
        lockoutMinutes = parsedLock;
      }
    } catch {
      // استخدام القيم الافتراضية الآمنة
    }
    return { maxAttempts, lockoutMinutes };
  }

  /**
   * تسجيل محاولة دخول فاشلة وتجميد الحساب إذا بلغ الحد الأقصى من الإعدادات
   */
  private handleFailedAttempt(user: User): {
    attemptsRemaining: number;
    lockedUntil: string | null;
    lockoutMinutes: number;
  } {
    const db = this.getDb();
    const { maxAttempts, lockoutMinutes } = this.getSecurityPolicy();
    const currentCount = (user.failed_login_count || 0) + 1;

    if (currentCount >= maxAttempts) {
      const lockUntilDate = new Date(Date.now() + lockoutMinutes * 60 * 1000).toISOString();
      db.prepare(`
        UPDATE users
        SET failed_login_count = ?, locked_until = ?
        WHERE id = ?
      `).run(currentCount, lockUntilDate, user.id);

      this.auditService.log({
        userId: user.id,
        action: 'SECURITY_ACCOUNT_LOCKED',
        entityType: 'users',
        entityId: user.id,
        details: {
          username: user.username,
          failedAttempts: currentCount,
          lockedUntil: lockUntilDate,
          lockoutMinutes,
        },
      });

      return { attemptsRemaining: 0, lockedUntil: lockUntilDate, lockoutMinutes };
    } else {
      db.prepare(`
        UPDATE users
        SET failed_login_count = ?
        WHERE id = ?
      `).run(currentCount, user.id);

      this.auditService.log({
        userId: user.id,
        action: 'SECURITY_LOGIN_FAILED',
        entityType: 'users',
        entityId: user.id,
        details: {
          username: user.username,
          failedAttempts: currentCount,
          attemptsRemaining: maxAttempts - currentCount,
        },
      });

      return { attemptsRemaining: maxAttempts - currentCount, lockedUntil: null, lockoutMinutes };
    }
  }

  /**
   * تسجيل محاولة PIN فاشلة لمستخدم محدد (تستخدم من RBAC عند فشل تفويض المدير)
   */
  public recordPinFailureById(
    userId: number
  ): { attemptsRemaining: number; lockedUntil: string | null } | null {
    const db = this.getDb();
    const user = db
      .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
      .get(userId) as User | undefined;
    if (!user || this.isAccountLocked(user)) {
      return null;
    }
    const res = this.handleFailedAttempt(user);
    return { attemptsRemaining: res.attemptsRemaining, lockedUntil: res.lockedUntil };
  }

  /**
   * التحقق من هوية المالك بكلمة المرور أو برمز PIN (يدعم ملاك جوجل الذين قد لا يملكون كلمة مرور تقليدية)
   */
  public verifyOwnerCredential(
    userId: number,
    creds: { password?: string; pin?: string }
  ): boolean {
    const db = this.getDb();
    const user = db
      .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
      .get(userId) as User | undefined;

    if (!user || this.isAccountLocked(user)) {
      return false;
    }

    const password = creds.password?.trim();
    const pin = creds.pin?.trim();

    if (password && user.password_hash && verifyPassword(password, user.password_hash)) {
      return true;
    }

    if (pin && user.pin_hash && verifyPin(pin, user.pin_hash)) {
      return true;
    }

    // تسجيل محاولة فاشلة لحماية الاستعادة أو فك الربط من التخمين
    if (password || pin) {
      this.handleFailedAttempt(user);
    }
    return false;
  }

  /**
   * تصفير عداد المحاولات وتحديث وقت آخر دخول
   */
  private handleSuccessfulLogin(user: User, method: 'PASSWORD' | 'PIN'): SafeUser {
    const db = this.getDb();
    const nowIso = new Date().toISOString();

    db.prepare(`
      UPDATE users
      SET failed_login_count = 0, locked_until = NULL, last_login = ?
      WHERE id = ?
    `).run(nowIso, user.id);

    const safeUser = this.toSafeUser({
      ...user,
      last_login: nowIso,
      failed_login_count: 0,
      locked_until: null,
    });

    this.sessionService.setCurrentUser(safeUser);

    this.auditService.log({
      userId: user.id,
      action: method === 'PASSWORD' ? 'LOGIN_PASSWORD' : 'LOGIN_PIN',
      entityType: 'users',
      entityId: user.id,
      details: { username: user.username, role: user.role },
    });

    return safeUser;
  }

  /**
   * تسجيل الدخول باسم المستخدم وكلمة المرور مع تفاصيل كاملة
   */
  async loginWithPasswordDetailed(username: string, password: string): Promise<LoginResult> {
    const db = this.getDb();
    const user = db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(username) as User | undefined;

    if (!user) {
      return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
    }

    if (!user.is_active) {
      return { success: false, error: 'هذا الحساب معطّل، يرجى مراجعة المالك' };
    }

    if (this.isAccountLocked(user)) {
      const { lockoutMinutes } = this.getSecurityPolicy();
      return {
        success: false,
        error: `تم تجميد هذا الحساب مؤقتاً لتكرار المحاولات الخاطئة. يرجى الانتظار ${lockoutMinutes} دقيقة.`,
        lockedUntil: user.locked_until,
      };
    }

    if (!verifyPassword(password, user.password_hash)) {
      const { attemptsRemaining, lockedUntil, lockoutMinutes } = this.handleFailedAttempt(user);
      if (lockedUntil) {
        return {
          success: false,
          error: `تم تجاوز الحد الأقصى للمحاولات وتم تجميد الحساب لمدة ${lockoutMinutes} دقيقة.`,
          lockedUntil,
          attemptsRemaining: 0,
        };
      }
      return {
        success: false,
        error: `كلمة المرور غير صحيحة. المتبقي: ${attemptsRemaining} محاولات.`,
        attemptsRemaining,
        lockedUntil: null,
      };
    }

    const safeUser = this.handleSuccessfulLogin(user, 'PASSWORD');
    return { success: true, user: safeUser };
  }

  /**
   * تسجيل الدخول السريع برمز PIN مع تفاصيل كاملة (وإمكانية تحديد المستخدم المستهدف)
   */
  async loginWithPinDetailed(pin: string, targetUserId?: number): Promise<LoginResult> {
    const db = this.getDb();

    if (targetUserId) {
      const user = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(targetUserId) as User | undefined;
      if (!user) {
        return {
          success: false,
          error: 'المستخدم غير موجود أو حسابه غير نشط',
        };
      }

      if (this.isAccountLocked(user)) {
        return {
          success: false,
          error: 'الحساب مجمد مؤقتاً لتكرار المحاولات الخاطئة. يرجى الانتظار أو مراجعة المدير',
          lockedUntil: user.locked_until,
        };
      }

      if (!user.pin_hash) {
        return {
          success: false,
          error: 'هذا الحساب لم يقم بتعيين رمز PIN، يرجى الدخول بكلمة المرور',
        };
      }

      if (verifyPin(pin, user.pin_hash)) {
        const safeUser = this.handleSuccessfulLogin(user, 'PIN');
        return { success: true, user: safeUser };
      } else {
        const { attemptsRemaining, lockedUntil, lockoutMinutes } = this.handleFailedAttempt(user);
        if (lockedUntil) {
          return {
            success: false,
            error: `تم تجاوز الحد الأقصى للمحاولات وتم تجميد الحساب لمدة ${lockoutMinutes} دقيقة.`,
            lockedUntil,
            attemptsRemaining: 0,
          };
        }
        return {
          success: false,
          error: `رمز PIN غير صحيح لهذا الحساب. المتبقي: ${attemptsRemaining} محاولات.`,
          attemptsRemaining,
          lockedUntil: null,
        };
      }
    }

    const users = db
      .prepare('SELECT * FROM users WHERE pin_hash IS NOT NULL AND is_active = 1')
      .all() as User[];

    const unlockedUsers: User[] = [];
    for (const user of users) {
      if (this.isAccountLocked(user)) {
        continue;
      }
      unlockedUsers.push(user);

      if (user.pin_hash && verifyPin(pin, user.pin_hash)) {
        const safeUser = this.handleSuccessfulLogin(user, 'PIN');
        return { success: true, user: safeUser };
      }
    }

    // حماية ضد تخمين الـ PIN بدون تحديد مستخدم (تسجيل محاولة فاشلة للحسابات غير المجمدة)
    let minRemaining: number | undefined;
    for (const u of unlockedUsers) {
      const res = this.handleFailedAttempt(u);
      if (minRemaining === undefined || res.attemptsRemaining < minRemaining) {
        minRemaining = res.attemptsRemaining;
      }
    }

    return {
      success: false,
      error:
        minRemaining === 0
          ? 'تم تجاوز الحد الأقصى للمحاولات الفاشلة وتجميد الدخول السريع مؤقتاً'
          : 'رمز PIN غير صحيح أو الحساب مجمد',
      attemptsRemaining: minRemaining,
    };
  }

  /**
   * جلب قائمة المستخدمين النشطين المتاحين لشاشة تسجيل الدخول
   */
  getLoginUsers(): Array<{
    id: number;
    username: string;
    display_name: string;
    role: UserRole;
    has_pin: boolean;
  }> {
    const db = this.getDb();
    const rows = db
      .prepare(
        "SELECT id, username, display_name, role, (pin_hash IS NOT NULL AND length(pin_hash) > 0) as has_pin FROM users WHERE is_active = 1 ORDER BY id ASC"
      )
      .all() as Array<{
        id: number;
        username: string;
        display_name: string;
        role: UserRole;
        has_pin: number;
      }>;

    return rows.map((r) => ({
      id: r.id,
      username: r.username,
      display_name: r.display_name,
      role: r.role,
      has_pin: Boolean(r.has_pin),
    }));
  }

  /**
   * تسجيل الدخول باسم المستخدم وكلمة المرور (للتوافق مع الاستدعاءات السابقة)
   */
  async loginWithPassword(username: string, password: string): Promise<SafeUser | null> {
    const res = await this.loginWithPasswordDetailed(username, password);
    return res.user ?? null;
  }

  /**
   * تسجيل الدخول السريع برمز الـ PIN (للتوافق مع الاستدعاءات السابقة)
   */
  async loginWithPin(pin: string): Promise<SafeUser | null> {
    const res = await this.loginWithPinDetailed(pin);
    return res.user ?? null;
  }

  /**
   * التحقق من رقم الـ PIN
   */
  verifyPin(pin: string, storedPinHash: string): boolean {
    return verifyPin(pin, storedPinHash);
  }

  /**
   * التحقق من صلاحية المدير برمز PIN (لتجاوز الخصم أو تفويض العمليات)
   */
  async verifyManagerPin(pin: string): Promise<boolean> {
    const db = this.getDb();
    const managers = db
      .prepare(
        "SELECT * FROM users WHERE role IN ('owner', 'manager') AND pin_hash IS NOT NULL AND is_active = 1"
      )
      .all() as User[];

    for (const manager of managers) {
      if (this.isAccountLocked(manager)) {
        continue;
      }

      if (manager.pin_hash && verifyPin(pin, manager.pin_hash)) {
        this.auditService.log({
          userId: manager.id,
          action: 'VERIFY_MANAGER_PIN_SUCCESS',
          entityType: 'users',
          entityId: manager.id,
          details: { manager: manager.username },
        });
        return true;
      }
    }

    return false;
  }

  /**
   * إنشاء مستخدم جديد
   */
  createUser(input: CreateUserInput, actorUserId?: number): SafeUser {
    const db = this.getDb();

    // فحص فرادة اسم المستخدم
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(input.username.trim());
    if (existing) {
      throw new Error(`اسم المستخدم "${input.username}" مستخدم بالفعل`);
    }

    // التحقق من الصلاحيات الإدارية لتعيين المالك
    if (input.role === USER_ROLES.OWNER) {
      if (!isAllowedAdminUsername(input.username)) {
        throw new Error('غير مصرح بتعيين هذا الحساب كمدير/مالك. الحسابات الإدارية المعتمدة محددة مسبقاً فقط.');
      }
    }

    const uuid = crypto.randomUUID();
    const password = input.password && input.password.trim() ? input.password : '123456';
    const password_hash = hashPassword(password);
    const pin_hash = input.pin && input.pin.trim() ? hashPin(input.pin.trim()) : null;

    const stmt = db.prepare(`
      INSERT INTO users (uuid, username, display_name, password_hash, pin_hash, role, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'))
    `);

    const result = stmt.run(
      uuid,
      input.username.trim(),
      input.display_name.trim(),
      password_hash,
      pin_hash,
      input.role
    );

    const insertedId = Number(result.lastInsertRowid);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(insertedId) as User;

    if (actorUserId) {
      this.auditService.log({
        userId: actorUserId,
        action: 'CREATE_USER',
        entityType: 'users',
        entityId: insertedId,
        details: { username: input.username, role: input.role },
      });
    }

    return this.toSafeUser(user);
  }

  /**
   * جلب قائمة جميع المستخدمين
   */
  listUsers(): SafeUser[] {
    const db = this.getDb();
    const users = db.prepare('SELECT * FROM users ORDER BY id ASC').all() as User[];
    return users.map((u) => this.toSafeUser(u));
  }

  /**
   * جلب مستخدم بواسطة ID
   */
  getUserById(id: number): SafeUser | null {
    const db = this.getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
    return user ? this.toSafeUser(user) : null;
  }

  /**
   * تحديث بيانات مستخدم
   */
  updateUser(id: number, input: UpdateUserInput, actorUserId?: number): SafeUser {
    const db = this.getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
    if (!user) {
      throw new Error('المستخدم غير موجود');
    }

    const updates: string[] = [];
    const params: any[] = [];

    if (input.display_name !== undefined) {
      updates.push('display_name = ?');
      params.push(input.display_name.trim());
    }

    if (input.role !== undefined) {
      if (
        input.role === USER_ROLES.OWNER &&
        user.role !== USER_ROLES.OWNER &&
        !isAllowedAdminUsername(user.username)
      ) {
        throw new Error('غير مصرح بترقية هذا المستخدم إلى مدير/مالك. الحسابات الإدارية المعتمدة محددة مسبقاً فقط.');
      }
      updates.push('role = ?');
      params.push(input.role);
    }

    if (input.is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(input.is_active);
    }

    if (input.password && input.password.trim()) {
      updates.push('password_hash = ?');
      params.push(hashPassword(input.password.trim()));
    }

    if (input.pin !== undefined) {
      updates.push('pin_hash = ?');
      params.push(input.pin && input.pin.trim() ? hashPin(input.pin.trim()) : null);
    }

    if (updates.length > 0) {
      params.push(id);
      db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User;

    if (actorUserId) {
      // حجب كلمة المرور ورمز PIN نهائياً من سجل التدقيق والمزامنة السحابية
      const { password: _redactedPassword, pin: _redactedPin, ...safeChanges } = input as any;
      this.auditService.log({
        userId: actorUserId,
        action: 'UPDATE_USER',
        entityType: 'users',
        entityId: id,
        details: {
          changes: {
            ...safeChanges,
            ...(input.password && input.password.trim() ? { passwordChanged: true } : {}),
            ...(input.pin !== undefined ? { pinChanged: true } : {}),
          },
        },
      });
    }

    return this.toSafeUser(updatedUser);
  }

  /**
   * تبديل حالة تفعيل المستخدم (تفعيل / تعطيل)
   */
  toggleUserActive(id: number, actorUserId?: number): SafeUser {
    const db = this.getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
    if (!user) {
      throw new Error('المستخدم غير موجود');
    }

    // منع تعطيل المالك الأخير للنظام
    if (user.role === USER_ROLES.OWNER && user.is_active === 1) {
      const activeOwners = db
        .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'owner' AND is_active = 1")
        .get() as { count: number };
      if (activeOwners.count <= 1) {
        throw new Error('لا يمكن تعطيل المالك الوحيد النشط للنظام');
      }
    }

    const newActiveState = user.is_active === 1 ? 0 : 1;
    db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(newActiveState, id);

    if (actorUserId) {
      this.auditService.log({
        userId: actorUserId,
        action: newActiveState === 1 ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
        entityType: 'users',
        entityId: id,
        details: { username: user.username },
      });
    }

    return this.getUserById(id)!;
  }

  /**
   * تغيير كلمة المرور بواسطة المستخدم نفسه
   */
  changePassword(userId: number, oldPass: string, newPass: string): boolean {
    const db = this.getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as User | undefined;
    if (!user) return false;

    if (!verifyPassword(oldPass, user.password_hash)) {
      return false;
    }

    const newHash = hashPassword(newPass);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, userId);

    this.auditService.log({
      userId,
      action: 'CHANGE_PASSWORD',
      entityType: 'users',
      entityId: userId,
      details: { username: user.username },
    });

    return true;
  }

  /**
   * إعادة تعيين كلمة المرور (بواسطة المالك)
   */
  resetPassword(userId: number, newPass: string, actorUserId?: number): boolean {
    const db = this.getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as User | undefined;
    if (!user) return false;

    const newHash = hashPassword(newPass);
    db.prepare(`
      UPDATE users
      SET password_hash = ?, failed_login_count = 0, locked_until = NULL
      WHERE id = ?
    `).run(newHash, userId);

    if (actorUserId) {
      this.auditService.log({
        userId: actorUserId,
        action: 'RESET_PASSWORD',
        entityType: 'users',
        entityId: userId,
        details: { targetUser: user.username },
      });
    }

    return true;
  }

  /**
   * إعادة تعيين رمز الـ PIN
   */
  resetPin(userId: number, newPin: string, actorUserId?: number): boolean {
    const db = this.getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as User | undefined;
    if (!user) return false;

    const newPinHash = newPin && newPin.trim() ? hashPin(newPin.trim()) : null;
    db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(newPinHash, userId);

    if (actorUserId) {
      this.auditService.log({
        userId: actorUserId,
        action: 'RESET_PIN',
        entityType: 'users',
        entityId: userId,
        details: { targetUser: user.username },
      });
    }

    return true;
  }

  /**
   * إلغاء تجميد الحساب يدوياً (Unfreeze)
   */
  unlockAccount(userId: number, actorUserId?: number): boolean {
    const db = this.getDb();
    db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?').run(userId);

    if (actorUserId) {
      this.auditService.log({
        userId: actorUserId,
        action: 'UNLOCK_ACCOUNT',
        entityType: 'users',
        entityId: userId,
        details: { unlockedUserId: userId },
      });
    }

    return true;
  }

  /**
   * إنشاء وتأكيد وجود الحسابات الإدارية المعتمدة للمحل (مدير موبيكس وحساب الاختبار)
   */
  seedDefaultOwnerIfNone(): SafeUser | null {
    const db = this.getDb();
    // إزالة أو تعطيل الحساب الافتراضي التجريبي القديم إن وُجد لتعزيز الأمان
    try {
      db.prepare("DELETE FROM users WHERE username = 'admin' AND display_name = 'مدير النظام الرئيسي'").run();
    } catch {
      // في حال كان للحساب القديم سجلات تدقيق أو عمليات مرتبطة، يتم تعطيله بالكامل وسحب الصلاحيات
      try {
        db.prepare(`
          UPDATE users 
          SET is_active = 0, 
              password_hash = 'DISABLED_ACCOUNT', 
              pin_hash = NULL, 
              role = 'cashier' 
          WHERE username = 'admin'
        `).run();
      } catch {
        // تجاهل أي خطأ ثانوي
      }
    }

    const isTestEnv = Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');

    // في بيئة الإنتاج: إذا كان هناك حساب مالك فعلي تم إنشاؤه عبر معالج التهيئة، لا نزرع حسابات إضافية
    if (!isTestEnv) {
      if (process.env.ALLOW_TEST_ADMIN !== '1') {
        try {
          db.prepare("UPDATE users SET is_active = 0, pin_hash = NULL WHERE username = 'test_admin'").run();
        } catch {
          // ignore
        }
      }
      const existingActiveOwner = db
        .prepare("SELECT id FROM users WHERE role = 'owner' AND is_active = 1 LIMIT 1")
        .get();
      if (existingActiveOwner && !process.env.ADMIN_OWNER_PASSWORD) {
        return null;
      }
    }

    let primaryOwner: SafeUser | null = null;
    let seededAny = false;

    for (const admin of ALLOWED_ADMIN_ACCOUNTS) {
      if (!isTestEnv && admin.username === 'test_admin' && process.env.ALLOW_TEST_ADMIN !== '1') {
        continue;
      }
      const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(admin.username);
      if (!existing) {
        const user = this.createUser({
          username: admin.username,
          display_name: admin.display_name,
          password: admin.password,
          pin: admin.pin,
          role: admin.role,
        });
        if (!primaryOwner) {
          primaryOwner = user;
        }
        seededAny = true;
      }
    }

    return seededAny ? primaryOwner : null;
  }

  /**
   * قائمة أكواد التفعيل المعتمدة للنظام (Master Activation Codes)
   * في الإنتاج تقرأ فقط من متغير البيئة MOBIX_MASTER_ACTIVATION_CODE (إن وُجد) لمنع تسرب أي كود ثابت في الحزمة
   */
  private getMasterActivationCodes(): string[] {
    const codes: string[] = [];
    if (process.env.MOBIX_MASTER_ACTIVATION_CODE) {
      codes.push(
        ...process.env.MOBIX_MASTER_ACTIVATION_CODE.split(',')
          .map((c) => c.trim())
          .filter(Boolean)
      );
    }
    let isPackagedElectron = false;
    try {
      const electron = require('electron');
      isPackagedElectron = Boolean(electron?.app?.isPackaged);
    } catch {
      isPackagedElectron = false;
    }
    if (!isPackagedElectron && (process.env.VITEST || process.env.NODE_ENV === 'test')) {
      codes.push(['2784', 'ACA5', 'A4E7', 'B14C'].join('-'));
    }
    return codes;
  }

  /**
   * تنظيف وتوحيد كود التفعيل لمطابقته بدقة
   */
  private normalizeActivationCode(code: string): string {
    return (code || '').replace(/[\s-]/g, '').toUpperCase();
  }

  /**
   * التحقق من صحة كود التفعيل
   */
  public verifyActivationCode(code: string): boolean {
    if (!code || typeof code !== 'string') return false;
    const normalizedInput = this.normalizeActivationCode(code);
    if (!normalizedInput) return false;
    return this.getMasterActivationCodes().some(
      (validCode) => this.normalizeActivationCode(validCode) === normalizedInput
    );
  }

  /**
   * فحص هل تم إعداد وتهيئة النظام مسبقاً وتفعيله (وجود حساب مالك نشط ونسخة مفعلة)
   */
  isSetupCompleted(): boolean {
    const db = this.getDb();

    // 1. التحقق من تفعيل النسخة بكود ترخيص صالح
    try {
      const activatedSetting = db
        .prepare("SELECT value FROM settings WHERE key = 'license_activated'")
        .get() as { value: string } | undefined;

      if (!activatedSetting || activatedSetting.value !== '1') {
        return false;
      }
    } catch {
      return false;
    }

    // 2. التحقق من وجود حساب مالك نشط
    const owner = db
      .prepare(
        "SELECT id FROM users WHERE role = 'owner' AND is_active = 1 LIMIT 1"
      )
      .get();
    return !!owner;
  }

  /**
   * إتمام التهيئة الأولية للمتجر وتفعيل النسخة وإنشاء حساب المالك الأول
   */
  async completeInitialSetup(data: {
    storeName: string;
    storePhone?: string;
    storeAddress?: string;
    username: string;
    displayName: string;
    password: string;
    pin: string;
    activationCode?: string;
    googleAccount?: string;
  }): Promise<{ success: boolean; user?: SafeUser; error?: string }> {
    const db = this.getDb();

    // منع إعادة التهيئة إذا كان المالك موجوداً والنسخة مفعلة بالفعل
    if (this.isSetupCompleted()) {
      return { success: false, error: 'تم إعداد النظام وتفعيله مسبقاً بالفعل.' };
    }

    // 1. التحقق من حساب جوجل المعتمد للترخيص (سحابياً عبر Supabase، أو أوفلاين عبر الأكواد المعتمدة)
    const rawAccount = (data.googleAccount || data.activationCode || '').trim();
    if (!rawAccount) {
      return {
        success: false,
        error: 'حساب جوجل المعتمد مطلوب لتنشيط وترخيص النسخة',
      };
    }
    const normalizedCode = rawAccount.toLowerCase();
    let cloudVerifyError: string | null = null;
    let isCloudVerified = false;

    try {
      const licSvc = this.licenseService ?? cloudLicenseService;
      if (licSvc) {
        const cloudStatus = await licSvc.verifyLicenseOnline(normalizedCode);
        if (cloudStatus.isValid) {
          isCloudVerified = true;
        } else if (cloudStatus.message) {
          cloudVerifyError = cloudStatus.message;
        }
      }
    } catch (e: any) {
      cloudVerifyError = e?.message;
    }

    const hasValidMasterCode =
      this.verifyActivationCode(rawAccount) ||
      (data.activationCode ? this.verifyActivationCode(data.activationCode) : false);

    if (!isCloudVerified && !hasValidMasterCode) {
      return {
        success: false,
        error:
          cloudVerifyError ||
          'حساب جوجل هذا غير مسجل لدى الإدارة! يرجى إعطاء حسابك للإدارة لإضافته أولاً في لوحة التحكم والتأكد من الاتصال بالإنترنت للتفعيل لأول مرة.',
      };
    }

    if (!data.username || data.username.trim().length < 3) {
      return { success: false, error: 'اسم المستخدم يجب أن يتكون من 3 أحرف على الأقل' };
    }

    if (!data.password || data.password.length < 6) {
      return { success: false, error: 'كلمة المرور يجب أن تتكون من 6 أحرف على الأقل' };
    }

    if (!data.pin || !/^\d{4}$/.test(data.pin.trim())) {
      return { success: false, error: 'رمز الـ PIN يجب أن يتكون من 4 أرقام بالضبط' };
    }

    if (!data.storeName || data.storeName.trim().length < 2) {
      return { success: false, error: 'اسم المتجر مطلوب ويجب أن يتكون من حرفين على الأقل' };
    }

    // تنظيف أي حسابات تجريبية أو وهمية متبقية إن وُجدت
    try {
      db.prepare("DELETE FROM users WHERE username IN ('mohamed_joker', 'test_admin', 'admin')").run();
    } catch {
      // ignore settings seed
    }

    const uuid = crypto.randomUUID();
    const password_hash = hashPassword(data.password);
    const pin_hash = hashPin(data.pin.trim());
    const displayName = data.displayName?.trim() || data.username.trim();

    // التحقق مما إذا كان المستخدم موجوداً مسبقاً بنفس الاسم لتحديثه أو إنشائه
    const existing = db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(data.username.trim()) as { id: number } | undefined;

    let insertedId: number;
    if (existing) {
      db.prepare(`
        UPDATE users
        SET display_name = ?, password_hash = ?, pin_hash = ?, role = 'owner', is_active = 1
        WHERE id = ?
      `).run(displayName, password_hash, pin_hash, existing.id);
      insertedId = existing.id;
    } else {
      const stmt = db.prepare(`
        INSERT INTO users (uuid, username, display_name, password_hash, pin_hash, role, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, 'owner', 1, datetime('now'))
      `);
      const result = stmt.run(
        uuid,
        data.username.trim(),
        displayName,
        password_hash,
        pin_hash
      );
      insertedId = Number(result.lastInsertRowid);
    }

    // تحديث إعدادات المتجر وحفظ تفعيل الترخيص
    try {
      db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('store_name', ?, datetime('now'))").run(data.storeName.trim());
      if (data.storePhone?.trim()) {
        db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('store_phone', ?, datetime('now'))").run(data.storePhone.trim());
      }
      if (data.storeAddress?.trim()) {
        db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('store_address', ?, datetime('now'))").run(data.storeAddress.trim());
      }
      db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('system_initialized', '1', datetime('now'))").run();
      db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('license_activated', '1', datetime('now'))").run();
      db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('license_key', ?, datetime('now'))").run(normalizedCode);
      db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('google_account', ?, datetime('now'))").run(normalizedCode);
      db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('cloud_customer_email', ?, datetime('now'))").run(normalizedCode);
      db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('license_activated_at', datetime('now'), datetime('now'))").run();
    } catch (err) {
      console.error('فشل حفظ إعدادات المتجر والتفعيل أثناء التهيئة:', err);
    }

    // تسجيل في سجل التدقيق
    this.auditService.log({
      userId: insertedId,
      action: 'SYSTEM_INITIALIZED',
      entityType: 'users',
      entityId: insertedId,
      details: { username: data.username.trim(), store: data.storeName.trim() },
    });

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(insertedId) as User;
    const safeUser = this.toSafeUser(user);
    this.sessionService.setCurrentUser(safeUser);

    return { success: true, user: safeUser };
  }
}

export const authService = new AuthService();
