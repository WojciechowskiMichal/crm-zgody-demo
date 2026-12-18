import JSZip from 'jszip';
import { api } from '../api/client';
import { AppSettings, Plot, Project } from '../types/crm';
import {
  getPlotConsentStats,
  getPlotSlaAlerts,
  getPlotTripsCount,
  isPositiveConsent,
  sanitizeCSVCell,
  SlaThresholds,
} from './crmHelpers';

export interface ProjectZipExportResult {
  filename: string;
  plotsCount: number;
  downloadedAttachments: number;
  failedAttachments: string[];
}

function safeFileSegment(name: string): string {
  return name.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'plik';
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function exportProjectPackageZip(params: {
  project: Project;
  plots: Plot[];
  settings: AppSettings;
  slaThresholds: SlaThresholds;
}): Promise<ProjectZipExportResult> {
  const { project, plots, settings, slaThresholds } = params;
  const zip = new JSZip();

  // 1. Raport CSV działek (z sanitizeCSVCell)
  const sep = settings.csvSeparator === ',' ? ',' : ';';
  const headers = [
    'Projekt',
    'Obręb',
    'Inwestor',
    'Numer działki',
    'TERYT',
    'Ważność',
    'Status',
    'Właściciele',
    'Udziały zgody (%)',
    'Wyjazdy',
    'Alerty SLA',
    'Załączniki',
  ];
  const csvLines = [headers.map(sanitizeCSVCell).join(sep)];

  for (const plot of plots) {
    const stats = getPlotConsentStats(plot);
    const alerts = getPlotSlaAlerts(plot, slaThresholds)
      .map((a) => a.label)
      .join(' | ');
    const ownersText = plot.owners
      .map((o) => `${o.name}${o.phone ? ` (${o.phone})` : ''} [${o.status}]`)
      .join(' | ');
    csvLines.push(
      [
        project.name,
        project.precinct,
        project.investor,
        plot.number,
        plot.teryt,
        plot.importance,
        plot.status,
        ownersText,
        `${stats.percent}%`,
        String(getPlotTripsCount(plot)),
        alerts,
        String(plot.attachments.length),
      ]
        .map(sanitizeCSVCell)
        .join(sep)
    );
  }
  zip.file('dzialki.csv', '\uFEFF' + csvLines.join('\r\n'));

  // 2. Pobieranie załączników działek z backendu
  let downloadedAttachments = 0;
  const failedAttachments: string[] = [];
  const attachmentsFolder = zip.folder('zalaczniki');

  for (const plot of plots) {
    if (!plot.attachments || plot.attachments.length === 0) continue;
    const plotFolder = attachmentsFolder?.folder(
      `Dzialka_${safeFileSegment(plot.number)}`
    );

    for (const att of plot.attachments) {
      try {
        const blob = await api.plots.downloadAttachmentBlob(att.id);
        plotFolder?.file(safeFileSegment(att.name), blob);
        downloadedAttachments++;
      } catch {
        failedAttachments.push(`Dz. ${plot.number}: ${att.name}`);
      }
    }
  }

  // 3. Podsumowanie projektu (raport.txt i raport.html)
  const totalPlots = plots.length;
  const consentsCount = plots.filter((p) => isPositiveConsent(p.status)).length;
  const mailCount = plots.filter((p) => p.status === 'Poczta').length;
  const refusalCount = plots.filter((p) => p.status === 'Odmowa').length;
  const generatedAt = new Date().toLocaleString('pl-PL');

  const txtLines = [
    `RAPORT PROJEKTU — ${settings.companyName}`,
    `============================================================`,
    `Projekt:    ${project.name}`,
    `Obręb:      ${project.precinct}`,
    `Inwestor:   ${project.investor}`,
    `Wygenerowano: ${generatedAt}`,
    ``,
    `PODSUMOWANIE KPI:`,
    `- Liczba działek: ${totalPlots}`,
    `- Zgody (wszystkie pozytywne): ${consentsCount}`,
    `- Wysłane pocztą: ${mailCount}`,
    `- Odmowy: ${refusalCount}`,
    `- Pobrane załączniki: ${downloadedAttachments}`,
    ...(failedAttachments.length > 0
      ? [
          `- Pominięte załączniki (błąd pobierania): ${failedAttachments.join(
            ', '
          )}`,
        ]
      : []),
    ``,
    `LISTA DZIAŁEK:`,
    ...plots.map((p) => {
      const stats = getPlotConsentStats(p);
      const alerts = getPlotSlaAlerts(p, slaThresholds)
        .map((a) => a.label)
        .join(', ');
      return `• Dz. ${p.number} (${p.teryt || 'brak TERYT'}) | Status: ${
        p.status
      } | Zgody: ${stats.percent}% | Właściciele: ${p.owners.length}${
        alerts ? ` | SLA: ${alerts}` : ''
      }`;
    }),
  ];
  zip.file('raport.txt', txtLines.join('\r\n'));

  const htmlRows = plots
    .map((p) => {
      const stats = getPlotConsentStats(p);
      const alerts = getPlotSlaAlerts(p, slaThresholds)
        .map((a) => a.label)
        .join(', ');
      return `<tr>
        <td>${escapeHtml(p.number)}</td>
        <td>${escapeHtml(p.teryt || '—')}</td>
        <td>${escapeHtml(p.status)}</td>
        <td>${stats.consentedCount}/${stats.totalOwners} (${stats.percent}%)</td>
        <td>${getPlotTripsCount(p)}</td>
        <td>${escapeHtml(alerts || '—')}</td>
      </tr>`;
    })
    .join('\n');

  const htmlReport = `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <title>Raport projektu ${escapeHtml(project.name)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 32px; }
    h1 { font-size: 20px; margin-bottom: 4px; }
    .meta { color: #475569; font-size: 13px; margin-bottom: 20px; }
    .kpis { display: flex; gap: 12px; margin-bottom: 20px; flex-wrap: wrap; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 14px; min-width: 140px; }
    .kpi small { display: block; color: #64748b; font-size: 11px; }
    .kpi strong { font-size: 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; font-weight: 700; }
  </style>
</head>
<body>
  <h1>Raport projektu: ${escapeHtml(project.name)}</h1>
  <div class="meta">
    Firma: <strong>${escapeHtml(settings.companyName)}</strong> • Obręb: <strong>${escapeHtml(project.precinct)}</strong> • Inwestor: <strong>${escapeHtml(project.investor)}</strong> • Wygenerowano: ${escapeHtml(generatedAt)}
  </div>
  <div class="kpis">
    <div class="kpi"><small>Liczba działek</small><strong>${totalPlots}</strong></div>
    <div class="kpi"><small>Zgody (pozytywne)</small><strong>${consentsCount}</strong></div>
    <div class="kpi"><small>Poczta</small><strong>${mailCount}</strong></div>
    <div class="kpi"><small>Odmowy</small><strong>${refusalCount}</strong></div>
    <div class="kpi"><small>Załączniki w ZIP</small><strong>${downloadedAttachments}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Działka</th>
        <th>TERYT</th>
        <th>Status</th>
        <th>Udziały / zgody</th>
        <th>Wyjazdy</th>
        <th>Alerty SLA</th>
      </tr>
    </thead>
    <tbody>
      ${htmlRows}
    </tbody>
  </table>
</body>
</html>`;
  zip.file('raport.html', htmlReport);

  // 4. Wygenerowanie i pobranie archiwum ZIP
  const blob = await zip.generateAsync({ type: 'blob' });
  const slug = safeFileSegment(project.name).toLowerCase().replace(/\s+/g, '-');
  const filename = `paczka-${slug}-${new Date().toISOString().slice(0, 10)}.zip`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  return {
    filename,
    plotsCount: totalPlots,
    downloadedAttachments,
    failedAttachments,
  };
}
