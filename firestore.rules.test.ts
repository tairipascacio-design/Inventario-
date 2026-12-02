/**
 * Payload-First Security TDD Spec for Firestore Rules (Dirty Dozen Verification).
 * Run with @firebase/rules-unit-testing against the Firebase Emulator Suite.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: {
    uid: string | null;
    email?: string;
    email_verified?: boolean;
  };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Grant Pro on Create without pending license',
    actor: { uid: 'attacker1', email: 'attacker@example.com', email_verified: true },
    operation: 'create',
    path: 'usuarios/attacker1',
    payload: {
      uid: 'attacker1',
      email: 'attacker@example.com',
      displayName: 'Attacker',
      isProInventory: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-Grant Pro on Update without deleting pending license',
    actor: { uid: 'userFree', email: 'free@example.com', email_verified: true },
    operation: 'update',
    path: 'usuarios/userFree',
    payload: { isProInventory: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-Tenant pending license read (PII leak)',
    actor: { uid: 'attacker1', email: 'attacker@example.com', email_verified: true },
    operation: 'get',
    path: 'licencias_pendientes/victim@example.com',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-Tenant Read on ventas',
    actor: { uid: 'userB', email: 'b@example.com', email_verified: true },
    operation: 'get',
    path: 'usuarios/userA/ventas/venta_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Cross-Tenant List on compras',
    actor: { uid: 'userB', email: 'b@example.com', email_verified: true },
    operation: 'list',
    path: 'usuarios/userA/compras',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Unlicensed user writing to ventas',
    actor: { uid: 'userFree', email: 'free@example.com', email_verified: true },
    operation: 'create',
    path: 'usuarios/userFree/ventas/venta_1',
    payload: {
      ownerId: 'userFree',
      date: '2026-11-29',
      channel: 'Restaurante',
      notes: 'Unauthorized sale',
      amount: 500,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unverified email attempting to claim pending license',
    actor: { uid: 'spoof1', email: 'buyer@example.com', email_verified: false },
    operation: 'get',
    path: 'licencias_pendientes/buyer@example.com',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Shadow field injection on venta create',
    actor: { uid: 'userPro', email: 'pro@example.com', email_verified: true },
    operation: 'create',
    path: 'usuarios/userPro/ventas/venta_2',
    payload: {
      ownerId: 'userPro',
      date: '2026-11-29',
      channel: 'Restaurante',
      notes: 'Normal sale',
      amount: 100,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Identity spoofing via ownerId mismatch',
    actor: { uid: 'userPro', email: 'pro@example.com', email_verified: true },
    operation: 'create',
    path: 'usuarios/userPro/compras/compra_1',
    payload: {
      ownerId: 'victimUid',
      date: '2026-11-29',
      category: 'Carnes',
      detail: 'Test',
      supplier: 'Proveedor',
      total: 100,
      ticketUrl: 'https://example.com/t.jpg',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'ID Poisoning with invalid characters',
    actor: { uid: 'userPro', email: 'pro@example.com', email_verified: true },
    operation: 'create',
    path: 'usuarios/userPro/mermas/invalid$id@!#',
    payload: {
      ownerId: 'userPro',
      date: '2026-11-29',
      category: 'Carnes',
      description: 'Merma',
      value: 50,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Forged createdAt timestamp on inventario',
    actor: { uid: 'userPro', email: 'pro@example.com', email_verified: true },
    operation: 'create',
    path: 'usuarios/userPro/inventario/item_1',
    payload: {
      ownerId: 'userPro',
      name: 'Harina',
      category: 'Secos',
      quantity: 5,
      unit: 'kg',
      unitCost: 22,
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Array exhaustion on categorias (> 40 entries)',
    actor: { uid: 'userPro', email: 'pro@example.com', email_verified: true },
    operation: 'create',
    path: 'usuarios/userPro/config/general',
    payload: {
      ownerId: 'userPro',
      nombreNegocio: 'Mi Restaurante',
      categorias: Array.from({ length: 45 }, (_, i) => `Cat_${i}`),
      onboardingCompletado: true,
    },
    expected: 'PERMISSION_DENIED',
  },
];
