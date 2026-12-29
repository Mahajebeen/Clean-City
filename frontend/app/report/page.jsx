"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Expected, PhotoInput, Priority, Road } from "../../components/Bits";
import Map from "../../components/Map";
import { useSession } from "../../components/Session";
import { api, locate } from "../../lib/api";

function VoiceNote({ onText, onError }) {
  const { voice } = useSession();
  const [state, setState] = useState("idle");
  const recorder = useRef(null);
  const timer = useRef(null);
  useEffect(() => () => {
    clearTimeout(timer.current);
    recorder.current?.stream.getTracks().forEach((t) => t.stop());
  }, []);

  if (!voice) return <small>Voice notes turn on when the ElevenLabs key is added.</small>;

  async function start() {
    onError("");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return onError("The microphone is blocked. Allow it in the browser, or type the problem.");
    }
    const parts = [];
    const r = new MediaRecorder(stream);
    recorder.current = r;
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = async () => {
      clearTimeout(timer.current);
      stream.getTracks().forEach((t) => t.stop());
      setState("reading");
      const type = r.mimeType.split(";")[0] || "audio/webm";
      const form = new FormData();
      form.append("audio", new Blob(parts, { type }), `voice.${type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"}`);
      try {
        const { text, guess } = await api("/transcribe", { method: "POST", form });
        if (text) onText(text, guess);
        else onError("No words were heard. Try again closer to the phone.");
      } catch (e) {
        onError(e.message);
      }
      setState("idle");
    };
    r.start();
    timer.current = setTimeout(() => r.state === "recording" && r.stop(), 60000);
    setState("recording");
  }

  return (
    <button type="button" className={state === "recording" ? "stop" : ""} disabled={state === "reading"}
      onClick={state === "recording" ? () => recorder.current.stop() : start}>
      {{ idle: "Say it instead", recording: "Stop recording", reading: "Writing it down…" }[state]}
    </button>
  );
}

const EMPTY = { category: "", description: "", place: "", near_sensitive: false, large_pile: false };

export default function Report() {
  const { categories, photo_ai } = useSession();
  const [photo, setPhoto] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [spot, setSpot] = useState(null);
  const [guess, setGuess] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const started = useRef(0);
  const latest = useRef(0);
  const set = (part) => setForm((f) => ({ ...f, ...part }));

  function suggest(g) {
    if (g.category) setGuess(g);
    setForm((f) => ({
      ...f,
      category: g.category || f.category,
      near_sensitive: f.near_sensitive || g.near_sensitive,
      large_pile: f.large_pile || g.large_pile,
    }));
  }

  async function check(image, description) {
    const turn = ++latest.current;
    setChecking(true);
    const data = new FormData();
    data.append("photo", image, "photo.jpg");
    data.append("description", description);
    try {
      const g = await api("/analyze", { method: "POST", form: data });
      if (turn === latest.current) suggest(g);
    } catch (e) {
      if (turn === latest.current) setError(e.message);
    }
    if (turn === latest.current) setChecking(false);
  }

  function pickPhoto(image) {
    started.current ||= Date.now();
    setError("");
    setPhoto(image);
    check(image, form.description);
    if (!spot) locate().then(setSpot).catch((e) => setError(e.message));
  }

  async function send(e) {
    e.preventDefault();
    if (!photo) return setError("Add a photo first.");
    if (!spot) return setError("Set the location: use your location or tap the map.");
    if (!form.category) return setError("Choose the type of problem.");
    setBusy(true);
    setError("");
    const data = new FormData();
    Object.entries({ ...form, ...spot }).forEach(([k, v]) => data.append(k, v));
    data.append("photo", photo, "photo.jpg");
    data.append("seconds", Math.round((Date.now() - started.current) / 1000));
    if (guess) {
      data.append("suggested_category", guess.category);
      data.append("suggested_by", guess.source);
    }
    try {
      setSent(await api("/complaints", { method: "POST", form: data }));
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  if (sent) {
    return (
      <main className="page narrow">
        <div className="ticket">
          <p>Your tracking number</p>
          <h1>{sent.code}</h1>
          <p>{sent.label} <Priority level={sent.priority} /></p>
          <p>Sent to {sent.department}</p>
        </div>
        <Expected c={sent} />
        <Road events={sent.events} ahead={sent.ahead} auto />
        <p className="row">
          <Link className="button main" href={`/complaints/${sent.id}`}>Track this report</Link>
          <button onClick={() => {
            setSent(null); setPhoto(null); setForm(EMPTY); setSpot(null); setGuess(null); started.current = 0;
          }}>Report another</button>
        </p>
      </main>
    );
  }

  return (
    <main className="page">
      <h1>Report garbage</h1>
      <form className="report" onSubmit={send}>
        <div>
          <PhotoInput label="Add a photo" onPhoto={pickPhoto} />
          {photo_ai && <small>The photo is checked by AI to suggest the problem type. Avoid showing faces.</small>}
          <label>What is wrong?
            <textarea rows={3} maxLength={1000} value={form.description}
              placeholder="The bin near the school is overflowing"
              onChange={(e) => set({ description: e.target.value })} />
          </label>
          <VoiceNote onError={setError} onText={(text, g) => {
            started.current ||= Date.now();
            const description = [form.description, text].filter(Boolean).join(" ");
            set({ description });
            if (photo) check(photo, description); else suggest(g);
          }} />
        </div>
        <div>
          <fieldset>
            <legend>Type of problem</legend>
            <p className="hint" aria-live="polite">
              {checking ? "Looking at the photo…" : guess
                ? `Suggested: ${categories[guess.category]}. ${guess.summary || ""} Change it if this is wrong.`
                : "Pick the closest one."}
            </p>
            <div className="choices">
              {Object.entries(categories).map(([key, text]) => (
                <label key={key}>
                  <input type="radio" name="category" checked={form.category === key}
                    onChange={() => set({ category: key })} />{text}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="tick"><input type="checkbox" checked={form.near_sensitive}
            onChange={(e) => set({ near_sensitive: e.target.checked })} />Near a school or hospital</label>
          <label className="tick"><input type="checkbox" checked={form.large_pile}
            onChange={(e) => set({ large_pile: e.target.checked })} />Large pile</label>
          <h2>Where is it?</h2>
          <p className="row">
            <button type="button" onClick={() => locate().then((s) => { setSpot(s); setError(""); }).catch((e) => setError(e.message))}>
              Use my location</button>
            <span>{spot ? "Location set. Tap the map to move it." : "Or tap the map."}</span>
          </p>
          <Map label="Choose the location" points={spot ? [{ id: 1, ...spot }] : []}
            onPick={(s) => { setSpot(s); setError(""); }} />
          <label>Landmark (optional)
            <input value={form.place} maxLength={200} placeholder="Opposite the bus stop"
              onChange={(e) => set({ place: e.target.value })} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="main wide" disabled={busy || checking}>{busy ? "Sending…" : "Send report"}</button>
        </div>
      </form>
    </main>
  );
}
