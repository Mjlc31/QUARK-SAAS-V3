import { supabase as _supabase, supabaseAnon as _supabaseAnon } from "../../lib/supabaseClient";
import type { Proposal } from "../types";

export interface StoredProposal extends Proposal {
  deleted_at?: string | null;
  client_name?: string | null;
  city?: string | null;
  phone?: string | null;
}

export { filterRealProposals } from "./filterProposals";

/** Cliente Supabase. Propostas vêm sempre do banco — sem cache local nem JSON do backend. */
export const supabase = () => _supabase;
export const supabaseAnon = () => _supabaseAnon;
