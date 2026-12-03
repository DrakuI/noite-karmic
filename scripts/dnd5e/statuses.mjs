/**
 * Condições genéricas Vantagem e Desvantagem no HUD do token. O contador da condição (Status Icon Counters)
 * diz quantas vantagens ou desvantagens ela dá em cada rolagem com o primeiro dado do Noite (ver sources.mjs).
 *
 * Entram em `CONFIG.DND5E.statusEffects` no `init`; o dnd5e monta `CONFIG.statusEffects` a partir dela no
 * `i18nInit`, com o `_id` fixo e a ordem que ele dá às próprias condições. Se já existe uma condição com o
 * mesmo id (criada no Custom D&D 5e, por exemplo), ela fica como está e conta do mesmo jeito.
 */

import { BOON_STATUSES } from "../constants.mjs";
import { useBoonStatuses } from "../settings.mjs";

/** Acrescenta as duas condições que ainda não existem. Chamado no `init`, depois das configurações. */
export function registerBoonStatuses() {
  if (!useBoonStatuses()) return;
  const table = CONFIG.DND5E?.statusEffects;
  if (!table) return;
  for (const [side, data] of Object.entries(BOON_STATUSES)) {
    if (data.id in table || CONFIG.DND5E.conditionTypes?.[data.id]) continue;
    table[data.id] = { name: `NOITE_KARMIC.Status.${side}`, img: data.img };
  }
}
