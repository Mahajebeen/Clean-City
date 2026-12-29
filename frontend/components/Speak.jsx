"use client";
import { useCallback, useEffect, useRef, useState } from "react";

let stopCurrent = () => {};

/** Reads `text` aloud with ElevenLabs (`src`), or the browser's voice if that is not available. */
export default function Speak({ src, text, auto = false, label = "Play voice" }) {
  const [playing, setPlaying] = useState(false);
  const [backup, setBackup] = useState(false);
  const line = useRef(null); // Chrome can drop a sentence midway if nothing holds on to it

  const play = useCallback(async () => {
    stopCurrent();
    let stopped = false;
    let audio;
    let url;
    const finish = () => {
      if (stopped) return;
      stopped = true;
      audio?.pause();
      if (url) URL.revokeObjectURL(url);
      window.speechSynthesis?.cancel();
      setPlaying(false);
    };
    stopCurrent = finish;
    setPlaying(true);
    try {
      const reply = await fetch(src);
      if (!reply.ok) throw new Error("no audio");
      url = URL.createObjectURL(await reply.blob());
      if (stopped) return;
      audio = new Audio(url);
      audio.onended = finish;
      audio.onerror = finish;
      await audio.play();
      setBackup(false);
    } catch (e) {
      // NotAllowedError: the browser wants a tap before it plays sound.
      if (stopped || e.name === "NotAllowedError" || !window.speechSynthesis) return finish();
      setBackup(true);
      const words = new SpeechSynthesisUtterance(text);
      line.current = words;
      words.lang = "en-IN";
      words.onend = finish;
      words.onerror = finish;
      window.speechSynthesis.speak(words);
    }
  }, [src, text]);

  // The short delay matters: in development React mounts, unmounts and mounts again,
  // and only the last mount should start speaking.
  useEffect(() => {
    const timer = auto ? setTimeout(play, 50) : null;
    return () => { clearTimeout(timer); stopCurrent(); };
  }, [auto, play]);

  return (
    <span className="speak">
      <button type="button" className="voice" onClick={playing ? () => stopCurrent() : play}>
        <span className={playing ? "wave on" : "wave"} aria-hidden="true"><i /><i /><i /><i /></span>
        {playing ? "Stop" : label}
      </button>
      {backup && <small>Using this device's voice. ElevenLabs is not available.</small>}
    </span>
  );
}
