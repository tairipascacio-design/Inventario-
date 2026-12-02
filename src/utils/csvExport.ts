import { InventoryItem, Merma, Purchase, Sale } from '../types';

function escapeCsvCell(value: string | number | undefined | null): string {
  let str = value === undefined || value === null ? '' : String(value);
  // Mitigate spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function row(cells: Array<string | number | undefined | null>): string {
  return cells.map(escapeCsvCell).join(',');
}

export function exportFullAccountingCSV(params: {
  businessName: string;
  purchases: Purchase[];
  sales: Sale[];
  mermas: Merma[];
  inventory: InventoryItem[];
}) {
  const { businessName, purchases, sales, mermas, inventory } = params;
  const totalSales = sales.reduce((acc, s) => acc + Number(s.amount || 0), 0);
  const totalPurchases = purchases.reduce((acc, p) => acc + Number(p.total || 0), 0);
  const totalMermas = mermas.reduce((acc, m) => acc + Number(m.value || 0), 0);
  const netProfit = totalSales - totalPurchases - totalMermas;
  const totalInventoryValue = inventory.reduce(
    (acc, i) => acc + Number(i.quantity || 0) * Number(i.unitCost || 0),
    0
  );

  const exportDate = new Date().toISOString().split('T')[0];
  const lines: string[] = [];

  lines.push(row(['RESPALDO CONTABLE COMPLETO', businessName, `Exportado: ${exportDate}`]));
  lines.push('');

  lines.push(row(['=== RESUMEN DE CORTE ===']));
  lines.push(row(['Concepto', 'Monto (MXN)']));
  lines.push(row(['Ventas Totales', totalSales.toFixed(2)]));
  lines.push(row(['Compras Totales', totalPurchases.toFixed(2)]));
  lines.push(row(['Mermas Totales', totalMermas.toFixed(2)]));
  lines.push(row(['Utilidad Neta', netProfit.toFixed(2)]));
  lines.push(row(['Valor Total en Inventario', totalInventoryValue.toFixed(2)]));
  lines.push('');

  lines.push(row(['=== VENTAS ===']));
  lines.push(row(['Fecha', 'Canal', 'Notas', 'Monto']));
  for (const s of sales) {
    lines.push(row([s.date, s.channel, s.notes, Number(s.amount).toFixed(2)]));
  }
  lines.push('');

  lines.push(row(['=== COMPRAS ===']));
  lines.push(row(['Fecha', 'Categoría', 'Proveedor', 'Detalle', 'Total', 'Enlace Ticket']));
  for (const p of purchases) {
    const safeTicketLink = p.ticketUrl?.startsWith('https://') ? p.ticketUrl : 'Adjunto en aplicación';
    lines.push(
      row([p.date, p.category, p.supplier, p.detail, Number(p.total).toFixed(2), safeTicketLink])
    );
  }
  lines.push('');

  lines.push(row(['=== MERMAS ===']));
  lines.push(row(['Fecha', 'Categoría', 'Descripción', 'Valor']));
  for (const m of mermas) {
    lines.push(row([m.date, m.category, m.description, Number(m.value).toFixed(2)]));
  }
  lines.push('');

  lines.push(row(['=== INVENTARIO ===']));
  lines.push(row(['Categoría', 'Insumo', 'Cantidad', 'Unidad', 'Costo Unitario', 'Valor Total']));
  for (const i of inventory) {
    const lineTotal = Number(i.quantity) * Number(i.unitCost);
    lines.push(
      row([
        i.category,
        i.name,
        i.quantity,
        i.unit,
        Number(i.unitCost).toFixed(2),
        lineTotal.toFixed(2),
      ])
    );
  }

  // UTF-8 BOM so Excel opens Spanish accents cleanly
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const slug = businessName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'negocio';

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `respaldo-${slug}-${exportDate}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
