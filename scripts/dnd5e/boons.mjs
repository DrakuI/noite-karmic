/**
 * Vantagens e desvantagens das rolagens d20, como em Shadow of the Demon Lord: cada vantagem e cada
 * desvantagem é um d6; antes de rolar elas se anulam uma a uma, rola-se a diferença e vale só o maior, somado
 * (sobram vantagens) ou subtraído (sobram desvantagens). Cada fonte diferente conta uma; a mesma fonte
 * repetida conta uma só (sources.mjs). Valem nas rolagens cuja preparação tem `boons` (roll-config.mjs): as
 * do primeiro dado do Noite e, com a configuração `boonsEverywhere`, todas as outras.
 *
 * Quantas de cada lado:
 *  - na janela de rolagem, o seletor do módulo (Vantagens e Desvantagens, de 0 ao máximo configurado), que
 *    abre com as fontes detectadas; os botões Vantagem e Desvantagem do dnd5e saem e o Normal vira Rolar;
 *  - com a tecla de vantagem ou de desvantagem do dnd5e (Alt, Ctrl), a janela abre mesmo assim, com uma a
 *    mais daquele lado, para escolher quantas (roll-config.mjs); com Shift junto, rola direto com essa uma;
 *  - sem janela, as fontes detectadas.
 * A contagem fica em `options["noite-karmic"]` (`vantagens`, `desvantagens`, `fontes`). O d20 deixa de rolar
 * um segundo dado: a diferença vira um termo `Nd6kh` somado ou subtraído logo depois dele, e
 * `options.advantageMode` passa a ser o sinal da diferença (rótulo do chat e outros módulos veem o resultado
 * líquido). Sem contagem gravada (rolagem montada por outro caminho), vale o modo do dnd5e com um dado.
 *
 * O termo leva `options["noite-karmic"].boon` (+1 ou −1), o que o identifica ao reconstruir a rolagem de uma
 * mensagem e deixa a aplicação idempotente. Uma rolagem refeita da própria fórmula (`Roll#clone`, que o dnd5e
 * usa na iniciativa escolhida pela janela) perde a marca; nela o termo é reconhecido pelo lugar e pela
 * contagem gravada (`boonTerm`).
 *
 * Renúncias: num ataque do midi-qol, quem ataca pode abrir mão de vantagens (Ataque Brutal do Mantras: cada
 * nível de Letalidade custa uma). Elas tiram vantagens da contagem depois de somadas as fontes, sem tirar a
 * fonte da lista, e aparecem nas fontes como "motivo −N" (`fontes.renuncias`).
 */

import { MODULE_ID } from "../constants.mjs";
import { BOON_FACES } from "../engine/index.mjs";
import { getBoonLimit } from "../settings.mjs";
import { attackSources, rollSources, workflowOf } from "./sources.mjs";

/** Campos do seletor na janela de rolagem; valem para todas as rolagens moldadas da janela. */
export const BOON_FIELDS = Object.freeze({ boons: "noiteKarmicVantagens", banes: "noiteKarmicDesvantagens" });

const ADV_MODIFIER = /^(adv|dis)\d*$/i;

/** Quantidade válida de um lado: inteiro de 0 ao máximo configurado. */
export function boonCount(value, limit = getBoonLimit()) {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), limit) : 0;
}

/**
 * A preparação troca vantagem e desvantagem por d6? Preparações sem o campo `boons` (gravadas por versões
 * anteriores a 1.8) seguem o primeiro dado.
 * @param {object|null|undefined} info  `options["noite-karmic"]` de uma rolagem.
 */
export function usesBoons(info) {
  if (!info) return false;
  return typeof info.boons === "boolean" ? info.boons : (info.first !== false) && !!info.params;
}

/**
 * Índice do termo de vantagem que perdeu a marca: o `Nd6kh` logo depois do d20, com o sinal e a quantidade
 * da contagem gravada na rolagem; −1 se não houver.
 */
