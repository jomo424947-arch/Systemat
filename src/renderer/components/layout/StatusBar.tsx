import React, { useEffect, useState } from 'react';
import { Printer, ScanBarcode, Cloud, CloudOff } from 'lucide-react';
import { useSystemat } from '../../lib/SystematContext';
import { api } from '../../lib/api';

export function StatusBar(): React.ReactElement {
  const { syncStatus, businessConfig, tenant, language, t } = useSystemat();
  const [printerLabel, setPrinterLabel] = useState<string>('');

  useEffect(() => {
    let active = true;
    const loadPrinterMeta = async () => {
      try {
        const res = await api?.getSettings?.();
        const data = (res as any)?.data ?? res;
        if (!active || !data) return;
        const width = data.receipt_width_mm ? `${data.receipt_width_mm}mm` : '80mm';
        const pName = data.printer_name ? `${data.printer_name} (${width})` : `${width}`;
        setPrinterLabel(pName);
      } catch {
        // ignore
      }
    };
    loadPrinterMeta();
    return () => {
      active = false;
    };
  }, [tenant?.store_name, tenant?.updated_at]);

  const systemName = language === 'en' ? businessConfig.labelEn : businessConfig.labelAr;

  return (
    <footer className="app-statusbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <Printer size={13} color="var(--color-primary)" />
          <span>{t('status.printer')}</span>
          <span style={{ color: 'var(--color-success-text)', fontWeight: 600 }}>
            {printerLabel || t('status.printerReady')}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <ScanBarcode size={13} color="var(--color-primary)" />
          <span>{t('status.scanner')}</span>
          <span style={{ color: 'var(--color-success-text)', fontWeight: 600 }}>
            {t('status.scannerReady')}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {syncStatus.isOnline ? (
            <Cloud size={13} color="var(--color-success-text)" />
          ) : (
            <CloudOff size={13} color="var(--text-muted)" />
          )}
          <span>
            {syncStatus.isOnline
              ? t('status.syncSynced')
              : syncStatus.pendingCount > 0
                ? `${t('status.syncOffline')} · ${syncStatus.pendingCount} ${t('status.syncPending')}`
                : t('status.syncOffline')}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-muted)' }}>
        <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>{systemName}</span>
        <span>·</span>
        <span>Systemat v3.0</span>
      </div>
    </footer>
  );
}

export default StatusBar;
