import { forwardRef, memo, useMemo } from "react";
import {
  Crown,
  Heart,
  MessageSquare,
  Shield,
  ShieldAlert,
  Sparkles,
  Star,
  Swords,
  Zap,
} from "lucide-react";
import {
  isCastleGuardian,
  isHostileMonster,
  isMonsterNpc,
  npcFightsBack,
  type NpcState,
} from "@clash/shared";
import { getNpcProfile } from "./npc-gear";
import { getNpcDialogueLine } from "./npc-dialogue";

export type NpcFrameTone = "green" | "gold" | "crimson";

export interface NpcUnitFrameProps {
  npc: NpcState;
  tone: NpcFrameTone;
  inFight: boolean;
  isFightingNow: boolean;
}

export function resolveNpcFrameTone(
  npc: NpcState,
  opts: { isFightingNow: boolean; hasWantedStars: boolean },
): NpcFrameTone {
  const isSkeleton = isCastleGuardian(npc.id);
  const isGuard =
    npc.job === "warrior" ||
    npc.job === "magician" ||
    npc.job === "jail_guard";
  const alwaysAggressive =
    isSkeleton ||
    npc.id.startsWith("chamber-") ||
    (isGuard && opts.hasWantedStars);
  const canFightBack = npcFightsBack(npc.job) || Boolean(npc.combatant);
  const monsterHostile = isHostileMonster(npc);
  const isElf = npc.race === "elf";
  const isAttacking =
    opts.isFightingNow ||
    Boolean(npc.attack) ||
    npc.arenaActivity === "fighting";

  // Red: actively attacking, or always-hostile monsters/skeletons/wanted guards/criminals
  if (isAttacking) return "crimson";
  if (monsterHostile || alwaysAggressive || npc.criminal) return "crimson";
  // Yellow: calm right now, but will fight back if you hit them
  if (isElf || canFightBack || Boolean(npc.arenaActivity)) return "gold";
  // Green: peaceful NPCs who do not attack back
  return "green";
}

function formatRoleLabel(npc: NpcState): string {
  if (isCastleGuardian(npc.id)) return "Skeleton";
  if (npc.race === "deo") return "Deo";
  if (npc.race === "dragon") return "Dragon";
  if (npc.race === "elf") return "Sylvan Elf";
  if (npc.race === "goblin") return "Goblin";
  if (npc.race === "orc") return "Orc";
  const map: Record<NpcState["job"], string> = {
    farmer: "Farmer",
    smith: "Blacksmith",
    teacher: "Teacher",
    warrior: "Warrior",
    magician: "Magician",
    merchant: "Merchant",
    miner: "Miner",
    healer: "Healer",
    criminal: "Outlaw",
    jail_guard: "Jail Guard",
    woodcutter: "Woodcutter",
    stonebreaker: "Stonebreaker",
    builder: "Builder",
    hunter: "Hunter",
    fool: "Jester",
  };
  return map[npc.job] ?? npc.job;
}

const TONE_BG: Record<NpcFrameTone, { base: string; glow: string; rim: string }> = {
  green: { base: "#124c30", glow: "#22c55e", rim: "#86efac" },
  gold: { base: "#694808", glow: "#facc15", rim: "#fef08a" },
  crimson: { base: "#5d1118", glow: "#ef4444", rim: "#fca5a5" },
};