function unmarkedBoonIndex(roll) {
  const info = roll?.options?.[MODULE_ID];
  if (!Number.isFinite(info?.vantagens) || !Number.isFinite(info?.desvantagens)) return -1;
  const net = boonCount(info.vantagens) - boonCount(info.desvantagens);
  const { Die, OperatorTerm } = foundry.dice.terms;
  const [, operator, pool] = roll.terms ?? [];
  if (!net || !(operator instanceof OperatorTerm) || !(pool instanceof Die)) return -1;
  if (operator.operator !== (net > 0 ? "+" : "-")) return -1;
  if ((pool.faces !== BOON_FACES) || (pool.number !== Math.abs(net))) return -1;
  return (pool.modifiers ?? []).includes("kh") ? 2 : -1;
}

/** Termo de vantagem de uma rolagem e o seu índice, ou null. */
export function boonTerm(roll) {
  const terms = roll?.terms;
  if (!Array.isArray(terms)) return null;
  let index = terms.findIndex((t) => t?.options?.[MODULE_ID]?.boon);
  if (index < 0) index = unmarkedBoonIndex(roll);
  return index >= 0 ? { term: terms[index], index } : null;
}

/**
 * Vantagens e desvantagens que valem numa rolagem: as gravadas na preparação, ou o modo do dnd5e com um dado.
 * @returns {{ vantagens: number, desvantagens: number }}
 */
export function boonCounts(info, advantageMode = 0) {
  if (Number.isFinite(info?.vantagens) && Number.isFinite(info?.desvantagens)) {
    return { vantagens: boonCount(info.vantagens), desvantagens: boonCount(info.desvantagens) };
  }
  const direction = Math.sign(Number(advantageMode) || 0);
  return { vantagens: direction > 0 ? 1 : 0, desvantagens: direction < 0 ? 1 : 0 };
}

/** Rótulos das fontes de cada lado: as detectadas, as condições Vantagem e Desvantagem com o contador e a tecla. */
function sourceLabels(sources, key = 0) {
  const statusLabel = (side, count) => game.i18n.format("NOITE_KARMIC.Boons.StatusSource", {
    name: game.i18n.localize(`NOITE_KARMIC.Status.${side}`), count
  });
  const keyLabel = game.i18n.localize("NOITE_KARMIC.Boons.KeySource");
  return {
    vantagens: [...sources.boons, ...(sources.boonStatus ? [statusLabel("boon", sources.boonStatus)] : []), ...(key > 0 ? [keyLabel] : [])],
    desvantagens: [...sources.banes, ...(sources.baneStatus ? [statusLabel("bane", sources.baneStatus)] : []), ...(key < 0 ? [keyLabel] : [])]
  };
}

/**
 * Grava na preparação da rolagem as fontes e as quantidades de cada lado: as do seletor da janela, se o
 * formulário as traz, senão as detectadas (mais a tecla de vantagem ou desvantagem do dnd5e, menos as
 * vantagens renunciadas no workflow do midi-qol).
 * @param {object} info  `config.options["noite-karmic"]`.
 * @param {object} context
 * @param {object} [context.process]            Configuração do processo de rolagem.
 * @param {object} [context.config]             Configuração da rolagem.
 * @param {Actor|null} [context.actor]
 * @param {FormDataExtended} [context.formData] Formulário da janela de rolagem.
 */
export function assignBoons(info, { process = null, config = null, actor = null, formData = null } = {}) {
  if (!usesBoons(info)) return;
  delete info.tardia;
  const key = Math.sign(Number(process?.[MODULE_ID]?.tecla) || 0);
  const sources = rollSources({ process, config, actor, key });
  const fontes = sourceLabels(sources, key);
  const waived = waivedBoons(workflowOf(process));
  const waivedTotal = waived.reduce((total, entry) => total + entry.quantidade, 0);
  if (waived.length) fontes.renuncias = waived.map((entry) => waivedLabel(entry.motivo, entry.quantidade));
  const detected = {
    vantagens: boonCount(sources.boons.length + sources.boonStatus + Number(key > 0) - waivedTotal),
    desvantagens: boonCount(sources.banes.length + sources.baneStatus + Number(key < 0))
  };
  const chosen = !!formData?.has?.(BOON_FIELDS.boons) || !!formData?.has?.(BOON_FIELDS.banes);
  info.fontes = fontes;
  info.detectadas = detected;
  info.escolhidas = chosen;
  if (waivedTotal) info.renunciadas = waivedTotal;
  else delete info.renunciadas;
  info.vantagens = chosen ? boonCount(formData.get(BOON_FIELDS.boons) ?? detected.vantagens) : detected.vantagens;
  info.desvantagens = chosen ? boonCount(formData.get(BOON_FIELDS.banes) ?? detected.desvantagens) : detected.desvantagens;
}

