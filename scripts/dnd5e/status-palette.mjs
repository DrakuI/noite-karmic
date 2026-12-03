/**
 * Condições Vantagem e Desvantagem na lista de condições do HUD do token.
 *
 * Paletas que põem o nome ao lado do ícone (a do Nik's DnD5e Tweaks, por exemplo) fazem de cada linha o botão
 * da condição (`[data-action="effect"]`), com o ícone (`.effect-control`) dentro dela. Com "Rebind mouse
 * buttons" do Status Icon Counters, só o clique no ícone soma ou tira um do contador; no nome ou no resto da
 * linha, o clique chega ao botão do Foundry, que liga e desliga a condição, e o contador se perde. Nas duas
 * condições do módulo o clique fora do ícone é repassado a ele: botão esquerdo soma uma, direito tira uma (em
 * zero a condição sai). As outras condições da paleta ficam como estão.
 *
 * Nessas paletas a linha também mostra o valor do contador ao lado do nome (o HUD não desenha o contador no
 * ícone), refeito quando o HUD é desenhado e quando um efeito do ator muda.
 */

import { BOON_STATUSES } from "../constants.mjs";
import { useBoonStatuses } from "../settings.mjs";
import { statusCount } from "./sources.mjs";

const STATUS_IDS = new Set(Object.values(BOON_STATUSES).map((status) => status.id));

/** Eventos que o Status Icon Counters trata no ícone; o `contextmenu` da linha só é barrado. */
const FORWARDED = new Set(["click", "auxclick"]);

/** Classe do valor na linha; a primeira é a do nível das condições na paleta do Nik's DnD5e Tweaks (o estilo). */
const VALUE_CLASSES = Object.freeze(["nd5t-status-level", "noite-karmic-counter"]);

const rebound = () => {
  try {
    return game.settings.get("statuscounter", "rebindMouseButtons") === true;
  } catch {
    return false;
  }
};

/** Linha de uma condição do módulo quando o evento cai fora do ícone, ou null. */
function boonRow(target) {
  if (!(target instanceof Element) || target.closest(".effect-control")) return null;
  const row = target.closest(".status-effects [data-status-id]");
  return row && STATUS_IDS.has(row.dataset.statusId) ? row : null;
}

function forwardToIcon(event) {
  const icon = boonRow(event.target)?.querySelector(".effect-control");
  if (!icon || !rebound()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (FORWARDED.has(event.type)) icon.dispatchEvent(new MouseEvent(event.type, event));
}

/**
 * Escreve o valor do contador nas linhas das condições do módulo. Sem efeito numa lista só de ícones.
 * @param {HTMLElement} root   Elemento do HUD.
 * @param {Actor|null} actor   Ator do token do HUD.
 */
export function refreshCounters(root, actor) {
  if (!(root instanceof HTMLElement)) return;
  for (const row of root.querySelectorAll(".status-effects [data-status-id]")) {
    if (!STATUS_IDS.has(row.dataset.statusId) || row.matches(".effect-control") || !row.querySelector(".effect-control")) continue;
    const value = statusCount(actor, row.dataset.statusId);
    let label = row.querySelector(`.${VALUE_CLASSES[1]}`);
    if (!value) {
      label?.remove();
      continue;
    }
    if (!label) {
      label = document.createElement("span");
      label.classList.add(...VALUE_CLASSES);
      const name = row.querySelector(".nd5t-status-label");
      if (name) name.after(label);
      else row.append(label);
    }
    label.textContent = String(value);
  }
}

const hudActor = (hud) => hud?.actor ?? hud?.document?.actor ?? hud?.object?.actor ?? null;

/** Refaz os valores se o HUD aberto é o do ator do efeito. */
function onEffectChange(effect) {
  const hud = canvas?.tokens?.hud;
  const actor = hudActor(hud);
  if (!hud?.rendered || !actor || (effect?.parent !== actor)) return;
  if (![...STATUS_IDS].some((id) => effect.statuses?.has?.(id))) return;
  queueMicrotask(() => refreshCounters(hud.element, actor));
}

/** Ganchos do HUD do token. Chamado no `init`, depois das condições. */
export function registerStatusPaletteForwarding() {
  if (!useBoonStatuses() || !game.modules.get("statuscounter")?.active) return;
  Hooks.on("renderTokenHUD", (hud, element) => {
    const root = element instanceof HTMLElement ? element : element?.[0];
    if (!(root instanceof HTMLElement)) return;
    // Depois dos outros ganchos deste desenho: a paleta com nomes é montada num deles.
    queueMicrotask(() => refreshCounters(root, hudActor(hud)));
    if (root.dataset.noiteKarmicRows) return;
    root.dataset.noiteKarmicRows = "true";
    for (const type of [...FORWARDED, "contextmenu"]) root.addEventListener(type, forwardToIcon, { capture: true });
  });
  for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(hook, onEffectChange);
}
