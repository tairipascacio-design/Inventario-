import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../firebase';
import { BusinessConfig, InventoryItem, Merma, Purchase, Sale, SaleChannel, UserProfile } from '../types';

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  return 0;
}

function clampStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Sincroniza usuarios/{uid} y verifica si existe una licencia vitalicia pendiente
 * en licencias_pendientes/{email}. Si existe, la traslada atómicamente a usuarios/{uid}
 * (isProInventory: true) y elimina el documento pendiente.
 */
export async function syncUserAndClaimPendingLicense(firebaseUser: User): Promise<UserProfile> {
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email || '').trim();
  const emailLower = email.toLowerCase();
  const displayName = clampStr(firebaseUser.displayName || email.split('@')[0] || 'Usuario', 120);

  const userRef = doc(db, 'usuarios', uid);
  const userPath = `usuarios/${uid}`;

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const existingData = existingSnap.exists() ? existingSnap.data() : null;
  let isProInventory = existingData?.isProInventory === true;

  // Buscar licencia pendiente por correo solo si aún no está activa
  let matchedPendingEmailId: string | null = null;
  if (!isProInventory && email && firebaseUser.emailVerified) {
    const candidateEmails = email === emailLower ? [emailLower] : [email, emailLower];
    for (const candidate of candidateEmails) {
      const pendingPath = `licencias_pendientes/${candidate}`;
      try {
        const pendingSnap = await getDoc(doc(db, 'licencias_pendientes', candidate));
        if (pendingSnap.exists()) {
          matchedPendingEmailId = candidate;
          break;
        }
      } catch (error) {
        // Si el documento no existe o está bloqueado, continuamos sin romper el login
        console.warn(`No se pudo consultar licencia pendiente en ${pendingPath}:`, error);
      }
    }
  }

  if (matchedPendingEmailId) {
    const batch = writeBatch(db);
    const pendingRef = doc(db, 'licencias_pendientes', matchedPendingEmailId);

    if (!existingSnap.exists()) {
      batch.set(userRef, {
        uid,
        email,
        displayName,
        isProInventory: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(userRef, {
        isProInventory: true,
        displayName,
        updatedAt: serverTimestamp(),
      });
    }

    batch.delete(pendingRef);

    try {
      await batch.commit();
      isProInventory = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${userPath} + licencias_pendientes/${matchedPendingEmailId}`);
    }
  } else if (!existingSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid,
        email,
        displayName,
        isProInventory: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  }

  return {
    uid,
    email,
    displayName,
    isProInventory,
  };
}

export function subscribeBusinessConfig(
  uid: string,
  onData: (config: BusinessConfig | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `usuarios/${uid}/config/general`;
  return onSnapshot(
    doc(db, 'usuarios', uid, 'config', 'general'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        ownerId: String(data.ownerId || uid),
        nombreNegocio: String(data.nombreNegocio || ''),
        categorias: Array.isArray(data.categorias) ? data.categorias.map(String) : [],
        onboardingCompletado: Boolean(data.onboardingCompletado),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveBusinessConfig(
  uid: string,
  payload: { nombreNegocio: string; categorias: string[]; onboardingCompletado: boolean },
  existsAlready: boolean
): Promise<void> {
  const path = `usuarios/${uid}/config/general`;
  const refDoc = doc(db, 'usuarios', uid, 'config', 'general');
  const cleanName = clampStr(payload.nombreNegocio, 100);
  const cleanCategories = Array.from(
    new Set(
      payload.categorias
        .map((c) => clampStr(c, 60))
        .filter((c) => c.length > 0)
    )
  ).slice(0, 40);

  if (!cleanName || cleanCategories.length === 0) {
    throw new Error('Debes indicar el nombre del negocio y al menos una categoría.');
  }

  try {
    if (existsAlready) {
      await updateDoc(refDoc, {
        nombreNegocio: cleanName,
        categorias: cleanCategories,
        onboardingCompletado: Boolean(payload.onboardingCompletado),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(refDoc, {
        ownerId: uid,
        nombreNegocio: cleanName,
        categorias: cleanCategories,
        onboardingCompletado: Boolean(payload.onboardingCompletado),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existsAlready ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export function subscribePurchases(
  uid: string,
  onData: (items: Purchase[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `usuarios/${uid}/compras`;
  const q = query(collection(db, 'usuarios', uid, 'compras'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Purchase[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          date: String(data.date || ''),
          category: String(data.category || ''),
          detail: String(data.detail || ''),
          supplier: String(data.supplier || ''),
          total: Number(data.total || 0),
          ticketUrl: String(data.ticketUrl || ''),
          ticketPath: typeof data.ticketPath === 'string' ? data.ticketPath : undefined,
          createdAtMs: toMillis(data.createdAt),
        };
      });
      list.sort((a, b) => (b.date.localeCompare(a.date) || (b.createdAtMs || 0) - (a.createdAtMs || 0)));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function uploadCompressedTicketToStorage(
  uid: string,
  purchaseId: string,
  blob: Blob,
  compressedDataUrl: string
): Promise<{ ticketUrl: string; ticketPath?: string }> {
  const ticketPath = `usuarios/${uid}/tickets/${purchaseId}.jpg`;
  try {
    const storageRef = ref(storage, ticketPath);
    await uploadBytes(storageRef, blob, { contentType: 'image/jpeg' });
    const downloadUrl = await getDownloadURL(storageRef);
    return { ticketUrl: downloadUrl, ticketPath };
  } catch (err) {
    // Si el bucket de Storage aún no tiene reglas desplegadas en el proyecto,
    // usamos la imagen JPEG ya comprimida (<= 800px, calidad 0.6) como respaldo seguro.
    console.warn('Storage upload fallback (deploy storage.rules to store in bucket):', err);
    if (compressedDataUrl.length <= 195000 && compressedDataUrl.startsWith('data:image/jpeg;base64,')) {
      return { ticketUrl: compressedDataUrl };
    }
    throw new Error('No se pudo subir el comprobante a Storage. Verifica tu conexión o configuración de Storage.');
  }
}

export async function createPurchaseRecord(
  uid: string,
  input: {
    date: string;
    category: string;
    detail: string;
    supplier: string;
    total: number;
    ticketBlob: Blob;
    compressedDataUrl: string;
  }
): Promise<void> {
  const id = generateDocId('cmp');
  const path = `usuarios/${uid}/compras/${id}`;

  const { ticketUrl, ticketPath } = await uploadCompressedTicketToStorage(
    uid,
    id,
    input.ticketBlob,
    input.compressedDataUrl
  );

  const docPayload: Record<string, unknown> = {
    ownerId: uid,
    date: clampStr(input.date, 10),
    category: clampStr(input.category, 60),
    detail: clampStr(input.detail, 400),
    supplier: clampStr(input.supplier || 'Proveedor General', 120),
    total: Math.max(0, Number(input.total)),
    ticketUrl,
    createdAt: serverTimestamp(),
  };

  if (ticketPath) {
    docPayload.ticketPath = clampStr(ticketPath, 300);
  }

  try {
    await setDoc(doc(db, 'usuarios', uid, 'compras', id), docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deletePurchaseRecord(uid: string, purchase: Purchase): Promise<void> {
  const path = `usuarios/${uid}/compras/${purchase.id}`;
  try {
    await deleteDoc(doc(db, 'usuarios', uid, 'compras', purchase.id));
    if (purchase.ticketPath) {
      deleteObject(ref(storage, purchase.ticketPath)).catch(() => {
        // Ignorar si el objeto ya no existe en Storage
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeSales(
  uid: string,
  onData: (items: Sale[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `usuarios/${uid}/ventas`;
  const q = query(collection(db, 'usuarios', uid, 'ventas'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Sale[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          date: String(data.date || ''),
          channel: (data.channel || 'Restaurante') as SaleChannel,
          notes: String(data.notes || ''),
          amount: Number(data.amount || 0),
          createdAtMs: toMillis(data.createdAt),
        };
      });
      list.sort((a, b) => (b.date.localeCompare(a.date) || (b.createdAtMs || 0) - (a.createdAtMs || 0)));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createSaleRecord(
  uid: string,
  input: { date: string; channel: SaleChannel; notes: string; amount: number }
): Promise<void> {
  const id = generateDocId('vnt');
  const path = `usuarios/${uid}/ventas/${id}`;
  try {
    await setDoc(doc(db, 'usuarios', uid, 'ventas', id), {
      ownerId: uid,
      date: clampStr(input.date, 10),
      channel: input.channel,
      notes: clampStr(input.notes || 'Venta del día', 300),
      amount: Math.max(0, Number(input.amount)),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSaleRecord(uid: string, saleId: string): Promise<void> {
  const path = `usuarios/${uid}/ventas/${saleId}`;
  try {
    await deleteDoc(doc(db, 'usuarios', uid, 'ventas', saleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMermas(
  uid: string,
  onData: (items: Merma[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `usuarios/${uid}/mermas`;
  const q = query(collection(db, 'usuarios', uid, 'mermas'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Merma[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          date: String(data.date || ''),
          category: String(data.category || ''),
          description: String(data.description || ''),
          value: Number(data.value || 0),
          createdAtMs: toMillis(data.createdAt),
        };
      });
      list.sort((a, b) => (b.date.localeCompare(a.date) || (b.createdAtMs || 0) - (a.createdAtMs || 0)));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createMermaRecord(
  uid: string,
  input: { date: string; category: string; description: string; value: number }
): Promise<void> {
  const id = generateDocId('mrm');
  const path = `usuarios/${uid}/mermas/${id}`;
  try {
    await setDoc(doc(db, 'usuarios', uid, 'mermas', id), {
      ownerId: uid,
      date: clampStr(input.date, 10),
      category: clampStr(input.category, 60),
      description: clampStr(input.description, 300),
      value: Math.max(0, Number(input.value)),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMermaRecord(uid: string, mermaId: string): Promise<void> {
  const path = `usuarios/${uid}/mermas/${mermaId}`;
  try {
    await deleteDoc(doc(db, 'usuarios', uid, 'mermas', mermaId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeInventory(
  uid: string,
  onData: (items: InventoryItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `usuarios/${uid}/inventario`;
  const q = query(collection(db, 'usuarios', uid, 'inventario'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: InventoryItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          name: String(data.name || ''),
          category: String(data.category || ''),
          quantity: Number(data.quantity || 0),
          unit: String(data.unit || 'pza'),
          unitCost: Number(data.unitCost || 0),
          createdAtMs: toMillis(data.createdAt),
        };
      });
      list.sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createInventoryRecord(
  uid: string,
  input: { name: string; category: string; quantity: number; unit: string; unitCost: number }
): Promise<void> {
  const id = generateDocId('inv');
  const path = `usuarios/${uid}/inventario/${id}`;
  try {
    await setDoc(doc(db, 'usuarios', uid, 'inventario', id), {
      ownerId: uid,
      name: clampStr(input.name, 120),
      category: clampStr(input.category, 60),
      quantity: Math.max(0, Number(input.quantity)),
      unit: clampStr(input.unit || 'pza', 24),
      unitCost: Math.max(0, Number(input.unitCost)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteInventoryRecord(uid: string, itemId: string): Promise<void> {
  const path = `usuarios/${uid}/inventario/${itemId}`;
  try {
    await deleteDoc(doc(db, 'usuarios', uid, 'inventario', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
