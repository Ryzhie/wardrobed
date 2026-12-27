import { useEffect, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { AiProvider, AiSettings, ConstraintPack, DayKey, DayType, RuleId } from "../types";
import { DAY_KEYS, DAY_LONG, DAY_SHORT, DAY_TYPE_SHORT } from "../lib/date";
import { RULE_META, packRules } from "../lib/packs";
import { AI_PROVIDERS, hasAiKey, maskKey, providerMeta } from "../lib/settings";

const DAY_TYPES: DayType[] = ["formal", "smart", "weekend"];

function nextDayType(current: DayType): DayType {
  const index = DAY_TYPES.indexOf(current);
  return DAY_TYPES[(index + 1) % DAY_TYPES.length];
}

export function SettingsPanel({
  open,
  packs,
  aiSettings,
  onClose,
  onTogglePack,
  onToggleRule,
  onSetWarmthCap,
  onSetScheduleDay,
  onResetPacks,
  onSaveAi,
  onClearAi,
  onResetData,
}: {
  open: boolean;
  packs: ConstraintPack[];
  aiSettings: AiSettings;
  onClose: () => void;
  onTogglePack: (packId: string, enabled: boolean) => void;
  onToggleRule: (packId: string, ruleId: RuleId, enabled: boolean) => void;
  onSetWarmthCap: (packId: string, value: number) => void;
  onSetScheduleDay: (packId: string, day: DayKey, dayType: DayType) => void;
  onResetPacks: () => void;
  onSaveAi: (settings: AiSettings) => void;
  onClearAi: () => void;
  onResetData: () => void;
}) {
  const [provider, setProvider] = useState<AiProvider>(aiSettings.provider);
  const [apiKey, setApiKey] = useState(aiSettings.apiKey);
  const [model, setModel] = useState(aiSettings.model);
  const [baseUrl, setBaseUrl] = useState(aiSettings.baseUrl ?? "");
  const [showKey, setShowKey] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProvider(aiSettings.provider);
    setApiKey(aiSettings.apiKey);
    setModel(aiSettings.model);
    setBaseUrl(aiSettings.baseUrl ?? "");
    setShowKey(false);
    setConfirmReset(false);
  }, [open, aiSettings]);

  useEffect(() => {
    if (!open) return;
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
  }, [open, onClose]);

  if (!open) return null;

  const meta = providerMeta(provider);
  const keySaved = hasAiKey(aiSettings);
  const dirty =
    provider !== aiSettings.provider ||
    apiKey !== aiSettings.apiKey ||
    model !== aiSettings.model ||
    baseUrl !== (aiSettings.baseUrl ?? "");

  function changeProvider(next: AiProvider) {
    const nextMeta = providerMeta(next);
    setProvider(next);
    setModel(nextMeta.defaultModel);
    setBaseUrl(nextMeta.defaultBaseUrl);
  }

  function handleSaveAi() {
    onSaveAi({
      provider,
      apiKey: apiKey.trim(),
      model: model.trim() || meta.defaultModel,
      baseUrl: baseUrl.trim() || meta.defaultBaseUrl,
    });
  }

  function handleClearAi() {
    setApiKey("");
    setModel(meta.defaultModel);
    setBaseUrl(meta.defaultBaseUrl);
    onClearAi();
  }

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="drawer drawer--settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="drawer__head">
          <div>
            <h2 id="settings-title">Rules &amp; settings</h2>
            <p className="drawer__lede">
              Constraint packs shape every pick. Toggle a pack or a single rule and the stylist adapts instantly.
            </p>
          </div>
          <button type="button" className="modal__close modal__close--static" onClick={onClose} aria-label="Close rules and settings">
            <X size={19} aria-hidden />
          </button>
        </header>

        <div className="drawer__body settings-body">
          <section className="settings-section" aria-label="Constraint packs">
            <div className="settings-section__head">
              <h3>
                <Settings2 size={16} aria-hidden /> Constraint packs
              </h3>
              <button type="button" className="btn btn--ghost btn--sm" onClick={onResetPacks}>
                <RotateCcw size={14} aria-hidden /> Reset packs
              </button>
            </div>

            {packs.map((pack) => {
              const rules = packRules(pack);
              return (
                <article
                  key={pack.id}
                  className={`pack-card ${pack.enabled ? "is-enabled" : "is-disabled"}`}
                  data-pack-id={pack.id}
                >
                  <div className="pack-card__head">
                    <div className="pack-card__title">
                      <h4>{pack.name}</h4>
                      <p>{pack.description}</p>
                    </div>
                    <label className="switch" title={pack.enabled ? "Disable pack" : "Enable pack"}>
                      <input
                        type="checkbox"
                        checked={pack.enabled}
                        onChange={(event) => onTogglePack(pack.id, event.target.checked)}
                        aria-label={`${pack.name} pack enabled`}
                        data-pack-toggle={pack.id}
                      />
                      <span className="switch__track" aria-hidden>
                        <span className="switch__thumb" />
                      </span>
                    </label>
                  </div>

                  {pack.enabled && (
                    <div className="pack-card__body">
                      {pack.schedule && (
                        <div className="pack-schedule">
                          <p className="pack-card__label">Weekday schedule</p>
                          <div className="pack-schedule__grid" role="group" aria-label="Weekday schedule">
                            {DAY_KEYS.map((day) => (
                              <button
                                key={day}
                                type="button"
                                className={`schedule-day schedule-day--${pack.schedule?.[day] ?? "weekend"}`}
                                onClick={() =>
                                  onSetScheduleDay(pack.id, day, nextDayType(pack.schedule?.[day] ?? "weekend"))
                                }
                                title={`${DAY_LONG[day]}: ${DAY_TYPE_SHORT[pack.schedule?.[day] ?? "weekend"]} — click to cycle`}
                                aria-label={`${DAY_LONG[day]} is ${DAY_TYPE_SHORT[pack.schedule?.[day] ?? "weekend"]}. Click to change.`}
                                data-schedule-day={day}
                              >
                                <span className="schedule-day__name">{DAY_SHORT[day]}</span>
                                <span className="schedule-day__type">{DAY_TYPE_SHORT[pack.schedule?.[day] ?? "weekend"]}</span>
                              </button>
                            ))}
                          </div>
                          <p className="pack-card__hint">
                            Click a day to cycle Formal → Smart casual → Weekend. Formal and smart days get a dress-code
                            slot; weekend days get home + out.
                          </p>
                        </div>
                      )}

                      <div className="pack-rules">
                        <p className="pack-card__label">Rules</p>
                        {rules.map((ruleId) => {
                          const rule = RULE_META[ruleId];
                          const on = pack.rules[ruleId] === true;
                          return (
                            <label key={ruleId} className="pack-rule">
                              <input
                                type="checkbox"
                                checked={on}
                                onChange={(event) => onToggleRule(pack.id, ruleId, event.target.checked)}
                                data-rule-toggle={`${pack.id}:${ruleId}`}
                              />
                              <span className="pack-rule__text">
                                <strong>{rule.label}</strong>
                                <small>{rule.description}</small>
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      {typeof pack.warmthCap === "number" && pack.rules.warmthCap && (
                        <label className="pack-warmth">
                          <span className="pack-card__label">
                            Warmth cap · <strong>{pack.warmthCap}</strong>
                          </span>
                          <input
                            type="range"
                            min={6}
                            max={20}
                            step={1}
                            value={pack.warmthCap}
                            onChange={(event) => onSetWarmthCap(pack.id, Number(event.target.value))}
                            data-warmth-cap
                          />
                          <span className="pack-card__hint">
                            Combined warmth of the top and visible layers. Lower is stricter; 10 is the default.
                          </span>
                        </label>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </section>

          <section className="settings-section" aria-label="AI settings">
            <div className="settings-section__head">
              <h3>
                <KeyRound size={16} aria-hidden /> AI (optional, bring your own key)
              </h3>
              {keySaved && (
                <span className="chip chip--ink">
                  <ShieldCheck size={13} aria-hidden /> Key saved · {maskKey(aiSettings.apiKey)}
                </span>
              )}
            </div>
            <p className="settings-note">
              <Sparkles size={14} aria-hidden /> The stylist works fully offline with deterministic rules. Add a key
              only if you want AI auto-tagging in Add item and AI outfit captions. Your key is stored in this
              browser&apos;s local storage and requests go straight from your browser to the provider — never to
              Wardrobed&apos;s servers.
            </p>

            <div className="field-row">
              <label className="field">
                <span className="field__label">Provider</span>
                <select value={provider} onChange={(event) => changeProvider(event.target.value as AiProvider)} data-ai-provider>
                  {AI_PROVIDERS.map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field__label">Model</span>
                <input
                  type="text"
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                  placeholder={meta.defaultModel || "model name"}
                  data-ai-model
                />
              </label>
            </div>

            <label className="field">
              <span className="field__label">API key</span>
              <span className="key-field">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={meta.keyHint}
                  autoComplete="off"
                  spellCheck={false}
                  data-ai-key
                />
                <button
                  type="button"
                  className="key-field__toggle"
                  onClick={() => setShowKey((value) => !value)}
                  aria-label={showKey ? "Hide API key" : "Show API key"}
                >
                  {showKey ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
                </button>
              </span>
            </label>

            <label className="field">
              <span className="field__label">
                Base URL <em>({provider === "custom" ? "required" : "optional override"})</em>
              </span>
              <input
                type="text"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder={meta.defaultBaseUrl || "https://your-endpoint/v1"}
                spellCheck={false}
                data-ai-baseurl
              />
            </label>
            <p className="settings-note settings-note--small">{meta.note}</p>

            <div className="settings-actions">
              <button type="button" className="btn btn--primary btn--sm" onClick={handleSaveAi} disabled={!dirty} data-ai-save>
                <Save size={14} aria-hidden /> Save AI settings
              </button>
              {keySaved && (
                <button type="button" className="btn btn--secondary btn--sm" onClick={handleClearAi} data-ai-clear>
                  <Trash2 size={14} aria-hidden /> Remove key
                </button>
              )}
            </div>
          </section>

          <section className="settings-section settings-section--danger" aria-label="Local data">
            <div className="settings-section__head">
              <h3>
                <ShieldCheck size={16} aria-hidden /> Your data
              </h3>
            </div>
            <p className="settings-note">
              Everything — wardrobe edits, laundry, plan, learning and AI settings — is saved in this browser&apos;s
              local storage. Nothing is uploaded. Resetting clears it and restores the demo wardrobe.
            </p>
            <div className="settings-actions">
              {confirmReset ? (
                <>
                  <button type="button" className="btn btn--primary btn--sm" onClick={onResetData} data-reset-confirm>
                    <Check size={14} aria-hidden /> Yes, reset everything
                  </button>
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => setConfirmReset(false)}>
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setConfirmReset(true)} data-reset-data>
                  <RotateCcw size={14} aria-hidden /> Reset local data
                </button>
              )}
            </div>
          </section>
        </div>

        <footer className="drawer__foot">
          <p>Changes apply immediately and are saved on this device.</p>
          <button type="button" className="btn btn--primary btn--full" onClick={onClose}>
            Done
          </button>
        </footer>
      </aside>
    </div>
  );
}
