/**
 * Utilitários sobre distribuições de um d20 (índices 1..20) e dos dados de vantagem. Funções puras.
 *
 * Vantagem e desvantagem seguem os benefícios e as penalidades de Shadow of the Demon Lord: cada uma é um
 * dado de vantagem (d6); rolam-se todos e vale só o maior, somado (vantagem) ou subtraído (desvantagem).
 * Vantagens e desvantagens se anulam uma a uma, então o que conta é a diferença.
 */

/** Faces do dado de vantagem. */
export const BOON_FACES = 6;

/** Diferença entre vantagens e desvantagens: positiva soma o maior dado, negativa subtrai. */
export function netBoons(advantages = 0, disadvantages = 0) {
  const count = (x) => Math.max(Math.trunc(Number(x) || 0), 0);
  return count(advantages) - count(disadvantages);
}

/**
 * Distribuição do maior de `count` dados de vantagem, em 1..faces (índice 0 sem uso).
 * P(maior = k) = (k/f)^n − ((k−1)/f)^n. Sem dados, tudo em 0.
 * @param {number} count
 * @param {number} [faces=BOON_FACES]
 * @returns {Float64Array}
 */
export function boonDistribution(count, faces = BOON_FACES) {
  const n = Math.max(Math.trunc(Number(count) || 0), 0);
  const out = new Float64Array(faces + 1);
  if (!n) return out;
  for (let k = 1; k <= faces; k++) out[k] = (k / faces) ** n - ((k - 1) / faces) ** n;
  return out;
}

/** Média do maior de `count` dados de vantagem (0 sem dados). */
export function boonMean(count, faces = BOON_FACES) {
  const pmf = boonDistribution(count, faces);
  let mean = 0;
  for (let k = 1; k <= faces; k++) mean += k * pmf[k];
  return mean;
}

/**
 * Distribuição do d20 que fica entre dois: o maior, com vantagem, ou o menor, com desvantagem (a regra do dnd5e,
 * com os dados de vantagem desligados).
 * @param {ArrayLike<number>} pmf    Distribuição de um dado em 1..20.
 * @param {number} direction         Positivo, vantagem; negativo, desvantagem; 0, a própria distribuição.
 * @returns {ArrayLike<number>}
 */
export function keptDistribution(pmf, direction) {
  const sign = Math.sign(Number(direction) || 0);
  if (!sign) return pmf;
  const out = new Float64Array(21);
  let below = 0;
  for (let f = 1; f <= 20; f++) {
    const upTo = below + pmf[f];
    out[f] = sign > 0 ? upTo ** 2 - below ** 2 : (1 - below) ** 2 - (1 - upTo) ** 2;
    below = upTo;
  }
  return out;
}

/**
 * Média, desvio, mediana e moda de uma distribuição em 1..20.
 * @param {ArrayLike<number>} pmf
 */
export function summarize(pmf) {
  let mean = 0;
  let second = 0;
  let mode = 1;
  let median = 0;
  let acc = 0;
  for (let f = 1; f <= 20; f++) {
    mean += f * pmf[f];
    second += f * f * pmf[f];
    if (pmf[f] > pmf[mode]) mode = f;
    acc += pmf[f];
    if (!median && acc >= 0.5) median = f;
  }
  return { mean, sd: Math.sqrt(Math.max(second - mean * mean, 0)), median: median || 20, mode };
}

/**
 * P(face ± maior dado de vantagem + bônus ≥ alvo) para cada alvo pedido.
 * @param {ArrayLike<number>} pmf  Distribuição do d20 em 1..20.
 * @param {number[]} targets
 * @param {number} [bonus=0]
 * @param {number} [net=0]         Vantagens menos desvantagens.
 * @returns {{ target: number, chance: number }[]}
 */
export function chanceAtLeast(pmf, targets, bonus = 0, net = 0) {
  const sign = Math.sign(Math.trunc(Number(net) || 0));
  const boons = sign ? boonDistribution(Math.abs(Math.trunc(net))) : null;
  return targets.map((target) => {
    let chance = 0;
    for (let f = 1; f <= 20; f++) {
      if (!boons) {
        if (f + bonus >= target) chance += pmf[f];
        continue;
      }
      for (let k = 1; k < boons.length; k++) if (f + bonus + sign * k >= target) chance += pmf[f] * boons[k];
    }
    return { target, chance };
  });
}
