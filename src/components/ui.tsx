"use client";

import clsx, { type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { Loader2, X } from "lucide-react";
import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { brl, fmtNum } from "@/lib/pricing";
import { parseNumber } from "@/lib/format";
import { CharacterArt, presetId } from "./avatars";

const merge = extendTailwindMerge({ extend: { classGroups: { shadow: ["shadow-xl shadow-black/20", "shadow-2xl shadow-black/40", "shadow-glow"] } } });
/** clsx + tailwind-merge: classes passadas por props sobrescrevem as padrão. */
export const cx = (...v: ClassValue[]) => merge(clsx(v));

/* ------------------------------------------------------------------ Button */

type Variant = "primary" | "sun" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "lg" | "icon";

const variants: Record<Variant, string> = {
  primary: "bg-lime-400 text-zinc-950 shadow-[0_10px_28px_-12px_rgba(163,230,53,0.55)] hover:bg-lime-300",
  sun: "bg-sun-gradient text-ink-950 shadow-glow hover:brightness-105",
  secondary: "bg-zinc-900/70 text-zinc-300 ring-1 ring-white/10 backdrop-blur-md hover:bg-zinc-900 shadow-xl shadow-black/20 hover:text-white",
  outline: "bg-zinc-900/30 text-zinc-200 ring-1 ring-white/10 backdrop-blur-md hover:bg-zinc-900/50",
  ghost: "text-zinc-300 hover:bg-lime-400/[0.06] hover:text-white",
  danger: "bg-rose-600 text-white hover:bg-rose-700",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg",
  md: "h-10 px-4 text-sm gap-2 rounded-xl",
  lg: "h-12 px-6 text-[15px] gap-2 rounded-xl",
  icon: "h-9 w-9 rounded-xl",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        "inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap transition-all duration-150 select-none active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-400",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
});

/* ------------------------------------------------------------------ Inputs */

const fieldBase =
  "w-full rounded-xl bg-zinc-900/50 px-3.5 text-[15px] sm:text-sm text-white ring-1 ring-white/10  backdrop-blur-sm placeholder:text-zinc-500 transition focus:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-lime-400 disabled:bg-zinc-800/70 disabled:text-zinc-400";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(fieldBase, "h-11 sm:h-10", className)} {...rest} />;
});

export function Textarea({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(fieldBase, "min-h-[88px] py-2.5 leading-relaxed", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cx(
        fieldBase,
        "h-11 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 20 20%22 fill=%22%2394a3b8%22><path d=%22M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z%22/></svg>')] bg-[length:18px] bg-[right_10px_center] bg-no-repeat pr-9 sm:h-10",
        className,
      )}
      {...rest}
    >
      {children}
    </select>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-zinc-300">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-zinc-400">{hint}</p>}
    </div>
  );
}

/**
 * Campo numérico com formatação pt-BR. Mantém o texto digitado enquanto focado
 * e formata ao sair do campo.
 */
export function NumberInput({
  value,
  onChange,
  prefix,
  suffix,
  digits = 2,
  className,
  placeholder,
  id,
  disabled,
  autoFocus,
}: {
  value: number | null | undefined;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
  digits?: number;
  className?: string;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const format = (v: number | null | undefined) => (v || v === 0 ? fmtNum(v, digits) : "");
  const [text, setText] = useState(format(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(format(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, digits]);

  return (
    <div className={cx("relative flex items-center", className)}>
      {prefix && <span className="pointer-events-none absolute left-3.5 text-sm font-medium text-zinc-500">{prefix}</span>}
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder={placeholder ?? (digits ? "0,00" : "0")}
        className={cx(fieldBase, "tnum h-11 sm:h-10", prefix && "pl-10", suffix && "pr-14")}
        value={text}
        onFocus={(e) => {
          setFocused(true);
          requestAnimationFrame(() => e.target.select());
        }}
        onBlur={() => {
          setFocused(false);
          setText(format(parseNumber(text)));
        }}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseNumber(e.target.value));
        }}
      />
      {suffix && <span className="pointer-events-none absolute right-3.5 text-xs font-semibold text-zinc-500">{suffix}</span>}
    </div>
  );
}

export function MoneyInput(props: Omit<Parameters<typeof NumberInput>[0], "prefix">) {
  return <NumberInput prefix="R$" {...props} />;
}

/* --------------------------------------------------------------- Segmented */

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div className={cx("inline-flex rounded-xl bg-black/30 p-1 ring-1 ring-white/10 backdrop-blur-md", className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-all",
            size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3.5 text-[13px]",
            value === o.value ? "bg-zinc-800 text-white shadow-[0_2px_10px_-2px_rgba(0,0,0,0.5)] ring-1 ring-white/10" : "text-zinc-400 hover:text-zinc-200",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Layout */

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx(/(^|\s)(bg-|glass-dark)/.test(className ?? "") ? "shadow-xl shadow-black/20 ring-1 ring-white/5" : "glass", "rounded-2xl", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4">
      <div className="flex min-w-0 items-start gap-3">
        {icon && <div className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-lime-400/10 text-lime-300 ring-1 ring-lime-400/20">{icon}</div>}
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-semibold tracking-tight text-white">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[13px] text-zinc-400">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="pb-0.5 font-display text-2xl font-semibold tracking-tight text-white sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Badge({ className, children, dot }: { className?: string; children: ReactNode; dot?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset", className)}>
      {dot && <span className={cx("h-1.5 w-1.5 rounded-full", dot)} />}
      {children}
    </span>
  );
}

