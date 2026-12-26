import {
  lazy,
  Suspense,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Compass,
  Eye,
  EyeOff,
  Flame,
  Footprints,
  Globe2,
  LockKeyhole,
  Mountain,
  Settings2,
  Shield,
  Sparkles,
  Swords,
  UserRound,
  Wind,
} from "lucide-react";
import {
  DEFAULT_PREFERENCES,
  INITIAL_VITALS,
  CAPE_COLORS,
  FACE_CHOICES,
  STARTER_CLOTHES,
  HAIR_COLORS,
  SKIN_COLORS,
  SKIN_TONE_LABELS,
  preferencesSchema,
  type Appearance,
  type InventorySnapshot,
  type PlayerProfile,
  type Preferences,
  type SkinTone,
} from "@clash/shared";
import { api, errorMessage, loadCsrf, setCsrf, type AuthResult } from "./api";
import { useSession } from "./session";
import {
  Brand,
  Footer,
  Header,
  Notice,
  PageHeading,
  RouteFocus,
  SceneBoundary,
  Spinner,
} from "./components/ui";
import InventoryPanel from "./game/InventoryPanel";
const CharacterPreview = lazy(() => import("./game/CharacterPreview"));
const Rooms = lazy(() =>
  import("./pages/Multiplayer").then((m) => ({ default: m.Rooms })),
);
const Lobby = lazy(() =>
  import("./pages/Multiplayer").then((m) => ({ default: m.Lobby })),
);
const Friends = lazy(() =>
  import("./pages/Multiplayer").then((m) => ({ default: m.Friends })),
);
const Game = lazy(() => import("./game/Game"));

