import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

type GlassType = "rounded" | "pill" | "circle";

/**
 * Thin React wrapper around the vendored liquid-glass-js Container
 * (public/vendor/liquid-glass, MIT, github.com/dashersw/liquid-glass-js).
 *
 * The library is vanilla JS + WebGL: it snapshots the page once with
 * html2canvas and renders a refraction canvas behind its children. The canvas
 * sits at z-index -1 inside the container element, so real React controls
 * stay on top, clickable and focusable.
 *
 * Mounting is deferred to browser idle so first paint never waits on the
 * html2canvas capture. If the vendored scripts are missing, WebGL is
 * unavailable, or the container never finishes initialising, we tear it down
 * and fall back to a CSS backdrop-filter glass treatment in src/glass.css.
 */
export function GlassSurface({
  children,
  className = "",
  style,
  type = "pill",
  borderRadius,
  tintOpacity = 0.22,
  ariaLabel,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  type?: GlassType;
  borderRadius?: number;
  tintOpacity?: number;
  ariaLabel?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<any>(null);
  const portalRef = useRef<HTMLElement | null>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [degraded, setDegraded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let idleId: number | null = null;
    let guardId: number | null = null;

    const teardown = () => {
      if (guardId !== null) window.clearTimeout(guardId);
      try {
        containerRef.current?.destroy?.();
      } catch {
        /* ignore */
      }
      containerRef.current = null;
      portalRef.current = null;
      setPortalTarget(null);
    };

    const start = () => {
      if (cancelled || !hostRef.current) return;
      const w = window as any;
      const probe = document.createElement("canvas");
      if (!w.Container || !w.html2canvas || !probe.getContext("webgl")) {
        setDegraded(true);
        return;
      }
      try {
        const options: Record<string, unknown> = { type, tintOpacity, deferCapture: true };
        if (borderRadius !== undefined) options.borderRadius = borderRadius;
        const container = new w.Container(options);
        containerRef.current = container;
        container.element.classList.add("glass-surface");
        const inner = document.createElement("div");
        inner.className = "glass-surface__content";
        container.element.appendChild(inner);
        hostRef.current.appendChild(container.element);
        portalRef.current = inner;
        setPortalTarget(inner);
        // If the html2canvas capture or WebGL init never completes, degrade.
        guardId = window.setTimeout(() => {
          if (containerRef.current && !containerRef.current.webglInitialized) {
            teardown();
            setDegraded(true);
          }
        }, 8000);
      } catch {
        teardown();
        setDegraded(true);
      }
    };

    if (typeof (window as any).requestIdleCallback === "function") {
      idleId = (window as any).requestIdleCallback(start, { timeout: 2500 });
    } else {
      idleId = window.setTimeout(start, 350);
    }

    return () => {
      cancelled = true;
      const w = window as any;
      if (typeof w.cancelIdleCallback === "function" && idleId !== null) {
        w.cancelIdleCallback(idleId);
      } else if (idleId !== null) {
        window.clearTimeout(idleId);
      }
      teardown();
    };
    // borderRadius/tintOpacity/type only matter at construction time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Start the html2canvas snapshot only after the real children are portaled
  // into the glass container, so the snapshot ignores the glass surface and
  // never captures a stale active button state.
  useEffect(() => {
    if (!portalTarget) return;
    const container = containerRef.current;
    if (!container) return;
    const raf = requestAnimationFrame(() => {
      try {
        container.updateSizeFromDOM();
        if (typeof container.startCapture === "function") container.startCapture();
        else if (typeof container.initWebGL === "function") container.initWebGL();
      } catch {
        /* ignore */
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [portalTarget]);

  return (
    <div
      ref={hostRef}
      className={`glass-host ${degraded ? "glass-host--fallback" : "glass-host--pending"} ${className}`}
      style={style}
      aria-label={ariaLabel}
    >
      {portalTarget ? (
        createPortal(children, portalTarget)
      ) : (
        <div className="glass-surface__content glass-surface__content--static">{children}</div>
      )}
    </div>
  );
}
