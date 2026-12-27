import { useMemo } from "react";
import {
  ArrowRight,
  BadgeCheck,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  HeartHandshake,
  Hourglass,
  Layers,
  Lightbulb,
  Link2,
  Palette,
  Plus,
  Settings2,
  ShoppingBag,
  ShoppingBasket,
  Shirt,
  Sparkles,
  Target,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";
import type { Item, LearningProfile, RuleSet } from "../types";
import type { ActionItem, Insights } from "../lib/outfits";
import { outfitTitle } from "../lib/outfits";
import { summarizeLearning } from "../lib/learning";
import { slotLabel, weatherLabel } from "../lib/date";
import { CATEGORY_LABELS, SUBCATEGORY_LABELS } from "../data/items";
import { wishlistDraftFromArchetype, type GapAnalysis, type WishlistDraft } from "../lib/gaps";
import { isUniformSafe } from "../lib/outfits";
import { CONDITION_LABELS, itemCondition } from "./v2";
import { ItemImage } from "./ItemImage";
import { OutfitPreview } from "./OutfitPreview";

function SeverityIcon({ severity }: { severity: "high" | "medium" | "good" }) {
  if (severity === "high") return <TriangleAlert size={17} aria-hidden />;
  if (severity === "medium") return <CircleAlert size={17} aria-hidden />;
  return <CircleCheck size={17} aria-hidden />;
}

const LEARNING_CATEGORY_LABELS: Record<string, string> = {
  top: "Tops",
  bottom: "Bottoms",
  layer: "Layers",
  tie: "Ties",
  accessory: "Accessories",
};

function itemPoolLabel(item: Item, rules: RuleSet): string {
  if (rules.dressPack === "uniform" && isUniformSafe(item)) return "uniform-safe";
  if (rules.dressPack === "smart" && item.smartCasual) return "smart-casual";
  if (isUniformSafe(item)) return "uniform-safe";
  if (item.smartCasual) return "smart-casual";
  return "casual pool";
}

export function InsightsView({
  items,
  insights,
  learning,
  rules,
  gapAnalysis,
  wishlistCount,
  onOpenLaundry,
  onFilterCasual,
  onFilterDress,
  onAddItem,
  onGoToday,
  onOpenItem,
  onOpenSettings,
  onOpenWishlist,
  onTryWishlist,
}: {
  items: Item[];
  insights: Insights;
  learning?: LearningProfile;
  rules: RuleSet;
  gapAnalysis: GapAnalysis | null;
  wishlistCount: number;
  onOpenLaundry: () => void;
  onFilterCasual: () => void;
  onFilterDress: () => void;
  onAddItem: () => void;
  onGoToday: () => void;
  onOpenItem: (item: Item) => void;
  onOpenSettings: () => void;
  onOpenWishlist: () => void;
  onTryWishlist: (draft: WishlistDraft) => void;
}) {
  function runAction(action: ActionItem) {
    if (action.ctaAction === "open-laundry") onOpenLaundry();
    else if (action.ctaAction === "filter-casual") onFilterCasual();
    else if (action.ctaAction === "filter-dress") onFilterDress();
    else if (action.ctaAction === "add-item") onAddItem();
    else if (action.ctaAction === "go-today") onGoToday();
    else if (action.ctaAction === "open-settings") onOpenSettings();
  }

  const maxColor = Math.max(1, ...insights.colorCounts.map((c) => c.count));
  const dressPack = rules.dressPack;
  const smartCasualCount = items.filter((item) => item.smartCasual).length;
  const everydayTotal = insights.everydayCount;
  const occasionalTotal = insights.occasionalCount;

  const learningSummary = useMemo(() => summarizeLearning(learning), [learning]);
  const learningItems = useMemo(
    () =>
      learningSummary.topItems
        .map(({ id, score }) => ({ item: items.find((x) => x.id === id), score }))
        .filter((entry): entry is { item: Item; score: number } => Boolean(entry.item)),
    [learningSummary, items],
  );
  const learningLayers = useMemo(
    () =>
      learningSummary.topLayers
        .map(({ id, score }) => ({ item: items.find((x) => x.id === id), score }))
        .filter((entry): entry is { item: Item; score: number } => Boolean(entry.item)),
    [learningSummary, items],
  );
  const learningAvoided = useMemo(
    () =>
      learningSummary.avoidedItems
        .map(({ id, score }) => ({ item: items.find((x) => x.id === id), score }))
        .filter((entry): entry is { item: Item; score: number } => Boolean(entry.item)),
    [learningSummary, items],
  );
  const showLearning = learningSummary.hasSignal || learningSummary.hasPriors;

  const dressLabel = dressPack ? slotLabel("dress", dressPack) : null;

  return (
    <div className="view insights-view">
      <header className="view-header">
        <div className="view-header__copy">
          <h1 className="display-title">
            What your wardrobe is telling you<span className="display-title__dot">.</span>
          </h1>
          <p className="view-header__lede">
            What&apos;s working, what&apos;s neglected, and what to fix.
          </p>
        </div>
        <div className="view-header__aside">
          <button type="button" className="btn btn--primary" onClick={onGoToday}>
            <Sparkles size={16} aria-hidden /> Back to today&apos;s looks
          </button>
        </div>
      </header>

      <section className="stat-grid" aria-label="Wardrobe summary">
        <div className="stat-card">
          <span className="stat-card__icon"><Layers size={18} aria-hidden /></span>
          <p className="stat-card__label">Distinct pieces</p>
          <p className="stat-card__value">{insights.total}</p>
          <p className="stat-card__note">{insights.physicalPieces} physical in total</p>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon"><Link2 size={18} aria-hidden /></span>
          <p className="stat-card__label">Ties</p>
          <p className="stat-card__value">{insights.counts.ties}</p>
          <p className="stat-card__note">Each tracked on its own</p>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon"><Shirt size={18} aria-hidden /></span>
          <p className="stat-card__label">
            {dressPack === "uniform" ? "Uniform-safe pieces" : dressPack === "smart" ? "Smart-casual pieces" : "Casual pool"}
          </p>
          <p className="stat-card__value">
            {dressPack === "uniform" ? insights.uniformSafe : dressPack === "smart" ? smartCasualCount : insights.casualPool}
          </p>
          <p className="stat-card__note">{everydayTotal} everyday · {occasionalTotal} occasional</p>
        </div>
        <div className={`stat-card ${insights.inLaundry > 0 ? "stat-card--warn" : ""}`}>
          <span className="stat-card__icon"><ShoppingBasket size={18} aria-hidden /></span>
          <p className="stat-card__label">In laundry right now</p>
          <p className="stat-card__value">{insights.inLaundry}</p>
          <p className="stat-card__note">{insights.clean} of {insights.total} clean</p>
        </div>
      </section>

      <div className="insights-grid">
        <section className="panel panel--wide packs-panel" aria-label="Active constraint packs">
          <div className="panel__head">
            <div>
              <h2>Active constraint packs</h2>
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={onOpenSettings}>
              <Settings2 size={14} aria-hidden /> Edit rules
            </button>
          </div>
          <div className="packs-panel__body">
            <div className="packs-panel__chips">
              {insights.activePacks.length > 0 ? (
                insights.activePacks.map((name) => (
                  <span key={name} className="chip chip--ink">{name}</span>
                ))
              ) : (
                <span className="chip chip--warn">No packs enabled — every look is unconstrained</span>
              )}
            </div>
            <p className="packs-panel__note">
              {dressLabel
                ? `Weekday dress-code slot: ${dressLabel}.`
                : "No dress-code slot — every day is a weekend day with home and out looks."}{" "}
              Rules come from the enabled packs; toggle a pack or a single rule to see picks change.
            </p>
          </div>
        </section>

        {gapAnalysis && (
          <section className="panel panel--wide gap-analyzer" aria-label="What to add next">
            <div className="panel__head">
              <div>
                <p className="eyebrow">Gap analyzer</p>
                <h2>What to add next</h2>
              </div>
              <div className="gap-analyzer__head-actions">
                <span className="panel__head-icon">
                  <ShoppingBag size={18} aria-hidden />
                </span>
                <button type="button" className="btn btn--secondary btn--sm" onClick={onOpenWishlist}>
                  <ShoppingBag size={14} aria-hidden /> Wishlist sandbox{wishlistCount > 0 ? ` (${wishlistCount})` : ""}
                </button>
              </div>
            </div>
            <p className="gap-analyzer__lede">
              Simulated against your {gapAnalysis.totalOutfits.toLocaleString("en-GB")} clean valid outfits in{" "}
              {weatherLabel(gapAnalysis.weather).toLowerCase()} weather — ranked by how many new looks each piece
              unlocks.
            </p>
            {gapAnalysis.missing.length === 0 ? (
              <p className="gap-analyzer__empty">
                Your wardrobe covers every archetype we check — nothing obvious to add right now.
              </p>
            ) : (
              <ol className="gap-candidate-list">
                {gapAnalysis.missing.map((candidate, index) => (
                  <li key={candidate.id} className="gap-candidate" data-gap-id={candidate.id}>
                    <div className="gap-candidate__info">
                      <div className="gap-candidate__top">
                        <span className="gap-candidate__rank">{String(index + 1).padStart(2, "0")}</span>
                        <span className="gap-candidate__tile" aria-hidden>
                          <ItemImage item={candidate.item} />
                        </span>
                        <div className="gap-candidate__title">
                          <h3>{candidate.label}</h3>
                          <p className="gap-candidate__meta">
                            {CATEGORY_LABELS[candidate.category]} · {SUBCATEGORY_LABELS[candidate.subcategory]} ·{" "}
                            {candidate.colorLabel} · warmth {candidate.warmth}/5 ·{" "}
                            {candidate.duplicate ? "second piece" : "new option"}
                          </p>
                        </div>
                        <span className="gap-candidate__roi">
                          <strong>+{candidate.newCount}</strong>
                          <span>new outfit{candidate.newCount === 1 ? "" : "s"}</span>
                        </span>
                      </div>
                      <p className="gap-candidate__reason">{candidate.reason}</p>
                      <p className="gap-candidate__why">{candidate.why}</p>
                      <div className="gap-candidate__actions">
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={() => onTryWishlist(wishlistDraftFromArchetype(candidate))}
                          aria-label={`Try ${candidate.label} in wishlist — plus ${candidate.newCount} new outfits`}
                        >
                          <ShoppingBag size={14} aria-hidden /> Try in wishlist
                        </button>
                        <span className="gap-candidate__pools">
                          {candidate.byPool.dressFormal > 0 && (
                            <span className="chip chip--ink">Formal {candidate.byPool.dressFormal}</span>
                          )}
                          {candidate.byPool.dressSmart > 0 && (
                            <span className="chip chip--ink">Smart {candidate.byPool.dressSmart}</span>
                          )}
                          {candidate.byPool.dressSmartCasual > 0 && (
                            <span className="chip chip--ink">Smart-casual {candidate.byPool.dressSmartCasual}</span>
                          )}
                          {candidate.byPool.home > 0 && <span className="chip">Home {candidate.byPool.home}</span>}
                          {candidate.byPool.out > 0 && <span className="chip">Out {candidate.byPool.out}</span>}
                        </span>
                      </div>
                    </div>
                    <div className="gap-candidate__looks">
                      <p className="gap-candidate__looks-label">Example new looks</p>
                      <div className="look-preview-grid look-preview-grid--gap">
                        {candidate.examples.slice(0, 4).map((outfit) => (
                          <OutfitPreview key={outfit.id} outfit={outfit} items={[...items, candidate.item]} />
                        ))}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {gapAnalysis.dressPack !== null && gapAnalysis.dressGaps.length > 0 && (
              <div className="gap-school">
                <p className="gap-school__label">
                  {gapAnalysis.dressPack === "uniform" ? "At school" : "For smart-casual days"}
                </p>
                <ul className="gap-school__list">
                  {gapAnalysis.dressGaps.map((candidate) => (
                    <li key={candidate.id}>
                      <button
                        type="button"
                        className="gap-school__chip"
                        onClick={() => onTryWishlist(wishlistDraftFromArchetype(candidate))}
                        aria-label={`Try ${candidate.label} in wishlist — plus ${candidate.newCount} new outfits`}
                      >
                        <span className="swatch swatch--sm" style={{ background: candidate.colorHex }} aria-hidden />
                        <span className="gap-school__name">{candidate.label}</span>
                        <span className="gap-school__roi">+{candidate.newCount}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {gapAnalysis.bottlenecks.some((bottleneck) => bottleneck.severity !== "good") && (
              <div className="gap-risk">
                <p className="gap-school__label">Laundry risk — what happens if one piece goes to the wash</p>
                <ul className="gap-risk__list">
                  {gapAnalysis.bottlenecks
                    .filter((bottleneck) => bottleneck.severity !== "good")
                    .slice(0, 4)
                    .map((bottleneck) => (
                      <li key={bottleneck.id} className={`gap-risk__item gap-risk__item--${bottleneck.severity}`}>
                        <span className="gap-risk__icon">
                          {bottleneck.severity === "high" ? (
                            <TriangleAlert size={15} aria-hidden />
                          ) : (
                            <CircleAlert size={15} aria-hidden />
                          )}
                        </span>
                        <span className="gap-risk__text">
                          <strong>{bottleneck.title}</strong>
                          <span>{bottleneck.detail}</span>
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {gapAnalysis && (
          <section className="panel panel--wide orphan-panel" aria-label="Orphan pieces">
            <div className="panel__head">
              <div>
                <p className="eyebrow">Orphan rescue</p>
                <h2>Orphan pieces — style it 3 ways</h2>
              </div>
              <span className="panel__head-icon">
                <HeartHandshake size={18} aria-hidden />
              </span>
            </div>
            <p className="gap-analyzer__lede">
              Clean pieces with two or fewer valid looks right now. Each one gets every look it has (up to three) —
              tap a look or the piece to open it.
            </p>
            {gapAnalysis.orphans.length === 0 ? (
              <div className="orphan-empty">
                <span className="orphan-empty__icon">
                  <CircleCheck size={22} aria-hidden />
                </span>
                <div>
                  <p className="orphan-empty__title">No orphan pieces right now.</p>
                  <p className="orphan-empty__text">
                    Every clean piece has three or more valid outfits in{" "}
                    {weatherLabel(gapAnalysis.weather).toLowerCase()} weather. Put a few pieces in laundry or switch
                    the weather to see orphans appear here.
                  </p>
                </div>
              </div>
            ) : (
              <ul className="orphan-list">
                {gapAnalysis.orphans.map((orphan) => (
                  <li key={orphan.item.id} className="orphan-card" data-orphan-id={orphan.item.id}>
                    <button
                      type="button"
                      className="orphan-card__head"
                      onClick={() => onOpenItem(orphan.item)}
                      aria-label={`Open ${orphan.item.name} — ${orphan.count} clean look${orphan.count === 1 ? "" : "s"}`}
                    >
                      <span className="orphan-card__thumb">
                        <ItemImage item={orphan.item} />
                      </span>
                      <span className="orphan-card__text">
                        <span className="orphan-card__name">{orphan.item.name}</span>
                        <span className="orphan-card__meta">
                          {orphan.item.colorLabel} ·{" "}
                          {isUniformSafe(orphan.item)
                            ? "uniform-safe"
                            : orphan.item.smartCasual
                              ? "smart-casual"
                              : "casual pool"}
                        </span>
                      </span>
                      <span className="badge badge--orphan">
                        {orphan.count} clean look{orphan.count === 1 ? "" : "s"}
                      </span>
                    </button>
                    <p className="orphan-card__reason">{orphan.reason}</p>
                    <div className="orphan-card__looks">
                      {orphan.outfits.map((outfit) => (
                        <OutfitPreview
                          key={outfit.id}
                          outfit={outfit}
                          items={items}
                          showScore
                          onOpen={() => onOpenItem(orphan.item)}
                          ariaLabel={`Open ${orphan.item.name} — look: ${outfitTitle(outfit, items)}`}
                        />
                      ))}
                      {Array.from({ length: Math.max(0, 3 - orphan.outfits.length) }).map((_, index) => (
                        <div key={`unlock-${index}`} className="orphan-unlock">
                          <span className="orphan-unlock__icon">
                            <Sparkles size={15} aria-hidden />
                          </span>
                          <span className="orphan-unlock__text">
                            {orphan.count === 0
                              ? "No clean look yet — wash a partner or try a piece from What to add next."
                              : "Want a third way? Wash a partner or try a piece from What to add next."}
                          </span>
                        </div>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="panel panel--wide learning-panel" aria-label="Learning from your picks">
          <div className="panel__head">
            <div>
              <h2>{learningSummary.hasSignal ? "Learning from your picks" : "Pretrained stylist priors"}</h2>
            </div>
            <span className="panel__head-icon"><Sparkles size={18} aria-hidden /></span>
          </div>
          {showLearning ? (
            <>
              <div className="learning-panel__meta">
                <span className="chip chip--ink">
                  <Sparkles size={13} aria-hidden />{" "}
                  {learningSummary.hasSignal
                    ? `${learningSummary.events} signal${learningSummary.events === 1 ? "" : "s"} learned`
                    : "Pretrained priors — zero setup"}
                </span>
                <span className="learning-panel__note">
                  {learningSummary.hasSignal
                    ? "Suggestions tune to what you pick, edit, shuffle and wear."
                    : "The stylist starts with sensible affinities. Pick, edit, shuffle or wear a look and it learns from you."}
                </span>
              </div>
              <div className="learning-panel__groups">
                {learningItems.length > 0 && (
                  <div className="learning-group">
                    <p className="learning-group__label">Most picked</p>
                    <div className="learning-group__items">
                      {learningItems.map(({ item, score }) => (
                        <button
                          key={item.id}
                          type="button"
                          className="learning-chip"
                          onClick={() => onOpenItem(item)}
                          title={item.name}
                        >
                          <span className="mini-thumb"><ItemImage item={item} /></span>
                          <span className="learning-chip__text">
                            <span className="learning-chip__name">{item.shortName}</span>
                            <span className="learning-chip__score">+{score.toFixed(1)}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {learningLayers.length > 0 && (
                  <div className="learning-group">
                    <p className="learning-group__label">Layers you reach for</p>
                    <div className="learning-group__items">
                      {learningLayers.map(({ item, score }) => (
                        <button
                          key={item.id}
                          type="button"
                          className="learning-chip"
                          onClick={() => onOpenItem(item)}
                          title={item.name}
                        >
                          <span className="mini-thumb"><ItemImage item={item} /></span>
                          <span className="learning-chip__text">
                            <span className="learning-chip__name">{item.shortName}</span>
                            <span className="learning-chip__score">+{score.toFixed(1)}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {learningSummary.topCategories.length > 0 && (
                  <div className="learning-group">
                    <p className="learning-group__label">Categories</p>
                    <div className="learning-group__items">
                      {learningSummary.topCategories.map(({ category, score }) => (
                        <span key={category} className="learning-tag">
                          {LEARNING_CATEGORY_LABELS[category] ?? category} <strong>+{score.toFixed(1)}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {learningAvoided.length > 0 && (
                  <div className="learning-group">
                    <p className="learning-group__label">Cooling off</p>
                    <div className="learning-group__items">
                      {learningAvoided.map(({ item, score }) => (
                        <button
                          key={item.id}
                          type="button"
                          className="learning-chip learning-chip--cool"
                          onClick={() => onOpenItem(item)}
                          title={item.name}
                        >
                          <span className="mini-thumb"><ItemImage item={item} /></span>
                          <span className="learning-chip__text">
                            <span className="learning-chip__name">{item.shortName}</span>
                            <span className="learning-chip__score">{score.toFixed(1)}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="learning-panel__empty">
              Pick, edit, shuffle or wear a look and Wardrobed will learn what you reach for here.
            </p>
          )}
        </section>

        <section className="panel panel--wide">
          <div className="panel__head">
            <div>
              <h2>How many looks you actually have</h2>
            </div>
            <span className="badge badge--clean"><BadgeCheck size={12} aria-hidden /> Based on clean items</span>
          </div>
          <div className="rotation-grid rotation-grid--four">
            {dressPack === "uniform" && (
              <>
                <div className="rotation-card rotation-card--formal">
                  <p className="rotation-card__label">Formal days · {dressLabel}</p>
                  <p className="rotation-card__value">{insights.combos.formalCore}</p>
                  <p className="rotation-card__unit">core formal looks</p>
                  <p className="rotation-card__formula">
                    {insights.cleanCounts.formalTrousers} formal trousers × {insights.cleanCounts.collaredShirts} collared shirt × {insights.cleanCounts.ties} ties
                  </p>
                </div>
                <div className="rotation-card rotation-card--smart">
                  <p className="rotation-card__label">Smart days · {dressLabel}</p>
                  <p className="rotation-card__value">{insights.combos.smartCore}</p>
                  <p className="rotation-card__unit">core smart-casual looks</p>
                  <p className="rotation-card__formula">
                    {insights.cleanCounts.smartTrousers} smart trousers × {insights.cleanCounts.smartTops} smart tops
                  </p>
                </div>
              </>
            )}
            {dressPack === "smart" && (
              <>
                <div className="rotation-card rotation-card--smart">
                  <p className="rotation-card__label">Smart-casual days · {dressLabel}</p>
                  <p className="rotation-card__value">{insights.combos.smartCasual}</p>
                  <p className="rotation-card__unit">clean smart-casual looks</p>
                  <p className="rotation-card__formula">
                    {insights.cleanCounts.smartCasualBottoms} smart bottoms × {insights.cleanCounts.smartCasualTops} smart tops × layer options
                  </p>
                </div>
                <div className="rotation-card rotation-card--formal">
                  <p className="rotation-card__label">All dress-code looks</p>
                  <p className="rotation-card__value">{insights.combos.dress}</p>
                  <p className="rotation-card__unit">clean dress-slot looks</p>
                  <p className="rotation-card__formula">
                    {insights.cleanCounts.dressTrousers} dress trousers × {insights.cleanCounts.collaredShirts} collared shirts
                  </p>
                </div>
              </>
            )}
            <div className="rotation-card rotation-card--home">
              <p className="rotation-card__label">Every day · home</p>
              <p className="rotation-card__value">{insights.combos.home.toLocaleString("en-GB")}</p>
              <p className="rotation-card__unit">clean home combinations</p>
              <p className="rotation-card__formula">
                {insights.cleanCounts.homeTops} casual tops × {insights.cleanCounts.homeBottoms} casual bottoms × layer options
              </p>
            </div>
            <div className="rotation-card rotation-card--weekend">
              <p className="rotation-card__label">Out &amp; about</p>
              <p className="rotation-card__value">{insights.combos.out.toLocaleString("en-GB")}</p>
              <p className="rotation-card__unit">clean out combinations</p>
              <p className="rotation-card__formula">
                {insights.cleanCounts.outTops} casual tops × {insights.cleanCounts.outBottoms} casual bottoms × layer options
              </p>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <div>
              <h2>What&apos;s holding the rotation together</h2>
            </div>
          </div>
          <ul className="bottleneck-list">
            {insights.bottlenecks.map((item) => (
              <li key={item.id} className={`bottleneck bottleneck--${item.severity}`}>
                <span className="bottleneck__icon"><SeverityIcon severity={item.severity} /></span>
                <div className="bottleneck__text">
                  <p className="bottleneck__title">{item.title}</p>
                  <p className="bottleneck__detail">{item.detail.split(". ")[0].replace(/\.$/, "")}.</p>
                  {item.itemIds && item.itemIds.length > 0 && (
                    <div className="bottleneck__thumbs">
                      {item.itemIds
                        .map((id) => items.find((x) => x.id === id))
                        .filter((x): x is Item => Boolean(x))
                        .slice(0, 5)
                        .map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="mini-thumb"
                            onClick={() => onOpenItem(item)}
                            title={item.name}
                            aria-label={`View ${item.name}`}
                          >
                            <ItemImage item={item} />
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <div className="panel__head">
            <div>
              <h2>Small moves that unlock more outfits</h2>
            </div>
            <span className="panel__head-icon"><Lightbulb size={18} aria-hidden /></span>
          </div>
          <ul className="action-list">
            {insights.actions.map((action, index) => (
              <li key={action.id} className="action-item">
                <span className="action-item__num">{String(index + 1).padStart(2, "0")}</span>
                <div className="action-item__text">
                  <p className="action-item__title">{action.title}</p>
                  <p className="action-item__detail">{action.detail.split(". ")[0].replace(/\.$/, "")}.</p>
                </div>
                {action.ctaLabel && (
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => runAction(action)}>
                    {action.ctaLabel} <ArrowRight size={14} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <div className="panel__head">
            <div>
              <h2>Neglected pieces — give these another wear</h2>
            </div>
            <span className="panel__head-icon"><Hourglass size={18} aria-hidden /></span>
          </div>
          {insights.neglected.length > 0 ? (
            <ul className="neglected-list">
              {insights.neglected.map(({ item, combos, suggestion }) => (
                <li key={item.id} className="neglected-item">
                  <button type="button" className="neglected-item__row" onClick={() => onOpenItem(item)}>
                    <span className="neglected-item__thumb">
                      <ItemImage item={item} />
                    </span>
                    <span className="neglected-item__text">
                      <span className="neglected-item__name">{item.name}</span>
                      <span className="neglected-item__meta">
                        {item.colorLabel} · {combos > 0 ? `${combos} clean looks waiting` : "sitting out of rotation"}
                      </span>
                    </span>
                    <span className="badge badge--neglected">Neglected</span>
                  </button>
                  {suggestion && <p className="neglected-item__tip">{suggestion.split(". ")[0].replace(/\.$/, "")}.</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="learning-panel__empty">Nothing neglected right now — every piece is in rotation.</p>
          )}
        </section>

        <section className="panel">
          <div className="panel__head">
            <div>
              <h2>Pieces doing the heavy lifting</h2>
            </div>
            <span className="panel__head-icon"><TrendingUp size={18} aria-hidden /></span>
          </div>
          <ul className="versatile-list">
            {insights.mostVersatile.map(({ item, combos }, index) => (
              <li key={item.id}>
                <button type="button" className="versatile-row" onClick={() => onOpenItem(item)}>
                  <span className="versatile-row__rank">{index + 1}</span>
                  <span className="versatile-row__thumb">
                    <ItemImage item={item} />
                  </span>
                  <span className="versatile-row__text">
                    <span className="versatile-row__name">{item.shortName}</span>
                    <span className="versatile-row__meta">{item.colorLabel} · {itemPoolLabel(item, rules)}</span>
                  </span>
                  <span className="versatile-row__count">
                    <strong>{combos}</strong>
                    <span>looks</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {dressPack === "uniform" && insights.tieRules.length > 0 && (
          <section className="panel">
            <div className="panel__head">
              <div>
                <h2>Tie rules — which tie goes with what</h2>
              </div>
              <span className="panel__head-icon"><Link2 size={18} aria-hidden /></span>
            </div>
            <ul className="rule-list">
              {insights.tieRules.map((rule) => (
                <li key={rule}>
                  <CircleCheck size={14} aria-hidden />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="panel">
          <div className="panel__head">
            <div>
              <h2>Everyday vs occasional</h2>
            </div>
            <span className="panel__head-icon"><Target size={18} aria-hidden /></span>
          </div>
          <div className="use-type-stats">
            <div className="use-type-stat">
              <strong>{everydayTotal}</strong>
              <span>Everyday pieces</span>
            </div>
            <div className="use-type-stat">
              <strong>{occasionalTotal}</strong>
              <span>Occasional pieces</span>
            </div>
          </div>
        </section>

        <section className="panel panel--wide">
          <div className="panel__head">
            <div>
              <h2>Open questions to settle</h2>
            </div>
            <span className="panel__head-icon"><ClipboardCheck size={18} aria-hidden /></span>
          </div>
          {insights.reviewItems.length > 0 ? (
            <ul className="review-list">
              {insights.reviewItems.map(({ item, note }) => (
                <li key={item.id}>
                  <button type="button" className="review-row" onClick={() => onOpenItem(item)}>
                    <span className="review-row__thumb">
                      <ItemImage item={item} />
                    </span>
                    <span className="review-row__text">
                      <span className="review-row__name">{item.name}</span>
                      <span className="review-row__note">{note}</span>
                    </span>
                    <span className="badge badge--review">Review</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="learning-panel__empty">
              Nothing flagged for review — every piece is tagged and ready to wear.
            </p>
          )}
        </section>

        {insights.conditionChecks.length > 0 && (
          <section className="panel panel--wide">
            <div className="panel__head">
              <div>
                <h2>Condition check — watch the wear</h2>
              </div>
              <span className="panel__head-icon"><ClipboardCheck size={18} aria-hidden /></span>
            </div>
            <ul className="condition-list">
              {insights.conditionChecks.map(({ item, condition, note }) => {
                const key = itemCondition(item) ?? condition;
                const label = key === "like-new" || key === "good" || key === "worn" ? CONDITION_LABELS[key] : condition;
                return (
                  <li key={item.id}>
                    <button type="button" className="review-row" onClick={() => onOpenItem(item)}>
                      <span className="review-row__thumb">
                        <ItemImage item={item} />
                      </span>
                      <span className="review-row__text">
                        <span className="review-row__name">{item.name}</span>
                        <span className="review-row__note">{note}</span>
                      </span>
                      <span className={`chip chip--condition chip--condition-${key}`}>{label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section className="panel">
          <div className="panel__head">
            <div>
              <h2>What your palette says</h2>
            </div>
            <span className="panel__head-icon"><Palette size={18} aria-hidden /></span>
          </div>
          <div className="color-story">
            {insights.colorCounts.slice(0, 9).map((color) => (
              <div key={color.color} className="color-row">
                <span className="color-row__label">
                  <span className="swatch" style={{ background: color.hex }} aria-hidden />
                  {color.label}
                </span>
                <span className="color-row__bar">
                  <span style={{ width: `${Math.max(8, (color.count / maxColor) * 100)}%`, background: color.hex }} />
                </span>
                <span className="color-row__count">{color.count}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel panel--wide gap-panel">
          <div className="panel__head">
            <div>
              <h2>Not in the pack yet</h2>
            </div>
            <span className="panel__head-icon"><Plus size={18} aria-hidden /></span>
          </div>
          <ul className="gap-list">
            {insights.gaps.map((gap) => (
              <li key={gap}>
                <span className="gap-list__dot" aria-hidden />
                {gap}
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn--secondary btn--full" onClick={onAddItem}>
            <Plus size={16} aria-hidden /> Add an item to Wardrobed
          </button>
        </section>

        <section className="panel panel--wide refinement-panel">
          <div className="refinement-panel__copy">
            <h2>Rules you can see, and change.</h2>
            <p>
              Every pick comes from a deterministic engine with visible rules. Constraint packs group those rules —
              turn the School uniform pack off and the dress-code slot becomes smart casual; turn Casual off and
              layers over shorts are allowed. Nothing leaves your browser: wardrobe data lives in local storage, and
              AI keys are optional and stored locally too.
            </p>
            <div className="refinement-stats">
              <div><strong>{insights.total}</strong><span>distinct pieces</span></div>
              <div><strong>{insights.activePacks.length}</strong><span>active constraint packs</span></div>
              <div><strong>{insights.uniformSafe}</strong><span>uniform-safe pieces</span></div>
              <div><strong>{insights.clean}</strong><span>clean right now</span></div>
            </div>
            <div className="refinement-panel__actions">
              <button type="button" className="btn btn--secondary btn--sm" onClick={onOpenSettings}>
                <Settings2 size={14} aria-hidden /> Open rules &amp; settings
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={onFilterDress}>
                View dress-code pieces <ArrowRight size={14} aria-hidden />
              </button>
            </div>
          </div>
          <div className="refinement-panel__visual refinement-panel__visual--packs">
            <div className="pack-preview">
              <div className="pack-preview__row">
                <span className={`pack-preview__dot ${rules.dressPack === "uniform" ? "pack-preview__dot--on" : ""}`} aria-hidden />
                <span className="pack-preview__name">School uniform</span>
                <span className="pack-preview__meta">formal + smart days</span>
              </div>
              <div className="pack-preview__row">
                <span className={`pack-preview__dot ${rules.smartCasualRules ? "pack-preview__dot--on" : ""}`} aria-hidden />
                <span className="pack-preview__name">Smart casual</span>
                <span className="pack-preview__meta">smart pieces, no ties</span>
              </div>
              <div className="pack-preview__row">
                <span
                  className={`pack-preview__dot ${
                    rules.shirtShorts || rules.layersOverShorts || rules.joggersSmartTops || rules.hoodieTrousers || rules.warmthCap
                      ? "pack-preview__dot--on"
                      : ""
                  }`}
                  aria-hidden
                />
                <span className="pack-preview__name">Casual</span>
                <span className="pack-preview__meta">everyday rules + warmth cap</span>
              </div>
              <div className="pack-preview__row pack-preview__row--slot">
                <span className="pack-preview__label">Dress-code slot</span>
                <span className="pack-preview__value">{dressLabel ?? "Off — weekend every day"}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
