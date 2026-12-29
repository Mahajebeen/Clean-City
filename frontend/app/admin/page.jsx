"use client";
import { useCallback, useEffect, useState } from "react";
import { Due, Priority, Road } from "../../components/Bits";
import Map from "../../components/Map";
import { useSession } from "../../components/Session";
import Speak from "../../components/Speak";
import { api, STATUS, when } from "../../lib/api";

const OPEN = ["submitted", "assigned", "reopened"];
const RANK = { high: 0, medium: 1, low: 2 };
const show = (value, unit = "") => (value == null ? "No data yet" : `${value}${unit}`);

export default function Admin() {
  const { categories } = useSession();
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState(null);
  const [workers, setWorkers] = useState([]);
  const [filter, setFilter] = useState("open");
  const [picked, setPicked] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [r, s, w] = await Promise.all([api("/complaints"), api("/stats"), api("/workers")]);
      setRows(r); setStats(s); setWorkers(w); setError("");
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);

  const open = (id) => api(`/complaints/${id}`).then(setPicked).catch((e) => setError(e.message));
  async function change(json) {
    try {
      setPicked(await api(`/complaints/${picked.id}`, { method: "PATCH", json }));
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  const shown = rows
    .filter((c) => filter === "all" || (filter === "open" ? OPEN.includes(c.status) : !OPEN.includes(c.status)))
    .sort((a, b) => (filter === "open" ? RANK[a.priority] - RANK[b.priority] : 0) || b.id - a.id);

  return (
    <main className="page">
      <h1>Complaints</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {stats && (
        <section className="today">
          <p>{stats.text} {stats.unassigned > 0 && <b>{stats.unassigned} waiting for a worker.</b>}</p>
          <Speak src="/api/stats/voice" text={stats.text} label="Play summary" />
        </section>
      )}
      <div className="desk">
        <section>
          <div className="tabs">
            {[["open", "Open"], ["done", "Cleaned"], ["all", "All"]].map(([k, t]) => (
              <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{t}</button>
            ))}
          </div>
          {shown.length === 0 && <p>{filter === "open" ? "Nothing is waiting. New reports appear here." : "Nothing here yet."}</p>}
          <ul className="list">
            {shown.map((c) => (
              <li key={c.id} className={picked?.id === c.id ? "on" : ""}>
                <img src={c.photo_before} alt="" />
                <div>
                  <button className="plain" onClick={() => open(c.id)}>{c.label}</button>
                  <p>{c.code}, {when(c.created_at)}{c.place && `, ${c.place}`}</p>
                  <p><b>{c.status === "resolved" ? "Waiting for resident" : STATUS[c.status]}</b> <Priority level={c.priority} />
                    {c.duplicate_of && <span> Repeat of {c.duplicate_of}</span>}</p>
                  <p><Due c={c} /></p>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section>
          {picked ? (
            <div className="detail">
              <h2>{picked.code}, {picked.label}</h2>
              <p>{picked.description || "No description given."}</p>
              <p>{picked.department}. Reported by {picked.resident}.</p>
              {picked.reasons.length > 0 && <p>Why this priority: {picked.reasons.join(", ")}.</p>}
              <p><Due c={picked} /></p>
              <div className="pair">
                <figure><img src={picked.photo_before} alt="The reported site" /><figcaption>Before</figcaption></figure>
                {picked.photo_after && <figure><img src={picked.photo_after} alt="The site after cleaning" /><figcaption>After</figcaption></figure>}
              </div>
              <label>Worker
                <select value={picked.worker?.id || ""} disabled={!OPEN.includes(picked.status)}
                  onChange={(e) => change({ worker_id: Number(e.target.value) })}>
                  <option value="" disabled>Choose a worker</option>
                  {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
              <label>Problem type
                <select value={picked.category} onChange={(e) => change({ category: e.target.value })}>
                  {Object.entries(categories).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
              </label>
              <label>Priority
                <select value={picked.priority} onChange={(e) => change({ priority: e.target.value })}>
                  <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
                </select>
              </label>
              <Road events={picked.events} />
              <button onClick={() => setPicked(null)}>Back to the map</button>
            </div>
          ) : (
            <Map label="Complaints on a map" onOpen={open}
              points={shown.map((c) => ({ id: c.id, lat: c.lat, lng: c.lng, priority: c.priority, title: `${c.code} ${c.label}` }))} />
          )}
        </section>
      </div>
      {stats && (
        <section>
          <h2>Pilot results</h2>
          <dl className="results">
            <div><dt>Average time to send a report</dt><dd>{show(stats.seconds_to_file, " seconds")}</dd></div>
            <div><dt>Average time from report to clean site</dt><dd>{show(stats.hours_to_resolve, " hours")}</dd></div>
            <div><dt>Cleaned sites confirmed by residents</dt><dd>{show(stats.confirmed_share, "%")}</dd></div>
            <div><dt>Places reported more than once</dt><dd>{show(stats.repeat_points)}</dd></div>
            <div><dt>AI photo suggestions that were right</dt><dd>{show(stats.ai_accuracy, "%")}</dd></div>
          </dl>
        </section>
      )}
    </main>
  );
}
