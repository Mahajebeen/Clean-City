"use client";
import { useState } from "react";
import { useSession } from "../components/Session";
import { api } from "../lib/api";

export default function Welcome() {
  const { refresh } = useSession();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(joining ? "/register" : "/login", {
        method: "POST", json: Object.fromEntries(new FormData(e.target)),
      });
      await refresh();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="welcome">
      <section>
        <p className="brand">CleanCity</p>
        <h1>See it. Report it. Clean it.</h1>
        <p>Send a photo of the garbage and say what is wrong. CleanCity answers out loud,
          passes it to the right team and tells you when the site is clean.</p>
      </section>
      <form onSubmit={submit}>
        <h2>{joining ? "Create an account" : "Sign in"}</h2>
        {joining && <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password
          <input name="password" type="password" required minLength={joining ? 8 : undefined}
            autoComplete={joining ? "new-password" : "current-password"} />
          {joining && <small>At least 8 characters</small>}
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="main" disabled={busy}>{joining ? "Create account" : "Sign in"}</button>
        <button type="button" className="plain" onClick={() => { setJoining(!joining); setError(""); }}>
          {joining ? "I already have an account" : "New here? Create an account"}
        </button>
      </form>
    </main>
  );
}
