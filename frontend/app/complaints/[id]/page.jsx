"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Expected, Priority, Road } from "../../../components/Bits";
import { api } from "../../../lib/api";

export default function Track() {
  const { id } = useParams();
  const [c, setC] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = () => api(`/complaints/${id}`).then(setC).catch((e) => setError(e.message));
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [id]);

  async function answer(clean) {
    setBusy(true);
    setError("");
    try {
      setC(await api(`/complaints/${id}/confirm`, { method: "POST", json: { clean } }));
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  return (
    <main className="page narrow">
      {error && <p className="error" role="alert">{error}</p>}
      {c && <>
        <h1>{c.label}</h1>
        <p>{c.code} <Priority level={c.priority} /></p>
        <p>{[c.department, c.place].filter(Boolean).join(", ")}</p>
        <Expected c={c} />
        <div className="pair">
          <figure><img src={c.photo_before} alt="The site when you reported it" /><figcaption>Before</figcaption></figure>
          {c.photo_after && <figure><img src={c.photo_after} alt="The site after cleaning" /><figcaption>After</figcaption></figure>}
        </div>
        {c.status === "resolved" && (
          <section className="ask">
            <h2>Is the site clean now?</h2>
            <p className="row">
              <button className="main" disabled={busy} onClick={() => answer(true)}>Yes, it is clean</button>
              <button disabled={busy} onClick={() => answer(false)}>No, send them back</button>
            </p>
          </section>
        )}
        <Road events={c.events} ahead={c.ahead} />
      </>}
    </main>
  );
}
