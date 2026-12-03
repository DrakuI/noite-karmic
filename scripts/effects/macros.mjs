/**
 * Macro de efeito: roda uma vez por efeito, no cliente de quem fez a rolagem, quando o dado para.
 *
 * Quem roda: quem fez a rolagem, se pode executar a macro (permissão Limitado nela e, se for de script, a
 * permissão de usar macros de script). A macro do módulo (configurações do mundo, que só o GM muda) que quem
 * rola não pode executar vai para o GM ativo, a pedido pelo socket do módulo. O pedido leva só o efeito e o
 * ator: o GM resolve a macro pelas próprias configurações, ignora o pedido se o ator tiver macro própria para
 * o efeito e só roda macros que nenhum usuário sem papel de GM pode editar. A macro própria de um ator (flags
 * que o dono do ator muda) nunca vai para o GM: só roda para quem pode executá-la. Assim ninguém faz o GM
 * rodar, pelo socket ou pelas flags de um ator, uma macro que o GM não escolheu.
 *
 * Nenhum cliente roda sozinho, numa rolagem, uma macro que outro jogador pode editar: o GM que rola por um
 * personagem rodaria no navegador dele o código que o jogador pusesse na macro do ator. Pelo botão de teste
 * do menu a macro roda assim mesmo, porque ali quem clica escolheu rodá-la.
 *
 * Escopo da macro de script: `actor`, `token` (o token do ator na cena), `speaker` e `noiteKarmic`
 * (`level`, `name`, `messageId`, `test`).
 */

import { EFFECT_SOUNDS, MODULE_ID } from "../constants.mjs";
import { getEffectMacro } from "../settings.mjs";
import { effectSetup, loadMacro, tokenOfActor } from "./config.mjs";

export const SOCKET = `module.${MODULE_ID}`;

/** O usuário pode executar a macro? */
export function canRunMacro(macro, user = game.user) {
  if (!macro || !user) return false;
  const allowed = typeof macro.canUserExecute === "function"
    ? macro.canUserExecute(user)
    : macro.testUserPermission?.(user, "LIMITED");
  if (!allowed) return false;
  return macro.type !== "script" || user.isGM || user.can?.("MACRO_SCRIPT") !== false;
}

/**
 * Só GMs e, se dado, `user` podem editar a macro (permissão Proprietário): rodá-la no cliente de `user` não
 * roda código de outro jogador.
 * @param {Macro} macro
 * @param {User|null} [user]
 */
export function editableOnlyBy(macro, user = null) {
  if (!macro || typeof macro.testUserPermission !== "function") return false;
  for (const other of game.users ?? []) {
    if (other?.isGM || (user && other?.id === user.id)) continue;
    try {
      if (macro.testUserPermission(other, "OWNER")) return false;
    } catch (err) {
      return false;
    }
  }
  return true;
}

/** Nenhum usuário sem papel de GM pode editar a macro: o código que o GM roda a pedido é de um GM. */
export const gmTrusted = (macro) => editableOnlyBy(macro);

/** Escopo passado à macro. */
export function macroScope(level, { actor = null, token = null, messageId = null, test = false } = {}) {
  const placeable = token ?? tokenOfActor(actor);
  let speaker = null;
  try {
    speaker = ChatMessage.getSpeaker({ actor, token: placeable?.document ?? placeable ?? undefined });
  } catch (err) {
    speaker = null;
  }
  return {
    actor,
    token: placeable,
    speaker,
    noiteKarmic: {
      level: Number(level),
      name: game.i18n.localize(`NOITE_KARMIC.Level.${level}`),
      messageId: messageId ?? null,
      test: !!test
    }
  };
}

async function execute(macro, scope) {
  try {
    return await macro.execute(scope);
  } catch (err) {
    console.error(`${MODULE_ID} | error in effect macro "${macro.name}"`, err);
    return null;
  }
}

/**
 * Roda a macro de um efeito para quem fez a rolagem.
 * @param {string} ref  Referência da macro (UUID, id ou nome).
 * @param {number} level
 * @param {object} [context]
 * @param {Actor|null} [context.actor]
 * @param {string|null} [context.messageId]
 * @param {boolean} [context.fromModule]  A macro é a do módulo, não a própria do ator: quem não pode
 *   executá-la (ou nem a vê) pede ao GM.
 */
export async function runEffectMacro(ref, level, { actor = null, messageId = null, fromModule = false } = {}) {
  const macro = await loadMacro(ref);
  if (macro && canRunMacro(macro)) {
    if (!editableOnlyBy(macro, game.user)) {
      console.warn(`${MODULE_ID} | effect macro "${macro.name}" can be edited by another player and does not run on this client`);
      return;
    }
    await execute(macro, macroScope(level, { actor, messageId }));
    return;
  }
  const gm = game.users?.activeGM;
  if (!fromModule || !gm || gm.id === game.user.id) {
    if (macro) console.warn(`${MODULE_ID} | no permission for effect macro "${macro.name}"`);
    else console.warn(`${MODULE_ID} | effect macro not found: ${ref}`);
    return;
  }
  try {
    game.socket?.emit(SOCKET, {
      type: "macro",
      gm: gm.id,
      level: Number(level),
      actor: typeof actor?.uuid === "string" ? actor.uuid : null,
      messageId: messageId ?? null
    });
  } catch (err) {
    console.warn(`${MODULE_ID} | macro request to the GM not sent`, err);
  }
}

/** Pedido da macro do módulo vindo de outro cliente; só o GM indicado atende. */
export async function onMacroRequest(data) {
  if (data?.type !== "macro" || data.gm !== game.user?.id || !game.user.isGM) return;
  const level = Number(data.level);
  if (!Object.hasOwn(EFFECT_SOUNDS, String(level))) return;
  let actor = null;
  try {
    const doc = typeof data.actor === "string" ? fromUuidSync(data.actor) : null;
    actor = doc?.documentName === "Actor" ? doc : null;
  } catch (err) {
    actor = null;
  }
  if (effectSetup(level, actor).ownMacro) return;
  const ref = getEffectMacro(level);
  if (!ref) return;
  const macro = await loadMacro(ref);
  if (!macro || !gmTrusted(macro)) return;
  const messageId = typeof data.messageId === "string" ? data.messageId : null;
  await execute(macro, macroScope(level, { actor, messageId }));
}
