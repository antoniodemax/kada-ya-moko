import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

const HELLO = "robot.hi";
const REPLIES = ["robot.ready", "robot.make"] as const;
// The hello repeats on this beat; each greeting types itself out, holds, then clears.
const REPEAT_MS = 8000;
const TYPE_MS = 60;
const GREETING_MS = 5200;

/** The start-screen greeter: a glossy white robot on a lit podium. Its chest badge is
 *  three minds linked to one centre. It waves and types a hello every few seconds, blinks,
 *  watches the pointer, and answers when clicked. Motion lives in glass.css and is off under reduced motion. */
export function Robot() {
  const { t } = useTranslation();
  const [line, setLine] = useState("");
  const [typed, setTyped] = useState(0);
  const [clicked, setClicked] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const replies = useRef(0);
  const text = line ? t(line) : "";

  const greet = useCallback((key: string, byClick: boolean) => {
    setLine(key);
    setTyped(0);
    setClicked(byClick);
  }, []);

  // One greeting at a time: a click restarts the beat, so the two never talk over each other.
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const hello = () => {
      if (!document.hidden) greet(HELLO, false);
    };
    const first = beat === 0 ? window.setTimeout(hello, 500) : undefined;
    const repeat = window.setInterval(hello, REPEAT_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(repeat);
    };
  }, [beat, greet]);

  useEffect(() => {
    if (!text) return;
    const typing = window.setInterval(() => setTyped((n) => Math.min(n + 1, text.length)), TYPE_MS);
    const done = window.setTimeout(() => setLine(""), GREETING_MS);
    return () => {
      window.clearInterval(typing);
      window.clearTimeout(done);
    };
  }, [text, beat]);

  const answer = () => {
    greet(REPLIES[replies.current++ % REPLIES.length], true);
    setBeat((n) => n + 1);
  };

  // The eyes follow the pointer: a few drawing units at most, written straight to CSS
  // variables so moving the mouse never re-renders the page.
  useEffect(() => {
    let frame = 0;
    const look = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const el = button.current;
        if (!el) return;
        const box = el.getBoundingClientRect();
        const dx = e.clientX - (box.left + box.width / 2);
        const dy = e.clientY - (box.top + box.height * 0.3);
        const reach = Math.max(Math.hypot(dx, dy), 160);
        el.style.setProperty("--look-x", `${((dx / reach) * 7).toFixed(2)}px`);
        el.style.setProperty("--look-y", `${((dy / reach) * 4.5).toFixed(2)}px`);
      });
    };
    window.addEventListener("pointermove", look, { passive: true });
    return () => {
      window.removeEventListener("pointermove", look);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <button
      ref={button}
      type="button"
      className={"robot" + (text ? " greeting-now" : "")}
      aria-label={t("robot.say_hi")}
      data-testid="robot"
      onClick={answer}
    >
      {/* Keyed by the beat so a click mid-wave starts the wave over. */}
      <RobotArt key={beat} />
      {text ? (
        <span className="robot-says" aria-hidden="true">
          {text.slice(0, typed)}
          <i className="robot-cursor" />
          {/* Untyped text still takes up room, so the bubble never resizes. */}
          <span className="robot-untyped">{text.slice(typed)}</span>
        </span>
      ) : null}
      {/* Only a click is announced; reading the repeating hello aloud would be noise. */}
      <span className="sr-only" role="status">
        {clicked ? text : ""}
      </span>
    </button>
  );
}

