/**
 * Exibição do resultado no chat: contorno do total e selo com o resultado relativo (Yang, Yin, Efeito Menor,
 * Efeito Maior), mais a escada da Sorte quando o alvo é visível. Resultado neutro não ganha selo. O tooltip
 * da rolagem ganha só o que a explica: atributo e proficiência usados, vantagens e os outros modificadores (o
 * dado escondido já aparece na cor do total). Uma rolagem sem os dados do Noite (tipo no d20 do D&D, ataque
 * com bônus fixo, teste contra a morte) ganha só a linha das vantagens e desvantagens, quando tem alguma.
 *
 * Dois formatos de rolagem no chat:
 *  - clássico (`div.dice-roll` com `.dice-formula` e `.dice-total`), usado por rolagens soltas e pelo midi-qol;
 *  - compacto do dnd5e 6 (`button.dice-roll` com `.total` e o detalhamento num popover `.roll-breakdown`),
 *    usado nos cartões de teste, salvaguarda e ataque.
 */

import { MODULE_ID } from "../constants.mjs";
import { boonTerm } from "../dnd5e/boons.mjs";
import { readBoonOnly, readRollResult, rollLadder } from "../dnd5e/result.mjs";
import { showLadder, showTooltipDetails } from "../settings.mjs";

const DECORATED = "noiteKarmic";

/** Classe visual do nível: efeitos em azul, yang em dourado, yin em roxo (cores da página Sorte). */
const levelKind = (level) => (Math.abs(level) >= 2 ? "effect" : level > 0 ? "yang" : level < 0 ? "yin" : "neutral");

/** Partes da escada e a cor de cada uma, como na página Sorte. */
const LADDER_PARTS = Object.freeze({
  yesAnd: [["yes", "effect"], ["and", "effect"]],
  yesBut: [["yes", "good"], ["but", "bad"]],
  noBut: [["no", "bad"], ["but", "good"]],
  noAnd: [["no", "effect"], ["and", "effect"]]
});

const decimal = (x) => new Intl.NumberFormat(game.i18n.lang, { maximumFractionDigits: 2 }).format(x);
const signed = (x) => (x >= 0 ? `+${decimal(x)}` : decimal(x));

const normalize = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

const isCompact = (el) => !el.querySelector(".dice-formula") && !!el.querySelector(".total");

/** A rolagem combina com o elemento: pela fórmula no formato clássico, pelo total no compacto. */
function matchesRoll(el, roll) {
  if (isCompact(el)) return normalize(el.querySelector(".total")?.textContent) === String(roll.total);
  return normalize(el.querySelector(".dice-formula")?.textContent) === normalize(roll.formula);
}

/** Elemento `.dice-roll` da rolagem: o de mesmo índice se combina, senão o primeiro livre que combina. */
function findRollElement(elements, claimed, roll, index) {
  const byIndex = elements[index];
  if (byIndex && !claimed.has(byIndex) && matchesRoll(byIndex, roll)) return byIndex;
  return elements.find((el) => !claimed.has(el) && matchesRoll(el, roll)) ?? null;
}

/**
 * Onde ficam o destaque, o selo, a linha das vantagens e os detalhes de um elemento de rolagem. No cartão
 * compacto o selo fica na linha do botão da rolagem e a linha das vantagens logo abaixo dela; no clássico,
 * os dois abaixo do total, o selo primeiro.
 */
function rollParts(element) {
  if (isCompact(element)) {
    const breakdown = element.nextElementSibling?.matches(".roll-breakdown")
      ? element.nextElementSibling
      : element.parentElement?.querySelector(".roll-breakdown");
    const row = element.closest(".icon-row");
    return {
      highlight: element,
      place: (badge) => (breakdown ?? element).after(badge),
      placeLine: (line) => (row ?? breakdown ?? element).after(line),
      tooltip: breakdown?.querySelector(".dice-tooltip .wrapper") ?? breakdown?.querySelector(".dice-tooltip") ?? null
    };
  }
  const total = element.querySelector(".dice-total");
  const place = (node) => (total ? total.after(node) : (element.querySelector(".dice-result") ?? element).append(node));
  return {
    highlight: total,
    place,
    placeLine: place,
    tooltip: element.querySelector(".dice-tooltip .wrapper") ?? element.querySelector(".dice-tooltip")
  };
}

