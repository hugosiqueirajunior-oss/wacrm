'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { AREAS, type Area, type Field } from '@/lib/atelie/areas';
import { dayKey, dayLabel, daysLate, money, parseNumber, pieceCost, STAGES, type Row } from '@/lib/atelie/core';
import { useRows } from './use-rows';

const control =
  'h-11 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm';
const show = (n: number) => String(n).replace('.', ',');

function initialValues(area: Area, row: Row | null): Record<string, string> {
  return Object.fromEntries(
    area.fields.map((f) => {
      if (!row) return [f.key, f.initial ?? (f.type === 'date' && f.required ? dayKey() : '')];
      if (f.key === 'kind') return [f.key, Number(row.amount) < 0 ? 'Saída' : 'Entrada'];
      const v = row[f.key];
      if (v == null) return [f.key, ''];
      if (f.type === 'money' || f.type === 'number') return [f.key, show(Math.abs(Number(v)))];
      return [f.key, f.type === 'time' ? String(v).slice(0, 5) : String(v)];
    }),
  );
}

function toRecord(area: Area, values: Record<string, string>) {
  const record: Record<string, string | number | null> = {};
  for (const f of area.fields) {
    if (f.key === 'kind') continue;
    const text = (values[f.key] ?? '').trim();
    if (f.type === 'money' || f.type === 'number') {
      const n = parseNumber(text);
      if (n === null) return { error: `Confira o campo “${f.label}”.` };
      record[f.key] = n;
    } else if (!text && f.required) {
      return { error: `Preencha “${f.label}”.` };
    } else record[f.key] = text || null;
  }
  if (area.table === 'atelie_cash') {
    if (!record.amount) return { error: 'O valor precisa ser maior que zero.' };
    if (values.kind === 'Saída') record.amount = -Number(record.amount);
  }
  if (area.table === 'atelie_pieces') {
    if (!record.pieces_per_sheet) return { error: '“Peças por folha” precisa ser maior que zero.' };
    if (Number(record.loss_pct) > 100) return { error: 'As perdas não passam de 100%.' };
    if (Number(record.margin_pct) + Number(record.fee_pct) > 90)
      return { error: 'Lucro e taxa, somados, não podem passar de 90%.' };
  }
  return { record };
}

function PriceCard({ row }: { row: Row }) {
  const r = pieceCost(row);
  const max = Math.max(...r.parts.map(([, v]) => v), 1);
  return (
    <div className="rounded-2xl bg-primary p-5 text-primary-foreground">
      <p className="text-sm opacity-90">Preço sugerido por peça</p>
      <p className="text-3xl font-semibold tabular-nums">{money(r.price)}</p>
      <p className="mt-1 mb-4 text-sm">
        Custa {money(r.cost)} e deixa {money(r.profit)} de lucro.
      </p>
      {r.parts.map(([label, v]) => (
        <div key={label} className="mb-2 grid grid-cols-[92px_1fr_auto] items-center gap-2 text-sm">
          <span>{label}</span>
          <span className="h-3.5 min-w-0.5 rounded bg-amber-300" style={{ width: `${(v / max) * 100}%` }} />
          <span className="tabular-nums">{money(v)}</span>
        </div>
      ))}
    </div>
  );
}