/** Moods come from CSS (`mood-happy`, `mood-worried`, `mood-stop` on a `.robot` parent). */
export function RobotArt() {
  const id = "robot-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const u = (name: string) => `url(#${id}-${name})`;
  return (
    <svg viewBox="0 0 280 236" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-shell`} cx="0.36" cy="0.2" r="0.95">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.5" stopColor="#EEF3FE" />
          <stop offset="0.8" stopColor="#C3D1EE" />
          <stop offset="1" stopColor="#93A8D6" />
        </radialGradient>
        <linearGradient id={`${id}-visor`} x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor="#1B2650" />
          <stop offset="0.45" stopColor="#060A1C" />
          <stop offset="1" stopColor="#111C46" />
        </linearGradient>
        <linearGradient id={`${id}-brand`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2F7BFF" />
          <stop offset="0.55" stopColor="#5558F2" />
          <stop offset="1" stopColor="#8B4DF5" />
        </linearGradient>
        <linearGradient id={`${id}-metal`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7C8DB8" />
          <stop offset="0.25" stopColor="#F4F7FF" />
          <stop offset="0.6" stopColor="#A9B8DB" />
          <stop offset="1" stopColor="#6577A8" />
        </linearGradient>
        <radialGradient id={`${id}-eye`}>
          <stop offset="0" stopColor="#D4F1FF" />
          <stop offset="0.55" stopColor="#5DB9FF" />
          <stop offset="1" stopColor="#2F7BFF" />
        </radialGradient>
        <radialGradient id={`${id}-halo`}>
          <stop offset="0" stopColor="#4C86FF" stopOpacity="0.5" />
          <stop offset="1" stopColor="#4C86FF" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* podium */}
      <ellipse cx="140" cy="206" rx="138" ry="30" fill={u("halo")} />
      <path d="M36 194v12c0 13 47 23 104 23s104-10 104-23v-12z" fill={u("metal")} />
      <path d="M36 203c0 13 47 23 104 23s104-10 104-23" stroke="#3B82FF" strokeWidth="3" />
      <ellipse cx="140" cy="194" rx="104" ry="22" fill="#E9F0FF" stroke="#FFFFFF" strokeWidth="1.5" />
      <ellipse cx="140" cy="194" rx="82" ry="16" fill="#CFDFFF" stroke={u("brand")} strokeWidth="3" />

      {/* arms: one resting, one raised, waving from shoulder and wrist */}
      <path d="M97 142c-17 5-23 18-20 34" stroke={u("metal")} strokeWidth="9" strokeLinecap="round" />
      <circle cx="78" cy="178" r="10" fill={u("shell")} />
      <g className="robot-arm">
      <path d="M183 142c17 1 27-10 30-27" stroke={u("metal")} strokeWidth="9" strokeLinecap="round" />
      <g className="robot-hand">
      <path d="M205 106v-13M213 104V88M221 107V94" stroke="#DCE6FB" strokeWidth="6.5" strokeLinecap="round" />
      <circle cx="213" cy="110" r="11.5" fill={u("shell")} />
      </g>
      </g>
      <circle cx="97" cy="143" r="12" fill={u("shell")} />
      <circle cx="183" cy="143" r="12" fill={u("shell")} />

      {/* body */}
      <rect x="126" y="112" width="28" height="18" fill={u("metal")} />
      <path d="M102 142c0-12 10-19 22-19h32c12 0 22 7 22 19 0 26-10 50-38 53-28-3-38-27-38-53z" fill={u("shell")} />
      <rect x="124" y="137" width="32" height="32" rx="9" fill={u("brand")} stroke="#BBD0FF" strokeWidth="1.5" />
      <path d="M140 154l-8-6M140 154l8-6M140 154v9" stroke="#FFFFFF" strokeWidth="2" />
      <g fill="#FFFFFF">
        <circle cx="140" cy="154" r="4" />
        <circle cx="131.5" cy="147.5" r="2.8" />
        <circle cx="148.5" cy="147.5" r="2.8" />
        <circle cx="140" cy="163.5" r="2.8" />
      </g>

      <g className="robot-head">
      <rect x="138.5" y="11" width="3" height="14" fill={u("metal")} />
      <circle className="robot-antenna" cx="140" cy="9" r="5" fill={u("eye")} />
      <rect x="77" y="56" width="16" height="34" rx="8" fill={u("brand")} />
      <rect x="187" y="56" width="16" height="34" rx="8" fill={u("brand")} />
      <rect x="84" y="22" width="112" height="96" rx="46" fill={u("shell")} />
      <rect x="96" y="45" width="88" height="56" rx="26" fill={u("visor")} stroke="#8FA6DA" strokeWidth="1.5" />
      <path d="M108 54c8-5 22-6 34-6" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
      <g className="robot-gaze">
      <g className="robot-eyes" fill={u("eye")}>
        <ellipse cx="121" cy="70" rx="7" ry="9" />
        <ellipse cx="159" cy="70" rx="7" ry="9" />
      </g>
      <path
        className="robot-happy"
        d="M113 73c3-9 13-9 16 0M151 73c3-9 13-9 16 0"
        stroke="#8FD6FF"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      </g>
      <g stroke="#6CC0FF" strokeWidth="3" strokeLinecap="round">
        <path className="robot-smile" d="M131 86c5 5 13 5 18 0" />
        <path className="robot-frown" d="M132 90c4-5 12-5 16 0" />
        <path className="robot-flat" d="M132 88h16" />
        <path className="robot-brow-worry" d="M112 59l14-5M168 59l-14-5" />
        <path className="robot-brow-firm" d="M112 55l15 5M168 55l-15 5" />
      </g>
      <path d="M106 34c7-5 15-7 24-7" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
      </g>
    </svg>
  );
}
