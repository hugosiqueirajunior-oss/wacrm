'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { dayKey, dayLabel, daysLate, money, STAGES, type Row } from '@/lib/atelie/core';
import { useRows } from './use-rows';

const box = 'rounded-2xl border border-border bg-card p-5';
const ORIGIN: Record<string, string> = { ad: 'Anúncio', post: 'Publicação' };

function Bars({ items, unit }: { items: [string, number][]; unit?: (n: number) => string }) {
  const max = Math.max(...items.map(([, v]) => v), 1);
  return (
    <div className="mt-3 space-y-2">
      {items.map(([label, v]) => (
        <div key={label} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-sm">
          <span className="break-words">{label}</span>
          <span className="h-4 rounded bg-primary" style={{ width: `${(v / max) * 100}%` }} />
          <span className="tabular-nums">{unit ? unit(v) : v}</span>
        </div>
      ))}
    </div>
  );
}

export function AteliePanel() {
  const { profile } = useAuth();
  const [period, setPeriod] = useState(30);
  const orders = useRows('atelie_orders', 'created_at');
  const cash = useRows('atelie_cash', 'happened_on');
  const events = useRows('atelie_events', 'event_date', true);
  const tasks = useRows('atelie_tasks', 'created_at');
  const stock = useRows('atelie_stock', 'name', true);
  const supplies = useRows('atelie_supplies', 'due_date', true);
  const contacts = useRows('contacts', 'created_at');
  const all = [orders, cash, events, tasks, stock, supplies, contacts];
  if (all.some((x) => x.failed))
    return (
      <div className={`${box} text-sm`}>
        Não foi possível carregar o painel do ateliê.{' '}
        <button className="font-medium text-primary underline" onClick={() => all.forEach((x) => void x.reload())}>Tentar de novo</button>
      </div>
    );
  if (all.some((x) => !x.rows)) return <p className="py-10 text-center text-sm text-muted-foreground">Carregando o ateliê…</p>;

  const today = dayKey();
  const o = orders.rows!;
  const inPeriod = cash.rows!.filter((r) => String(r.happened_on) >= dayKey(-period) && String(r.happened_on) <= today);
  const sum = (l: Row[]) => l.reduce((s, r) => s + Number(r.amount), 0);
  const sales = inPeriod.filter((r) => Number(r.amount) > 0);
  const open = o.filter((r) => Number(r.price) > Number(r.paid));
  const active = o.filter((r) => r.stage !== 'Enviado');
  const next = events.rows!.filter((e) => String(e.event_date) >= today).slice(0, 4);
  const attention: { key: string; text: string; detail: string; href: string; late?: boolean }[] = [
    ...supplies.rows!.filter((s) => !s.received && s.due_date && daysLate(String(s.due_date)) > 0).map((s) => ({
      key: s.id, text: `Cobrar ${s.supplier}`, detail: `${s.item}: ${daysLate(String(s.due_date))} dia(s) de atraso`, href: '/atelie/fornecedores', late: true })),
    ...active.filter((r) => r.due_date && daysLate(String(r.due_date)) >= -3).map((r) => ({
      key: r.id, text: `Encomenda de ${r.customer}`, detail: `${r.item} · prometida para ${dayLabel(String(r.due_date))}`, href: '/atelie/encomendas', late: daysLate(String(r.due_date)) > 0 })),
    ...active.filter((r) => r.stage === 'Pronto').map((r) => ({
      key: `p${r.id}`, text: `Enviar o pedido de ${r.customer}`, detail: `${r.item} · pronto para embalar`, href: '/atelie/encomendas' })),
    ...stock.rows!.filter((s) => Number(s.quantity) < Number(s.minimum)).map((s) => ({
      key: s.id, text: `Repor ${s.name}`, detail: `Restam ${Number(s.quantity)}. O mínimo é ${Number(s.minimum)}`, href: '/atelie/estoque' })),
    ...tasks.rows!.filter((t) => !t.done).map((t) => ({
      key: t.id, text: String(t.title), detail: t.due_date ? `Para ${dayLabel(String(t.due_date))}` : '', href: '/atelie/tarefas', late: Boolean(t.due_date) && daysLate(String(t.due_date)) > 0 })),
  ];
  const origins = new Map<string, number>();
  for (const c of contacts.rows!) {
    const src = c.referral_source as unknown as { source_type?: string } | null;
    const k = src ? (ORIGIN[src.source_type ?? ''] ?? 'Link da Meta') : 'WhatsApp direto';
    origins.set(k, (origins.get(k) ?? 0) + 1);
  }
  const now = new Date(`${today}T12:00:00`).getTime();
  const stages = STAGES.slice(0, 4).map((s): [string, number] => {
    const l = active.filter((r) => r.stage === s);
    return [`${s} (${l.length})`, l.length ? l.reduce((a, r) => a + Math.max(0, (now - Date.parse(String(r.stage_since))) / 86_400_000), 0) / l.length : 0];
  });
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const kpis: [string, string, string][] = [
    ['Entrou em vendas', money(sum(sales)), `${sales.length} recebimento(s)`],
    ['A receber', money(open.reduce((s, r) => s + Number(r.price) - Number(r.paid), 0)), `${open.length} encomenda(s) em aberto`],
    ['Sobrou no período', money(sum(inPeriod)), 'Já sem as saídas'],
    ['Em produção', String(active.length), attention.some((a) => a.late) ? `${attention.filter((a) => a.late).length} assunto(s) em atraso` : 'Nada em atraso'],
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{greet}{profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}</h1>
          <p className="text-sm text-muted-foreground">Assim está o ateliê hoje.</p>
        </div>
        <div className="flex rounded-xl bg-muted p-1" role="group" aria-label="Período">
          {([[30, '30 dias'], [90, '90 dias'], [365, 'Ano']] as const).map(([d, l]) => (
            <button key={d} aria-pressed={period === d} onClick={() => setPeriod(d)} className={`rounded-lg px-3 py-2 text-sm font-medium ${period === d ? 'bg-card shadow-sm' : 'text-muted-foreground'}`}>{l}</button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
        {kpis.map(([l, v, s], i) => (
          <div key={l} className={i ? box : `${box} atelie-tint`}>
            <p className="text-sm">{l}</p>
            <p className="my-1 text-2xl font-semibold tabular-nums">{v}</p>
            <p className="text-sm text-muted-foreground">{s}</p>
          </div>
        ))}
      </div>
      <div className={box}>
        <div className="flex items-center justify-between"><h2 className="font-semibold">Próximas produções</h2><Link href="/atelie/agenda" className="text-sm font-medium text-primary">Ver agenda</Link></div>
        {next.length ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {next.map((e) => (
              <div key={e.id} className="rounded-xl border border-border p-3">
                <p className="text-sm text-muted-foreground">{dayLabel(String(e.event_date))}{e.event_time ? ` · ${String(e.event_time).slice(0, 5)}` : ''}</p>
                <p className="my-1 font-medium break-words">{e.title}</p>
                <p className="text-sm">{e.confirmed ? 'Confirmado' : 'A confirmar'}</p>
              </div>
            ))}
          </div>
        ) : <p className="mt-3 text-sm text-muted-foreground">Nada marcado. Use a agenda para queimas, pinturas e entregas.</p>}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className={box}>
          <h2 className="font-semibold">Precisa de atenção</h2>
          {attention.length ? (
            <ul className="mt-2 divide-y divide-border">
              {attention.slice(0, 12).map((a) => (
                <li key={a.key}><Link href={a.href} className="block py-3 hover:text-primary">
                  <span className="font-medium">{a.text}</span>{a.late && <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-800 dark:bg-rose-950 dark:text-rose-200">Atrasado</span>}
                  {a.detail && <span className="block text-sm text-muted-foreground">{a.detail}</span>}
                </Link></li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-muted-foreground">Tudo em dia.</p>}
        </div>
        <div className="space-y-4">
          <div className={box}><h2 className="font-semibold">De onde vêm os clientes</h2>
            {origins.size ? <Bars items={[...origins].sort((a, b) => b[1] - a[1])} /> : <p className="mt-3 text-sm text-muted-foreground">Os contatos aparecem aqui quando escreverem.</p>}
          </div>
          <div className={box}><h2 className="font-semibold">Onde as encomendas param</h2><p className="text-sm text-muted-foreground">Média de dias na etapa atual</p>
            <Bars items={stages} unit={(n) => `${Math.round(n)} dia(s)`} />
          </div>
        </div>
      </div>
    </section>
  );
}