const NpcPortrait = memo(function NpcPortrait({
  npc,
  tone,
}: {
  npc: NpcState;
  tone: NpcFrameTone;
}) {
  const palette = TONE_BG[tone];
  const isSkeleton = isCastleGuardian(npc.id);
  const humanProfile = useMemo(() => {
    if (npc.race || isSkeleton) return null;
    try {
      return getNpcProfile(npc);
    } catch {
      return null;
    }
  }, [npc.id, npc.job, npc.tier, npc.race, isSkeleton]);

  const gradId = `npc-p-bg-${npc.id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <svg
      className="npc-unit-portrait-svg"
      viewBox="0 0 60 60"
      width="52"
      height="52"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.glow} stopOpacity="0.92" />
          <stop offset="52%" stopColor={palette.base} stopOpacity="0.96" />
          <stop offset="100%" stopColor="#081020" stopOpacity="1" />
        </linearGradient>
      </defs>
      <rect width="60" height="60" fill={`url(#${gradId})`} />
      <polygon points="0,0 32,0 14,60 0,60" fill="rgba(255,255,255,0.09)" />
      <polygon points="38,0 54,0 24,60 18,60" fill="rgba(255,255,255,0.06)" />

      {isSkeleton ? (
        <g>
          {/* Shoulders and crimson cloak */}
          <path d="M9 58 C12 44, 48 44, 51 58 Z" fill="#4a1c1c" />
          <path d="M16 58 C18 46, 42 46, 44 58 Z" fill="#2c2a29" />
          <path d="M12 48 L22 44 L24 52 L11 54 Z" fill="#5e646b" />
          <path d="M48 48 L38 44 L36 52 L49 54 Z" fill="#5e646b" />
          {/* Skull */}
          <ellipse cx="30" cy="27" rx="12" ry="13" fill="#e5dcc2" />
          <rect x="22" y="34" width="16" height="9" rx="3" fill="#d9ceb0" />
          <ellipse cx="25" cy="27" rx="3.4" ry="3.8" fill="#181214" />
          <ellipse cx="35" cy="27" rx="3.4" ry="3.8" fill="#181214" />
          <circle cx="25" cy="27" r="1.5" fill="#ff453a" />
          <circle cx="35" cy="27" r="1.5" fill="#ff453a" />
          <polygon points="30,30 28.4,34 31.6,34" fill="#181214" />
          <line x1="25" y1="38" x2="25" y2="42" stroke="#3c352d" strokeWidth="1.2" />
          <line x1="28.3" y1="38" x2="28.3" y2="42" stroke="#3c352d" strokeWidth="1.2" />
          <line x1="31.7" y1="38" x2="31.7" y2="42" stroke="#3c352d" strokeWidth="1.2" />
          <line x1="35" y1="38" x2="35" y2="42" stroke="#3c352d" strokeWidth="1.2" />
        </g>
      ) : npc.race === "deo" ? (
        <g>
          {/* Broad obsidian titan shoulders with magma veins */}
          <path d="M4 60 C8 40, 52 40, 56 60 Z" fill="#1f1719" />
          <path d="M18 46 L26 52 L22 60" stroke="#ff7a18" strokeWidth="1.8" fill="none" />
          <path d="M42 46 L34 52 L38 60" stroke="#ff7a18" strokeWidth="1.8" fill="none" />
          {/* Curved titan horns */}
          <path d="M19 23 C12 19, 10 10, 15 6 C16 12, 20 16, 24 19 Z" fill="#3a2a24" />
          <path d="M41 23 C48 19, 50 10, 45 6 C44 12, 40 16, 36 19 Z" fill="#3a2a24" />
          {/* Titan head */}
          <ellipse cx="30" cy="28" rx="12" ry="13" fill="#2a1f22" />
          <path d="M23 35 L30 39 L37 35" stroke="#ff9500" strokeWidth="1.4" fill="none" />
          <polygon points="22,25 27,26.5 23,29" fill="#ffb703" />
          <polygon points="38,25 33,26.5 37,29" fill="#ffb703" />
          <circle cx="25" cy="27" r="1.2" fill="#fff7cc" />
          <circle cx="35" cy="27" r="1.2" fill="#fff7cc" />
        </g>
      ) : npc.race === "dragon" ? (
        <g>
          {/* Wing fins and neck */}
          <polygon points="5,58 14,34 26,46 18,60" fill="#7c1f1a" />
          <polygon points="55,58 46,34 34,46 42,60" fill="#7c1f1a" />
          <path d="M20 60 L23 38 L37 38 L40 60 Z" fill="#992820" />
          {/* Horns */}
          <path d="M23 21 L14 8 L26 17 Z" fill="#d9c69e" />
          <path d="M37 21 L46 8 L34 17 Z" fill="#d9c69e" />
          {/* Drake head & snout */}
          <polygon points="30,14 42,24 38,40 30,45 22,40 18,24" fill="#b83227" />
          <polygon points="30,25 35,34 30,43 25,34" fill="#d95338" />
          <polygon points="23,24 27,25.5 24,28" fill="#ffd60a" />
          <polygon points="37,24 33,25.5 36,28" fill="#ffd60a" />
          <rect x="27" y="39" width="2" height="2" fill="#2d0c09" />
          <rect x="31" y="39" width="2" height="2" fill="#2d0c09" />
        </g>
      ) : npc.race === "elf" ? (
        <g>
          {/* Woodland cloak */}
          <path d="M9 60 C12 43, 48 43, 51 60 Z" fill="#1e5631" />
          <path d="M22 45 L30 55 L38 45" fill="#d8e6dc" />
          {/* Neck & pointed ears */}
          <rect x="26" y="38" width="8" height="9" rx="2" fill="#f1d9c4" />
          <polygon points="18,26 8,21 17,31" fill="#f1d9c4" />
          <polygon points="42,26 52,21 43,31" fill="#f1d9c4" />
          {/* Golden hair back */}
          <path d="M18 26 C18 12, 42 12, 42 26 L44 45 L36 45 L30 42 L24 45 L16 45 Z" fill="#e5c87b" />
          {/* Face */}
          <ellipse cx="30" cy="27" rx="10.5" ry="12" fill="#f6e0cc" />
          {/* Silver circlet */}
          <path d="M19.5 20 Q30 16 40.5 20" stroke="#e2e8f0" strokeWidth="1.6" fill="none" />
          <circle cx="30" cy="18" r="1.8" fill="#7dd3fc" />
          {/* Eyes & mouth */}
          <ellipse cx="26" cy="26.5" rx="1.6" ry="1.8" fill="#1e6b52" />
          <ellipse cx="34" cy="26.5" rx="1.6" ry="1.8" fill="#1e6b52" />
          <path d="M27.5 33 Q30 34.5 32.5 33" stroke="#b57a64" strokeWidth="1.2" fill="none" />
        </g>
      ) : npc.race === "goblin" ? (
        <g>
          {/* Leather collar */}
          <path d="M11 60 C14 46, 46 46, 49 60 Z" fill="#5b3e26" />
          <path d="M22 45 L30 52 L38 45" fill="#7a5435" />
          {/* Wide pointed ears */}
          <polygon points="18,28 5,20 15,34" fill="#5c8a3c" />
          <polygon points="42,28 55,20 45,34" fill="#5c8a3c" />
          {/* Head */}
          <ellipse cx="30" cy="30" rx="11.5" ry="11.5" fill="#6ea347" />
          <ellipse cx="25.5" cy="28" rx="2.5" ry="2.2" fill="#facc15" />
          <ellipse cx="34.5" cy="28" rx="2.5" ry="2.2" fill="#facc15" />
          <circle cx="25.5" cy="28" r="1" fill="#1a1a1a" />
          <circle cx="34.5" cy="28" r="1" fill="#1a1a1a" />
          <polygon points="30,29 27,34 33,34" fill="#4f7832" />
          <path d="M24 37 Q30 40 36 37" stroke="#2d3b1e" strokeWidth="1.4" fill="none" />
          <polygon points="26,37.5 27.5,35.5 28.5,38" fill="#efe9d8" />
          <polygon points="34,37.5 32.5,35.5 31.5,38" fill="#efe9d8" />
        </g>
      ) : npc.race === "orc" ? (
        <g>
          {/* Iron pauldrons & chest */}
          <path d="M6 60 C10 42, 50 42, 54 60 Z" fill="#3a3d42" />
          <path d="M8 48 L21 43 L22 55 L8 56 Z" fill="#525860" />
          <path d="M52 48 L39 43 L38 55 L52 56 Z" fill="#525860" />
          {/* Broad orc head */}
          <rect x="18" y="16" width="24" height="26" rx="10" fill="#4f6d4a" />
          <path d="M21 23 L27 25" stroke="#1e2a1c" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M39 23 L33 25" stroke="#1e2a1c" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="25" cy="27" r="1.8" fill="#ff9f1c" />
          <circle cx="35" cy="27" r="1.8" fill="#ff9f1c" />
          {/* Lower tusks */}
          <path d="M23 36 L37 36" stroke="#202b1e" strokeWidth="2" />
          <polygon points="24,37 25.5,32 27.2,37" fill="#efe8d5" />
          <polygon points="36,37 34.5,32 32.8,37" fill="#efe8d5" />
        </g>
      ) : (
        <HumanPortraitSvg
          skinHex={humanProfile?.roleGear.skinHex ?? "#d9ad8b"}
          hairHex={humanProfile?.roleGear.face?.hairHex ?? "#402d20"}
          hairStyle={humanProfile?.roleGear.face?.hair ?? "crop"}
          beard={humanProfile?.roleGear.face?.beard ?? "none"}
          jerkin={humanProfile?.roleGear.outfit?.jerkin ?? npc.color ?? "#475569"}
          shirt={humanProfile?.roleGear.outfit?.shirt ?? "#d9d2c5"}
          mantle={humanProfile?.roleGear.outfit?.mantle ?? "#334155"}
          hat={humanProfile?.roleGear.hat}
          helmet={humanProfile?.equipment.helmet ?? undefined}
        />
      )}

      {/* Subtle top-left glass specular glint */}
      <path d="M12 6 L48 6 L56 18 L56 26 L4 16 Z" fill="rgba(255,255,255,0.06)" />
    </svg>
  );
});

