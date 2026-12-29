"use client";
import { useCallback, useEffect, useState } from "react";
import { Due, PhotoInput, Priority } from "../../components/Bits";
import Map from "../../components/Map";
import { api, locate, when } from "../../lib/api";

const far = (m) => (m == null ? "" : m < 1000 ? `${m} m away` : `${(m / 1000).toFixed(1)} km away`);

export default function Worker() {
  const [rows, setRows] = useState(null);
  const [here, setHere] = useState(null);
  const [active, setActive] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() =>
    api("/complaints" + (here ? `?lat=${here.lat}&lng=${here.lng}` : "")).then(setRows).catch((e) => setError(e.message)), [here]);
  useEffect(() => { locate().then(setHere).catch(() => {}); }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);

  const todo = rows?.filter((c) => ["assigned", "reopened"].includes(c.status)) || [];
  const finished = rows?.filter((c) => ["resolved", "confirmed"].includes(c.status)) || [];

  async function finish(id) {
    if (!photo) return setError("Add a photo of the clean site first.");
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("photo", photo, "after.jpg");
    try {
      await api(`/complaints/${id}/resolve`, { method: "POST", form });
      setActive(null);
      setPhoto(null);
      await load();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  return (
    <main className="page">
      <h1>My tasks</h1>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="desk">
        <section>
          <p>{todo.length ? "Most urgent first, then nearest." : rows && "No tasks right now. New ones appear here."}</p>
          <ul className="list">
            {todo.map((c) => (
              <li key={c.id}>
                <img src={c.photo_before} alt="The site to clean" />
                <div>
                  <strong>{c.label}</strong>
                  <p>{[c.code, c.place, far(c.distance)].filter(Boolean).join(", ")}</p>
                  <p><Priority level={c.priority} /> {c.status === "reopened" && <b>Resident says it is not clean yet</b>}</p>
                  <p><Due c={c} /></p>
                  {c.description && <p>{c.description}</p>}
                  <p className="row">
                    <a className="button" target="_blank" rel="noreferrer"
                      href={`https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`}>Directions</a>
                    {active !== c.id && <button className="main" onClick={() => { setActive(c.id); setPhoto(null); setError(""); }}>Finish task</button>}
                  </p>
                  {active === c.id && <>
                    <PhotoInput label="Add photo of the clean site" onPhoto={setPhoto} />
                    <button className="main wide" disabled={busy} onClick={() => finish(c.id)}>{busy ? "Sending…" : "Mark as cleaned"}</button>
                  </>}
                </div>
              </li>
            ))}
          </ul>
          {finished.length > 0 && <>
            <h2>Finished</h2>
            <ul>{finished.map((c) => (
              <li key={c.id}>{c.code}, {c.label}, {when(c.resolved_at)}. {c.status === "confirmed" ? "Confirmed by the resident." : "Waiting for the resident."}</li>
            ))}</ul>
          </>}
        </section>
        <section>
          <Map label="Your tasks on a map" points={todo.map((c) => ({ id: c.id, lat: c.lat, lng: c.lng, priority: c.priority, title: `${c.code} ${c.label}` }))} />
        </section>
      </div>
    </main>
  );
}
