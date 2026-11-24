import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FileText, Keyboard, Loader2, Receipt } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import { cx } from "../components/ui";
import { formatPhone, relativeTime } from "../lib/format";
import { brl, fmtNum } from "../lib/pricing";
import { supabase } from "../lib/supabaseClient";

interface BillCapture {
  id: string;
  created_at: string;
  mode: "fatura" | "manual";
  status: "lida" | "lead";
  name: string | null;
  phone: string | null;
  city: string | null;
  consumption_kwh: number;
  amount_brl: number | null;
  utility_company: string | null;
  consumer_class: string | null;
  reference_month: string | null;
  file_path: string | null;
  estimate: { kwp?: number; modules?: number; monthly_savings?: number } | null;
  opportunity_id: string | null;
}

/** Capturas do site (quarkenergia.com.br) pela conta de luz. Leitura só da equipe (RLS em bill_captures e no bucket faturas). */
export default function SiteBills() {
  const navigate = useNavigate();
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["bill_captures"],
    queryFn: async () => {
      const { data, error } = await supabase.from("bill_captures").select("*").order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data as BillCapture[];
    },
  });

  const openFile = async (path: string) => {
    // Link assinado de 5 minutos: o bucket é privado.
    const { data: signed, error } = await supabase.storage.from("faturas").createSignedUrl(path, 300);
    if (error || !signed) return toast.error("Não foi possível abrir a fatura.");
    window.open(signed.signedUrl, "_blank", "noopener");
  };

  const leads = data.filter((c) => c.status === "lead").length;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-[28px]">Faturas do site</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Quem enviou a conta de luz ou digitou o consumo no site. {data.length} simulações · {leads} viraram lead.
        </p>
      </header>

      {isLoading && (
        <div className="flex items-center gap-2 text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
        </div>
      )}
      {error && <p className="text-red-400">Não foi possível carregar: {(error as Error).message}</p>}
      {!isLoading && !error && !data.length && <p className="text-zinc-500">Nenhuma simulação pelo site ainda.</p>}

      {!!data.length && (
        <div className="overflow-x-auto rounded-2xl border border-white/5 bg-zinc-950/60">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="text-[11px] tracking-wider text-zinc-500 uppercase">
              <tr className="border-b border-white/5">
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">Conta</th>
                <th className="px-4 py-3 font-medium">Distribuidora · classe</th>
                <th className="px-4 py-3 font-medium">Estimativa</th>
                <th className="px-4 py-3 font-medium">Fatura</th>
                <th className="px-4 py-3 font-medium">CRM</th>
              </tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id} className="border-b border-white/5 last:border-0 align-top">
                  <td className="px-4 py-3">
                    <p className={cx("font-medium", c.name ? "text-white" : "text-zinc-500")}>{c.name || "Não deixou contato"}</p>
                    <p className="text-zinc-500">{[c.phone && formatPhone(c.phone), c.city].filter(Boolean).join(" · ")}</p>
                    <p className="text-[12px] text-zinc-600">{relativeTime(c.created_at)}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-white">{fmtNum(c.consumption_kwh)} kWh/mês</p>
                    <p className="text-zinc-500">{c.amount_brl != null ? brl(c.amount_brl) : "valor não informado"}</p>
                    {c.reference_month && <p className="text-[12px] text-zinc-600">ref. {c.reference_month}</p>}
                  </td>
                  <td className="px-4 py-3 text-zinc-300">
                    {c.utility_company || "—"}
                    {c.consumer_class && <p className="text-zinc-500">{c.consumer_class}</p>}
                  </td>
                  <td className="px-4 py-3 text-zinc-300">
                    {c.estimate?.kwp != null ? `${c.estimate.kwp} kWp · ${c.estimate.modules} mód.` : "—"}
                    {c.estimate?.monthly_savings != null && <p className="text-lime-400">{brl(c.estimate.monthly_savings, 0)}/mês</p>}
                  </td>
                  <td className="px-4 py-3">
                    {c.file_path ? (
                      <button onClick={() => openFile(c.file_path!)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-zinc-200 hover:bg-white/5">
                        <FileText className="h-4 w-4" /> Ver fatura
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-zinc-500">
                        {c.mode === "manual" ? <Keyboard className="h-4 w-4" /> : <Receipt className="h-4 w-4" />}
                        {c.mode === "manual" ? "Digitou o consumo" : "Arquivo indisponível"}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {c.opportunity_id ? (
                      <button onClick={() => navigate("/crm", { state: { openId: c.opportunity_id } })} className="inline-flex items-center gap-1.5 text-lime-400 hover:underline">
                        Abrir no CRM <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <span className="text-zinc-600">Sem lead</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
