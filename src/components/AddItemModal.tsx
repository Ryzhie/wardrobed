import { useEffect, useMemo, useState } from "react";
import { ImagePlus, Plus, Sparkles, Wand2, X } from "lucide-react";
import type {
  AiSettings,
  Category,
  ColorFamily,
  Fabric,
  Fit,
  Formality,
  Item,
  ItemContext,
  Neckline,
  Pattern,
  StyleTag,
  Subcategory,
  UniformRole,
} from "../types";
import {
  COLOR_META,
  FABRIC_LABELS,
  FIT_LABELS,
  NECKLINE_LABELS,
  PATTERN_LABELS,
  STYLE_LABELS,
  SUBCATEGORY_LABELS,
} from "../data/items";
import { aiAutoTag, AiError } from "../lib/ai";
import { extractGarmentColor, removeBackgroundHeuristic, resizeImageFile } from "../lib/imageTools";
import { hasAiKey } from "../lib/settings";
import { CONDITION_LABELS, type V2Item } from "./v2";
import { ItemImage } from "./ItemImage";

const CONDITION_OPTIONS: Array<NonNullable<V2Item["condition"]>> = ["like-new", "good", "worn"];
const USE_TYPE_OPTIONS: Array<NonNullable<V2Item["useType"]>> = ["everyday", "occasional"];

const SUBCATEGORIES: Record<Category, Subcategory[]> = {
  top: ["shirt", "polo", "jumper", "sweatshirt", "tshirt", "longsleeve"],
  bottom: ["trousers", "jeans", "joggers", "shorts"],
  layer: ["jacket", "puffer", "hoodie", "trackjacket"],
  accessory: ["tie"],
};

const CATEGORY_OPTIONS: Array<{ value: Category; label: string }> = [
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "layer", label: "Layer" },
  { value: "accessory", label: "Accessory" },
];

const FORMALITY_OPTIONS: Array<{ value: Formality; label: string }> = [
  { value: "formal", label: "Formal" },
  { value: "smart", label: "Smart casual" },
  { value: "casual", label: "Casual" },
];

const PATTERN_OPTIONS: Pattern[] = ["plain", "check", "stripe", "graphic", "texture", "colourblock", "camo", "speckle", "watercolour"];

const FIT_OPTIONS: Fit[] = ["tailored", "straight", "relaxed", "wide", "baggy", "boxy", "regular"];
const FABRIC_OPTIONS: Fabric[] = [
  "poplin",
  "oxford",
  "knit",
  "rib-knit",
  "waffle-knit",
  "fleece",
  "jersey",
  "twill",
  "denim",
  "chino",
  "nylon",
  "terry",
  "poly",
];
const STYLE_OPTIONS: StyleTag[] = [
  "classic",
  "minimal",
  "smart",
  "preppy",
  "heritage",
  "street",
  "sport",
  "lounge",
  "graphic",
  "utility",
  "statement",
];
const NECKLINE_OPTIONS: Neckline[] = [
  "collar",
  "polo",
  "crew",
  "quarter-zip",
  "henley",
  "hood",
  "stand-collar",
  "none",
];

const CONTEXT_OPTIONS: Array<{ value: ItemContext; label: string; hint: string }> = [
  { value: "home", label: "Home", hint: "Casual days around the house" },
  { value: "out", label: "Out", hint: "Casual trips and weekends out" },
  { value: "dress", label: "Dress code", hint: "Weekday dress-code slot (uniform or smart casual)" },
];

