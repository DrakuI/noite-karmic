/**
 * Preparação das rolagens d20 do dnd5e conforme o modo de dado do tipo da rolagem: tira o modificador de
 * atributo (@mod) e a proficiência (@prof) da fórmula quando o primeiro dado é moldado, e grava, nas opções
 * da rolagem, os parâmetros, quais dos dois dados do Noite valem e se a vantagem e a desvantagem viram d6.
 * O primeiro dado segue o nível de quem rola (o ND, num NPC) e o tipo de proficiência da rolagem, que sai da
 * proficiência que o D&D somaria (@prof) dividida pelo bônus de proficiência (engine/level.mjs).
 *
 * Pontos de entrada:
 *  - `dnd5e.postBuildRollConfig`, que roda depois do `buildConfig` de cada rolagem, tanto no caminho rápido
 *    quanto em cada reconstrução do diálogo, e depois dos ganchos específicos do tipo (onde o midi-qol
 *    rotula as partes do ataque, por exemplo "@mod[Força]");
 *  - `dnd5e.preConfigureInitiative`, para a iniciativa rolada pelo combate, que não passa por `build`.
 * A preparação é idempotente: uma configuração já marcada não é tocada de novo. O mesmo gancho conta as
 * vantagens e desvantagens (boons.mjs): as do seletor da janela, se o formulário as traz, senão as detectadas.
 * Na iniciativa do combate a contagem fica para a hora em que a rolagem é montada, porque o gancho deste
 * módulo roda antes dos ganchos dos módulos que listam as fontes (o Automated Conditions 5e registra os dele
 * depois do `ready`).
 *
 * Os dados do Noite só entram com atributo ou proficiência na fórmula e fora do teste contra a morte. A
 * vantagem e a desvantagem em d6 valem também nas rolagens sem eles (tipo no d20 do D&D, só o dado escondido,
 * ataque com bônus fixo, teste contra a morte) enquanto a configuração `boonsEverywhere` estiver ligada; a
 * preparação dessas rolagens leva só o tipo, o modo e `boons`.
 *
 * `D20Roll.applyKeybindings` (libWrapper): com a tecla de vantagem ou de desvantagem do dnd5e numa rolagem
 * com vantagens em d6, a janela abre mesmo assim, com uma vantagem ou desvantagem a mais (a da tecla) para
 * escolher quantas; com a tecla de rolagem normal junto (Shift), rola direto com essa uma a mais.
 */

import { DEATH_TYPE, MODULE_ID } from "../constants.mjs";
import { diceLevel, levelIndex, proficiencyBonus, proficiencyKind, scoreToAtr } from "../engine/index.mjs";
import { boonsEverywhere, getFirstDie, getMapping, getRollMode, isEnabled } from "../settings.mjs";
import { actorAllowed, actorFromSubject } from "./actor-data.mjs";
import { assignBoons, deferBoons } from "./boons.mjs";

const MOD_PART = /^@mod(?:\[[^\]]*\])?$/;
const PROF_PART = /^@prof(?:\[[^\]]*\])?$/;

/**
 * Tipo da rolagem a partir dos nomes de gancho do dnd5e; null para rolagens que não são um teste de d20
 * (dano, dado de vida).
 * @param {string[]} hookNames
 * @returns {"check"|"attack"|"concentration"|"death"|"initiative"|"save"|"skill"|"tool"|null}
 */
export function classifyRoll(hookNames) {
  const names = new Set((hookNames ?? []).map((n) => String(n).toLowerCase()));
  if (names.has("deathsave")) return DEATH_TYPE;
  if (names.has("initiative") || names.has("initiativedialog")) return "initiative";
  if (names.has("concentration")) return "concentration";
  if (names.has("attack")) return "attack";
  if (names.has("savingthrow")) return "save";
  if (names.has("skill")) return "skill";
  if (names.has("tool")) return "tool";
  if (names.has("abilitycheck")) return "check";
  return null;
}

/**
 * Valor numérico de uma parte da rolagem: número, texto numérico, fórmula determinística ou, para a
 * variante de dados de proficiência, a média dos dados.
 */
