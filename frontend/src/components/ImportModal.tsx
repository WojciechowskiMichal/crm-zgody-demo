import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Project } from '../types/crm';
import {
  CsvImportPlotPayload,
  parseCSVPlots,
  triggerBlobDownload,
} from '../utils/crmHelpers';

interface ImportModalProps {
  activeProject: Project;
  onClose: () => void;
  onImport: (plots: CsvImportPlotPayload[]) => Promise<void>;
}

const SAMPLE_CSV = `Nr działki;TERYT;Właściciel;Telefon;Ważność
215/1;021204_5.0001.215/1;Janina Majewska;600 111 222;P1
216/4;021204_5.0001.216/4;Tadeusz Wójcik;601 333 444;P3`;

const SCHEMA_COLUMNS = [
  {
    col: '1. Nr działki',
    required: true,
    example: '215/1',
    desc: 'Numer ewidencyjny działki',
  },
  {
    col: '2. TERYT',
    required: false,
    example: '021204_5.0001.215/1',
    desc: 'Pełny identyfikator działki',
  },
  {
    col: '3. Właściciel',
    required: false,
    example: 'Janina Majewska',
    desc: 'Imię i nazwisko / nazwa',
  },
  {
    col: '4. Telefon',
    required: false,
    example: '600 111 222',
    desc: 'Numer kontaktowy',
  },
  {
    col: '5. Ważność',
    required: false,
    example: 'P1 lub P3',
    desc: 'Priorytet (domyślnie P3)',
  },
];

export const ImportModal: React.FC<ImportModalProps> = ({
  activeProject,
  onClose,
  onImport,
}) => {
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);

  const parsedPlots = useMemo(
    () => parseCSVPlots(csvText, activeProject),
    [csvText, activeProject]
  );

  const loadFile = (file: File) => {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob(['\uFEFF' + SAMPLE_CSV.replace(/\n/g, '\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    triggerBlobDownload(blob, 'szablon-importu-dzialek.csv');
  };

  const handleConfirm = async () => {
    if (parsedPlots.length === 0) return;
    setImporting(true);
    try {
      await onImport(parsedPlots);
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-indigo-400" />
            <div>
              <h2 className="text-base font-bold leading-tight">
                Import działek do „{activeProject.name}”
              </h2>
              <p className="text-[11px] text-slate-300">
                Wgraj plik CSV z Excela albo wklej dane bezpośrednio z arkusza
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {/* Krok 1: Schemat kolumn i gotowy szablon */}
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-950">
                <Info className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>Schemat kolumn (pierwszy wiersz to nagłówek):</span>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <Download className="w-3.5 h-3.5" />
                Pobierz przykładowy plik (.csv)
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {SCHEMA_COLUMNS.map((item) => (
                <div
                  key={item.col}
                  className="bg-white rounded-lg border border-indigo-100 p-2 text-[11px]"
                >
                  <div className="font-bold text-slate-800 flex items-center justify-between gap-1">
                    <span>{item.col}</span>
                    {item.required && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold">
                        Wym.
                      </span>
                    )}
                  </div>
                  <div className="text-slate-500 mt-0.5">{item.desc}</div>
                  <div className="mt-1 font-mono text-[10px] text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded truncate">
                    {item.example}
                  </div>
                </div>
              ))}
            </div>

            <p className="text-[11px] text-slate-600">
              Obsługiwane separatory: <strong>średnik (;)</strong>,{' '}
              <strong>przecinek (,)</strong> oraz{' '}
              <strong>wklejenie prosto z Excela (Tab)</strong>.
            </p>
          </div>

          {/* Krok 2: Strefa Drag & Drop */}
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-xl border-2 border-dashed cursor-pointer transition ${
              isDragging
                ? 'border-indigo-500 bg-indigo-50'
                : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/30'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div className="text-xs">
                <p className="font-semibold text-slate-800">
                  {fileName
                    ? `Wczytano plik: ${fileName}`
                    : 'Przeciągnij i upuść plik .csv tutaj albo kliknij, aby wybrać'}
                </p>
                <p className="text-slate-500 mt-0.5">
                  Możesz też wkleić wiersze z Excela bezpośrednio w pole poniżej
                </p>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold shrink-0">
              Wybierz plik .csv
            </span>
            <input
              type="file"
              accept=".csv,.txt,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {/* Krok 3: Edytor tekstu + szybkie akcje */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">
                Zawartość do importu:
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCsvText(SAMPLE_CSV);
                    setFileName(null);
                  }}
                  className="text-indigo-600 hover:text-indigo-800 font-semibold"
                >
                  Wstaw przykład
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => {
                    setCsvText('Nr działki;TERYT;Właściciel;Telefon;Ważność\n');
                    setFileName(null);
                  }}
                  className="text-slate-500 hover:text-rose-600 font-semibold inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Wyczyść dane
                </button>
              </div>
            </div>

            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Nr działki;TERYT;Właściciel;Telefon;Ważność"
              className="w-full p-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Krok 4: Podgląd rozpoznanych działek */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                <CheckCircle2
                  className={`w-4 h-4 ${
                    parsedPlots.length > 0
                      ? 'text-emerald-600'
                      : 'text-slate-400'
                  }`}
                />
                Podgląd rozpoznanych działek: <strong>{parsedPlots.length}</strong>
              </span>
              {parsedPlots.length > 5 && (
                <span className="text-slate-500">
                  Pokazuję pierwsze 5 z {parsedPlots.length}
                </span>
              )}
            </div>

            {parsedPlots.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/70 text-[11px] text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-1.5 font-semibold">Nr działki</th>
                      <th className="px-3 py-1.5 font-semibold">TERYT</th>
                      <th className="px-3 py-1.5 font-semibold">Właściciel</th>
                      <th className="px-3 py-1.5 font-semibold">Telefon</th>
                      <th className="px-3 py-1.5 font-semibold">Ważność</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedPlots.slice(0, 5).map((plot, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/60">
                        <td className="px-3 py-1.5 font-semibold text-slate-900">
                          {plot.number}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-600">
                          {plot.teryt || '—'}
                        </td>
                        <td className="px-3 py-1.5 text-slate-700">
                          {plot.owners[0]?.name || '—'}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600">
                          {plot.owners[0]?.phone || '—'}
                        </td>
                        <td className="px-3 py-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              plot.importance === 'P1'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {plot.importance}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-3 text-xs text-slate-500 text-center">
                Wklej lub wczytaj przynajmniej jeden wiersz z danymi pod
                nagłówkiem.
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Anuluj
          </button>
          <button
            type="button"
            disabled={parsedPlots.length === 0 || importing}
            onClick={handleConfirm}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
          >
            {importing
              ? 'Importowanie...'
              : `Importuj (${parsedPlots.length})`}
          </button>
        </div>
      </div>
    </div>
  );
};
