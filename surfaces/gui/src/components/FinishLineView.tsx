import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  finishLine,
  type FinishLineBox,
  type FinishLineMessage,
  type FinishLinePause,
  type FinishLineProject,
  type FinishLineState,
  type FinishLineWeakness,
} from "../api";
import { useRobotVoice } from "../robotVoice";
import { CoachRobot } from "./CoachRobot";
import { Icon } from "./Icon";

// The newest projects first; someone with fifty should not have to scroll past them all.
const SHOWN = 12;
// How often an open page looks for new commits by itself.
const LOOK_EVERY_MS = 3 * 60_000;

type Mood = "calm" | "happy" | "worried" | "stop";

// The robot's own lines in Kiswahili. The rest of the page follows the app's language.
const SWAHILI: Record<string, string> = {
  "finish.looking": "Naangalia miradi yako…",
  "finish.pick_line": "Una miradi {{n}} iliyo wazi. Chagua mmoja. Mingine isubiri.",
  "finish.chosen": "Chaguo zuri. Hii hapa hatua yako ndogo ya kwanza.",
  "finish.one_step": "Leo, hatua moja ndogo tu kwenye {{name}}. Basi.",
  "finish.slipped": "Ulikosa siku moja. Si mbaya. Unataka hatua ndogo zaidi?",
  "finish.step_done": "Hayo ni maendeleo ya kweli. Hii hapa hatua inayofuata.",
  "finish.ticked": "Nimeona kazi yako. Nimeweka tiki: {{boxes}}.",
  "finish.all_ticked": "Visanduku vyote vina tiki. Ijaribu mwenyewe, kisha uifunge.",
  "finish.no_commits": "Sioni kazi mpya bado. Fanya hatua hiyo, itume GitHub, kisha uniulize tena.",
  "finish.not_yours": "Naona kazi mpya, lakini haiko chini ya jina lako la GitHub, kwa hivyo siihesabu.",
  "finish.paused_line": "Nenda ukashughulikie dharura. {{name}} inakungoja hapa.",
  "finish.resumed_line": "Karibu tena. Tuendelee pale ulipoachia.",
  "finish.smaller_line": "Sawa, ndogo zaidi. Hata dakika tano zinahesabika.",
  "finish.stayed": "Hivyo ndivyo mambo yanavyokamilika.",
  "finish.dropped_line": "Umeuacha kwa kusudi, si kwa bahati mbaya. Chagua mwingine.",
  "finish.crossed": "Umemaliza {{name}}. Hiyo ndiyo sehemu ngumu, na umeiweza.",
  "finish.completed_line": "Miradi uliyokamilisha: {{n}}. Kila tiki ina ushahidi.",
  "finish.completed_none": "Bado hakuna mradi uliokamilika hapa. Wa kwanza ndio mgumu zaidi.",
  "finish.proved_line": "Nimekagua {{name}}. Kila kitu kina ushahidi. Umeukamilisha.",
  "finish.refuse": "Hapana. Tayari una {{name}} ambao haujaisha.",
};

type Line = string | [key: string, values?: Record<string, string | number>];

