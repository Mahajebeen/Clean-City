"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Due, Priority } from "../../components/Bits";
import { api, STATUS, when } from "../../lib/api";

export default function MyReports() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/complaints").then(setRows).catch((e) => setError(e.message)); }, []);
  return (
    <main className="page narrow">
      <h1>My reports</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {rows?.length === 0 && <p>You have not reported anything yet. <Link href="/report">Report garbage</Link></p>}
      <ul className="list">
        {rows?.map((c) => (
          <li key={c.id}>
            <img src={c.photo_before} alt="" />
            <div>
              <Link href={`/complaints/${c.id}`}>{c.label}</Link>
              <p>{c.code}, sent {when(c.created_at)}</p>
              <p><b>{STATUS[c.status]}</b> <Priority level={c.priority} /></p>
              <p><Due c={c} /></p>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
