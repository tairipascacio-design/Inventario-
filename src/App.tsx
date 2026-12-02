import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  Bot,
  Calendar,
  Camera,
  CheckCircle2,
  Copy,
  DollarSign,
  Eye,
  Lock,
  LogIn,
  Package,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { auth, db, signInWithGoogle, signOutUser } from './firebase';
import {
  AppTab,
  BusinessConfig,
  ChatMessage,
  InventoryItem,
  Merma,
  PatronBusinessContext,
  Purchase,
  Sale,
  SaleChannel,
  UserProfile,
} from './types';
import {
  BASE_RESTAURANT_CATEGORIES,
  DEMO_BUSINESS_NAME,
  DEMO_INVENTORY,
  DEMO_MERMAS,
  DEMO_PURCHASES,
  DEMO_SALES,
} from './sampleData';
import {
  createInventoryRecord,
  createMermaRecord,
  createPurchaseRecord,
  createSaleRecord,
  deleteInventoryRecord,
  deleteMermaRecord,
  deletePurchaseRecord,
  deleteSaleRecord,
  saveBusinessConfig,
  subscribeBusinessConfig,
  subscribeInventory,
  subscribeMermas,
  subscribePurchases,
  subscribeSales,
  syncUserAndClaimPendingLicense,
} from './services/tenantFirestore';
import { CompressedTicketResult, compressTicketImage } from './utils/imageCompression';
import { exportFullAccountingCSV } from './utils/csvExport';
import { PaywallModal } from './components/PaywallModal';
import { OnboardingModal } from './components/OnboardingModal';
import { SettingsView } from './components/SettingsView';

const SALE_CHANNELS: SaleChannel[] = [
  'Restaurante',
  'Para Llevar',
  'Plataformas (Rappi/Didi)',
  'Eventos',
];

function formatMoney(val: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
  }).format(val);
}

interface ToastState {
  type: 'success' | 'error' | 'info';
  message: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('resumen');
  const [selectedDate, setSelectedDate] = useState<string>(
    () => new Date().toISOString().split('T')[0]
  );

  // Auth & License State
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [refreshingLicense, setRefreshingLicense] = useState<boolean>(false);

  // Tenant Firestore Data (only populated when isPro === true)
  const [businessConfig, setBusinessConfig] = useState<BusinessConfig | null>(null);
  const [configLoaded, setConfigLoaded] = useState<boolean>(false);
  const [savingOnboarding, setSavingOnboarding] = useState<boolean>(false);

  const [realPurchases, setRealPurchases] = useState<Purchase[]>([]);
  const [realSales, setRealSales] = useState<Sale[]>([]);
  const [realMermas, setRealMermas] = useState<Merma[]>([]);
  const [realInventory, setRealInventory] = useState<InventoryItem[]>([]);
  const [firestoreFatalError, setFirestoreFatalError] = useState<Error | null>(null);

  // Modals & UI Feedback
  const [paywallOpen, setPaywallOpen] = useState<boolean>(false);
  const [paywallReason, setPaywallReason] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [previewTicketUrl, setPreviewTicketUrl] = useState<string | null>(null);

  // Camera & Ticket Compression State
  const [showCameraModal, setShowCameraModal] = useState<boolean>(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isAnalyzingTicket, setIsAnalyzingTicket] = useState<boolean>(false);
  const [compressedTicket, setCompressedTicket] = useState<CompressedTicketResult | null>(null);
  const [savingRecord, setSavingRecord] = useState<boolean>(false);

  // Forms
  const [newPurchase, setNewPurchase] = useState({
    date: new Date().toISOString().split('T')[0],
    category: BASE_RESTAURANT_CATEGORIES[0],
    detail: '',
    supplier: '',
    total: '',
  });

  const [newSale, setNewSale] = useState({
    date: new Date().toISOString().split('T')[0],
    channel: 'Restaurante' as SaleChannel,
    notes: '',
    amount: '',
  });