export function Avatar({ name, className, src }: { name: string | null | undefined; className?: string; src?: string | null }) {
  const preset = presetId(src);
  if (preset) return <CharacterArt id={preset} className={cx("h-9 w-9 shrink-0 overflow-hidden rounded-full", className)} />;
  if (src)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={name ?? ""} className={cx("h-9 w-9 shrink-0 rounded-full object-cover", className)} />
    );
  const parts = (name ?? "?").trim().split(/\s+/);
  const ini = ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  const hue = [...(name ?? "")].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <div
      className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold text-white", className)}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 52%), hsl(${(hue + 40) % 360} 60% 42%))` }}
    >
      {ini || "?"}
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-zinc-900 text-zinc-500 ring-1 ring-white/10 shadow-xl shadow-black/20">{icon}</div>
      <p className="font-display font-semibold text-zinc-100">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-zinc-400">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-xl bg-lime-400/[0.06]", className)} />;
}

/* ------------------------------------------------------------------- Modal */

const modalStack: string[] = [];
let overflowAntes = "";

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
}) {
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    if (!modalStack.length) overflowAntes = document.body.style.overflow;
    modalStack.push(id);
    // Com um modal sobre outro (confirmação), Esc fecha só o de cima
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && modalStack[modalStack.length - 1] === id && close.current();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      modalStack.splice(modalStack.lastIndexOf(id), 1);
      document.removeEventListener("keydown", onKey);
      // Dois modais podem sair juntos, em qualquer ordem: só o último devolve a rolagem
      if (!modalStack.length) document.body.style.overflow = overflowAntes;
    };
  }, [open, id]);

  if (!open) return null;
  // Portal: ancestral com transform (ex.: animate-fade-up da página) prende o `fixed` e joga o modal para fora da tela
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        className={cx(
          "animate-sheet-up sm:animate-fade-up relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-zinc-900/95 shadow-2xl shadow-black/40 ring-1 ring-white/10 backdrop-blur-2xl sm:rounded-3xl",
          size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg",
        )}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
          <div>
            <h2 id={id} className="font-display text-lg font-semibold tracking-tight text-white">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-sm text-zinc-400">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="-mr-2 grid h-9 w-9 shrink-0 place-items-center max-sm:h-11 max-sm:w-11 rounded-xl text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className={cx("overflow-y-auto px-6", footer ? "pb-6" : "pb-[max(1.5rem,env(safe-area-inset-bottom))]")}>{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-white/5 px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/* -------------------------------------------------------------------- Misc */

export function Money({ value, className, digits = 2 }: { value: number; className?: string; digits?: number }) {
  return <span className={cx("tnum", className)}>{brl(value, digits)}</span>;
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-zinc-200 max-sm:min-h-11">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx("relative h-6 w-10 rounded-full transition max-sm:after:absolute max-sm:after:-inset-2.5", checked ? "bg-lime-400" : "bg-zinc-700")}
      >
        <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[18px]" : "left-0.5")} />
      </button>
      {label}
    </label>
  );
}

/* -------------------------------------------------------------- ImageField */

/** Campo de imagem: enviar do computador/celular ou colar um link. */
export function ImageField({
  value,
  onChange,
  folder,
  label = "Enviar foto",
  aspect = "aspect-[4/3]",
  className,
}: {
  value: string;
  onChange: (url: string) => void;
  folder?: string;
  label?: string;
  aspect?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState(false);
  const pick = async (file?: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const { uploadImage } = await import("@/lib/upload");
      onChange(await uploadImage(file, folder));
    } catch (e) {
      const { toast } = await import("sonner");
      toast.error(e instanceof Error ? e.message : "Falha no envio");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cx("grid gap-2", className)}>
      <label
        className={cx(
          "group relative grid cursor-pointer place-items-center overflow-hidden rounded-xl bg-zinc-800 ring-1 ring-white/10 transition hover:ring-lime-400/50",
          aspect,
        )}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pick(e.dataTransfer.files?.[0]);
        }}
      >
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span className="px-3 text-center text-xs font-medium text-zinc-400">{busy ? "Enviando…" : `＋ ${label}`}</span>
        )}
        {value && (
          <span className="absolute inset-x-0 bottom-0 bg-ink-950/60 py-1.5 text-center text-[11px] font-semibold text-white opacity-0 transition group-hover:opacity-100">
            {busy ? "Enviando…" : "Trocar foto"}
          </span>
        )}
        {busy && <Loader2 className="absolute h-5 w-5 animate-spin text-lime-400" />}
        <input type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <div className="flex items-center gap-3 text-[11px]">
        <button type="button" onClick={() => setPaste((v) => !v)} className="font-semibold text-zinc-400 hover:text-white">
          {paste ? "Fechar" : "Colar link"}
        </button>
        {value && (
          <button type="button" onClick={() => onChange("")} className="font-semibold text-rose-600 hover:text-rose-700">
            Remover
          </button>
        )}
      </div>
      {paste && <Input value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder="https://…/foto.jpg" className="h-9 text-xs sm:h-9" />}
    </div>
  );
}
