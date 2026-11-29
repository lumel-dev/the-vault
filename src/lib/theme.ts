/**
 * Claro u oscuro. Es del browser, como la vista y la densidad: se guarda en localStorage y, sin
 * elección, sigue al sistema. Se aplica como `data-theme` en <html> con un script en el <head>
 * (`THEME_SCRIPT`), antes de que se pinte nada: así no hay un destello del tema equivocado.
 */
export type Theme = "light" | "dark";

export const THEME_KEY = "vault:theme";

/** El color de la barra del navegador en el celular: el cartón de la barra de cada tema. */
export const THEME_COLOR: Record<Theme, string> = { light: "#c4935c", dark: "#6c5034" };

/**
 * Corre en el <head> antes del primer pintado. Lee la elección (o el sistema), la pone en <html>,
 * pinta la barra del navegador y, sin elección, sigue los cambios del sistema. `window.__vaultTheme`
 * es lo que usa `setTheme` para volver a aplicarlo.
 */
export const THEME_SCRIPT = `(function(){
var m=window.matchMedia("(prefers-color-scheme: dark)");
function apply(){var c=null;try{c=localStorage.getItem(${JSON.stringify(THEME_KEY)})}catch(e){}
var t=c==="dark"||c==="light"?c:(m.matches?"dark":"light");
document.documentElement.dataset.theme=t;
var metas=document.querySelectorAll('meta[name="theme-color"]');
if(!metas.length){var n=document.createElement("meta");n.name="theme-color";document.head.appendChild(n);metas=[n]}
for(var i=0;i<metas.length;i++)metas[i].content=t==="dark"?${JSON.stringify(THEME_COLOR.dark)}:${JSON.stringify(THEME_COLOR.light)}}
window.__vaultTheme=apply;apply();
if(m.addEventListener)m.addEventListener("change",apply);
document.addEventListener("DOMContentLoaded",apply);
})();`;

declare global {
  interface Window {
    __vaultTheme?: () => void;
  }
}

/** El tema que se está viendo. */
export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** Para `useSyncExternalStore`: avisa cuando cambia `data-theme` (el botón, el sistema, otra pestaña). */
export function subscribeTheme(cb: () => void): () => void {
  const observer = new MutationObserver(cb);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const onStorage = (e: StorageEvent) => e.key === THEME_KEY && window.__vaultTheme?.();
  window.addEventListener("storage", onStorage);
  return () => {
    observer.disconnect();
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Elige un tema. Si coincide con el del sistema, se borra la elección: así, si después cambia el
 * sistema (el celular pasa a oscuro de noche), la app lo sigue.
 */
export function setTheme(theme: Theme): void {
  const system: Theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  try {
    if (theme === system) localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Sin localStorage (modo privado estricto): se aplica igual, sólo para esta pestaña.
  }
  document.documentElement.dataset.theme = theme;
  window.__vaultTheme?.();
  // Si no se pudo guardar, `__vaultTheme` vuelve al del sistema: se fuerza el elegido.
  document.documentElement.dataset.theme = theme;
}
