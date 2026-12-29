/** Menu de linha no celular: se for cair atrás da barra de baixo, abre para cima. No computador a barra não existe e nada muda. */
export function acimaDaBarra(menu: HTMLElement | null) {
  const barra = document.querySelector("[data-bottom-nav]")?.getBoundingClientRect();
  if (!menu || !barra?.height) return;
  if (menu.getBoundingClientRect().top + menu.offsetHeight <= barra.top) return;
  menu.style.top = "auto";
  menu.style.bottom = "100%";
  menu.style.marginBlock = "0 0.25rem";
}