function HumanPortraitSvg({
  skinHex,
  hairHex,
  hairStyle,
  beard,
  jerkin,
  shirt,
  mantle,
  hat,
  helmet,
}: {
  skinHex: string;
  hairHex: string;
  hairStyle: string;
  beard: string;
  jerkin: string;
  shirt: string;
  mantle: string;
  hat?: string;
  helmet?: string;
}) {
  const isLongHair = hairStyle === "long" || hairStyle === "braid" || hairStyle === "bob" || hairStyle === "neck";
  const hasHelmet = Boolean(helmet);

  return (
    <g>
      {/* Mantle / cloak */}
      <path d="M7 60 C11 43, 49 43, 53 60 Z" fill={mantle} />
      {/* Jerkin & collar */}
      <path d="M13 60 C16 45, 44 45, 47 60 Z" fill={jerkin} />
      <polygon points="24,44 30,52 36,44" fill={shirt} />
      {/* Long hair behind shoulders */}
      {isLongHair && !hasHelmet && !hat && (
        <path d="M17 26 C17 13, 43 13, 43 26 L44 46 L16 46 Z" fill={hairHex} />
      )}
      {/* Neck */}
      <rect x="25.5" y="37" width="9" height="9" rx="3" fill={skinHex} />
      {/* Ears */}
      <ellipse cx="18.8" cy="28" rx="2.1" ry="3.2" fill={skinHex} />
      <ellipse cx="41.2" cy="28" rx="2.1" ry="3.2" fill={skinHex} />
      {/* Face */}
      <ellipse cx="30" cy="27.5" rx="11" ry="12.5" fill={skinHex} />
      {/* Subtle face shading */}
      <path d="M30 15 C37 15, 41 21, 41 27.5 C41 34, 36 40, 30 40 Z" fill="rgba(0,0,0,0.08)" />
      {/* Brows & eyes */}
      <path d="M23.2 24.2 Q25.8 23 28 24.2" stroke={hairHex} strokeWidth="1.2" strokeLinecap="round" fill="none" />
      <path d="M32 24.2 Q34.2 23 36.8 24.2" stroke={hairHex} strokeWidth="1.2" strokeLinecap="round" fill="none" />
      <circle cx="25.6" cy="26.8" r="1.4" fill="#1e1a18" />
      <circle cx="34.4" cy="26.8" r="1.4" fill="#1e1a18" />
      <circle cx="26.1" cy="26.3" r="0.45" fill="#ffffff" />
      <circle cx="34.9" cy="26.3" r="0.45" fill="#ffffff" />
      {/* Nose & mouth */}
      <path d="M30 27.5 L29.4 31.2 L31.2 31.2" stroke="rgba(0,0,0,0.22)" strokeWidth="1" fill="none" />
      <path d="M26.8 34.4 Q30 35.8 33.2 34.4" stroke="rgba(90,38,32,0.65)" strokeWidth="1.2" fill="none" />
      {/* Facial hair */}
      {beard === "full" && (
        <path d="M20 31 C20 39, 40 39, 40 31 C38 35, 22 35, 20 31 Z" fill={hairHex} />
      )}
      {beard === "short" && (
        <path d="M22 33 C22 39, 38 39, 38 33 C35 36, 25 36, 22 33 Z" fill={hairHex} opacity="0.88" />
      )}
      {beard === "moustache" && (
        <path d="M25.5 33 Q30 31.5 34.5 33" stroke={hairHex} strokeWidth="2" strokeLinecap="round" fill="none" />
      )}

      {/* Hair or headgear */}
      {hasHelmet ? (
        <g>
          <path d="M18 26 C18 13, 42 13, 42 26 L42 24 L18 24 Z" fill="#8b95a5" />
          <path d="M17.5 23 L42.5 23 L42 26 L18 26 Z" fill="#64748b" />
          <rect x="28.8" y="15" width="2.4" height="12" rx="1" fill="#cbd5e1" />
          <path d="M18 25 L21 25 L20.5 34 L17.5 32 Z" fill="#64748b" />
          <path d="M42 25 L39 25 L39.5 34 L42.5 32 Z" fill="#64748b" />
        </g>
      ) : hat === "straw_hat" ? (
        <g>
          <ellipse cx="30" cy="20" rx="21" ry="4.5" fill="#d9bd7c" />
          <path d="M20 20 C20 10, 40 10, 40 20 Z" fill="#cfa963" />
          <rect x="20" y="17.5" width="20" height="2.4" fill="#4a3321" />
        </g>
      ) : hat === "wizard_hat" ? (
        <g>
          <ellipse cx="30" cy="20" rx="19" ry="4" fill="#322b59" />
          <polygon points="19,20 33,3 41,20" fill="#3e3670" />
          <rect x="20" y="17.5" width="20" height="2.2" fill="#d4a644" />
        </g>
      ) : hat === "miner_helmet" ? (
        <g>
          <path d="M18 23 C18 12, 42 12, 42 23 Z" fill="#6e6d68" />
          <ellipse cx="30" cy="22.5" rx="13.5" ry="2.8" fill="#52524e" />
          <circle cx="30" cy="17.5" r="3" fill="#b49a4c" />
          <circle cx="30" cy="17.5" r="1.8" fill="#ffd166" />
        </g>
      ) : hat === "fur_hat" ? (
        <g>
          <path d="M19 20 C19 10, 41 10, 41 20 Z" fill="#3e6385" />
          <rect x="17" y="17.5" width="26" height="6" rx="3" fill="#7c634c" />
        </g>
      ) : hat === "desert_turban" ? (
        <g>
          <ellipse cx="30" cy="17" rx="13" ry="7.5" fill="#ebe0c9" />
          <path d="M18 19 Q30 14 42 19" stroke="#cfc1a5" strokeWidth="1.5" fill="none" />
          <circle cx="30" cy="17" r="2.2" fill="#c99a3c" />
        </g>
      ) : hat === "ranger_hood" ? (
        <g>
          <path d="M15 35 C15 11, 45 11, 45 35 L42 24 C38 16, 22 16, 18 24 Z" fill="#2d4a33" />
          <path d="M22 16 Q30 9 38 16" fill="#243c29" />
        </g>
      ) : hat === "highland_cap" ? (
        <g>
          <path d="M18 21 C18 13, 42 13, 42 21 Z" fill="#6d556e" />
          <rect x="19" y="19.5" width="22" height="2.6" rx="1" fill="#a37936" />
          <circle cx="30" cy="13.5" r="2.2" fill="#a37936" />
        </g>
      ) : hairStyle === "bald" ? null : (
        <path
          d={
            hairStyle === "bun"
              ? "M18.5 23 C19 12, 41 12, 41.5 23 C36 18, 24 18, 18.5 23 Z"
              : "M18.5 24 C18 12, 42 12, 41.5 24 C37 19, 23 19, 18.5 24 Z"
          }
          fill={hairHex}
        />
      )}
    </g>
  );
}

