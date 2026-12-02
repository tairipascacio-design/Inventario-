import React, { useState, useEffect } from 'react';
import { Download, Lock, LogIn, LogOut, Save, ShieldCheck, Store } from 'lucide-react';
import { UserProfile } from '../types';

interface SettingsViewProps {
  user: UserProfile | null;
  isPro: boolean;
  businessName: string;
  recordCounts: {
    purchases: number;
    sales: number;
    mermas: number;
    inventory: number;
  };
  onUpdateBusinessName: (newName: string) => Promise<void>;
  onExportCsv: () => void;
  onOpenPaywall: (reason?: string) => void;
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  authLoading: boolean;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  isPro,
  businessName,
  recordCounts,
  onUpdateBusinessName,
  onExportCsv,
  onOpenPaywall,
  onSignInGoogle,
  onSignOut,
  authLoading,
}) => {
  const [nameInput, setNameInput] = useState(businessName);
  const [savingName, setSavingName] = useState(false);

  useEffect(() => {
    setNameInput(businessName);
  }, [businessName]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPro) {
      onOpenPaywall('Activa tu Licencia Vitalicia para personalizar el nombre de tu negocio.');
      return;
    }
    const clean = nameInput.trim().slice(0, 100);
    if (!clean) return;
    setSavingName(true);
    try {
      await onUpdateBusinessName(clean);
    } finally {
      setSavingName(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Ajustes y Respaldo</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Estado de licencia, perfil del negocio y exportación contable autónoma.
        </p>
      </div>

      {/* Estado de Licencia */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {isPro ? (
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <Lock className="w-5 h-5 text-amber-600 shrink-0" />
              )}
              <h3 className="text-base font-semibold text-slate-900">
                {isPro ? 'Licencia Vitalicia Activa' : 'Modo Demo (Solo Lectura)'}
              </h3>
            </div>
            <p className="text-sm text-slate-600">
              {isPro
                ? 'Tu cuenta tiene acceso permanente sin cobros recurrentes. Todos tus registros están aislados en tu bóveda privada en la nube.'
                : 'Estás viendo datos ficticios de demostración. Activa tu Licencia Vitalicia de pago único para guardar la contabilidad real de tu negocio.'}
            </p>
          </div>
          {!isPro && (
            <button
              type="button"
              onClick={() => onOpenPaywall()}
              className="inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold py-2.5 px-4 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Activar Licencia Vitalicia</span>
            </button>
          )}
        </div>

        <div className="mt-5 pt-5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
          {user ? (
            <>
              <div className="text-slate-600">
                <span>Sesión iniciada como </span>
                <span className="font-semibold text-slate-900">{user.email}</span>
                <span className="text-slate-400 mx-2">·</span>
                <span className="font-mono text-xs text-slate-500">UID: {user.uid.slice(0, 10)}</span>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-slate-600 hover:text-rose-700 font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-4 h-4" />
                <span>Cerrar sesión</span>
              </button>
            </>
          ) : (
            <>
              <span className="text-slate-500">No has iniciado sesión con Google.</span>
              <button
                type="button"
                onClick={onSignInGoogle}
                disabled={authLoading}
                className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium py-2 px-4 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-4 h-4" />
                <span>{authLoading ? 'Conectando...' : 'Iniciar sesión con Google'}</span>
              </button>
            </>
          )}
        </div>
      </section>

      {/* Perfil del Negocio */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Store className="w-5 h-5 text-slate-700" />
          <h3 className="text-base font-semibold text-slate-900">Perfil del Negocio</h3>
        </div>
        <form onSubmit={handleSaveName} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            maxLength={100}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Nombre de tu negocio"
            className="flex-1 bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-slate-900"
          />
          <button
            type="submit"
            disabled={savingName}
            className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-medium py-2.5 px-4 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            <span>{savingName ? 'Guardando...' : 'Guardar nombre'}</span>
          </button>
        </form>
      </section>

      {/* Exportar Respaldo Contable (Cero Soporte) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900">
              Respaldo completo de contabilidad
            </h3>
            <p className="text-sm text-slate-600">
              Descarga en cualquier momento tu Resumen de Corte, Compras, Ventas, Mermas e Inventario en un archivo CSV compatible con Excel y Google Sheets.
            </p>
            <p className="text-xs text-slate-500 font-mono tabular-nums pt-1">
              {recordCounts.sales} ventas · {recordCounts.purchases} compras · {recordCounts.mermas} mermas · {recordCounts.inventory} insumos
            </p>
          </div>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold py-2.5 px-4 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Exportar respaldo completo (CSV)</span>
          </button>
        </div>
      </section>
    </div>
  );
};
