import art from "../assets/coach-robot.webp";

/** The Finish Line coach: a cut-out picture whose eyes and mouth are drawn on its visor, so moods
 *  (`mood-*` on the parent), blinking and talking stay live. Units are the picture's own pixels. */
export function CoachRobot() {
  return (
    <svg className="coach" viewBox="0 0 571 449" fill="none" aria-hidden="true">
      <image href={art} width="571" height="449" />
      <g className="coach-face" transform="rotate(3 258 115)">
        <g className="robot-eyes" fill="#2BA3FF">
          <circle cx="232" cy="110" r="10" />
          <circle cx="284" cy="110" r="10" />
          <circle cx="232" cy="110" r="4.5" fill="#C9EBFF" />
          <circle cx="284" cy="110" r="4.5" fill="#C9EBFF" />
        </g>
        <g stroke="#5DB9FF" strokeWidth="5" strokeLinecap="round">
          <path className="robot-happy" d="M221 114c4-13 18-13 22 0M273 114c4-13 18-13 22 0" />
          <path className="robot-brow-worry" d="M220 97l18-6M296 97l-18-6" />
          <path className="robot-brow-firm" d="M220 91l20 6M296 91l-20 6" />
          <path className="coach-mouth" d="M249 128h18" />
        </g>
      </g>
    </svg>
  );
}
