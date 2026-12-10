/**
 * Entrada "Efeitos dos resultados" no menu de controles da ficha de ator (fichas ApplicationV2: a do dnd5e e
 * a do Tidy 5e), para quem é dono do ator. Abre o menu de efeitos no modo do ator: o que for preenchido ali
 * vale no lugar do módulo para aquele ator.
 */

import { MODULE_ID } from "../constants.mjs";

/** @param {typeof import("../apps/effects-app.mjs").EffectsApp} EffectsApp */
export function registerEffectSheetControls(EffectsApp) {
  Hooks.on("getHeaderControlsActorSheetV2", (app, controls) => {
    const actor = app?.document ?? app?.actor;
    if (actor?.documentName !== "Actor" || !Array.isArray(controls)) return;
    if (controls.some((c) => c?.action === `${MODULE_ID}-effects`)) return;
    controls.push({
      action: `${MODULE_ID}-effects`,
      icon: "fa-solid fa-wand-magic-sparkles",
      label: "NOITE_KARMIC.Effects.ActorControl",
      visible: () => !!actor.isOwner,
      onClick: () => EffectsApp.openFor(actor)
    });
  });
}