function defaultsFor(subcategory: Subcategory): {
  fit: Fit;
  fabric: Fabric;
  neckline: Neckline;
  style: StyleTag;
} {
  const neckline: Neckline =
    subcategory === "shirt"
      ? "collar"
      : subcategory === "polo"
        ? "polo"
        : subcategory === "hoodie"
          ? "hood"
          : ["trackjacket", "jacket", "puffer"].includes(subcategory)
            ? "stand-collar"
            : ["tie", "trousers", "jeans", "joggers", "shorts"].includes(subcategory)
              ? "none"
              : "crew";
  const fabric: Fabric =
    subcategory === "shirt"
      ? "poplin"
      : ["polo", "jumper"].includes(subcategory)
        ? "knit"
        : ["sweatshirt", "joggers", "hoodie"].includes(subcategory)
          ? "fleece"
          : ["tshirt", "longsleeve"].includes(subcategory)
            ? "jersey"
            : subcategory === "trousers"
              ? "twill"
              : subcategory === "jeans"
                ? "denim"
                : subcategory === "shorts"
                  ? "chino"
                  : subcategory === "puffer"
                    ? "nylon"
                    : ["jacket", "trackjacket", "tie"].includes(subcategory)
                      ? "poly"
                      : "jersey";
  const fit: Fit =
    subcategory === "trousers" || subcategory === "jeans"
      ? "straight"
      : subcategory === "joggers"
        ? "relaxed"
        : "regular";
  const style: StyleTag =
    subcategory === "tie"
      ? "classic"
      : ["shirt", "trousers", "polo", "jumper"].includes(subcategory)
        ? "smart"
        : ["hoodie", "joggers", "sweatshirt", "trackjacket"].includes(subcategory)
          ? "lounge"
          : ["tshirt", "longsleeve"].includes(subcategory)
            ? "minimal"
            : "classic";
  return { fit, fabric, neckline, style };
}

function canFormalRole(category: Category, subcategory: Subcategory): boolean {
  return (
    (category === "top" && subcategory === "shirt") ||
    (category === "bottom" && subcategory === "trousers") ||
    (category === "accessory" && subcategory === "tie")
  );
}

function canSmartRole(category: Category, subcategory: Subcategory): boolean {
  return (
    (category === "top" && ["shirt", "polo", "jumper"].includes(subcategory)) ||
    (category === "bottom" && subcategory === "trousers") ||
    category === "layer"
  );
}

function canSmartCasual(category: Category, subcategory: Subcategory): boolean {
  return (
    (category === "top" && ["shirt", "polo", "jumper"].includes(subcategory)) ||
    (category === "bottom" && ["trousers", "jeans"].includes(subcategory)) ||
    (category === "layer" && !["hoodie", "trackjacket"].includes(subcategory))
  );
}

