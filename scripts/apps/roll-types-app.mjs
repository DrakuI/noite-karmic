/**
 * Menu de rolagens: o modo de dado de cada tipo de rolagem d20 e o escopo de atores.
 */

import { MODULE_ID, ROLL_MODES, ROLL_TYPES, ROLL_TYPE_DEFAULTS } from "../constants.mjs";
import { ACTOR_SCOPES, getActorScope, getRollTypes } from "../settings.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class RollTypesApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-rolls`,
    tag: "form",
    classes: ["noite-karmic-app", "noite-karmic-rolls"],
    window: {
      title: "NOITE_KARMIC.Rolls.Title",
      icon: "fa-solid fa-dice-d20",
      contentClasses: ["standard-form"],
      resizable: true
    },
    position: { width: 540, height: "auto" },
    form: { handler: RollTypesApp.#onSubmit, closeOnSubmit: true },
    actions: { reset: RollTypesApp.#onReset }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/roll-types.hbs`, scrollable: [""] },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  /** Valores em edição depois de "Restaurar padrão"; null lê das configurações salvas. */
  #draft = null;

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const values = this.#draft ?? { rollTypes: getRollTypes(), actorScope: getActorScope() };
    return {
      ...context,
      idPrefix: this.id,
      types: ROLL_TYPES.map((key) => ({
        key,
        id: `${this.id}-${key}`,
        label: `NOITE_KARMIC.RollType.${key}`,
        hint: `NOITE_KARMIC.Rolls.Hint.${key}`,
        value: values.rollTypes[key]
      })),
      modes: Object.fromEntries(ROLL_MODES.map((m) => [m, `NOITE_KARMIC.Rolls.Mode.${m}`])),
      scopeOptions: Object.fromEntries(ACTOR_SCOPES.map((s) => [s, `NOITE_KARMIC.Scope.${s}`])),
      actorScope: values.actorScope,
      buttons: [
        { type: "button", action: "reset", icon: "fa-solid fa-arrow-rotate-left", label: "NOITE_KARMIC.Config.Reset" },
        { type: "submit", icon: "fa-solid fa-floppy-disk", label: "NOITE_KARMIC.Config.Save" }
      ]
    };
  }

  static async #onSubmit(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const rollTypes = Object.fromEntries(ROLL_TYPES.map((t) => {
      const mode = data.rollTypes?.[t];
      return [t, ROLL_MODES.includes(mode) ? mode : ROLL_TYPE_DEFAULTS[t]];
    }));
    await game.settings.set(MODULE_ID, "rollTypes", rollTypes);
    await game.settings.set(MODULE_ID, "actorScope", ACTOR_SCOPES.includes(data.actorScope) ? data.actorScope : "all");
    this.#draft = null;
    ui.notifications.info("NOITE_KARMIC.Config.Saved", { localize: true });
  }

  /** Preenche com os modos padrão; só grava ao salvar. */
  static #onReset() {
    this.#draft = { rollTypes: { ...ROLL_TYPE_DEFAULTS }, actorScope: "all" };
    this.render();
  }
}
