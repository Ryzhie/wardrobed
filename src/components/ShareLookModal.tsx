import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, Share2, X } from "lucide-react";
import type { Item } from "../types";
import {
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  shareCardFileName,
  sharedLookUrl,
  type SharedLook,
} from "../lib/share";
import { shareCardBlob } from "../lib/shareCard";

type ShareStatus = "loading" | "ready" | "error";

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea fallback
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

type ShareNavigator = Navigator & {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
};

function supportsFileShare(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as ShareNavigator;
  if (typeof nav.share !== "function") return false;
  if (typeof nav.canShare !== "function") return true;
  try {
    const probe = new File([new Uint8Array([137, 80, 78, 71])], "wardrobed-look.png", { type: "image/png" });
    return nav.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export function ShareLookModal({
  open,
  look,
  items,
  onClose,
  toast,
}: {
  open: boolean;
  look: SharedLook | null;
  items: Item[];
  onClose: () => void;
  toast?: (message: string) => void;
}) {
  const [status, setStatus] = useState<ShareStatus>("loading");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canShare, setCanShare] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const link = useMemo(
    () => (look ? sharedLookUrl(look, typeof window !== "undefined" ? window.location.href : undefined) : ""),
    [look],
  );
  const fileName = useMemo(() => (look ? shareCardFileName(look) : "wardrobed-look.png"), [look]);

  useEffect(() => {
    if (!open) return;
    setCanShare(supportsFileShare());
  }, [open]);

  useEffect(() => {
    if (open) return;
    setStatus("loading");
    setPreviewUrl(null);
    setBlob(null);
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open || !look) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setStatus("loading");
    setError(null);
    setBlob(null);
    setPreviewUrl(null);
    shareCardBlob(look, items)
      .then((nextBlob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(nextBlob);
        setBlob(nextBlob);
        setPreviewUrl(objectUrl);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Could not render the card image.");
        setStatus("error");
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, look, items]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 40);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
      window.clearTimeout(focusTimer);
    };
  }, [open, onClose]);

  if (!open || !look) return null;

  function handleDownload() {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast?.("Card downloaded — ready to post.");
  }

  async function handleShare() {
    if (!blob) return;
    const nav = navigator as ShareNavigator;
    if (typeof nav.share !== "function") {
      handleDownload();
      return;
    }
    const file = new File([blob], fileName, { type: "image/png" });
    try {
      if (typeof nav.canShare === "function" && !nav.canShare({ files: [file] })) {
        handleDownload();
        return;
      }
      await nav.share({
        files: [file],
        title: `Wardrobed — ${look?.title ?? "look"}`,
        text: `${look?.title ?? "A look"} · scored on the Wardrobed five-check scorecard.`,
      });
      toast?.("Shared.");
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      handleDownload();
    }
  }

  async function handleCopy() {
    const ok = await copyText(link);
    toast?.(
      ok
        ? "Look link copied — anyone can open it, no account needed."
        : "Couldn't copy the link. Select it and copy manually.",
    );
  }

  return createPortal(
    <div className="drawer-backdrop share-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="share-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-title"
        data-share-state={status}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="share-modal__head">
          <div className="share-modal__head-copy">
            <p className="eyebrow">Share this look</p>
            <h2 id="share-title">
              Why this works<span className="display-title__dot">.</span>
            </h2>
            <p className="share-modal__lede">
              A ready-to-post card and a link anyone can open — no account, no backend.
            </p>
          </div>
          <button
            type="button"
            ref={closeRef}
            className="modal__close modal__close--static share-close"
            onClick={onClose}
            aria-label="Close share sheet"
          >
            <X size={18} aria-hidden />
          </button>
        </header>

        <div className="share-modal__body">
          <div className="share-preview">
            {status === "loading" && (
              <div className="share-preview__loading" role="status">
                Rendering your card…
              </div>
            )}
            {status === "error" && (
              <div className="share-preview__error" role="alert">
                {error ?? "Could not render the card image."}
              </div>
            )}
            {status === "ready" && previewUrl && (
              <img
                className="share-preview__img"
                src={previewUrl}
                alt={`Share card preview: ${look.title}`}
                width={SHARE_CARD_WIDTH}
                height={SHARE_CARD_HEIGHT}
                data-share-ready="true"
              />
            )}
          </div>

          <div className="share-panel">
            <div className="share-panel__block">
              <h3>Card image</h3>
              <p>
                A {SHARE_CARD_WIDTH} × {SHARE_CARD_HEIGHT} PNG with the mannequin, five-check scorecard, palette and
                Wardrobed wordmark — drawn in your browser, not a screenshot.
              </p>
              <div className="share-actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={handleDownload}
                  disabled={!blob}
                  data-share-download
                >
                  <Download size={16} aria-hidden /> Download PNG
                </button>
                {canShare && (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => void handleShare()}
                    disabled={!blob}
                    data-share-native
                  >
                    <Share2 size={16} aria-hidden /> Share…
                  </button>
                )}
              </div>
            </div>

            <div className="share-panel__block">
              <h3>Look link</h3>
              <p>
                The whole look is encoded in the link — item names, colours, scorecard and reasons. Nothing is
                uploaded, and the recipient needs no account.
              </p>
              <div className="share-link">
                <input
                  type="text"
                  readOnly
                  value={link}
                  aria-label="Shareable look link"
                  data-share-link
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button type="button" className="btn btn--secondary" onClick={() => void handleCopy()} data-share-copy>
                  <Copy size={15} aria-hidden /> Copy link
                </button>
              </div>
            </div>

            <p className="share-panel__note">
              <Check size={14} aria-hidden /> No account · No AI · No server — the card is drawn in your browser.
            </p>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