/** One project at a time: pick it, do one small step, prove it with a commit. The robot leads. */
export function FinishLineView() {
  const { t } = useTranslation();
  const voice = useRobotVoice();
  const { lang, speak } = voice;
  const tell = (key: string, values: Record<string, string | number> = {}) =>
    lang === "sw" ? SWAHILI[key].replace(/{{(\w+)}}/g, (_, k) => String(values[k])) : t(key, values);
  const [state, setState] = useState<FinishLineState | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [mood, setMood] = useState<Mood>("calm");
  // A fixed line is kept by key, so switching language retells it; the AI's words are kept as is.
  const [says, setSays] = useState<Line | null>(null);
  const [refusing, setRefusing] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [tab, setTab] = useState<"now" | "completed">("now");

  const run = useCallback(
    async (label: string, call: () => Promise<FinishLineState>): Promise<FinishLineState | null> => {
      setBusy(label);
      setError("");
      try {
        const next = await call();
        // Only the full overview carries the project list; the other answers keep the last one.
        setState((old) => ({ ...next, projects: next.projects ?? old?.projects ?? [] }));
        return next;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return null;
      } finally {
        setBusy("");
      }
    },
    [],
  );

  useEffect(() => {
    void run("load", finishLine.overview);
  }, [run]);

  // The page looks for new commits by itself: on opening, every few minutes, and on coming back.
  const look = useRef(() => {});
  look.current = () => {
    if (!state?.active || state.paused || pausing || busy || refusing || document.hidden) return;
    void run("look", () => finishLine.check(lang, true)).then((next) => {
      if (next?.result?.ticked.length || next?.result?.done) praise(next);
    });
  };
  const project = state?.active?.repo;
  useEffect(() => {
    if (!project) return;
    const now = () => look.current();
    now();
    const timer = window.setInterval(now, LOOK_EVERY_MS);
    document.addEventListener("visibilitychange", now);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", now);
    };
  }, [project]);

  const praise = (next: FinishLineState) => {
    const { message, ticked } = next.result!;
    if (next.active && !next.active.step) say("happy", ["finish.all_ticked"]);
    else say("happy", message || (ticked.length ? ["finish.ticked", { boxes: ticked.join(", ") }] : ["finish.step_done"]));
  };
  const say = (nextMood: Mood, line: Line) => {
    setMood(nextMood);
    setSays(line);
  };

  const active = state?.active;
  const now: Line =
    says ||
    (!state
      ? ["finish.looking"]
      : active
        ? [state.paused ? "finish.paused_line" : !active.step ? "finish.all_ticked" : active.slipped ? "finish.slipped" : "finish.one_step", { name: active.name }]
        : ["finish.pick_line", { n: state.projects?.length ?? 0 }]);
  const line = typeof now === "string" ? now : tell(...now);
  const ready = state !== null;
  useEffect(() => {
    if (ready) void speak(line);
  }, [ready, line, speak]);

  if (!state) {
    return (
      <Page>
        <Robot mood={error ? "worried" : "calm"} says={error || line} />
        {error && (
          <button className="fl-primary fl-center" onClick={() => void run("load", finishLine.overview)}>
            {t("finish.try_again")}
          </button>
        )}
      </Page>
    );
  }

  const { projects = [], finished, dropped, sample, paused, pauses = [] } = state;

  const show = (name: "now" | "completed") => {
    setTab(name);
    setRefusing(false);
    setPausing(false);
    setError("");
    setMood(name === "completed" && finished.length ? "happy" : "calm");
    setSays(name === "completed" ? (finished.length ? ["finish.completed_line", { n: finished.length }] : ["finish.completed_none"]) : null);
  };

  const check = async () => {
    const next = await run("check", () => finishLine.check(lang));
    if (!next?.result) return;
    const { done, message, ticked, others } = next.result;
    if (done || ticked.length) praise(next);
    else if (others && !next.result.commits) say("worried", ["finish.not_yours"]);
    else say("worried", message || ["finish.no_commits"]);
  };

  return (
    <Page>
      {sample && <p className="fl-sample">{t("finish.sample")}</p>}
      <Robot mood={active?.slipped && !paused && mood === "calm" ? "worried" : mood} says={line} talking={voice.talking} />
      <Talk
        voice={voice}
        onReply={say}
        reflecting={busy === "mirror"}
        blocked={!!busy}
        onReflect={async () => {
          const next = await run("mirror", () => finishLine.mirror(lang));
          if (next?.weakness) say("worried", next.weakness.weakness);
        }}
      />
      {error && (
        <p className="fl-error" role="alert">
          {error}
        </p>
      )}

      <div className="seg fl-tabs" role="tablist" aria-label={t("finish.title")}>
        {(["now", "completed"] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            className={tab === name ? "active" : ""}
            onClick={() => show(name)}
          >
            {name === "now" ? t("finish.tab_now") : t("finish.tab_completed", { n: finished.length })}
          </button>
        ))}
      </div>

      {tab === "completed" ? (
        <Completed
          finished={finished}
          projects={projects.filter((p) => p.repo !== active?.repo)}
          sample={sample}
          blocked={!!busy}
          busy={busy === "prove"}
          onProve={async (repo, done) => {
            const next = await run("prove", () => finishLine.prove(repo, done, lang));
            if (next) say("happy", ["finish.proved_line", { name: next.finished[next.finished.length - 1].name }]);
            return !!next;
          }}
        />
      ) : (
        <>
      {!active ? (
        <Picker
          projects={projects}
          busy={busy === "choose"}
          onChoose={async (repo, done) => {
            const next = await run("choose", () => finishLine.choose(repo, done, lang));
            if (next) say("happy", [next.active?.step ? "finish.chosen" : "finish.all_ticked"]);
          }}
        />
      ) : refusing ? (
        <Refusal
          name={active.name}
          progress={active.progress}
          busy={busy === "drop"}
          onStay={() => {
            setRefusing(false);
            say("happy", ["finish.stayed"]);
          }}
          onDrop={async (reason) => {
            if (await run("drop", () => finishLine.drop(reason))) {
              setRefusing(false);
              say("calm", ["finish.dropped_line"]);
            }
          }}
        />
      ) : paused ? (
        <>
          <Track active={active} />
          <section className="fl-step" data-testid="finish-paused">
            <h2>{t("finish.paused_title")}</h2>
            <p>{paused.reason}</p>
            <p className="fl-minutes">{t("finish.paused_note")}</p>
            <button
              className="fl-primary"
              disabled={!!busy}
              onClick={async () => {
                if (await run("resume", finishLine.resume)) say("happy", ["finish.resumed_line"]);
              }}
            >
              {t("finish.resume")}
            </button>
          </section>
        </>
      ) : pausing ? (
        <PauseForm
          name={active.name}
          busy={!!busy}
          onCancel={() => setPausing(false)}
          onPause={async (reason) => {
            if (await run("pause", () => finishLine.pause(reason))) {
              setPausing(false);
              say("calm", ["finish.paused_line", { name: active.name }]);
            }
          }}
        />
      ) : (
        <>
          <Track active={active} />
          {active.boxes ? (
            <Boxes boxes={active.boxes} repo={sample ? "" : active.repo} looking={busy === "look"} />
          ) : (
            busy && <p className="fl-note" role="status">{t("finish.making_boxes")}</p>
          )}
          {active.step && (
            <section className="fl-step" aria-busy={busy === "check" || busy === "smaller"}>
              <h2>{active.step.title}</h2>
              <p>{active.step.detail}</p>
              <p className="fl-minutes">{t("finish.minutes", { n: active.step.minutes })}</p>
              <div className="fl-actions">
                <button className="fl-primary" disabled={!!busy} onClick={() => void check()}>
                  {busy === "check" ? t("finish.checking") : t("finish.check")}
                </button>
                <button
                  className="fl-quiet"
                  disabled={!!busy}
                  onClick={async () => {
                    if (await run("smaller", () => finishLine.smaller(lang))) say("calm", ["finish.smaller_line"]);
                  }}
                >
                  {busy === "smaller" ? t("finish.thinking") : t("finish.smaller")}
                </button>
              </div>
            </section>
          )}
          <div className="fl-actions fl-foot">
            <button className="fl-quiet" disabled={!!busy} onClick={() => setPausing(true)}>
              {t("finish.pause")}
            </button>
            <button
              className="fl-quiet"
              disabled={!!busy}
              onClick={() => {
                setRefusing(true);
                say("stop", ["finish.refuse", { name: active.name }]);
              }}
            >
              {t("finish.new_project")}
            </button>
            <button
              className="fl-quiet"
              disabled={!!busy || (active.steps_done.length === 0 && active.progress === 0)}
              onClick={async () => {
                if (await run("finish", finishLine.finish)) {
                  setTab("completed");
                  say("happy", ["finish.crossed", { name: active.name }]);
                }
              }}
            >
              {t("finish.finished_it")}
            </button>
          </div>
          {active.steps_done.length > 0 && (
            <History title={t("finish.proved")} items={active.steps_done.map((s) => s.title)} />
          )}
          {pauses.length > 0 && <History title={t("finish.pauses")} items={[...pauses].reverse().map(pauseLine)} />}
        </>
      )}

      {!refusing && (active || state.days.some((d) => d.commits > 0)) && <Days days={state.days} name={active?.name} />}
      {!refusing && state.weakness && <Weakness found={state.weakness} past={state.past_weaknesses} />}

      {!active && dropped.length > 0 && (
        <History title={t("finish.dropped_list")} items={dropped.map((p) => `${p.name}: ${p.reason ?? ""}`)} />
      )}
        </>
      )}
    </Page>
  );
}

