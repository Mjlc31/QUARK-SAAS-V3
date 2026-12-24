"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase/client";

/* ------------------------------------------------------------------ cache */

/**
 * Cache de 2 camadas: L1 em memória + L2 persistente (localStorage).
 * Permite que as telas abram instantaneamente (0ms) com dados prévios
 * e atualizem silenciosamente em segundo plano (stale-while-revalidate).
 */
const cache = new Map<string, unknown>();

function hashKey(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function getStoredCache<T>(key: string): T | undefined {
  if (cache.has(key)) return cache.get(key) as T;
  try {
    const rawDirect = localStorage.getItem(key);
    if (rawDirect) {
      const parsed = JSON.parse(rawDirect);
      cache.set(key, parsed);
      return parsed as T;
    }
    const k = `quark_live_${hashKey(key)}`;
    const raw = localStorage.getItem(k);
    if (raw) {
      const parsed = JSON.parse(raw);
      cache.set(key, parsed);
      return parsed as T;
    }
  } catch (_) {}
  return undefined;
}

function setStoredCache<T>(key: string, value: T) {
  cache.set(key, value);
  try {
    // A chave padrão é o código-fonte da consulta: gravá-la crua duplicava os dados e enchia o localStorage (onde fica a sessão).
    if (key.length <= 100) localStorage.setItem(key, JSON.stringify(value));
    const k = `quark_live_${hashKey(key)}`;
    localStorage.setItem(k, JSON.stringify(value));
  } catch (_) {}
}

export function getLiveCache<T>(key: string): T | undefined {
  return getStoredCache<T>(key);
}

export function setLiveCache<T>(key: string, value: T) {
  setStoredCache(key, value);
}

/** Apaga um cache (memória + localStorage). */
export function dropLiveCache(key: string) {
  cache.delete(key);
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(`quark_live_${hashKey(key)}`);
  } catch (_) {}
}

/* --------------------------------------------------------------- realtime */

/** Um único canal Realtime para o app inteiro; cada tela só registra ouvintes. */
const listeners = new Map<string, Set<() => void>>();
let channel: RealtimeChannel | null = null;
let channelTables = "";

function syncChannel() {
  const tables = [...listeners.entries()].filter(([, set]) => set.size > 0).map(([t]) => t).sort();
  const key = tables.join(",");
  if (key === channelTables) return;
  const sb = supabase();
  if (channel) sb.removeChannel(channel);
  channel = null;
  channelTables = key;
  if (!tables.length) return;
  const ch = sb.channel(`live-${Date.now()}`);
  for (const table of tables) {
    ch.on("postgres_changes", { event: "*", schema: "public", table }, () => listeners.get(table)?.forEach((fn) => fn()));
  }
  ch.subscribe();
  channel = ch;
}

let syncTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSync() {
  // Agrupa montagens/desmontagens de uma mesma navegação numa única troca de canal suave (250ms).
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncChannel, 250);
}

function subscribe(tables: string[], fn: () => void) {
  for (const t of tables) {
    if (!listeners.has(t)) listeners.set(t, new Set());
    listeners.get(t)!.add(fn);
  }
  scheduleSync();
  return () => {
    for (const t of tables) listeners.get(t)?.delete(fn);
    scheduleSync();
  };
}

/* ------------------------------------------------------------------- hook */

/**
 * Busca dados e recarrega automaticamente quando qualquer uma das tabelas
 * informadas muda no banco (Supabase Realtime).
 */
export function useLive<T>(fetcher: () => Promise<T>, deps: unknown[], tables: string[], opts: { fresh?: boolean; cacheKey?: string; persist?: boolean } = {}) {
  // A chave identifica a consulta: o código da função + os parâmetros (ou chave fixa persistente).
  // `fresh`: sempre busca do banco antes de mostrar (telas de edição).
  const key = opts.cacheKey ? opts.cacheKey : (fetcher.toString() + JSON.stringify(deps));
  const fresh = !!opts.fresh;
  // `persist: false`: o resultado nunca é gravado no navegador (dados pessoais).
  const persist = opts.persist !== false;
  const initialCached = fresh ? undefined : getStoredCache<T>(key);
  const [data, setDataState] = useState<T | null>(() => (initialCached !== undefined ? initialCached : null));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => fresh || initialCached === undefined);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  const keyRef = useRef(key);
  keyRef.current = key;

  const load = useCallback(async () => {
    const k = keyRef.current;
    try {
      const result = await fetchRef.current();
      if (k !== keyRef.current) return; // parâmetros mudaram enquanto buscava
      if (persist) setStoredCache(k, result);
      setDataState(result);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (k === keyRef.current) setLoading(false);
    }
  }, []);

  const setData: typeof setDataState = useCallback((v) => {
    setDataState((prev) => {
      const next = typeof v === "function" ? (v as (p: T | null) => T | null)(prev) : v;
      if (persist && next !== null && next !== undefined) {
        setStoredCache(keyRef.current, next);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const cached = fresh ? undefined : getStoredCache<T>(key);
    if (cached !== undefined) {
      setDataState(cached);
      setLoading(false);
    } else {
      setDataState(null);
      setLoading(true);
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const tableKey = tables.join(",");
  useEffect(() => {
    if (!tableKey) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribe(tableKey.split(","), () => {
      clearTimeout(timer);
      timer = setTimeout(load, 300);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [tableKey, load]);

  return { data, setData, error, loading, reload: load };
}

/** Lança o erro do Supabase para ser tratado pelo chamador. */
export function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export async function notify(type: "lead" | "task", id: string) {
  try {
    await fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, id }),
    });
  } catch {
    // notificação é "best effort": nunca bloqueia o usuário.
  }
}
