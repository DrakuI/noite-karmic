/**
 * Som dos efeitos: tocar um arquivo uma vez no canal de interface, com o volume deste cliente, e carregar os
 * sons do módulo antes do primeiro uso.
 */

import { EFFECT_SOUNDS, MODULE_ID } from "../constants.mjs";
import { getEffectSound, getSoundVolume } from "../settings.mjs";

/**
 * Toca um arquivo de áudio uma vez, neste cliente, no canal de interface.
 * @param {string} src
 * @param {number} [volume]  Entre 0 e 1; padrão: o volume configurado neste cliente.
 * @returns {Promise<foundry.audio.Sound|null>}
 */
export async function playEffectSound(src, volume = getSoundVolume()) {
  if (!src || !(volume > 0)) return null;
  try {
    return (await foundry.audio.AudioHelper.play({ src, volume, loop: false }, false)) ?? null;
  } catch (err) {
    console.warn(`${MODULE_ID} | could not play ${src}`, err);
    return null;
  }
}

/** Carrega os sons do módulo para tocarem sem atraso (os dos atores carregam no primeiro uso). */
export function preloadEffectSounds() {
  for (const level of Object.keys(EFFECT_SOUNDS)) {
    const src = getEffectSound(level);
    if (src) foundry.audio.AudioHelper.preloadSound(src).catch(() => {});
  }
}
