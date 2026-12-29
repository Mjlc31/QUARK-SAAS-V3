import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { todayIso } from '../lib/dates';
import { readRows } from '../lib/db';
import { buildReport, type Period, type Report, type ReportOpp, type ReportProfile, type ReportTx } from '../lib/reports';
import { Segmented } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { SkeletonPage } from '../components/SkeletonLoader';

const PERIODS: { value: Period; label: string }[] = [
  { value: 'ano', label: 'Este ano' },
  { value: '12m', label: '12 meses' },
  { value: 'tudo', label: 'Tudo' },
];
// Trio validado para daltonismo e contraste no fundo escuro.
const SERIES = [
  { key: 'receita', name: 'Receita', color: '#338ced' },
  { key: 'custo', name: 'Custo', color: '#e76624' },
  { key: 'despesa', name: 'Despesa', color: '#00a888' },
] as const;

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const pct = (v: number) => v.toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// shortcut: a API devolve no máximo 1.000 linhas por consulta; paginar quando os lançamentos chegarem perto disso.
const loadReportData = async () => {
  const [transactions, opportunities, profiles] = await Promise.all([
    readRows<ReportTx>(
      supabase.from('financial_transactions').select('type, category, amount, date, opportunity_id').is('deleted_at', null).order('date', { ascending: false }),
    ),
    readRows<ReportOpp>(
      supabase.from('opportunities').select('id, status, amount, source, user_id, created_at, updated_at').is('deleted_at', null).order('created_at', { ascending: false }),
    ),
    readRows<ReportProfile>(supabase.from('profiles').select('id, name')),
  ]);
  return { transactions, opportunities, profiles };
};

