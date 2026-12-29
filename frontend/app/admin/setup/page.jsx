"use client";
import { useCallback, useEffect, useState } from "react";
import { api, DAYS } from "../../../lib/api";

export default function Setup() {
  const [workers, setWorkers] = useState([]);
  const [pickups, setPickups] = useState([]);
  const [error, setError] = useState("");
  const load = useCallback(() => Promise.all([api("/workers"), api("/schedule")])
    .then(([w, s]) => { setWorkers(w); setPickups(s.pickups); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const add = (path, shape = (x) => x) => async (e) => {
    e.preventDefault();
    const form = e.target;
    setError("");
    try {
      await api(path, { method: "POST", json: shape(Object.fromEntries(new FormData(form))) });
      form.reset();
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <main className="page">
      <h1>Workers and schedule</h1>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="desk">
        <section>
          <h2>Workers</h2>
          <table><thead><tr><th>Name</th><th>Email</th></tr></thead>
            <tbody>{workers.map((w) => <tr key={w.id}><td>{w.name}</td><td>{w.email}</td></tr>)}</tbody></table>
          <form onSubmit={add("/workers")}>
            <h3>Add a worker</h3>
            <label>Name<input name="name" required /></label>
            <label>Email<input name="email" type="email" required autoComplete="off" /></label>
            <label>First password<input name="password" type="password" required minLength={8} autoComplete="new-password" /></label>
            <button className="main">Add worker</button>
          </form>
        </section>
        <section>
          <h2>Collection schedule</h2>
          <table><thead><tr><th>Area</th><th>Day</th><th>Time</th><th>Waste</th><th><span className="hide">Remove</span></th></tr></thead>
            <tbody>{pickups.map((p) => (
              <tr key={p.id}><td>{p.area}</td><td>{DAYS[p.weekday]}</td><td>{p.time}</td><td>{p.waste}</td>
                <td><button className="plain" aria-label={`Remove ${p.area} ${DAYS[p.weekday]} ${p.time}`}
                  onClick={() => api(`/schedule/${p.id}`, { method: "DELETE" }).then(load).catch((e) => setError(e.message))}>Remove</button></td></tr>
            ))}</tbody></table>
          <form onSubmit={add("/schedule", (d) => ({ ...d, weekday: Number(d.weekday) }))}>
            <h3>Add a collection</h3>
            <label>Area<input name="area" required /></label>
            <label>Day<select name="weekday">{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
            <label>Time<input name="time" type="time" required /></label>
            <label>Waste<select name="waste"><option>Wet waste</option><option>Dry waste</option><option>Hazardous waste</option><option>All waste</option></select></label>
            <button className="main">Add collection</button>
          </form>
        </section>
      </div>
    </main>
  );
}
