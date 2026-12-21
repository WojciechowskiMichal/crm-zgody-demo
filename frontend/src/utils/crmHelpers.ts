import {
  MailStatus,
  Plot,
  PlotPriority,
  PlotStatus,
  Project,
} from '../types/crm';
import { fetchUldkParcel } from './uldk';

export const ALL_PLOT_STATUSES: PlotStatus[] = [
  'W biurze',
  'W terenie',
  'Zgoda',
  'Zgoda Ustna',
  'Zgoda warunkowa',
  'Ośw. C',
  'Poczta',
  'Odmowa',
  'Po stronie Projektanta',
];

export const POSITIVE_CONSENT_STATUSES: PlotStatus[] = [
  'Zgoda',
  'Zgoda Ustna',
  'Zgoda warunkowa',
  'Ośw. C',
];

export function isPositiveConsent(status: PlotStatus): boolean {
  return POSITIVE_CONSENT_STATUSES.includes(status);
}

export const COMPLETED_PROJECT_STATUSES: PlotStatus[] = [
  ...POSITIVE_CONSENT_STATUSES,
  'Odmowa',
];

export function isPlotCompleted(status: PlotStatus): boolean {
  return COMPLETED_PROJECT_STATUSES.includes(status);
}

export const MAIL_STATUS_LABELS: Record<MailStatus, string> = {
  WYSLANO: 'Wysłano',
  AWIZOWANO: 'Awizowano',
  ODEBRANO: 'Odebrano',
  ZWROT: 'Zwrot',
};

export const PRIORITY_LABELS: Record<PlotPriority, string> = {
  HIGH: 'Wysoki',
  NORMAL: 'Normalny',
  LOW: 'Niski',
};

export function getPlotConsentStats(plot: Plot): {
  consentedCount: number;
  totalOwners: number;
  percent: number;
} {
  const totalOwners = plot.owners.length;
  if (totalOwners === 0) {
    return { consentedCount: 0, totalOwners: 0, percent: 0 };
  }
  const rawConsented = plot.owners.filter((o) =>
    isPositiveConsent(o.status)
  ).length;
  const consentedCount = Math.max(0, Math.min(rawConsented, totalOwners));
  const percent = Math.round((consentedCount / totalOwners) * 100);
  return { consentedCount, totalOwners, percent };
}

export function getPlotTripsCount(
  plot: Plot,
  scheduledTripsCount = 0
): number {
  if (typeof plot.tripsCount === 'number' && scheduledTripsCount === 0) {
    return Math.max(0, plot.tripsCount);
  }
  const fieldVisits = plot.notes.filter((h) => h.type === 'WIZYTA').length;
  return Math.max(
    0,
    scheduledTripsCount + fieldVisits + (plot.manualTripsAdjustment || 0)
  );
}

