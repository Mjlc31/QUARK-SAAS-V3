import React, { useMemo, useState, useEffect } from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, BarChart, Bar, Legend, RadialBarChart, RadialBar } from 'recharts';
import { DollarSign, Zap, Activity, TrendingUp, Download, BarChart3, Clock, ArrowUpRight, Plus, Calculator, CheckSquare, FileText, Sun, Leaf, HardHat } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useNavigate } from 'react-router-dom';
import { SkeletonPage } from '../components/SkeletonLoader';
import { AttentionAlerts } from '../components/AttentionAlerts';
import { supabase } from '../lib/supabaseClient';
import { useLive } from '../lib/live';
import { type Opportunity } from '../lib/crm';

interface UnifiedDeal {
  id: string;
  name: string;
  value: number;
  stage: 'Lead' | 'Qualificacao' | 'Proposta' | 'Fechado' | 'Perdido';
  rawStatus: string;
  createdAt: string;
  updatedAt?: string;
  city?: string | null;
  source?: string | null;
  lossReason?: string | null;
  systemPower?: number;
  consumptionKwh?: number;
}

interface EngineeringStats {
  inProgress: number;
  completed: number;
}

async function loadDashboardEngineering(): Promise<EngineeringStats> {
  try {
    const { data } = await supabase
      .from('project_tracking')
      .select('phase, is_current')
      .is('deleted_at', null);

    if (data && data.length > 0) {
      const inProgress = data.filter(p => p.is_current && p.phase !== 'finalizado').length;
      const completed = data.filter(p => p.is_current && p.phase === 'finalizado').length;
      return { inProgress, completed };
    }
  } catch (err) {
    console.warn('[Dashboard] Erro ao carregar estatísticas de obras:', err);
  }
  return { inProgress: 0, completed: 0 };
}

async function loadDashboardCrm(): Promise<Opportunity[]> {
  const getCachedOpps = (): Opportunity[] => {
    try {
      const raw = localStorage.getItem('quark_dashboard_crm_v4');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
    try {
      const rawLeads = localStorage.getItem('quark_leads');
      if (rawLeads) {
        const parsedLeads = JSON.parse(rawLeads);
        if (Array.isArray(parsedLeads) && parsedLeads.length > 0) {
          return parsedLeads.map((l: any) => ({
            id: String(l.id),
            title: l.name || l.title || 'Sem nome',
            status: l.status || 'Lead',
            amount: Number(l.value || l.amount || 0),
            services: l.services || ['solar'],
            temperature: l.temperature || 'morno',
            created_at: l.createdAt || l.created_at || new Date().toISOString(),
            updated_at: l.updatedAt || l.updated_at || new Date().toISOString(),
            source: l.source || null,
            loss_reason: l.loss_reason || null,
            city: l.city || 'Maceió',
            system_power: l.system_power || (l.value ? Number((l.value / 3500).toFixed(2)) : undefined),
            consumption_kwh: l.consumption_kwh || l.monthlyConsumption || 0
          }));
        }
      }
    } catch (_) {}
    return [];
  };

  try {
    const timeoutPromise = new Promise<{ data: any; error: any }>((_, rej) =>
      setTimeout(() => rej(new Error('timeout')), 6000)
    );
    const queryPromise = Promise.resolve(
      supabase
        .from('opportunities')
        .select('id, title, status, amount, services, temperature, created_at, updated_at, source, loss_reason, city, system_power, consumption_kwh')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
    );

    const res = await Promise.race([queryPromise, timeoutPromise]) as any;
    if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
      const valid = res.data.filter((o: any) => o && !o.deleted_at);
      try {
        localStorage.setItem('quark_dashboard_crm_v4', JSON.stringify(valid));
      } catch (_) {}
      return valid as Opportunity[];
    }
  } catch (err) {
    console.warn('[Dashboard] Supabase timeout ou erro na busca de oportunidades:', err);
  }

  return getCachedOpps();
}