export function numericValue(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value && typeof value === "object" && Number.isFinite(Number(value.flat))) return Number(value.flat);
  const text = String(value ?? "").trim();
  if (!text) return 0;
  if (Number.isNumeric(text)) return Number(text);
  try {
    const low = new Roll(text).evaluateSync({ minimize: true }).total;
    const high = new Roll(text).evaluateSync({ maximize: true }).total;
    return Number.isFinite(low + high) ? (low + high) / 2 : 0;
  } catch (err) {
    return 0;
  }
}

/**
 * Valor do atributo usado na rolagem: dos dados da rolagem, do ator, ou reconstruído do modificador.
 * @returns {number|null}
 */
export function abilityScore(data, abilityId, actor) {
  if (abilityId) {
    const fromData = Number(foundry.utils.getProperty(data ?? {}, `abilities.${abilityId}.value`));
    if (Number.isFinite(fromData)) return fromData;
    const fromActor = Number(actor?.system?.abilities?.[abilityId]?.value);
    if (Number.isFinite(fromActor)) return fromActor;
  }
  const mod = Number(data?.mod);
  return Number.isFinite(mod) ? 10 + 2 * mod : null;
}

const usesOtherDie = (die) => !!die && String(die).replace(/\s/g, "").toLowerCase() !== "1d20";

/**
 * Nível e tipo de proficiência de quem rola e o nível que entra no primeiro dado. Personagem usa o nível total;
 * NPC, o ND (abaixo de 1 vale 1, acima de 20 vale 20); ator sem nível nem ND, o primeiro nível da faixa do bônus
 * de proficiência dele (+2 → 1, +3 → 5…).
 * @param {Actor|null} actor
 * @param {number} prof  Proficiência que a rolagem somaria no D&D (@prof), já com especialização ou metade.
 * @param {Record<string, number>} [rules]  Variáveis do primeiro dado (NIVEL_EXTRA, FRACAO_METADE,
 *   PROF_ESPECIALISTA); sem elas, os padrões.
 * @returns {{ indice: number, nivel: number, bruto: number, tipo: string, pb: number, nd: boolean,
 *   extra: number, fracao: number, vezesProf: number }}
 */
export function levelInfo(actor, prof, rules = {}) {
  const system = actor?.system ?? {};
  const nd = actor?.type === "npc";
  const pbActor = Number(system.attributes?.prof);
  let bruto = Number(nd ? system.details?.cr : system.details?.level);
  if (!Number.isFinite(bruto) || (!nd && bruto <= 0)) {
    const base = Number.isFinite(pbActor) && pbActor > 0 ? pbActor : Number(prof) || 0;
    bruto = base > 0 ? Math.max(4 * base - 7, 1) : 1;
  }
  const pb = Number.isFinite(pbActor) && pbActor > 0 ? pbActor : proficiencyBonus(bruto);
  const tipo = proficiencyKind(prof, pb);
  const extra = Number(rules.NIVEL_EXTRA) || 0;
  const fracao = Number.isFinite(Number(rules.FRACAO_METADE)) ? Number(rules.FRACAO_METADE) : 0.5;
  const vezesProf = Number.isFinite(Number(rules.PROF_ESPECIALISTA)) ? Number(rules.PROF_ESPECIALISTA) : 1;
  return {
    indice: levelIndex({ level: bruto, pb, kind: tipo, rules }),
    nivel: diceLevel(bruto), bruto, tipo, pb, nd, extra, fracao, vezesProf
  };
}

/**
 * Prepara uma configuração de rolagem (`{ parts, data, options }`) para o Noite Karmic.
 * @param {object} config
 * @param {{ type: string|null, actor?: Actor|null }} context
 * @returns {object|null}  Informações gravadas em `config.options[MODULE_ID]`, ou null se a rolagem fica como está.
 */
