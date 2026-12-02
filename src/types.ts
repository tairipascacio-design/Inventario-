export type AppTab =
  | 'resumen'
  | 'compras'
  | 'ventas'
  | 'mermas'
  | 'inventario'
  | 'patron'
  | 'ajustes';

export type SaleChannel =
  | 'Restaurante'
  | 'Para Llevar'
  | 'Plataformas (Rappi/Didi)'
  | 'Eventos';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  isProInventory: boolean;
}

export interface BusinessConfig {
  ownerId: string;
  nombreNegocio: string;
  categorias: string[];
  onboardingCompletado: boolean;
}

export interface Purchase {
  id: string;
  ownerId?: string;
  date: string;
  category: string;
  detail: string;
  supplier: string;
  total: number;
  ticketUrl: string;
  ticketPath?: string;
  createdAtMs?: number;
}

export interface Sale {
  id: string;
  ownerId?: string;
  date: string;
  channel: SaleChannel;
  notes: string;
  amount: number;
  createdAtMs?: number;
}

export interface Merma {
  id: string;
  ownerId?: string;
  date: string;
  category: string;
  description: string;
  value: number;
  createdAtMs?: number;
}

export interface InventoryItem {
  id: string;
  ownerId?: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  unitCost: number;
  createdAtMs?: number;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  timestamp: string;
}

export interface PatronBusinessContext {
  nombreNegocio: string;
  fechaCorte: string;
  resumen: {
    ventasTotales: number;
    comprasTotales: number;
    mermasTotales: number;
    utilidadNeta: number;
    valorInventario: number;
    cantidadVentas: number;
    cantidadCompras: number;
    cantidadMermas: number;
    cantidadInsumos: number;
  };
  categorias: string[];
  ultimasVentas: Array<{ date: string; channel: string; notes: string; amount: number }>;
  ultimasCompras: Array<{ date: string; category: string; supplier: string; detail: string; total: number }>;
  ultimasMermas: Array<{ date: string; category: string; description: string; value: number }>;
  inventarioResumen: Array<{ name: string; category: string; quantity: number; unit: string; unitCost: number }>;
}