export const NpcUnitFrame = memo(
  forwardRef<HTMLDivElement, NpcUnitFrameProps>(function NpcUnitFrame(
    { npc, tone, inFight, isFightingNow },
    ref,
  ) {
    const isBoss = npc.race === "deo" || npc.race === "dragon";
    const isSkeleton = isCastleGuardian(npc.id);
    const isGuard =
      npc.job === "warrior" ||
      npc.job === "magician" ||
      npc.job === "jail_guard";
    const roleLabel = formatRoleLabel(npc);
    const levelLabel = npc.level
      ? `Lv.${npc.level}`
      : npc.tier
        ? `Lv.${npc.tier}`
        : isBoss
          ? "Boss"
          : "Lv.1";

    const maxHp = Math.max(1, npc.hp);
    const clampedHp = Math.max(0, Math.min(maxHp, Math.ceil(npc.health)));
    const hpPct = Math.max(0, Math.min(100, (clampedHp / maxHp) * 100));

    // Power/properties bar reflects combat tier/readiness visually while showing clean role & stat text
    const powerPct = isBoss
      ? 100
      : Math.max(
          52,
          Math.min(
            100,
            Math.round(
              52 + ((npc.level ?? npc.tier ?? 1) / 10) * 48,
            ),
          ),
        );

    const propsSummary: string[] = [roleLabel];
    if (typeof npc.strength === "number" && npc.strength > 0) {
      propsSummary.push(`STR ${npc.strength}`);
    } else if (typeof npc.defense === "number" && npc.defense > 0) {
      propsSummary.push(`DEF ${npc.defense}`);
    } else if (npc.tier && npc.tier > 1) {
      propsSummary.push(`T${npc.tier}`);
    } else if (npc.friend) {
      propsSummary.push("Friend");
    } else if (npc.honor) {
      propsSummary.push(npc.honor);
    }

    const dialogue = getNpcDialogueLine(npc, { isFightingNow, inFight });

    return (
      <div
        ref={ref}
        className={`npc-unit-frame npc-unit-frame--${tone}${isFightingNow || inFight ? " npc-unit-frame--combat" : ""}`}
        role="status"
        aria-label={`${npc.name} ${levelLabel} ${roleLabel} ${clampedHp} of ${maxHp} health`}
      >
        <div className="npc-unit-main">
          <div className="npc-unit-portrait-wrap">
            <div className="npc-unit-portrait-outer">
              <div className="npc-unit-portrait-inner">
                <NpcPortrait npc={npc} tone={tone} />
              </div>
            </div>
            <span className="npc-unit-level">{levelLabel}</span>
          </div>

          <div className="npc-unit-body">
            <div className="npc-unit-banner">
              <span className="npc-unit-name">{npc.name}</span>
              <span className="npc-unit-badges">
                {(inFight || isFightingNow) && (
                  <Swords size={12} className="npc-unit-badge-icon" aria-label="In combat" />
                )}
                {isBoss && (
                  <Crown size={12} className="npc-unit-badge-icon" aria-label="Boss" />
                )}
                {npc.criminal && !isSkeleton && (
                  <ShieldAlert size={12} className="npc-unit-badge-icon" aria-label="Outlaw" />
                )}
                {npc.friend && (
                  <Star size={12} className="npc-unit-badge-icon" aria-label="Friend" />
                )}
              </span>
            </div>

            <div className="npc-unit-stat-row">
              <span className="npc-unit-icon-badge npc-unit-icon-badge--power" aria-hidden="true">
                {isGuard ? (
                  <Shield size={11} strokeWidth={2.4} />
                ) : isMonsterNpc(npc) || isSkeleton || npc.job === "magician" ? (
                  <Zap size={11} strokeWidth={2.4} />
                ) : (
                  <Sparkles size={11} strokeWidth={2.4} />
                )}
              </span>
              <div className="npc-unit-bar">
                <div
                  className="npc-unit-bar-fill npc-unit-bar-fill--energy"
                  style={{ width: `${powerPct}%` }}
                />
                <div className="npc-unit-bar-label npc-unit-bar-props">
                  {propsSummary.slice(0, 2).map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              </div>
            </div>

            <div className="npc-unit-stat-row">
              <span className="npc-unit-icon-badge npc-unit-icon-badge--hp" aria-hidden="true">
                <Heart size={11} strokeWidth={2.4} fill="currentColor" />
              </span>
              <div className="npc-unit-bar">
                <div
                  className="npc-unit-bar-fill npc-unit-bar-fill--hp"
                  style={{ width: `${hpPct}%` }}
                />
                <span className="npc-unit-bar-label npc-unit-bar-hp-text">
                  {clampedHp} / {maxHp}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div
          className={`npc-unit-footer npc-unit-footer--speaking npc-unit-footer--${dialogue.mood}`}
          data-npc-speech="true"
        >
          <MessageSquare
            size={11}
            className="npc-unit-speech-icon"
            aria-hidden="true"
          />
          <span className="npc-unit-footer-text">{`"${dialogue.text}"`}</span>
        </div>
      </div>
    );
  }),
);
