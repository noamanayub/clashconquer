import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { PlayerProfile } from "@clash/shared";
import { api, loadCsrf, ApiError, errorMessage } from "./api";
interface Session {
  profile: PlayerProfile | null;
  loading: boolean;
  error: string;
  setProfile: (p: PlayerProfile | null) => void;
  restore: () => Promise<void>;
  logout: () => Promise<void>;
}
const Context = createContext<Session | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const restore = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await loadCsrf();
      setProfile(await api<PlayerProfile>("/me"));
    } catch (e) {
      setProfile(null);
      if (!(e instanceof ApiError && e.status === 401))
        setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void restore();
  }, [restore]);
  const logout = async () => {
    await api("/auth/logout", { method: "POST" });
    setProfile(null);
    await loadCsrf();
  };
  return (
    <Context.Provider
      value={{ profile, loading, error, setProfile, restore, logout }}
    >
      {children}
    </Context.Provider>
  );
}
export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error("Session provider missing");
  return value;
}
