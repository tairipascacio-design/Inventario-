import React, { useState } from 'react';
import { Check, Plus, Store, X } from 'lucide-react';
import { BASE_RESTAURANT_CATEGORIES } from '../sampleData';

interface OnboardingModalProps {
  isOpen: boolean;
  saving: boolean;
  onComplete: (nombreNegocio: string, categorias: string[]) => Promise<void>;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  saving,
  onComplete,
}) => {
  const [nombreNegocio, setNombreNegocio] = useState('');
  const [mode, setMode] = useState<'base' | 'custom'>('base');
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [categoryInput, setCategoryInput] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleAddCustomCategory = () => {
    const clean = categoryInput.trim().slice(0, 60);
    if (!clean) return;
    if (customCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setError('Esa categoría ya está en tu lista.');
      return;
    }
    if (customCategories.length >= 40) {
      setError('Puedes agregar hasta 40 categorías.');
      return;
    }
    setCustomCategories([...customCategories, clean]);
    setCategoryInput('');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nombreNegocio.trim().slice(0, 100);
    if (!cleanName) {
      setError('Escribe el nombre de tu negocio para comenzar.');
      return;
    }

    const selectedCategories = mode === 'base' ? BASE_RESTAURANT_CATEGORIES : customCategories;
    if (selectedCategories.length === 0) {
      setError('Agrega al menos una categoría personalizada o selecciona las categorías base.');
      return;
    }

    setError('');
    await onComplete(cleanName, selectedCategories);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h2 id="onboarding-title" className="text-lg font-bold text-slate-900">
              Configura tu negocio
            </h2>
            <p className="text-xs text-slate-500">
              Personaliza tu espacio privado antes de registrar tu primer corte.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <div>
            <label htmlFor="business-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nombre de tu Negocio
            </label>
            <input
              id="business-name"
              type="text"
              maxLength={100}
              placeholder="Ej. Cocina Central, Taquería Norte, Café Alameda..."
              value={nombreNegocio}
              onChange={(e) => setNombreNegocio(e.target.value)}
              className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-slate-900"
              required
            />
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-700">
              ¿Cómo deseas iniciar tus categorías de insumos?
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setMode('base');
                  setError('');
                }}
                className={`text-left p-4 rounded-lg border transition-colors ${
                  mode === 'base'
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-slate-900">Categorías base</span>
                  {mode === 'base' && <Check className="w-4 h-4 text-slate-900" />}
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Carnes, Lácteos, Abarrotes, Frutas y verduras, Secos y Desechables.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('custom');
                  setError('');
                }}
                className={`text-left p-4 rounded-lg border transition-colors ${
                  mode === 'custom'
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-slate-900">Personalizadas</span>
                  {mode === 'custom' && <Check className="w-4 h-4 text-slate-900" />}
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Empieza desde cero y define tus propias categorías a medida.
                </p>
              </button>
            </div>

            {mode === 'custom' && (
              <div className="pt-2 space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={60}
                    placeholder="Nombre de categoría (ej. Café en grano, Panadería)"
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomCategory();
                      }
                    }}
                    className="flex-1 bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomCategory}
                    className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium px-3.5 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Agregar</span>
                  </button>
                </div>

                {customCategories.length > 0 ? (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-40 overflow-y-auto">
                    {customCategories.map((cat) => (
                      <div key={cat} className="flex items-center justify-between px-3 py-2 text-sm">
                        <span className="text-slate-800">{cat}</span>
                        <button
                          type="button"
                          onClick={() => setCustomCategories(customCategories.filter((c) => c !== cat))}
                          className="text-slate-400 hover:text-rose-600 p-1"
                          aria-label={`Quitar ${cat}`}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Agrega al menos una categoría para organizar tus compras, mermas e inventario.
                  </p>
                )}
              </div>
            )}
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold py-3 px-4 rounded-lg transition-colors"
          >
            {saving ? 'Guardando configuración...' : 'Comenzar a usar mi panel'}
          </button>
        </form>
      </div>
    </div>
  );
};
