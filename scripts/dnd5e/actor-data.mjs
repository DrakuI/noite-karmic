/**
 * Ator por trás de uma rolagem e filtro de quais atores usam o Noite Karmic.
 */

import { IGNORE_FLAG, MODULE_ID } from "../constants.mjs";
import { getActorScope } from "../settings.mjs";

/**
 * Ator por trás do sujeito de uma rolagem do dnd5e: o próprio ator, ou o ator da atividade.
 * @param {object} subject  `process.subject` de uma rolagem.
 * @returns {Actor|null}
 */
export function actorFromSubject(subject) {
  if (!subject) return null;
  if (subject.documentName === "Actor") return subject;
  return subject.actor ?? subject.item?.actor ?? null;
}

/**
 * O ator usa o Noite Karmic? Respeita a flag de exclusão no ator e o escopo configurado.
 * @param {Actor|null} actor
 */
export function actorAllowed(actor) {
  if (!actor) return true;
  if (foundry.utils.getProperty(actor, `flags.${MODULE_ID}.${IGNORE_FLAG}`)) return false;
  switch (getActorScope()) {
    case "players": return !!actor.hasPlayerOwner;
    case "npcs": return !actor.hasPlayerOwner;
    default: return true;
  }
}