/* -------------------------------------------- */
/*  Contagem na montagem da rolagem             */
/* -------------------------------------------- */

/** Ator de cada preparação com a contagem adiada (a preparação só guarda o UUID dele). */
const deferredActors = new WeakMap();

/**
 * Deixa a contagem para quando a rolagem for montada (`countDeferredBoons`). Usado onde a preparação roda antes
 * de os outros módulos gravarem as fontes na configuração: a iniciativa rolada pelo combate.
 * @param {object} info  `config.options["noite-karmic"]`.
 * @param {Actor|null} actor
 */
export function deferBoons(info, actor = null) {
  if (!usesBoons(info)) return;
  info.tardia = true;
  if (actor) deferredActors.set(info, actor);
}

/**
 * Conta as fontes de uma preparação com a contagem adiada, a partir das opções finais da rolagem. Sem efeito
 * nas outras, e numa que já foi contada (a janela de rolagem conta de novo com tudo o que ela sabe).
 * @param {object} info     `roll.options["noite-karmic"]`.
 * @param {object} options  Opções da rolagem.
 */
export function countDeferredBoons(info, options) {
  if (!info?.tardia) return;
  let actor = deferredActors.get(info) ?? null;
  if (!actor && (typeof info.actorUuid === "string") && info.actorUuid) {
    try {
      const doc = fromUuidSync(info.actorUuid);
      actor = doc?.documentName === "Actor" ? doc : null;
    } catch (err) {
      actor = null;
    }
  }
  assignBoons(info, { config: { options }, actor });
}

/* -------------------------------------------- */
/*  Renúncias e contagem antes do ataque        */
/* -------------------------------------------- */

/**
 * Renúncias ficam nas opções do workflow do midi-qol, `workflowOptions["noite-karmic"].renuncias`, como
 * `{ motivo: quantidade }`: valem para toda rolagem de ataque do workflow, inclusive a refeita pela janela, e o
 * midi-qol as guarda no cartão com o resto das opções.
 */
const WAIVED_KEY = "renuncias";

/** Rótulo de uma renúncia nas listas de fontes ("Ataque Brutal −1"), igual em todos os idiomas. */
export const waivedLabel = (motivo, quantidade) => `${motivo} −${quantidade}`;

/**
 * Renúncias gravadas num workflow do midi-qol.
 * @param {object|null} workflow
 * @returns {{ motivo: string, quantidade: number }[]}
 */
export function waivedBoons(workflow) {
  const stored = workflow?.workflowOptions?.[MODULE_ID]?.[WAIVED_KEY];
  if (!stored || typeof stored !== "object") return [];
  return Object.entries(stored)
    .map(([motivo, value]) => ({ motivo, quantidade: Math.max(Math.trunc(Number(value)) || 0, 0) }))
    .filter((entry) => entry.quantidade > 0);
}

/**
 * Grava no workflow de quantas vantagens quem ataca abre mão por um motivo; 0 apaga o motivo.
 * @param {object} workflow    Workflow do midi-qol.
 * @param {number} quantidade
 * @param {string} motivo      O mesmo motivo de novo troca a quantidade.
 * @returns {number} Total de vantagens renunciadas no workflow.
 */
export function waiveBoons(workflow, quantidade, motivo) {
  if (!workflow || typeof workflow !== "object") throw new Error(`${MODULE_ID} | renúncia de vantagens sem workflow do midi-qol`);
  const name = String(motivo ?? "").trim() || game.i18n.localize("NOITE_KARMIC.Boons.Unnamed");
  const count = Math.max(Math.trunc(Number(quantidade)) || 0, 0);
  if (count) {
    workflow.workflowOptions ??= {};
    const own = (workflow.workflowOptions[MODULE_ID] ??= {});
    (own[WAIVED_KEY] ??= {})[name] = count;
  } else {
    const stored = workflow.workflowOptions?.[MODULE_ID]?.[WAIVED_KEY];
    if (stored && typeof stored === "object") delete stored[name];
  }
  return waivedBoons(workflow).reduce((total, entry) => total + entry.quantidade, 0);
}