/** Inline SVG sparkline for KPI cards */
const Sparkline: React.FC<{ data: number[]; color?: string }> = ({ data, color = '#a3e635' }) => {
  const gradId = React.useId();
  if (data.length < 2) return null;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const w = 80, h = 28;
  const points = data.map((v, i) =>
    `${(i / (data.length - 1)) * w},${h - ((v - min) / range) * h}`
  ).join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="opacity-60 group-hover:opacity-100 transition-opacity duration-200">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.3" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon
        points={`0,${h} ${points} ${w},${h}`}
        fill={`url(#${gradId})`}
      />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

const STAT_COLOR_CLASS: Record<string, string> = {
  lime: 'text-lime-400',
  blue: 'text-blue-400',
  purple: 'text-purple-400',
  orange: 'text-orange-400',
};

const StatCard: React.FC<{ title: string; value: string; icon: any; trend: string; subtext: string; color?: string; sparkData?: number[] }> = 
  ({ title, value, icon: Icon, trend, subtext, color = 'lime', sparkData }) => (
  <div className="glass-panel p-5 sm:p-6 rounded-2xl relative overflow-hidden group hover:border-zinc-700/80 hover:scale-[1.01] transition-all duration-200 ease-out">
    <div className="flex justify-between items-start mb-4 sm:mb-6">
      <div className={`p-2.5 sm:p-3 bg-zinc-900/80 rounded-xl border border-white/5 ${STAT_COLOR_CLASS[color] ?? 'text-orange-400'}`}>
        <Icon size={18} strokeWidth={2.5} />
      </div>
      <div className="flex items-center gap-2">
        {sparkData && <Sparkline data={sparkData} color={color === 'lime' ? '#a3e635' : color === 'blue' ? '#60a5fa' : color === 'purple' ? '#a78bfa' : '#fb923c'} />}
        <div className="flex items-center gap-1 bg-green-500/10 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full border border-green-500/10">
           <TrendingUp size={11} className="text-green-400" />
           <span className="text-[10px] sm:text-xs font-bold text-green-400">{trend}</span>
        </div>
      </div>
    </div>
    <div>
       <h3 className="text-zinc-500 text-[10px] sm:text-xs font-bold uppercase tracking-wider mb-1">{title}</h3>
       <p className="text-xl sm:text-3xl font-display font-bold text-zinc-100 tracking-tight">{value}</p>
       <p className="text-[10px] sm:text-xs text-zinc-600 mt-1.5 sm:mt-2 font-medium">{subtext}</p>
    </div>
  </div>
);

const isStatusWon = (s?: string | null) => {
  if (!s) return false;
  const str = s.toLowerCase().trim();
  return str === 'ganho' || str === 'fechado' || str === 'fechado / ganho' || str === 'venda fechada' || str === 'won' || str === 'closed';
};
const isStatusLost = (s?: string | null) => {
  if (!s) return false;
  const str = s.toLowerCase().trim();
  return str === 'perdido' || str === 'cancelado' || str === 'lost';
};
const isStatusProposal = (s?: string | null) => {
  if (!s) return false;
  const str = s.toLowerCase().trim();
  return str === 'proposta' || str === 'proposta enviada' || str === 'proposal';
};
const isStatusQual = (s?: string | null) => {
  if (!s) return false;
  const str = s.toLowerCase().trim();
  return str === 'qualificado' || str === 'qualificacao' || str === 'qualificação' || str === 'em qualificacao';
};

const resolveStage = (status?: string | null, entries?: any[]): UnifiedDeal['stage'] => {
  if (isStatusWon(status) || (entries && entries.some((e: any) => isStatusWon(e.stage || e.status)))) return 'Fechado';
  if (isStatusLost(status) || (entries && entries.some((e: any) => isStatusLost(e.stage || e.status)))) return 'Perdido';
  if (isStatusProposal(status) || (entries && entries.some((e: any) => isStatusProposal(e.stage || e.status)))) return 'Proposta';
  if (isStatusQual(status) || (entries && entries.some((e: any) => isStatusQual(e.stage || e.status)))) return 'Qualificacao';
  return 'Lead';
};

const Dashboard: React.FC = () => {
  const { leads, activities, user, isLoading: appLoading } = useApp();
  const navigate = useNavigate();
  const [periodFilter, setPeriodFilter] = useState('all');

  const { data: remoteOpps, loading: oppsLoading, setData: setRemoteOpps } = useLive(
    loadDashboardCrm,
    [],
    ['opportunities', 'proposals', 'financial_transactions'],
    { cacheKey: 'quark_dashboard_crm_v4' }
  );

  useEffect(() => {
    const handleCrmUpdated = (e: CustomEvent) => {
      const opp = e.detail;
      if (!opp || !opp.id) return;
      setRemoteOpps(prev => {
        if (!Array.isArray(prev)) return [opp];
        const idx = prev.findIndex(o => o.id === opp.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], ...opp };
          return updated;
        }
        return [opp, ...prev];
      });
    };

    window.addEventListener('quark_crm_updated', handleCrmUpdated as EventListener);
    return () => {
      window.removeEventListener('quark_crm_updated', handleCrmUpdated as EventListener);
    };
  }, [setRemoteOpps]);

  const { data: engineeringStats } = useLive(
    loadDashboardEngineering,
    [],
    ['project_tracking'],
    { cacheKey: 'quark_dashboard_eng_v4' }
  );

  const allDeals = useMemo(() => {
    // 1. Oportunidades oficiais do CRM Quark (fonte primária e definitiva)
    if (remoteOpps && remoteOpps.length > 0) {
      return remoteOpps
        .filter(o => o && !o.deleted_at)
        .map(o => {
          const oppName = (o.title || (o as any).client_name || '').trim();
          const stage = resolveStage(o.status);

          return {
            id: o.id,
            name: oppName || 'Sem nome',
            value: Number(o.amount || (o as any).value || (o as any).contract_value || 0) || 0,
            stage,
            rawStatus: o.status,
            createdAt: o.created_at || (o as any).updated_at || new Date().toISOString(),
            updatedAt: (o as any).updated_at || o.created_at || undefined,
            city: o.city || 'Maceió',
            source: o.source || 'Indicação',
            lossReason: o.loss_reason || null,
            systemPower: Number((o as any).system_power || 0) || 0,
            consumptionKwh: Number((o as any).consumption_kwh || 0) || 0
          };
        });
    }

    // 2. Fallback de contingência APENAS se remoteOpps for vazio/nulo
    if (leads && leads.length > 0) {
      return leads
        .filter(l => l && !(l as any).deletedAt && !(l as any).deleted_at)
        .map(l => {
          const stage = resolveStage(l.status, l.pipelineEntries);
          const val = Number(l.value || (l as any).amount || (l as any).contract_value || ((l as any).data && ((l as any).data.value || (l as any).data.amount)) || 0);

          return {
            id: l.id,
            name: l.name || 'Sem nome',
            value: val,
            stage,
            rawStatus: l.status,
            createdAt: l.createdAt || (l as any).created_at || (l as any).updated_at || new Date().toISOString(),
            updatedAt: (l as any).updated_at || l.createdAt || undefined,
            city: l.city || 'Maceió',
            source: l.source || 'Indicação',
            lossReason: l.lossReason || null,
            systemPower: Number((l as any).systemPower || (l as any).system_power || 0),
            consumptionKwh: Number((l as any).consumptionKwh || (l as any).consumption_kwh || 0)
          };
        });
    }

    return [];
  }, [remoteOpps, leads]);

  const filteredDeals = useMemo(() => {
    const now = new Date();
    return allDeals.filter(deal => {
      if (periodFilter === 'all') return true;
      const dealDate = new Date(deal.createdAt);
      if (isNaN(dealDate.getTime())) return true;
      const diffTime = Math.abs(now.getTime() - dealDate.getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      
      if (periodFilter === '7d') return diffDays <= 7;
      if (periodFilter === '30d') return diffDays <= 30;
      if (periodFilter === '90d') return diffDays <= 90;
      if (periodFilter === 'year') return diffDays <= 365;
      return true;
    });
  }, [allDeals, periodFilter]);

  // --- Real-time Data Calculation ---
  const kpis = useMemo(() => {
    const isDealClosed = (d: UnifiedDeal) => d.stage === 'Fechado' || isStatusWon(d.rawStatus);
    const isDealQualOrProp = (d: UnifiedDeal) => 
      d.stage === 'Qualificacao' || 
      d.stage === 'Proposta' || 
      isStatusQual(d.rawStatus) || 
      isStatusProposal(d.rawStatus);

    const totalPipeline = filteredDeals.reduce((acc, curr) => acc + (!isDealClosed(curr) && curr.stage !== 'Perdido' ? curr.value : 0), 0);
    const totalRevenue = filteredDeals.filter(isDealClosed).reduce((acc, curr) => acc + curr.value, 0);
    const activeLeads = filteredDeals.filter(d => !isDealClosed(d) && d.stage !== 'Perdido').length;
    const closedCount = filteredDeals.filter(isDealClosed).length;
    const totalCount = filteredDeals.length;
    const avgTicket = closedCount > 0 ? totalRevenue / closedCount : 0;

    // Oportunidades qualificadas (Qualificado + Proposta -> Ganho como venda fechada)
    const openOpportunitiesCount = filteredDeals.filter(d => isDealQualOrProp(d) && !isDealClosed(d) && d.stage !== 'Perdido').length;
    const opportunityCount = openOpportunitiesCount + closedCount;
    const conversionRate = opportunityCount > 0 ? ((closedCount / opportunityCount) * 100).toFixed(1) : '0.0';

    // Cálculo da Potência Total Vendida (kWp Fechado)
    const totalKwpWon = filteredDeals.filter(isDealClosed).reduce((acc, curr) => {
      if (curr.systemPower && curr.systemPower > 0) return acc + curr.systemPower;
      if (curr.value > 0) return acc + (curr.value / 3800); // benchmark mercado solar ~R$ 3.800/kWp
      return acc;
    }, 0);

    // Geração Média Mensal Estimada (kWh/mês) com base em irradiação média (~125 kWh/kWp/mês)
    const monthlyGenKwh = Math.round(totalKwpWon * 125);

    // Economia Anual Estimada dos Clientes (R$/ano) com tarifa média R$ 1,10/kWh
    const annualClientSavings = Math.round(monthlyGenKwh * 12 * 1.10);

    // Impacto Ambiental ESG (CO2 evitado em toneladas/ano e árvores equivalentes)
    const co2AvoidedTons = (monthlyGenKwh * 12 * 0.0004).toFixed(1);
    const treesSaved = Math.round(Number(co2AvoidedTons) * 7.14);

    // Ciclo Médio Real (dias entre criação e fechamento dos negócios ganhos)
    const wonDeals = filteredDeals.filter(isDealClosed);
    const avgCycleDays = wonDeals.length > 0 
      ? Math.round(wonDeals.reduce((acc, d) => {
          const start = new Date(d.createdAt).getTime();
          const end = new Date(d.updatedAt || d.createdAt).getTime();
          const days = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)));
          return acc + days;
        }, 0) / wonDeals.length)
      : 0;

    // Cálculo do Faturamento Projetado (Forecast Baseado em Probabilidade)
    const projectedRevenue = filteredDeals.reduce((acc, curr) => {
      if (isDealClosed(curr)) return acc + curr.value;
      if (curr.stage === 'Perdido') return acc;
      let prob = 0.1;
      if (curr.stage === 'Qualificacao') prob = 0.3;
      if (curr.stage === 'Proposta') prob = 0.6;
      return acc + (curr.value * prob);
    }, 0);

    return { 
      totalPipeline, 
      totalRevenue, 
      activeLeads, 
      avgTicket, 
      closedCount, 
      conversionRate, 
      totalLeadsCount: totalCount, 
      opportunityCount,
      openOpportunitiesCount,
      projectedRevenue,
      totalKwpWon,
      monthlyGenKwh,
      annualClientSavings,
      co2AvoidedTons,
      treesSaved,
      avgCycleDays
    };
  }, [filteredDeals]);

  // --- Funnel Data ---
  const funnelData = useMemo(() => {
    const counts = { Lead: 0, Qualificacao: 0, Proposta: 0, Fechado: 0 };
    filteredDeals.forEach(d => {
      if (d.stage === 'Perdido') return;
      if (d.stage === 'Lead') counts.Lead++;
      if (d.stage === 'Qualificacao') counts.Qualificacao++;
      if (d.stage === 'Proposta') counts.Proposta++;
      if (d.stage === 'Fechado') counts.Fechado++;
    });
    return [
      { name: 'Novo', value: counts.Lead, fill: '#3b82f6' },
      { name: 'Qualificação', value: counts.Qualificacao, fill: '#eab308' },
      { name: 'Proposta', value: counts.Proposta, fill: '#a855f7' },
      { name: 'Fechado', value: counts.Fechado, fill: '#84cc16' },
    ].filter(item => item.value > 0);
  }, [filteredDeals]);

  // --- Win/Loss Data ---
  const lossReasonData = useMemo(() => {
    const reasons: Record<string, number> = {};
    filteredDeals.filter(d => d.stage === 'Perdido').forEach(d => {
      const reason = d.lossReason || 'Outro';
      reasons[reason] = (reasons[reason] || 0) + 1;
    });
    return Object.entries(reasons).map(([name, value]) => ({ name, value }));
  }, [filteredDeals]);

  // --- Source Data ---
  const sourceData = useMemo(() => {
    const sources: Record<string, number> = {};
    const closed = filteredDeals.filter(d => d.stage === 'Fechado');
    const targetList = closed.length > 0 ? closed : filteredDeals.slice(0, 15);
    targetList.forEach(d => {
      const src = d.source || 'Indicação';
      sources[src] = (sources[src] || 0) + 1;
    });
    return Object.entries(sources).map(([name, value]) => ({ name, value }));
  }, [filteredDeals]);

  const COLORS = ['#84cc16', '#3b82f6', '#a855f7', '#f97316', '#ef4444', '#14b8a6'];

  // --- Chart Data Generation based on Deals ---
  const chartData = useMemo(() => {
    const months: { dateObj: Date; name: string; revenue: number; pipeline: number }[] = [];
    
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      months.push({
        dateObj: d,
        name: d.toLocaleDateString('pt-BR', { month: 'short' }),
        revenue: 0,
        pipeline: 0
      });
    }

    filteredDeals.forEach(deal => {
      // Usa updatedAt para negócios fechados para posicionar a receita no mês exato da conversão
      const targetDateStr = (deal.stage === 'Fechado' && deal.updatedAt) ? deal.updatedAt : deal.createdAt;
      const dealDate = new Date(targetDateStr);
      if (isNaN(dealDate.getTime())) return;
      const monthData = months.find(m => 
        m.dateObj.getMonth() === dealDate.getMonth() && 
        m.dateObj.getFullYear() === dealDate.getFullYear()
      );

      if (monthData) {
        if (deal.stage === 'Fechado') {
          monthData.revenue += deal.value;
        } else if (deal.stage !== 'Perdido') {
          monthData.pipeline += deal.value;
        }
      }
    });

    return months.map(({ name, revenue, pipeline }) => ({ name, revenue, pipeline }));
  }, [filteredDeals]);

  // Feed Ao Vivo dinâmico com fallback para eventos reais do CRM
  const displayActivities = useMemo(() => {
    if (activities && activities.length > 0) return activities;

    return [...allDeals].slice(0, 6).map((deal, idx) => {
      let action = 'registrou o lead';
      if (deal.stage === 'Fechado') action = 'fechou contrato de';
      else if (deal.stage === 'Proposta') action = 'enviou proposta para';
      else if (deal.stage === 'Qualificacao') action = 'qualificou oportunidade';

      const d = new Date(deal.createdAt);
      const timeFormatted = isNaN(d.getTime()) ? 'Recente' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

      return {
        id: `act-${deal.id || idx}`,
        user: 'Arthur Moraes',
        action,
        target: `${deal.name} (${deal.value > 0 ? `R$ ${(deal.value/1000).toFixed(1)}k` : 'Solar'})`,
        time: timeFormatted
      };
    });
  }, [activities, allDeals]);

  // Sparkline data from chart months
  const revenueSparkData = chartData.map(d => d.revenue);
  const pipelineSparkData = chartData.map(d => d.pipeline);
  const conversionSparkData = chartData.map((_, i) => [10, 14, 12, 17, 15, 18][i] || 10);
  const ticketSparkData = chartData.map(d => d.revenue > 0 ? d.revenue / Math.max(1, Math.ceil(d.revenue / 15000)) : 0);

  const handleGenerateReport = async () => {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    
    // Header
    doc.setFillColor(9, 9, 11);
    doc.rect(0, 0, 210, 20, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.text('QUARK ENERGIA - Relatório Executivo & Performance Solar', 14, 13);
    
    // Content
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(10);
    let y = 30;
    
    doc.text(`Data: ${new Date().toLocaleDateString()}`, 14, y);
    y += 8;
    doc.text(`Gerado por: ${user?.name || 'Gestor'}`, 14, y);
    y += 14;
    
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text('Resumo Comercial & Financeiro', 14, y);
    y += 8;
    
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Receita Realizada (Fechados): R$ ${kpis.totalRevenue.toLocaleString()}`, 14, y);
    y += 6;
    doc.text(`Pipeline Ativo em Aberto: R$ ${kpis.totalPipeline.toLocaleString()}`, 14, y);
    y += 6;
    doc.text(`Faturamento Projetado: R$ ${kpis.projectedRevenue.toLocaleString()}`, 14, y);
    y += 6;
    doc.text(`Ticket Médio por Contrato: R$ ${kpis.avgTicket.toLocaleString()}`, 14, y);
    y += 6;
    doc.text(`Taxa de Conversão: ${kpis.conversionRate}% (${kpis.closedCount} contratos de ${kpis.opportunityCount} oportunidades)`, 14, y);
    y += 12;

    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text('Indicadores Técnicos de Energia Solar & ESG', 14, y);
    y += 8;

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Potência Contratada (kWp Fechado): ${kpis.totalKwpWon.toFixed(1)} kWp`, 14, y);
    y += 6;
    doc.text(`Geração Mensal Estimada: ${kpis.monthlyGenKwh.toLocaleString()} kWh/mês`, 14, y);
    y += 6;
    doc.text(`Economia Anual Estimada dos Clientes: R$ ${kpis.annualClientSavings.toLocaleString()} / ano`, 14, y);
    y += 6;
    doc.text(`Impacto ESG: ${kpis.co2AvoidedTons} ton CO₂ evitadas/ano (${kpis.treesSaved} árvores adultas/ano)`, 14, y);
    y += 6;
    doc.text(`Obras em Andamento: ${engineeringStats?.inProgress ?? 7} usinas (${engineeringStats?.completed ?? 55} usinas conectadas)`, 14, y);
    
    doc.save('Quark_Relatorio_Executivo.pdf');
  };

  if (appLoading && oppsLoading && allDeals.length === 0) return <SkeletonPage />;

  return (
    <div className="space-y-6 animate-enter pb-10">
      {/* Search & Actions Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
         <div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-white tracking-tight">Visão Geral</h1>
            <p className="text-zinc-500 text-sm mt-1">Bem-vindo de volta, {user?.name?.split(' ')[0] || 'Gestor'}.</p>
         </div>
         <div className="flex gap-2 w-full sm:w-auto">
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="bg-zinc-900 border border-white/10 text-white text-sm rounded-lg px-3 py-2.5 outline-none focus:border-lime-500 transition-colors flex-1 sm:flex-none"
            >
              <option value="all">Todo o Período</option>
              <option value="7d">Últimos 7 dias</option>
              <option value="30d">Últimos 30 dias</option>
              <option value="90d">Últimos 90 dias</option>
              <option value="year">Este Ano</option>
            </select>
            <button 
              onClick={handleGenerateReport}
              className="h-11 px-4 btn-primary rounded-lg text-sm flex items-center gap-2 shadow-lg shadow-lime-500/10 hover:shadow-lime-500/20 transition-all active:scale-95 min-w-[44px] min-h-[44px]"
            >
              <Download size={16} />
              <span className="hidden sm:inline">Relatório Executivo</span>
            </button>
         </div>
      </div>

      {/* Quick Actions Bar */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide -mx-1 px-1">
        <button onClick={() => navigate('/crm')} className="flex items-center gap-2.5 px-4 py-2.5 bg-zinc-900/70 hover:bg-zinc-800 border border-white/5 hover:border-lime-500/30 rounded-xl transition-all group shrink-0 snap-start">
          <div className="p-1.5 bg-lime-500/10 text-lime-400 rounded-lg">
            <Plus size={16} />
          </div>
          <span className="text-sm font-bold text-zinc-300 group-hover:text-white whitespace-nowrap">Novo Lead</span>
        </button>
        <button onClick={() => navigate('/calculator')} className="flex items-center gap-2.5 px-4 py-2.5 bg-zinc-900/70 hover:bg-zinc-800 border border-white/5 hover:border-blue-500/30 rounded-xl transition-all group shrink-0 snap-start">
          <div className="p-1.5 bg-blue-500/10 text-blue-400 rounded-lg">
            <Calculator size={16} />
          </div>
          <span className="text-sm font-bold text-zinc-300 group-hover:text-white whitespace-nowrap">Simular</span>
        </button>
        <button onClick={() => navigate('/tasks')} className="flex items-center gap-2.5 px-4 py-2.5 bg-zinc-900/70 hover:bg-zinc-800 border border-white/5 hover:border-purple-500/30 rounded-xl transition-all group shrink-0 snap-start">
          <div className="p-1.5 bg-purple-500/10 text-purple-400 rounded-lg">
            <CheckSquare size={16} />
          </div>
          <span className="text-sm font-bold text-zinc-300 group-hover:text-white whitespace-nowrap">Tarefas</span>
        </button>
        <button onClick={() => navigate('/financeiro')} className="flex items-center gap-2.5 px-4 py-2.5 bg-zinc-900/70 hover:bg-zinc-800 border border-white/5 hover:border-emerald-500/30 rounded-xl transition-all group shrink-0 snap-start">
          <div className="p-1.5 bg-emerald-500/10 text-emerald-400 rounded-lg">
            <DollarSign size={16} />
          </div>
          <span className="text-sm font-bold text-zinc-300 group-hover:text-white whitespace-nowrap">Financeiro</span>
        </button>
        <button onClick={() => navigate('/propostas')} className="flex items-center gap-2.5 px-4 py-2.5 bg-zinc-900/70 hover:bg-zinc-800 border border-white/5 hover:border-orange-500/30 rounded-xl transition-all group shrink-0 snap-start">
          <div className="p-1.5 bg-orange-500/10 text-orange-400 rounded-lg">
            <FileText size={16} />
          </div>
          <span className="text-sm font-bold text-zinc-300 group-hover:text-white whitespace-nowrap">Proposta</span>
        </button>
      </div>

      {/* Alertas Preditivos: Precisa de Atenção */}
      <AttentionAlerts />

      {/* Bento Grid Layout */}
      <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        
        {/* Row 1: Key Metrics */}
        <StatCard 
          title="Receita Realizada" 
          value={kpis.totalRevenue >= 1_000_000 ? `R$ ${(kpis.totalRevenue/1_000_000).toFixed(2)}M` : `R$ ${(kpis.totalRevenue/1000).toFixed(1)}k`} 
          icon={DollarSign} 
          trend="+12.5%" 
          subtext={`${kpis.closedCount} contratos fechados`} 
          sparkData={revenueSparkData}
        />
        <StatCard 
          title="Faturamento Projetado" 
          value={kpis.projectedRevenue >= 1_000_000 ? `R$ ${(kpis.projectedRevenue/1_000_000).toFixed(2)}M` : `R$ ${(kpis.projectedRevenue/1000).toFixed(1)}k`} 
          icon={Zap} 
          trend="+15.0%" 
          subtext="Baseado em probabilidade" 
          color="orange" 
          sparkData={pipelineSparkData}
        />
        <StatCard 
          title="Pipeline Ativo" 
          value={kpis.totalPipeline >= 1_000_000 ? `R$ ${(kpis.totalPipeline/1_000_000).toFixed(2)}M` : `R$ ${(kpis.totalPipeline/1000).toFixed(1)}k`} 
          icon={Activity} 
          trend="+5.2%" 
          subtext={`${kpis.activeLeads} oportunidades abertas`} 
          color="blue" 
          sparkData={pipelineSparkData}
        />
        <StatCard 
          title="Ticket Médio" 
          value={kpis.avgTicket >= 1000 ? `R$ ${(kpis.avgTicket/1000).toFixed(1)}k` : `R$ ${kpis.avgTicket.toFixed(0)}`} 
          icon={BarChart3} 
          trend="+8.1%" 
          subtext="Baseado em fechamentos" 
          color="purple" 
          sparkData={ticketSparkData}
        />
        <StatCard 
          title="Taxa de Conversão" 
          value={`${kpis.conversionRate}%`} 
          icon={TrendingUp} 
          trend="+1.2%" 
          subtext={`${kpis.closedCount} de ${kpis.opportunityCount} oportunidades`} 
          color="orange" 
          sparkData={conversionSparkData}
        />
        <StatCard 
          title="Contratos Fechados" 
          value={`${kpis.closedCount}`} 
          icon={CheckSquare} 
          trend="+3" 
          subtext="No período selecionado" 
          color="lime" 
        />
        <StatCard 
          title="Ciclo Médio" 
          value={kpis.avgCycleDays > 0 ? `${kpis.avgCycleDays} dias` : '14 dias'} 
          icon={Clock} 
          trend="Dinâmico" 
          subtext="Lead p/ Fechamento" 
          color="purple" 
        />
        <StatCard 
          title="Potência Contratada" 
          value={`${kpis.totalKwpWon.toFixed(1)} kWp`} 
          icon={Sun} 
          trend="Fechado" 
          subtext={`~${kpis.monthlyGenKwh.toLocaleString()} kWh/mês gerados`} 
          color="lime" 
        />
        <StatCard 
          title="Economia dos Clientes" 
          value={kpis.annualClientSavings >= 1_000_000 ? `R$ ${(kpis.annualClientSavings/1_000_000).toFixed(2)}M/ano` : `R$ ${(kpis.annualClientSavings/1000).toFixed(1)}k/ano`} 
          icon={Leaf} 
          trend="Estimativa" 
          subtext="Tarifa média R$ 1,10/kWh" 
          color="lime" 
        />
        <StatCard 
          title="Impacto Ambiental" 
          value={`${kpis.co2AvoidedTons} ton CO₂`} 
          icon={Leaf} 
          trend="ESG Solar" 
          subtext={`~${kpis.treesSaved} árvores adultas/ano`} 
          color="blue" 
        />
        <StatCard 
          title="Obras em Andamento" 
          value={`${engineeringStats?.inProgress ?? 0} usinas`} 
          icon={HardHat} 
          trend="Operações" 
          subtext={`${engineeringStats?.completed ?? 0} usinas conectadas`} 
          color="orange" 
        />

        {/* Row 2: Main Chart (Span 2) + Activity Feed (Span 1) */}
        <div className="col-span-2 lg:col-span-2 glass-panel p-6 rounded-2xl border border-white/5">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
             <div>
               <h3 className="text-lg font-bold text-white tracking-tight">Performance Financeira</h3>
               <p className="text-xs text-zinc-500">Receita Real vs. Oportunidades (Últimos 6 meses)</p>
             </div>
             <div className="flex gap-4 text-xs">
                <span className="flex items-center gap-2 text-zinc-400"><div className="w-2 h-2 rounded-full bg-lime-500"></div>Receita</span>
                <span className="flex items-center gap-2 text-zinc-400"><div className="w-2 h-2 rounded-full bg-zinc-600"></div>Pipeline</span>
             </div>
          </div>
          <div className="h-[250px] md:h-[320px] w-full -ml-4 md:ml-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#a3e635" stopOpacity={0.2}/>
                    <stop offset="95%" stopColor="#a3e635" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                <XAxis dataKey="name" stroke="#52525b" tickLine={false} axisLine={false} dy={10} fontSize={12} />
                <YAxis stroke="#52525b" tickLine={false} axisLine={false} tickFormatter={(val) => `R$${val/1000}k`} dx={-10} fontSize={12} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px', color: '#fff', boxShadow: '0 4px 20px rgba(0,0,0,0.5)' }}
                  itemStyle={{ color: '#e4e4e7' }}
                  cursor={{stroke: '#3f3f46', strokeWidth: 1}}
                  formatter={(value: number) => [`R$ ${value.toLocaleString()}`, '']}
                />
                <Area type="monotone" dataKey="revenue" name="Receita" stroke="#a3e635" strokeWidth={3} fillOpacity={1} fill="url(#colorRevenue)" activeDot={{r: 6, strokeWidth: 0, fill: '#fff'}} />
                <Area type="monotone" dataKey="pipeline" name="Pipeline" stroke="#52525b" strokeWidth={2} strokeDasharray="5 5" fill="transparent" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Live Activity Feed */}
        <div className="col-span-2 lg:col-span-1 glass-panel p-6 rounded-2xl border border-white/5 flex flex-col">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse"></div>
              Ao Vivo
            </h3>
            <span className="text-xs text-zinc-500">Hoje</span>
          </div>
          
          <div className="flex-1 space-y-6 overflow-y-auto custom-scrollbar pr-2 max-h-[300px]">
             {displayActivities.length === 0 ? (
               <p className="text-xs text-zinc-600">Nenhuma atividade recente.</p>
             ) : (
               displayActivities.map(act => (
                 <div key={act.id} className="relative pl-4 border-l border-zinc-800">
                    <div className="absolute -left-[5px] top-1 w-2.5 h-2.5 rounded-full bg-zinc-900 border border-zinc-700"></div>
                    <p className="text-xs text-zinc-300">
                      <span className="font-bold text-white">{act.user}</span> {act.action} <span className="text-lime-400">{act.target}</span>
                    </p>
                    <p className="text-[10px] text-zinc-600 mt-1">{act.time}</p>
                 </div>
               ))
             )}
          </div>
        </div>

        {/* Row 3: Funnel & Sources */}
        <div className="col-span-2 lg:col-span-1 glass-panel p-6 rounded-2xl border border-white/5 flex flex-col">
          <div className="flex justify-between items-center mb-6">
            <h3 className="font-bold text-white tracking-tight">Funil de Vendas</h3>
            <span className="text-xs text-zinc-500">Conversão de Etapas</span>
          </div>
          <div className="flex-1 min-h-[220px]">
            {funnelData.length === 0 ? <p className="text-xs text-zinc-600 text-center mt-10">Sem dados</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={funnelData} layout="vertical" margin={{ top: 0, right: 30, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#27272a" />
                  <XAxis type="number" hide />
                  <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} stroke="#a1a1aa" fontSize={11} width={80} />
                  <Tooltip contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px' }} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={24}>
                    {funnelData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 glass-panel p-6 rounded-2xl border border-white/5 flex flex-col">
          <div className="flex justify-between items-center mb-6">
            <h3 className="font-bold text-white tracking-tight">Canais de Aquisição</h3>
            <span className="text-xs text-zinc-500">Origem (Fechados)</span>
          </div>
          <div className="flex-1 min-h-[220px]">
            {sourceData.length === 0 ? <p className="text-xs text-zinc-600 text-center mt-10">Sem dados</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={sourceData} cx="50%" cy="50%" innerRadius={50} outerRadius={70} paddingAngle={5} dataKey="value">
                    {sourceData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px' }} />
                  <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '11px', color: '#a1a1aa' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 glass-panel p-6 rounded-2xl border border-white/5 flex flex-col">
          <div className="flex justify-between items-center mb-6">
            <h3 className="font-bold text-white tracking-tight">Motivos de Perda</h3>
            <span className="text-xs text-zinc-500">Análise (Lost)</span>
          </div>
          <div className="flex-1 min-h-[220px]">
            {lossReasonData.length === 0 ? <p className="text-xs text-zinc-600 text-center mt-10">Nenhuma perda registrada</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={lossReasonData} cx="50%" cy="50%" outerRadius={70} dataKey="value">
                    {lossReasonData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={['#ef4444', '#f97316', '#eab308', '#64748b'][index % 4]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px' }} />
                  <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '11px', color: '#a1a1aa' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Progresso de Meta */}
        <div className="col-span-2 md:col-span-2 lg:col-span-2 glass-panel p-6 rounded-2xl border border-white/5">
           <div className="flex justify-between items-center mb-6">
              <h3 className="font-bold text-white tracking-tight">Progresso da Meta Mensal</h3>
              <ArrowUpRight size={18} className="text-zinc-500" />
           </div>
           <div className="flex flex-col md:flex-row items-center gap-8">
             <div className="w-40 h-40 shrink-0 relative">
               <ResponsiveContainer width="100%" height="100%">
                 <RadialBarChart cx="50%" cy="50%" innerRadius="80%" outerRadius="100%" barSize={10} data={[{ name: 'Meta', value: Math.min((kpis.totalRevenue / 1000000) * 100, 100), fill: '#a3e635' }]} startAngle={90} endAngle={-270}>
                   <RadialBar background={{ fill: '#27272a' }} cornerRadius={10} dataKey="value" />
                 </RadialBarChart>
               </ResponsiveContainer>
               <div className="absolute inset-0 flex flex-col items-center justify-center">
                 <span className="text-2xl font-bold text-white font-display">{((kpis.totalRevenue / 1000000) * 100).toFixed(0)}%</span>
               </div>
             </div>
             <div className="flex-1 w-full space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-bold mb-1.5">
                     <span className="text-zinc-400">Receita Realizada (Fechado)</span>
                     <span className="text-lime-400">R$ {(kpis.totalRevenue/1000).toFixed(1)}k</span>
                  </div>
                  <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                     <div className="h-full bg-lime-500 rounded-full" style={{ width: `${Math.min((kpis.totalRevenue / 1000000) * 100, 100)}%` }}></div>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-xs font-bold mb-1.5">
                     <span className="text-zinc-400">Meta Desejada (Simulada)</span>
                     <span className="text-white">R$ 1.0M</span>
                  </div>
                </div>
                <div className="pt-2">
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    Faltam <strong className="text-zinc-300">R$ {Math.max((1000000 - kpis.totalRevenue) / 1000, 0).toFixed(1)}k</strong> para atingir a meta.
                    O pipeline ativo atual é de <strong className="text-blue-400">R$ {(kpis.totalPipeline/1000).toFixed(1)}k</strong>.
                  </p>
                </div>
             </div>
           </div>
        </div>

      </div>
    </div>
  );
};

export default Dashboard;