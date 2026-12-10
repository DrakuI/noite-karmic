/**
 * Ponto único de acesso ao motor dos dois dados. Funções puras, mais um cache das distribuições.
 */

import { MAX_INDEX, firstDieDistribution, faceFromUniform, meanBounds, rowAt } from "./first-die.mjs";
import { PROFICIENCY_KINDS, diceLevel, levelIndex, proficiencyBonus, proficiencyKind } from "./level.mjs";
import { secondDieChances, secondDieFromUniform } from "./second-die.mjs";
import { outcomeLevel, ladderKey, levelDistribution } from "./outcome.mjs";
import { BOON_FACES, netBoons, boonDistribution, boonMean, keptDistribution, summarize, chanceAtLeast } from "./distribution.mjs";

export {
  firstDieDistribution, faceFromUniform, meanBounds, rowAt,
  PROFICIENCY_KINDS, MAX_INDEX, diceLevel, levelIndex, proficiencyBonus, proficiencyKind,
  secondDieChances, secondDieFromUniform,
  outcomeLevel, ladderKey, levelDistribution,
  BOON_FACES, netBoons, boonDistribution, boonMean, keptDistribution, summarize, chanceAtLeast
};

const CACHE_LIMIT = 128;
const cache = new Map();

/**
 * Distribuição do primeiro dado com cache. A chave inclui o nível e as variáveis, então mudar as variáveis nas
 * configurações gera uma distribuição nova sem precisar limpar nada.
 * @param {number} indice             Nível que entra no dado (engine/level.mjs).
 * @param {Record<string, number>} P  Variáveis do primeiro dado.
 */
export function cachedFirstDie(indice, P) {
  const key = JSON.stringify([Number(indice) || 0, P]);
  let entry = cache.get(key);
  if (entry) {
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }
  entry = firstDieDistribution(indice, P);
  cache.set(key, entry);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return entry;
}
