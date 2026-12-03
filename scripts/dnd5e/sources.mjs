/**
 * Fontes de vantagem e de desvantagem de uma rolagem, contadas como em Shadow of the Demon Lord: cada fonte
 * diferente vale uma, e a mesma fonte repetida vale uma só. Entram:
 *  - as condições genéricas Vantagem e Desvantagem do ator, que valem o próprio contador (Status Icon
 *    Counters; sem contador, 1);
 *  - as listas do Automated Conditions 5e na configuração da rolagem (`options["automated-conditions-5e"]`):
 *    os motivos dele, de quem rola e do alvo, e as atribuições do midi-qol que ele recolhe (que já incluem os
 *    modos de rolagem e as regras do dnd5e); sem o midi-qol, os modos de rolagem do dnd5e que ele nomeia;
 *  - sem o AC5e, num ataque do midi-qol, as atribuições do rastreador de vantagem do ataque;
 *  - as fontes que outro módulo nomeia na própria rolagem (`options.noiteFontes`), uma por nome;
 *  - o modo da configuração (`advantage`/`disadvantage`): com um lado ligado e nenhuma lista que o explique,
 *    conta uma fonte sem nome. Com o AC5e esses dois campos não dizem se há fonte: ele os reescreve com o modo
 *    que resolveu (no normal, os dois verdadeiros, para o dnd5e não escolher lado). Vale então o que chegou a
 *    ele de fora das listas (`hasTransitAdvantage`, `hasTransitDisadvantage`).
 * Duas entradas são a mesma fonte quando o nome base coincide (sem o complemento entre parênteses no fim nem o
 * que vem depois de " - "). "Não pode ter vantagem" e o modo forçado do lado contrário zeram as fontes
 * detectadas daquele lado; as condições genéricas ficam como estão, porque são uma decisão da mesa. Com a
 * tecla de vantagem ou desvantagem apertada, a fonte "Options" do midi-qol daquele lado (a vantagem pedida
 * nas opções da rolagem, que é a própria tecla) não conta: a tecla já conta uma.
 */

import { BOON_STATUSES, EXTRA_SOURCES, MODULE_ID } from "../constants.mjs";

const AC5E_ID = "automated-conditions-5e";

/** Atribuições do midi-qol que vêm da janela ou de teclas, não de uma fonte: o módulo trata as duas à parte. */
const MIDI_IGNORED = new Set(["config-buttons", "keyPress"]);

/** Nome base da fonte do midi-qol para a vantagem pedida nas opções da rolagem. */
const OPTIONS_SOURCE = "options";

/** Nome base de uma fonte, para reconhecer a mesma fonte em listas diferentes. */
export function sourceKey(label) {
  let text = String(label ?? "").trim();
  for (let previous = null; previous !== text;) {
    previous = text;
    text = text.replace(/\s*\([^()]*\)\s*$/, "").trim();
  }
  return text.split(/\s+-\s+/)[0].trim().toLocaleLowerCase();
}

/** Chave da entrada inteira, para nomes genéricos que só se distinguem pelo complemento. */
const fullKey = (label) => String(label ?? "").trim().toLocaleLowerCase();

/** Rótulos sem repetição, pela chave de cada entrada `[chave, rótulo]`. */
function distinct(entries) {
  const seen = new Map();
  for (const [key, label] of entries) if (key && !seen.has(key)) seen.set(key, String(label).trim());
  return [...seen.values()];
}

const entries = (labels, keyOf) => Array.from(labels ?? [], (label) => [keyOf(label), label]);

/**
 * Quantidade de uma condição genérica no ator: soma dos contadores das condições ativas; sem contador, 1.
 * @param {Actor|null} actor
 * @param {string} statusId
 */
export function statusCount(actor, statusId) {
  const effects = actor?.appliedEffects ?? actor?.effects;
  if (!effects) return 0;
  let total = 0;
  for (const effect of effects) {
    if (effect?.disabled || !effect?.statuses?.has?.(statusId)) continue;
    const value = Number(effect.statusCounter?.displayValue
      ?? foundry.utils.getProperty(effect, "flags.statuscounter.value") ?? 1);
    total += Number.isFinite(value) ? Math.max(Math.trunc(value), 0) : 1;
  }
  return total;
}

/** Listas do AC5e na configuração da rolagem, ou null sem o AC5e. */
function ac5eLists(config) {
  const data = config?.options?.[AC5E_ID];
  if (!data?.subject) return null;
  const sides = [data.subject, data.opponent].filter(Boolean);
  const all = (key) => sides.flatMap((side) => Array.from(side?.[key] ?? []));
  const withMidi = data.roller === "MidiQOL" || !!game.modules?.get?.("midi-qol")?.active;
  const forcedUp = all("forcedAdvantage").length > 0;
  const forcedDown = all("forcedDisadvantage").length > 0;
  return {
    boons: [
      ...entries(all("advantage"), sourceKey),
      ...(withMidi ? entries(all("midiAdvantage"), sourceKey) : entries(all("advantageNames"), fullKey))
    ],
    banes: [
      ...entries(all("disadvantage"), sourceKey),
      ...(withMidi ? entries(all("midiDisadvantage"), sourceKey) : entries(all("disadvantageNames"), fullKey))
    ],
    noBoons: all("noAdvantage").length > 0 || (forcedDown && !forcedUp),
    noBanes: all("noDisadvantage").length > 0 || (forcedUp && !forcedDown),
    forced: forcedUp === forcedDown ? 0 : forcedUp ? 1 : -1
  };
}

