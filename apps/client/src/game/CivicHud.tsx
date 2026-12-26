import { useEffect, useRef, useState } from "react";
import { Skull, Star } from "lucide-react";
import {
  CIVIC_HOLD_MS, CIVIC_RANGE,
  ITEM_DEFINITIONS, instrumentAbility,
  LEGENDARY_CHESTS, isPotion, isShield,
  JAIL_BEDS,
  JAIL_CHESTS,
  JAIL_DOORS,
  JAIL_BOXES, MAP_COLLIDERS,
  civicLineOfSight, isCastleGuardian,
  BLACKGLASS_BEDS, inOutlawWard, nearBlackglassBed, nearbyCrop, restingBlackglassBed, WORLD_SHOP_BY_ID,
  nearestResourceNode,
  prisonTradeOfferForNpc,
  type CivicCommand, type ItemId,
} from "@clash/shared";
import type { ConnectionView, RealmConnection } from "../network/connection";
import { Modal } from "../components/ui";
import { ItemArtwork } from "./InventoryPanel";
import { MerchantShop } from "./MerchantShop";
import { nearbyCivicTarget as selectCivicTarget } from "./civic-target";
import { fightsWithBoth, nearestDoor } from "./doors";

type Agreement = "attack" | "friend" | "trade";
export function nearbyCivicTarget(connection: RealmConnection) {
  return selectCivicTarget(connection.latest, connection.userId);
}
/** any nearby NPC, arena regulars and spectators included, who could be asked to fight */
function challengeTarget(connection: RealmConnection) {
  const target = selectCivicTarget(connection.latest, connection.userId, false, undefined, CIVIC_RANGE + 1.5, true);
  return target && !isCastleGuardian(target.id) && connection.latest?.civic?.zone === "village" ? target : null;
}
function nearbyWardBed(snapshot: RealmConnection["latest"]) {
  const point = snapshot?.self;
  if (!point || !snapshot.civic?.outlawWard || snapshot.civic.blackglass?.pit?.status === "fighting") return undefined;
  const resting = restingBlackglassBed(point, snapshot.civic.blackglass);
  if (resting) return resting;
  return BLACKGLASS_BEDS.filter((bed) => nearBlackglassBed(point, bed) && civicLineOfSight(point, bed, MAP_COLLIDERS))
    .sort((a, b) => Math.hypot(a.x - point.x, a.z - point.z) - Math.hypot(b.x - point.x, b.z - point.z))[0];
}
export default function CivicHud({ connection, view, blocked, reducedMotion }: { connection: RealmConnection; view: ConnectionView; blocked: boolean; reducedMotion?: boolean }) {
  const hold = useRef<{ action: Agreement; targetId: string; start: number; key: string; sent: number } | null>(null);
  const [progress, setProgress] = useState(0);
  const [now, setNow] = useState(Date.now());
  const current = useRef({ blocked, view }); current.current = { blocked, view };
  const [pending, setPending] = useState(false);
  const target = nearbyCivicTarget(connection);
  const stop = () => {
    if (hold.current) connection.civicCommand(hold.current.action, hold.current.targetId, "cancel");
    hold.current = null; setProgress(0);
  };
  const begin = (action: Agreement, key = "button") => {
    const nearest = nearbyCivicTarget(connection);
    if (hold.current || !nearest || current.current.blocked || current.current.view.tradeTarget || current.current.view.locationState !== "WORLD") return;
    if (action === "trade" && !nearest.npc) return;
    if (action === "friend" && nearest.npc && nearest.npc.job !== "criminal") return;
    hold.current = { action, targetId: nearest.id, start: performance.now(), key, sent: performance.now() };
    connection.civicCommand(action, nearest.id, "begin");
  };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.repeat || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      if (event.code === "KeyC") {
        const pf = current.current.view.civic?.pendingFight;
        if (pf && Date.now() <= pf.expiresAt && !current.current.blocked) {
          event.preventDefault(); event.stopImmediatePropagation();
          connection.civicCommand("cancel_attack", pf.opponentId, "complete");
          return;
        }
        const nearest = nearbyCivicTarget(connection);
        const deadline = nearest ? current.current.view.civic?.attackCancelUntil?.[nearest.id] : undefined;
        if (nearest && deadline && Date.now() <= deadline && !current.current.blocked) {
          event.preventDefault(); event.stopImmediatePropagation();
          connection.civicCommand("cancel_attack", nearest.id, "complete");
        }
        return;
      }
      if (event.code === "KeyE" && !current.current.blocked && !current.current.view.tradeTarget) {
        const snap = connection.latest;
        const wardBed = nearbyWardBed(snap);
        if (wardBed) {
          event.preventDefault(); event.stopImmediatePropagation();
          connection.civicCommand("sleep", wardBed.id);
          return;
        }
        if (snap?.civic?.crops && nearbyCrop(snap.self, snap.civic.crops)) return;
        if (snap?.civic) {
          const chest = LEGENDARY_CHESTS.find((c) => c.zone === snap.civic!.zone && Math.hypot(c.x - snap.self.x, c.z - snap.self.z) <= 3 && civicLineOfSight(snap.self, c, c.zone === "jail" ? JAIL_BOXES : MAP_COLLIDERS));
          if (chest) {
            event.preventDefault(); event.stopImmediatePropagation();
            connection.civicCommand("loot_legendary", chest.id);
            return;
          }
        }
        if (snap?.civic?.zone === "jail") {
          const chest = JAIL_CHESTS.find(
            (c) =>
              !snap.civic!.lootedJailChests?.includes(c.id) &&
              Math.hypot(c.x - snap.self.x, c.z - snap.self.z) <= 3.2 && civicLineOfSight(snap.self, c, JAIL_BOXES),
          );
          if (chest) {
            event.preventDefault(); event.stopImmediatePropagation();
            connection.civicCommand("loot_jail", chest.id, "complete");
            return;
          }
          const door = JAIL_DOORS.find(
            (d) =>
              !snap.civic!.unlockedJailDoors?.includes(d.id) &&
              Math.hypot(d.x - snap.self.x, d.z - snap.self.z) <= 4.2,
          );
          if (door) {
            event.preventDefault(); event.stopImmediatePropagation();
            connection.civicCommand("unlock_door", door.id, "complete");
            return;
          }
          if (nearestResourceNode(snap.nodes.filter((n) => n.id.startsWith("jail-node-")), snap.self.x, snap.self.y, snap.self.z, undefined, false)) return;
          const bed = JAIL_BEDS.find(
            (b) => Math.hypot(b.x - snap.self.x, b.z - snap.self.z) <= 3.0,
          );
          if (bed) {
            event.preventDefault(); event.stopImmediatePropagation();
            connection.civicCommand("sleep", bed.id, "complete");
            return;
          }
        }
      }
      if (event.code === "KeyR" && !current.current.blocked && !current.current.view.tradeTarget) {
        if (current.current.view.civic?.blackglass?.pit) return;
        const foe = challengeTarget(connection);
        if (!foe) return;
        event.preventDefault(); event.stopImmediatePropagation();
        connection.civicCommand("challenge", foe.id, "complete");
        return;
      }
      const action = ({ KeyE: "trade", KeyF: "attack", KeyG: "friend" } as Record<string, Agreement>)[event.code];
      const nearest = nearbyCivicTarget(connection);
      if (!action || !nearest || isCastleGuardian(nearest.id) || current.current.blocked || current.current.view.tradeTarget) return;
      if (action === "trade") {
        if (!nearest.npc) return;
        const snap = connection.latest;
        if (snap?.civic?.zone === "village") {
          const door = nearestDoor(snap.self.x, snap.self.y, snap.self.z, undefined, 2.2);
          if (door && Math.hypot(door.x - snap.self.x, door.z - snap.self.z) <= Math.min(2.0, nearest.distance + 0.35)) {
            return;
          }
        }
        event.preventDefault(); event.stopImmediatePropagation();
        connection.civicCommand("trade", nearest.id, "complete");
        return;
      }
      event.preventDefault(); event.stopImmediatePropagation(); begin(action, event.code);
    };
    const keyup = (event: KeyboardEvent) => { if (event.code === hold.current?.key) stop(); };
    const blur = () => stop();
    const visibility = () => { if (document.hidden) stop(); };
    window.addEventListener("keydown", keydown, true); window.addEventListener("keyup", keyup);
    window.addEventListener("blur", blur); document.addEventListener("visibilitychange", visibility);
    const timer = window.setInterval(() => {
      setNow(Date.now());
      const active = hold.current;
      if (!active) return;
      const latest = current.current.view;
      const nearest = nearbyCivicTarget(connection);
      if (current.current.blocked || latest.tradeTarget || latest.activeChallenge || latest.prepare || latest.status !== "connected" || latest.locationState !== "WORLD" || nearest?.id !== active.targetId || (active.action === "attack" && latest.civic?.attackTargets.includes(active.targetId)) || (active.action === "friend" && (latest.civic?.friends.includes(active.targetId) || nearest.npc?.friend))) { stop(); return; }
      const elapsed = performance.now() - active.start;
      setProgress(Math.min(1, elapsed / CIVIC_HOLD_MS));
      if (elapsed >= CIVIC_HOLD_MS || performance.now() - active.sent >= 200) {
        connection.civicCommand(active.action, active.targetId, elapsed >= CIVIC_HOLD_MS ? "complete" : "pulse");
        active.sent = performance.now();
      }
    }, 50);
    return () => {
      window.clearInterval(timer); window.removeEventListener("keydown", keydown, true); window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur); document.removeEventListener("visibilitychange", visibility);
      if (hold.current) connection.civicCommand(hold.current.action, hold.current.targetId, "cancel");
      hold.current = null;
    };
    // Event handlers read the latest snapshot through refs without resetting a held agreement.
  }, [connection]);
  useEffect(() => { if (view.tradeTarget && document.pointerLockElement) document.exitPointerLock(); }, [view.tradeTarget]);
  useEffect(() => { setPending(false); }, [view.inventory.revision, view.civicNotice, view.tradeTarget]);
  const civic = view.civic;
  if (!civic) return null;
  const merchant = civic.npcs.find((n) => n.id === view.tradeTarget);
  const stock = merchant ? civic.shops?.[merchant.id] : undefined;
  const shop = stock && merchant ? WORLD_SHOP_BY_ID.get(merchant.id) : undefined;
  const holdButton = (action: Agreement, key: string, text: string) => <button type="button" className={`civic-action ${action}`} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); begin(action); }} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onKeyDown={(e) => { if ((e.code === "Space" || e.code === "Enter") && !e.repeat) { e.preventDefault(); begin(action, e.code); } }} onKeyUp={stop} onBlur={stop} aria-label={`Hold ${key} to ${text}`}><kbd>{key}</kbd><span>{text}</span></button>;
  const friendly = target && (target.npc?.friend || civic.friends.includes(target.id));
  const inAttackMode =
    civic.attackTargets.length > 0 ||
    civic.stars > 0 ||
    !!civic.pendingFight;
  const targetShop = target ? civic.shops?.[target.id] && WORLD_SHOP_BY_ID.get(target.id) : undefined;
  const canTradeTarget = !!target?.npc && (!inAttackMode || !!friendly || !!civic.outlawWard) && !target.npc.fightingPlayer;
  const foe = challengeTarget(connection);
  const ward = civic.blackglass, pit = ward?.pit;
  const resting = !!(ward?.restingBedId || ward?.resting);
  const wardBed = nearbyWardBed(connection.latest);
  const gift = shop?.outlaw && ward && civic.stars >= 4 && !ward.claimedGifts.includes(shop.id) ? shop.offers[0].item : undefined;
  const crewGift = merchant?.wardAlly && ward && !ward.claimedGifts.includes(merchant.id) ? merchant.request.reward : undefined;
  const claimGift = (targetId: string, item: ItemId) => {
    setPending(true);
    connection.clearCivicNotice();
    connection.civicCommand("shop_gift", targetId, "complete", crypto.randomUUID(), undefined, undefined, item);
  };
  const showInteraction = !blocked && !view.tradeTarget && !wardBed && !pit;
  const challengeButton = foe && <button type="button" className={`civic-action ${ward ? "pit" : "attack"}`} onClick={() => connection.civicCommand("challenge", foe.id)} aria-label={ward ? `Pit challenge with ${foe.name} (R)` : `Challenge ${foe.name} (R)`}>
    <kbd>R</kbd>{ward && <Skull size={14} aria-hidden="true" />}<span>{ward ? "Pit challenge" : "Challenge"}</span>
  </button>;
  const freeWantedCombat =
    !!target &&
    (civic.zone === "jail" || isCastleGuardian(target.id) || civic.stars > 0 || target.wantedStars >= 2 || (civic.outlawWard && inOutlawWard(target)));
  const disguisedAsGuard = view.inventory.publicEquipment.chest === "guard_uniform";
  const tradeOffer =
    merchant && civic.zone === "jail"
      ? prisonTradeOfferForNpc(merchant.id, civic.prisonFeared)
      : merchant?.request ?? null;
  const tradeAvailableAt = merchant ? civic.tradeAvailableAt?.[merchant.id] ?? 0 : 0;
  const tradeOnCooldown = tradeAvailableAt > now;
  const permitted = target && (civic.attackTargets.includes(target.id) || freeWantedCombat);
  const cancelDeadline = target ? civic.attackCancelUntil?.[target.id] : undefined;
  const canCancelAttack = !!permitted && !!cancelDeadline && cancelDeadline > now;
  const offer = civic.friendshipOffers.find((o) => o.targetId === connection.userId);
  const leftItem = view.inventory.publicEquipment.offhand;
  const musicCooldown = Math.ceil(((civic.performanceReadyAt ?? 0) - now) / 1000);
  const leftAction = civic.arena?.player === "fighting" || isShield(leftItem) ? "Hold RMB to block"
    : instrumentAbility(leftItem) ? (musicCooldown > 0 ? `Music ready in ${musicCooldown}s` : "Click RMB to play")
    : leftItem && isPotion(leftItem) ? (ITEM_DEFINITIONS[leftItem].stats.healHp > 0 ? "Click RMB to drink" : "Click RMB to throw flask")
    : "Click RMB for left-hand attack";
  const worn = view.inventory.publicEquipment, mainAction = civic.arena?.player !== "fighting" && !fightsWithBoth(worn) ? "right-hand attack" : isShield(leftItem) ? "punch and shield bash" : "attack with both hands";
  return <>
    <aside className="civic-reputation hud-panel" aria-label="Wanted status">
      <span className="civic-stars" aria-label={`${civic.stars} wanted stars`}>
        {civic.stars > 0 && (
          <Skull size={15} color="#ff3b30" style={{ marginRight: 4, verticalAlign: "text-bottom" }} />
        )}
        {Array.from({ length: 5 }, (_, i) => <Star key={i} size={17} className={i < civic.stars ? "active" : ""} aria-hidden />)}
      </span>
      <strong>
        {civic.outlawWard ? "Blackglass Ward · Lawless" : civic.zone === "jail"
          ? "Greykeep Penitentiary"
          : civic.stars >= 5
            ? "5★ MAX WANTED · Elite Hunters"
            : civic.stars > 0
              ? `${civic.stars}★ WANTED · ${civic.kills ?? 0} Kills`
              : "Good standing"}
      </strong>
      <small>
        {civic.outlawWard ? `Open combat · The watch stays outside${civic.stars ? ` · ${civic.stars} wanted stars` : ""}` : civic.concealedUntil > now && civic.stars
          ? `Identity concealed · ${Math.ceil((civic.concealedUntil - now) / 3600000)}h left`
          : civic.stars === 1
            ? "1★: Only Watch Guards attack you (5 kills for 2★)"
            : civic.stars === 2
              ? "2★: Guards & Players can hunt you for bounty! (10 kills for 3★)"
              : civic.stars === 3
                ? "3★: Powerful Guards hunt you! High bounty (20 kills for 4★)"
                : civic.stars === 4
                  ? "4★: Elite Watch hunts you! Huge bounty (50 kills for 5★)"
                  : civic.stars >= 5
                    ? "5★: Relentless Elite Hunters & Maximum Bounty!"
                    : "Residents and guards welcome you"}
      </small>
      {ward?.respected && <small>The outlaws will defend you</small>}
      {!!ward?.followers.length && <small>Your crew · {ward.followers.join(", ")}</small>}
      {ward?.resting && <small role="status">Resting · Recovering health</small>}
      <small><kbd>LMB</kbd> {mainAction} · {leftAction}</small>
      {(civic.wardUntil ?? 0) > now && <small>Ironbeat ward · {Math.ceil(((civic.wardUntil ?? 0) - now) / 1000)}s</small>}
      {civic.effects?.filter((e) => e.targetId === connection.userId && e.expiresAt > now).map((e) => <small key={e.element}>{e.element.toUpperCase()} · {Math.ceil((e.expiresAt - now) / 1000)}s</small>)}
    </aside>
    {civic.zone === "jail" && (
      <div className="jail-objective hud-panel">
        <strong>
          {civic.inPrisonChamber
            ? "⚔ PRISON CHAMBER RING — No Escape!"
            : civic.jailAlert
              ? "⚠ GUARD ALERT — Guards are hunting you!"
              : civic.prisonFeared
                ? "👑 PRISON FEARS YOU — Free Contraband Trades!"
                : disguisedAsGuard
                  ? "🛡 Guard Disguise Active"
                  : "Greykeep Penitentiary (Free Movement)"}
        </strong>
        <p>
          {civic.inPrisonChamber
            ? `Defeat all ${civic.chamberRemaining ?? 3} ring prisoners to make the prison fear you (free trades!). If they kill you, you return to prison.`
            : civic.prisonFeared
              ? "You conquered the Prison Chamber! Inmates give FREE trades and regular guards leave you alone (only Treasure/Reliquary Guards attack!)."
              : disguisedAsGuard
                ? "Guards ignore you while wearing the Watch Guard Uniform. Hitting anyone will blow your cover and destroy it!"
                : "Move freely, collect keys from chests or inmates, and escape. Guards won't attack unless you hit someone!"}
        </p>
        <small>
          Press <kbd>G</kbd> for Prison Map · <kbd>E</kbd> on doors/chests/inmates ·{" "}
          <kbd>LMB</kbd> {mainAction} · {leftAction}
        </small>
      </div>
    )}
    {civic.pendingFight && civic.pendingFight.expiresAt > now && (
      <div
        className="civic-notice"
        role="status"
        style={{
          border: "1px solid rgba(255,59,48,0.8)",
          background: "rgba(45,12,12,0.9)",
          color: "#ffe5e5",
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}
      >
        <span>
          ⚔ FIGHT STARTING IN{" "}
          <strong>
            {Math.max(1, Math.ceil((civic.pendingFight.expiresAt - now) / 1000))}s
          </strong>{" "}
          vs <strong>{civic.pendingFight.opponentName}</strong> — Hit or press{" "}
          <kbd>C</kbd> to cancel
        </span>
        <button
          type="button"
          className="button button-quiet"
          style={{ padding: "2px 8px", fontSize: 12 }}
          onClick={() =>
            connection.civicCommand(
              "cancel_attack",
              civic.pendingFight!.opponentId,
              "complete",
            )
          }
        >
          Cancel (C)
        </button>
      </div>
    )}
    {pit && !blocked && !view.tradeTarget && <section className="civic-interaction hud-panel" aria-label="Blackglass Fighting Pit">
      <div className="civic-target">
        <strong>Blackglass Fighting Pit</strong>
        <small>{pit.status === "invited" ? `${pit.opponentName} challenges you.` : `Fighting ${pit.opponentName}`}</small>
      </div>
      <small>{pit.status === "invited" ? "Bring your gear. Fights can be lethal." : "Weapons and gear allowed · Fight to defeat or leave the ring"}</small>
      {pit.status === "invited" && <div className="civic-actions">
        <button type="button" className="civic-action pit" onClick={() => connection.civicCommand("pit_accept", pit.opponentId)}>Accept fight</button>
        <button type="button" className="civic-action" onClick={() => connection.civicCommand("pit_decline", pit.opponentId)}>Decline</button>
      </div>}
    </section>}
    {wardBed && !pit && !blocked && !view.tradeTarget && <section className={`civic-interaction hud-panel${resting ? " civic-bed-resting" : ""}`} aria-label="Blackglass lodging">
      {!resting && <div className="civic-target"><strong>{wardBed.label}</strong><small>Lie down to recover health.</small></div>}
      <div className="civic-actions"><button type="button" className="civic-action trade" onClick={() => connection.civicCommand("sleep", wardBed.id)}><kbd>E</kbd><span>{resting ? "Get up" : "Rest"}</span></button></div>
    </section>}
    {foe && foe.id !== target?.id && showInteraction && <section className="civic-interaction hud-panel" aria-label={`Challenge ${foe.name}`}>
      <div className="civic-target"><strong>{foe.name}</strong><small>{foe.npc?.activity}</small></div>
      <div className="civic-actions">{challengeButton}</div>
    </section>}
    {view.civicNotice && <div className="civic-notice" role="status">{view.civicNotice}<button type="button" onClick={connection.clearCivicNotice} aria-label="Dismiss notice">×</button></div>}
    {offer && !blocked && <div className="civic-friend-offer" role="status">{view.players.find((p) => p.id === offer.userId)?.username ?? "A nearby player"} is offering friendship. Both hold G together.<progress max={CIVIC_HOLD_MS} value={Math.min(CIVIC_HOLD_MS, now - offer.startedAt)} aria-label="Their friendship hold" /></div>}
    {target && (!ward || !foe || foe.id === target.id) && !isCastleGuardian(target.id) && showInteraction && (!permitted || targetShop || ward && foe?.id === target.id) && <section className="civic-interaction hud-panel" aria-label={`Interact with ${target.name}`}>
      <div className="civic-target"><strong>{target.name}</strong><small>{target.npc?.title ?? (friendly ? "Friend · damage protected" : civic.zone === "jail" ? "Fellow prisoner" : "Adventurer · arena challenge")}</small></div>
      <div className="civic-actions">
        {target.npc && (
          <button
            type="button"
            className="civic-action trade"
            disabled={!canTradeTarget}
            title={
              canTradeTarget
                ? "Open trade"
                : "In attack mode you can only trade with friends"
            }
            onClick={() => connection.civicCommand("trade", target.id, "complete")}
            aria-label="Press E to Trade / help"
          >
            <kbd>E</kbd>
            <span>{canTradeTarget ? targetShop ? `Shop · ${targetShop.name}` : "Trade / help" : "Trade unavailable"}</span>
          </button>
        )}
        {!permitted && holdButton("attack", "F", friendly ? "Break peace" : target.npc || civic.zone === "jail" ? "Agree to attack" : "Challenge to duel")}
        {(!target.npc || target.npc.job === "criminal") && holdButton("friend", "G", friendly ? "Friends" : "Become friends")}
        {foe?.id === target.id && challengeButton}
      </div>
      {hold.current ? <div className="civic-hold"><progress value={progress} max={1} aria-label="Agreement progress" /><small>{progress === 1 && hold.current.action === "friend" ? "Keep holding while they also hold G…" : `Hold to confirm ${hold.current.action} · ${Math.round(progress * 100)}%`}</small></div> : <small>{freeWantedCombat ? "Wanted mode · Left-click to strike without F" : permitted ? (canCancelAttack ? `Fight mode active · Left-click to strike · Press C to cancel (${Math.ceil((cancelDeadline! - now) / 1000)}s)` : "Fight mode active · Left-click to strike this character") : friendly ? "Protected from each other's damage. Either person can hold F to break peace." : "Hold a key or button. Release to cancel."}</small>}
    </section>}
    {merchant && tradeOffer && <Modal title={shop?.name ?? `${merchant.name} · ${merchant.job === "criminal" ? "Inmate Trader" : merchant.job}`} onClose={connection.closeTrade}>
      {crewGift && <button type="button" className="button button-primary" disabled={pending} onClick={() => claimGift(merchant.id, crewGift)}>
        Claim crew gift · {ITEM_DEFINITIONS[crewGift].name}
      </button>}
      {shop && stock && <MerchantShop shopId={shop.id} stock={stock} inventory={view.inventory} pending={pending} gift={gift ? {
        item: gift, claim: () => claimGift(shop.id, gift),
      } : undefined} order={(item, buy) => {
        setPending(true);
        connection.clearCivicNotice();
        connection.shopOrder(shop.id, item, buy);
      }} appearance={view.players.find((p) => p.id === connection.userId)?.appearance} reducedMotion={reducedMotion} wear={(stackId) => connection.setEquipment("outfit", stackId)} />}
      {merchant.job !== "jail_guard" ? (
        <details className="merchant-barter" open={!shop || undefined}>
          <summary>{civic.zone === "jail" ? "Inmate trade" : "Barter for supplies"}</summary>
          <div className="civic-job">
            <p className="eyebrow">{civic.zone === "jail" ? "Inmate Specialty Trade" : "Available Trade"}</p>
            <h3>{tradeOffer.reason}</h3>
            <div style={{ display: "flex", alignItems: "center", gap: 14, margin: "10px 0", padding: "10px 12px", borderRadius: 8, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ItemArtwork id={tradeOffer.item} />
                <div>
                  <small style={{ display: "block", opacity: 0.7 }}>Give</small>
                  <strong>
                    {tradeOffer.quantity === 0
                      ? "FREE (Feared!)"
                      : `${tradeOffer.quantity}× ${ITEM_DEFINITIONS[tradeOffer.item].name}`}
                  </strong>
                </div>
              </div>
              <span style={{ opacity: 0.6 }}>→</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ItemArtwork id={tradeOffer.reward} />
                <div>
                  <small style={{ display: "block", opacity: 0.7 }}>Receive</small>
                  <strong>{tradeOffer.rewardQuantity}× {ITEM_DEFINITIONS[tradeOffer.reward].name}</strong>
                </div>
              </div>
            </div>
            <small>One trade with this person every 24 hours. {tradeOnCooldown ? `Available again in ${Math.ceil((tradeAvailableAt - now) / 3600000)} hours.` : "Choose carefully; you can visit other traders afterward."}</small>
          </div>
          <button className="button button-primary" disabled={pending || merchant.health <= 0 || tradeOnCooldown} onClick={() => { setPending(true); connection.clearCivicNotice(); connection.civicCommand("exchange", merchant.id, "complete", crypto.randomUUID(), civic.zone === "jail" ? tradeOffer.reward as CivicCommand["offerId"] : undefined); }}>{tradeOnCooldown ? "Already traded today" : pending ? "Exchanging supplies…" : "Deliver supplies & trade"}</button>
        </details>
      ) : (
        <div className="civic-job">
          <p className="eyebrow">No Trade Available</p>
          <h3>{merchant.name} cannot trade anything.</h3>
          <p>Prison Watch guards do not trade with inmates.</p>
          <button className="button button-quiet" type="button" onClick={connection.closeTrade}>Close</button>
        </div>
      )}
      {view.civicNotice && <p role="status">{view.civicNotice}</p>}
    </Modal>}
  </>;
}