export function prepareRollConfig(config, { type, actor = null } = {}) {
  if (!config || !type || !isEnabled()) return null;
  config.options ??= {};
  if (config.options[MODULE_ID]) return config.options[MODULE_ID];
  const mode = getRollMode(type);
  const everywhere = boonsEverywhere();
  if (mode === "off" && !everywhere) return null;
  // Iniciativa com valor fixo (configuração do dnd5e) não rola d20.
  if (config.options.fixed !== undefined && config.options.fixed !== null) return null;
  if (usesOtherDie(config.options.customDie)) return null;
  if (!actorAllowed(actor)) return null;

  const parts = Array.isArray(config.parts) ? config.parts : [];
  const isMod = (p) => MOD_PART.test(String(p).trim());
  const isProf = (p) => PROF_PART.test(String(p).trim());
  const hasMod = parts.some(isMod);
  const hasProf = parts.some(isProf);
  const actorUuid = typeof actor?.uuid === "string" ? actor.uuid : null;

  // Tipo no d20 do D&D, ou sem atributo nem proficiência na fórmula (ataque com bônus fixo, por exemplo):
  // nada a moldar. Fica só a vantagem e a desvantagem em d6.
  if (mode === "off" || (!hasMod && !hasProf)) {
    if (!everywhere) return null;
    const info = { type, mode, first: false, hidden: false, boons: true, actorUuid };
    config.options[MODULE_ID] = info;
    return info;
  }

  const data = config.data ?? {};
  const mapping = getMapping();
  const abilityId = data.roll?.ability ?? config.options.ability ?? data.abilityId ?? null;
  const score = hasMod || abilityId ? abilityScore(data, abilityId, actor) : null;
  const atr = Number.isFinite(score) ? scoreToAtr(score, mapping) : mapping.ATR_REF;
  const prof = hasProf ? numericValue(data.prof) : 0;
  const first = mode === "noite" || mode === "primeiro";
  const hidden = mode === "noite" || mode === "escondido";
  const nivel = first ? levelInfo(actor, prof, getFirstDie()) : null;

  const info = {
    type,
    mode,
    first,
    hidden,
    boons: first || everywhere,
    ability: abilityId,
    score: Number.isFinite(score) ? score : null,
    removed: first ? { mod: hasMod ? numericValue(data.mod) : null, prof: hasProf ? prof : null } : { mod: null, prof: null },
    params: { atr, indice: nivel?.indice ?? 0 },
    nivel,
    actorUuid
  };
  if (first) config.parts = parts.filter((p) => !isMod(p) && !isProf(p));
  config.options[MODULE_ID] = info;
  return info;
}

/** O tipo de rolagem usa o primeiro dado do Noite? */
export function shapesFirstDie(type) {
  if (!type || !isEnabled()) return false;
  const mode = getRollMode(type);
  return mode === "noite" || mode === "primeiro";
}

/** As vantagens e desvantagens do tipo de rolagem viram d6? */
export function usesBoonDice(type) {
  if (!type || !isEnabled()) return false;
  return boonsEverywhere() || shapesFirstDie(type);
}

/**
 * Tecla de vantagem ou de desvantagem do dnd5e numa rolagem com vantagens em d6: grava o lado em
 * `config["noite-karmic"].tecla` e, sem a tecla de rolagem normal junto, abre a janela para escolher quantas.
 * @param {object} config  Configuração do processo de rolagem.
 * @param {object} dialog  Configuração da janela.
 */
export function markBoonKey(config, dialog) {
  if (!config || !usesBoonDice(classifyRoll(config.hookNames))) return;
  if (!actorAllowed(actorFromSubject(config.subject))) return;
  const pressed = (action) => !!game.system.utils?.areKeysPressed?.(config.event, action);
  const advantage = pressed("skipDialogAdvantage");
  const disadvantage = pressed("skipDialogDisadvantage");
  if (advantage === disadvantage) return;
  config[MODULE_ID] = { ...(config[MODULE_ID] ?? {}), tecla: advantage ? 1 : -1 };
  if (dialog && !pressed("skipDialogNormal")) dialog.configure = true;
}

/** Ganchos de preparação. Chamado no `init`. */
export function registerRollConfigHooks() {
  Hooks.on("dnd5e.postBuildRollConfig", (process, config, index, { formData } = {}) => {
    const actor = actorFromSubject(process?.subject);
    const info = prepareRollConfig(config, { type: classifyRoll(process?.hookNames), actor });
    assignBoons(info, { process, config, actor, formData });
  });
  Hooks.on("dnd5e.preConfigureInitiative", (actor, config) => {
    const info = prepareRollConfig(config, { type: "initiative", actor });
    deferBoons(info, actor);
  });
  libWrapper.register(MODULE_ID, "CONFIG.Dice.D20Roll.applyKeybindings", function (wrapped, config, dialog, message) {
    try {
      markBoonKey(config, dialog);
    } catch (err) {
      console.error(`${MODULE_ID} | advantage key`, err);
    }
    return wrapped(config, dialog, message);
  }, "WRAPPER");
}