function diffDaysFromToday(dateStr: string): number {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return 0;
  const now = new Date();
  const diffMs = now.getTime() - parsed.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

export interface SlaAlert {
  code: 'MAIL_14D' | 'DESIGNER_7D' | 'PROGRESS_7D';
  label: string;
}

export interface SlaThresholds {
  mailDays: number;
  designerDays: number;
  progressDays: number;
}

const DEFAULT_SLA_THRESHOLDS: SlaThresholds = {
  mailDays: 14,
  designerDays: 7,
  progressDays: 7,
};

export function getPlotSlaAlerts(
  plot: Plot,
  thresholds: SlaThresholds = DEFAULT_SLA_THRESHOLDS
): SlaAlert[] {
  const alerts: SlaAlert[] = [];

  if (!isPositiveConsent(plot.status)) {
    const overdueMail = plot.shipments.some((m) => {
      if (m.status !== 'WYSLANO') return false;
      const effectiveDate = m.sentDate2 || m.sentDate1;
      return diffDaysFromToday(effectiveDate) >= thresholds.mailDays;
    });
    if (overdueMail) {
      alerts.push({
        code: 'MAIL_14D',
        label: `Poczta >${thresholds.mailDays} dni`,
      });
    }
  }

  if (plot.status === 'Po stronie Projektanta') {
    const openTask = plot.designerTasks.find((t) => t.status === 'OPEN');
    const refDate = openTask?.createdAt || plot.statusChangedAt;
    if (diffDaysFromToday(refDate) > thresholds.designerDays) {
      alerts.push({
        code: 'DESIGNER_7D',
        label: `Projektant >${thresholds.designerDays} dni`,
      });
    }
  }

  if (
    !isPositiveConsent(plot.status) &&
    plot.status !== 'Odmowa' &&
    plot.status !== 'Po stronie Projektanta' &&
    diffDaysFromToday(plot.updatedAt) > thresholds.progressDays
  ) {
    alerts.push({
      code: 'PROGRESS_7D',
      label: `Brak postępu >${thresholds.progressDays} dni`,
    });
  }

  return alerts;
}

export function sanitizePhoneForTel(phone: string): string | null {
  if (!phone || phone.toLowerCase().includes('brak')) return null;
  const cleaned = phone.replace(/[^\d+]/g, '');
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (digitsOnly.length < 7) return null;
  return cleaned;
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const googleMapsCentroidCache = new Map<string, [number, number] | null>();

export function getGoogleMapsUrl(plot: Plot, project?: Project): string {
  const addressParts = [plot.address?.trim(), plot.locality?.trim()].filter(Boolean);
  const query =
    addressParts.length > 0
      ? addressParts.join(', ')
      : `działka ${plot.number}, ${project?.precinct || ''}`;
  const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  return isSafeHttpUrl(url) ? url : 'https://www.google.com/maps';
}

export async function openPlotInGoogleMaps(
  plot: Plot,
  project?: Project
): Promise<void> {
  const fallbackUrl = getGoogleMapsUrl(plot, project);
  const teryt = plot.teryt?.trim();

  if (!teryt || teryt === '-') {
    window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    return;
  }

  let cached = googleMapsCentroidCache.get(teryt);
  if (cached !== undefined) {
    const url = cached
      ? `https://www.google.com/maps/search/?api=1&query=${cached[0]},${cached[1]}`
      : fallbackUrl;
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }

  const popup = window.open('about:blank', '_blank');
  if (popup) {
    popup.opener = null;
  }

  try {
    const parcel = await fetchUldkParcel(teryt);
    const centroid = parcel?.centroid ?? null;
    googleMapsCentroidCache.set(teryt, centroid);
    const targetUrl = centroid
      ? `https://www.google.com/maps/search/?api=1&query=${centroid[0]},${centroid[1]}`
      : fallbackUrl;
    if (popup && !popup.closed) {
      popup.location.href = targetUrl;
    } else {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  } catch {
    if (popup && !popup.closed) {
      popup.location.href = fallbackUrl;
    } else {
      window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    }
  }
}

export function getGeoportalUrl(plot: Plot, project?: Project): string {
  const parcelQuery =
    plot.teryt && plot.teryt !== '-'
      ? plot.teryt
      : `${project?.precinct || ''} ${plot.number}`;
  const url = `https://mapy.geoportal.gov.pl/imap/Imgp_2.html?identifyParcel=${encodeURIComponent(parcelQuery)}`;
  return isSafeHttpUrl(url) ? url : 'https://mapy.geoportal.gov.pl/';
}

export function sanitizeCSVCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const normalized = raw.replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(normalized) ? `'${normalized}` : normalized;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export interface CsvImportPlotPayload {
  projectId: string;
  number: string;
  teryt: string;
  importance: 'P1' | 'P3';
  priority: PlotPriority;
  status: PlotStatus;
  owners: Array<{
    name: string;
    phone: string;
    share: string;
    status: PlotStatus;
  }>;
}

export function parseCSVPlots(
  csvText: string,
  project: Project
): CsvImportPlotPayload[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const delimiter = lines[0].includes(';')
    ? ';'
    : lines[0].includes('\t')
    ? '\t'
    : ',';
  const dataLines = lines.slice(1);

  return dataLines.map((line, idx) => {
    const cols = line
      .split(delimiter)
      .map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"').trim());
    const number = cols[0] || `IMP-${idx + 1}`;
    const teryt = cols[1] || '';
    const ownerName = cols[2] || 'Właściciel z importu';
    const phone = cols[3] || '';
    const importance: 'P1' | 'P3' = cols[4] === 'P1' ? 'P1' : 'P3';

    return {
      projectId: project.id,
      number,
      teryt,
      importance,
      priority: 'NORMAL',
      status: 'W biurze',
      owners: [
        {
          name: ownerName,
          phone,
          share: '1/1',
          status: 'W biurze',
        },
      ],
    };
  });
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 15_000);
}
