import React, { useEffect, useRef, useState } from 'react';
import { Building2, FolderPlus, Pencil, X } from 'lucide-react';
import { Project } from '../types/crm';

const INVESTOR_PRESETS = [
  { label: 'Zicom', value: 'Zicom' },
  { label: 'FCA', value: 'FCA' },
  { label: 'OPL', value: 'OPL (Orange Polska)' },
];

interface ProjectModalProps {
  mode: 'create' | 'edit';
  initialProject?: Project | null;
  defaultInvestor?: string;
  onClose: () => void;
  onSave: (data: { name: string; precinct: string; investor: string }) => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  mode,
  initialProject,
  defaultInvestor = 'OPL (Orange Polska)',
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(initialProject?.name ?? '');
  const [precinct, setPrecinct] = useState(initialProject?.precinct ?? '');
  const [investor, setInvestor] = useState(
    initialProject?.investor ?? defaultInvestor
  );
  const investorInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(initialProject?.name ?? '');
    setPrecinct(initialProject?.precinct ?? '');
    setInvestor(initialProject?.investor ?? defaultInvestor);
  }, [initialProject, defaultInvestor, mode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !precinct.trim()) return;
    onSave({
      name: name.trim(),
      precinct: precinct.trim(),
      investor: investor.trim() || defaultInvestor,
    });
  };

  const isPresetSelected = INVESTOR_PRESETS.some(
    (p) => p.value.toLowerCase() === investor.trim().toLowerCase()
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200/80">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              {mode === 'edit' ? (
                <Pencil className="w-4 h-4" />
              ) : (
                <FolderPlus className="w-4 h-4" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">
                {mode === 'edit' ? 'Edytuj projekt' : 'Dodaj nowy projekt'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {mode === 'edit'
                  ? 'Zmiany zaktualizują działki, wyjazdy i szablony wydruków'
                  : 'Nowy projekt zostanie przypisany do aktywnej przestrzeni'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white transition"
            aria-label="Zamknij okno"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nazwa projektu *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="np. Obręb Sobota"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Obręb geodezyjny *
            </label>
            <input
              type="text"
              required
              value={precinct}
              onChange={(e) => setPrecinct(e.target.value)}
              placeholder="np. Sobota"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Inwestor
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {INVESTOR_PRESETS.map((preset) => {
                const active =
                  investor.trim().toLowerCase() === preset.value.toLowerCase();
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setInvestor(preset.value)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  if (isPresetSelected) setInvestor('');
                  setTimeout(() => investorInputRef.current?.focus(), 0);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  !isPresetSelected && investor.trim().length > 0
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Własny
              </button>
            </div>
            <div className="relative">
              <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={investorInputRef}
                type="text"
                value={investor}
                onChange={(e) => setInvestor(e.target.value)}
                placeholder="Wpisz lub wybierz nazwę inwestora..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
            >
              Anuluj
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition"
            >
              {mode === 'edit' ? 'Zapisz zmiany' : 'Utwórz projekt'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
