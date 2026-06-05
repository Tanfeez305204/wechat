import { Heart, LogIn, UserPlus } from "lucide-react";
import { useState } from "react";
import { supabase } from "../supabase.js";

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const login = async (event) => {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();

    setBusy(true);
    setError("");
    try {
      const { error: loginError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password
      });
      if (loginError) {
        setError(loginError.message || "Login failed.");
      }
    } catch (err) {
      setError(err.message || "Login failed.");
    } finally {
      setBusy(false);
    }
  };

  const signup = async () => {
    const cleanEmail = email.trim().toLowerCase();

    setBusy(true);
    setError("");
    try {
      const { error: signupError } = await supabase.auth.signUp({
        email: cleanEmail,
        password
      });
      if (signupError) {
        setError(signupError.message || "Signup failed.");
      } else {
        setError("Account created. Email confirmation enabled ho to inbox check karo, warna login ho jayega.");
      }
    } catch (err) {
      setError(err.message || "Signup failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login-page">
      <section className="login-panel">
        <div className="brand-mark" aria-hidden="true">
          <Heart size={28} />
        </div>
        <h1>Private Chat</h1>
        <p>Email aur password se account banao. Har 1-to-1 chat sirf uske do users ko dikhegi.</p>

        <form className="login-form" onSubmit={login}>
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="Email"
            type="email"
            autoComplete="email"
            required
          />
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Password"
            type="password"
            autoComplete="current-password"
            minLength={6}
            required
          />
          <button className="google-button" disabled={busy}>
            <LogIn size={20} />
            {busy ? "Signing in..." : "Login"}
          </button>
        </form>

        <button className="signup-button" onClick={signup} disabled={busy || !email || !password}>
          <UserPlus size={18} />
          Create account
        </button>

        {error ? <div className="error-box">{error}</div> : null}
      </section>
    </main>
  );
}
