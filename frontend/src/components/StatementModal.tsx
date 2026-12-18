import React, { useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { Plot, Project, StatementTemplateId } from '../types/crm';

interface StatementModalProps {
  plot: Plot;
  project: Project;
  companyName?: string;
  onClose: () => void;
}

const TEMPLATE_OPTIONS: Array<{ id: StatementTemplateId; label: string }> = [
  { id: 'zgoda_zwykla', label: 'Zgoda na wejście w teren (Standard)' },
  { id: 'zgoda_warunkowa', label: 'Zgoda warunkowa (z uwagami)' },
  { id: 'oswiadczenie_c', label: 'Oświadczenie C (Prawo do dysponowania)' },
  { id: 'pismo_poczta', label: 'Pismo przewodnie do wysyłki pocztowej' },
];

function buildTemplateContent(
  templateId: StatementTemplateId,
  plot: Plot,
  project: Project
): { title: string; body: string } {
  const ownersList =
    plot.owners.map((o) => `${o.name} (udział ${o.share})`).join(', ') ||
    'Właściciel nieruchomości';

  switch (templateId) {
    case 'zgoda_zwykla':
      return {
        title: 'OŚWIADCZENIE WŁAŚCICIELA NIERUCHOMOŚCI O WYRAŻENIU ZGODY',
        body: `Ja/My niżej podpisany/i: ${ownersList}, będący właścicielem/współwłaścicielem działki nr ${plot.number}, obręb ${project.precinct} (TERYT: ${plot.teryt || '—'}), niniejszym wyrażam(y) zgodę na wejście na teren nieruchomości oraz budowę i późniejszą eksploatację infrastruktury telekomunikacyjnej/energetycznej na rzecz Inwestora: ${project.investor}.`,
      };
    case 'zgoda_warunkowa':
      return {
        title: 'ZGODA WARUNKOWA NA REALIZACJĘ INWESTYCJI',
        body: `Działając jako właściciel/współwłaściciel (${ownersList}) działki nr ${plot.number}, obręb ${project.precinct} (TERYT: ${plot.teryt || '—'}), wyrażam zgodę na realizację inwestycji przez ${project.investor} pod warunkiem spełnienia poniższych uzgodnień terenowych.`,
      };
    case 'oswiadczenie_c':
      return {
        title: 'OŚWIADCZENIE C — UZGODNIENIE LOKALIZACJI INFRASTRUKTURY',
        body: `Dotyczy nieruchomości: działka nr ${plot.number}, obręb ${project.precinct}, TERYT: ${plot.teryt || '—'}. Podmiot dysponujący: ${ownersList}. Niniejszym potwierdza się uzgodnienie trasy projektowanego przyłącza/linii realizowanej dla ${project.investor} zgodnie z załączoną mapą sytuacyjną.`,
      };
    case 'pismo_poczta':
      return {
        title: 'WNIOSEK O WYRAŻENIE ZGODY NA REALIZACJĘ INFRASTRUKTURY',
        body: `Szanowni Państwo (${ownersList}),\n\nw imieniu Inwestora ${project.investor} zwracamy się z uprzejmą prośbą o zapoznanie się z projektem przebiegu infrastruktury przez działkę nr ${plot.number} (obręb ${project.precinct}, TERYT: ${plot.teryt || '—'}) oraz odesłanie podpisanego egzemplarza oświadczenia w załączonej kopercie zwrotnej.`,
      };
  }
}

export const StatementModal: React.FC<StatementModalProps> = ({
  plot,
  project,
  companyName = 'Przykładowa Firma Sp. z o.o.',
  onClose,
}) => {
  const [templateId, setTemplateId] =
    useState<StatementTemplateId>('zgoda_zwykla');
  const initial = useMemo(
    () => buildTemplateContent(templateId, plot, project),
    [templateId, plot, project]
  );

  const [docTitle, setDocTitle] = useState(initial.title);
  const [docBody, setDocBody] = useState(initial.body);
  const [extraConditions, setExtraConditions] = useState(
    'Przywrócenie terenu do stanu pierwotnego po zakończeniu prac ziemnych.'
  );
  const [cityDate, setCityDate] = useState(
    `${project.precinct}, dnia ${new Date().toLocaleDateString('pl-PL')}`
  );

  const handleSelectTemplate = (id: StatementTemplateId) => {
    setTemplateId(id);
    const next = buildTemplateContent(id, plot, project);
    setDocTitle(next.title);
    setDocBody(next.body);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-100 rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[95vh]">
        <div className="no-print px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">
              Generator i edytor oświadczeń A4 — Działka nr {plot.number}
            </h2>
            <p className="text-xs text-slate-400">
              Edytuj treść przed wydrukiem. Wydruk (@media print) ukrywa
              interfejs aplikacji.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              Drukuj A4 / Zapisz PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-slate-800 text-slate-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="no-print px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 mr-1">
            Szablon:
          </span>
          {TEMPLATE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectTemplate(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                templateId === opt.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto flex-1 flex justify-center">
          <div className="print-sheet bg-white shadow-lg border border-slate-200 w-full max-w-[210mm] min-h-[260mm] p-10 sm:p-12 text-slate-900 flex flex-col justify-between">
            <div className="space-y-6">
              <div className="flex items-start justify-between border-b border-slate-300 pb-4">
                <div>
                  <p className="text-xs uppercase tracking-widest text-slate-500 font-semibold">
                    {companyName} • CRM-Zgody
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    Inwestor: <strong>{project.investor}</strong> | Obręb:{' '}
                    <strong>{project.precinct}</strong> | Działka nr{' '}
                    <strong>{plot.number}</strong>
                  </p>
                </div>
                <input
                  type="text"
                  value={cityDate}
                  onChange={(e) => setCityDate(e.target.value)}
                  className="text-right text-xs text-slate-700 border-b border-dashed border-slate-300 focus:outline-none print:border-none"
                />
              </div>

              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                className="w-full text-center text-base font-bold uppercase tracking-wide border-b border-dashed border-slate-300 pb-2 focus:outline-none print:border-none"
              />

              <textarea
                rows={7}
                value={docBody}
                onChange={(e) => setDocBody(e.target.value)}
                className="w-full text-sm leading-relaxed text-justify border border-dashed border-slate-300 rounded-lg p-3 focus:outline-none print:border-none print:p-0 resize-none"
              />

              <div>
                <p className="text-xs font-bold uppercase text-slate-700 mb-1">
                  Warunki dodatkowe / Uwagi terenowe:
                </p>
                <textarea
                  rows={3}
                  value={extraConditions}
                  onChange={(e) => setExtraConditions(e.target.value)}
                  className="w-full text-sm border border-dashed border-slate-300 rounded-lg p-3 focus:outline-none print:border-none print:p-0 resize-none"
                />
              </div>

              <div className="pt-2">
                <p className="text-xs font-bold uppercase text-slate-700 mb-2">
                  Wykaz właścicieli / współwłaścicieli nieruchomości:
                </p>
                <table className="w-full text-xs border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-3 py-1.5 text-left">
                        Imię i nazwisko
                      </th>
                      <th className="border border-slate-300 px-3 py-1.5 text-left">
                        Udział
                      </th>
                      <th className="border border-slate-300 px-3 py-1.5 text-left">
                        Czytelny podpis
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(plot.owners.length > 0
                      ? plot.owners
                      : [
                          {
                            id: 'empty',
                            name: '........................................',
                            share: '1/1',
                            phone: '',
                            status: 'W trakcie' as const,
                          },
                        ]
                    ).map((o) => (
                      <tr key={o.id}>
                        <td className="border border-slate-300 px-3 py-3">
                          {o.name}
                        </td>
                        <td className="border border-slate-300 px-3 py-3">
                          {o.share}
                        </td>
                        <td className="border border-slate-300 px-3 py-3" />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="pt-12 flex justify-between text-xs text-slate-500 border-t border-slate-200 mt-8">
              <div>
                <p>Wygenerowano w systemie {companyName} CRM-Zgody</p>
                <p>TERYT: {plot.teryt || '—'}</p>
              </div>
              <div className="text-right">
                <p className="mb-6">.............................................</p>
                <p>Podpis przedstawiciela Inwestora</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