function EditDialog({ area, row, onClose, onSaved }: { area: Area; row: Row | null; onClose: () => void; onSaved: () => void }) {
  const { accountId } = useAuth();
  const [values, setValues] = useState(() => initialValues(area, row));
  const [saving, setSaving] = useState(false);
  const isPiece = area.table === 'atelie_pieces';
  const preview: Row = {
    id: 'preview',
    ...Object.fromEntries(area.fields.map((f) => [f.key, parseNumber(values[f.key] ?? '') ?? 0])),
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { record, error: problem } = toRecord(area, values);
    if (!record) return toast.error(problem);
    if (!accountId) return toast.error('Sua conta ainda não carregou. Tente de novo.');
    setSaving(true);
    const db = createClient().from(area.table);
    const { data, error } = row
      ? await db.update(record).eq('id', row.id).select('id')
      : await db.insert({ ...record, account_id: accountId }).select('id');
    setSaving(false);
    if (error || !data?.length) {
      console.error('[atelie] save:', error);
      return toast.error('Não foi possível salvar. Nada foi alterado.');
    }
    toast.success('Salvo.');
    onSaved();
    onClose();
  }

  const input = (f: Field) =>
    f.type === 'select' ? (
      <select id={`f-${f.key}`} className={control} value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
        {f.options?.map((o) => <option key={o}>{o}</option>)}
      </select>
    ) : (
      <input
        id={`f-${f.key}`}
        className={control}
        type={f.type === 'date' || f.type === 'time' ? f.type : 'text'}
        inputMode={f.type === 'money' || f.type === 'number' ? 'decimal' : undefined}
        required={f.required}
        value={values[f.key]}
        onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
      />
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={isPiece ? 'max-h-[90dvh] overflow-y-auto sm:max-w-3xl' : 'max-h-[90dvh] overflow-y-auto sm:max-w-md'}>
        <DialogHeader>
          <DialogTitle>{row ? 'Editar' : area.add}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className={isPiece ? 'grid gap-5 sm:grid-cols-[1.3fr_1fr]' : ''}>
          <div className={isPiece ? 'grid grid-cols-2 content-start gap-3' : 'grid gap-3'}>
            {area.fields.map((f, i) => (
              <label key={f.key} htmlFor={`f-${f.key}`} className={`grid content-end gap-1 text-sm font-medium ${isPiece && i === 0 ? 'col-span-2' : ''}`}>
                {f.label}
                {input(f)}
              </label>
            ))}
          </div>
          {isPiece && <PriceCard row={preview} />}
          <div className={`mt-4 flex justify-end gap-2 ${isPiece ? 'sm:col-span-2' : ''}`}>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PaymentDialog({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const left = Number(row.price) - Number(row.paid);
  const [text, setText] = useState(show(left));
  const [saving, setSaving] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = parseNumber(text);
    if (!n || n > left + 0.001) return toast.error(`Informe um valor até ${money(left)}.`);
    setSaving(true);
    const { error } = await createClient().rpc('atelie_receive_payment', { p_order: row.id, p_amount: n, p_day: dayKey() });
    setSaving(false);
    if (error) {
      console.error('[atelie] payment:', error);
      return toast.error('Não foi possível registrar. Nada foi alterado.');
    }
    toast.success('Recebimento lançado nas entradas.');
    onSaved();
    onClose();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Receber de {String(row.customer)}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="grid gap-4">
          <label htmlFor="pay" className="grid gap-1 text-sm font-medium">
            Valor (R$). Faltam {money(left)}.
            <input id="pay" className={control} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <Button type="submit" disabled={saving}>Registrar</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const pill = 'inline-block rounded-full px-2.5 py-0.5 text-xs font-medium';
const bad = `${pill} bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200`;
const good = `${pill} bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200`;
const wait = `${pill} bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200`;

function DueTag({ day, done }: { day: Row[string]; done?: boolean }) {
  if (!day) return null;
  const late = daysLate(String(day));
  if (done || late <= 0) return <span className="text-sm text-muted-foreground">{dayLabel(String(day))}</span>;
  return <span className={bad}>{late} {late === 1 ? 'dia' : 'dias'} de atraso</span>;
}

export function AreaView({ slug }: { slug: string }) {
  const area = AREAS[slug];
  const { rows, failed, reload } = useRows(area.table, area.order, area.ascending);
  const canEdit = useCan('send-messages');
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [paying, setPaying] = useState<Row | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);

  async function patch(row: Row, values: Record<string, string | number | boolean>) {
    setBusy(true);
    const { data, error } = await createClient().from(area.table).update(values).eq('id', row.id).select('id');
    setBusy(false);
    if (error || !data?.length) toast.error('Não foi possível salvar.');
    void reload();
  }
  async function remove(row: Row) {
    setBusy(true);
    const { data, error } = await createClient().from(area.table).delete().eq('id', row.id).select('id');
    setBusy(false);
    setRemoving(null);
    if (error || !data?.length) toast.error('Não foi possível excluir.');
    else toast.success('Excluído.');
    void reload();
  }
  async function receiveSupply(row: Row) {
    setBusy(true);
    const { error } = await createClient().rpc('atelie_receive_supply', { p_supply: row.id, p_day: dayKey() });
    setBusy(false);
    if (error) toast.error('Não foi possível registrar.');
    else toast.success('Recebido. O valor entrou nas saídas. Atualize a quantidade no Estoque.');
    void reload();
  }

  const off = !canEdit || busy;
  const body = (r: Row) => {
    switch (slug) {
      case 'encomendas': {
        const left = Number(r.price) - Number(r.paid);
        return {
          main: String(r.customer), sub: String(r.item), side: (
            <>
              <DueTag day={r.due_date} done={r.stage === 'Enviado'} />
              {r.tracking_code && <span className="text-sm text-muted-foreground">{r.tracking_code}</span>}
              <span className="text-sm font-medium tabular-nums">{money(Number(r.price))}</span>
              {left > 0.004 ? (
                <Button size="sm" variant="outline" disabled={off} onClick={() => setPaying(r)}>Receber {money(left)}</Button>
              ) : <span className={good}>Pago</span>}
              <select aria-label={`Etapa de ${r.customer}`} className={`${control} !w-auto`} disabled={off} value={String(r.stage)} onChange={(e) => patch(r, { stage: e.target.value })}>
                {STAGES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </>
          ),
        };
      }
      case 'agenda':
        return {
          main: String(r.title), sub: `${dayLabel(String(r.event_date))}${r.event_time ? ` · ${String(r.event_time).slice(0, 5)}` : ''}`, side: (
            <button type="button" disabled={off} className={r.confirmed ? good : wait} onClick={() => patch(r, { confirmed: !r.confirmed })}>
              {r.confirmed ? 'Confirmado' : 'A confirmar'}
            </button>
          ),
        };
      case 'tarefas':
        return {
          main: String(r.title), sub: '', done: Boolean(r.done), side: (
            <>
              <DueTag day={r.due_date} done={Boolean(r.done)} />
              <input type="checkbox" className="size-5 accent-primary" aria-label={`Concluir: ${r.title}`} disabled={off} checked={Boolean(r.done)} onChange={() => patch(r, { done: !r.done })} />
            </>
          ),
        };
      case 'custos': {
        const c = pieceCost(r);
        return {
          main: String(r.name), sub: `Custa ${money(c.cost)} · lucro de ${money(c.profit)}`,
          side: <span className="text-lg font-semibold tabular-nums">{money(c.price)}</span>,
        };
      }
      case 'estoque':
        return {
          main: String(r.name), sub: `Mínimo ${show(Number(r.minimum))}${r.supplier ? ` · ${r.supplier}` : ''}`, side: (
            <>
              {Number(r.quantity) < Number(r.minimum) && <span className={bad}>Repor</span>}
              <Button size="sm" variant="outline" aria-label="Tirar um" disabled={off || Number(r.quantity) < 1} onClick={() => patch(r, { quantity: Number(r.quantity) - 1 })}>−</Button>
              <span className="min-w-8 text-center font-semibold tabular-nums">{show(Number(r.quantity))}</span>
              <Button size="sm" variant="outline" aria-label="Pôr um" disabled={off} onClick={() => patch(r, { quantity: Number(r.quantity) + 1 })}>+</Button>
            </>
          ),
        };
      case 'fornecedores':
        return {
          main: String(r.supplier), sub: String(r.item), done: Boolean(r.received), side: (
            <>
              <DueTag day={r.due_date} done={Boolean(r.received)} />
              <span className="text-sm font-medium tabular-nums">{Number(r.amount) ? money(Number(r.amount)) : 'Valor a confirmar'}</span>
              {r.received ? <span className={good}>Chegou</span> : <Button size="sm" variant="outline" disabled={off} onClick={() => receiveSupply(r)}>Chegou</Button>}
            </>
          ),
        };
      default:
        return {
          main: String(r.description), sub: `${r.category} · ${dayLabel(String(r.happened_on))}`,
          side: <span className={`font-semibold tabular-nums ${Number(r.amount) < 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>{money(Number(r.amount))}</span>,
        };
    }
  };

  const total = (sign: number) => (rows ?? []).filter((r) => Math.sign(Number(r.amount)) === sign).reduce((s, r) => s + Number(r.amount), 0);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{area.title}</h1>
          <p className="text-sm text-muted-foreground">{area.hint}</p>
        </div>
        <Button disabled={!canEdit} onClick={() => setEditing('new')}><Plus className="size-4" /> {area.add}</Button>
      </div>
      {slug === 'financeiro' && rows && (
        <div className="grid gap-3 sm:grid-cols-3">
          {([['Entrou', total(1)], ['Saiu', -total(-1)], ['Sobrou', total(1) + total(-1)]] as const).map(([l, v]) => (
            <div key={l} className="rounded-2xl border border-border bg-card p-4">
              <p className="text-sm text-muted-foreground">{l}</p>
              <p className="text-2xl font-semibold tabular-nums">{money(v)}</p>
            </div>
          ))}
        </div>
      )}
      <div className="rounded-2xl border border-border bg-card px-4">
        {failed ? (
          <div className="py-10 text-center text-sm">
            <p className="mb-3">Não foi possível carregar.</p>
            <Button variant="outline" onClick={() => void reload()}>Tentar de novo</Button>
          </div>
        ) : !rows ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Carregando…</p>
        ) : !rows.length ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{area.empty}</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => {
              const v = body(r);
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className={`min-w-40 flex-1 ${'done' in v && v.done ? 'opacity-55' : ''}`}>
                    <p className="font-medium break-words">{v.main}</p>
                    {v.sub && <p className="text-sm text-muted-foreground break-words">{v.sub}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {v.side}
                    <Button size="icon" variant="ghost" disabled={off} aria-label={`Editar ${v.main}`} onClick={() => setEditing(r)}><Pencil className="size-4" /></Button>
                    <Button size="icon" variant="ghost" disabled={off} aria-label={`Excluir ${v.main}`} onClick={() => setRemoving(r)}><Trash2 className="size-4" /></Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {editing && <EditDialog area={area} row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => void reload()} />}
      {paying && <PaymentDialog row={paying} onClose={() => setPaying(null)} onSaved={() => void reload()} />}
      {removing && (
        <Dialog open onOpenChange={(open) => !open && setRemoving(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader><DialogTitle>Excluir “{body(removing).main}”?</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">Não dá para desfazer.</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRemoving(null)}>Cancelar</Button>
              <Button variant="destructive" disabled={busy} onClick={() => void remove(removing)}>Excluir</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
