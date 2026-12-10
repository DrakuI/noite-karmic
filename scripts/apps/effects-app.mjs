/**
 * Menu dos efeitos dos resultados: som e macro de cada efeito (Efeito Maior, Efeito Menor e os dois contra).
 *
 * Dois modos:
 *  - do módulo (configurações): som e macro de cada efeito e a antecipação (GM), volume deste cliente;
 *  - do ator (menu de controles da ficha): som e macro só daquele ator, guardados em
 *    `flags.noite-karmic.efeitos`; campo vazio usa o do módulo, mostrado embaixo do campo.
 * A macro entra pelo UUID, pelo id ou pelo nome, ou arrastando a macro da barra lateral ou da barra de atalhos
 * para o campo. Os botões de teste tocam o som e rodam a macro neste cliente, antes de salvar.
 */

import { ACTOR_EFFECTS_FLAG, EFFECT_MACROS, EFFECT_ORDER, EFFECT_SOUNDS, MODULE_ID } from "../constants.mjs";
import { DEFAULT_SOUND_LEAD, getEffectMacro, getEffectSound, getSoundLead, getSoundVolume } from "../settings.mjs";
import { actorEffects, loadMacro, macroName, normalizeMacroRef, tokenOfActor } from "../effects/config.mjs";
import { canRunMacro, macroScope } from "../effects/macros.mjs";
import { playEffectSound, preloadEffectSounds } from "../effects/audio.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const text = (value) => String(value ?? "").trim();
const fileName = (path) => decodeURIComponent(text(path).split("/").pop() ?? "");

/** Id de janela de um ator (o UUID de um ator sintético tem pontos). */
const actorAppId = (actor) => `${MODULE_ID}-effects-${String(actor.uuid ?? actor.id).replace(/[^\w-]/g, "-")}`;

