import React from 'react';
import { Check, ExternalLink, Lock, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { UserProfile } from '../types';

interface PaywallModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  authLoading: boolean;
  onSignInGoogle: () => Promise<void>;
  onRefreshLicense: () => Promise<void>;
  refreshingLicense: boolean;
  triggerReason?: string;
}

function buildStripeCheckoutUrl(user: UserProfile | null): string | null {
  const rawLink = (import.meta.env.VITE_STRIPE_INVENTORY_LINK || '').trim();
  if (!rawLink) return null;

  try {
    const parsed = new URL(rawLink);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (user?.email) {
      parsed.searchParams.set('prefilled_email', user.email);
    }
    if (user?.uid) {
      parsed.searchParams.set('client_reference_id', user.uid);
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export const PaywallModal: React.FC<PaywallModalProps> = ({
  isOpen,
  onClose,
  user,
  authLoading,
  onSignInGoogle,
  onRefreshLicense,
  refreshingLicense,
  triggerReason,
}) => {
  if (!isOpen) return null;

  const checkoutUrl = buildStripeCheckoutUrl(user);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
              <ShieldCheck className="w-4 h-4" />
              <span>Acceso comercial sin mensualidades</span>
            </div>
            <h2 id="paywall-title" className="text-xl font-bold text-slate-900 tracking-tight">
              Licencia Vitalicia - Pago Único
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
            aria-label="Cerrar ventana"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {triggerReason && (
            <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
              {triggerReason}
            </p>
          )}

          <p className="text-sm text-slate-600 leading-relaxed">
            Estás explorando el <span className="font-semibold text-slate-900">Modo Demo</span> de solo lectura. Activa tu cuenta con un solo pago único de por vida para guardar la operación real de tu negocio de forma privada en la nube.
          </p>

          <ul className="space-y-2.5 text-sm text-slate-700">
            {[
              'Base de datos privada y aislada exclusivamente para tu negocio',
              'Registro ilimitado de compras con escáner y compresión automática de tickets',
              'Control diario de ventas por canal, mermas e inventario valorizado',
              'Acceso directo al asesor financiero inteligente "El Patrón"',
              'Exportación completa de contabilidad en CSV en un clic, para siempre',
            ].map((feature) => (
              <li key={feature} className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{feature}</span>
              </li>
            ))}
          </ul>

          <div className="pt-2 border-t border-slate-200 space-y-3">
            {!user ? (
              <>
                <p className="text-xs text-slate-500">
                  Paso 1: Inicia sesión con tu cuenta de Google para vincular tu licencia vitalicia a tu correo.
                </p>
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  disabled={authLoading}
                  className="w-full inline-flex items-center justify-center gap-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold py-3 px-4 rounded-lg transition-colors"
                >
                  <Lock className="w-4 h-4" />
                  <span>{authLoading ? 'Conectando con Google...' : 'Iniciar sesión con Google'}</span>
                </button>
              </>
            ) : (
              <>
                <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-600 flex items-center justify-between gap-2">
                  <div className="truncate">
                    <span className="text-slate-500">Cuenta vinculada: </span>
                    <span className="font-semibold text-slate-900">{user.email}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                    ID: {user.uid.slice(0, 8)}
                  </span>
                </div>

                {checkoutUrl ? (
                  <a
                    href={checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold py-3 px-4 rounded-lg transition-colors"
                  >
                    <span>Adquirir Licencia Vitalicia (Pago Único)</span>
                    <ExternalLink className="w-4 h-4" />
                  </a>
                ) : (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-xs text-amber-900">
                    Enlace de pago no configurado todavía. Define la variable{' '}
                    <code className="font-mono font-semibold">VITE_STRIPE_INVENTORY_LINK</code> para activar el botón de pago con Stripe.
                  </div>
                )}

                <button
                  type="button"
                  onClick={onRefreshLicense}
                  disabled={refreshingLicense}
                  className="w-full inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-sm font-medium py-2.5 px-4 rounded-lg transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshingLicense ? 'animate-spin' : ''}`} />
                  <span>{refreshingLicense ? 'Verificando licencia...' : 'Ya realicé mi pago — Verificar licencia'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
