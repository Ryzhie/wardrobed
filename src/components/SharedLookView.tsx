import { useMemo } from "react";
import { ArrowRight, Check, Link2Off, Shirt, SlidersHorizontal, Sparkles, Thermometer } from "lucide-react";
import { BASE_ITEMS } from "../data/items";
import { DAY_TYPE_SHORT, slotLabel, weatherLabel } from "../lib/date";
import {
  decodeSharedLook,
  resolveSharedItems,
  sharedLookCheckMax,
  sharedLookCheckTotal,
  sharedLookPassed,
  sharedLookToOutfit,
  type SharedLook,
  type SharedLookRole,
} from "../lib/share";
import { LookMannequin } from "./LookMannequin";

const ROLE_LABELS: Record<SharedLookRole, string> = {
  top: "Top",
  bottom: "Bottom",
  layer: "Layer",
  tie: "Tie",
};

function cleanDemoHref(): string {
  if (typeof window === "undefined") return "/";
  const url = new URL(window.location.href);
  url.searchParams.delete("look");
  url.hash = "";
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? `?${search}` : ""}` || "/";
}

function slotTone(look: SharedLook): string {
  if (look.slot === "home") return "home";
  if (look.slot === "out") return "weekend";
  return look.dayType === "formal" ? "formal" : "smart";
}

function stylingChips(look: SharedLook): Array<{ key: string; label: string }> {
  const chips: Array<{ key: string; label: string }> = [];
  for (const entry of look.items) {
    const styling = look.styling?.[entry.id];
    if (!styling) continue;
    if (styling.sleeves === "rolled") chips.push({ key: `${entry.id}-sleeves`, label: "Sleeves rolled" });
    if (styling.tuck === "in") chips.push({ key: `${entry.id}-tuck`, label: "Tucked in" });
    if (styling.zip === "open") {
      chips.push({ key: `${entry.id}-zip`, label: entry.subcategory === "jacket" ? "Open front" : "Zip open" });
    }
  }
  return chips;
}

function SharedLookCard({ look, openHref }: { look: SharedLook; openHref: string }) {
  const resolved = useMemo(() => resolveSharedItems(look, BASE_ITEMS), [look]);
  const outfit = useMemo(() => sharedLookToOutfit(look), [look]);
  const hasMannequin = look.items.some((entry) => entry.role === "top") && look.items.some((entry) => entry.role === "bottom");
  const total = sharedLookCheckTotal(look);
  const max = sharedLookCheckMax(look);
  const passed = sharedLookPassed(look);
  const styling = stylingChips(look);
  const slotText = slotLabel(look.slot, look.dressPack ?? "uniform");
  const dayText = DAY_TYPE_SHORT[look.dayType];
  const weatherText = weatherLabel(look.weather);

  return (
    <article className="shared-look" data-shared-look>
      <div className="shared-look__stage">
        {hasMannequin ? (
          <LookMannequin outfit={outfit} items={resolved} size="hero" loading="eager" />
        ) : (
          <div
            className="shared-look__stage-fallback"
            role="img"
            aria-label={`Look pieces: ${look.items.map((entry) => entry.name).join(", ")}`}
          >
            {look.items.map((entry, index) => (
              <div key={`${entry.id}-${index}`} className="shared-look__fallback-piece">
                <span className="shared-look__fallback-swatch" style={{ background: entry.colorHex }} aria-hidden />
                <span>{entry.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="shared-look__body">
        <div className="shared-look__meta">
          <span className={`badge badge--${slotTone(look)}`}>{slotText}</span>
          <span className="badge badge--weekend">{dayText}</span>
          <span className="badge badge--weather">{weatherText}</span>
          {look.inner && (
            <span className="style-chip style-chip--thermal">
              <Thermometer size={13} aria-hidden /> {look.inner === "vest" ? "Vest" : "Thermal"}
            </span>
          )}
          <span className="score-pill shared-look__score">
            <Sparkles size={12} aria-hidden /> {look.score}% match
          </span>
        </div>

        <h2 className="shared-look__title">{look.title}</h2>

        <div className="shared-look__pieces" aria-label="Pieces in this look">
          {look.items.map((entry, index) => (
            <div key={`${entry.id}-${index}`} className="shared-look__piece" data-piece-role={entry.role}>
              <span className="swatch" style={{ background: entry.colorHex }} aria-hidden />
              <span className="shared-look__piece-role">{ROLE_LABELS[entry.role]}</span>
              <span className="shared-look__piece-name">{entry.name}</span>
              <span className="shared-look__piece-color">{entry.colorLabel}</span>
            </div>
          ))}
        </div>

        {styling.length > 0 && (
          <div className="look-card__styling" role="group" aria-label="Styling">
            <SlidersHorizontal size={13} aria-hidden />
            <span className="look-card__styling-label">Styled</span>
            {styling.map((chip) => (
              <span key={chip.key} className="style-chip">
                {chip.label}
              </span>
            ))}
          </div>
        )}

        <div className="check-card shared-look__scorecard" role="group" aria-label="Outfit scorecard">
          <div className="check-card__head">
            <span className="check-card__title">Scorecard</span>
            <span className="check-card__total">
              {total}/{max}
              {passed && (
                <span className="check-card__pass" title="Every check 4 or above">
                  <Check size={12} aria-hidden /> Pass
                </span>
              )}
            </span>
          </div>
          <ul className="check-card__rows">
            {look.checks.map((check, index) => (
              <li key={check.key} className="check-card__row">
                <span className="check-card__num" aria-hidden>
                  {index + 1}
                </span>
                <span className="check-card__label">{check.label}</span>
                <span className="check-card__dots" aria-hidden>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <span key={n} className={`check-card__dot ${n <= check.score ? "is-on" : ""}`} />
                  ))}
                </span>
                <span className="check-card__score">{check.score}</span>
              </li>
            ))}
          </ul>
        </div>

        {look.reasons.length > 0 && (
          <section className="shared-look__why" aria-labelledby="shared-why-title">
            <h3 id="shared-why-title">
              <Sparkles size={15} aria-hidden /> Why this works
            </h3>
            <ul className="why-list">
              {look.reasons.map((reason) => (
                <li key={reason}>
                  <Check size={14} aria-hidden />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="palette-row" aria-label="Outfit palette">
          {look.palette.map((entry) => (
            <span key={`${entry.label}-${entry.hex}`} className="palette-chip">
              <span className="swatch" style={{ background: entry.hex }} aria-hidden />
              {entry.label}
            </span>
          ))}
        </div>

        <div className="shared-look__cta">
          <div className="shared-look__cta-copy">
            <h3>Want a look like this?</h3>
            <p>
              Wardrobed is a deterministic outfit studio — five checks, scored 1–5, no AI and no account. Open the demo
              and build your own.
            </p>
          </div>
          <a className="btn btn--primary shared-look__cta-btn" href={openHref}>
            Open the demo — try it yourself <ArrowRight size={16} aria-hidden />
          </a>
        </div>
      </div>
    </article>
  );
}

function BrokenLook({ openHref }: { openHref: string }) {
  return (
    <section className="shared-broken" role="alert">
      <span className="shared-broken__icon" aria-hidden>
        <Link2Off size={26} />
      </span>
      <p className="eyebrow">Shared look</p>
      <h1 className="shared-broken__title">
        This look link is broken<span className="display-title__dot">.</span>
      </h1>
      <p className="shared-broken__lede">
        The shared look couldn&apos;t be read — the link may be incomplete or edited. Ask for a fresh link, or open the
        demo and build your own look.
      </p>
      <a className="btn btn--primary shared-broken__cta" href={openHref}>
        Open the demo <ArrowRight size={16} aria-hidden />
      </a>
    </section>
  );
}

export function SharedLookView({ param }: { param: string }) {
  const openHref = useMemo(() => cleanDemoHref(), []);
  const decoded = useMemo(() => decodeSharedLook(param), [param]);

  return (
    <div className="shared-page">
      <header className="shared-topbar">
        <a className="shared-brand" href={openHref} aria-label="Wardrobed — open the demo">
          <span className="shared-brand__mark" aria-hidden>
            <Shirt size={18} strokeWidth={1.8} />
          </span>
          <span className="shared-brand__copy">
            <span className="shared-brand__name">
              Wardrobed<span className="shared-brand__dot">.</span>
            </span>
            <span className="shared-brand__tag">Your wardrobe, edited.</span>
          </span>
        </a>
        <a className="btn btn--secondary btn--sm shared-topbar__cta" href={openHref}>
          Open the demo
        </a>
      </header>

      <main className="shared-main">
        {decoded.ok ? (
          <>
            <header className="shared-intro">
              <p className="eyebrow">Shared from Wardrobed · read-only</p>
              <h1 className="display-title">
                Why this works<span className="display-title__dot">.</span>
              </h1>
              <p className="shared-intro__lede">
                A look card someone shared — the mannequin, the five-check scorecard and the reasons behind the pick.
                No account needed to view it.
              </p>
            </header>
            <SharedLookCard look={decoded.look} openHref={openHref} />
          </>
        ) : (
          <BrokenLook openHref={openHref} />
        )}
      </main>

      <footer className="shared-footer">
        <p>Wardrobed — a deterministic outfit studio. Five checks, scored 1–5, no AI and no account.</p>
        <p>
          <a href={openHref}>Open the demo</a>
        </p>
      </footer>
    </div>
  );
}
