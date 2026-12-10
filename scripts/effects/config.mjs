/**
 * Configuração dos efeitos dos resultados (Efeito Maior, Efeito Menor e os dois contra): um som e uma macro
 * por efeito. O módulo guarda os do mundo nas configurações; o ator pode ter os próprios em
 * `flags.noite-karmic.efeitos`, e o que estiver preenchido no ator vale no lugar do módulo, campo a campo.
 *
 * A macro é guardada pelo UUID (`Macro.<id>`, ou de compêndio); ao salvar, um id ou o nome de uma macro do
 * mundo viram o UUID dela.
 */

import { ACTOR_EFFECTS_FLAG, EFFECT_ORDER, MODULE_ID } from "../constants.mjs";
import { getEffectMacro, getEffectSound } from "../settings.mjs";

const text = (value) => String(value ?? "").trim();

/** Efeitos próprios do ator, por nível: `{ "3": { som, macro }, ... }` (só os níveis com algo preenchido). */
export function actorEffects(actor) {
  let flag = null;
  try {
    flag = actor?.getFlag?.(MODULE_ID, ACTOR_EFFECTS_FLAG) ?? null;
  } catch (err) {
    flag = null;
  }
  const out = {};
  if (!flag || typeof flag !== "object") return out;
  for (const level of EFFECT_ORDER) {
    const som = text(flag[level]?.som);
    const macro = text(flag[level]?.macro);
    if (som || macro) out[level] = { som, macro };
  }
  return out;
}

/**
 * Som e macro de um efeito para um ator: os do ator, campo a campo, senão os do módulo.
 * @param {number|string} level  3, 2, −2 ou −3.
 * @param {Actor|null} [actor]
 * @returns {{ sound: string, macro: string, ownSound: boolean, ownMacro: boolean }}
 */
export function effectSetup(level, actor = null) {
  const own = actorEffects(actor)[String(level)] ?? {};
  return {
    sound: own.som || getEffectSound(level),
    macro: own.macro || getEffectMacro(level),
    ownSound: !!own.som,
    ownMacro: !!own.macro
  };
}

/** Classe dos documentos de macro. */
const macroClass = () => CONFIG.Macro?.documentClass ?? globalThis.Macro;

const isMacro = (doc) => {
  const cls = macroClass();
  return !!doc && (cls ? doc instanceof cls : doc.documentName === "Macro");
};

/**
 * Macro do mundo de uma referência, sem esperar: UUID, id ou nome. Macros de compêndio só pelo UUID, com
 * `loadMacro`.
 * @param {string} ref
 * @returns {Macro|null}
 */
export function macroFromRef(ref) {
  const value = text(ref);
  if (!value) return null;
  if (value.includes(".")) {
    try {
      const doc = fromUuidSync(value);
      return isMacro(doc) ? doc : null;
    } catch (err) {
      return null;
    }
  }
  return game.macros?.get(value) ?? game.macros?.getName(value) ?? null;
}

/**
 * Macro de uma referência, carregando do compêndio se for preciso.
 * @param {string} ref
 * @returns {Promise<Macro|null>}
 */
export async function loadMacro(ref) {
  const found = macroFromRef(ref);
  if (found) return found;
  const value = text(ref);
  if (!value.includes(".")) return null;
  try {
    const doc = await fromUuid(value);
    return isMacro(doc) ? doc : null;
  } catch (err) {
    return null;
  }
}

/** Referência como é guardada: o UUID da macro do mundo encontrada, senão o texto como veio. */
export function normalizeMacroRef(ref) {
  const value = text(ref);
  if (!value) return "";
  return macroFromRef(value)?.uuid ?? value;
}

/** Nome para mostrar de uma referência de macro: o da macro, ou null se não achar. */
export function macroName(ref) {
  const value = text(ref);
  if (!value) return null;
  const macro = macroFromRef(value);
  if (macro) return macro.name;
  if (value.startsWith("Compendium.")) {
    try {
      return fromUuidSync(value)?.name ?? null;
    } catch (err) {
      return null;
    }
  }
  return null;
}

/** Ator de uma rolagem moldada (pelo UUID gravado na preparação), ou null. */
export function actorFromInfo(info) {
  const uuid = text(info?.actorUuid);
  if (!uuid) return null;
  try {
    const doc = fromUuidSync(uuid);
    return doc?.documentName === "Actor" ? doc : null;
  } catch (err) {
    return null;
  }
}

/** Token do ator na cena (o do próprio ator sintético, ou o primeiro ativo), ou null. */
export function tokenOfActor(actor) {
  if (!actor) return null;
  const own = actor.token?.object ?? null;
  if (own) return own;
  try {
    return actor.getActiveTokens?.(true, false)?.[0] ?? null;
  } catch (err) {
    return null;
  }
}
