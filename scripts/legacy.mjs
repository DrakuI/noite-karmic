/**
 * Migração do id anterior do módulo, `noite-sorte` (Noite — Sorte), para o atual.
 *
 *  - Configurações de cliente: o valor guardado sob o id anterior é copiado no `init`, antes da primeira leitura,
 *    quando o id atual ainda não tem valor.
 *  - Configurações do mundo: o GM ativo copia no `ready` as que o id anterior gravou e o atual ainda não.
 *  - Mensagens do chat: as opções que as rolagens gravaram sob o id anterior ganham a mesma entrada sob o atual,
 *    só em memória, no `setup` (antes de o chat desenhar). Nada é regravado: atualizar as rolagens de uma
 *    mensagem dispara de novo a animação do Dice So Nice e os efeitos dos resultados.
 */

import { MODULE_ID } from "./constants.mjs";

export const LEGACY_ID = "noite-sorte";

/** Profundidade máxima ao percorrer termos aninhados de uma rolagem. */
const MAX_DEPTH = 8;

/** Configurações do módulo registradas num escopo. */
const settingsIn = (scope) => [...game.settings.settings.values()]
  .filter((setting) => setting.namespace === MODULE_ID && setting.scope === scope);

/** Copia as configurações de cliente do id anterior. Chamado no `init`, depois do registro. */
export function migrateClientSettings() {
  const storage = game.settings.storage.get("client");
  if (!storage) return;
  for (const { key } of settingsIn("client")) {
    const old = storage.getItem(`${LEGACY_ID}.${key}`);
    if (old !== null && storage.getItem(`${MODULE_ID}.${key}`) === null) storage.setItem(`${MODULE_ID}.${key}`, old);
  }
}

/** Copia as configurações do mundo do id anterior. Chamado no `ready`; só o GM ativo grava. */
export async function migrateWorldSettings() {
  if (!game.users.activeGM?.isSelf) return;
  const storage = game.settings.storage.get("world");
  if (!storage) return;
  const stored = (key) => storage.find((setting) => setting.key === key && !setting.user);
  for (const { key } of settingsIn("world")) {
    if (stored(`${MODULE_ID}.${key}`)) continue;
    const old = stored(`${LEGACY_ID}.${key}`);
    if (!old) continue;
    try {
      await game.settings.set(MODULE_ID, key, JSON.parse(old._source.value));
    } catch (err) {
      console.warn(`${MODULE_ID} | could not migrate setting ${LEGACY_ID}.${key}`, err);
    }
  }
}

/**
 * Dá às opções gravadas sob o id anterior a mesma entrada sob o atual: na rolagem, nos termos e nas rolagens
 * dentro deles (PoolTerm, ParentheticalTerm).
 * @param {object} node  Rolagem ou termo.
 * @param {number} [depth=0]
 */
export function aliasLegacyRoll(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > MAX_DEPTH) return;
  const options = node.options;
  if (options && typeof options === "object" && Object.hasOwn(options, LEGACY_ID) && !Object.hasOwn(options, MODULE_ID)) {
    options[MODULE_ID] = options[LEGACY_ID];
  }
  for (const term of Array.isArray(node.terms) ? node.terms : []) aliasLegacyRoll(term, depth + 1);
  for (const inner of Array.isArray(node.rolls) ? node.rolls : []) aliasLegacyRoll(inner, depth + 1);
  if (node.roll) aliasLegacyRoll(node.roll, depth + 1);
}

/** Rolagens das mensagens já carregadas. Chamado no `setup`. */
export function aliasLegacyMessages() {
  for (const message of game.messages ?? []) {
    for (const roll of message.rolls ?? []) aliasLegacyRoll(roll);
  }
}
