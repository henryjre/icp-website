import { useEffect, useRef, useState } from "react";
import type { AnimationPlaybackControls, MotionValue } from "motion/react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { Menu, X } from "lucide-react";

export interface FloatingMenuItem {
  key: string;
  label: string;
  /** Status read by screen readers with the label (e.g. "Recorded"); the badge shows it visually. */
  hint?: string;
  icon: ReactNode;
  /** Classes for the round tile's fill and icon color. */
  tile: string;
  /** Small status mark on the tile's top-right edge. */
  badge?: ReactNode;
  /** Close the menu on select; for items that leave the page context (e.g. the scanner overlay). */
  closesMenu?: boolean;
  onSelect: () => void;
}

const PILL_W = 124;
const PILL_H = 60;
const TILE = 58;
const RADIUS = 135;
const DOCK_GAP = 10;
// With a second pill the open Close pill spans the whole dock, so the arc rises to keep the low labels clear of it.
const ARC_LIFT = 44;
const EXPAND = 0.22; // seconds for a pill to widen over its neighbour
// Items sit on an arc above the pill, from left (155°) to right (25°): outer labels clear the pill and keep
// ~18px from the edge on a 360px phone; inner labels stay clear of the outer tiles.
const ARC_FROM = 155;
const ARC_TO = 25;
const GLINT_REST = 65; // conic start angle that puts the glint's peak (295° in) at the top
const GLINT_LAP = 1.8; // seconds per orbit while open
const GLINT_RGB = "143,220,255";
// Seconds between items closing, last-opened first; wide enough that the reverse order reads.
const EXIT_STAGGER = 0.06;
const FOOTER_FADE = 120; // px of footer in view over which the menu fades out

// Point at `d` px along a pill's outline (w × h, fully rounded ends), clockwise from the top center.
export function pillPoint(d: number, w: number, h: number) {
  const r = h / 2;
  const flat = Math.max(w - h, 0);
  const arc = Math.PI * r;
  let s = ((d % (2 * flat + 2 * arc)) + 2 * flat + 2 * arc) % (2 * flat + 2 * arc);
  if (s < flat / 2) return { x: w / 2 + s, y: 0 };
  s -= flat / 2;
  if (s < arc) { const a = -Math.PI / 2 + s / r; return { x: w - r + r * Math.cos(a), y: r + r * Math.sin(a) }; }
  s -= arc;
  if (s < flat) return { x: w - r - s, y: h };
  s -= flat;
  if (s < arc) { const a = Math.PI / 2 + s / r; return { x: r + r * Math.cos(a), y: r + r * Math.sin(a) }; }
  s -= arc;
  return { x: r + s, y: 0 };
}

// Pill glint: a soft spot riding the outline. `lap` counts orbits (0 = resting on top center), so it moves at an even
// speed along the edge whatever the pill's width; a conic sweep would smear along the long flat sides.
function usePillGlint(lap: MotionValue<number>, width: MotionValue<number>) {
  return useTransform([lap, width], ([t, w]: number[]) => {
    const { x, y } = pillPoint((t % 1) * (2 * Math.max(w - PILL_H, 0) + Math.PI * PILL_H), w, PILL_H);
    return `radial-gradient(64px 44px at ${x.toFixed(1)}px ${y.toFixed(1)}px, rgb(${GLINT_RGB}), rgba(${GLINT_RGB},0.35) 45%, transparent 75%)`;
  });
}

// Border glint: a wide conic highlight peaking 295° past its start angle, so it sits centered on top at GLINT_REST.
const glintStops = (rgb: string) =>
  `transparent 0deg 230deg, rgba(${rgb},0.3) 262deg, rgb(${rgb}) 295deg, rgba(${rgb},0.3) 328deg, transparent 360deg`;
// Item tiles keep it resting on top; a paler tint so it also shows on the light blue tiles.
const TILE_GLINT = `conic-gradient(from ${GLINT_REST}deg, ${glintStops("201,239,255")})`;
const RING_MASK = {
  // Composite set after the shorthands, which would otherwise reset it.
  WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
  WebkitMaskComposite: "xor",
  mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
};

// 1.5px ring: the gradient fills the shape, and the mask cuts out everything but the border band.
function GlintRing({ background }: { background: string | MotionValue<string> }) {
  return <motion.span aria-hidden className="pointer-events-none absolute inset-0 rounded-full p-[1.5px]" style={{ background, ...RING_MASK }} />;
}

// Layered below the phone stage sheet (z-150): an item's sheet covers the menu, which stays open underneath,
// so after closing the sheet another item is one tap away.
// Phone-only elliptical menu, centered at the bottom, in the Scan QR dock's style. Opening it spreads the items
// around the pill: each starts small behind it and springs out to its spot on the arc; closing pulls them back in.
export interface FloatingAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  /** What the action opened is still showing (e.g. the scanner sheet): the pill stays wide with its glint orbiting. */
  active?: boolean;
}

