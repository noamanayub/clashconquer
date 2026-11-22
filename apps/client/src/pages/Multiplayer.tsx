import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Check, Copy, Crown, Users, UserPlus } from "lucide-react";
import type {
  CurrentSession,
  FriendRequests,
  PrivateRoomConfig,
  RoomSummary,
} from "@clash/shared/multiplayer";
import { api, errorMessage } from "../api";
import { Header, Footer, Notice, PageHeading, Spinner } from "../components/ui";
import { useSession } from "../session";
import { stashAdmission, type Admission } from "../network/connection";
import { useRealm } from "../network/use-realm";
import { ConnectedGame } from "../game/Game";

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <Header />
      <main className="page-container multiplayer-page">{children}</main>
      <Footer />
    </div>
  );
}
const initialConfig: PrivateRoomConfig = {
  name: "The Ember Company",
  capacity: 10,
  encounter: "accepted",
  zoneEnabled: false,
};
function RoomFields({
  value,
  onChange,
  disabled = false,
}: {
  value: PrivateRoomConfig;
  onChange: (v: PrivateRoomConfig) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="room-fields" disabled={disabled}>
      <label>
        Room name
        <input
          required
          minLength={3}
          maxLength={40}
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </label>
      <label>
        Match mode
        <select
          value={value.mode ?? "survival"}
          onChange={(e) =>
            onChange({
              ...value,
              mode: e.target.value as "survival" | "tdm",
            })
          }
        >
          <option value="survival">Survival (1v1 Elimination)</option>
          <option value="tdm">Team Deathmatch (2v2–5v5 Direct Combat)</option>
        </select>
      </label>
      <label>
        Player limit
        <select
          value={value.capacity}
          onChange={(e) =>
            onChange({ ...value, capacity: Number(e.target.value) })
          }
        >
          {Array.from({ length: 9 }, (_, i) => (
            <option key={i + 2} value={i + 2}>
              {i + 2} players
            </option>
          ))}
        </select>
      </label>
      <label>
        Future duel encounters
        <select
          value={value.encounter}
          onChange={(e) =>
            onChange({
              ...value,
              encounter: e.target.value as PrivateRoomConfig["encounter"],
            })
          }
        >
          <option value="accepted">Both players accept</option>
          <option value="automatic">Automatic encounters</option>
        </select>
      </label>
      <label className="setting-row" style={{ marginTop: 8 }}>
        <span>
          <strong>Shrinking safe zone</strong>
          <small style={{ display: "block", opacity: 0.78 }}>
            Optional server-timed shrinking perimeter (5 HP/s outside; arena duels exempt).
          </small>
        </span>
        <input
          className="switch"
          type="checkbox"
          checked={value.zoneEnabled}
          onChange={(e) =>
            onChange({ ...value, zoneEnabled: e.target.checked })
          }
        />
      </label>
      <p className="muted">
        Private survival matches use fresh isolated match loadouts.
      </p>
    </fieldset>
  );
}
export function Rooms() {
  const navigate = useNavigate(),
    [params] = useSearchParams();
  const [config, setConfig] = useState(initialConfig),
    [code, setCode] = useState(params.get("invite") ?? "");
  const [data, setData] = useState<{
      rooms: RoomSummary[];
      current: CurrentSession | null;
    } | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const [list, current] = await Promise.all([
        api<{ rooms: RoomSummary[] }>("/rooms"),
        api<CurrentSession | null>("/sessions/current"),
      ]);
      setData({ rooms: list.rooms, current });
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      void load();
    }, 15000);
    return () => clearInterval(timer);
  }, [load]);
  const admit = async (path: string, body: unknown) => {
    setBusy(true);
    setError("");
    try {
      const admission = await api<Admission>(path, {
        method: "POST",
        body: JSON.stringify(body),
      });
      stashAdmission(admission);
      navigate(`/rooms/${admission.roomId}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell>
      <PageHeading
        eyebrow="YOUR COMPANY AWAITS"
        title="Gather your friends."
        description="Find a shared world or make a private place for your company."
      />
      {error && (
        <Notice>
          {error}
          <button
            className="text-link"
            onClick={() => {
              void load();
            }}
          >
            Retry
          </button>
        </Notice>
      )}
      {data?.current && (
        <div className="session-callout">
          <div>
            <strong>
              You have an active{" "}
              {data.current.mode === "public" ? "world" : "lobby"} session.
            </strong>
            <p>Resume it, or leave before joining another.</p>
          </div>
          <Link
            className="button button-secondary"
            to={
              data.current.mode === "public"
                ? "/play"
                : `/rooms/${data.current.roomId}`
            }
          >
            Resume session
          </Link>
          <button
            className="button button-quiet"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api("/sessions/leave", { method: "POST" })
                .then(load)
                .catch((e) => setError(errorMessage(e)))
                .finally(() => setBusy(false));
            }}
          >
            Leave session
          </button>
        </div>
      )}
      <div className="company-grid">
        <section className="company-panel">
          <span className="eyebrow">PRIVATE LOBBY</span>
          <h2>Make room for your company.</h2>
          <p className="muted">
            Invite up to ten adventurers. Only people with your code can join.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void admit("/rooms", config);
            }}
          >
            <RoomFields
              value={config}
              onChange={setConfig}
              disabled={busy || !!data?.current}
            />
            <button
              className="button button-primary"
              disabled={busy || !!data?.current}
            >
              <Users size={17} />
              Create lobby
            </button>
          </form>
        </section>
        <section className="company-panel">
          <span className="eyebrow">AN INVITATION TO ADVENTURE</span>
          <h2>Join your friends.</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void admit("/rooms/join", { code });
            }}
          >
            <label>
              Invitation code
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                autoComplete="off"
                minLength={8}
                maxLength={8}
                pattern="[A-Z2-9]{8}"
                required
                placeholder="8-letter code"
              />
            </label>
            <button
              className="button button-secondary"
              disabled={busy || !!data?.current}
            >
              Join lobby
            </button>
          </form>
          <div className="realm-summary">
            <span className="eyebrow">LOCAL REALM</span>
            <h3>Greenvalley is open.</h3>
            <p className="muted">
              {data
                ? `${data.rooms.filter((r) => r.mode === "public").reduce((n, r) => n + r.population, 0)} adventurers in public worlds.`
                : "Finding adventurers…"}
            </p>
            <Link className="text-link" to="/play">
              Enter the public world →
            </Link>
            <p className="muted">
              Worlds hold up to 10 players. Rooms and invitations live on this
              realm.
            </p>
          </div>
        </section>
      </div>
    </Shell>
  );
}
export function Lobby() {
  const { profile } = useSession(),
    { roomId } = useParams(),
    navigate = useNavigate();
  const { connection, view } = useRealm(profile!.id, "lobby", roomId);
  const lobby = view.lobby,
    [draft, setDraft] = useState(initialConfig),
    [error, setError] = useState(""),
    [copied, setCopied] = useState(false);
  useEffect(() => {
    if (lobby) setDraft(lobby.config);
  }, [lobby?.revision, lobby?.roomId]); // Preserve unsaved edits between heartbeat snapshots.
  const leave = async () => {
    try {
      await connection.leave();
      navigate("/rooms");
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${location.origin}/rooms?invite=${lobby?.inviteCode}`,
      );
      setCopied(true);
    } catch {
      setError(
        "Copy the invitation code shown below. Clipboard access is unavailable.",
      );
    }
  };
  if (!lobby && !view.survival && view.status === "joining")
    return <Spinner label="Gathering your company…" />;
  const host = lobby?.ownerId === profile!.id,
    me = lobby?.members.find((m) => m.id === profile!.id);
  if (
    (view.survival &&
      (view.survival.status === "ACTIVE" ||
        view.survival.status === "SETTLING" ||
        view.survival.status === "FINISHED")) ||
    (view.tdm &&
      (view.tdm.status === "ACTIVE" || view.tdm.status === "FINISHED"))
  ) {
    return <ConnectedGame realm={{ connection, view }} isOwner={!!host} />;
  }
  return (
    <Shell>
      <PageHeading
        eyebrow="PRIVATE COMPANY"
        title={lobby?.config.name ?? "Your lobby"}
        description="Gather, get ready, and share your invitation."
        back="/rooms"
      />
      {(error || view.message) && (
        <Notice kind={view.status === "reconnecting" ? "info" : "error"}>
          {error || view.message}
        </Notice>
      )}
      {(view.status === "left" || view.status === "error") && (
        <button
          className="button button-secondary"
          onClick={() => location.reload()}
        >
          Reconnect
        </button>
      )}
      {lobby && (
        <>
          <div className="lobby-toolbar">
            <div>
              <span className="eyebrow">INVITE CODE</span>
              <strong className="invite-code">{lobby.inviteCode}</strong>
            </div>
            <button
              className="button button-secondary"
              onClick={() => {
                void copy();
              }}
            >
              <Copy size={16} />
              {copied ? "Link copied" : "Copy invite link"}
            </button>
            <span className="muted">
              {lobby.members.length} / {lobby.config.capacity} adventurers
            </span>
          </div>
          <div className="company-grid">
            <section className="company-panel">
              <h2>Your company</h2>
              <ul className="company-list">
                {lobby.members.map((m) => (
                  <li key={m.id}>
                    <span className="member-avatar">
                      {m.username.slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <strong>{m.username}</strong>
                      <small>
                        {!m.connected
                          ? "Reconnecting…"
                          : m.ready
                            ? "Ready for adventure"
                            : "In the lobby"}
                      </small>
                    </div>
                    {m.team && (
                      <span
                        className="member-badge"
                        style={{
                          background:
                            m.team === "alpha"
                              ? "rgba(229, 57, 53, 0.2)"
                              : "rgba(51, 92, 145, 0.25)",
                          color: m.team === "alpha" ? "#ff8a80" : "#90caf9",
                        }}
                      >
                        Team {m.team.toUpperCase()}
                      </span>
                    )}
                    {m.id === lobby.ownerId && (
                      <span className="member-badge">
                        <Crown size={14} />
                        Host
                      </span>
                    )}
                    {m.ready && <Check size={18} />}
                  </li>
                ))}
              </ul>
              {lobby.config.mode === "tdm" && (
                <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={view.status !== "connected" || me?.team === "alpha"}
                    onClick={() =>
                      connection.command("tdm.team", { team: "alpha" })
                    }
                  >
                    Join Team Alpha
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={view.status !== "connected" || me?.team === "bravo"}
                    onClick={() =>
                      connection.command("tdm.team", { team: "bravo" })
                    }
                  >
                    Join Team Bravo
                  </button>
                </div>
              )}
              <button
                className="button button-primary"
                disabled={view.status !== "connected"}
                onClick={() =>
                  connection.command(
                    lobby.config.mode === "tdm" ? "tdm.ready" : "lobby.ready",
                    { ready: !me?.ready },
                  )
                }
              >
                {me?.ready ? "Not ready" : "Ready up"}
              </button>
              <button
                className="button button-quiet"
                onClick={() => {
                  void leave();
                }}
              >
                Leave lobby
              </button>
            </section>
            <section className="company-panel">
              <h2>{host ? "Host settings" : "Room settings"}</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  connection.command("lobby.configure", {
                    config: draft,
                    expectedRevision: lobby.revision,
                  });
                }}
              >
                <RoomFields
                  value={draft}
                  onChange={setDraft}
                  disabled={!host || view.status !== "connected"}
                />
                {host && (
                  <button
                    className="button button-secondary"
                    disabled={view.status !== "connected"}
                  >
                    Save room settings
                  </button>
                )}
              </form>
              <div className="realm-summary">
                <button
                  type="button"
                  className="button button-primary"
                  disabled={
                    !host ||
                    !lobby.startAvailable ||
                    view.status !== "connected" ||
                    lobby.matchStatus === "COUNTDOWN"
                  }
                  onClick={() => connection.command("lobby.start")}
                  aria-describedby="start-help"
                >
                  {lobby.matchStatus === "COUNTDOWN"
                    ? "Starting survival match…"
                    : "Start survival match"}
                </button>
                <p className="muted" id="start-help">
                  {lobby.matchStatus === "COUNTDOWN"
                    ? "Rules frozen. Preparing isolated match loadouts and spawns…"
                    : lobby.startAvailable
                      ? "All adventurers are ready! The host can launch the survival match."
                      : "At least 2 connected adventurers must mark Ready to start a private survival match."}
                </p>
              </div>
            </section>
          </div>
        </>
      )}
      {!lobby && (
        <button
          className="button button-quiet"
          onClick={() => {
            void leave();
          }}
        >
          Leave session
        </button>
      )}
    </Shell>
  );
}
export function Friends() {
  const [data, setData] = useState<FriendRequests | null>(null),
    [username, setUsername] = useState(""),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await api<FriendRequests>("/friends"));
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      void load();
    }, 15000);
    return () => clearInterval(timer);
  }, [load]);
  const action = async (path: string, method: string, body?: unknown) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(path, {
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      await load();
      setMessage("Your company has been updated.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const invite = (e: FormEvent) => {
    e.preventDefault();
    void action("/friends/requests", "POST", { username });
  };
  return (
    <Shell>
      <PageHeading
        eyebrow="BETTER TOGETHER"
        title="Your company."
        description="Find adventurers by their exact username. Presence updates every 15 seconds."
      />
      {error && (
        <Notice>
          {error}
          <button
            className="text-link"
            onClick={() => {
              void load();
            }}
          >
            Retry
          </button>
        </Notice>
      )}
      {message && <Notice kind="success">{message}</Notice>}
      <div className="company-grid">
        <section className="company-panel">
          <h2>
            <Users size={22} /> Friends
          </h2>
          {!data ? (
            <p role="status">Finding your company…</p>
          ) : data.friends.length ? (
            <ul className="company-list">
              {data.friends.map((f) => (
                <li key={f.id}>
                  <span
                    className={`presence-dot ${f.online ? "online" : ""}`}
                  />
                  <div>
                    <strong>{f.username}</strong>
                    <small>{f.online ? "Online" : "Offline"}</small>
                  </div>
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={() => {
                      void action(`/friends/${f.id}`, "DELETE");
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Every company begins with one friend. Send your first request.
            </p>
          )}
          <Link className="button button-secondary" to="/rooms">
            Gather in a lobby
          </Link>
        </section>
        <section className="company-panel">
          <h2>
            <UserPlus size={22} /> Find an adventurer
          </h2>
          <form onSubmit={invite}>
            <label>
              Exact username
              <input
                required
                pattern="[a-z][a-z0-9_]{2,19}"
                minLength={3}
                maxLength={20}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder="Adventurer username"
                autoComplete="off"
              />
            </label>
            <button className="button button-primary" disabled={busy}>
              Send friend request
            </button>
          </form>
          <h3>Incoming requests</h3>
          {!data?.incoming.length && <p className="muted">No new requests.</p>}
          <ul className="company-list">
            {data?.incoming.map((r) => (
              <li key={r.id}>
                <strong>{r.username}</strong>
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => {
                    void action(`/friends/requests/${r.id}/respond`, "POST", {
                      accept: true,
                    });
                  }}
                >
                  Accept
                </button>
                <button
                  className="text-link"
                  disabled={busy}
                  onClick={() => {
                    void action(`/friends/requests/${r.id}/respond`, "POST", {
                      accept: false,
                    });
                  }}
                >
                  Decline
                </button>
              </li>
            ))}
          </ul>
          <h3>Sent requests</h3>
          {!data?.outgoing.length && (
            <p className="muted">No pending invitations.</p>
          )}
          <ul className="company-list">
            {data?.outgoing.map((r) => (
              <li key={r.id}>
                <strong>{r.username}</strong>
                <small>Awaiting reply</small>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Shell>
  );
}
