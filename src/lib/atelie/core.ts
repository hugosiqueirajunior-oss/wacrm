export const STAGES = ['A fazer', 'Pintura', 'Forno', 'Pronto', 'Enviado'] as const;
export const CATEGORIES = ['Vendas', 'Material', 'Forno', 'Envio', 'Outros'] as const;

export type Row = { id: string } & Record<string, string | number | boolean | null>;

/** Aceita "1.234,56", "1234,56" e "12.5". Devolve null quando não é número. */
export function parseNumber(text: string): number | null {
  const raw = text.replace(/[R$\s]/g, '');
  if (!raw) return null;
  const clean = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(raw)
      ? raw.replace(/\./g, '')
      : raw;
  return /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : null;
}

export const money = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Dia local em AAAA-MM-DD, com deslocamento opcional em dias. */
export function dayKey(offset = 0, base = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((x) => String(x).padStart(2, '0'))
    .join('-');
}

export const dayLabel = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });

export const daysLate = (key: string, today = dayKey()) =>
  Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${key}T12:00:00Z`)) / 86_400_000);

export function pieceCost(p: Row) {
  const n = (k: string) => Number(p[k]) || 0;
  const parts: [string, number][] = [
    ['Porcelana', n('porcelain')],
    ['Decalque', n('decal_sheet') / (n('pieces_per_sheet') || 1)],
    ['Ouro', n('gold')],
    ['Tinta', n('paint')],
    ['Seu trabalho', n('hours') * n('hour_rate')],
    ['Queimas', n('firings') * n('firing_cost')],
    ['Embalagem', n('packaging')],
  ];
  const base = parts.reduce((sum, [, v]) => sum + v, 0);
  parts.push(['Perdas', (base * n('loss_pct')) / 100]);
  const cost = parts.reduce((sum, [, v]) => sum + v, 0);
  const price = cost / (1 - Math.min(90, n('margin_pct') + n('fee_pct')) / 100);
  return { parts, cost, price, profit: (price * n('margin_pct')) / 100 };
}