function Page({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <main className="flex-1 min-w-0 flex bg-paper">
      <div className="flex-1 min-w-0 overflow-y-auto hairline-scroll">
        <div className="fl-page" data-testid="finish-line">
          <h1 className="sr-only">{t("finish.title")}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}

function Robot({ mood, says, talking }: { mood: Mood; says: string; talking?: boolean }) {
  return (
    <div className="fl-lead">
      <div className={`robot fl-robot mood-${mood}${talking ? " talking" : ""}`} data-testid="finish-robot" data-mood={mood}>
        <CoachRobot />
      </div>
      <p className={"fl-says" + (says.length > 90 ? " long" : "")} role="status">
        {says}
      </p>
    </div>
  );
}

/** Talk to the robot by voice or typing, and ask it for the habit that holds you back. */
function Talk({
  voice,
  onReply,
  onReflect,
  reflecting,
  blocked,
}: {
  voice: ReturnType<typeof useRobotVoice>;
  onReply: (mood: Mood, line: string) => void;
  onReflect: () => void;
  reflecting: boolean;
  blocked: boolean;
}) {
  const { t } = useTranslation();
  const { lang } = voice;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [log, setLog] = useState<FinishLineMessage[]>([]);

  const send = async (words: string) => {
    if (!words.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const { reply, mood } = await finishLine.talk(words, lang, log);
      setLog([...log, { from: "me", text: words }, { from: "robot", text: reply }]);
      setText("");
      onReply(mood, reply);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const asked = log[log.length - 2]?.text;
  return (
    <section className="fl-talk">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input
          className="fl-input"
          aria-label={t("finish.talk_label")}
          placeholder={voice.listening ? t("finish.listening") : lang === "sw" ? "Ongea na SYNTRA…" : t("finish.talk_hint")}
          value={text}
          disabled={busy}
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
        />
        {voice.canHear && (
          <button
            type="button"
            className={"fl-quiet fl-mic" + (voice.listening ? " on" : "")}
            aria-pressed={voice.listening}
            disabled={busy}
            onClick={() => {
              setError("");
              voice.listen(
                (words, final) => {
                  setText(words);
                  if (final) void send(words);
                },
                (why) => setError(t(`finish.hear_${why}`)),
              );
            }}
          >
            <Icon name={voice.listening ? "stop" : "mic"} size={16} />
            {voice.listening ? t("finish.stop_listening") : t("finish.speak")}
          </button>
        )}
        <button className="fl-primary" type="submit" disabled={busy || !text.trim()}>
          {busy ? t("finish.answering") : t("finish.send")}
        </button>
      </form>
      <div className="fl-voice">
        <div className="seg" role="radiogroup" aria-label={t("finish.robot_language")}>
          {(["en", "sw"] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={lang === l}
              className={lang === l ? "active" : ""}
              onClick={() => voice.setLang(l)}
            >
              {l === "en" ? "English" : "Kiswahili"}
            </button>
          ))}
        </div>
        <button type="button" className="fl-quiet" aria-pressed={voice.muted} onClick={() => voice.setMuted(!voice.muted)}>
          {voice.muted ? t("finish.unmute") : t("finish.mute")}
        </button>
        <button type="button" className="fl-quiet" disabled={busy || blocked} onClick={onReflect}>
          {reflecting ? t("finish.reflecting") : t("finish.mirror")}
        </button>
      </div>
      {voice.canHear && <p className="fl-note">{t("finish.mic_note")}</p>}
      {voice.problem && !voice.muted && <p className="fl-note" role="status">{voice.problem}</p>}
      {error && (
        <p className="fl-error" role="alert">
          {error}
        </p>
      )}
      {asked && <p className="fl-asked">{t("finish.you_said", { text: asked })}</p>}
    </section>
  );
}

/** The way to the finish: the only place the page uses the brand gradient at length. */
function Track({ active }: { active: NonNullable<FinishLineState["active"]> }) {
  const { t } = useTranslation();
  const { progress, name, done, boxes = [] } = active;
  return (
    <section className="fl-track-box">
      <div className="fl-track-head">
        <strong>{name}</strong>
        {boxes.length > 0 && (
          <span>{t("finish.boxes_done", { n: boxes.filter((b) => b.at).length, total: boxes.length })}</span>
        )}
      </div>
      <div
        className="fl-track"
        role="progressbar"
        aria-label={t("finish.progress_label", { name })}
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${progress}%` }} />
        <i className="fl-flag" aria-hidden="true" />
      </div>
      <p>{t("finish.done_means", { done })}</p>
    </section>
  );
}

/** The checklist. Nobody ticks it by hand: each tick shows the commit that earned it. */
function Boxes({
  boxes,
  repo,
  looking,
}: {
  boxes: FinishLineBox[];
  repo: string; // empty for the sample projects, whose commits have no page
  looking?: boolean; // left out for a finished project, which is not checked again
}) {
  const { t } = useTranslation();
  const now = boxes.findIndex((b) => !b.at);
  return (
    <section className="fl-boxes" data-testid="finish-boxes" aria-busy={looking}>
      <ul>
        {boxes.map((box, i) => (
          <li key={i} className={box.at ? "ticked" : i === now ? "now" : ""}>
            <span className="fl-tick" role="img" aria-label={t(box.at ? "finish.box_done" : "finish.box_open")}>
              {box.at && <Icon name="check" size={13} />}
            </span>
            <span>
              {box.title}
              {box.commit && (
                <small>
                  {repo ? (
                    <a href={`https://github.com/${repo}/commit/${box.commit.sha}`} target="_blank" rel="noreferrer">
                      {box.commit.title}
                    </a>
                  ) : (
                    box.commit.title
                  )}
                </small>
              )}
            </span>
            {i === now && <em>{t("finish.box_now")}</em>}
          </li>
        ))}
      </ul>
      {looking !== undefined && <p className="fl-note">{looking ? t("finish.checking") : t("finish.boxes_note")}</p>}
    </section>
  );
}

