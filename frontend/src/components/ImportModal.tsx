import React, { useState } from 'react';
import { Upload, X } from 'lucide-react';
import { Project } from '../types/crm';
import { CsvImportPlotPayload, parseCSVPlots } from '../utils/crmHelpers';

interface ImportModalProps {
  activeProject: Project;
  onClose: () => void;
  onImport: (plots: CsvImportPlotPayload[]) => Promise<void>;
}

const SAMPLE_CSV = `Nr działki;TERYT;Właściciel;Telefon;Ważność
215/1;021204_5.0001.215/1;Janina Majewska;600 111 222;P1
216/4;021204_5.0001.216/4;Tadeusz Wójcik;601 333 444;P3`;

export const ImportModal: React.FC<ImportModalProps> = ({
  activeProject,
  onClose,
  onImport,
}) => {
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [previewCount, setPreviewCount] = useState<number>(2);
  const [importing, setImporting] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setCsvText(content);
      setPreviewCount(parseCSVPlots(content, activeProject).length);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleTextChange = (val: string) => {
    setCsvText(val);
    setPreviewCount(parseCSVPlots(val, activeProject).length);
  };

  const handleConfirm = async () => {
    const parsed = parseCSVPlots(csvText, activeProject);
    if (parsed.length === 0) return;
    setImporting(true);
    try {
      await onImport(parsed);
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Upload className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-bold">
              Import działek z pliku CSV do „{activeProject.name}”
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-slate-600">
              Wczytaj plik <code>.csv</code> (separator <code>;</code> lub{' '}
              <code>,</code>) lub edytuj dane poniżej.
            </p>
            <label className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold cursor-pointer shrink-0">
              Wybierz plik .csv
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          <textarea
            rows={7}
            value={csvText}
            onChange={(e) => handleTextChange(e.target.value)}
            className="w-full p-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              Rozpoznano działek do importu:{' '}
              <strong className="text-slate-900">{previewCount}</strong>
            </span>
            <span>Kolumny: Nr działki; TERYT; Właściciel; Telefon; Ważność</span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Anuluj
            </button>
            <button
              type="button"
              disabled={previewCount === 0 || importing}
              onClick={handleConfirm}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {importing ? 'Importowanie...' : `Importuj (${previewCount})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