/**
 * Workflow do midi-qol de uma rolagem, ou null. O midi-qol 14 o põe na própria configuração do processo
 * (`process.workflow`, onde o AC5e também o lê); versões anteriores, em `midiOptions.workflow`.
 * @param {object|null} process
 */
export function workflowOf(process) {
  return process?.workflow ?? process?.midiOptions?.workflow ?? null;
}

/** Atribuições de um rastreador de vantagem do midi-qol, ou null sem rastreador. */
function trackerLists(tracker) {
  const attribution = tracker?.attribution;
  if (!attribution || typeof attribution !== "object") return null;
  const named = (type) => Object.entries(attribution[type] ?? {})
    .filter(([source]) => !MIDI_IGNORED.has(source))
    .map(([, label]) => [sourceKey(label), label]);
  const has = (type) => Object.keys(attribution[type] ?? {}).length > 0;
  return { boons: named("ADV"), banes: named("DIS"), noBoons: has("NOADV"), noBanes: has("NODIS"), forced: 0 };
}

/** Atribuições do rastreador de ataque do midi-qol, ou null fora de um ataque do midi-qol. */
function midiLists(process) {
  return trackerLists(workflowOf(process)?.attackRollModifierTracker);
}

/** Fontes que outro módulo nomeou na rolagem (`options.noiteFontes`), como entradas `[chave, rótulo]`. */
function namedLists(config) {
  const extra = config?.options?.[EXTRA_SOURCES];
  const labels = (value) => (Array.isArray(value) ? value : []).map((label) => String(label ?? "").trim()).filter(Boolean);
  return {
    boons: entries(labels(extra?.vantagens), sourceKey),
    banes: entries(labels(extra?.desvantagens), sourceKey)
  };
}

/** Lados ligados no modo da configuração, para a fonte sem nome. */
function configModes(process, config) {
  const advantage = !!(config?.options?.advantage || process?.advantage);
  const disadvantage = !!(config?.options?.disadvantage || process?.disadvantage);
  const data = config?.options?.[AC5E_ID];
  if (!data?.subject) return { advantage, disadvantage };
  if ("hasTransitAdvantage" in data || "hasTransitDisadvantage" in data) {
    return { advantage: data.hasTransitAdvantage === true, disadvantage: data.hasTransitDisadvantage === true };
  }
  // AC5e sem os campos de trânsito: os dois verdadeiros juntos são o modo normal que ele força.
  return advantage && disadvantage ? { advantage: false, disadvantage: false } : { advantage, disadvantage };
}

function safely(fn) {
  try {
    return fn();
  } catch (err) {
    console.warn(`${MODULE_ID} | could not read advantage sources`, err);
    return null;
  }
}

/**
 * @typedef {object} RollSources
 * @property {string[]} boons     Fontes de vantagem detectadas, uma por fonte.
 * @property {string[]} banes     Fontes de desvantagem detectadas.
 * @property {number} boonStatus  Contador da condição Vantagem do ator.
 * @property {number} baneStatus  Contador da condição Desvantagem do ator.
 */

/**
 * Fontes de vantagem e de desvantagem de uma rolagem.
 * @param {object} context
 * @param {object} [context.process]  Configuração do processo de rolagem do dnd5e.
 * @param {object} [context.config]   Configuração da rolagem (`{ parts, data, options }`).
 * @param {Actor|null} [context.actor]
 * @param {number} [context.key]      Tecla do dnd5e apertada: 1 vantagem, −1 desvantagem, 0 nenhuma.
 * @returns {RollSources}
 */
export function rollSources({ process = null, config = null, actor = null, key = 0 } = {}) {
  const lists = safely(() => ac5eLists(config)) ?? safely(() => midiLists(process));
  const named = safely(() => namedLists(config)) ?? { boons: [], banes: [] };
  const withoutKey = (list, side) => (Math.sign(key) === side ? list.filter(([k]) => k !== OPTIONS_SOURCE) : list);
  let boons = distinct([...withoutKey(lists?.boons ?? [], 1), ...named.boons]);
  let banes = distinct([...withoutKey(lists?.banes ?? [], -1), ...named.banes]);
  const unnamed = game.i18n.localize("NOITE_KARMIC.Boons.Unnamed");
  const { advantage, disadvantage } = safely(() => configModes(process, config)) ?? { advantage: false, disadvantage: false };
  if (!boons.length && (advantage || lists?.forced > 0)) boons = [unnamed];
  if (!banes.length && (disadvantage || lists?.forced < 0)) banes = [unnamed];
  if (lists?.noBoons) boons = [];
  if (lists?.noBanes) banes = [];
  return {
    boons,
    banes,
    boonStatus: statusCount(actor, BOON_STATUSES.boon.id),
    baneStatus: statusCount(actor, BOON_STATUSES.bane.id)
  };
}

/**
 * Fontes de um ataque do midi-qol antes da rolagem (passe `preAttackRollConfig`, quando o AC5e ainda não montou
 * as listas dele): as do rastreador de vantagem do ataque e as condições Vantagem e Desvantagem de quem ataca.
 * Fontes que só o AC5e acrescenta depois e a tecla de vantagem não entram.
 * @param {object|null} workflow  Workflow do midi-qol.
 * @returns {RollSources}
 */
export function attackSources(workflow) {
  const lists = safely(() => trackerLists(workflow?.attackRollModifierTracker));
  const actor = workflow?.actor ?? null;
  return {
    boons: lists?.noBoons ? [] : distinct(lists?.boons ?? []),
    banes: lists?.noBanes ? [] : distinct(lists?.banes ?? []),
    boonStatus: statusCount(actor, BOON_STATUSES.boon.id),
    baneStatus: statusCount(actor, BOON_STATUSES.bane.id)
  };
}
