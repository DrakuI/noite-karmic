/**
 * Primeiro dado: montado a partir das variáveis do primeiro dado (FIRST_DIE_SPECS em constants.mjs) num nível.
 *
 * Cada nível tem uma média, uma largura, uma chance de 20 e uma chance de 1 (em %). O dado sai assim:
 *  1. o 1 e o 20 com as chances do nível;
 *  2. piso: cada face de 2 a 19 tem pelo menos PISO (como os pares do agouro do r.d20$: qualquer face pode sair);
 *  3. corpo: o resto se espalha em 2..19 numa curva em sino (normal discreta) com a largura do nível; o centro da
 *     curva fica onde a média do dado inteiro bate com a do nível (bisseção).
 * Uma média fora do alcance (corpo todo no 2 ou todo no 19) fica no limite, e a distribuição diz que foi ajustada.
 *
 * Funções puras: sem dependência do Foundry.
 */

const FACES = 20;
const CORPO_MIN = 2;
const CORPO_MAX = 19;
const CORPO_FACES = CORPO_MAX - CORPO_MIN + 1;
const SOMA_CORPO = ((CORPO_MIN + CORPO_MAX) * CORPO_FACES) / 2;
/** Centros extremos da curva: com eles o corpo fica todo no 2 ou todo no 19. */
const CENTRO_MIN = -60;
const CENTRO_MAX = 80;
/** Maior nível que entra no dado (nível 20, NIVEL_EXTRA 20 e o triplo do bônus de proficiência 6, com folga). */
export const MAX_INDEX = 60;

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const num = (x, fallback = 0) => (Number.isFinite(Number(x)) ? Number(x) : fallback);

/** Dado sem proficiência (nível 0). */
function noProfRow(P) {
  return { media: num(P.SEM_PROF_MEDIA, 7.48), sigma: num(P.SEM_PROF_ESPALHAMENTO, 2.1), d20: num(P.SEM_PROF_CRITICO), d1: num(P.SEM_PROF_FALHA) };
}

/** Dado de um nível de 1 em diante. */
function levelRow(P, n) {
  const t = clamp((n - 1) / 19, 0, 1);
  const m1 = num(P.MEDIA_NIVEL_1, 9.98);
  const m20 = num(P.MEDIA_NIVEL_20, 17);
  const media = n <= 20
    ? m1 + (m20 - m1) * t ** Math.max(num(P.CURVA_MEDIA, 1), 0.01)
    : m20 + Math.max(num(P.MEDIA_ACIMA_20), 0) * (n - 20);
  const s1 = num(P.ESPALHAMENTO_NIVEL_1, 2.1);
  const sigma = s1 + (num(P.ESPALHAMENTO_NIVEL_20, s1) - s1) * t;
  const ateNivel = num(P.CRITICO_ATE_NIVEL, 1);
  const u = ateNivel > 1 ? clamp((n - 1) / (ateNivel - 1), 0, 1) : 1;
  const c1 = num(P.CRITICO_NIVEL_1);
  const d20 = c1 + (num(P.CRITICO_FINAL, c1) - c1) * u;
  const f1 = num(P.FALHA_NIVEL_1);
  const f20 = num(P.FALHA_NIVEL_20, f1);
  const d1 = f1 > 0 && f20 > 0 ? f1 * (f20 / f1) ** t : f1 + (f20 - f1) * t;
  return { media, sigma, d20, d1 };
}

/**
 * Média, largura, chance de 20 e chance de 1 do dado num nível. Nível 0 (ou abaixo) é o dado sem proficiência;
 * entre 0 e 1 os valores ficam entre esse dado e o do nível 1.
 * @param {Record<string, number>} P  Variáveis do primeiro dado.
 * @param {number} indice             Nível que entra no dado (engine/level.mjs).
 * @returns {{ media: number, sigma: number, d20: number, d1: number, indice: number }}
 */
export function rowAt(P, indice) {
  const n = clamp(num(indice), 0, MAX_INDEX);
  if (n <= 0) return { ...noProfRow(P), indice: n };
  if (n >= 1) return { ...levelRow(P, n), indice: n };
  const a = noProfRow(P);
  const b = levelRow(P, 1);
  const mix = (key) => a[key] + (b[key] - a[key]) * n;
  return { media: mix("media"), sigma: mix("sigma"), d20: mix("d20"), d1: mix("d1"), indice: n };
}

/**
 * Chances fixas de um nível, em fração, já cabendo no dado: piso por face, 1 e 20, e a massa do corpo.
 * Se 1, 20 e o piso passam de 100%, o piso cede primeiro, depois 1 e 20 na mesma proporção.
 */
