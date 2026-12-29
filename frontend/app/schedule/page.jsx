"use client";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "../../components/Session";
import Speak from "../../components/Speak";
import { api, DAYS } from "../../lib/api";

export default function Schedule() {
  const { user, refresh } = useSession();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [remind, setRemind] = useState(false);
  const load = useCallback(() => api("/schedule").then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  // Works while this page is open. Reminds 30 minutes before collection.
  const next = data?.next;
  useEffect(() => {
    if (!remind || !next) return;
    const at = new Date(next.at).getTime();
    const wait = Math.max(0, at - 30 * 60000 - Date.now());
    const reminder = setTimeout(() => {
      try { new Notification("CleanCity", { body: next.text }); } catch { /* Android needs a service worker */ }
      new Audio("/api/schedule/voice").play().catch(() => {});
    }, wait);
    const reload = setTimeout(load, at - Date.now() + 1000);
    return () => { clearTimeout(reminder); clearTimeout(reload); };
  }, [remind, next?.at, load]);

  async function turnOn() {
    if (!("Notification" in window) || (await Notification.requestPermission()) !== "granted") {
      return setError("Notifications are blocked. Allow them in the browser settings.");
    }
    setError("");
    setRemind(true);
  }

  async function choose(area) {
    try {
      await api("/me", { method: "PATCH", json: { area } });
      await Promise.all([refresh(), load()]);
    } catch (e) {
      setError(e.message);
    }
  }

  const mine = data?.pickups.filter((p) => p.area === user.area) || [];
  return (
    <main className="page narrow">
      <h1>Garbage collection</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {data && <>
        <label>Your area
          <select value={user.area} onChange={(e) => choose(e.target.value)}>
            <option value="">Choose your area</option>
            {[...new Set([...data.areas, user.area].filter(Boolean))].map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        {next && (
          <section className="ticket">
            <h2>{next.waste}</h2>
            <p>{next.text}</p>
            <p className="row">
              <Speak src="/api/schedule/voice" text={next.text} label="Play reminder" />
              <button onClick={remind ? () => setRemind(false) : turnOn}>
                {remind ? "Reminder is on. Turn off" : "Remind me 30 minutes before"}</button>
            </p>
            {remind && <small>Keep this page open to get the reminder.</small>}
          </section>
        )}
        {mine.length > 0 ? (
          <table>
            <thead><tr><th>Day</th><th>Time</th><th>Waste</th></tr></thead>
            <tbody>{mine.map((p) => <tr key={p.id}><td>{DAYS[p.weekday]}</td><td>{p.time}</td><td>{p.waste}</td></tr>)}</tbody>
          </table>
        ) : <p>{user.area ? "No collection is planned for this area yet." : "Choose your area to see its collection days."}</p>}
      </>}
    </main>
  );
}