/** Finished projects with their proof, and a way to add one that was finished before SYNTRA. */
function Completed({
  finished,
  projects,
  sample,
  blocked,
  busy,
  onProve,
}: {
  finished: FinishLineState["finished"];
  projects: FinishLineProject[];
  sample: boolean;
  blocked: boolean;
  busy: boolean;
  onProve: (repo: string, done: string) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [repo, setRepo] = useState("");
  const [done, setDone] = useState("");
  return (
    <div data-testid="finish-completed">
      {finished.length === 0 && <p className="fl-empty">{t("finish.completed_empty")}</p>}
      {[...finished].reverse().map((p, i) => (
        <details key={p.repo} className="fl-finished" open={i === 0}>
          <summary>
            <span className="fl-tick" aria-hidden="true">
              <Icon name="check" size={13} />
            </span>
            <strong>{p.name}</strong>
            {!!p.boxes?.length && (
              <span>{t("finish.boxes_done", { n: p.boxes.filter((b) => b.at).length, total: p.boxes.length })}</span>
            )}
          </summary>
          {p.done && <p>{t("finish.done_means", { done: p.done })}</p>}
          {!!p.boxes?.length && <Boxes boxes={p.boxes} repo={sample ? "" : p.repo} />}
        </details>
      ))}
      {!sample && projects.length > 0 && (
        <form
          className="fl-prove"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onProve(repo, done)) {
              setRepo("");
              setDone("");
            }
          }}
        >
          <h2>{t("finish.prove_title")}</h2>
          <p>{t("finish.prove_note")}</p>
          <label className="fl-label" htmlFor="fl-prove-repo">
            {t("finish.prove_which")}
          </label>
          <select id="fl-prove-repo" className="fl-input" value={repo} onChange={(e) => setRepo(e.target.value)}>
            <option value="">{t("finish.prove_pick")}</option>
            {projects.map((p) => (
              <option key={p.repo} value={p.repo}>
                {p.name}
              </option>
            ))}
          </select>
          <label className="fl-label" htmlFor="fl-prove-done">
            {t("finish.done_label")}
          </label>
          <input
            id="fl-prove-done"
            className="fl-input"
            value={done}
            maxLength={300}
            placeholder={t("finish.done_example")}
            onChange={(e) => setDone(e.target.value)}
          />
          <button className="fl-primary" type="submit" disabled={blocked || !repo || !done.trim()}>
            {busy ? t("finish.proving") : t("finish.prove")}
          </button>
        </form>
      )}
    </div>
  );
}

