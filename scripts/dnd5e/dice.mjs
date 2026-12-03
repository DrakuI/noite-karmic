/**
 * Patches do dado do dnd5e (via libWrapper).
 *
 *  - `D20Roll#configureModifiers`: copia a preparação da rolagem (parâmetros e quais dados valem) para as
 *    opções do D20Die, que são serializadas com o termo. Assim um dado reconstruído de uma mensagem continua
 *    moldado (rerolagens que adicionam resultados ao mesmo termo). Nas rolagens com vantagens em d6 (as do
 *    primeiro dado e, com `boonsEverywhere`, todas as outras), a vantagem do d20 vira dados de vantagem (d6,
 *    vale o maior; ver boons.mjs); a contagem adiada da iniciativa do combate é feita aqui.
 *  - `D20Die#mapRandomFace`: o Foundry entrega a todo dado digital um número uniforme por face; com o
 *    primeiro dado ligado, ele vira uma face da distribuição do primeiro dado no nível gravado na preparação
 *    (engine/level.mjs, com as variáveis do primeiro dado). Preparações de versões anteriores, com a maestria da proficiência (`mst`), usam o
 *    primeiro nível da faixa daquela proficiência. Rerolagem (Sorte Halfling), mínimo e máximo continuam com o
 *    próprio dnd5e. Dados físicos (preenchimento manual) não passam aqui.
 *  - `D20Roll#evaluate`: depois da avaliação, sorteia o dado escondido (só o atributo) quando ele vale e
 *    grava o resultado nas opções do D20Die da própria rolagem (uma clonagem tem termos novos, então não
 *    herda). Sem dado escondido, o resultado gravado é neutro. Cada avaliação ganha um id próprio (`uid`),
 *    que segue a rolagem em cópias e mensagens; os sons usam o id para não tocar duas vezes a mesma rolagem.
 */

import { MODULE_ID } from "../constants.mjs";
import { cachedFirstDie, faceFromUniform, legacyIndex, secondDieChances, secondDieFromUniform } from "../engine/index.mjs";
import { getHiddenDieConstants, getFirstDie } from "../settings.mjs";
import { applyBoons, countDeferredBoons, usesBoons } from "./boons.mjs";

/** Preparação que molda o dado: das opções do termo, ou da rolagem raiz durante a avaliação. */
export function dieInfo(die) {
  const own = die?.options?.[MODULE_ID];
  if (own?.params) return own;
  const root = die?._root?.options?.[MODULE_ID];
  return root?.params ? root : null;
}

/** Parâmetros que moldam o dado, ou null. */
export const dieParams = (die) => dieInfo(die)?.params ?? null;

/** Nível do primeiro dado nos parâmetros gravados (índice; ou maestria de versões anteriores). */
export function paramsIndex(params) {
  const indice = Number(params?.indice);
  if (Number.isFinite(indice)) return indice;
  return legacyIndex(params?.mst);
}

function rollHiddenDie(roll) {
  const info = roll.options?.[MODULE_ID];
  const die = roll.d20;
  if (!info?.params || !die || !roll._evaluated) return;
  const base = {
    ...(die.options[MODULE_ID] ?? {}),
    params: info.params,
    first: info.first !== false,
    hidden: info.hidden !== false,
    uid: foundry.utils.randomID()
  };
  if (!base.hidden) {
    die.options[MODULE_ID] = { ...base, yy: 0, chances: null };
    return;
  }
  const chances = secondDieChances(info.params, getHiddenDieConstants());
  const yy = secondDieFromUniform(chances, CONFIG.Dice.randomUniform());
  die.options[MODULE_ID] = { ...base, yy, chances: { yang: chances.yang, yin: chances.yin } };
}

/** Registra os patches. Chamado no `init`, depois de o dnd5e definir `CONFIG.Dice`. */
export function registerDicePatches() {
  libWrapper.register(MODULE_ID, "CONFIG.Dice.D20Roll.prototype.configureModifiers", function (wrapped, ...args) {
    const result = wrapped(...args);
    const info = this.options?.[MODULE_ID];
    // Sem d20 na frente (dado trocado na fórmula), o dnd5e não configura nada e o módulo também não.
    const die = info && (this.validD20Roll !== false) ? this.d20 : null;
    if (!die) return result;
    if (info.params) {
      die.options[MODULE_ID] = {
        ...(die.options[MODULE_ID] ?? {}),
        params: info.params,
        first: info.first !== false,
        hidden: info.hidden !== false
      };
    }
    if (usesBoons(info)) {
      countDeferredBoons(info, this.options);
      applyBoons(this, info);
    }
    return result;
  }, "WRAPPER");

  libWrapper.register(MODULE_ID, "CONFIG.Dice.D20Die.prototype.mapRandomFace", function (wrapped, randomUniform) {
    const info = this.faces === 20 ? dieInfo(this) : null;
    if (!info || info.first === false) return wrapped(randomUniform);
    const { cdf } = cachedFirstDie(paramsIndex(info.params), getFirstDie());
    return faceFromUniform(cdf, randomUniform);
  }, "MIXED");

  libWrapper.register(MODULE_ID, "CONFIG.Dice.D20Roll.prototype.evaluate", async function (wrapped, options = {}) {
    const roll = await wrapped(options);
    if (!options.minimize && !options.maximize) rollHiddenDie(this);
    return roll;
  }, "WRAPPER");
}
