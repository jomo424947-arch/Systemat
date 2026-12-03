import React from 'react';
import { LucideIcon } from 'lucide-react';

export type GlassIconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
export type GlassIconVariant =
  | 'brand'
  | 'primary'
  | 'gold'
  | 'rose'
  | 'danger'
  | 'success'
  | 'neutral'
  | 'info'
  | 'cyan'
  | 'purple';

export interface GlassIconProps {
  icon: LucideIcon | string;
  size?: GlassIconSize;
  variant?: GlassIconVariant;
  glow?: boolean;
  active?: boolean;
  interactive?: boolean;
  className?: string;
  style?: React.CSSProperties;
  badge?: string | number;
}

const sizeConfig: Record<
  GlassIconSize,
  { box: number; icon: number; radius: number; badgeSize: number }
> = {
  xs: { box: 28, icon: 16, radius: 7, badgeSize: 14 },
  sm: { box: 34, icon: 18, radius: 8, badgeSize: 16 },
  md: { box: 38, icon: 20, radius: 9, badgeSize: 17 },
  lg: { box: 44, icon: 23, radius: 11, badgeSize: 18 },
  xl: { box: 52, icon: 26, radius: 13, badgeSize: 20 },
  '2xl': { box: 64, icon: 32, radius: 15, badgeSize: 22 },
};

const variantConfig: Record<
  GlassIconVariant,
  {
    bg: string;
    border: string;
    iconColor: string;
    activeBg: string;
    activeBorder: string;
    activeIconColor: string;
  }
> = {
  brand: {
    bg: 'var(--color-primary-light)',
    border: 'var(--border-accent)',
    iconColor: 'var(--color-primary)',
    activeBg: 'var(--color-primary)',
    activeBorder: 'var(--color-primary)',
    activeIconColor: 'var(--color-primary-contrast)',
  },
  primary: {
    bg: 'var(--color-primary-light)',
    border: 'var(--border-accent)',
    iconColor: 'var(--color-primary)',
    activeBg: 'var(--color-primary)',
    activeBorder: 'var(--color-primary)',
    activeIconColor: 'var(--color-primary-contrast)',
  },
  gold: {
    bg: 'var(--badge-warn-bg)',
    border: 'rgba(217, 119, 6, 0.25)',
    iconColor: 'var(--badge-warn-text)',
    activeBg: 'var(--color-warning)',
    activeBorder: 'var(--color-warning)',
    activeIconColor: '#FFFFFF',
  },
  rose: {
    bg: 'var(--color-primary-light)',
    border: 'var(--border-accent)',
    iconColor: 'var(--color-primary)',
    activeBg: 'var(--color-primary)',
    activeBorder: 'var(--color-primary)',
    activeIconColor: 'var(--color-primary-contrast)',
  },
  danger: {
    bg: 'var(--color-danger-bg)',
    border: 'rgba(var(--color-danger-rgb), 0.28)',
    iconColor: 'var(--color-danger-text)',
    activeBg: 'var(--color-danger)',
    activeBorder: 'var(--color-danger)',
    activeIconColor: '#FFFFFF',
  },
  success: {
    bg: 'var(--color-success-bg)',
    border: 'rgba(var(--color-primary-rgb), 0.28)',
    iconColor: 'var(--color-success-text)',
    activeBg: 'var(--color-success)',
    activeBorder: 'var(--color-success)',
    activeIconColor: 'var(--color-primary-contrast)',
  },
  cyan: {
    bg: 'var(--color-info-bg)',
    border: 'rgba(56, 189, 248, 0.28)',
    iconColor: 'var(--color-info-text)',
    activeBg: '#0284C7',
    activeBorder: '#0284C7',
    activeIconColor: '#FFFFFF',
  },
  purple: {
    bg: 'rgba(36, 16, 70, 0.16)',
    border: 'rgba(124, 58, 237, 0.26)',
    iconColor: '#A78BFA',
    activeBg: '#241046',
    activeBorder: '#241046',
    activeIconColor: '#FFFFFF',
  },
  neutral: {
    bg: 'var(--bg-surface-soft)',
    border: 'var(--border-light)',
    iconColor: 'var(--text-muted)',
    activeBg: 'var(--text-secondary)',
    activeBorder: 'var(--text-secondary)',
    activeIconColor: 'var(--bg-surface)',
  },
  info: {
    bg: 'var(--color-info-bg)',
    border: 'rgba(56, 189, 248, 0.28)',
    iconColor: 'var(--color-info-text)',
    activeBg: '#0284C7',
    activeBorder: '#0284C7',
    activeIconColor: '#FFFFFF',
  },
};

