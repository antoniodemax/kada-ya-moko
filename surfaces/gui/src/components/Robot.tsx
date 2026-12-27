import { useId } from "react";

/** The start-screen greeter: a glossy white robot on a lit podium, with the Kada ya Moko
 *  hand on its chest. Decorative (the greeting beside it carries the words). */
export function Robot() {
  const id = "robot-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const u = (name: string) => `url(#${id}-${name})`;
  return (
    <svg className="robot" viewBox="0 0 280 236" fill="none" aria-hidden="true">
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

      {/* arms: one resting, one raised in a wave */}
      <path d="M97 142c-17 5-23 18-20 34" stroke={u("metal")} strokeWidth="9" strokeLinecap="round" />
      <circle cx="78" cy="178" r="10" fill={u("shell")} />
      <path d="M183 142c17 1 27-10 30-27" stroke={u("metal")} strokeWidth="9" strokeLinecap="round" />
      <path d="M205 106v-13M213 104V88M221 107V94" stroke="#DCE6FB" strokeWidth="6.5" strokeLinecap="round" />
      <circle cx="213" cy="110" r="11.5" fill={u("shell")} />
      <circle cx="97" cy="143" r="12" fill={u("shell")} />
      <circle cx="183" cy="143" r="12" fill={u("shell")} />

      {/* body */}
      <rect x="126" y="112" width="28" height="18" fill={u("metal")} />
      <path d="M102 142c0-12 10-19 22-19h32c12 0 22 7 22 19 0 26-10 50-38 53-28-3-38-27-38-53z" fill={u("shell")} />
      <rect x="124" y="137" width="32" height="32" rx="9" fill={u("brand")} stroke="#BBD0FF" strokeWidth="1.5" />
      {/* the brand hand, same geometry as Icon "logo" */}
      <g transform="translate(125 138) scale(1.25)" fill="#FFFFFF">
        <path d="M7.5 11.5V5.8a1.7 1.7 0 0 1 3.4 0v5.7zM10.9 11.5v-8a1.7 1.7 0 0 1 3.4 0v8zM14.3 11.5V5.8a1.7 1.7 0 0 1 3.4 0v5.7z" />
        <path d="M6 11.5l.5-3A1.3 1.3 0 0 1 9 9l-.5 2.5z" />
        <rect x="6" y="11" width="12" height="10" rx="3" />
      </g>

      {/* head */}
      <rect x="138.5" y="11" width="3" height="14" fill={u("metal")} />
      <circle cx="140" cy="9" r="5" fill={u("eye")} />
      <rect x="77" y="56" width="16" height="34" rx="8" fill={u("brand")} />
      <rect x="187" y="56" width="16" height="34" rx="8" fill={u("brand")} />
      <rect x="84" y="22" width="112" height="96" rx="46" fill={u("shell")} />
      <rect x="96" y="45" width="88" height="56" rx="26" fill={u("visor")} stroke="#8FA6DA" strokeWidth="1.5" />
      <path d="M108 54c8-5 22-6 34-6" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
      <g className="robot-eyes" fill={u("eye")}>
        <ellipse cx="121" cy="70" rx="7" ry="9" />
        <ellipse cx="159" cy="70" rx="7" ry="9" />
      </g>
      <path d="M131 86c5 5 13 5 18 0" stroke="#6CC0FF" strokeWidth="3" strokeLinecap="round" />
      <path d="M106 34c7-5 15-7 24-7" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