function exportCsv(report: Report, periodLabel: string) {
  const cell = (v: string | number | null) => (typeof v === 'number' ? v.toFixed(2).replace('.', ',') : `"${(v ?? 'sem dado').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`);
  const rows: (string | number | null)[][] = [
    ['Período', periodLabel],
    ['Gerado em', new Date().toLocaleString('pt-BR')],
    [],
    ['Receita recebida', report.revenue],
    ['Custo', report.cost],
    ['Despesa', report.expense],
    ['Resultado', report.result],
    ['Ticket médio', report.averageTicket],
    ['Vendas', String(report.sales)],
    [],
    ['Período', 'Receita', 'Custo', 'Despesa', 'Resultado'],
    ...report.buckets.map((b) => [b.label, b.receita, b.custo, b.despesa, b.resultado]),
    [],
    ['Origem', 'Negócios'],
    ...report.sources.map((s) => [s.name, String(s.total)]),
    [],
    ['Responsável', 'Em aberto', 'Vendas', 'Valor vendido'],
    ...report.owners.map((o) => [o.name, String(o.open), String(o.sales), o.value]),
  ];
  const url = URL.createObjectURL(new Blob(['\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\n')], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `relatorio-quark-${todayIso()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function Kpi({ label, value, note }: { label: string; value: string | null; note: string }) {
  return (
    <div className="glass-panel rounded-2xl p-4 sm:p-5">
      <p className="text-sm text-slate-400">{label}</p>
      <p className={`mt-1 text-xl font-bold sm:text-3xl ${value ? 'text-white' : 'text-slate-500'}`}>{value ?? 'Sem dado'}</p>
      <p className="mt-1 text-xs leading-relaxed text-slate-400">{note}</p>
    </div>
  );
}

const Panel = ({ title, note, children }: { title: string; note: string; children: React.ReactNode }) => (
  <section className="glass-panel rounded-2xl p-4 sm:p-6">
    <h3 className="text-lg font-bold text-white">{title}</h3>
    <p className="mb-5 mt-1 text-sm text-slate-400">{note}</p>
    {children}
  </section>
);

const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-8 text-center text-sm text-slate-400">{children}</p>;

const Reports: React.FC = () => {
  const [period, setPeriod] = useState<Period>('ano');
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['reports'], queryFn: loadReportData, staleTime: 60_000 });
  const report = useMemo(() => (data ? buildReport(data, period) : null), [data, period]);

  if (isError) return <LoadError what="os relatórios" onRetry={refetch} />;
  if (isLoading || !report) return <SkeletonPage />;

  const periodLabel = PERIODS.find((p) => p.value === period)!.label;
  const hasMoney = report.buckets.some((b) => b.receita || b.custo || b.despesa);
  const maxSource = report.sources[0]?.total ?? 1;

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="font-display text-3xl font-bold text-white">Relatórios</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Dinheiro vem dos lançamentos do Financeiro. Vendas, origem e responsáveis vêm dos negócios do CRM.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={period} onChange={setPeriod} options={PERIODS} />
          <button
            onClick={() => exportCsv(report, periodLabel)}
            className="flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 text-sm text-white transition-colors hover:bg-white/10"
          >
            <Download size={16} /> Exportar
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <Kpi label="Receita recebida" value={brl(report.revenue)} note="Entradas lançadas no Financeiro" />
        <Kpi
          label="Margem bruta"
          value={report.grossMargin === null ? null : pct(report.grossMargin)}
          note={`Receita menos ${brl(report.cost)} de custo das obras`}
        />
        <Kpi label="Resultado" value={brl(report.result)} note={`Depois de ${brl(report.expense)} em despesas lançadas`} />
        <Kpi
          label="Ticket médio"
          value={report.averageTicket === null ? null : brl(report.averageTicket)}
          note={
            plural(report.sales, 'venda', 'vendas') +
            (report.unpricedSales ? `; ${plural(report.unpricedSales, 'ficou', 'ficaram')} de fora por não ter valor no CRM` : '')
          }
        />
        <Kpi
          label="Conversão"
          value={report.conversion === null ? null : pct(report.conversion)}
          note={`${report.createdWon} ganhos de ${report.qualified} qualificados entre os negócios criados no período`}
        />
        <Kpi
          label="Custo por venda (CAC)"
          value={report.cac === null ? null : brl(report.cac)}
          note={report.cac === null ? 'Lance o gasto com marketing no Financeiro para calcular' : `${brl(report.marketing)} de marketing por ${plural(report.sales, 'venda', 'vendas')}`}
        />
      </div>

      <Panel title={period === 'tudo' ? 'Dinheiro por ano' : 'Dinheiro por mês'} note="Pela data em que entrou ou saiu do caixa.">
        {hasMoney ? (
          <>
            <div className="h-72" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.buckets} barGap={2} barCategoryGap="22%" margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#27272a" vertical={false} />
                  <XAxis dataKey="label" stroke="#a1a1aa" tick={{ fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#3f3f46' }} />
                  <YAxis
                    width={60}
                    stroke="#a1a1aa"
                    tick={{ fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)} mil` : String(v))}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    formatter={(v: number) => brl(v)}
                    contentStyle={{ backgroundColor: '#18181b', borderColor: '#3f3f46', borderRadius: 12 }}
                    labelStyle={{ color: '#fafafa' }}
                    itemStyle={{ color: '#e4e4e7' }}
                  />
                  <Legend iconType="circle" iconSize={8} formatter={(name: string) => <span className="text-sm text-zinc-300">{name}</span>} />
                  {SERIES.map((s) => (
                    <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <details className="mt-4">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-lime-400">Ver em tabela</summary>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[30rem] text-right text-sm tabular-nums">
                  <thead className="text-slate-400">
                    <tr>
                      <th scope="col" className="py-2 text-left font-semibold">Período</th>
                      {SERIES.map((s) => <th key={s.key} scope="col" className="py-2 font-semibold">{s.name}</th>)}
                      <th scope="col" className="py-2 font-semibold">Resultado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-slate-200">
                    {report.buckets.map((b) => (
                      <tr key={b.key}>
                        <th scope="row" className="py-2 text-left font-medium">{b.label}</th>
                        {SERIES.map((s) => <td key={s.key} className="py-2">{brl(b[s.key])}</td>)}
                        <td className={`py-2 font-semibold ${b.resultado < 0 ? 'text-red-300' : ''}`}>{brl(b.resultado)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        ) : (
          <Empty>Nenhum lançamento no período.</Empty>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="De onde vieram os negócios" note={`${plural(report.leads, 'negócio criado', 'negócios criados')} no período.`}>
          {report.sources.length ? (
            <ul className="space-y-3">
              {report.sources.map((s) => (
                <li key={s.name}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="text-slate-200">{s.name}</span>
                    <span className="tabular-nums text-slate-400">{s.total} · {pct(s.total / report.leads)}</span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-white/5">
                    <div
                      className={`h-full rounded-full ${s.name === 'Não informada' ? 'bg-zinc-500' : 'bg-[#338ced]'}`}
                      style={{ width: `${(s.total / maxSource) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nenhum negócio criado no período.</Empty>
          )}
        </Panel>

        <Panel title="Por responsável" note="Vendas do período e negócios em aberto hoje.">
          {report.owners.length ? (
            <table className="w-full text-right text-sm tabular-nums">
              <thead className="text-slate-400">
                <tr>
                  <th scope="col" className="py-2 text-left font-semibold">Responsável</th>
                  <th scope="col" className="py-2 font-semibold">Em aberto</th>
                  <th scope="col" className="py-2 font-semibold">Vendas</th>
                  <th scope="col" className="py-2 font-semibold">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-slate-200">
                {report.owners.map((o) => (
                  <tr key={o.id}>
                    <th scope="row" className="py-3 text-left font-medium">{o.name}</th>
                    <td className="py-3">{o.open}</td>
                    <td className="py-3">{o.sales}</td>
                    <td className="py-3">{brl(o.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>Nenhum negócio com responsável.</Empty>
          )}
        </Panel>
      </div>
    </div>
  );
};

export default Reports;
