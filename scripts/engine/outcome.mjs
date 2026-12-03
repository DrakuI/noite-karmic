/**
 * Combinação dos dois dados no resultado relativo da rolagem (regras 4 e 5 da Sorte).
 *
 * Nível, do pior ao melhor:
 *  −3 Efeito Maior contra  (1 no primeiro, yin no escondido)
 *  −2 Efeito Menor contra  (1 no primeiro, neutro ou yang no escondido)
 *  −1 Yin                  (primeiro dado entre os extremos)
 *   0 Neutro
 *  +1 Yang                 (primeiro dado entre os extremos)
 *  +2 Efeito Menor         (20 no primeiro, neutro ou yin no escondido)
 *  +3 Efeito Maior         (20 no primeiro, yang no escondido)
 * Com 20 no primeiro dado, tudo que não é yang vale neutro; com 1, tudo que não é yin vale neutro.
 * Funções puras: sem dependência do Foundry.
 */

/**
 * @param {-1|0|1} first   −1 para o 1 do primeiro dado, +1 para o 20, 0 entre os dois.
 * @param {-1|0|1} second  Resultado do dado escondido.
 * @returns {number}       Nível de −3 a 3.
 */
export function outcomeLevel(first, second) {
  if (first > 0) return second > 0 ? 3 : 2;
  if (first < 0) return second < 0 ? -3 : -2;
  return Math.sign(second);
}

/**
 * Escada da Sorte (Não e · Não · Não, mas · Talvez · Sim, mas · Sim · Sim e) para um teste com alvo
 * conhecido. Falha com resultado a favor é "Não, mas" (regra 2); sucesso com resultado contra é
 * "Sim, mas" (regra 3); sucesso a favor é "Sim e"; falha contra é "Não e".
 * @param {number} level     Nível de −3 a 3.
 * @param {boolean} success  O total alcançou o alvo.
 * @returns {"yesAnd"|"yes"|"yesBut"|"noBut"|"no"|"noAnd"}
 */
export function ladderKey(level, success) {
  if (success) return level > 0 ? "yesAnd" : level < 0 ? "yesBut" : "yes";
  return level > 0 ? "noBut" : level < 0 ? "noAnd" : "no";
}

/**
 * Probabilidade de cada nível, dada a distribuição da face mantida e as chances do dado escondido.
 * @param {ArrayLike<number>} pmf          Face mantida, índices 1..20.
 * @param {{ yang: number, yin: number }} chances
 * @param {{ critical?: number, fumble?: number }} [thresholds]
 * @returns {Record<string, number>}       Chaves "-3" a "3".
 */
export function levelDistribution(pmf, chances, { critical = 20, fumble = 1 } = {}) {
  let pHigh = 0;
  let pLow = 0;
  for (let face = 1; face <= 20; face++) {
    if (face >= critical) pHigh += pmf[face];
    else if (face <= fumble) pLow += pmf[face];
  }
  const pMid = Math.max(1 - pHigh - pLow, 0);
  const { yang, yin } = chances;
  const neutro = Math.max(1 - yang - yin, 0);
  return {
    "3": pHigh * yang,
    "2": pHigh * (1 - yang),
    "1": pMid * yang,
    "0": pMid * neutro,
    "-1": pMid * yin,
    "-2": pLow * (1 - yin),
    "-3": pLow * yin
  };
}