/** Resposta da escada, com as duas partes coloridas como na página Sorte. */
function buildLadder(key) {
  const answer = document.createElement("span");
  answer.classList.add("noite-karmic-ladder");
  answer.dataset.ladder = key;
  for (const [part, tone] of LADDER_PARTS[key] ?? []) {
    const span = document.createElement("span");
    span.classList.add(`noite-karmic-tone-${tone}`);
    span.textContent = game.i18n.localize(`NOITE_KARMIC.Ladder.${part}`);
    answer.append(span);
  }
  return answer;
}

/**
 * Vantagens e desvantagens em texto: quantas de cada lado e o que sobrou, com o maior d6.
 * Ex.: "2 vantagens e 1 desvantagem → +4 (maior de 1d6)"; "1 vantagem e 1 desvantagem → se anulam".
 */
export function boonText(boon) {
  const sides = [];
  if (boon.vantagens) sides.push(game.i18n.format(boon.vantagens === 1 ? "NOITE_KARMIC.Boons.OneBoon" : "NOITE_KARMIC.Boons.ManyBoons", { count: boon.vantagens }));
  if (boon.desvantagens) sides.push(game.i18n.format(boon.desvantagens === 1 ? "NOITE_KARMIC.Boons.OneBane" : "NOITE_KARMIC.Boons.ManyBanes", { count: boon.desvantagens }));
  const counts = sides.join(game.i18n.localize("NOITE_KARMIC.Boons.And"));
  const outcome = boon.sign
    ? game.i18n.format("NOITE_KARMIC.Details.BoonValue", { value: `${boon.sign > 0 ? "+" : "−"}${boon.value}`, count: boon.count })
    : game.i18n.localize("NOITE_KARMIC.Boons.Cancelled");
  return `${counts} → ${outcome}`;
}

/** Linha visível no cartão com as vantagens e desvantagens da rolagem. */
export function buildBoonLine(result) {
  const line = document.createElement("div");
  line.classList.add("noite-karmic-boonline", `noite-karmic-boon-${result.boon.sign > 0 ? "up" : result.boon.sign < 0 ? "down" : "even"}`);
  line.textContent = boonText(result.boon);
  const sources = [
    ...(result.sources?.vantagens ?? []).map((s) => `+ ${s}`),
    ...(result.sources?.desvantagens ?? []).map((s) => `− ${s}`),
    ...(result.sources?.renuncias ?? [])
  ];
  if (sources.length) line.dataset.tooltipText = sources.join(" · ");
  return line;
}

/** Selo com o nome do resultado relativo e, se houver alvo, a resposta da escada. */
export function buildBadge(result, ladder) {
  const badge = document.createElement("div");
  badge.classList.add("noite-karmic-badge", `noite-karmic-${levelKind(result.level)}`);
  badge.dataset.level = String(result.level);
  badge.dataset.tooltip = game.i18n.localize(`NOITE_KARMIC.LevelHint.${result.level}`);

  const label = document.createElement("span");
  label.classList.add("noite-karmic-label");
  label.textContent = game.i18n.localize(`NOITE_KARMIC.Level.${result.level}`);
  badge.append(label);
  if (ladder && LADDER_PARTS[ladder]) badge.append(buildLadder(ladder));
  return badge;
}

/** Rótulo de um termo, entre parênteses, se ele tiver um. */
const withFlavor = (text, flavor) => (flavor ? `${text} (${flavor})` : text);

/**
 * Modificadores da rolagem além do d20 e dos d6 de vantagem, com o sinal da fórmula: "+1", "+1d4 (Bênção)".
 * Zeros ficam de fora.
 * @param {Roll} roll
 * @returns {string[]}
 */