/**
 * Vantagens e desvantagens de um ataque do midi-qol contadas como na rolagem, para macros que rodam antes dela:
 * fontes do rastreador do midi-qol (uma por fonte) e as condições Vantagem e Desvantagem de quem ataca. Sem as
 * renúncias, a tecla de vantagem e as fontes que só o Automated Conditions 5e acrescenta na rolagem.
 * @param {object} workflow  Workflow do midi-qol.
 * @returns {{ vantagens: number, desvantagens: number, fontes: { vantagens: string[], desvantagens: string[] } }}
 */
export function attackBoons(workflow) {
  const sources = attackSources(workflow);
  return {
    vantagens: boonCount(sources.boons.length + sources.boonStatus),
    desvantagens: boonCount(sources.banes.length + sources.baneStatus),
    fontes: sourceLabels(sources)
  };
}

/**
 * Troca a vantagem do d20 pelo termo dos dados de vantagem. Chamado depois do `configureModifiers` do dnd5e,
 * que já aplicou o modo de vantagem ao d20.
 * @param {D20Roll} roll
 * @param {object} info  `options["noite-karmic"]` da rolagem.
 */
export function applyBoons(roll, info) {
  const die = roll.d20;
  if (!die) return;

  for (let found = boonTerm(roll); found; found = boonTerm(roll)) {
    const before = roll.terms[found.index - 1];
    const withOperator = found.index > 0 && before instanceof foundry.dice.terms.OperatorTerm;
    roll.terms.splice(withOperator ? found.index - 1 : found.index, withOperator ? 2 : 1);
  }

  die.modifiers = die.modifiers.filter((m) => !ADV_MODIFIER.test(m));
  die.number = 1;

  const { vantagens, desvantagens } = boonCounts(info, roll.options.advantageMode);
  const net = vantagens - desvantagens;
  const direction = Math.sign(net);
  if (direction) {
    const flavor = game.i18n.localize(direction > 0 ? "NOITE_KARMIC.Boons.Advantage" : "NOITE_KARMIC.Boons.Disadvantage");
    const pool = new foundry.dice.terms.Die({
      number: Math.abs(net),
      faces: BOON_FACES,
      modifiers: ["kh"],
      options: { flavor, [MODULE_ID]: { boon: direction, vantagens, desvantagens } }
    });
    const operator = new foundry.dice.terms.OperatorTerm({ operator: direction > 0 ? "+" : "-" });
    roll.terms.splice(1, 0, operator, pool);
  }
  roll.options.advantageMode = direction;
  roll.resetFormula();
}

/* -------------------------------------------- */
/*  Seletor na janela de rolagem                */
/* -------------------------------------------- */

/** Texto do resultado da contagem: quantos d6 e se somam ou subtraem, ou que se anulam. */
export function boonSummary(vantagens, desvantagens) {
  const net = vantagens - desvantagens;
  if (!vantagens && !desvantagens) return game.i18n.localize("NOITE_KARMIC.Boons.ResultNone");
  if (!net) return game.i18n.localize("NOITE_KARMIC.Boons.ResultCancel");
  return game.i18n.format(net > 0 ? "NOITE_KARMIC.Boons.ResultUp" : "NOITE_KARMIC.Boons.ResultDown", { count: Math.abs(net) });
}

/** Linha do seletor: rótulo e as opções de 0 ao máximo. */
function chipRow(side, name, value, limit, id) {
  const group = document.createElement("div");
  group.classList.add("form-group", "noite-karmic-boon-row");
  group.dataset.side = side;
  const label = document.createElement("label");
  label.textContent = game.i18n.localize(side === "boons" ? "NOITE_KARMIC.Boons.Boons" : "NOITE_KARMIC.Boons.Banes");
  label.id = `${id}-${side}`;
  const fields = document.createElement("div");
  fields.classList.add("form-fields", "noite-karmic-chips");
  fields.setAttribute("role", "radiogroup");
  fields.setAttribute("aria-labelledby", label.id);
  for (let n = 0; n <= limit; n++) {
    const chip = document.createElement("label");
    chip.classList.add("noite-karmic-chip");
    const input = document.createElement("input");
    Object.assign(input, { type: "radio", name, value: String(n), checked: n === value });
    const text = document.createElement("span");
    text.textContent = String(n);
    chip.append(input, text);
    fields.append(chip);
  }
  group.append(label, fields);
  return group;
}

