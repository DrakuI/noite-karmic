/**
 * Base das janelas de variáveis de um dado: os grupos de variáveis à esquerda (templates/config.hbs) e a prévia
 * do dado à direita, refeita enquanto os números são digitados. Nada é gravado antes de salvar; "Restaurar padrão"
 * só preenche o formulário.
 *
 * Cada subclasse define `GROUPS` (grupos da janela, com a configuração do mundo de cada um), `LANG` (prefixo dos
 * textos dos grupos), as partes `fields`, `preview` e `footer`, e `_refreshPreview(values)`.
 * Variáveis com `percent` na especificação ficam guardadas em fração e aparecem em %.
 */

import { MODULE_ID, specDefaults, sanitizeSpecs } from "../constants.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Número para exibir no formulário, sem o ruído da multiplicação por 100. */
const show = (x) => Math.round(Number(x) * 1e6) / 1e6;
const scaleOf = (spec) => (spec?.percent ? 100 : 1);

/** Especificações de cada configuração usada pelos grupos. */
function settingSpecs(groups) {
  const out = new Map();
  for (const g of groups) out.set(g.setting, g.specs);
  return out;
}

/** Valores salvos de cada configuração, sanitizados. */
function savedValues(groups) {
  const out = {};
  for (const [setting, specs] of settingSpecs(groups)) {
    let stored;
    try {
      stored = game.settings.get(MODULE_ID, setting);
    } catch (err) {
      stored = undefined;
    }
    out[setting] = sanitizeSpecs(specs, stored);
  }
  return out;
}

/** Valores padrão de cada configuração. */
function defaultValues(groups) {
  const out = {};
  for (const [setting, specs] of settingSpecs(groups)) out[setting] = specDefaults(specs);
  return out;
}

/**
 * Valores do formulário no formato salvo (porcentagens de volta para fração), sanitizados.
 * @param {object[]} groups
 * @param {object} object  Dados planos do formulário (`FormDataExtended#object`).
 */
export function valuesFromForm(groups, object) {
  const data = foundry.utils.expandObject(object ?? {});
  const out = {};
  for (const [setting, specs] of settingSpecs(groups)) {
    const raw = {};
    for (const [key, spec] of Object.entries(specs)) {
      const value = data?.[setting]?.[key];
      raw[key] = value === null || value === undefined || value === "" ? undefined : Number(value) / scaleOf(spec);
    }
    out[setting] = sanitizeSpecs(specs, raw);
  }
  return out;
}

export class DieConfigApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["noite-karmic-app", "noite-karmic-die-config"],
    window: { contentClasses: ["standard-form"], resizable: true },
    position: { width: 900, height: 760 },
    form: { handler: DieConfigApp.#onSubmit, closeOnSubmit: true },
    actions: { reset: DieConfigApp.#onReset }
  };

  /**
   * Grupos da janela, na ordem: `{ id, setting, specs, keys }`. `setting` é a configuração do mundo onde as
   * variáveis do grupo ficam, `specs` a especificação inteira dessa configuração.
   * @type {{ id: string, setting: string, specs: object, keys: string[] }[]}
   */
  static GROUPS = [];

  /** Prefixo dos textos dos grupos: NOITE_KARMIC.<LANG>.Groups.<id>.Legend e .Hint. */
  static LANG = "";

  /** Valores em edição depois de "Restaurar padrão"; null lê os salvos. */
  #draft = null;

  /** Prévia adiada enquanto um número é digitado. */
  #onInput = foundry.utils.debounce(() => this.#refresh(), 120);

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { GROUPS, LANG } = this.constructor;
    const values = this.#draft ?? savedValues(GROUPS);
    return {
      ...context,
      groups: GROUPS.map((g) => ({
        legend: `NOITE_KARMIC.${LANG}.Groups.${g.id}.Legend`,
        hint: `NOITE_KARMIC.${LANG}.Groups.${g.id}.Hint`,
        fields: g.keys.map((key) => {
          const spec = g.specs[key];
          const scale = scaleOf(spec);
          return {
            key,
            id: `${this.id}-${key}`,
            name: `${g.setting}.${key}`,
            label: `NOITE_KARMIC.Const.${key}.Label`,
            hint: `NOITE_KARMIC.Const.${key}.Hint`,
            value: show(values[g.setting][key] * scale),
            defaultValue: show(spec.value * scale),
            min: show(spec.min * scale),
            max: show(spec.max * scale)
          };
        })
      })),
      buttons: [
        { type: "button", action: "reset", icon: "fa-solid fa-arrow-rotate-left", label: "NOITE_KARMIC.Config.Reset" },
        { type: "submit", icon: "fa-solid fa-floppy-disk", label: "NOITE_KARMIC.Config.Save" }
      ]
    };
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("input", () => this.#onInput());
    this.element.addEventListener("change", (event) => {
      if (event.target instanceof HTMLSelectElement) this.#refresh();
    });
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#refresh();
  }

  /** Valores como estão no formulário, no formato salvo. */
  formValues() {
    return valuesFromForm(this.constructor.GROUPS, new foundry.applications.ux.FormDataExtended(this.element).object);
  }

  #refresh() {
    if (!this.element) return;
    this._refreshPreview(this.formValues());
  }

  /**
   * Refaz a prévia com os valores do formulário.
   * @param {Record<string, Record<string, number>>} values  Por configuração.
   * @abstract
   */
  _refreshPreview(values) {}

  /** Salva as variáveis de todos os grupos. */
  static async #onSubmit(event, form, formData) {
    const values = valuesFromForm(this.constructor.GROUPS, formData.object);
    for (const [setting, value] of Object.entries(values)) await game.settings.set(MODULE_ID, setting, value);
    this.#draft = null;
    ui.notifications.info("NOITE_KARMIC.Config.Saved", { localize: true });
  }

  /** Preenche o formulário com os padrões; só grava ao salvar. */
  static #onReset() {
    this.#draft = defaultValues(this.constructor.GROUPS);
    this.render();
  }
}

/** Barras de um gráfico: `{ height (0–100), cls, tooltip }` cada. */
export function drawBars(chart, bars) {
  chart.replaceChildren(...bars.map(({ height, cls, tooltip }) => {
    const bar = document.createElement("div");
    bar.className = `noite-karmic-bar ${cls ?? ""}`;
    if (tooltip) bar.dataset.tooltipText = tooltip;
    const fill = document.createElement("span");
    fill.className = "noite-karmic-bar-fill";
    fill.style.height = `${Math.min(Math.max(Number(height) || 0, 0), 100).toFixed(2)}%`;
    bar.append(fill);
    return bar;
  }));
}

/** Células de números: `[rótulo (chave de tradução), valor, classe]`. */
export function drawCells(container, cells) {
  container.replaceChildren(...cells.map(([label, value, cls]) => {
    const cell = document.createElement("div");
    cell.className = `noite-karmic-cell ${cls ?? ""}`;
    const span = document.createElement("span");
    span.textContent = game.i18n.localize(label);
    const strong = document.createElement("strong");
    strong.textContent = value;
    cell.append(span, strong);
    return cell;
  }));
}

export const formatPercent = (x) => new Intl.NumberFormat(game.i18n.lang, { style: "percent", maximumFractionDigits: 2 }).format(x);
export const formatDecimal = (x) => new Intl.NumberFormat(game.i18n.lang, { maximumFractionDigits: 2 }).format(x);