export function otherModifiers(roll) {
  const { DiceTerm, NumericTerm, OperatorTerm } = foundry.dice.terms;
  const is = (term, cls) => typeof cls === "function" && term instanceof cls;
  const modifiers = [];
  const pool = boonTerm(roll)?.term ?? null;
  let sign = 1;
  for (const term of roll?.terms ?? []) {
    if (is(term, OperatorTerm)) {
      sign = term.operator === "-" ? -sign : sign;
      continue;
    }
    const own = term === roll.d20 || term === pool;
    if (!own) {
      if (is(term, NumericTerm)) {
        const value = sign * Number(term.number);
        if (value) modifiers.push(withFlavor(signed(value), term.flavor));
      } else if (is(term, DiceTerm)) {
        modifiers.push(withFlavor(`${sign < 0 ? "−" : "+"}${term.expression}`, term.flavor));
      } else if (term?.formula) {
        modifiers.push(withFlavor(`${sign < 0 ? "−" : "+"}${term.formula}`, term.flavor));
      }
    }
    sign = 1;
  }
  return modifiers;
}

/** Atributo e proficiência que a rolagem usou: "SAB 12, Prof +2" (só o que os dados do Noite usam). */
export function attributeText(info) {
  const parts = [];
  if (info.hidden !== false && info.ability) {
    const ability = String(CONFIG.DND5E.abilities[info.ability]?.abbreviation ?? info.ability).toUpperCase();
    parts.push(Number.isFinite(info.score) ? `${ability} ${info.score}` : ability);
  }
  if (info.first !== false) {
    if (info.nivel && typeof info.nivel === "object") parts.push(levelText(info.nivel));
    else {
      // Rolagens de versões anteriores: o primeiro dado seguia a proficiência.
      const prof = Number(info.removed?.prof);
      parts.push(game.i18n.format("NOITE_KARMIC.Details.ProfValue", { value: signed(Number.isFinite(prof) ? prof : 0) }));
    }
  }
  return parts.join(", ");
}

/** ND em texto, com as frações do D&D (1/8, 1/4, 1/2). */
const crText = (cr) => ({ 0.125: "1/8", 0.25: "1/4", 0.5: "1/2" })[cr] ?? decimal(cr);

/**
 * O que entrou no primeiro dado: "nível 5", "nível 5 ÷ 2" (pau para toda obra), "nível 5 + prof 3"
 * (especialista), "ND 1/4" num NPC, ou "sem proficiência".
 * @param {{ nivel: number, bruto: number, tipo: string, pb: number, nd: boolean }} nivel
 */
export function levelText(nivel) {
  if (nivel.tipo === "nenhuma") return game.i18n.localize("NOITE_KARMIC.Details.NoProf");
  const label = game.i18n.localize(nivel.nd ? "NOITE_KARMIC.Details.Cr" : "NOITE_KARMIC.Details.Level");
  let value = nivel.nd ? crText(Number(nivel.bruto)) : String(nivel.nivel);
  // Variáveis fora do padrão (NIVEL_EXTRA, FRACAO_METADE, PROF_ESPECIALISTA) aparecem na conta.
  const extra = Number(nivel.extra) || 0;
  if (extra) value = `${value} ${extra > 0 ? "+" : "−"} ${decimal(Math.abs(extra))}`;
  if (nivel.tipo === "metade") {
    const fracao = Number.isFinite(Number(nivel.fracao)) ? Number(nivel.fracao) : 0.5;
    const base = extra ? `(${value})` : value;
    if (fracao === 0.5) return game.i18n.format("NOITE_KARMIC.Details.LevelHalf", { label, value: base });
    return game.i18n.format("NOITE_KARMIC.Details.LevelFraction", { label, value: base, fracao: decimal(fracao) });
  }
  if (nivel.tipo === "especialista") {
    const vezes = Number.isFinite(Number(nivel.vezesProf)) ? Number(nivel.vezesProf) : 1;
    const pb = vezes === 1 ? String(nivel.pb) : `${nivel.pb} × ${decimal(vezes)}`;
    return game.i18n.format("NOITE_KARMIC.Details.LevelExpert", { label, value, pb });
  }
  return game.i18n.format("NOITE_KARMIC.Details.LevelValue", { label, value });
}

