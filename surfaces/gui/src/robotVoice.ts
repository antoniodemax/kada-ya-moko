// The Finish Line robot's voice and ears: English and Kiswahili.
import { useCallback, useEffect, useRef, useState } from "react";
import { finishLineVoice } from "./api";

export type RobotLang = "en" | "sw";
export type HearError = "blocked" | "silent" | "failed";

const MUTE_KEY = "syntra.robot-muted";
const LANG_KEY = "syntra.robot-lang";
const HEAR_LANG: Record<RobotLang, string> = { en: "en-KE", sw: "sw-KE" };

const Recognition = (): any => (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

export function useRobotVoice() {
  const [muted, setMutedState] = useState(() => localStorage.getItem(MUTE_KEY) === "1");
  const [lang, setLangState] = useState<RobotLang>(() => (localStorage.getItem(LANG_KEY) === "sw" ? "sw" : "en"));
  const [talking, setTalking] = useState(false);
  const [problem, setProblem] = useState(""); // why Grok's voice did not work
  const [listening, setListening] = useState(false);
  // Each new line, and each stop, makes everything started before it out of date.
  const turn = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const ear = useRef<any>(null);

  const hush = useCallback(() => {
    turn.current++;
    window.speechSynthesis?.cancel();
    audio.current?.pause();
    audio.current = null;
    setTalking(false);
  }, []);

  const speak = useCallback(
    async (text: string) => {
      hush();
      if (muted || !text) return;
      const mine = turn.current;
      const during = (on: boolean) => () => turn.current === mine && setTalking(on);
      let sound: Blob | null = null;
      try {
        sound = await finishLineVoice(text, lang);
        if (turn.current === mine) setProblem("");
      } catch (e) {
        if (turn.current !== mine) return;
        setProblem(e instanceof Error ? e.message : String(e));
        sound = await finishLineVoice(text, lang, true).catch(() => null);
      }
      if (turn.current !== mine) return;
      if (!sound) {
        const synth = window.speechSynthesis;
        const voices = synth?.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang)) ?? [];
        if (!synth || (lang === "sw" && !voices.length)) return;
        const line = new SpeechSynthesisUtterance(text);
        line.lang = lang === "sw" ? "sw-KE" : "en-GB";
        const voice = voices.find((v) => v.name.includes("UK English Male")) ?? voices[0];
        if (voice) line.voice = voice;
        line.onstart = during(true);
        line.onend = line.onerror = during(false);
        synth.speak(line);
        return;
      }
      const url = URL.createObjectURL(sound);
      const player = new Audio(url);
      audio.current = player;
      player.onplay = during(true);
      player.onpause = player.onended = () => {
        URL.revokeObjectURL(url);
        during(false)();
      };
      await player.play().catch(() => {}); // blocked until the first click on the page
    },
    [hush, lang, muted],
  );

  const listen = useCallback(
    (onWords: (words: string, final: boolean) => void, onError: (why: HearError) => void) => {
      if (ear.current) {
        ear.current.stop();
        return;
      }
      hush(); // or it would hear itself
      const recognition = new (Recognition())();
      ear.current = recognition;
      recognition.lang = HEAR_LANG[lang];
      recognition.interimResults = true;
      recognition.onresult = (e: any) => {
        const results = Array.from(e.results) as any[];
        onWords(results.map((r) => r[0].transcript).join(""), results[results.length - 1].isFinal);
      };
      recognition.onerror = (e: any) => {
        if (e.error === "aborted") return;
        const known: Record<string, HearError> = {
          "not-allowed": "blocked",
          "service-not-allowed": "blocked",
          "no-speech": "silent",
        };
        onError(known[e.error] ?? "failed");
      };
      recognition.onend = () => {
        ear.current = null;
        setListening(false);
      };
      recognition.start();
      setListening(true);
    },
    [hush, lang],
  );

  // Leaving the page ends both.
  useEffect(
    () => () => {
      hush();
      ear.current?.abort();
    },
    [hush],
  );

  return {
    muted,
    lang,
    talking,
    problem,
    listening,
    canHear: Boolean(Recognition()),
    speak,
    listen,
    setMuted: (on: boolean) => {
      localStorage.setItem(MUTE_KEY, on ? "1" : "");
      if (on) hush();
      setMutedState(on);
    },
    setLang: (next: RobotLang) => {
      localStorage.setItem(LANG_KEY, next);
      ear.current?.abort();
      hush();
      setLangState(next);
    },
  };
}
