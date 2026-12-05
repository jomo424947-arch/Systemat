import React from 'react';
import { ArrowLeft, ArrowRight, Globe, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useSystemat } from '../../lib/SystematContext';
import { getPublicCloudConfig } from '../../../shared/config/cloud.config';
import { BrandMark } from './BrandMark';
import './systemat-portal.css';

interface LegalPageProps {
  page: 'privacy' | 'terms';
  onBackHome: () => void;
  onSwitchPage: (next: 'privacy' | 'terms') => void;
}

/**
 * صفحات سياسة الخصوصية وشروط الاستخدام الرسمية لمنصة Systemat
 * مطلوبة لتوثيق علامة Systemat التجارية في Google Cloud OAuth Consent Screen
 */
export function LegalPage({
  page,
  onBackHome,
  onSwitchPage,
}: LegalPageProps): React.ReactElement {
  const { language, toggleLanguage, isDark, toggleTheme, bi } = useSystemat();
  const isAr = language === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;
  const cloudCfg = getPublicCloudConfig();

  const isPrivacy = page === 'privacy';

  return (
    <div className="sp-scope">
      <header className="sp-nav">
        <div className="sp-wrap sp-nav-inner">
          <button type="button" className="sp-brand" onClick={onBackHome}>
            <BrandMark size={34} />
            <div style={{ textAlign: 'start' }}>
              <div className="sp-brand-name">{bi('سيستمات', 'Systemat')}</div>
              <div className="sp-brand-sub">{bi('الوثائق القانونية والخصوصية', 'Legal & Privacy')}</div>
            </div>
          </button>

          <div className="sp-nav-actions">
            <button type="button" className="sp-icon-pill" onClick={toggleLanguage}>
              <Globe size={14} />
              <span>{isAr ? 'EN' : 'عربي'}</span>
            </button>
            <button
              type="button"
              className="sp-icon-pill sp-icon-circle"
              onClick={toggleTheme}
              aria-label={isDark ? bi('الوضع الفاتح', 'Light mode') : bi('الوضع الداكن', 'Dark mode')}
            >
              {isDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button type="button" className="sp-btn sp-btn-secondary sp-btn-sm" onClick={onBackHome}>
              <BackIcon size={14} />
              <span>{bi('العودة للرئيسية', 'Back to Home')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="sp-section">
        <div className="sp-wrap" style={{ maxWidth: 840 }}>
          <div className="sp-legal-card">
            <div className="sp-legal-tabs">
              <button
                type="button"
                className={`sp-tab-btn ${isPrivacy ? 'active' : ''}`}
                onClick={() => onSwitchPage('privacy')}
              >
                {bi('سياسة الخصوصية', 'Privacy Policy')}
              </button>
              <button
                type="button"
                className={`sp-tab-btn ${!isPrivacy ? 'active' : ''}`}
                onClick={() => onSwitchPage('terms')}
              >
                {bi('شروط الاستخدام', 'Terms of Service')}
              </button>
            </div>

            {isPrivacy ? (
              <article className="sp-legal-body">
                <div className="sp-legal-meta">
                  <ShieldCheck size={16} />
                  <span>{bi('آخر تحديث: ديسمبر 2026 — منصة سيستمات (Systemat)', 'Last updated: December 2026 — Systemat Platform')}</span>
                </div>
                <h1>{bi('سياسة الخصوصية وحماية البيانات — Systemat', 'Privacy Policy — Systemat')}</h1>
                <p>
                  {bi(
                    'تحترم منصة سيستمات (Systemat) خصوصية أصحاب المتاجر والصيدليات والعملاء وتلتزم بحماية جميع بيانات النشاط التجاري بأعلى معايير العزل والأمان.',
                    'Systemat respects the privacy of store owners, pharmacies, and staff, and is committed to protecting all business records with strict tenant isolation and security.'
                  )}
                </p>

                <h2>{bi('1. البيانات التي نجمعها عند تسجيل الدخول بحساب Google', '1. Information Collected via Google Sign-In')}</h2>
                <p>
                  {bi(
                    'عند اختيارك التسجيل أو الدخول بحساب Google في Systemat، نطلب فقط الصلاحيات الأساسية غير الحساسة (الاسم الكامل، البريد الإلكتروني الموثّق، وصورة الحساب الشخصية إن وُجدت). لا نطلب أبداً الوصول إلى رسائل Gmail أو ملفات Google Drive أو جهات الاتصال.',
                    'When you sign in to Systemat with Google, we request only basic non-sensitive profile scopes (full name, verified email address, and profile avatar if available). We never access your Gmail messages, Google Drive files, or contacts.'
                  )}
                </p>

                <h2>{bi('2. تخزين وعزل بيانات المتجر', '2. Store Data Isolation & Storage')}</h2>
                <ul>
                  <li>
                    {bi(
                      'تُحفظ بيانات متجرك محلياً على جهازك في قاعدة بيانات SQLite معزولة ومستقلة لكل متجر لضمان العمل الكامل بدون إنترنت.',
                      'Your store records are stored locally on your device in an isolated per-store database to guarantee uninterrupted offline operation.'
                    )}
                  </li>
                  <li>
                    {bi(
                      'تتم المزامنة السحابية والنسخ الاحتياطي المشفر عبر خوادم مؤمنة بسياسات عزل صارمة (Row Level Security) تمنع أي متجر آخر من الاطلاع على بياناتك.',
                      'Cloud synchronization and encrypted backups are protected by strict Row Level Security (RLS) policies ensuring zero cross-store access.'
                    )}
                  </li>
                  <li>
                    {bi(
                      'نستخدم معرف الجهاز (Machine ID) فقط للتحقق من حدود الأجهزة المسموحة في الاشتراك ومنع الاستخدام غير المصرح به.',
                      'We record an anonymous device fingerprint solely to enforce subscription device limits and prevent unauthorized access.'
                    )}
                  </li>
                </ul>

                <h2>{bi('3. عدم بيع أو مشاركة البيانات', '3. Zero Data Selling')}</h2>
                <p>
                  {bi(
                    'لا تبيع منصة سيستمات بيانات مبيعاتك أو عملائك أو مخزونك لأي طرف ثالث ولا تستخدمها لأغراض إعلانية إطلاقاً.',
                    'Systemat never sells, rents, or shares your sales, customer, or inventory records with third parties or advertisers.'
                  )}
                </p>

                <h2>{bi('4. حذف الحساب والبيانات والتواصل معنا', '4. Data Deletion & Contact')}</h2>
                <p>
                  {bi(
                    `يمكنك طلب تصدير نسخة من بياناتك أو حذف حساب متجرك نهائياً في أي وقت عبر التواصل مع فريق دعم سيستمات على البريد: ${cloudCfg.supportEmail}`,
                    `You may request a full data export or permanent deletion of your store account at any time by contacting Systemat support at: ${cloudCfg.supportEmail}`
                  )}
                </p>
              </article>
            ) : (
              <article className="sp-legal-body">
                <div className="sp-legal-meta">
                  <ShieldCheck size={16} />
                  <span>{bi('آخر تحديث: ديسمبر 2026 — منصة سيستمات (Systemat)', 'Last updated: December 2026 — Systemat Platform')}</span>
                </div>
                <h1>{bi('شروط الاستخدام والاشتراك — Systemat', 'Terms of Service — Systemat')}</h1>
                <p>
                  {bi(
                    'باستخدامك موقع أو تطبيقات منصة سيستمات (الويب، ويندوز، أو أندرويد)، فإنك توافق على الشروط المنظمة التالية:',
                    'By accessing or using the Systemat website or applications (Web, Windows, or Android), you agree to the following terms:'
                  )}
                </p>

                <h2>{bi('1. الترخيص وحدود الأجهزة', '1. Licensing & Device Limits')}</h2>
                <p>
                  {bi(
                    'يُمنح كل متجر ترخيص استخدام وفق الباقة المفعّلة (سواء عبر الفترة التجريبية بحساب Google أو عبر كود التفعيل) مع الالتزام بالحد الأقصى للأجهزة المرتبطة بالاشتراك.',
                    'Each store receives a license according to its active plan (Google trial or Activation Code subscription) subject to the plan’s maximum linked device limit.'
                  )}
                </p>

                <h2>{bi('2. مسؤولية المستخدم وصلاحيات الموظفين', '2. User Responsibility & Staff Roles')}</h2>
                <p>
                  {bi(
                    'مالك المتجر مسؤول عن الحفاظ على سرية حساب Google وكود التفعيل وأكواد PIN الخاصة بالموظفين، وكذلك عن دقة البيانات والأسعار وتواريخ الصلاحية المُدخلة داخل النظام.',
                    'The store owner is responsible for safeguarding their Google account, activation code, and staff PINs, as well as verifying entered prices, stock quantities, and expiry dates.'
                  )}
                </p>

                <h2>{bi('3. إيقاف الحساب أو إلغاء الاشتراك', '3. Account Suspension & Termination')}</h2>
                <p>
                  {bi(
                    'تحتفظ إدارة سيستمات بحق تعليق الحسابات المخالفة لشروط الترخيص أو منتهية الاشتراك بعد فترة السماح، مع إشعار المستخدم وإتاحة التواصل مع الدعم الفني.',
                    'Systemat reserves the right to suspend accounts violating license terms or past the renewal grace period, with clear notice and support access.'
                  )}
                </p>

                <h2>{bi('4. الدعم الفني والتحديثات', '4. Support & Updates')}</h2>
                <p>
                  {bi(
                    `للاستفسارات الفنية أو الحصول على أكواد التفعيل أو تجديد الاشتراك، تواصل معنا عبر: ${cloudCfg.supportEmail}`,
                    `For technical assistance, activation codes, or renewals, reach out to: ${cloudCfg.supportEmail}`
                  )}
                </p>
              </article>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
