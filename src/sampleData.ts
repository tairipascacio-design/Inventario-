import { Purchase, Sale, Merma, InventoryItem } from './types';

export const BASE_RESTAURANT_CATEGORIES: string[] = [
  'Carnes',
  'Lácteos',
  'Abarrotes',
  'Frutas y verduras',
  'Secos',
  'Desechables',
];

export const DEMO_BUSINESS_NAME = 'Restaurante La Esquina (Demo)';

// Inline SVG receipt illustration so Demo Mode never depends on external image URLs
const DEMO_TICKET_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="300" viewBox="0 0 240 300">
    <rect width="240" height="300" rx="8" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/>
    <text x="120" y="34" text-anchor="middle" font-family="monospace" font-size="13" font-weight="bold" fill="#0f172a">TICKET DEMO</text>
    <line x1="24" y1="50" x2="216" y2="50" stroke="#cbd5e1" stroke-dasharray="4 4"/>
    <text x="24" y="76" font-family="monospace" font-size="10" fill="#475569">PROVEEDOR EJEMPLO S.A.</text>
    <text x="24" y="96" font-family="monospace" font-size="10" fill="#64748b">FOLIO: #004821</text>
    <line x1="24" y1="112" x2="216" y2="112" stroke="#cbd5e1" stroke-dasharray="4 4"/>
    <text x="24" y="138" font-family="monospace" font-size="10" fill="#0f172a">Insumos varios       $1,450.00</text>
    <text x="24" y="160" font-family="monospace" font-size="10" fill="#0f172a">Empaques             $  390.00</text>
    <line x1="24" y1="184" x2="216" y2="184" stroke="#cbd5e1" stroke-dasharray="4 4"/>
    <text x="24" y="212" font-family="monospace" font-size="12" font-weight="bold" fill="#0f172a">TOTAL:               $1,840.00</text>
    <text x="120" y="268" text-anchor="middle" font-family="monospace" font-size="9" fill="#94a3b8">COMPROBANTE DE MUESTRA</text>
  </svg>`
)}`;

const todayIso = () => new Date().toISOString().split('T')[0];
const daysAgoIso = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().split('T')[0];
};

export const DEMO_PURCHASES: Purchase[] = [
  {
    id: 'demo_p_1',
    date: todayIso(),
    category: 'Carnes',
    detail: '12 kg pechuga de pollo, 8 kg bistec de res',
    supplier: 'Distribuidora Cárnica Central (Ejemplo)',
    total: 2680,
    ticketUrl: DEMO_TICKET_SVG,
  },
  {
    id: 'demo_p_2',
    date: daysAgoIso(1),
    category: 'Frutas y verduras',
    detail: '15 kg jitomate, 10 kg cebolla, 6 kg limón, cilantro',
    supplier: 'Mercado de Abastos Local (Ejemplo)',
    total: 940,
    ticketUrl: DEMO_TICKET_SVG,
  },
  {
    id: 'demo_p_3',
    date: daysAgoIso(2),
    category: 'Abarrotes',
    detail: '2 garrafas aceite vegetal, 25 kg arroz, especias',
    supplier: 'Abarrotes Mayorista Sur (Ejemplo)',
    total: 1520,
    ticketUrl: DEMO_TICKET_SVG,
  },
  {
    id: 'demo_p_4',
    date: daysAgoIso(3),
    category: 'Desechables',
    detail: '300 contenedores biodegradables, servilletas, vasos',
    supplier: 'Empaques Express (Ejemplo)',
    total: 760,
    ticketUrl: DEMO_TICKET_SVG,
  },
];

export const DEMO_SALES: Sale[] = [
  {
    id: 'demo_s_1',
    date: todayIso(),
    channel: 'Restaurante',
    notes: 'Servicio comida y cena (48 comandas)',
    amount: 7450,
  },
  {
    id: 'demo_s_2',
    date: todayIso(),
    channel: 'Para Llevar',
    notes: 'Pedidos mostrador y WhatsApp',
    amount: 2180,
  },
  {
    id: 'demo_s_3',
    date: daysAgoIso(1),
    channel: 'Plataformas (Rappi/Didi)',
    notes: 'Corte plataformas digitales',
    amount: 3120,
  },
  {
    id: 'demo_s_4',
    date: daysAgoIso(2),
    channel: 'Eventos',
    notes: 'Banquete corporativo 25 personas',
    amount: 4600,
  },
];

export const DEMO_MERMAS: Merma[] = [
  {
    id: 'demo_m_1',
    date: todayIso(),
    category: 'Frutas y verduras',
    description: '2.5 kg aguacate sobremaduro descartado',
    value: 195,
  },
  {
    id: 'demo_m_2',
    date: daysAgoIso(2),
    category: 'Lácteos',
    description: '3 L crema ácida caducada en cámara fría',
    value: 165,
  },
];

export const DEMO_INVENTORY: InventoryItem[] = [
  {
    id: 'demo_inv_1',
    name: 'Pechuga de pollo',
    category: 'Carnes',
    quantity: 14,
    unit: 'kg',
    unitCost: 118,
  },
  {
    id: 'demo_inv_2',
    name: 'Queso Oaxaca',
    category: 'Lácteos',
    quantity: 6,
    unit: 'kg',
    unitCost: 145,
  },
  {
    id: 'demo_inv_3',
    name: 'Aceite vegetal',
    category: 'Abarrotes',
    quantity: 20,
    unit: 'L',
    unitCost: 42,
  },
  {
    id: 'demo_inv_4',
    name: 'Jitomate saladet',
    category: 'Frutas y verduras',
    quantity: 12,
    unit: 'kg',
    unitCost: 28,
  },
  {
    id: 'demo_inv_5',
    name: 'Arroz grano largo',
    category: 'Secos',
    quantity: 25,
    unit: 'kg',
    unitCost: 24,
  },
  {
    id: 'demo_inv_6',
    name: 'Contenedor kraft 1L',
    category: 'Desechables',
    quantity: 250,
    unit: 'pza',
    unitCost: 2.8,
  },
];