function fixedParts(row, P) {
  let p1 = clamp(num(row.d1) / 100, 0, 1);
  let p20 = clamp(num(row.d20) / 100, 0, 1);
  if (p1 + p20 > 1) {
    const s = p1 + p20;
    p1 /= s;
    p20 /= s;
  }
  const piso = Math.min(clamp(num(P.PISO) / 100, 0, 1), (1 - p1 - p20) / CORPO_FACES);
  return { p1, p20, piso, corpo: Math.max(1 - p1 - p20 - piso * CORPO_FACES, 0) };
}

/** Pesos da curva em 2..19 para um centro, normalizados (calculados em log para não estourar nos extremos). */
function bodyWeights(center, sigma) {
  const logs = [];
  let max = -Infinity;
  for (let f = CORPO_MIN; f <= CORPO_MAX; f++) {
    const value = -((f - center) ** 2) / (2 * sigma * sigma);
    logs.push(value);
    if (value > max) max = value;
  }
  const weights = logs.map((value) => Math.exp(value - max));
  const total = weights.reduce((s, w) => s + w, 0);
  return weights.map((w) => w / total);
}

function buildPmf(parts, sigma, center) {
  const pmf = new Float64Array(FACES + 1);
  const weights = bodyWeights(center, sigma);
  pmf[1] = parts.p1;
  pmf[FACES] = parts.p20;
  for (let f = CORPO_MIN; f <= CORPO_MAX; f++) pmf[f] = parts.piso + parts.corpo * weights[f - CORPO_MIN];
  return pmf;
}

const meanOf = (pmf) => {
  let mean = 0;
  for (let f = 1; f <= FACES; f++) mean += f * pmf[f];
  return mean;
};

/**
 * Menor e maior média que um nível alcança com as chances de 1 e de 20 dele e o piso.
 * @param {{ d20: number, d1: number }} row  Resultado de rowAt.
 * @param {Record<string, number>} P         Variáveis do primeiro dado.
 * @returns {{ min: number, max: number }}
 */
export function meanBounds(row, P) {
  const parts = fixedParts(row, P);
  const base = parts.p1 + FACES * parts.p20 + parts.piso * SOMA_CORPO;
  return { min: base + parts.corpo * CORPO_MIN, max: base + parts.corpo * CORPO_MAX };
}

/**
 * Distribuição do primeiro dado num nível.
 * @param {number} indice             Nível que entra no dado (0 sem proficiência; fracionário entre dois níveis).
 * @param {Record<string, number>} P  Variáveis do primeiro dado.
 * @returns {{ pmf: Float64Array, cdf: Float64Array, row: object, centro: number, ajustada: boolean }}
 *   Índices 1..20; o índice 0 fica em 0. `ajustada`: a média do nível estava fora do alcance e ficou no limite.
 */
export function firstDieDistribution(indice, P) {
  const row = rowAt(P, indice);
  const parts = fixedParts(row, P);
  const sigma = Math.max(num(row.sigma, 2), 0.05);
  const { min, max } = meanBounds(row, P);
  const target = clamp(num(row.media, 10.5), min, max);
  let lo = CENTRO_MIN;
  let hi = CENTRO_MAX;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (meanOf(buildPmf(parts, sigma, mid)) < target) lo = mid;
    else hi = mid;
  }
  const centro = (lo + hi) / 2;
  const pmf = buildPmf(parts, sigma, centro);
  let total = 0;
  for (let f = 1; f <= FACES; f++) total += pmf[f];
  const cdf = new Float64Array(FACES + 1);
  let acc = 0;
  for (let f = 1; f <= FACES; f++) {
    pmf[f] /= total;
    acc += pmf[f];
    cdf[f] = acc;
  }
  cdf[FACES] = 1;
  const ajustada = Math.abs(meanOf(pmf) - num(row.media, 10.5)) > 0.005;
  return { pmf, cdf, row, centro, ajustada };
}

/**
 * Face correspondente a um número uniforme, na mesma orientação do `DiceTerm#mapRandomFace` do core
 * (`ceil((1 − u) × faces)`): com a distribuição uniforme, devolve exatamente a face do core.
 * @param {Float64Array} cdf  CDF em 1..20.
 * @param {number} u          Uniforme em [0, 1).
 */
export function faceFromUniform(cdf, u) {
  const v = 1 - Math.min(Math.max(Number(u) || 0, 0), 1);
  for (let face = 1; face < FACES; face++) {
    // Faces com probabilidade zero nunca saem, nem por arredondamento da soma acumulada.
    if (cdf[face] > cdf[face - 1] && v <= cdf[face] + 1e-12) return face;
  }
  return FACES;
}
