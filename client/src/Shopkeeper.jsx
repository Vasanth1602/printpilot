import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  Printer,
} from "lucide-react";
import Dashboard from "./dashboard/Dashboard.jsx";
import "./shopkeeper.css";

async function api(path, body, signal) {
  const response = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Please try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function errorText(error) {
  return error.status
    ? error.message
    : "Could not reach PrintPilot. Check the server and retry.";
}

function AccessForm({ onSuccess, notice }) {
  const [register, setRegister] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const input = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    if (register) {
      if (input.password !== input.confirm) {
        setError("The two passwords don't match.");
        return;
      }
      if (new TextEncoder().encode(input.password).length > 72) {
        setError(
          "Choose a shorter password. The maximum length is 72 UTF-8 bytes.",
        );
        return;
      }
      delete input.confirm;
    }
    setBusy(true);
    try {
      const result = await api(
        register ? "auth/register" : "auth/login",
        input,
      );
      onSuccess(result.user);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>{register ? "Set up the shop" : "Shopkeeper sign in"}</h1>
      <p>
        {register
          ? "Create the owner account for ABC Xerox Centre."
          : "Sign in to check orders for ABC Xerox Centre."}
      </p>
      {notice && !error && !register && <p role="status">{notice}</p>}
      <form key={String(register)} onSubmit={submit}>
        {register && (
          <label>
            Your name
            <input name="name" autoComplete="name" maxLength={80} required />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            name="email"
            autoComplete="username"
            maxLength={254}
            required
          />
        </label>
        <div>
          <label htmlFor="shop-password">Password</label>
          <div className="password-field">
            <input
              id="shop-password"
              name="password"
              type={show ? "text" : "password"}
              required
              minLength={register ? 12 : 1}
              maxLength={72}
              autoComplete={register ? "new-password" : "current-password"}
            />
            <button
              type="button"
              aria-label={show ? "Hide password" : "Show password"}
              onClick={() => setShow((value) => !value)}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {register && <small>Use at least 12 characters.</small>}
        </div>
        {register && (
          <>
            <label>
              Confirm password
              <input
                type="password"
                name="confirm"
                autoComplete="new-password"
                required
              />
            </label>
            <div>
              <label htmlFor="setup-code">Shop setup code</label>
              <input
                id="setup-code"
                name="setupCode"
                type="password"
                autoComplete="off"
                required
              />
              <small>Use the private code generated during local setup.</small>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>
          {busy
            ? "Please wait…"
            : register
              ? "Create owner account"
              : "Sign in"}{" "}
          <ArrowRight />
        </button>
      </form>
      <button
        className="switch-mode"
        disabled={busy}
        onClick={() => {
          setRegister((value) => !value);
          setShow(false);
          setError("");
        }}
      >
        {register ? "Back to sign in" : "Set up owner account"}
      </button>
    </>
  );
}

export default function Shopkeeper() {
  const [owner, setOwner] = useState(null);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);

  const signedOut = React.useCallback((message) => {
    setOwner(null);
    setNotice(message);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailure("");
    api("auth/me", undefined, controller.signal)
      .then((data) => setOwner(data.user))
      .catch((err) => {
        if (!controller.signal.aborted && err.status !== 401)
          setFailure(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);

  if (owner) {
    return (
      <Dashboard
        owner={owner}
        onSignedOut={signedOut}
        logout={() => api("auth/logout", {})}
      />
    );
  }

  return (
    <>
      <header>
        <div className="bar">
          <div className="brand">
            <span>
              <Printer size={21} />
            </span>
            PrintPilot
          </div>
          <a className="owner-back" href="#">
            <ArrowLeft size={16} /> Customer page
          </a>
        </div>
      </header>
      <main className="owner-portal">
        <section>
          <span className="owner-icon">
            <LockKeyhole />
          </span>
          {loading ? (
            <p role="status">Checking session…</p>
          ) : failure ? (
            <>
              <p role="alert">{failure}</p>
              <button
                className="primary"
                onClick={() => setAttempt((n) => n + 1)}
              >
                Retry
              </button>
            </>
          ) : (
            <AccessForm onSuccess={setOwner} notice={notice} />
          )}
        </section>
      </main>
    </>
  );
}