/**
 * Detalhes para o tooltip da rolagem: atributo e proficiência, vantagens e os outros modificadores. Com os dados
 * descartados por uma troca do total (Força Indomável), no lugar dos modificadores vai o total que ficou.
 * @param {NoiteRollResult} result
 * @param {Roll} roll
 */
export function buildDetails(result, roll) {
  const section = document.createElement("section");
  section.classList.add("noite-karmic-details");
  const row = (labelKey, value) => {
    if (!value) return;
    const line = document.createElement("div");
    const label = document.createElement("span");
    label.textContent = game.i18n.localize(labelKey);
    const strong = document.createElement("strong");
    strong.textContent = value;
    line.append(label, strong);
    section.append(line);
  };
  row("NOITE_KARMIC.Details.Attribute", attributeText(result.info));
  if (result.boon) row("NOITE_KARMIC.Details.Boons", boonText(result.boon));
  if (result.replaced) row("NOITE_KARMIC.Details.Total", game.i18n.format("NOITE_KARMIC.Details.ReplacedValue", { total: roll.total }));
  else row("NOITE_KARMIC.Details.Modifiers", otherModifiers(roll).join(" "));
  return section;
}

/** Detalhes para o tooltip de uma rolagem sem os dados do Noite: só as vantagens e desvantagens. */
export function buildBoonDetails(result) {
  const section = document.createElement("section");
  section.classList.add("noite-karmic-details");
  const line = document.createElement("div");
  const label = document.createElement("span");
  label.textContent = game.i18n.localize("NOITE_KARMIC.Details.Boons");
  const strong = document.createElement("strong");
  strong.textContent = boonText(result.boon);
  line.append(label, strong);
  section.append(line);
  return section;
}

/**
 * Decora as rolagens de uma mensagem renderizada: as moldadas e as que só têm vantagens em d6.
 * @param {ChatMessage} message
 * @param {HTMLElement} html
 */
export function decorateChatMessage(message, html) {
  if (!message?.isContentVisible || !(html instanceof HTMLElement)) return;
  const rolls = message.rolls ?? [];
  if (!rolls.length) return;
  const elements = [...html.querySelectorAll(".dice-roll")];
  if (!elements.length) return;

  const displayChallenge = message.shouldDisplayChallenge ?? true;
  const claimed = new Set();
  rolls.forEach((roll, index) => {
    const result = readRollResult(roll);
    const boonOnly = result ? null : readBoonOnly(roll);
    if (!result && !boonOnly) return;
    const element = findRollElement(elements, claimed, roll, index);
    if (!element) return;
    claimed.add(element);
    if (element.dataset[DECORATED]) return;
    element.dataset[DECORATED] = String(result?.level ?? 0);

    const parts = rollParts(element);
    if (boonOnly) {
      if (showTooltipDetails()) parts.tooltip?.prepend(buildBoonDetails(boonOnly));
      parts.placeLine(buildBoonLine(boonOnly));
      return;
    }
    if (showTooltipDetails()) parts.tooltip?.prepend(buildDetails(result, roll));
    if (result.boon) parts.placeLine(buildBoonLine(result));
    if (result.level === 0) return;

    parts.highlight?.classList.add("noite-karmic-total", `noite-karmic-${levelKind(result.level)}`);
    const ladder = showLadder() && displayChallenge ? rollLadder(roll, result) : null;
    parts.place(buildBadge(result, ladder));
  });
}

/** Gancho de renderização. Chamado no `init`. */
export function registerChatHooks() {
  Hooks.on("dnd5e.renderChatMessage", (message, html) => {
    try {
      decorateChatMessage(message, html);
    } catch (err) {
      console.error(`${MODULE_ID} | could not decorate message ${message?.id}`, err);
    }
  });
}
