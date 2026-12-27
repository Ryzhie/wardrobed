import type { LearningProfile, Preset } from "../types";

/**
 * Pretrained stylist priors.
 *
 * A brand-new visitor gets good picks immediately: the deterministic engine
 * already scores colour, style, weather and rotation, and these small priors
 * nudge it toward the pairings that read best on the demo wardrobe. They are
 * ordinary learning-profile values (capped at ±8 by learningBonus), so the
 * user's own wear / pick / edit / shuffle signals gradually decay and replace
 * them — no AI key, no account, no network call.
 */
export const PRETRAINED_LEARNING: LearningProfile = {
  itemAffinity: {
    "01": 1.0,
    "10": 1.0,
    "04": 0.8,
    "15": 0.8,
    "06": 0.6,
    "07": 0.5,
    "08": 0.5,
    "13": 0.5,
    "18": 0.4,
    "11": 0.4,
    "05": 0.4,
    "09": 0.3,
    "02": 0.3,
    "03": 0.3,
    "16": 0.3,
    "17": 0.2,
    "12": 0.2,
    "14": 0.2,
  },
  pairAffinity: {
    "01|10": 1.2,
    "04|15": 1.2,
    "05|15": 1.0,
    "06|15": 1.0,
    "01|11": 0.8,
    "02|10": 0.8,
    "03|10": 0.8,
    "03|13": 0.8,
    "05|13": 0.8,
    "06|13": 0.8,
    "04|11": 0.6,
    "05|11": 0.6,
    "06|11": 0.6,
    "01|14": 0.6,
    "02|14": 0.5,
    "03|14": 0.5,
    "01|10|09": 0.8,
    "04|15|18": 0.8,
    "05|15|08": 0.8,
    "06|15|08": 0.6,
  },
  colorPairAffinity: {
    "blue+white": 0.8,
    "navy+white": 0.8,
    "beige+navy": 0.6,
    "black+white": 0.6,
    "blue+black": 0.5,
    "beige+black": 0.5,
    "grey+navy": 0.5,
    "blue+grey": 0.4,
    "navy+sage": 0.4,
    "beige+blue": 0.4,
  },
  layerAffinity: {
    "18": 0.6,
    "08": 0.5,
    "07": 0.4,
    "09": 0.3,
    "06": 0.3,
  },
  categoryAffinity: {
    top: 0.3,
    bottom: 0.3,
    layer: 0.2,
    tie: 0.1,
  },
  updatedAt: "pretrained",
  events: 0,
};

export function pretrainedLearning(): LearningProfile {
  return {
    itemAffinity: { ...PRETRAINED_LEARNING.itemAffinity },
    pairAffinity: { ...PRETRAINED_LEARNING.pairAffinity },
    colorPairAffinity: { ...PRETRAINED_LEARNING.colorPairAffinity },
    layerAffinity: { ...PRETRAINED_LEARNING.layerAffinity },
    categoryAffinity: { ...PRETRAINED_LEARNING.categoryAffinity },
    updatedAt: PRETRAINED_LEARNING.updatedAt,
    events: 0,
  };
}

/** Starter presets so a new visitor can apply a complete look in one tap. */
export function starterPresets(): Preset[] {
  const createdAt = "2026-01-01T00:00:00.000Z";
  return [
    {
      id: "preset-starter-weekend",
      name: "Weekend classic",
      topId: "01",
      bottomId: "10",
      layerIds: ["09"],
      slot: "out",
      createdAt,
    },
    {
      id: "preset-starter-home",
      name: "Home comfort",
      topId: "02",
      bottomId: "12",
      layerIds: ["07"],
      slot: "home",
      createdAt,
    },
    {
      id: "preset-starter-smart",
      name: "Smart casual",
      topId: "05",
      bottomId: "15",
      layerIds: ["08"],
      slot: "dress",
      createdAt,
    },
    {
      id: "preset-starter-formal",
      name: "Formal",
      topId: "04",
      bottomId: "15",
      layerIds: ["18"],
      accessoryId: "16",
      slot: "dress",
      createdAt,
    },
  ];
}
