/**
 * Dado escondido: três resultados, yin (−1), neutro (0) e yang (+1), como o 1, o 2–19 e o 20 de um d20
 * com as chances mudadas. Só o atributo mexe neste dado.
 *
 * O neutro é máximo no centro (valor 10 com os padrões), onde yin e yang dividem igualmente o resto. A cada
 * ponto longe do centro, para cima ou para baixo, o neutro cai um pouco; o que ele perde vai para o yang
 * acima do centro e para o yin abaixo, e o lado contrário também cai. As curvas são contínuas e estritamente
 * monótonas, sem piso nem teto: nenhuma chance chega a 0% ou a 100%.
 * Funções puras: sem dependência do Foundry.
 */

/** Distância ao centro, em atr, em que o neutro vale NEUTRO_LONGE (valor 30 ou −10 com a conversão padrão). */
const DIST_LONGE = 10;

/**
 * Chances do dado escondido, com d = atr − CENTRO:
 *  neutro         = NEUTRO_CENTRO · e^(−k·|d|), com k tal que o neutro vale NEUTRO_LONGE a DIST_LONGE do centro;
 *  lado que perde = (1 − NEUTRO_CENTRO) / 2 · e^(−QUEDA·|d|)  (yin acima do centro, yang abaixo);
 *  lado que ganha = 1 − neutro − lado que perde               (yang acima do centro, yin abaixo).
 * Com NEUTRO_LONGE igual ou acima de NEUTRO_CENTRO, o neutro não cai (k = 0).
 *
 * @param {{ atr: number }} params    Atributo na escala do sistema.
 * @param {Record<string, number>} K  Constantes do dado escondido.
 * @returns {{ yang: number, yin: number, neutro: number }}
 */
export function secondDieChances(params, K) {
  const atr = Number(params?.atr) || 0;
  const d = atr - K.CENTRO;
  if (!Number.isFinite(d)) return d > 0 ? { yang: 1, yin: 0, neutro: 0 } : { yang: 0, yin: 1, neutro: 0 };
  const dist = Math.abs(d);
  const center = Math.min(Math.max(Number(K.NEUTRO_CENTRO) || 0, 0), 1);
  const far = Math.min(Math.max(Number(K.NEUTRO_LONGE) || 0, 0), 1);
  const k = center > 0 && far > 0 ? Math.max(Math.log(center / far) / DIST_LONGE, 0) : 0;
  const neutro = center * Math.exp(-k * dist);
  const losing = ((1 - center) / 2) * Math.exp(-Math.max(Number(K.QUEDA) || 0, 0) * dist);
  const winning = Math.max(1 - neutro - losing, 0);
  return d >= 0 ? { yang: winning, yin: losing, neutro } : { yang: losing, yin: winning, neutro };
}

/**
 * Resultado do dado escondido para um número uniforme: o começo do intervalo é yin, o fim é yang,
 * como as faces 1 e 20 de um d20.
 * @param {{ yang: number, yin: number }} chances
 * @param {number} u  Uniforme em [0, 1).
 * @returns {-1|0|1}
 */
export function secondDieFromUniform(chances, u) {
  if (u < chances.yin) return -1;
  if (u >= 1 - chances.yang) return 1;
  return 0;
}