const lucideToMaterialMap: Record<string, string> = {
  ShoppingCart: 'point_of_sale',
  Receipt: 'receipt_long',
  Tag: 'sell',
  Package: 'inventory_2',
  Truck: 'local_shipping',
  RotateCcw: 'assignment_return',
  Coins: 'payments',
  BarChart3: 'query_stats',
  Settings: 'settings',
  Lock: 'lock',
  LogOut: 'logout',
  Volume2: 'volume_up',
  VolumeX: 'volume_off',
  Clock: 'schedule',
  ShieldCheck: 'verified_user',
  Printer: 'print',
  Scan: 'qr_code_scanner',
  Database: 'database',
  HardDriveDownload: 'cloud_sync',
  User: 'person',
  CreditCard: 'credit_card',
  Banknote: 'payments',
  Layers: 'splitscreen',
  PauseCircle: 'pause_circle',
  PlayCircle: 'play_circle',
  Trash2: 'delete',
  Percent: 'percent',
  ShoppingBag: 'shopping_bag',
  CheckCircle2: 'check_circle',
  AlertCircle: 'error',
  Plus: 'add',
  Minus: 'remove',
  CornerDownLeft: 'keyboard_return',
  Search: 'search',
  RefreshCw: 'sync',
  Eye: 'visibility',
  EyeOff: 'visibility_off',
  X: 'close',
  XCircle: 'cancel',
  Check: 'check',
  FileText: 'description',
  PackageOpen: 'inventory',
  HelpCircle: 'help',
  AlertTriangle: 'warning',
  Info: 'info',
  FileBarChart: 'analytics',
  Users: 'group',
  Boxes: 'inventory_2',
  Shield: 'shield',
  Unlock: 'lock_open',
  KeyRound: 'vpn_key',
  Key: 'vpn_key',
  Save: 'save',
  UploadCloud: 'cloud_upload',
  DownloadCloud: 'cloud_download',
  History: 'history',
  TrendingUp: 'trending_up',
  TrendingDown: 'trending_down',
  Folder: 'folder',
  Copy: 'content_copy',
  BarChart: 'bar_chart',
  PieChart: 'pie_chart',
  FileSpreadsheet: 'table_chart',
  Edit: 'edit',
  Trash: 'delete',
  Store: 'storefront',
  Award: 'military_tech',
  DollarSign: 'attach_money',
  ShieldAlert: 'shield',
};

export function GlassIcon({
  icon,
  size = 'md',
  variant = 'brand',
  active = false,
  interactive = false,
  className = '',
  style = {},
  badge,
}: GlassIconProps): React.ReactElement {
  const cfg = sizeConfig[size];
  const vcfg = variantConfig[variant] || variantConfig.brand;

  const currentBg = active ? vcfg.activeBg : vcfg.bg;
  const currentBorder = active ? vcfg.activeBorder : vcfg.border;
  const currentIconColor = active ? vcfg.activeIconColor : vcfg.iconColor;

  let materialSymbolName: string | null = null;
  const IconComponent: any =
    typeof icon === 'function' ||
    (icon && typeof icon === 'object' && ((icon as any).$$typeof || (icon as any).render))
      ? icon
      : null;

  if (typeof icon === 'string') {
    materialSymbolName = icon;
  } else if (IconComponent) {
    const compName = (IconComponent as any).displayName || IconComponent.name || '';
    if (compName && lucideToMaterialMap[compName]) {
      materialSymbolName = lucideToMaterialMap[compName];
    }
  }

  return (
    <div
      className={`glass-icon-wrapper ${interactive ? 'glass-icon-interactive' : ''} ${className}`}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: cfg.box,
        height: cfg.box,
        minWidth: cfg.box,
        minHeight: cfg.box,
        borderRadius: cfg.radius,
        backgroundColor: currentBg,
        border: `1px solid ${currentBorder}`,
        transition: 'background-color 0.15s ease, border-color 0.15s ease',
        cursor: interactive ? 'pointer' : 'inherit',
        ...style,
      }}
    >
      {materialSymbolName ? (
        <span
          className="material-symbols-outlined"
          style={{
            fontSize: `${cfg.icon}px`,
            color: currentIconColor,
            lineHeight: 1,
            userSelect: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {materialSymbolName}
        </span>
      ) : IconComponent ? (
        <IconComponent size={cfg.icon} color={currentIconColor} strokeWidth={2} />
      ) : null}

      {badge !== undefined && (
        <span
          style={{
            position: 'absolute',
            top: -4,
            insetInlineEnd: -4,
            minWidth: cfg.badgeSize,
            height: cfg.badgeSize,
            padding: '0 4px',
            borderRadius: cfg.badgeSize / 2,
            backgroundColor: 'var(--color-danger)',
            color: '#FFFFFF',
            fontSize: 10,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '1.5px solid var(--bg-surface)',
            zIndex: 2,
            fontFamily: 'var(--font-mono)',
          }}
        >
          {badge}
        </span>
      )}
    </div>
  );
}

export default GlassIcon;
