import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  Compass,
  LogOut,
  Settings,
  Shield,
  X,
} from "lucide-react";
import { useSession } from "../session";
import { errorMessage } from "../api";
export function Brand({ large = false }: { large?: boolean }) {
  return (
    <Link
      className={`brand ${large ? "brand-large" : ""}`}
      to="/"
      aria-label="Clash and Conquer home"
    >
      <img src="/art/logo.webp" alt="Clash & Conquer" />
      <span>
        CLASH <i>&</i>
        <br />
        <strong>CONQUER</strong>
      </span>
    </Link>
  );
}
export function Header() {
  const { profile, logout } = useSession();
  const [logoutError, setLogoutError] = useState("");
  return (
    <header className="topbar">
      <Brand />
      <nav aria-label="Main navigation">
        <Link to={profile ? "/dashboard" : "/login"}>
          The world <ArrowUpRight size={13} />
        </Link>
        {profile && (
          <>
            <Link to="/rooms">Lobbies</Link>
            <Link to="/friends">Friends</Link>
          </>
        )}
        <Link to="/guide">How to play</Link>
        <Link to="/settings" className="icon-link" aria-label="Settings">
          <Settings size={18} />
        </Link>
        {profile ? (
          <>
            <Link className="profile-link" to="/character">
              <Shield size={15} />
              {profile.username}
            </Link>
            <button
              className="icon-button"
              onClick={() => {
                setLogoutError("");
                void logout().catch((error) =>
                  setLogoutError(errorMessage(error)),
                );
              }}
              aria-label="Sign out"
            >
              <LogOut size={17} />
            </button>
          </>
        ) : (
          <Link className="nav-cta" to="/login">
            Sign in <ArrowUpRight size={14} />
          </Link>
        )}
      </nav>
      {logoutError && (
        <p role="alert" className="header-error">
          {logoutError}
        </p>
      )}
    </header>
  );
}
export function Footer() {
  return (
    <footer className="footer">
      <span>© {new Date().getFullYear()} Clash & Conquer</span>
      <span>
        <i className="status-dot" />A new adventure awaits
      </span>
      <span>EARLY ACCESS · 0.1</span>
    </footer>
  );
}
export function PageHeading({
  eyebrow,
  title,
  description,
  back = "/dashboard",
}: {
  eyebrow: string;
  title: string;
  description?: string;
  back?: string;
}) {
  return (
    <div className="page-heading">
      <Link to={back} className="back-link">
        <ArrowLeft size={15} /> Back
      </Link>
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {description && <p className="muted">{description}</p>}
    </div>
  );
}
export function Notice({
  children,
  kind = "error",
}: {
  children: ReactNode;
  kind?: "error" | "success" | "info";
}) {
  return (
    <div
      className={`notice notice-${kind}`}
      role={kind === "error" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
export function Spinner({
  label = "Preparing your adventure…",
}: {
  label?: string;
}) {
  return (
    <div className="loading-screen" role="status">
      <div className="loading-mark" aria-hidden>
        <Compass size={34} />
      </div>
      <strong aria-hidden>Clash <i>&</i> Conquer</strong>
      <p>{label}</p>
      <span className="loading-bar" aria-hidden />
    </div>
  );
}
export function RouteFocus() {
  const location = useLocation();
  useEffect(() => {
    document.title = `Clash & Conquer — ${location.pathname === "/play" ? "Greenvalley" : "Your adventure awaits"}`;
    const heading = document.querySelector<HTMLElement>("main h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    window.scrollTo(0, 0);
  }, [location.pathname]);
  return null;
}
export function Modal({
  title,
  children,
  onClose,
  className = "",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement;
    element?.showModal();
    return () => {
      element?.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      className={`modal ${className}`}
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-label={title}
    >
      <div className="modal-title">
        <h2>{title}</h2>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export class SceneBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    /* Recovery is presented in the UI; no player data is logged. */
  }
  render() {
    return this.state.failed
      ? (this.props.fallback ?? (
          <div className="scene-fallback">
            <Compass size={32} />
            <h2>The world couldn’t load</h2>
            <p>
              Your progress is safe. Check that graphics acceleration is
              enabled, then reload.
            </p>
            <button
              className="button button-primary"
              onClick={() => window.location.reload()}
            >
              Try again
            </button>
            <Link to="/dashboard" className="text-link">
              Return to dashboard
            </Link>
          </div>
        ))
      : this.props.children;
  }
}