  const [newMerma, setNewMerma] = useState({
    date: new Date().toISOString().split('T')[0],
    category: BASE_RESTAURANT_CATEGORIES[0],
    description: '',
    value: '',
  });

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newInvItem, setNewInvItem] = useState({
    name: '',
    category: BASE_RESTAURANT_CATEGORIES[0],
    quantity: '',
    unit: 'kg',
    unitCost: '',
  });

  // El Patrón AI Chat State
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isChatting, setIsChatting] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Throw fatal Firestore errors to ErrorBoundary
  if (firestoreFatalError) {
    throw firestoreFatalError;
  }

  const isPro = Boolean(userProfile?.isProInventory === true);
  const isDemoMode = !isPro;

  const businessName = isPro
    ? businessConfig?.nombreNegocio || 'Mi Negocio'
    : DEMO_BUSINESS_NAME;

  const categories = useMemo(() => {
    if (isPro && businessConfig?.categorias && businessConfig.categorias.length > 0) {
      return businessConfig.categorias;
    }
    return BASE_RESTAURANT_CATEGORIES;
  }, [isPro, businessConfig]);

  const purchases = isPro ? realPurchases : DEMO_PURCHASES;
  const sales = isPro ? realSales : DEMO_SALES;
  const mermas = isPro ? realMermas : DEMO_MERMAS;
  const inventory = isPro ? realInventory : DEMO_INVENTORY;

  const showToast = useCallback((type: ToastState['type'], message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // Keep form default categories synced when user's categories change
  useEffect(() => {
    if (categories.length === 0) return;
    setNewPurchase((prev) =>
      categories.includes(prev.category) ? prev : { ...prev, category: categories[0] }
    );
    setNewMerma((prev) =>
      categories.includes(prev.category) ? prev : { ...prev, category: categories[0] }
    );
    setNewInvItem((prev) =>
      categories.includes(prev.category) ? prev : { ...prev, category: categories[0] }
    );
  }, [categories]);

  // Set dynamic El Patrón welcome message once business name is ready
  useEffect(() => {
    if (isPro && chatMessages.length === 0) {
      setChatMessages([
        {
          role: 'model',
          text: `¡Oye chico! Bienvenido al cuarto de guerra de ${businessName}. Aquí mandan los números y vamos a poner este negocio a facturar como se debe. ¿Qué revisamos hoy: utilidad, compras, mermas o tu inventario?`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    }
  }, [isPro, businessName, chatMessages.length]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // 1. Firebase Auth listener + Pending License Claim
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setUserProfile(null);
        setBusinessConfig(null);
        setConfigLoaded(false);
        setRealPurchases([]);
        setRealSales([]);
        setRealMermas([]);
        setRealInventory([]);
        setChatMessages([]);
        setAuthReady(true);
        return;
      }

      try {
        const profile = await syncUserAndClaimPendingLicense(fbUser);
        setUserProfile(profile);
        if (profile.isProInventory) {
          setPaywallOpen(false);
        }
      } catch (err) {
        console.error('Error sincronizando usuario:', err);
        setUserProfile({
          uid: fbUser.uid,
          email: fbUser.email || '',
          displayName: fbUser.displayName || 'Usuario',
          isProInventory: false,
        });
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  // 2. Real-time listener on usuarios/{uid} so license activation unlocks immediately
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const unsubUser = onSnapshot(
      doc(db, 'usuarios', firebaseUser.uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        setUserProfile((prev) => ({
          uid: firebaseUser.uid,
          email: String(data.email || prev?.email || firebaseUser.email || ''),
          displayName: String(data.displayName || prev?.displayName || firebaseUser.displayName || 'Usuario'),
          isProInventory: data.isProInventory === true,
        }));
      },
      (err) => {
        console.error('Error escuchando usuarios/{uid}:', err);
      }
    );
    return () => unsubUser();
  }, [authReady, firebaseUser]);

  // 3. Real-time tenant subcollections (ONLY attached when authenticated AND isProInventory === true)
  useEffect(() => {
    if (!authReady || !firebaseUser || !isPro) {
      setConfigLoaded(false);
      return;
    }

    const uid = firebaseUser.uid;
    const onErr = (err: Error) => setFirestoreFatalError(err);

    const unsubConfig = subscribeBusinessConfig(
      uid,
      (cfg) => {
        setBusinessConfig(cfg);
        setConfigLoaded(true);
      },
      onErr
    );
    const unsubPurchases = subscribePurchases(uid, setRealPurchases, onErr);
    const unsubSales = subscribeSales(uid, setRealSales, onErr);
    const unsubMermas = subscribeMermas(uid, setRealMermas, onErr);
    const unsubInventory = subscribeInventory(uid, setRealInventory, onErr);

    return () => {
      unsubConfig();
      unsubPurchases();
      unsubSales();
      unsubMermas();
      unsubInventory();
    };
  }, [authReady, firebaseUser, isPro]);

  // Totals
  const totalSales = useMemo(
    () => sales.reduce((acc, s) => acc + Number(s.amount || 0), 0),
    [sales]
  );
  const totalPurchases = useMemo(
    () => purchases.reduce((acc, p) => acc + Number(p.total || 0), 0),
    [purchases]
  );
  const totalMermas = useMemo(
    () => mermas.reduce((acc, m) => acc + Number(m.value || 0), 0),
    [mermas]
  );
  const netProfit = totalSales - totalPurchases - totalMermas;
  const totalInventoryValue = useMemo(
    () => inventory.reduce((acc, i) => acc + Number(i.quantity || 0) * Number(i.unitCost || 0), 0),
    [inventory]
  );

  // Paywall gate helper
  const openPaywall = (reason?: string) => {
    setPaywallReason(reason);
    setPaywallOpen(true);
  };

  const requirePro = (reason?: string): boolean => {
    if (!isPro) {
      openPaywall(reason);
      return false;
    }
    return true;
  };

  const handleSelectTab = (tab: AppTab) => {
    if (tab === 'patron' && !isPro) {
      openPaywall('El asesor inteligente "El Patrón" analiza tus números reales y requiere Licencia Vitalicia.');
      return;
    }
    setActiveTab(tab);
  };

  // Auth handlers
  const handleSignInGoogle = async () => {
    setAuthLoading(true);
    try {
      const cred = await signInWithGoogle();
      const profile = await syncUserAndClaimPendingLicense(cred.user);
      setUserProfile(profile);
      if (profile.isProInventory) {
        setPaywallOpen(false);
        showToast('success', 'Licencia Vitalicia verificada. Bienvenido a tu panel.');
      } else {
        showToast('info', 'Sesión iniciada. Adquiere tu Licencia Vitalicia para desbloquear el guardado.');
      }
    } catch (err) {
      console.error('Google sign-in error:', err);
      showToast('error', 'No se pudo completar el inicio de sesión con Google.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRefreshLicense = async () => {
    if (!firebaseUser) return;
    setRefreshingLicense(true);
    try {
      const profile = await syncUserAndClaimPendingLicense(firebaseUser);
      setUserProfile(profile);
      if (profile.isProInventory) {
        setPaywallOpen(false);
        showToast('success', '¡Licencia Vitalicia activada! Ya puedes operar tu negocio sin límites.');
      } else {
        showToast('info', 'Aún no detectamos el pago en tu cuenta. Si acabas de pagar, espera unos segundos y vuelve a verificar.');
      }
    } catch (err) {
      console.error('Refresh license error:', err);
      showToast('error', 'Error al verificar el estado de tu licencia.');
    } finally {
      setRefreshingLicense(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setActiveTab('resumen');
    showToast('info', 'Sesión cerrada. Ahora estás en Modo Demo.');
  };

  // Onboarding completion
  const handleCompleteOnboarding = async (nombreNegocio: string, chosenCategories: string[]) => {
    if (!firebaseUser || !isPro) return;
    setSavingOnboarding(true);
    try {
      await saveBusinessConfig(
        firebaseUser.uid,
        {
          nombreNegocio,
          categorias: chosenCategories,
          onboardingCompletado: true,
        },
        Boolean(businessConfig)
      );
      showToast('success', `Espacio configurado para "${nombreNegocio}".`);
    } catch (err) {
      console.error('Onboarding save error:', err);
      showToast('error', 'No se pudo guardar la configuración inicial.');
    } finally {
      setSavingOnboarding(false);
    }
  };

  const handleUpdateBusinessName = async (newName: string) => {
    if (!firebaseUser || !requirePro()) return;
    await saveBusinessConfig(
      firebaseUser.uid,
      {
        nombreNegocio: newName,
        categorias: categories,
        onboardingCompletado: true,
      },
      Boolean(businessConfig)
    );
    showToast('success', 'Nombre del negocio actualizado.');
  };

  // Camera & Ticket Compression + Authenticated OCR
  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
    }
    setShowCameraModal(false);
  };

  const startCamera = async () => {
    if (!requirePro('Activa tu Licencia Vitalicia para escanear y guardar tickets de compra.')) {
      return;
    }
    setShowCameraModal(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error('Camera access error:', err);
      setShowCameraModal(false);
      showToast('error', 'No se pudo abrir la cámara. Verifica permisos o sube una foto del ticket.');
    }
  };

  const processCompressedTicket = async (result: CompressedTicketResult) => {
    setCompressedTicket(result);
    if (!auth.currentUser) return;

    setIsAnalyzingTicket(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch('/api/analyze-ticket', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          imageBase64: result.base64,
          mimeType: 'image/jpeg',
          categories,
        }),
      });

      if (res.status === 403) {
        openPaywall('Tu sesión requiere Licencia Vitalicia activa para analizar tickets.');
        return;
      }

      const data = await res.json();
      if (res.ok && data && !data.error) {
        setNewPurchase((prev) => ({
          ...prev,
          supplier: data.supplier || prev.supplier,
          date: /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? data.date : prev.date,
          category: categories.includes(data.category) ? data.category : prev.category,
          total: typeof data.total === 'number' && data.total > 0 ? String(data.total) : prev.total,
          detail:
            Array.isArray(data.items) && data.items.length > 0
              ? data.items
                  .map((i: { qty?: number; unit?: string; name?: string }) =>
                    `${i.qty ?? 1} ${i.unit ?? 'pza'} ${i.name ?? ''}`.trim()
                  )
                  .join(', ')
              : prev.detail,
        }));
        showToast('success', `Ticket comprimido (${result.sizeKB} KB) y leído automáticamente.`);
      } else {
        showToast('info', `Ticket comprimido (${result.sizeKB} KB). Completa los datos manualmente.`);
      }
    } catch (err) {
      console.error('Ticket OCR error:', err);
      showToast('info', `Ticket comprimido (${result.sizeKB} KB). Completa los datos manualmente.`);
    } finally {
      setIsAnalyzingTicket(false);
    }
  };

  const capturePhoto = async () => {
    if (!videoRef.current) return;
    try {
      const compressed = await compressTicketImage(videoRef.current, 800, 0.6);
      stopCamera();
      await processCompressedTicket(compressed);
    } catch (err) {
      stopCamera();
      console.error('Capture compression error:', err);
      showToast('error', 'No se pudo capturar y comprimir la foto del ticket.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!requirePro('Activa tu Licencia Vitalicia para subir tickets de compra reales.')) {
      return;
    }

    try {
      const compressed = await compressTicketImage(file, 800, 0.6);
      await processCompressedTicket(compressed);
    } catch (err) {
      console.error('File compression error:', err);
      showToast('error', 'No se pudo procesar la imagen seleccionada.');
    }
  };

  // CRUD Handlers (all strictly gated by requirePro)
  const handleAddPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requirePro('Activa tu Licencia Vitalicia para registrar compras en tu contabilidad.')) {
      return;
    }
    if (!firebaseUser) return;

    if (!compressedTicket) {
      showToast('error', 'La foto del ticket es obligatoria para guardar una compra.');
      return;
    }
    const parsedTotal = parseFloat(newPurchase.total);
    if (!newPurchase.detail.trim() || Number.isNaN(parsedTotal) || parsedTotal < 0) {
      showToast('error', 'Ingresa el detalle y un monto válido para la compra.');
      return;
    }

    setSavingRecord(true);
    try {
      await createPurchaseRecord(firebaseUser.uid, {
        date: newPurchase.date,
        category: newPurchase.category,
        detail: newPurchase.detail,
        supplier: newPurchase.supplier || 'Proveedor General',
        total: parsedTotal,
        ticketBlob: compressedTicket.blob,
        compressedDataUrl: compressedTicket.dataUrl,
      });
      setNewPurchase({
        date: new Date().toISOString().split('T')[0],
        category: categories[0] || BASE_RESTAURANT_CATEGORIES[0],
        detail: '',
        supplier: '',
        total: '',
      });
      setCompressedTicket(null);
      showToast('success', 'Compra y ticket comprimido guardados en la nube.');
    } catch (err) {
      console.error('Save purchase error:', err);
      showToast('error', 'No se pudo guardar la compra. Intenta nuevamente.');
    } finally {
      setSavingRecord(false);
    }
  };

  const handleDeletePurchase = async (purchase: Purchase) => {
    if (!requirePro('Activa tu Licencia Vitalicia para modificar o eliminar registros.')) return;
    if (!firebaseUser) return;
    try {
      await deletePurchaseRecord(firebaseUser.uid, purchase);
      showToast('info', 'Compra eliminada.');
    } catch (err) {
      console.error('Delete purchase error:', err);
      showToast('error', 'No se pudo eliminar la compra.');
    }
  };

  const handleAddSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requirePro('Activa tu Licencia Vitalicia para registrar ventas reales.')) return;
    if (!firebaseUser) return;

    const parsedAmount = parseFloat(newSale.amount);
    if (Number.isNaN(parsedAmount) || parsedAmount < 0) {
      showToast('error', 'Ingresa un monto vendido válido.');
      return;
    }

    setSavingRecord(true);
    try {
      await createSaleRecord(firebaseUser.uid, {
        date: newSale.date,
        channel: newSale.channel,
        notes: newSale.notes || 'Venta del día',
        amount: parsedAmount,
      });
      setNewSale({
        date: new Date().toISOString().split('T')[0],
        channel: 'Restaurante',
        notes: '',
        amount: '',
      });
      showToast('success', 'Venta registrada en tu corte.');
    } catch (err) {
      console.error('Save sale error:', err);
      showToast('error', 'No se pudo guardar la venta.');
    } finally {
      setSavingRecord(false);
    }
  };

  const handleDeleteSale = async (saleId: string) => {
    if (!requirePro('Activa tu Licencia Vitalicia para modificar o eliminar registros.')) return;
    if (!firebaseUser) return;
    try {
      await deleteSaleRecord(firebaseUser.uid, saleId);
      showToast('info', 'Venta eliminada.');
    } catch (err) {
      console.error('Delete sale error:', err);
      showToast('error', 'No se pudo eliminar la venta.');
    }
  };

  const handleAddMerma = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requirePro('Activa tu Licencia Vitalicia para registrar mermas.')) return;
    if (!firebaseUser) return;

    const parsedVal = parseFloat(newMerma.value);
    if (!newMerma.description.trim() || Number.isNaN(parsedVal) || parsedVal < 0) {
      showToast('error', 'Ingresa la descripción y el valor económico de la merma.');
      return;
    }

    setSavingRecord(true);
    try {
      await createMermaRecord(firebaseUser.uid, {
        date: newMerma.date,
        category: newMerma.category,
        description: newMerma.description,
        value: parsedVal,
      });
      setNewMerma({
        date: new Date().toISOString().split('T')[0],
        category: categories[0] || BASE_RESTAURANT_CATEGORIES[0],
        description: '',
        value: '',
      });
      showToast('success', 'Merma registrada en tu control de costos.');
    } catch (err) {
      console.error('Save merma error:', err);
      showToast('error', 'No se pudo guardar la merma.');
    } finally {
      setSavingRecord(false);
    }
  };

  const handleDeleteMerma = async (mermaId: string) => {
    if (!requirePro('Activa tu Licencia Vitalicia para modificar o eliminar registros.')) return;
    if (!firebaseUser) return;
    try {
      await deleteMermaRecord(firebaseUser.uid, mermaId);
      showToast('info', 'Merma eliminada.');
    } catch (err) {
      console.error('Delete merma error:', err);
      showToast('error', 'No se pudo eliminar la merma.');
    }
  };

  const handleAddCategory = async () => {
    if (!requirePro('Activa tu Licencia Vitalicia para crear categorías personalizadas.')) return;
    if (!firebaseUser) return;
    const clean = newCategoryName.trim().slice(0, 60);
    if (!clean) return;
    if (categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      showToast('info', 'Esa categoría ya existe.');
      return;
    }
    if (categories.length >= 40) {
      showToast('error', 'Alcanzaste el límite de 40 categorías.');
      return;
    }
    try {
      await saveBusinessConfig(
        firebaseUser.uid,
        {
          nombreNegocio: businessName,
          categorias: [...categories, clean],
          onboardingCompletado: true,
        },
        Boolean(businessConfig)
      );
      setNewCategoryName('');
      showToast('success', `Categoría "${clean}" añadida.`);
    } catch (err) {
      console.error('Add category error:', err);
      showToast('error', 'No se pudo añadir la categoría.');
    }
  };

  const handleAddInventoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requirePro('Activa tu Licencia Vitalicia para gestionar tu inventario real.')) return;
    if (!firebaseUser) return;

    const qty = parseFloat(newInvItem.quantity);
    const cost = parseFloat(newInvItem.unitCost);
    if (!newInvItem.name.trim() || Number.isNaN(qty) || Number.isNaN(cost) || qty < 0 || cost < 0) {
      showToast('error', 'Completa correctamente nombre, cantidad y costo unitario.');
      return;
    }

    setSavingRecord(true);
    try {
      await createInventoryRecord(firebaseUser.uid, {
        name: newInvItem.name,
        category: newInvItem.category,
        quantity: qty,
        unit: newInvItem.unit || 'pza',
        unitCost: cost,
      });
      setNewInvItem({
        name: '',
        category: categories[0] || BASE_RESTAURANT_CATEGORIES[0],
        quantity: '',
        unit: 'kg',
        unitCost: '',
      });
      showToast('success', 'Insumo guardado en el inventario.');
    } catch (err) {
      console.error('Save inventory error:', err);
      showToast('error', 'No se pudo guardar el insumo.');
    } finally {
      setSavingRecord(false);
    }
  };

  const handleDeleteInventoryItem = async (itemId: string) => {
    if (!requirePro('Activa tu Licencia Vitalicia para modificar o eliminar insumos.')) return;
    if (!firebaseUser) return;
    try {
      await deleteInventoryRecord(firebaseUser.uid, itemId);
      showToast('info', 'Insumo eliminado del inventario.');
    } catch (err) {
      console.error('Delete inventory error:', err);
      showToast('error', 'No se pudo eliminar el insumo.');
    }
  };

  // El Patrón AI Chat (Secure Backend Proxy with Firebase ID Token)
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requirePro('Activa tu Licencia Vitalicia para conversar con El Patrón.')) return;
    if (!chatInput.trim() || isChatting || !auth.currentUser) return;

    const userPrompt = chatInput.trim();
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const updatedHistory: ChatMessage[] = [
      ...chatMessages,
      { role: 'user', text: userPrompt, timestamp: timeNow },
    ];
    setChatMessages(updatedHistory);
    setChatInput('');
    setIsChatting(true);

    try {
      const token = await auth.currentUser.getIdToken();
      const proxyUrl = (import.meta.env.VITE_AI_PROXY_URL || '/api/patron').trim() || '/api/patron';

      const contextoNegocio: PatronBusinessContext = {
        nombreNegocio: businessName,
        fechaCorte: selectedDate,
        resumen: {
          ventasTotales: totalSales,
          comprasTotales: totalPurchases,
          mermasTotales: totalMermas,
          utilidadNeta: netProfit,
          valorInventario: totalInventoryValue,
          cantidadVentas: sales.length,
          cantidadCompras: purchases.length,
          cantidadMermas: mermas.length,
          cantidadInsumos: inventory.length,
        },
        categorias: categories,
        ultimasVentas: sales.slice(0, 10).map((s) => ({
          date: s.date,
          channel: s.channel,
          notes: s.notes,
          amount: s.amount,
        })),
        ultimasCompras: purchases.slice(0, 10).map((p) => ({
          date: p.date,
          category: p.category,
          supplier: p.supplier,
          detail: p.detail,
          total: p.total,
        })),
        ultimasMermas: mermas.slice(0, 10).map((m) => ({
          date: m.date,
          category: m.category,
          description: m.description,
          value: m.value,
        })),
        inventarioResumen: inventory.slice(0, 25).map((i) => ({
          name: i.name,
          category: i.category,
          quantity: i.quantity,
          unit: i.unit,
          unitCost: i.unitCost,
        })),
      };

      const res = await fetch(proxyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: userPrompt,
          contextoNegocio,
          historial: updatedHistory.slice(0, -1).map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      if (res.status === 403) {
        openPaywall('El servidor verificó que necesitas Licencia Vitalicia activa para usar El Patrón.');
        return;
      }

      if (res.status === 429) {
        const limitMsg = 'Alcanzaste tu límite diario de consultas con El Patrón. Vuelve mañana.';
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'model',
            text: limitMsg,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        showToast('info', limitMsg);
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Error al consultar al servidor de IA.');
      }

      setChatMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: data.reply || data.response || data.text || 'Consulta procesada.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      console.error('El Patrón proxy error:', err);
      setChatMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: 'Hubo un problema al conectar con el servidor de El Patrón. Intenta de nuevo en unos segundos.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsChatting(false);
    }
  };

  const handleCopySummary = async () => {
    const summaryText = [
      `CORTE FINANCIERO — ${businessName}`,
      `Fecha: ${selectedDate}`,
      `Ventas Totales: ${formatMoney(totalSales)}`,
      `Compras: ${formatMoney(totalPurchases)}`,
      `Mermas: ${formatMoney(totalMermas)}`,
      `Utilidad Neta: ${formatMoney(netProfit)}`,
      `Valor de Inventario: ${formatMoney(totalInventoryValue)}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summaryText);
      showToast('success', 'Resumen de corte copiado al portapapeles.');
    } catch {
      showToast('error', 'No se pudo copiar automáticamente.');
    }
  };

  const handleExportCsv = () => {
    if (!requirePro('Activa tu Licencia Vitalicia para exportar el respaldo contable de tu negocio.')) {
      return;
    }
    exportFullAccountingCSV({
      businessName,
      purchases,
      sales,
      mermas,
      inventory,
    });
    showToast('success', 'Respaldo contable CSV descargado.');
  };

  const navItems: Array<{ id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'resumen', label: 'Resumen', icon: TrendingUp },
    { id: 'compras', label: 'Compras', icon: ShoppingBag },
    { id: 'ventas', label: 'Ventas', icon: DollarSign },
    { id: 'mermas', label: 'Mermas', icon: AlertTriangle },
    { id: 'inventario', label: 'Inventario', icon: Package },
    { id: 'patron', label: 'El Patrón', icon: Bot },
    { id: 'ajustes', label: 'Ajustes', icon: Settings },
  ];

  const showOnboarding = Boolean(
    authReady &&
      isPro &&
      configLoaded &&
      (!businessConfig || !businessConfig.onboardingCompletado)
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-slate-950 text-slate-100 border-r border-slate-800">
        <div className="h-16 px-6 flex items-center border-b border-slate-800">
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            CortePro
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Navegación principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const isLocked = item.id === 'patron' && isDemoMode;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {isLocked && <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs space-y-1">
            <p className="font-semibold text-white truncate">{businessName}</p>
            <p className="text-slate-400 truncate">
              {isPro ? 'Licencia Vitalicia Activa' : 'Modo Demo · Solo lectura'}
            </p>
          </div>
          {!isPro && (
            <button
              type="button"
              onClick={() => openPaywall()}
              className="w-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold py-2 px-3 rounded-lg transition-colors whitespace-nowrap"
            >
              Activar Licencia Vitalicia
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar (3-zone contract) */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
          <div className="h-14 lg:h-16 max-w-6xl mx-auto px-4 lg:px-8 flex items-center justify-between gap-4">
            {/* Zone 1: Brand / Business Name */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="lg:hidden text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
                CortePro
              </span>
              <span className="lg:hidden text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="text-sm lg:text-base font-semibold text-slate-900 truncate">
                {businessName}
              </h1>
            </div>

            {/* Zone 2: Date Picker (Desktop) */}
            <div className="hidden sm:flex items-center gap-2 text-sm text-slate-600 shrink-0">
              <Calendar className="w-4 h-4 text-slate-400" />
              <label htmlFor="corte-date" className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Corte al
              </label>
              <input
                id="corte-date"
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1 text-xs font-mono tabular-nums text-slate-800"
              />
            </div>

            {/* Zone 3: Single Primary Action */}
            <div className="shrink-0">
              {isPro ? (
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar corte</span>
                </button>
              ) : firebaseUser ? (
                <button
                  type="button"
                  onClick={() => openPaywall()}
                  className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Licencia Vitalicia</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSignInGoogle}
                  disabled={authLoading}
                  className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{authLoading ? 'Entrando...' : 'Entrar con Google'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile Compact Tab Bar */}
          <nav
            className="lg:hidden border-t border-slate-100 overflow-x-auto px-2 py-1.5"
            aria-label="Navegación móvil"
          >
            <div className="flex items-center gap-1 min-w-max">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 lg:px-8 py-6 space-y-6">
          {/* Demo Mode Read-Only Banner (Non-sticky to preserve mobile viewport) */}
          {authReady && isDemoMode && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-slate-900">
                  Modo Demo de solo lectura · Datos ficticios de ejemplo
                </p>
                <p className="text-xs text-slate-600">
                  Explora libremente el Resumen, Compras, Ventas, Mermas e Inventario. Para registrar datos reales y consultar a El Patrón, activa tu Licencia Vitalicia con un solo pago único.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openPaywall()}
                className="inline-flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Desbloquear Licencia Vitalicia</span>
              </button>
            </div>
          )}

          {/* Toast Feedback Banner */}
          {toast && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-sm font-medium border flex items-center justify-between gap-3 ${
                toast.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : toast.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-slate-100 border-slate-200 text-slate-800'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-current opacity-60 hover:opacity-100 p-1"
                aria-label="Cerrar notificación"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* ================= RESUMEN DE CORTE ================= */}
          {activeTab === 'resumen' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                    Resumen de Corte
                  </h2>
                  <p className="text-sm text-slate-500 mt-0.5">
                    Estado financiero consolidado de {businessName} · Corte {selectedDate}
                  </p>
                </div>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Inventario valorizado: {formatMoney(totalInventoryValue)}
                </p>
              </div>

              {/* 4-Column KPI Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                  <p className="text-xs font-medium text-slate-500">Ventas Totales</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                    {formatMoney(totalSales)}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {sales.length} movimiento(s)
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                  <p className="text-xs font-medium text-slate-500">Compras de Insumos</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-rose-700">
                    {formatMoney(totalPurchases)}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {purchases.length} ticket(s)
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                  <p className="text-xs font-medium text-slate-500">Mermas Registradas</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-amber-700">
                    {formatMoney(totalMermas)}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {mermas.length} incidencia(s)
                  </p>
                </div>

                <div className="bg-slate-900 border border-slate-900 rounded-xl p-5 space-y-2 text-white">
                  <p className="text-xs font-medium text-slate-300">Utilidad Neta</p>
                  <p
                    className={`text-2xl font-bold font-mono tabular-nums ${
                      netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatMoney(netProfit)}
                  </p>
                  <p className="text-xs text-slate-400 font-mono tabular-nums">
                    Margen:{' '}
                    {totalSales > 0 ? `${((netProfit / totalSales) * 100).toFixed(1)}%` : '0.0%'}
                  </p>
                </div>
              </div>

              {/* Recent Activity Two-Column Split */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
                  <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Últimas Compras Registradas
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('compras')}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Ver todas
                    </button>
                  </div>
                  {purchases.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Sin compras registradas todavía.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {purchases.slice(0, 5).map((p) => (
                        <div key={p.id} className="py-3.5 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">{p.detail}</p>
                            <p className="text-xs text-slate-500 mt-0.5 truncate">
                              {p.category} · {p.supplier} · {p.date}
                            </p>
                          </div>
                          <span className="font-mono tabular-nums text-sm font-semibold text-rose-700 shrink-0">
                            -{formatMoney(p.total)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
                  <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                    <h3 className="text-sm font-semibold text-slate-900">Ventas Recientes</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('ventas')}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Ver todas
                    </button>
                  </div>
                  {sales.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Sin ventas registradas todavía.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {sales.slice(0, 5).map((s) => (
                        <div key={s.id} className="py-3.5 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">{s.channel}</p>
                            <p className="text-xs text-slate-500 mt-0.5 truncate">
                              {s.notes} · {s.date}
                            </p>
                          </div>
                          <span className="font-mono tabular-nums text-sm font-semibold text-emerald-700 shrink-0">
                            +{formatMoney(s.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* El Patrón Quick Access Strip */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                    <Bot className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Asesor Financiero &ldquo;El Patrón&rdquo;
                    </h3>
                    <p className="text-sm text-slate-600 mt-0.5">
                      Analiza tus márgenes reales, detecta fugas por merma y recibe acciones directas sobre tus costos e inventario.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectTab('patron')}
                  className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium px-4 py-2.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Bot className="w-4 h-4" />
                  <span>Consultar a El Patrón</span>
                </button>
              </section>
            </div>
          )}

          {/* ================= COMPRAS CON TICKET ================= */}
          {activeTab === 'compras' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  Compras con Ticket Obligatorio
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Cada foto de ticket se comprime automáticamente en tu navegador (máx. 800px, JPEG 60%) antes de guardarse en la nube.
                </p>
              </div>

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold py-2.5 px-4 rounded-lg transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Tomar foto al ticket</span>
                  </button>
                  <label
                    onClick={(e) => {
                      if (!isPro) {
                        e.preventDefault();
                        openPaywall('Activa tu Licencia Vitalicia para subir tickets de compra reales.');
                      }
                    }}
                    className="inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold py-2.5 px-4 rounded-lg cursor-pointer transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Subir imagen de ticket</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {isAnalyzingTicket && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 flex items-center gap-3 text-sm text-slate-700">
                    <RefreshCw className="w-4 h-4 animate-spin text-slate-900 shrink-0" />
                    <span>Analizando comprobante comprimido con IA para rellenar los campos...</span>
                  </div>
                )}

                {compressedTicket && !isAnalyzingTicket && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <img
                        src={compressedTicket.dataUrl}
                        alt="Vista previa de ticket comprimido"
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 object-cover rounded-md border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Ticket optimizado listo para subir</span>
                        </p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                          {compressedTicket.width}×{compressedTicket.height}px · {compressedTicket.sizeKB} KB · JPEG 0.6
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCompressedTicket(null)}
                      className="text-slate-400 hover:text-rose-600 p-1.5"
                      aria-label="Quitar ticket"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <form onSubmit={handleAddPurchase} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Fecha
                      </label>
                      <input
                        type="date"
                        value={newPurchase.date}
                        onChange={(e) => setNewPurchase({ ...newPurchase, date: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Categoría
                      </label>
                      <select
                        value={newPurchase.category}
                        onChange={(e) => setNewPurchase({ ...newPurchase, category: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                      >
                        {categories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Detalle de insumos comprados
                      </label>
                      <input
                        type="text"
                        maxLength={400}
                        placeholder="Ej. 10 kg pollo, 5 kg cebolla, 2 L aceite"
                        value={newPurchase.detail}
                        onChange={(e) => setNewPurchase({ ...newPurchase, detail: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Proveedor / Tienda
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        placeholder="Ej. Distribuidora Central"
                        value={newPurchase.supplier}
                        onChange={(e) => setNewPurchase({ ...newPurchase, supplier: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Total pagado (MXN)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={newPurchase.total}
                        onChange={(e) => setNewPurchase({ ...newPurchase, total: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm font-mono tabular-nums font-semibold"
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingRecord}
                      className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold py-2.5 px-4 rounded-lg transition-colors"
                    >
                      {savingRecord ? 'Subiendo comprobante...' : 'Guardar Compra'}
                    </button>
                  </div>
                </form>
              </section>

              {/* Purchases Table */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">Historial de Compras</h3>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    Total: {formatMoney(totalPurchases)}
                  </span>
                </div>
                {purchases.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-10">
                    No hay compras registradas todavía.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {purchases.map((p) => (
                      <div
                        key={p.id}
                        className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          {p.ticketUrl ? (
                            <button
                              type="button"
                              onClick={() => setPreviewTicketUrl(p.ticketUrl)}
                              className="relative group shrink-0 rounded-md overflow-hidden border border-slate-200"
                              title="Ver comprobante"
                            >
                              <img
                                src={p.ticketUrl}
                                alt={`Ticket de ${p.supplier}`}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 object-cover"
                              />
                              <span className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <Eye className="w-4 h-4 text-white" />
                              </span>
                            </button>
                          ) : (
                            <div className="w-11 h-11 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-[11px] font-medium text-slate-500 shrink-0">
                              Ticket
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">{p.detail}</p>
                            <p className="text-xs text-slate-500 mt-0.5 truncate">
                              {p.category} · {p.supplier} · {p.date}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                          <span className="font-mono tabular-nums text-sm font-bold text-rose-700">
                            {formatMoney(p.total)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeletePurchase(p)}
                            className="text-slate-400 hover:text-rose-600 p-1.5 rounded-md transition-colors"
                            aria-label="Eliminar compra"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ================= VENTAS ================= */}
          {activeTab === 'ventas' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">Ventas Diarias</h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Registra ingresos por canal de venta para calcular tu utilidad real al instante.
                </p>
              </div>

              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <form onSubmit={handleAddSale} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Fecha
                      </label>
                      <input
                        type="date"
                        value={newSale.date}
                        onChange={(e) => setNewSale({ ...newSale, date: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Canal de venta
                      </label>
                      <select
                        value={newSale.channel}
                        onChange={(e) =>
                          setNewSale({ ...newSale, channel: e.target.value as SaleChannel })
                        }
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                      >
                        {SALE_CHANNELS.map((ch) => (
                          <option key={ch} value={ch}>
                            {ch}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Notas / Detalle
                      </label>
                      <input
                        type="text"
                        maxLength={300}
                        placeholder="Ej. Turno comida, 35 comandas"
                        value={newSale.notes}
                        onChange={(e) => setNewSale({ ...newSale, notes: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Total vendido (MXN)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={newSale.amount}
                        onChange={(e) => setNewSale({ ...newSale, amount: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm font-mono tabular-nums font-semibold"
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingRecord}
                    className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold py-2.5 px-6 rounded-lg transition-colors"
                  >
                    {savingRecord ? 'Guardando...' : 'Guardar Venta'}
                  </button>
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">Registro de Ventas</h3>
                  <span className="text-xs font-mono tabular-nums text-emerald-700 font-semibold">
                    Total: {formatMoney(totalSales)}
                  </span>
                </div>
                {sales.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-10">
                    No hay ventas registradas todavía.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {sales.map((s) => (
                      <div
                        key={s.id}
                        className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{s.channel}</p>
                          <p className="text-xs text-slate-500 mt-0.5 truncate">
                            {s.notes} · {s.date}
                          </p>
                        </div>
                        <div className="flex items-center gap-4 shrink-0">
                          <span className="font-mono tabular-nums text-sm font-bold text-emerald-700">
                            +{formatMoney(s.amount)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteSale(s.id)}
                            className="text-slate-400 hover:text-rose-600 p-1.5 rounded-md transition-colors"
                            aria-label="Eliminar venta"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ================= MERMAS ================= */}
          {activeTab === 'mermas' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  Control de Mermas
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Registra desperdicios, caducidades o sobrantes para frenar fugas en cocina.
                </p>
              </div>

              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <form onSubmit={handleAddMerma} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Fecha
                      </label>
                      <input
                        type="date"
                        value={newMerma.date}
                        onChange={(e) => setNewMerma({ ...newMerma, date: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Categoría
                      </label>
                      <select
                        value={newMerma.category}
                        onChange={(e) => setNewMerma({ ...newMerma, category: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                      >
                        {categories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Qué se perdió / sobró
                      </label>
                      <input
                        type="text"
                        maxLength={300}
                        placeholder="Ej. 2 L de crema caducada o porción quemada"
                        value={newMerma.description}
                        onChange={(e) => setNewMerma({ ...newMerma, description: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Valor perdido (MXN)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={newMerma.value}
                        onChange={(e) => setNewMerma({ ...newMerma, value: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm font-mono tabular-nums font-semibold"
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingRecord}
                    className="w-full sm:w-auto bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold py-2.5 px-6 rounded-lg transition-colors"
                  >
                    {savingRecord ? 'Guardando...' : 'Registrar Merma'}
                  </button>
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">Historial de Mermas</h3>
                  <span className="text-xs font-mono tabular-nums text-amber-700 font-semibold">
                    Total: {formatMoney(totalMermas)}
                  </span>
                </div>
                {mermas.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-10">
                    Sin mermas registradas todavía.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {mermas.map((m) => (
                      <div
                        key={m.id}
                        className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {m.description}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5 truncate">
                            {m.category} · {m.date}
                          </p>
                        </div>
                        <div className="flex items-center gap-4 shrink-0">
                          <span className="font-mono tabular-nums text-sm font-bold text-amber-700">
                            -{formatMoney(m.value)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteMerma(m.id)}
                            className="text-slate-400 hover:text-rose-600 p-1.5 rounded-md transition-colors"
                            aria-label="Eliminar merma"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ================= INVENTARIO ================= */}
          {activeTab === 'inventario' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                    Inventario por Categoría
                  </h2>
                  <p className="text-sm text-slate-500 mt-0.5">
                    Controla existencias y capital invertido en almacén.
                  </p>
                </div>
                <p className="text-sm font-mono tabular-nums font-bold text-slate-900">
                  Valor total: {formatMoney(totalInventoryValue)}
                </p>
              </div>

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                {/* Add Category */}
                <div className="pb-6 border-b border-slate-100 space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Añadir nueva categoría
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={60}
                      placeholder="Ej. Bebidas, Panadería, Limpieza"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      className="flex-1 bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={handleAddCategory}
                      className="inline-flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Añadir categoría</span>
                    </button>
                  </div>
                </div>

                {/* Add Inventory Item */}
                <form onSubmit={handleAddInventoryItem} className="space-y-4">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Registrar producto en inventario
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Insumo
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        placeholder="Ej. Arroz grano largo"
                        value={newInvItem.name}
                        onChange={(e) => setNewInvItem({ ...newInvItem, name: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Categoría
                      </label>
                      <select
                        value={newInvItem.category}
                        onChange={(e) => setNewInvItem({ ...newInvItem, category: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                      >
                        {categories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Cantidad
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0"
                        value={newInvItem.quantity}
                        onChange={(e) => setNewInvItem({ ...newInvItem, quantity: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Unidad
                      </label>
                      <input
                        type="text"
                        maxLength={24}
                        placeholder="kg, L, pza"
                        value={newInvItem.unit}
                        onChange={(e) => setNewInvItem({ ...newInvItem, unit: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Costo unitario (MXN)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={newInvItem.unitCost}
                        onChange={(e) => setNewInvItem({ ...newInvItem, unitCost: e.target.value })}
                        className="w-full bg-white border border-slate-300 focus:border-slate-900 focus:outline-none rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingRecord}
                    className="w-full sm:w-auto bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold py-2.5 px-6 rounded-lg transition-colors"
                  >
                    {savingRecord ? 'Guardando...' : 'Guardar Insumo'}
                  </button>
                </form>
              </section>

              {/* Categorized Inventory List */}
              <div className="space-y-4">
                {categories.map((cat) => {
                  const itemsInCat = inventory.filter((i) => i.category === cat);
                  const catTotal = itemsInCat.reduce(
                    (acc, i) => acc + Number(i.quantity) * Number(i.unitCost),
                    0
                  );
                  return (
                    <section
                      key={cat}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                    >
                      <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
                        <div>
                          <h4 className="text-sm font-semibold text-slate-900">{cat}</h4>
                          <p className="text-xs text-slate-500">
                            {itemsInCat.length} insumo(s) registrado(s)
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                          {formatMoney(catTotal)}
                        </span>
                      </div>

                      {itemsInCat.length === 0 ? (
                        <p className="px-6 py-4 text-xs text-slate-400">
                          Sin existencias registradas en esta categoría.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {itemsInCat.map((item) => (
                            <div
                              key={item.id}
                              className="px-6 py-3 flex items-center justify-between gap-4 text-sm hover:bg-slate-50/70 transition-colors"
                            >
                              <div className="min-w-0">
                                <span className="font-medium text-slate-900">{item.name}</span>
                                <span className="text-xs text-slate-500 font-mono tabular-nums ml-2">
                                  {item.quantity} {item.unit} · {formatMoney(item.unitCost)}/{item.unit}
                                </span>
                              </div>
                              <div className="flex items-center gap-4 shrink-0">
                                <span className="font-mono tabular-nums font-semibold text-slate-900">
                                  {formatMoney(item.quantity * item.unitCost)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteInventoryItem(item.id)}
                                  className="text-slate-400 hover:text-rose-600 p-1 rounded-md transition-colors"
                                  aria-label={`Eliminar ${item.name}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================= EL PATRÓN AI CHAT ================= */}
          {activeTab === 'patron' && isPro && (
            <section className="bg-white border border-slate-200 rounded-xl flex flex-col h-[640px] overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-950 text-white">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-800 flex items-center justify-center shrink-0">
                    <Bot className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold truncate">
                      Asesor Inteligente &ldquo;El Patrón&rdquo;
                    </h2>
                    <p className="text-xs text-slate-400 truncate">
                      Conectado en tiempo real al corte de {businessName}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
                  Conexión segura
                </span>
              </div>

              <div className="flex-1 p-5 overflow-y-auto space-y-4 bg-slate-50">
                {chatMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-xl px-4 py-3 text-sm ${
                        msg.role === 'user'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-800 border border-slate-200'
                      }`}
                    >
                      <p className="leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                      <p
                        className={`text-[11px] font-mono tabular-nums mt-1.5 text-right ${
                          msg.role === 'user' ? 'text-slate-400' : 'text-slate-400'
                        }`}
                      >
                        {msg.timestamp}
                      </p>
                    </div>
                  </div>
                ))}
                {isChatting && (
                  <div className="flex justify-start">
                    <div className="bg-white border border-slate-200 text-slate-600 rounded-xl px-4 py-3 text-sm flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-slate-900" />
                      <span>El Patrón está revisando tus números...</span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <form
                onSubmit={handleSendChat}
                className="p-4 bg-white border-t border-slate-200 flex items-center gap-2"
              >
                <input
                  type="text"
                  maxLength={1000}
                  placeholder={`Pregúntale a El Patrón sobre costos, mermas o utilidad de ${businessName}...`}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  className="flex-1 bg-slate-50 border border-slate-300 focus:border-slate-900 focus:bg-white focus:outline-none rounded-lg px-4 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={isChatting || !chatInput.trim()}
                  className="inline-flex items-center justify-center bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white p-2.5 rounded-lg transition-colors shrink-0"
                  aria-label="Enviar consulta"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </section>
          )}

          {/* ================= AJUSTES ================= */}
          {activeTab === 'ajustes' && (
            <SettingsView
              user={userProfile}
              isPro={isPro}
              businessName={businessName}
              recordCounts={{
                purchases: purchases.length,
                sales: sales.length,
                mermas: mermas.length,
                inventory: inventory.length,
              }}
              onUpdateBusinessName={handleUpdateBusinessName}
              onExportCsv={handleExportCsv}
              onOpenPaywall={openPaywall}
              onSignInGoogle={handleSignInGoogle}
              onSignOut={handleSignOut}
              authLoading={authLoading}
            />
          )}
        </main>
      </div>

      {/* Camera Capture Modal */}
      {showCameraModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold">Capturar Ticket de Compra</h3>
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="text-slate-400 hover:text-white p-1"
                aria-label="Cerrar cámara"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative bg-black min-h-[340px] flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover max-h-[60vh]"
              />
              <div className="absolute inset-6 border border-dashed border-white/50 rounded-lg pointer-events-none flex items-end justify-center pb-3">
                <span className="bg-slate-950/75 text-white text-xs px-3 py-1 rounded-md">
                  Alinea el ticket completo dentro del recuadro
                </span>
              </div>
            </div>

            <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={stopCamera}
                className="px-4 py-2 text-sm font-medium text-slate-300 hover:text-white rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={capturePhoto}
                className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold px-5 py-2.5 rounded-lg transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>Capturar y comprimir</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ticket Lightbox Modal */}
      {previewTicketUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewTicketUrl(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Comprobante de compra</h3>
              <button
                type="button"
                onClick={() => setPreviewTicketUrl(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
                aria-label="Cerrar vista previa"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center">
              <img
                src={previewTicketUrl}
                alt="Comprobante de ticket"
                referrerPolicy="no-referrer"
                className="max-h-[70vh] w-auto rounded-lg border border-slate-200 object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Lifetime License Paywall Modal */}
      <PaywallModal
        isOpen={paywallOpen}
        onClose={() => setPaywallOpen(false)}
        user={userProfile}
        authLoading={authLoading}
        onSignInGoogle={handleSignInGoogle}
        onRefreshLicense={handleRefreshLicense}
        refreshingLicense={refreshingLicense}
        triggerReason={paywallReason}
      />

      {/* First-Login Business Onboarding Modal (Pro Users Only) */}
      <OnboardingModal
        isOpen={showOnboarding}
        saving={savingOnboarding}
        onComplete={handleCompleteOnboarding}
      />
    </div>
  );
}
