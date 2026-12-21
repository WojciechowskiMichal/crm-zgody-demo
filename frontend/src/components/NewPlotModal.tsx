import React, { useState } from 'react';
import { FilePlus2, X } from 'lucide-react';
import { PlotPriority, Project } from '../types/crm';

interface NewPlotModalProps {
  activeProject: Project;
  onClose: () => void;
  onCreatePlot: (payload: {
    projectId: string;
    number: string;
    teryt: string;
    locality?: string;
    address?: string;
    importance: 'P1' | 'P3';
    priority: PlotPriority;
    owners: Array<{
      name: string;
      phone: string;
      share: string;
      status: 'W biurze';
    }>;
  }) => Promise<void>;
}

export const NewPlotModal: React.FC<NewPlotModalProps> = ({
  activeProject,
  onClose,
  onCreatePlot,
}) => {
  const [number, setNumber] = useState('');
  const [teryt, setTeryt] = useState('');
  const [locality, setLocality] = useState('');
  const [address, setAddress] = useState('');
  const [importance, setImportance] = useState<'P1' | 'P3'>('P1');
  const [priority, setPriority] = useState<PlotPriority>('NORMAL');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!number.trim()) return;
    setSubmitting(true);
    try {
      await onCreatePlot({
        projectId: activeProject.id,
        number: number.trim(),
        teryt: teryt.trim(),
        locality: locality.trim(),
        address: address.trim(),
        importance,
        priority,
        owners: ownerName.trim()
          ? [
              {
                name: ownerName.trim(),
                phone: ownerPhone.trim(),
                share: '1/1',
                status: 'W biurze',
              },
            ]
          : [],
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FilePlus2 className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-bold">Dodaj działkę do projektu</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-900">
            Projekt: <strong>{activeProject.name}</strong> (Obręb:{' '}
            <strong>{activeProject.precinct}</strong>, Inwestor:{' '}
            <strong>{activeProject.investor}</strong>)
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Numer działki *
              </label>
              <input
                type="text"
                required
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                placeholder="np. 142/3"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kod TERYT
              </label>
              <input
                type="text"
                value={teryt}
                onChange={(e) => setTeryt(e.target.value)}
                placeholder="np. 021204_5.0001.142/3"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ważność
              </label>
              <select
                value={importance}
                onChange={(e) => setImportance(e.target.value as 'P1' | 'P3')}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="P1">P1 (Krytyczna)</option>
                <option value="P3">P3 (Standardowa)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Priorytet
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as PlotPriority)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="HIGH">Wysoki</option>
                <option value="NORMAL">Normalny</option>
                <option value="LOW">Niski</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Miejscowość (opcjonalnie)
              </label>
              <input
                type="text"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="np. Krzyżanowice"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Adres (opcjonalnie)
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="np. ul. Polna 12"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pierwszy właściciel (opcjonalnie)
              </label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Imię i nazwisko"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Telefon właściciela
              </label>
              <input
                type="text"
                value={ownerPhone}
                onChange={(e) => setOwnerPhone(e.target.value)}
                placeholder="np. +48 600 100 200"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {submitting ? 'Zapisywanie...' : 'Dodaj działkę'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
