import { useEffect, useMemo, useSyncExternalStore } from "react";
import { RealmConnection } from "./connection";
export function useRealm(
  userId: string,
  mode: "public" | "lobby",
  roomId?: string,
) {
  const connection = useMemo(
    () => new RealmConnection(userId, mode, roomId),
    [userId, mode, roomId],
  );
  const view = useSyncExternalStore(
    connection.subscribe,
    connection.getView,
    connection.getView,
  );
  useEffect(() => {
    void connection.connect();
    return () => connection.stop();
  }, [connection]);
  return { connection, view };
}