// `action` is a second pill beside Menu (e.g. Scan QR); it folds away while the menu is open so Menu centers under the arc.
export function FloatingMenu({ items, action }: { items: FloatingMenuItem[]; action?: FloatingAction }) {
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const pillRef = useRef<HTMLButtonElement>(null);
  // Pill glint orbits while open; on close the menu collapses at once while the glint carries forward to rest on top.
  const glintLap = useMotionValue(0);
  const menuW = useMotionValue(PILL_W);
  const actionW = useMotionValue(PILL_W);
  const glint = usePillGlint(glintLap, menuW);
  const actionGlint = usePillGlint(glintLap, actionW);
  const glintAnim = useRef<AnimationPlaybackControls | null>(null);
  useEffect(() => () => glintAnim.current?.stop(), []);

  const orbit = () => {
    glintAnim.current?.stop();
    const from = glintLap.get();
    glintAnim.current = animate(glintLap, [from, from + 1], { duration: GLINT_LAP, ease: "linear", repeat: Infinity });
  };
  // Forward to the next resting angle at roughly orbit speed, easing out.
  const settle = () => {
    glintAnim.current?.stop();
    const a = glintLap.get();
    const target = Math.ceil(a);
    const finish = () => glintLap.set(0);
    if (target - a < 0.003) return finish();
    glintAnim.current = animate(glintLap, target, {
      duration: Math.max(0.2, (target - a) * GLINT_LAP * 0.6),
      ease: [0.25, 0.6, 0.35, 1],
      onComplete: finish,
    });
  };

  const openMenu = () => {
    setOpen(true);
  };
  const closeMenu = () => {
    setOpen(false);
  };
  const toggle = () => (open ? closeMenu() : openMenu());

  // Marks the page so Layout's back-to-top button stays hidden on phones while this menu is on screen.
  useEffect(() => {
    document.body.setAttribute("data-floating-menu", "");
    return () => document.body.removeAttribute("data-floating-menu");
  }, []);

  // Fades with the scroll as the site footer comes into view: fully gone once FOOTER_FADE px of it show.
  // Past halfway it stops taking taps and focus, and closes if it was open.
  const footerProgress = useMotionValue(0);
  const dockOpacity = useTransform(footerProgress, [0, 1], [1, 0]);
  const dockY = useTransform(footerProgress, [0, 1], [0, reduceMotion ? 0 : 24]);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const footer = document.querySelector("[data-site-footer]");
    if (!footer) return;
    const update = () => {
      const shown = window.innerHeight - footer.getBoundingClientRect().top;
      const p = Math.min(1, Math.max(0, shown / FOOTER_FADE));
      footerProgress.set(p);
      setHidden(p > 0.5);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [footerProgress]);
  // React 18 has no `inert` prop; set the attribute so a hidden menu can't take focus.
  const dockRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dockRef.current?.toggleAttribute("inert", hidden);
    if (hidden && open) closeMenu();
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      closeMenu();
      pillRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // Scan QR widens over Menu, then fires; it stays wide while `action.active` (e.g. the scanner sheet is up).
  const [acting, setActing] = useState(false);
  const runAction = () => {
    if (!action) return;
    if (reduceMotion) return action.onSelect();
    setActing(true);
    window.setTimeout(() => {
      action.onSelect();
      setActing(false);
    }, EXPAND * 1000);
  };

  const expanded = acting || !!action?.active;
  // The glint orbits while either pill is in use, then carries forward to rest on top.
  useEffect(() => {
    if (reduceMotion) return;
    if (open || expanded) orbit();
    else settle();
  }, [open, expanded]);

  const n = items.length;
  const dockW = action ? PILL_W * 2 + DOCK_GAP : PILL_W;
  const lift = action ? ARC_LIFT : 0;
  // On close the Close pill waits for the last item to finish pulling in before it narrows back to Menu.
  const itemsGone = reduceMotion ? 0.1 : 0.2 + (n - 1) * EXIT_STAGGER;
  const widen = (on: boolean, delayOff = 0) =>
    reduceMotion ? { duration: 0, delay: on ? 0 : delayOff } : { duration: EXPAND, ease: [0.32, 0.72, 0, 1] as const, delay: on ? 0 : delayOff };
  useEffect(() => {
    const c = animate(menuW, open ? dockW : PILL_W, widen(open, itemsGone));
    return () => c.stop();
  }, [open, dockW]);
  useEffect(() => {
    const c = animate(actionW, expanded ? dockW : PILL_W, widen(expanded));
    return () => c.stop();
  }, [expanded, dockW]);
  const spot = (i: number) => {
    const deg = n === 1 ? 90 : ARC_FROM - ((ARC_FROM - ARC_TO) * i) / (n - 1);
    const rad = (deg * Math.PI) / 180;
    return { x: Math.round(RADIUS * Math.cos(rad)), y: Math.round(-RADIUS * Math.sin(rad)) - lift };
  };

  return createPortal(
    <div className="md:hidden">
      <AnimatePresence>
        {open && (
          <motion.div
            key="scrim"
            aria-hidden
            className="fixed inset-0 z-[85] bg-[#0a1046]/55 backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.2 } }}
            exit={{ opacity: 0, transition: { duration: 0.18 } }}
            onClick={closeMenu}
          />
        )}
      </AnimatePresence>

      <div
        className="fixed left-1/2 z-[90] -translate-x-1/2"
        style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)", width: dockW, height: PILL_H }}
      >
        <motion.div
          className="relative h-full w-full"
          ref={dockRef}
          aria-hidden={hidden || undefined}
          style={{ opacity: dockOpacity, y: dockY, pointerEvents: hidden ? "none" : undefined }}
        >
        {/* Zero-size anchor at the pill's center; items are placed relative to it, behind the pill. */}
        <AnimatePresence>
          {open && (
            <ul id="floating-menu-items" className="absolute left-1/2 top-1/2 m-0 h-0 w-0 list-none p-0">
              {items.map((item, i) => {
                const { x, y } = spot(i);
                return (
                  <motion.li
                    key={item.key}
                    className="absolute left-0 top-0"
                    initial={reduceMotion ? { opacity: 0, x, y } : { opacity: 0, scale: 0.3, x: 0, y: 0 }}
                    animate={{
                      opacity: 1, scale: 1, x, y,
                      transition: reduceMotion
                        ? { duration: 0.12 }
                        : { type: "spring", stiffness: 480, damping: 30, mass: 0.8, delay: i * 0.035, opacity: { duration: 0.12, delay: i * 0.035 } },
                    }}
                    exit={reduceMotion
                      ? { opacity: 0, transition: { duration: 0.1 } }
                      : { opacity: 0, scale: 0.3, x: 0, y: 0, transition: { duration: 0.2, ease: [0.4, 0, 1, 1], delay: (n - 1 - i) * EXIT_STAGGER } }}
                  >
                    <button
                      type="button"
                      onClick={() => { if (item.closesMenu) closeMenu(); item.onSelect(); }}
                      aria-label={item.hint ? `${item.label}, ${item.hint}` : item.label}
                      className="group absolute grid justify-items-center gap-2 cursor-pointer focus-visible:outline-none"
                      style={{ left: -TILE / 2 - 26, top: -TILE / 2, width: TILE + 52 }}
                    >
                      <span
                        className={`relative grid place-items-center rounded-full border border-white/20 shadow-[0_12px_28px_rgba(5,10,50,0.45),0_2px_6px_rgba(5,10,50,0.3),inset_0_1px_0_rgba(255,255,255,0.22)] transition-transform duration-200 group-active:scale-[0.93] group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-[3px] group-focus-visible:outline-white ${item.tile}`}
                        style={{ width: TILE, height: TILE }}
                      >
                        <GlintRing background={TILE_GLINT} />
                        {item.icon}
                        {item.badge && (
                          <span className="absolute -right-0.5 -top-0.5 grid h-5 w-5 place-items-center rounded-full text-[10.5px] font-bold shadow-[0_0_0_2px_#141c6b]">
                            {item.badge}
                          </span>
                        )}
                      </span>
                      <span className="whitespace-nowrap text-center text-[12.5px] font-bold leading-tight text-white [text-shadow:0_1px_10px_rgba(5,10,50,0.55)]">{item.label}</span>
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          )}
        </AnimatePresence>

        <motion.button
          ref={pillRef}
          type="button"
          onClick={toggle}
          aria-label={open ? "Close menu" : "Menu"}
          aria-expanded={open}
          aria-controls="floating-menu-items"
          tabIndex={expanded ? -1 : undefined}
          style={{ width: menuW }}
          className={`absolute left-0 top-0 ${open ? "z-[2]" : "z-[1]"} flex h-full items-center justify-center gap-2 overflow-hidden rounded-full border border-white/15 bg-gradient-to-br from-[#1a237e] to-[#10175d] text-white shadow-[0_14px_34px_rgba(10,16,70,0.38),0_2px_6px_rgba(10,16,70,0.24)] transition-transform active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary focus-visible:ring-offset-2`}
        >
          <GlintRing background={glint} />
          <motion.span
            aria-hidden
            className="grid place-items-center"
            animate={{ rotate: open ? 90 : 0 }}
            transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 30 }}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </motion.span>
          <span className="text-[15px] font-bold">{open ? "Close" : "Menu"}</span>
        </motion.button>
        {action && (
          <motion.button
            type="button"
            onClick={runAction}
            tabIndex={open ? -1 : undefined}
            aria-hidden={open || undefined}
            style={{ width: actionW }}
            className={`absolute right-0 top-0 ${expanded ? "z-[2]" : "z-0"} flex h-full items-center justify-center gap-2 overflow-hidden rounded-full border border-white/20 bg-gradient-to-br from-[#4cc0f0] to-[#1d8fc4] text-white shadow-[0_14px_34px_rgba(10,16,70,0.32),0_2px_6px_rgba(10,16,70,0.2)] transition-transform active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary focus-visible:ring-offset-2`}
          >
            <GlintRing background={actionGlint} />
            <span aria-hidden className="grid place-items-center">{action.icon}</span>
            <span className="whitespace-nowrap text-[15px] font-bold">{action.label}</span>
          </motion.button>
        )}
        </motion.div>
      </div>
    </div>,
    document.body,
  );
}