export function AddItemModal({
  aiSettings,
  onClose,
  onAdd,
}: {
  aiSettings: AiSettings;
  onClose: () => void;
  onAdd: (item: Item) => void;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("top");
  const [subcategory, setSubcategory] = useState<Subcategory>("shirt");
  const [color, setColor] = useState<ColorFamily>("navy");
  const [formality, setFormality] = useState<Formality>("smart");
  const [fit, setFit] = useState<Fit>("regular");
  const [fabric, setFabric] = useState<Fabric>("poplin");
  const [styleTag, setStyleTag] = useState<StyleTag>("smart");
  const [neckline, setNeckline] = useState<Neckline>("collar");
  const [pattern, setPattern] = useState<Pattern>("plain");
  const [uniformFormal, setUniformFormal] = useState(false);
  const [uniformSmart, setUniformSmart] = useState(false);
  const [smartCasual, setSmartCasual] = useState(false);
  const [contexts, setContexts] = useState<ItemContext[]>(["home", "out"]);
  const [useType, setUseType] = useState<NonNullable<V2Item["useType"]>>("everyday");
  const [condition, setCondition] = useState<NonNullable<V2Item["condition"]>>("good");
  const [quantity, setQuantity] = useState(1);
  const [warmth, setWarmth] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [note, setNote] = useState("");
  const [image, setImage] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const aiReady = hasAiKey(aiSettings);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const allowFormal = canFormalRole(category, subcategory);
  const allowSmart = canSmartRole(category, subcategory);
  const allowSmartCasual = canSmartCasual(category, subcategory);

  function applyDefaults(nextCategory: Category, nextSubcategory: Subcategory) {
    const defaults = defaultsFor(nextSubcategory);
    setFit(defaults.fit);
    setFabric(defaults.fabric);
    setNeckline(defaults.neckline);
    setStyleTag(defaults.style);
    if (!canFormalRole(nextCategory, nextSubcategory)) setUniformFormal(false);
    if (!canSmartRole(nextCategory, nextSubcategory)) setUniformSmart(false);
    if (!canSmartCasual(nextCategory, nextSubcategory)) setSmartCasual(false);
  }

  function changeCategory(next: Category) {
    setCategory(next);
    const first = SUBCATEGORIES[next][0];
    setSubcategory(first);
    applyDefaults(next, first);
  }

  function changeSubcategory(next: Subcategory) {
    setSubcategory(next);
    applyDefaults(category, next);
  }

  function syncDressContext(nextFormal: boolean, nextSmart: boolean, nextSmartCasual: boolean) {
    if (nextFormal || nextSmart || nextSmartCasual) {
      setContexts((prev) => (prev.includes("dress") ? prev : [...prev, "dress"]));
    } else {
      setContexts((prev) => prev.filter((x) => x !== "dress"));
    }
  }

  function changeUniformRole(kind: UniformRole, checked: boolean) {
    const nextFormal = kind === "formal" ? checked : uniformFormal;
    const nextSmart = kind === "smart" ? checked : uniformSmart;
    if (kind === "formal") setUniformFormal(checked);
    else setUniformSmart(checked);
    syncDressContext(nextFormal, nextSmart, smartCasual);
  }

  function changeSmartCasual(checked: boolean) {
    setSmartCasual(checked);
    syncDressContext(uniformFormal, uniformSmart, checked);
  }

  function toggleContext(context: ItemContext) {
    setContexts((prev) =>
      prev.includes(context) ? prev.filter((x) => x !== context) : [...prev, context],
    );
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setImageNote(null);
    setAiNote(null);
    setImageBusy(true);
    try {
      const resized = await resizeImageFile(file);
      let processed = resized;
      let noteParts: string[] = [];
      try {
        const cutout = await removeBackgroundHeuristic(resized);
        if (cutout !== resized) {
          processed = cutout;
          noteParts.push("background removed");
        }
      } catch {
        // best effort — keep the resized photo
      }
      try {
        const detected = await extractGarmentColor(processed);
        setColor(detected.color);
        noteParts.push(`colour detected: ${COLOR_META[detected.color].label}`);
      } catch {
        // best effort — colour stays as picked
      }
      setImage(processed);
      setImageNote(noteParts.length > 0 ? noteParts.join(" · ") : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that image.");
    } finally {
      setImageBusy(false);
    }
  }

  async function handleAutoTag() {
    if (!image || !aiReady || aiBusy) return;
    setError(null);
    setAiNote(null);
    setAiBusy(true);
    try {
      const tags = await aiAutoTag(aiSettings, image, name.trim());
      if (tags.category && tags.subcategory && SUBCATEGORIES[tags.category].includes(tags.subcategory)) {
        setCategory(tags.category);
        setSubcategory(tags.subcategory);
      } else if (tags.category) {
        setCategory(tags.category);
        setSubcategory(SUBCATEGORIES[tags.category][0]);
      }
      if (tags.name) setName(tags.name);
      if (tags.color) setColor(tags.color);
      if (tags.formality) setFormality(tags.formality);
      if (tags.fit) setFit(tags.fit);
      if (tags.fabric) setFabric(tags.fabric);
      if (tags.style) setStyleTag(tags.style);
      if (tags.neckline) setNeckline(tags.neckline);
      if (tags.pattern) setPattern(tags.pattern);
      if (tags.warmth) setWarmth(tags.warmth);
      if (tags.note) setNote(tags.note);
      setAiNote("Tags filled in from the photo — check them before adding.");
    } catch (err) {
      setError(err instanceof AiError ? err.message : "Auto-tagging failed — fill the fields in by hand.");
    } finally {
      setAiBusy(false);
    }
  }

  const previewItem: V2Item = useMemo(
    () => ({
      id: "preview",
      n: 0,
      name: name.trim() || "New wardrobe piece",
      shortName: name.trim() || "New piece",
      image,
      category,
      subcategory,
      color,
      colorLabel: COLOR_META[color].label,
      colorHex: COLOR_META[color].hex,
      pattern,
      formality,
      uniform: [...(allowFormal && uniformFormal ? (["formal"] as UniformRole[]) : []), ...(allowSmart && uniformSmart ? (["smart"] as UniformRole[]) : [])],
      smartCasual: allowSmartCasual && smartCasual,
      contexts,
      useType,
      condition,
      quantity,
      warmth,
      fit,
      fabric,
      style: [styleTag],
      neckline,
      note: note.trim(),
      tags: ["custom"],
      custom: true,
    }),
    [name, image, category, subcategory, color, pattern, formality, allowFormal, uniformFormal, allowSmart, uniformSmart, allowSmartCasual, smartCasual, contexts, useType, condition, quantity, warmth, fit, fabric, styleTag, neckline, note],
  );

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the piece a name first.");
      return;
    }
    const uniform: UniformRole[] = [];
    if (allowFormal && uniformFormal) uniform.push("formal");
    if (allowSmart && uniformSmart) uniform.push("smart");
    const inSmartCasual = allowSmartCasual && smartCasual;
    const resolvedContexts: ItemContext[] =
      uniform.length > 0 || inSmartCasual
        ? ["dress", ...contexts.filter((x) => x !== "dress")]
        : contexts.length
          ? contexts
          : ["home", "out"];
    const item: V2Item = {
      id: `custom-${Date.now()}`,
      n: 0,
      name: trimmed,
      shortName: trimmed.length > 28 ? `${trimmed.slice(0, 26)}…` : trimmed,
      image,
      category,
      subcategory,
      color,
      colorLabel: COLOR_META[color].label,
      colorHex: COLOR_META[color].hex,
      pattern,
      formality,
      uniform,
      smartCasual: inSmartCasual,
      contexts: resolvedContexts,
      useType,
      condition,
      quantity,
      warmth,
      fit,
      fabric,
      style: [styleTag],
      neckline,
      formalTrouser: category === "bottom" && subcategory === "trousers" && uniform.length > 0,
      collaredShirt: category === "top" && subcategory === "shirt" && uniform.length > 0,
      smartCasualTop: category === "top" && ["shirt", "polo", "jumper"].includes(subcategory) && uniform.includes("smart"),
      tie: category === "accessory" && subcategory === "tie",
      outerwear: category === "layer",
      note: note.trim() || "Added by you. Clean and ready for outfit picks.",
      tags: ["custom"],
      custom: true,
    };
    onAdd(item);
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="modal add-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button type="button" className="modal__close" onClick={onClose} aria-label="Close add item form">
          <X size={19} aria-hidden />
        </button>

        <div className="add-modal__preview">
          <div className="add-modal__preview-tile">
            <ItemImage item={previewItem} className="add-modal__preview-img" showPlaceholderLabel />
          </div>
          <p className="add-modal__preview-note">
            No photo? That&apos;s fine — Wardrobed will show a clean colour tile until you add one.
          </p>
          {image && (
            <button
              type="button"
              className="btn btn--secondary btn--sm add-modal__ai-btn"
              onClick={handleAutoTag}
              disabled={!aiReady || aiBusy}
              title={aiReady ? "Ask your AI provider to tag this photo" : "Add an API key in Rules & settings to auto-tag"}
              data-ai-autotag
            >
              <Wand2 size={14} aria-hidden /> {aiBusy ? "Tagging…" : "Auto-tag with AI"}
            </button>
          )}
          {image && !aiReady && (
            <p className="add-modal__preview-note add-modal__preview-note--ai">
              <Sparkles size={13} aria-hidden /> Auto-tagging is optional — add your own API key in Rules &amp;
              settings. Colour and background removal work without one.
            </p>
          )}
          {aiNote && <p className="add-modal__preview-note add-modal__preview-note--ok">{aiNote}</p>}
        </div>

        <form className="add-modal__form" onSubmit={handleSubmit}>
          <h2 id="add-modal-title">Add a piece</h2>
          <p className="add-modal__lede">
            Add shoes, a belt, a new jumper — anything missing. Uniform roles control whether it appears in School
            uniform picks; Smart casual adds it to the smart-casual pool; everything else joins the casual pool for
            home and out.
          </p>

          <label className="field">
            <span className="field__label">Name</span>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Black leather belt"
              autoFocus
            />
          </label>

          <div className="field-row">
            <label className="field">
              <span className="field__label">Category</span>
              <select value={category} onChange={(event) => changeCategory(event.target.value as Category)}>
                {CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Type</span>
              <select value={subcategory} onChange={(event) => changeSubcategory(event.target.value as Subcategory)}>
                {SUBCATEGORIES[category].map((sub) => (
                  <option key={sub} value={sub}>{SUBCATEGORY_LABELS[sub]}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="field-row">
            <label className="field">
              <span className="field__label">Colour</span>
              <select value={color} onChange={(event) => setColor(event.target.value as ColorFamily)}>
                {(Object.keys(COLOR_META) as ColorFamily[]).map((key) => (
                  <option key={key} value={key}>{COLOR_META[key].label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Formality</span>
              <select value={formality} onChange={(event) => setFormality(event.target.value as Formality)}>
                {FORMALITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="field-row">
            <label className="field">
              <span className="field__label">Pattern</span>
              <select value={pattern} onChange={(event) => setPattern(event.target.value as Pattern)}>
                {PATTERN_OPTIONS.map((option) => (
                  <option key={option} value={option}>{PATTERN_LABELS[option]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Fit</span>
              <select value={fit} onChange={(event) => setFit(event.target.value as Fit)}>
                {FIT_OPTIONS.map((option) => (
                  <option key={option} value={option}>{FIT_LABELS[option]}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="field-row">
            <label className="field">
              <span className="field__label">Fabric</span>
              <select value={fabric} onChange={(event) => setFabric(event.target.value as Fabric)}>
                {FABRIC_OPTIONS.map((option) => (
                  <option key={option} value={option}>{FABRIC_LABELS[option]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Style</span>
              <select value={styleTag} onChange={(event) => setStyleTag(event.target.value as StyleTag)}>
                {STYLE_OPTIONS.map((option) => (
                  <option key={option} value={option}>{STYLE_LABELS[option]}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="field">
            <span className="field__label">Neckline</span>
            <select value={neckline} onChange={(event) => setNeckline(event.target.value as Neckline)}>
              {NECKLINE_OPTIONS.map((option) => (
                <option key={option} value={option}>{NECKLINE_LABELS[option]}</option>
              ))}
            </select>
          </label>

          <fieldset className="field field--fieldset">
            <legend className="field__label">Constraint pack roles</legend>
            <p className="add-modal__hint">
              Optional. Roles only matter while the matching pack is enabled in Rules &amp; settings.
            </p>
            <label className={`check-field ${!allowFormal ? "is-disabled" : ""}`}>
              <input
                type="checkbox"
                checked={allowFormal && uniformFormal}
                disabled={!allowFormal}
                onChange={(event) => changeUniformRole("formal", event.target.checked)}
              />
              <span>
                <strong>Uniform-safe · formal role</strong>
                <small>Formal trousers, collared shirt or tie for School uniform formal days</small>
              </span>
            </label>
            <label className={`check-field ${!allowSmart ? "is-disabled" : ""}`}>
              <input
                type="checkbox"
                checked={allowSmart && uniformSmart}
                disabled={!allowSmart}
                onChange={(event) => changeUniformRole("smart", event.target.checked)}
              />
              <span>
                <strong>Uniform-safe · smart role</strong>
                <small>Smart trousers, collared shirt, polo, jumper or layer for School uniform smart days</small>
              </span>
            </label>
            <label className={`check-field ${!allowSmartCasual ? "is-disabled" : ""}`}>
              <input
                type="checkbox"
                checked={allowSmartCasual && smartCasual}
                disabled={!allowSmartCasual}
                onChange={(event) => changeSmartCasual(event.target.checked)}
              />
              <span>
                <strong>Smart casual pool</strong>
                <small>Smart tops, smart bottoms or smart layers for the Smart casual pack</small>
              </span>
            </label>
          </fieldset>

          <fieldset className="field field--fieldset">
            <legend className="field__label">Contexts</legend>
            <p className="add-modal__hint">
              Where does it get worn? Dress-code roles add the dress-code context automatically.
            </p>
            {CONTEXT_OPTIONS.map((option) => {
              const locked =
                option.value === "dress" && (uniformFormal || uniformSmart || smartCasual);
              return (
                <label className={`check-field ${locked ? "is-disabled" : ""}`} key={option.value}>
                  <input
                    type="checkbox"
                    checked={locked || contexts.includes(option.value)}
                    disabled={locked}
                    onChange={() => toggleContext(option.value)}
                  />
                  <span>
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </span>
                </label>
              );
            })}
          </fieldset>

          <div className="field-row">
            <label className="field">
              <span className="field__label">Use type</span>
              <select value={useType} onChange={(event) => setUseType(event.target.value as NonNullable<V2Item["useType"]>)}>
                {USE_TYPE_OPTIONS.map((option) => (
                  <option key={option} value={option}>{option === "everyday" ? "Everyday" : "Occasional"}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Condition</span>
              <select value={condition} onChange={(event) => setCondition(event.target.value as NonNullable<V2Item["condition"]>)}>
                {CONDITION_OPTIONS.map((option) => (
                  <option key={option} value={option}>{CONDITION_LABELS[option]}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="field">
            <span className="field__label">Quantity <em>(if you own more than one)</em></span>
            <input
              type="number"
              min={1}
              max={20}
              value={quantity}
              onChange={(event) => setQuantity(Math.max(1, Math.min(20, Number(event.target.value) || 1)))}
            />
          </label>

          <label className="field">
            <span className="field__label">Warmth · {warmth}/5</span>
            <input
              type="range"
              min={1}
              max={5}
              step={1}
              value={warmth}
              onChange={(event) => setWarmth(Number(event.target.value) as 1 | 2 | 3 | 4 | 5)}
            />
          </label>

          <label className="field">
            <span className="field__label">Note <em>(optional)</em></span>
            <textarea
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Fit, styling idea, where it came from…"
            />
          </label>

          <label className="field">
            <span className="field__label">Photo <em>(optional)</em></span>
            <span className="file-field">
              <ImagePlus size={17} aria-hidden />
              <span>{imageBusy ? "Preparing image…" : image ? "Replace photo" : "Upload a transparent PNG or a photo"}</span>
              <input
                type="file"
                accept="image/*"
                onChange={(event) => handleFile(event.target.files?.[0])}
              />
            </span>
          </label>
          {imageNote && <p className="add-modal__hint add-modal__hint--ok">{imageNote}</p>}

          {error && <p className="form-error">{error}</p>}

          <div className="add-modal__actions">
            <button type="button" className="btn btn--secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={imageBusy}>
              <Plus size={16} aria-hidden /> Add to wardrobe
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
