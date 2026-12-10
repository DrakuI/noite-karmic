[![Downloads](https://img.shields.io/github/downloads/DrakuI/noite-karmic/total?label=downloads&style=for-the-badge)](https://github.com/DrakuI/noite-karmic/releases)
[![Foundry Version](https://img.shields.io/badge/dynamic/json?label=Foundry&query=%24.compatibility.verified&url=https%3A%2F%2Fgithub.com%2FDrakuI%2Fnoite-karmic%2Freleases%2Flatest%2Fdownload%2Fmodule.json&color=orange&style=for-the-badge)](https://foundryvtt.com/packages/noite-karmic)
[![Patreon](https://img.shields.io/badge/Patreon-F96854?logo=patreon&logoColor=white&style=for-the-badge)](https://patreon.com/noiterpg?utm_medium=unknown&utm_source=join_link&utm_campaign=creatorshare_creator&utm_content=copyLink)
[![Discord](https://img.shields.io/badge/Discord-5865F2?logo=discord&logoColor=white&style=for-the-badge)](https://discord.gg/RNTmfrcmUC)

# Noite Karmic

This module introduces a new way to handle dice rolls and determine their outcomes, giving each result greater weight and narrative significance. Currently, it is designed exclusively for D&D 5th Edition on FoundryVTT v14. I plan to make it system-agnostic amap.

It brings greater nuance and meaning to dice rolls, enhances immersion in the results, and gives the DM more tools to shape the narrative around the outcome of each action. It reduces the ambiguity surrounding what a player can reasonably achieve, establishing clearer boundaries that allow them to better understand and take ownership of their own outcomes.

## How Does It Work?

The entire process is handled computationally. To make the system easier to understand, I'll use a more tangible analogy to explain its mechanics: two d20 dice, an **ability dice** and a **prof dice**.

### 1. Outcome Spectrum

These are the usual results when you roll a die: **Yes**; **Yes, and**; **No**; **No, and**. I suggest adding **No, but** and **Yes, but**, along with additional **and+** results.

Rather than treating every roll as a simple success or failure, this system introduces a broader spectrum of possible outcomes:

| Outcome | Meaning |
|---|---|
| **No, and...** | You fail and suffer an additional consequence. |
| **No** | You fail. |
| **No, but...** | You fail, but gain a minor compensation. |
| **Maybe** | Before the Roll. |
| **Yes, but...** | You succeed, but at a minor cost. |
| **Yes** | You succeed. |
| **Yes, and...** | You succeed and gain an additional benefit. |

#### Rolling

Following the two-d20 analogy, one die represents your proficiency, and the other represents your ability:

- If the ability die rolls a 20, you receive a **Yang** result. If it rolls a 1, you receive a **Yin** result. Any other result has no additional effect.
  - **No, but:** If you fail a check with a Yang result, you still fail to accomplish your intended action, but receive a minor compensation.
  - If you succeed with a Yin result, you accomplish your intended action, but pay a minor price.
- When your prof die rolls a natural 20, any ability die result other than Yang is treated as neutral. The same principle applies to a natural 1, where any ability die result other than Yin is neutral.
- A natural 20 or 1 on the prof die grants a **Minor Effect**. If the ability die also rolls the corresponding critical result, 20 (Yin) or 1 (Yang), the result becomes a **Major Effect**.

In other words, the ability die introduces additional narrative consequences, while matching critical results unlock more powerful effects for your narrative and justice.

#### Critical Effects (Yang or Yin)

When you obtain a critical result (Yang or Yin), you may exchange its additional effect for a simple condition.

Available conditions include:

> Disarm, Grapple, Push, Pull, Knock Prone, apply Bleeding, Deafness, Reduce Movement, Reduce Defense.

The condition doesn't last long, but it can be ended earlier if the target spends an action to do so.

The same effects can also be achieved through an action that deals no damage. Simply succeed on the appropriate check to apply the desired condition.

#### Minor Effects (Natural 20 or Natural 1)

A Minor Effect grants access to the same effects available through a critical result, but with fewer restrictions.

You may instead apply more significant conditions, such as:

> Exhaustion, Stunned, Incapacitated, Blinded, and others.

These conditions last until the end of the encounter or until they are treated.

#### Major Effects (Natural 20 + Yin / Natural 1 + Yang)

You have achieved a decisive advantage, shifting the scene in your favor.

At this point, your action can have a much greater impact on the narrative. Use this opportunity freely to enhance the scene, introduce dramatic developments, or turn the situation around.

The possibilities are almost unrestricted, and you naturally retain access to all the effects available through previous critical tiers.

Major Effects are ultimately subject to the DM's approval, as their impact depends heavily on the current scene and narrative context.

A decisive advantage can completely settle an easy confrontation, while in a more challenging encounter, it may simply tip the scales in your favor.

The outcome should always reflect the circumstances of the scene. A Major Effect is not a license to bypass the DM's judgment, but an opportunity to create a meaningful and decisive narrative moment.

### 2. A More Reliable Baseline (Prof Die)

Your die is weighted. As your character gains levels, the average value of that weighting increases as well.

The resulting probability distribution follows a bell-shaped curve, an approach also found in several other dice systems.

This means character progression is reflected more consistently in the probability of success, rather than being overshadowed by the inherent randomness of a flat d20. In fact, every level improves you rather than making you wait for the next proficiency bonus increase.

Also, the two d20s are just a way to explain it. Since it's all calculated in scripts, each result has its own odds, and you can customize them in the module settings too.

### 3. Making Modifiers Matter

Because the system doesn't rely on easily accumulated flat modifiers, individual modifiers become more meaningful.

Defensive values and difficulty thresholds gain greater weight in determining outcomes, rather than being overwhelmed by random fluctuations, and won't be affected by modifier inflation.

## Why Change the Traditional d20 System?

A standard d20 is entirely random, which creates a somewhat game-like feeling at the table, nothing wrong with it, i just suggesting a different perspective. There are a few notable consequences to the normal aproach nothing is perfect, but I'm going to give you two:

- **The 5% problem:** There is always a 5% chance of rolling a natural 1, regardless of whether your character is the greatest expert in that particular skill. Likewise, there is always a 5% chance of rolling a natural 20.
- **Outcome inflation:** As characters level up, the same difficulty checks become progressively easier, sometimes without the DM consciously adjusting for that progression. This can gradually distort the intended difficulty of encounters and challenges.

This module proposes a more grounded approach, embracing a broader spectrum of outcomes and a more nuanced perspective on success and failure.

All of this comes from NOITE, my TRPG system. It offers this and so many more new perspectives that can change the way you play. You can find more information about it or my modules on my [Patreon](https://www.patreon.com/c/noiterpg) or [Discord](https://discord.gg/RNTmfrcmUC). It's free :).

## API

```js
const api = game.modules.get("noite-karmic").api;

api.simulador({ score: 16, nivel: 5, tipo: "proficiente", adv: 2, dis: 0 });
api.distribution({ score: 16, nivel: 5, tipo: "especialista" });
api.resultOf(roll);
api.constants();
api.rolagens();
api.efeitos(actor);
api.primeiroDado();
api.dadoEscondido();
api.tocarEfeito(3, actor);
api.rodarEfeito(3, actor);
```

Effect macros get `actor`, `token`, `speaker` and `noiteKarmic` (`level`, `name`, `messageId`, `test`).
