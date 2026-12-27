import { CATEGORIES, STAGES } from './core';

export type Field = {
  key: string;
  label: string;
  type: 'text' | 'money' | 'number' | 'date' | 'time' | 'select';
  required?: boolean;
  options?: readonly string[];
  initial?: string;
};

export type Area = {
  title: string;
  hint: string;
  table: string;
  order: string;
  ascending?: boolean;
  add: string;
  empty: string;
  fields: Field[];
};

const cost = (key: string, label: string, type: 'money' | 'number' = 'money', initial = '0'): Field => ({
  key, label, type, initial, required: true,
});

export const AREAS: Record<string, Area> = {
  encomendas: {
    title: 'Encomendas', hint: 'Da pintura ao correio.', table: 'atelie_orders', order: 'created_at',
    add: 'Nova encomenda', empty: 'Nenhuma encomenda ainda.',
    fields: [
      { key: 'customer', label: 'Cliente', type: 'text', required: true },
      { key: 'item', label: 'Peças', type: 'text', required: true },
      { key: 'price', label: 'Valor (R$)', type: 'money', required: true },
      { key: 'stage', label: 'Etapa', type: 'select', options: STAGES, initial: 'A fazer' },
      { key: 'due_date', label: 'Prometida para', type: 'date' },
      { key: 'tracking_code', label: 'Código de rastreio', type: 'text' },
    ],
  },
  agenda: {
    title: 'Agenda', hint: 'Queimas, pinturas, fotos e entregas.', table: 'atelie_events', order: 'event_date', ascending: true,
    add: 'Marcar', empty: 'Nada marcado.',
    fields: [
      { key: 'title', label: 'O que é', type: 'text', required: true },
      { key: 'event_date', label: 'Dia', type: 'date', required: true },
      { key: 'event_time', label: 'Hora', type: 'time' },
    ],
  },
  tarefas: {
    title: 'Tarefas', hint: 'O que você não quer esquecer.', table: 'atelie_tasks', order: 'created_at',
    add: 'Nova tarefa', empty: 'Nenhuma tarefa.',
    fields: [
      { key: 'title', label: 'Tarefa', type: 'text', required: true },
      { key: 'due_date', label: 'Para quando', type: 'date' },
    ],
  },
  custos: {
    title: 'Custos', hint: 'Mude os números e veja o preço sugerido.', table: 'atelie_pieces', order: 'created_at', ascending: true,
    add: 'Nova peça', empty: 'Cadastre a primeira peça para calcular o preço.',
    fields: [
      { key: 'name', label: 'Nome da peça', type: 'text', required: true },
      cost('porcelain', 'Porcelana branca (R$)'), cost('decal_sheet', 'Folha de decalque (R$)'),
      cost('pieces_per_sheet', 'Peças por folha', 'number', '1'), cost('gold', 'Ouro (R$)'), cost('paint', 'Tinta (R$)'),
      cost('hours', 'Horas de trabalho', 'number'), cost('hour_rate', 'Valor da sua hora (R$)'),
      cost('firings', 'Queimas', 'number'), cost('firing_cost', 'Custo por queima (R$)'), cost('packaging', 'Embalagem (R$)'),
      cost('loss_pct', 'Perdas (%)', 'number'), cost('margin_pct', 'Lucro (%)', 'number', '30'), cost('fee_pct', 'Taxa de pagamento (%)', 'number'),
    ],
  },
  estoque: {
    title: 'Estoque', hint: 'O painel avisa quando passa do mínimo.', table: 'atelie_stock', order: 'name', ascending: true,
    add: 'Novo material', empty: 'Nenhum material cadastrado.',
    fields: [
      { key: 'name', label: 'Material', type: 'text', required: true },
      { key: 'quantity', label: 'Quantidade', type: 'number', required: true, initial: '0' },
      { key: 'minimum', label: 'Mínimo', type: 'number', required: true, initial: '0' },
      { key: 'supplier', label: 'Fornecedor', type: 'text' },
    ],
  },
  fornecedores: {
    title: 'Fornecedores', hint: 'Pedidos em aberto, prazos e cobranças.', table: 'atelie_supplies', order: 'due_date', ascending: true,
    add: 'Novo pedido', empty: 'Nenhum pedido a fornecedor.',
    fields: [
      { key: 'supplier', label: 'Fornecedor', type: 'text', required: true },
      { key: 'item', label: 'Pedido', type: 'text', required: true },
      { key: 'amount', label: 'Valor (R$)', type: 'money', initial: '0', required: true },
      { key: 'due_date', label: 'Prazo', type: 'date' },
    ],
  },
  financeiro: {
    title: 'Entradas e saídas', hint: 'Vendas, materiais, forno e fretes no mesmo lugar.', table: 'atelie_cash', order: 'happened_on',
    add: 'Novo lançamento', empty: 'Nenhum lançamento.',
    fields: [
      { key: 'description', label: 'Descrição', type: 'text', required: true },
      { key: 'kind', label: 'Tipo', type: 'select', options: ['Entrada', 'Saída'], initial: 'Entrada' },
      { key: 'amount', label: 'Valor (R$)', type: 'money', required: true },
      { key: 'category', label: 'Categoria', type: 'select', options: CATEGORIES, initial: 'Vendas' },
      { key: 'happened_on', label: 'Dia', type: 'date', required: true },
    ],
  },
};