function Protected({ children }: { children: ReactNode }) {
  const { profile, loading, error, restore } = useSession();
  if (loading) return <Spinner label="Restoring your adventure…" />;
  if (error)
    return (
      <main className="center-page">
        <Notice>{error}</Notice>
        <button
          className="button button-primary"
          onClick={() => {
            void restore();
          }}
        >
          Retry connection
        </button>
      </main>
    );
  return profile ? children : <Navigate to="/login" replace />;
}
function Landing() {
  const { profile } = useSession();
  return (
    <div className="landing">
      <div className="landing-art" />
      <Header />
      <main className="launch-main">
        <div className="launch-copy">
          <span className="world-badge">
            <i className="status-dot" />
            WELCOME TO GREENVALLEY
          </span>
          <h1>
            Your story.
            <br />
            Your <em>conquest.</em>
          </h1>
          <p>
            A world waiting to be discovered.
            <br />A legend waiting to be written. Yours.
          </p>
          <Link
            className="button button-primary launch-button"
            to={profile ? "/dashboard" : "/register"}
          >
            <Swords size={20} />
            Begin your adventure
            <ArrowRight size={19} />
          </Link>
          <div className="launch-meta">
            <span>
              <Globe2 size={13} />
              Play in your browser
            </span>
            <span>
              <Shield size={13} />
              Free to explore
            </span>
          </div>
        </div>
        <div className="scene-caption">
          <span>01 / THE WORLD</span>
          <h2>Where legends begin.</h2>
          <p>GREENVALLEY · THE EMBER KINGDOM</p>
        </div>
      </main>
      <div className="launch-bottom">
        <div className="adventure-steps">
          <span>
            <Compass />
            EXPLORE
          </span>
          <b>—</b>
          <span>
            <Sparkles />
            DISCOVER
          </span>
          <b>—</b>
          <span>
            <Swords />
            CONQUER
          </span>
        </div>
        <Link to="/guide" className="text-link">
          Discover the adventure <ArrowUpRight size={16} />
        </Link>
      </div>
      <Footer />
    </div>
  );
}
function AuthScreen({ register = false }: { register?: boolean }) {
  const { profile, setProfile } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [showPassword, setShowPassword] = useState(false);
  if (profile) return <Navigate to="/dashboard" replace />;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = new FormData(event.currentTarget);
    try {
      await loadCsrf();
      const result = await api<AuthResult>(
        register ? "/auth/register" : "/auth/login",
        {
          method: "POST",
          body: JSON.stringify({
            email: values.get("email"),
            password: values.get("password"),
            ...(register ? { username: values.get("username") } : {}),
          }),
        },
      );
      setCsrf(result.csrf);
      setProfile(result.profile);
      navigate(params.get("next") === "play" ? "/play" : "/dashboard", {
        replace: true,
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-layout">
      <div className="auth-visual">
        <Brand />
        <div>
          <p className="eyebrow">THE EMBER KINGDOM AWAITS</p>
          <h2>
            Every legend
            <br />
            starts somewhere.
          </h2>
          <p>Make Greenvalley the beginning of yours.</p>
        </div>
        <span className="art-credit">THE WORLD OF CLASH & CONQUER</span>
      </div>
      <main className="auth-form-wrap">
        <Link to="/" className="back-link">
          ← Back to the world
        </Link>
        <div className="auth-form-inner">
          <span className="section-icon">
            <Flame />
          </span>
          <p className="eyebrow">YOUR NEXT CHAPTER</p>
          <h1>{register ? "Become an adventurer." : "Welcome back."}</h1>
          <p className="muted">
            {register
              ? "Create your account. Your adventure is waiting."
              : "Your world is right where you left it."}
          </p>
          <form
            onSubmit={(event) => {
              void submit(event);
            }}
          >
            {error && <Notice>{error}</Notice>}
            {register && (
              <label>
                Adventurer name
                <input
                  name="username"
                  autoComplete="username"
                  required
                  minLength={3}
                  maxLength={20}
                  pattern="[a-zA-Z][a-zA-Z0-9_]*"
                  placeholder="Choose your name"
                />
                <small>3–20 letters, numbers or underscores.</small>
              </label>
            )}
            <label>
              Email address
              <input
                type="email"
                name="email"
                autoComplete="email"
                maxLength={254}
                required
                placeholder="you@example.com"
              />
            </label>
            <label>
              Password
              <div className="password-input">
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete={register ? "new-password" : "current-password"}
                  minLength={register ? 10 : 1}
                  maxLength={128}
                  required
                  placeholder={
                    register ? "At least 10 characters" : "Enter your password"
                  }
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>
            <button
              className="button button-primary full-width"
              disabled={busy}
            >
              {busy
                ? "Opening the gates…"
                : register
                  ? "Create account"
                  : "Enter your account"}
              <ArrowRight size={17} />
            </button>
          </form>
          <p className="auth-switch">
            {register ? "Already an adventurer?" : "New to the kingdom?"}{" "}
            <Link to={register ? "/login" : "/register"}>
              {register ? "Sign in" : "Create an account"}{" "}
              <ArrowUpRight size={13} />
            </Link>
          </p>
        </div>
        <span className="auth-note">
          <LockKeyhole size={13} />
          Your account is securely saved.
        </span>
      </main>
    </div>
  );
}
function Dashboard() {
  const { profile } = useSession();
  if (!profile) return null;
  return (
    <div className="app-shell">
      <Header />
      <main className="dashboard page-container">
        <div className="dashboard-welcome">
          <div>
            <p className="eyebrow">YOUR ADVENTURE CONTINUES</p>
            <h1>
              Welcome, <em>{profile.username}.</em>
            </h1>
            <p className="muted">
              A new day. An unwritten story. Where will you go?
            </p>
          </div>
          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
            <Link className="button button-secondary" to="/inventory">
              <Shield size={16} />
              Saved backpack
            </Link>
            <Link className="button button-secondary" to="/character">
              <UserRound size={16} />
              Your character
            </Link>
          </div>
        </div>
        <section className="world-banner">
          <div>
            <span className="world-badge">
              <i className="status-dot" />
              READY TO EXPLORE
            </span>
            <h2>Greenvalley</h2>
            <p>
              Beyond the gates, a whole world awaits.
              <br />
              Find your own path through the Ember Kingdom.
            </p>
            <Link className="button button-primary" to="/play">
              <Compass size={18} />
              Enter the world
              <ArrowUpRight size={17} />
            </Link>
            <small>SHARED EXPLORATION · KEYBOARD & MOUSE</small>
          </div>
          <div className="banner-coordinate">
            THE EMBER KINGDOM
            <br />
            <span>35° N / 28° E</span>
          </div>
        </section>
        <div className="section-heading">
          <h2>Choose your path</h2>
          <span>MORE ADVENTURES ON THE HORIZON</span>
        </div>
        <section className="mode-grid" aria-label="Game modes">
          <Link className="mode-card available" to="/play">
            <div className="mode-symbol">
              <Mountain />
            </div>
            <div>
              <span className="mini-label">AVAILABLE NOW</span>
              <h3>World exploration</h3>
              <p>Roam Greenvalley at your own pace.</p>
            </div>
            <ArrowUpRight />
          </Link>
          <Link to="/rooms" className="mode-card available">
            <div className="mode-symbol">
              <Shield />
            </div>
            <div>
              <span className="mini-label">AVAILABLE NOW</span>
              <h3>Private lobbies</h3>
              <p>Gather your friends. Share your invitation.</p>
            </div>
            <ArrowUpRight size={17} />
          </Link>
          <Link to="/rankings" className="mode-card available">
            <div className="mode-symbol">
              <Swords />
            </div>
            <div>
              <span className="mini-label">AVAILABLE NOW</span>
              <h3>Ranked & Leaderboards</h3>
              <p>Queue for normalized duels, track seasonal Elo & challenges.</p>
            </div>
            <ArrowUpRight size={17} />
          </Link>
        </section>
        <div className="dashboard-bottom">
          <div>
            <Flame size={22} />
            <span>
              <strong>Adventure starts with you.</strong>
              <small>Shape your look before stepping into the world.</small>
            </span>
          </div>
          <Link to="/character" className="text-link">
            Customize character
            <ChevronRight size={17} />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
const swatchCheckColor = (hex: string) => {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luma = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luma > 0.45 ? "#1b1410" : "#ffffff";
};
const colorGroups = [
  { key: "skin", label: "Skin tone", colors: SKIN_COLORS },
  { key: "hair", label: "Hair color", colors: HAIR_COLORS },
  { key: "cape", label: "Cape color, worn with armor", colors: CAPE_COLORS },
] as const;
type Choice = "body" | "build" | "bust" | "face" | "clothes";
const choiceGroups: { key: Choice; label: string; options: [value: Appearance[Choice], text: string][] }[] = [
  { key: "body", label: "Body", options: [["man", "Man"], ["woman", "Woman"]] },
  { key: "build", label: "Body shape", options: [["slim", "Slim"], ["average", "Average"], ["athletic", "Athletic"], ["strong", "Muscular"], ["heavy", "Fat"]] },
  { key: "bust", label: "Chest size", options: [["small", "Small"], ["medium", "Medium"], ["full", "Large"]] },
  { key: "face", label: "Face and hairstyle", options: Array.from({ length: FACE_CHOICES }, (_, i) => [i, String(i + 1)]) },
  { key: "clothes", label: "Village clothes", options: Object.entries(STARTER_CLOTHES) as [Appearance["clothes"], string][] },
];
const usualClothes = (body: Appearance["body"]): Appearance["clothes"] => (body === "woman" ? "villager" : "farmer");
function Character() {
  const { profile, setProfile } = useSession();
  const [draft, setDraft] = useState<Appearance>(profile!.appearance);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const next = await api<PlayerProfile>("/me/appearance", {
        method: "PATCH",
        body: JSON.stringify({
          expectedRevision: profile!.appearanceRevision,
          appearance: draft,
        }),
      });
      setProfile(next);
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="app-shell">
      <Header />
      <main className="page-container">
        <PageHeading
          eyebrow="MAKE IT YOURS"
          title="Your legend. Your look."
          description="A wayfarer today. A legend tomorrow."
        />
        <div className="character-layout">
          <section
            className="character-stage"
            aria-label="Live character preview"
          >
            <div className="character-name">
              <span className="eyebrow">THE WAYFARER</span>
              <h2>{profile!.username}</h2>
            </div>
            <SceneBoundary>
              <Suspense
                fallback={<Spinner label="Preparing your character…" />}
              >
                <CharacterPreview
                  appearance={draft}
                  reducedMotion={profile!.preferences.reducedMotion}
                />
              </Suspense>
            </SceneBoundary>
            <div className="character-stage-bottom">
              <span>
                <Shield size={15} />
                ADVENTURER
              </span>
              <span>GREENVALLEY COLLECTION</span>
            </div>
          </section>
          <section className="customization-panel">
            <div className="section-heading">
              <h2>Appearance</h2>
              <UserRound size={18} />
            </div>
            <p className="muted">Choose who you are. The story and the world will show you the same way.</p>
            {choiceGroups.filter(({ key }) => key !== "bust" || draft.body === "woman").map(({ key, label, options }) => (
              <fieldset className="color-group" key={key}>
                <legend>{label}</legend>
                <div className="look-options">
                  {options.map(([value, text]) => (
                    <button
                      key={value}
                      type="button"
                      aria-label={`${label}: ${text}`}
                      aria-pressed={draft[key] === value}
                      onClick={() => {
                        // whoever has not picked clothes yet starts in the ones usual for that body
                        const usual = key === "body" && draft.clothes === usualClothes(draft.body) ? { clothes: usualClothes(value as Appearance["body"]) } : {};
                        setDraft({ ...draft, ...usual, [key]: value });
                        setSaved(false);
                      }}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </fieldset>
            ))}
            {colorGroups.map((group) => (
              <fieldset className="color-group" key={group.key}>
                <legend>
                  {group.label}
                  <span>{group.key === "skin" ? SKIN_TONE_LABELS[draft.skin] : draft[group.key]}</span>
                </legend>
                <div className={group.key === "skin" ? "color-options color-options--skin" : "color-options"}>
                  {Object.entries(group.colors).map(([name, color]) => {
                    const label = group.key === "skin" ? SKIN_TONE_LABELS[name as SkinTone] : name;
                    const selected = draft[group.key] === name;
                    return (
                      <button
                        key={name}
                        type="button"
                        className={`color-swatch ${selected ? "selected" : ""}`}
                        style={{ background: color, color: swatchCheckColor(color) }}
                        title={label}
                        aria-label={`${group.label}: ${label}`}
                        aria-pressed={selected}
                        onClick={() => {
                          setDraft({ ...draft, [group.key]: name });
                          setSaved(false);
                        }}
                      >
                        {selected && <Check size={16} strokeWidth={2.5} />}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            <div className="appearance-note">
              <Shield size={18} />
              <p>
                You start with a wooden sword and these clothes. Tailors in the bazaars sell more, and anybody may wear anything.
              </p>
            </div>
            {error && <Notice>{error}</Notice>}
            {saved && (
              <Notice kind="success">Your character has been saved.</Notice>
            )}
            <button
              className="button button-primary full-width"
              disabled={busy}
              onClick={() => {
                void save();
              }}
            >
              {busy ? "Saving your look…" : "Save appearance"}
              <Check size={17} />
            </button>
            <Link to="/play" className="button button-quiet full-width">
              Enter Greenvalley
              <ArrowRight size={16} />
            </Link>
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
}
export function SettingsForm({ onSaved }: { onSaved?: () => void }) {
  const { profile, setProfile } = useSession();
  const [draft, setDraft] = useState<Preferences>(() => {
    if (profile) return profile.preferences;
    try {
      return preferencesSchema.parse(
        JSON.parse(localStorage.getItem("cc_preferences") ?? "null"),
      );
    } catch {
      return DEFAULT_PREFERENCES;
    }
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [capture, setCapture] = useState<keyof Preferences["bindings"] | null>(
      null,
    );
  useEffect(() => {
    if (!capture) return;
    const handler = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Escape") {
        setCapture(null);
        return;
      }
      const proposed = {
        ...draft,
        bindings: { ...draft.bindings, [capture]: event.code },
      };
      const result = preferencesSchema.safeParse(proposed);
      if (result.success) {
        setDraft(result.data);
        setCapture(null);
        setError("");
        setSaved(false);
      } else setError(result.error.issues[0].message);
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [capture, draft]);
  const update = <K extends keyof Preferences>(
    name: K,
    value: Preferences[K],
  ) => {
    setDraft({ ...draft, [name]: value });
    setSaved(false);
  };
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const valid = preferencesSchema.parse(draft);
      if (profile) {
        const next = await api<PlayerProfile>("/me/preferences", {
          method: "PATCH",
          body: JSON.stringify({
            expectedRevision: profile.preferencesRevision,
            preferences: valid,
          }),
        });
        setProfile(next);
      } else localStorage.setItem("cc_preferences", JSON.stringify(valid));
      setSaved(true);
      onSaved?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="settings-form">
      <section>
        <h2>
          <Settings2 size={19} />
          Make yourself at home
        </h2>
        <label className="setting-row">
          <span>
            <strong>Graphics quality</strong>
            <small>Balance detail and performance.</small>
          </span>
          <select
            value={draft.quality}
            onChange={(e) =>
              update("quality", e.target.value as Preferences["quality"])
            }
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
        <label className="setting-row">
          <span>
            <strong>Ambient volume</strong>
            <small>The sound of Greenvalley.</small>
          </span>
          <div className="range-value">
            <input
              aria-label="Ambient volume"
              type="range"
              min="0"
              max="100"
              value={draft.volume}
              onChange={(e) => update("volume", +e.target.value)}
            />
            <span>{draft.volume}%</span>
          </div>
        </label>
        <label className="setting-row">
          <span>
            <strong>Camera sensitivity</strong>
            <small>Mouse look speed.</small>
          </span>
          <div className="range-value">
            <input
              aria-label="Camera sensitivity"
              type="range"
              min="0.2"
              max="2"
              step="0.1"
              value={draft.sensitivity}
              onChange={(e) => update("sensitivity", +e.target.value)}
            />
            <span>{draft.sensitivity.toFixed(1)}×</span>
          </div>
        </label>
        <label className="setting-row">
          <span>
            <strong>Reduced motion</strong>
            <small>Less camera smoothing and decorative motion.</small>
          </span>
          <input
            className="switch"
            type="checkbox"
            checked={draft.reducedMotion}
            onChange={(e) => update("reducedMotion", e.target.checked)}
          />
        </label>
      </section>
      <section>
        <h2>
          <Footprints size={19} />
          Find your rhythm
        </h2>
        <p className="muted small">
          Select a key to rebind it. Escape cancels.
        </p>
        <div className="bindings-grid">
          {Object.entries(draft.bindings).map(([name, value]) => (
            <div className="binding" key={name}>
              <span>{name}</span>
              <button
                className={
                  capture === name ? "key-button capturing" : "key-button"
                }
                onClick={() =>
                  setCapture(name as keyof Preferences["bindings"])
                }
                aria-label={`Rebind ${name}`}
              >
                {capture === name
                  ? "Press a key…"
                  : value
                      .replace("Key", "")
                      .replace("Left", "")
                      .replace("Arrow", "")}
              </button>
            </div>
          ))}
        </div>
      </section>
      {error && <Notice>{error}</Notice>}
      {saved && <Notice kind="success">Settings saved.</Notice>}
      <div className="settings-actions">
        <button
          className="button button-quiet"
          onClick={() => {
            setDraft(DEFAULT_PREFERENCES);
            setSaved(false);
          }}
        >
          Restore defaults
        </button>
        <button
          className="button button-primary"
          disabled={busy || !!capture}
          onClick={() => {
            void save();
          }}
        >
          {busy ? "Saving…" : "Save settings"}
          <Check size={16} />
        </button>
      </div>
    </div>
  );
}
function SettingsScreen() {
  return (
    <div className="app-shell">
      <Header />
      <main className="page-container settings-page">
        <PageHeading
          eyebrow="PLAY YOUR WAY"
          title="A world on your terms."
          back="/"
          description="Fine-tune your adventure."
        />
        <SettingsForm />
      </main>
      <Footer />
    </div>
  );
}
function Guide() {
  return (
    <div className="app-shell">
      <Header />
      <main className="page-container guide-page">
        <PageHeading
          eyebrow="THE FIRST STEPS"
          title="Find your own path."
          back="/"
          description="Welcome to Greenvalley. A little preparation goes a long way."
        />
        <div className="guide-grid">
          {[
            {
              icon: Compass,
              title: "Enter the world",
              text: "Create an account, choose your look, then enter Greenvalley. Your appearance and preferences follow your account.",
            },
            {
              icon: Footprints,
              title: "Make your way",
              text: "WASD to move, Shift to sprint, Space to jump, Alt to dodge. Click inside the world to look around with your mouse. Escape releases the camera.",
            },
            {
              icon: Wind,
              title: "Take a breath",
              text: "Sprinting and dodging use stamina. Slow down to recover. Explore the village, cross the bridge and visit the crystal overlook.",
            },
            {
              icon: Swords,
              title: "Gather, equip & survive",
              text: "Approach resource nodes within 2.5m and press E to gather timber, stone, iron, weapons, armor and healing potions. Press I to manage your 24-slot backpack and combat loadout. Arena battles are coming next.",
            },
          ].map((item) => (
            <article key={item.title}>
              <item.icon size={25} />
              <h2>{item.title}</h2>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
        <Link className="button button-primary" to="/dashboard">
          Start exploring
          <ArrowRight size={17} />
        </Link>
      </main>
      <Footer />
    </div>
  );
}
function SavedInventoryScreen() {
  const [inventory, setInventory] = useState<InventorySnapshot | null>(null);
  const [error, setError] = useState("");
  const load = () => {
    setError("");
    void api<InventorySnapshot>("/me/inventory")
      .then(setInventory)
      .catch((e) => setError(errorMessage(e)));
  };
  useEffect(load, []);
  return (
    <div className="app-shell">
      <Header />
      <main className="page-container">
        <PageHeading
          eyebrow="PUBLIC WORLD STORAGE"
          title="Saved backpack & loadout."
          description="Your persistent public inventory and equipped gear. Enter Greenvalley to gather resources, move stacks, equip gear, or drink healing potions."
        />
        {error && <Notice>{error}</Notice>}
        {!inventory && !error && <Spinner label="Loading saved backpack…" />}
        {inventory && (
          <>
            <InventoryPanel
              inventory={inventory}
              vitals={INITIAL_VITALS}
              pending={false}
            />
            <div style={{ marginTop: "24px", display: "flex", gap: "12px" }}>
              <Link className="button button-primary" to="/play">
                <Compass size={17} />
                Enter Greenvalley to manage items
                <ArrowRight size={16} />
              </Link>
            </div>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
function RankingsScreen() {
  const [mode, setMode] = useState<"ranked" | "public" | "survival">("ranked");
  const [board, setBoard] = useState<{
    mode: string;
    season: string;
    total: number;
    entries: {
      rank: number;
      userId: string;
      username: string;
      rating?: number;
      wins?: number;
      losses?: number;
      xp?: number;
      level?: number;
      survivalWins?: number;
      duelWins?: number;
    }[];
  } | null>(null);
  const [challenges, setChallenges] = useState<
    {
      challengeId: string;
      title: string;
      description: string;
      progress: number;
      targetCount: number;
      completed: boolean;
      xpReward: number;
    }[]
  >([]);
  const [ticket, setTicket] = useState<{
    ticketId: string;
    status: string;
    rating: number;
    mode: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async (selectedMode = mode) => {
    setError("");
    try {
      const [lb, ch, tk] = await Promise.all([
        api<NonNullable<typeof board>>(`/leaderboards?mode=${selectedMode}`),
        api<{ challenges: typeof challenges }>("/me/challenges"),
        api<{ ticket: typeof ticket }>("/matchmaking/tickets/current"),
      ]);
      setBoard(lb);
      setChallenges(ch.challenges);
      setTicket(tk.ticket);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  useEffect(() => {
    void load(mode);
  }, [mode]);

  const enqueueRanked = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ ticket: NonNullable<typeof ticket> }>(
        "/matchmaking/tickets",
        {
          method: "POST",
          body: JSON.stringify({ mode: "ranked_arena", region: "local" }),
        },
      );
      setTicket(res.ticket);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cancelTicket = async () => {
    if (!ticket) return;
    setBusy(true);
    setError("");
    try {
      await api(`/matchmaking/tickets/${ticket.ticketId}`, {
        method: "DELETE",
      });
      setTicket(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-shell">
      <Header />
      <main className="page-container">
        <PageHeading
          eyebrow="SEASON 1 · EMBER AWAKENING"
          title="Leaderboards, Ranked Queue & Challenges."
          back="/dashboard"
          description="Normalized ranked arena matchmaking (1000 starting Elo, K=24), mode-isolated leaderboards, and public exploration objectives."
        />
        {error && <Notice>{error}</Notice>}
        <div className="company-grid" style={{ marginBottom: 24 }}>
          <section className="company-panel">
            <span className="eyebrow">NORMALIZED 1V1 ARENA</span>
            <h2>Ranked quick match</h2>
            <p className="muted">
              Queue for a fair, gear-normalized 1v1 arena fight in the local
              realm. Public gear advantages are disabled in ranked duels.
            </p>
            {ticket && ticket.status === "queued" ? (
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span>
                  Queued for Ranked Arena (Elo {ticket.rating}) · Region: Local
                </span>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => void cancelTicket()}
                >
                  Cancel queue
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="button button-primary"
                disabled={busy}
                onClick={() => void enqueueRanked()}
              >
                <Swords size={16} /> Find Ranked Match
              </button>
            )}
          </section>
          <section className="company-panel">
            <span className="eyebrow">EXPLORATION JOURNAL</span>
            <h2>Realm challenges</h2>
            <ul className="company-list">
              {challenges.map((c) => (
                <li key={c.challengeId}>
                  <div>
                    <strong>{c.title}</strong>
                    <small style={{ display: "block" }}>{c.description}</small>
                  </div>
                  <span>
                    {c.progress}/{c.targetCount} ·{" "}
                    {c.completed ? "COMPLETED" : `+${c.xpReward} XP`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <section className="company-panel">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
              marginBottom: 16,
            }}
          >
            <h2>Season Rankings</h2>
            <div style={{ display: "flex", gap: 8 }}>
              {(["ranked", "public", "survival"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={
                    mode === m
                      ? "button button-primary"
                      : "button button-secondary"
                  }
                  onClick={() => setMode(m)}
                >
                  {m === "ranked"
                    ? "Ranked Elo"
                    : m === "public"
                      ? "Public XP"
                      : "Survival Wins"}
                </button>
              ))}
            </div>
          </div>
          {!board ? (
            <Spinner label="Loading standings…" />
          ) : board.entries.length === 0 ? (
            <p className="muted">No recorded standings for this mode yet.</p>
          ) : (
            <ul className="company-list">
              {board.entries.map((e) => (
                <li key={e.userId}>
                  <strong>
                    #{e.rank} {e.username}
                  </strong>
                  <span>
                    {mode === "ranked"
                      ? `${e.rating ?? 1000} Elo (${e.wins ?? 0}W / ${e.losses ?? 0}L)`
                      : mode === "public"
                        ? `Lv.${e.level ?? 1} · ${e.xp ?? 0} XP`
                        : `${e.survivalWins ?? 0} Wins · ${e.duelWins ?? 0} Duels`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <>
      <RouteFocus />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<AuthScreen />} />
        <Route path="/register" element={<AuthScreen register />} />
        <Route
          path="/dashboard"
          element={
            <Protected>
              <Dashboard />
            </Protected>
          }
        />
        <Route
          path="/character"
          element={
            <Protected>
              <Character />
            </Protected>
          }
        />
        <Route
          path="/inventory"
          element={
            <Protected>
              <SavedInventoryScreen />
            </Protected>
          }
        />
        <Route
          path="/rankings"
          element={
            <Protected>
              <RankingsScreen />
            </Protected>
          }
        />
        <Route
          path="/rooms"
          element={
            <Protected>
              <Suspense fallback={<Spinner />}>
                <Rooms />
              </Suspense>
            </Protected>
          }
        />
        <Route
          path="/rooms/:roomId"
          element={
            <Protected>
              <Suspense fallback={<Spinner />}>
                <Lobby />
              </Suspense>
            </Protected>
          }
        />
        <Route
          path="/friends"
          element={
            <Protected>
              <Suspense fallback={<Spinner />}>
                <Friends />
              </Suspense>
            </Protected>
          }
        />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/guide" element={<Guide />} />
        <Route
          path="/play"
          element={
            <Protected>
              <SceneBoundary>
                <Suspense fallback={<Spinner />}>
                  <Game />
                </Suspense>
              </SceneBoundary>
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