const checkedValue = (form, name) => boonCount(form.querySelector(`input[name="${name}"]:checked`)?.value ?? 0);

/** Atualiza o texto do resultado no seletor, sem esperar a janela se refazer. */
function updateSummary(form) {
  const result = form.querySelector(".noite-karmic-boons-result");
  if (!result) return;
  result.textContent = boonSummary(checkedValue(form, BOON_FIELDS.boons), checkedValue(form, BOON_FIELDS.banes));
}

/** Tira Vantagem e Desvantagem do rodapé (o seletor faz o papel deles) e chama o Normal de Rolar. */
function adaptButtons(form) {
  form.classList.add("noite-karmic-boons-active");
  const normal = form.querySelector('button[data-action="normal"]');
  if (!normal || normal.dataset.noiteKarmic) return;
  normal.dataset.noiteKarmic = "roll";
  const icon = document.createElement("i");
  icon.classList.add("fa-solid", "fa-dice-d20");
  icon.inert = true;
  normal.replaceChildren(icon, document.createTextNode(` ${game.i18n.localize("NOITE_KARMIC.Boons.Roll")}`));
}

/** Põe o seletor de vantagens e desvantagens na janela de rolagem d20 quando alguma rolagem as rola em d6. */
function injectBoonPicker(app, element) {
  const rolls = (app.rolls ?? []).filter((roll) => usesBoons(roll?.options?.[MODULE_ID]));
  if (!rolls.length || !(element instanceof HTMLElement)) return;
  const form = app.form ?? (element.tagName === "FORM" ? element : element.querySelector("form"));
  if (!form) return;
  adaptButtons(form);
  if (form.querySelector(".noite-karmic-boons")) {
    updateSummary(form);
    return;
  }

  const info = rolls[0].options[MODULE_ID];
  const { vantagens, desvantagens } = boonCounts(info, rolls[0].options.advantageMode);
  const limit = getBoonLimit();
  const id = `${app.id}-noite-karmic`;

  const fieldset = document.createElement("fieldset");
  fieldset.classList.add("noite-karmic-boons");
  const legend = document.createElement("legend");
  legend.textContent = game.i18n.localize("NOITE_KARMIC.Boons.Title");
  fieldset.append(legend,
    chipRow("boons", BOON_FIELDS.boons, Math.min(vantagens, limit), limit, id),
    chipRow("banes", BOON_FIELDS.banes, Math.min(desvantagens, limit), limit, id));

  const result = document.createElement("p");
  result.classList.add("noite-karmic-boons-result");
  fieldset.append(result);

  const sources = [
    ...(info.fontes?.vantagens ?? []).map((s) => `+ ${s}`),
    ...(info.fontes?.desvantagens ?? []).map((s) => `− ${s}`),
    ...(info.fontes?.renuncias ?? [])
  ];
  const hint = document.createElement("p");
  hint.classList.add("hint");
  hint.textContent = sources.length
    ? game.i18n.format("NOITE_KARMIC.Boons.Sources", { list: sources.join(" · ") })
    : game.i18n.localize("NOITE_KARMIC.Boons.Hint");
  if (sources.length) hint.dataset.tooltip = game.i18n.localize("NOITE_KARMIC.Boons.Hint");
  fieldset.append(hint);
  fieldset.addEventListener("change", () => updateSummary(form));

  const configuration = form.querySelector('[data-application-part="configuration"]');
  const buttons = form.querySelector('[data-application-part="buttons"]');
  if (configuration) configuration.after(fieldset);
  else if (buttons) buttons.before(fieldset);
  else form.append(fieldset);
  updateSummary(form);
  app.setPosition?.({ height: "auto" });
}

/** Ganchos da janela de rolagem. Chamado no `init`. */
export function registerBoonHooks() {
  Hooks.on("renderD20RollConfigurationDialog", (app, element) => {
    try {
      injectBoonPicker(app, element);
    } catch (err) {
      console.error(`${MODULE_ID} | advantage selector`, err);
    }
  });
}