const dayName = (date: string, lang: string, style: "narrow" | "long") =>
  new Date(`${date}T12:00:00`).toLocaleDateString(lang, style === "long" ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "narrow" });

function Days({ days, name }: { days: FinishLineState["days"]; name?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <section className="fl-days" data-testid="finish-days">
      <h2>{t(name ? "finish.days_on" : "finish.days_title", { name, n: days.filter((d) => d.commits > 0).length, total: days.length })}</h2>
      <ol>
        {days.map((d) => {
          const label = `${dayName(d.date, i18n.language, "long")}: ${t("finish.commits", { count: d.commits })}`;
          return (
            <li key={d.date} title={label}>
              <i className={d.commits ? "on" : ""} aria-hidden="true" />
              <span aria-hidden="true">{dayName(d.date, i18n.language, "narrow")}</span>
              <span className="sr-only">{label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Weakness({ found, past }: { found: FinishLineWeakness; past: FinishLineWeakness[] }) {
  const { t } = useTranslation();
  const n = found.numbers;
  const score = (w: FinishLineWeakness) => {
    const judged = w.kept.filter((k) => k !== null);
    return judged.length ? t("finish.rule_score", { n: judged.filter(Boolean).length, total: judged.length }) : t("finish.rule_waiting");
  };
  return (
    <section className="fl-mirror" data-testid="finish-mirror">
      <h2>{t("finish.mirror_title")}</h2>
      <p>{found.weakness}</p>
      <ul>
        <li>{t("finish.n_started", { n: n.started_this_year })}</li>
        <li>{t("finish.n_stopped", { n: n.stopped_in_a_week, total: n.projects })}</li>
        {n.recent_commits !== undefined && (
          <li>{t("finish.n_polish", { n: n.polish_commits, total: n.recent_commits })}</li>
        )}
        {n.missed_steps + n.smaller_steps > 0 && (
          <li>{t("finish.n_slips", { missed: n.missed_steps, smaller: n.smaller_steps })}</li>
        )}
      </ul>
      <h3>{t("finish.mirror_improve")}</h3>
      <p>
        <strong>{t(`finish.rule_${found.rule}`)}</strong> {found.improve}
      </p>
      <div className="fl-kept">
        {found.kept.map((k, i) => (
          <i key={i} className={k === null ? "" : k ? "yes" : "no"} aria-hidden="true">
            {k !== null && <Icon name={k ? "check" : "x"} size={12} />}
          </i>
        ))}
        <span>{score(found)}</span>
      </div>
      <h3>{t("finish.mirror_strength")}</h3>
      <p>{found.strength}</p>
      {past.length > 0 && (
        <History
          title={t("finish.past_weaknesses")}
          items={[...past].reverse().map((w) => `${w.weakness} ${t(`finish.rule_${w.rule}`)} ${score(w)}`)}
        />
      )}
    </section>
  );
}

function Picker({
  projects,
  busy,
  onChoose,
}: {
  projects: FinishLineProject[];
  busy: boolean;
  onChoose: (repo: string, done: string) => void;
}) {
  const { t } = useTranslation();
  const [repo, setRepo] = useState("");
  const [done, setDone] = useState("");
  const [all, setAll] = useState(false);
  const age = (iso: string) => {
    const days = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000));
    return days < 1 ? t("finish.today") : t("finish.days_ago", { count: days });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (repo && done.trim() && !busy) onChoose(repo, done);
  };
  if (!projects.length) return <p className="fl-empty">{t("finish.no_projects")}</p>;
  return (
    <form className="fl-picker" onSubmit={submit}>
      <fieldset>
        <legend>{t("finish.which")}</legend>
        {(all ? projects : projects.slice(0, SHOWN)).map((p) => (
          <label key={p.repo} className="fl-project">
            <input type="radio" name="project" checked={repo === p.repo} onChange={() => setRepo(p.repo)} />
            <span>
              <strong>{p.name}</strong>
              {p.about && <small>{p.about}</small>}
            </span>
            <small className="fl-age">{t("finish.untouched", { when: age(p.touched) })}</small>
          </label>
        ))}
        {!all && projects.length > SHOWN && (
          <button type="button" className="fl-quiet fl-more" onClick={() => setAll(true)}>
            {t("finish.show_all", { n: projects.length })}
          </button>
        )}
      </fieldset>
      <label className="fl-label" htmlFor="fl-done">
        {t("finish.done_label")}
      </label>
      <input
        id="fl-done"
        className="fl-input"
        value={done}
        maxLength={300}
        placeholder={t("finish.done_example")}
        onChange={(e) => setDone(e.target.value)}
      />
      <button className="fl-primary" type="submit" disabled={busy || !repo || !done.trim()}>
        {busy ? t("finish.thinking") : t("finish.commit")}
      </button>
    </form>
  );
}

function Refusal({
  name,
  progress,
  busy,
  onStay,
  onDrop,
}: {
  name: string;
  progress: number | null;
  busy: boolean;
  onStay: () => void;
  onDrop: (reason: string) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  return (
    <section className="fl-refusal" data-testid="finish-refusal">
      <h2>{t("finish.refuse_title", { n: progress ?? 0 })}</h2>
      <button className="fl-primary" onClick={onStay}>
        {t("finish.stay", { name })}
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onDrop(reason);
        }}
      >
        <label className="fl-label" htmlFor="fl-reason">
          {t("finish.reason_label", { name })}
        </label>
        <textarea id="fl-reason" className="fl-input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="fl-quiet" type="submit" disabled={busy || reason.trim().length < 15}>
          {t("finish.drop", { name })}
        </button>
      </form>
    </section>
  );
}

function PauseForm({
  name,
  busy,
  onCancel,
  onPause,
}: {
  name: string;
  busy: boolean;
  onCancel: () => void;
  onPause: (reason: string) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  return (
    <form
      className="fl-step"
      onSubmit={(e) => {
        e.preventDefault();
        onPause(reason);
      }}
    >
      <label className="fl-label" htmlFor="fl-pause">
        {t("finish.pause_label")}
      </label>
      <input
        id="fl-pause"
        className="fl-input"
        autoFocus
        value={reason}
        maxLength={200}
        placeholder={t("finish.pause_example")}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="fl-actions">
        <button className="fl-primary" type="submit" disabled={busy || reason.trim().length < 5}>
          {t("finish.pause_confirm", { name })}
        </button>
        <button className="fl-quiet" type="button" onClick={onCancel}>
          {t("finish.pause_cancel")}
        </button>
      </div>
    </form>
  );
}

const pauseLine = (p: FinishLinePause) => `${new Date(p.at).toLocaleDateString()}: ${p.reason}`;

function History({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="fl-history">
      <h2>{title}</h2>
      <ul>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </section>
  );
}
