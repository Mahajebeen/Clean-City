"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "../lib/api";

const Context = createContext(null);
export const useSession = () => useContext(Context);

export const HOME = { resident: "/report", worker: "/worker", admin: "/admin" };
const LINKS = {
  resident: [["/report", "Report"], ["/complaints", "My reports"], ["/schedule", "Collection"]],
  worker: [["/worker", "My tasks"]],
  admin: [["/admin", "Complaints"], ["/admin/setup", "Workers and schedule"]],
};

export function Session({ children }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [news, setNews] = useState(0);
  const router = useRouter();
  const path = usePathname();

  const refresh = useCallback(async () => {
    try {
      setState(await api("/me"));
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const role = state?.user?.role;
  useEffect(() => {
    if (role !== "resident") return;
    const check = () => api("/notifications").then((n) => setNews(n.length)).catch(() => {});
    check();
    const timer = setInterval(check, 30000);
    return () => clearInterval(timer);
  }, [role, path]);

  // Send people to the part of the app their account can use.
  const allowed = !role ? path === "/" :
    role === "resident" ? /^\/(report|complaints|schedule)/.test(path) : path.startsWith(HOME[role]);
  useEffect(() => {
    if (state && !allowed) router.replace(role ? HOME[role] : "/");
  }, [state, allowed, role, router]);

  if (error) {
    return <main className="page"><p className="error" role="alert">{error}</p>
      <button onClick={refresh}>Try again</button></main>;
  }
  if (!state || !allowed) return <main className="page"><p>Loading…</p></main>;

  const signOut = async () => {
    await api("/logout", { method: "POST" }).catch(() => {});
    refresh();
  };

  return (
    <Context.Provider value={{ ...state, refresh }}>
      {role && (
        <header className="bar">
          <Link href={HOME[role]} className="brand">CleanCity</Link>
          <nav aria-label="Main">
            {LINKS[role].map(([href, text]) => (
              <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
                {text}
                {href === "/complaints" && news > 0 && (
                  <span className="count" aria-label={`${news} new updates`}>{news}</span>
                )}
              </Link>
            ))}
          </nav>
          <button className="plain" onClick={signOut}>Sign out</button>
        </header>
      )}
      {children}
    </Context.Provider>
  );
}
