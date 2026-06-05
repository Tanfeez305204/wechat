import { useEffect, useState } from "react";
import Chat from "./pages/Chat.jsx";
import Login from "./pages/Login.jsx";
import { isSupabaseConfigured, supabase } from "./supabase.js";

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setChecking(false);
      return undefined;
    }

    let active = true;

    supabase.auth.getUser().then(({ data }) => {
      if (active) {
        setUser(data.user || null);
        setChecking(false);
      }
    });

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
      setChecking(false);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  if (!isSupabaseConfigured) {
    return (
      <main className="login-page">
        <section className="login-panel">
          <div className="brand-mark" aria-hidden="true">!</div>
          <h1>Setup Required</h1>
          <p>`.env` file me Supabase URL aur anon key add karo, phir dev server restart karo.</p>
          <div className="error-box">VITE_SUPABASE_URL aur VITE_SUPABASE_ANON_KEY missing hain.</div>
        </section>
      </main>
    );
  }

  if (checking) {
    return (
      <main className="loading-screen">
        <div className="pulse-dot" />
      </main>
    );
  }

  return user ? <Chat user={user} /> : <Login />;
}
