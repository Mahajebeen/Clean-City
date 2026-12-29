"use client";
import { useEffect, useRef, useState } from "react";
import { AHEAD, fromNow, shrink, STATUS, when } from "../lib/api";
import Speak from "./Speak";

export const Priority = ({ level }) => (
  <span className={`priority ${level}`}>{level[0].toUpperCase() + level.slice(1)} priority</span>
);

export function PhotoInput({ label, onPhoto, disabled }) {
  const [preview, setPreview] = useState("");
  const input = useRef(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  return (
    <div className={preview ? "shot has" : "shot"}>
      {preview && <img src={preview} alt="The photo you chose" />}
      <input ref={input} id="photo" type="file" accept="image/*" disabled={disabled} className="hide"
        onChange={async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          const small = await shrink(file);
          setPreview(URL.createObjectURL(small));
          onPhoto(small);
        }} />
      <label htmlFor="photo" className="button">{preview ? "Change photo" : label}</label>
    </div>
  );
}

/** One line for lists: when the site should be clean, or that it is late. */
export const Due = ({ c }) => c.due_at && (
  <span className={c.late ? "late" : ""}>
    {c.late ? `Late, was due ${when(c.due_at)}` : `Clean by ${when(c.due_at)}`}
  </span>
);

/** The big answer to "when will this be solved?" */
export const Expected = ({ c }) => c.due_at && (
  <section className={c.late ? "expected behind" : "expected"}>
    <p>{c.late ? "Running late. It was due by" : "Expected to be clean by"}</p>
    <strong>{when(c.due_at)}</strong>
    <p>{fromNow(c.due_at)}</p>
  </section>
);

/** The road from "received" to "closed". `ahead` holds the steps still to come. */
export function Road({ events, ahead = [], auto }) {
  return (
    <ol className="road">
      {events.map((e, i) => (
        <li key={e.id} className={i === events.length - 1 ? "here" : ""}>
          <strong>{STATUS[e.status]}</strong> <time dateTime={e.created_at}>{when(e.created_at)}</time>
          <p>{e.message}</p>
          <Speak src={`/api/events/${e.id}/voice`} text={e.message} auto={auto && i === events.length - 1} />
        </li>
      ))}
      {ahead.map((a) => (
        <li key={a.step} className="ahead">
          <strong>{AHEAD[a.step]}</strong>
          <p>{a.by ? `${new Date(a.by) < Date.now() ? "Was expected" : "Expected"} by ${when(a.by)}` : "After the site is cleaned"}</p>
        </li>
      ))}
    </ol>
  );
}