export class EffectsApp extends HandlebarsApplicationMixin(ApplicationV2) {
  /**
   * @param {object} [options]
   * @param {Actor|null} [options.actor]  Ator dos efeitos próprios; sem ator, os do módulo.
   */
  constructor({ actor = null, ...options } = {}) {
    super(actor ? { ...options, id: actorAppId(actor) } : options);
    this.#actor = actor;
  }

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-effects`,
    tag: "form",
    classes: ["noite-karmic-app", "noite-karmic-effects"],
    window: {
      title: "NOITE_KARMIC.Effects.Title",
      icon: "fa-solid fa-wand-magic-sparkles",
      contentClasses: ["standard-form"],
      resizable: true
    },
    position: { width: 620, height: "auto" },
    form: { handler: EffectsApp.#onSubmit, closeOnSubmit: true },
    actions: {
      testSound: EffectsApp.#onTestSound,
      stop: EffectsApp.#onStop,
      testMacro: EffectsApp.#onTestMacro,
      clearMacro: EffectsApp.#onClearMacro
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/effects.hbs`, scrollable: [""] },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  /** Abre (ou traz para a frente) o menu de efeitos de um ator. */
  static openFor(actor) {
    const open = foundry.applications.instances.get(actorAppId(actor));
    if (open) return open.render({ force: true });
    return new EffectsApp({ actor }).render({ force: true });
  }

  #actor = null;

  /** Som de teste em reprodução. */
  #testSound = null;

  get actor() {
    return this.#actor;
  }

  /** @override */
  get title() {
    const base = game.i18n.localize("NOITE_KARMIC.Effects.Title");
    return this.#actor ? `${base}: ${this.#actor.name}` : base;
  }

  /** Pode salvar som e macro neste modo? */
  get #editable() {
    return this.#actor ? !!this.#actor.isOwner : !!game.user.isGM;
  }

  /** Som e macro do módulo, para mostrar como padrão no modo do ator. */
  #defaults(level) {
    return { sound: getEffectSound(level), macro: getEffectMacro(level) };
  }

  /** Texto embaixo do campo de som. */
  #soundNote(level, value) {
    if (!this.#actor || text(value)) return "";
    const fallback = this.#defaults(level).sound;
    return game.i18n.format("NOITE_KARMIC.Effects.ModuleDefault", {
      value: fallback ? fileName(fallback) : game.i18n.localize("NOITE_KARMIC.Effects.NoSound")
    });
  }

  /** Texto embaixo do campo de macro: o nome da macro escolhida ou o padrão do módulo. */
  #macroNote(level, value) {
    const ref = text(value);
    if (ref) {
      const name = macroName(ref);
      return name
        ? game.i18n.format("NOITE_KARMIC.Effects.MacroName", { name })
        : game.i18n.localize("NOITE_KARMIC.Effects.MacroMissing");
    }
    if (!this.#actor) return game.i18n.localize("NOITE_KARMIC.Effects.NoMacro");
    const fallback = this.#defaults(level).macro;
    return game.i18n.format("NOITE_KARMIC.Effects.ModuleDefault", {
      value: fallback ? macroName(fallback) ?? fallback : game.i18n.localize("NOITE_KARMIC.Effects.NoMacroShort")
    });
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const own = this.#actor ? actorEffects(this.#actor) : {};
    const effects = EFFECT_ORDER.map((level) => {
      const sound = this.#actor ? own[level]?.som ?? "" : getEffectSound(level);
      const macro = this.#actor ? own[level]?.macro ?? "" : getEffectMacro(level);
      return {
        level,
        id: `${this.id}-${level.replace("-", "m")}`,
        label: `NOITE_KARMIC.Level.${level}`,
        hint: `NOITE_KARMIC.Effects.Hint.${level}`,
        sound,
        soundNote: this.#soundNote(level, sound),
        macro,
        macroNote: this.#macroNote(level, macro)
      };
    });
    return {
      ...context,
      idPrefix: this.id,
      actorMode: !!this.#actor,
      intro: this.#actor ? "NOITE_KARMIC.Effects.IntroActor" : "NOITE_KARMIC.Effects.Intro",
      editable: this.#editable,
      isGM: game.user.isGM,
      effects,
      volume: getSoundVolume(),
      lead: getSoundLead(),
      buttons: [{ type: "submit", icon: "fa-solid fa-floppy-disk", label: "NOITE_KARMIC.Config.Save", disabled: !this.#editable && !!this.#actor }]
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const range = this.element.querySelector('[name="volume"]');
    const follow = () => {
      const volume = Number(range?.value);
      if (this.#testSound?.playing && Number.isFinite(volume)) this.#testSound.volume = clamp(volume, 0, 1);
    };
    range?.addEventListener("input", follow);
    range?.addEventListener("change", follow);

    for (const group of this.element.querySelectorAll(".noite-karmic-macro")) {
      const level = group.dataset.level;
      const input = group.querySelector("input[type=text]");
      if (!input) continue;
      const refresh = () => this.#refreshNotes(level);
      input.addEventListener("input", refresh);
      input.addEventListener("change", refresh);
      if (input.disabled) continue;
      group.addEventListener("dragover", (event) => {
        event.preventDefault();
        group.classList.add("noite-karmic-drop");
      });
      group.addEventListener("dragleave", () => group.classList.remove("noite-karmic-drop"));
      group.addEventListener("drop", (event) => {
        event.preventDefault();
        group.classList.remove("noite-karmic-drop");
        const data = EffectsApp.#dragData(event);
        if (data?.type !== "Macro" || !data.uuid) {
          ui.notifications.warn("NOITE_KARMIC.Effects.DropMacro", { localize: true });
          return;
        }
        input.value = data.uuid;
        refresh();
      });
    }
    for (const picker of this.element.querySelectorAll(".noite-karmic-sound file-picker")) {
      picker.addEventListener("change", () => this.#refreshNotes(picker.closest("[data-level]")?.dataset.level));
    }
  }

  /** Dados de um arraste (macro da barra lateral ou da barra de atalhos). */
  static #dragData(event) {
    const editor = foundry.applications.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
    try {
      const data = editor?.getDragEventData?.(event);
      if (data && Object.keys(data).length) return data;
    } catch (err) {
      /* lê abaixo */
    }
    try {
      return JSON.parse(event.dataTransfer?.getData("text/plain") ?? "");
    } catch (err) {
      return null;
    }
  }

  /** Atualiza os textos embaixo dos campos de um efeito. */
  #refreshNotes(level) {
    if (!level) return;
    const sound = this.element.querySelector(`[name="efeitos.${level}.som"]`);
    const macro = this.element.querySelector(`[name="efeitos.${level}.macro"]`);
    const soundNote = this.element.querySelector(`.noite-karmic-sound[data-level="${level}"] .noite-karmic-note`);
    const macroNote = this.element.querySelector(`.noite-karmic-macro[data-level="${level}"] .noite-karmic-note`);
    if (soundNote) soundNote.textContent = this.#soundNote(level, sound?.value);
    if (macroNote) macroNote.textContent = this.#macroNote(level, macro?.value);
  }

  /** @override */
  _onClose(options) {
    this.#stopTest();
    super._onClose(options);
  }

  #stopTest() {
    try {
      this.#testSound?.stop();
    } catch (err) {
      /* som já encerrado */
    }
    this.#testSound = null;
  }

  /** Valor do campo, ou o do módulo quando o ator deixa vazio. */
  #fieldOrDefault(level, field) {
    const value = text(this.element.querySelector(`[name="efeitos.${level}.${field}"]`)?.value);
    if (value || !this.#actor) return value;
    return this.#defaults(level)[field === "som" ? "sound" : "macro"];
  }

  /** Toca o som do campo, com o volume do controle (ainda sem salvar). */
  static async #onTestSound(event, target) {
    const src = this.#fieldOrDefault(target.dataset.level, "som");
    const range = Number(this.element.querySelector('[name="volume"]')?.value);
    this.#stopTest();
    if (!src) {
      ui.notifications.warn("NOITE_KARMIC.Effects.EmptySound", { localize: true });
      return;
    }
    this.#testSound = await playEffectSound(src, Number.isFinite(range) ? clamp(range, 0, 1) : getSoundVolume());
  }

  static #onStop() {
    this.#stopTest();
  }

  /** Roda a macro do campo neste cliente, com o ator do menu (ou o token selecionado) no escopo. */
  static async #onTestMacro(event, target) {
    const level = target.dataset.level;
    const ref = this.#fieldOrDefault(level, "macro");
    if (!ref) {
      ui.notifications.warn("NOITE_KARMIC.Effects.EmptyMacro", { localize: true });
      return;
    }
    const macro = await loadMacro(ref);
    if (!macro) {
      ui.notifications.warn("NOITE_KARMIC.Effects.MacroMissing", { localize: true });
      return;
    }
    if (!canRunMacro(macro)) {
      ui.notifications.warn("NOITE_KARMIC.Effects.NoPermission", { localize: true });
      return;
    }
    const controlled = canvas?.tokens?.controlled?.[0] ?? null;
    const actor = this.#actor ?? controlled?.actor ?? game.user.character ?? null;
    const token = this.#actor ? tokenOfActor(this.#actor) : controlled ?? tokenOfActor(actor);
    try {
      await macro.execute(macroScope(level, { actor, token, test: true }));
    } catch (err) {
      console.error(`${MODULE_ID} | error testing macro "${macro.name}"`, err);
    }
  }

  static #onClearMacro(event, target) {
    const level = target.dataset.level;
    const input = this.element.querySelector(`[name="efeitos.${level}.macro"]`);
    if (input) input.value = "";
    this.#refreshNotes(level);
  }

  static async #onSubmit(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const efeitos = data.efeitos ?? {};
    if (this.#actor) {
      if (!this.#actor.isOwner) return;
      const flag = {};
      let any = false;
      for (const level of EFFECT_ORDER) {
        const som = text(efeitos[level]?.som);
        const macro = normalizeMacroRef(efeitos[level]?.macro);
        flag[level] = { som, macro };
        any ||= !!(som || macro);
      }
      if (any) await this.#actor.setFlag(MODULE_ID, ACTOR_EFFECTS_FLAG, flag);
      else if (this.#actor.getFlag(MODULE_ID, ACTOR_EFFECTS_FLAG) !== undefined) await this.#actor.unsetFlag(MODULE_ID, ACTOR_EFFECTS_FLAG);
      ui.notifications.info("NOITE_KARMIC.Config.Saved", { localize: true });
      return;
    }
    if (game.user.isGM) {
      for (const level of EFFECT_ORDER) {
        if (!efeitos[level]) continue;
        await game.settings.set(MODULE_ID, EFFECT_SOUNDS[level], text(efeitos[level].som));
        await game.settings.set(MODULE_ID, EFFECT_MACROS[level], normalizeMacroRef(efeitos[level].macro));
      }
      if ("lead" in data) {
        const lead = Number(data.lead);
        await game.settings.set(MODULE_ID, "soundLead", Number.isFinite(lead) ? clamp(lead, 0, 10000) : DEFAULT_SOUND_LEAD);
      }
    }
    const volume = Number(data.volume);
    await game.settings.set(MODULE_ID, "soundVolume", Number.isFinite(volume) ? clamp(volume, 0, 1) : 0.5);
    preloadEffectSounds();
    ui.notifications.info("NOITE_KARMIC.Config.Saved", { localize: true });
  }
}
