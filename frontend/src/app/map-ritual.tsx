import { useEffect, useRef, useState } from "react";
import { Hourglass, Map as MapIcon, WandSparkles } from "lucide-react";
import { useSaved } from "./core";
import { watchMapIdle } from "./map-idle";
import "./map-ritual.css";

type Phase = "sealed" | "opening" | "open" | "closing";
const delays = [
  [15, "15 seconds"],
  [30, "30 seconds"],
  [60, "1 minute"],
  [120, "2 minutes"],
  [300, "5 minutes"],
  [600, "10 minutes"],
  [900, "15 minutes"],
  [1800, "30 minutes"],
  [0, "Never"],
] as const;

// Alternating boot prints travel from the compass onto the opening sheet.
function InkTrail() {
  return (
    <svg className="folio-track" viewBox="0 0 300 450" aria-hidden>
      {[
        [125, 393, -2],
        [137, 367, 7],
        [131, 343, 24],
        [156, 325, 34],
        [164, 297, 38],
        [192, 289, 59],
        [207, 265, 43],
        [226, 251, 24],
        [223, 223, -9],
        [226, 197, -33],
        [203, 183, -50],
        [190, 165, -65],
      ].map(([x, y, a], i) => (
        <path
          key={i}
          style={{ animationDelay: 475 + i * 49 + "ms" }}
          transform={
            "translate(" +
            x +
            " " +
            y +
            ") rotate(" +
            a +
            ") scale(" +
            (i % 2 ? 1 : -1) +
            " 1)"
          }
          fill="currentColor"
          d="M-3 1Q-8-10-1-10Q6-10 3 1ZM-3 3H3V7Q0 9-3 7Z"
        />
      ))}
    </svg>
  );
}
export function useMapRitual(targeted: boolean) {
  // Intentional deep links (Accio, planner and progress) reveal the requested concept directly.
  const [phase, setPhase] = useState<Phase>(() =>
    targeted ? "opening" : "sealed",
  );
  const [seconds, setSeconds] = useSaved("map-idle-seconds", 300);
  const [expired, setExpired] = useState(false);
  const coverButton = useRef<HTMLButtonElement>(null);
  const foldButton = useRef<HTMLButtonElement>(null);
  const previous = useRef(phase);
  function reveal() {
    setExpired(false);
    setPhase((p) => (p === "open" ? p : "opening"));
  }
  function fold(idle = false) {
    setExpired(idle);
    setPhase("closing");
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
  }
  useEffect(() => {
    if (phase === "opening" || phase === "closing") {
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      const timer = setTimeout(
        () => setPhase(phase === "opening" ? "open" : "sealed"),
        reduced ? 0 : phase === "opening" ? 1650 : 950,
      );
      return () => clearTimeout(timer);
    }
    if (
      previous.current !== phase &&
      !document.querySelector('[role="dialog"]')
    ) {
      (phase === "open" ? foldButton : coverButton).current?.focus({
        preventScroll: true,
      });
    }
    previous.current = phase;
  }, [phase]);
  useEffect(() => {
    if (phase !== "open") return;
    return watchMapIdle(seconds, () => fold(true));
  }, [phase, seconds]);
  const timer = (
    <label
      className="map-timeout"
      title="Fold the map automatically after inactivity"
    >
      <Hourglass aria-hidden />
      <span>Fold after inactivity</span>
      <select
        aria-label="Fold after inactivity"
        value={seconds}
        onChange={(e) => setSeconds(Number(e.target.value))}
      >
        {delays.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  return {
    phase,
    reveal,
    controls: (
      <div className="map-controls">
        {timer}
        <button className="close-map" ref={foldButton} onClick={() => fold()}>
          <MapIcon aria-hidden />
          Fold map
        </button>
      </div>
    ),
    cover:
      phase === "open" ? null : (
        <div className="map-lid" inert={phase !== "sealed"}>
          <div className="folio-scene">
            <button
              className="folio-cover"
              onClick={reveal}
              aria-label="Reveal the Marauder’s Map"
              title="Reveal the Marauder’s Map"
            >
              <span className="folio-leaf left-leaf" aria-hidden />
              <span className="folio-leaf right-leaf" aria-hidden />
              <span className="folio-glint" aria-hidden />
            </button>
            {phase === "opening" && <InkTrail />}
          </div>
          <div className="map-invocation">
            <button className="map-spell" onClick={reveal} ref={coverButton}>
              <WandSparkles aria-hidden />
              Mischief Managed
            </button>
            {timer}
          </div>
          {expired && (
            <span className="map-expired" role="status">
              Map folded after inactivity
            </span>
          )}
        </div>
      ),
  };
}
