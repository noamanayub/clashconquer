import { useId, useMemo } from "react";
import {
  ELEMENT_COLORS,
  ITEM_DEFINITIONS,
  JAIL_KEY_STYLES,
  isArtisanGear,
  type ArtisanGearId,
  type ItemId,
} from "@clash/shared";
import { getItemThumbnail } from "./item-thumbnails";

const artisanIcons: Record<ArtisanGearId, { color: string; accent: string; shape: string }> = {
  quickstep_knife: { color: "#d8e4ee", accent: "#8c613e", shape: "M7 30l7-8m-4-4l8 8m-5-5 5-9 12-7-6 13-8 6" },
  reedsteel_glaive: { color: "#c4d9bf", accent: "#916b46", shape: "M6 32l16-19m-4 4 5-10 9-3-3 9-9 6" },
  hearthbreaker_maul: { color: "#c7bddb", accent: "#8f623c", shape: "M8 31l13-14M14 9l7-6 12 12-7 7zM17 12l7-6m-1 13 7-7" },
  galeweave_bow: { color: "#9ce6d4", accent: "#b8905e", shape: "M9 4c20 3 20 25 0 28V4zm0 14h24m-6-5 6 5-6 5" },
  stormglass_scepter: { color: "#a8c4ff", accent: "#d7b778", shape: "M8 32l14-17m-5-4 6-8 8 4v7l-8 6zM23 3v17m8-13-14 4" },
  hearthsong_lute: { color: "#e8c07d", accent: "#8d5834", shape: "M22 18c3 4 0 8-7 12-6 4-14-3-10-9 4-6 9-9 13-6L28 4l4 4-11 11zm-7 5 12-13m-15 8 5 5" },
  wayfarer_flute: { color: "#97d8ec", accent: "#d7b778", shape: "M5 27l22-22 5 5-22 22zM10 23l4 4m9-17 4 4m-11 7h1m2-4h1m2-4h1" },
  ironbeat_drum: { color: "#dfb484", accent: "#7b4e2e", shape: "M5 13c0-6 26-6 26 0s-26 6-26 0zm0 0v13c0 6 26 6 26 0V13M6 19l5 8 7-8 7 8 5-8" },
};

/** Renders real 3D-textured thumbnails of the actual in-game models, with SVG fallback. */
export function ItemArtwork({ id, size = 30 }: { id: ItemId; size?: number }) {
  const thumb = useMemo(() => getItemThumbnail(id), [id]);
  const uid = useId().replace(/:/g, "");
  if (thumb) {
    return (
      <img
        src={thumb}
        alt=""
        width={size}
        height={size}
        draggable={false}
        style={{
          maxWidth: "100%",
          maxHeight: "100%",
          objectFit: "contain",
          filter: "drop-shadow(0 2px 5px rgba(0, 0, 0, 0.72))",
          pointerEvents: "none",
        }}
      />
    );
  }
  const def = ITEM_DEFINITIONS[id];
  const gSteel = `st-${uid}`;
  const gSteelDark = `sd-${uid}`;
  const gGold = `gd-${uid}`;
  const gWood = `wd-${uid}`;
  const gLeather = `lt-${uid}`;
  const gStone = `sn-${uid}`;
  const gGem = `gm-${uid}`;
  const gElem = `el-${uid}`;
  const fMetal = `fm-${uid}`;
  const fGrain = `fg-${uid}`;

  // Shared SVG micro-texture filters: forged metal pitting/brushed sheen & directional wood/leather grain
  const sharedFilters = (
    <>
      <filter id={fMetal} x="-12%" y="-12%" width="124%" height="124%">
        <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="3" seed="7" result="noise" />
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 0.9  0 0 0 0 0.94  0 0 0 0 1  0 0 0 0.22 0"
          in="noise"
          result="tint"
        />
        <feComposite in="tint" in2="SourceAlpha" operator="in" result="masked" />
        <feBlend in="SourceGraphic" in2="masked" mode="overlay" result="textured" />
        <feDropShadow dx="0" dy="1.4" stdDeviation="1.1" floodColor="#000000" floodOpacity="0.65" />
      </filter>
      <filter id={fGrain} x="-12%" y="-12%" width="124%" height="124%">
        <feTurbulence type="fractalNoise" baseFrequency="0.16 0.85" numOctaves="3" seed="19" result="grain" />
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 0.18  0 0 0 0 0.12  0 0 0 0 0.08  0 0 0 0.34 0"
          in="grain"
          result="darkGrain"
        />
        <feComposite in="darkGrain" in2="SourceAlpha" operator="in" result="masked" />
        <feBlend in="SourceGraphic" in2="masked" mode="multiply" result="textured" />
        <feDropShadow dx="0" dy="1.4" stdDeviation="1.1" floodColor="#000000" floodOpacity="0.65" />
      </filter>
    </>
  );

  if (isArtisanGear(id)) {
    const icon = artisanIcons[id];
    return (
      <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
        <defs>
          {sharedFilters}
          <linearGradient id={gElem} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="45%" stopColor={icon.color} />
            <stop offset="100%" stopColor={icon.accent} />
          </linearGradient>
        </defs>
        <g filter={`url(#${fMetal})`}>
          <path d={icon.shape} fill="none" stroke={`url(#${gElem})`} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    );
  }

  const element =
    def.element ??
    (id === "fire_stone" ? "fire" : id === "lightning_stone" ? "lightning" : id === "venom_stone" ? "poison" : undefined);

  if (element) {
    const color = ELEMENT_COLORS[element];
    return (
      <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
        <defs>
          {sharedFilters}
          <linearGradient id={gElem} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="40%" stopColor={color} />
            <stop offset="100%" stopColor="#1b1410" />
          </linearGradient>
          <linearGradient id={gSteel} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f3f6fc" />
            <stop offset="50%" stopColor="#8f98a6" />
            <stop offset="100%" stopColor="#3c434f" />
          </linearGradient>
        </defs>
        <g filter={`url(#${fMetal})`}>
          {def.category === "weapon" ? (
            <>
              <polygon points="30,3.5 32,6.5 17,22.5 14,19.5" fill={`url(#${gSteel})`} stroke="#e2e8f0" strokeWidth="0.6" />
              <polygon points="30,3.5 31,5 15.8,21 14,19.5" fill="#ffffff" opacity="0.48" />
              <line x1="28" y1="6" x2="16.5" y2="18.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
              <path d="M10.5,17 L19,25.5" stroke="#d7b778" strokeWidth="3.3" strokeLinecap="round" />
              <line x1="14" y1="22" x2="7.5" y2="28.5" stroke="#5a3822" strokeWidth="3.5" strokeLinecap="round" />
              <line x1="13" y1="23" x2="8.5" y2="27.5" stroke="#a67448" strokeWidth="1.2" strokeDasharray="1.4 1.4" />
              <circle cx="6.8" cy="29.2" r="2.2" fill={color} stroke="#f6e6ba" strokeWidth="0.8" />
            </>
          ) : def.category === "armor" ? (
            <>
              <path d="M7,6.5 L18,3.5 L29,6.5 L27,22 L18,32.5 L9,22 Z" fill={`url(#${gSteel})`} stroke={color} strokeWidth="2.1" />
              <path d="M9.5,8.5 L18,6 L26.5,8.5 L25,21 L18,29.5 L11,21 Z" fill="none" stroke="#f6e6ba" strokeWidth="0.8" opacity="0.7" />
              <path d="M18,6.5 V29.5 M10,15 H26" stroke={color} strokeWidth="1.4" opacity="0.85" />
              <circle cx="18" cy="15" r="3.2" fill={`url(#${gElem})`} stroke="#fff3cf" strokeWidth="0.8" />
            </>
          ) : def.category === "consumable" ? (
            <>
              <rect x="14.5" y="4" width="7" height="4" rx="1" fill="#b98e5b" stroke="#6d4c2b" strokeWidth="0.8" />
              <path d="M14,8 H22 V13 L28,22.5 C28.5,27.5 24,31 18,31 C12,31 7.5,27.5 8,22.5 L14,13 Z" fill="rgba(220,238,245,0.22)" stroke="#d9eef5" strokeWidth="1.2" />
              <path d="M10.5,21 C14,19.5 22,22.5 25.5,21 L27,23.5 C27,27 23.5,29.8 18,29.8 C12.5,29.8 9,27 9,23.5 Z" fill={`url(#${gElem})`} />
              <path d="M12,17 L10.5,22" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
              <circle cx="20" cy="25" r="1.4" fill="#ffffff" opacity="0.65" />
            </>
          ) : (
            <>
              <polygon points="18,3 30,14 25,31 11,31 6,14" fill={`url(#${gElem})`} stroke="#f6e6ba" strokeWidth="1.2" />
              <polygon points="18,3 24,14 18,27 12,14" fill="#ffffff" opacity="0.35" />
              <polygon points="18,3 12,14 6,14" fill="#ffffff" opacity="0.55" />
              <path d="M19,9 L15,18 H20 L16,26" fill="none" stroke="#fff9de" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </>
          )}
        </g>
      </svg>
    );
  }

  const renderSword = (bladeLight: string, bladeMid: string, bladeDark: string, guardCol: string, gripCol: string, filterId: string) => (
    <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
      <defs>
        {sharedFilters}
        <linearGradient id={gSteel} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={bladeLight} />
          <stop offset="52%" stopColor={bladeMid} />
          <stop offset="100%" stopColor={bladeDark} />
        </linearGradient>
        <linearGradient id={gGold} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff0b8" />
          <stop offset="50%" stopColor={guardCol} />
          <stop offset="100%" stopColor="#5c4218" />
        </linearGradient>
      </defs>
      <g filter={`url(#${filterId})`}>
        <polygon points="29.5,3.5 31.5,6.5 16.5,22 14,19.5" fill={`url(#${gSteel})`} stroke={bladeLight} strokeWidth="0.6" />
        <polygon points="29.5,3.5 30.5,5 15.2,20.8 14,19.5" fill="#ffffff" opacity="0.48" />
        <line x1="27.5" y1="6.5" x2="16.5" y2="18.5" stroke={bladeDark} strokeWidth="1" opacity="0.7" />
        <path d="M10.2,17 L19,25.8" stroke={`url(#${gGold})`} strokeWidth="3.3" strokeLinecap="round" />
        <circle cx="14.6" cy="21.4" r="1.4" fill="#fff2c2" />
        <line x1="13.5" y1="22.5" x2="7.5" y2="28.5" stroke={gripCol} strokeWidth="3.5" strokeLinecap="round" />
        <line x1="12.5" y1="23.5" x2="8.5" y2="27.5" stroke="#c89d70" strokeWidth="1.2" strokeDasharray="1.4 1.4" />
        <circle cx="6.8" cy="29.2" r="2.2" fill={`url(#${gGold})`} stroke="#402c10" strokeWidth="0.6" />
      </g>
    </svg>
  );

  switch (id) {
    case "blackglass_bread":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <radialGradient id={gWood} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#f5cf86" />
              <stop offset="55%" stopColor="#c9843b" />
              <stop offset="100%" stopColor="#6e3e16" />
            </radialGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M6,23 C6,13 12,10 18,10 C24,10 30,13 30,23 C30,26 26,27 18,27 C10,27 6,26 6,23 Z" fill={`url(#${gWood})`} stroke="#5a3210" strokeWidth="1.2" />
            <path d="M12,14 Q14,17 12,20 M18,13 Q20,16.5 18,20 M24,14 Q26,17 24,20" fill="none" stroke="#f7dfa4" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        </svg>
      );
    case "blackglass_stew":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gSteelDark} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#666d78" />
              <stop offset="100%" stopColor="#21252b" />
            </linearGradient>
            <radialGradient id={gWood} cx="45%" cy="40%" r="65%">
              <stop offset="0%" stopColor="#f29b4b" />
              <stop offset="65%" stopColor="#b84b24" />
              <stop offset="100%" stopColor="#66220e" />
            </radialGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <path d="M13,9 Q11,6 13,4 M18,8 Q16,5 18,3 M23,9 Q21,6 23,4" fill="none" stroke="#e2e8f0" strokeWidth="1.2" strokeLinecap="round" opacity="0.65" />
            <path d="M7,16 H29 C29,25 25,29 18,29 C11,29 7,25 7,16 Z" fill={`url(#${gSteelDark})`} stroke="#94a3b8" strokeWidth="1.1" />
            <ellipse cx="18" cy="16" rx="11" ry="4" fill={`url(#${gWood})`} stroke="#475569" strokeWidth="1" />
            <circle cx="15" cy="15.5" r="1.4" fill="#84a94c" />
            <circle cx="21" cy="16.5" r="1.6" fill="#d97736" />
            <circle cx="18" cy="14.5" r="1.1" fill="#fde08d" />
          </g>
        </svg>
      );
    case "wheat":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gGold} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fff0a8" />
              <stop offset="100%" stopColor="#b28234" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M10 30L17 18M18 31V11M25 30L22 17" stroke="#9e8e44" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M17 20c-6-1-8-5-5-8 3 1 5 4 5 8zm1-6c-5-4-3-8 0-11 3 3 5 7 0 11zm4 6c-1-5 0-8 4-10 3 4 1 8-4 10zm-4 2c-4-2-6-5-4-8 3 0 5 4 4 8zm1-4c0-5 1-8 5-9 2 4-1 8-5 9z" fill={`url(#${gGold})`} stroke="#8b6226" strokeWidth="0.7" />
          </g>
        </svg>
      );
    case "corn":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gGold} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffe878" />
              <stop offset="100%" stopColor="#bd7c1d" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M10 25c0-7 5-17 12-20 4-2 7 1 6 5-1 8-6 18-13 20-3 1-5-1-5-5z" fill={`url(#${gGold})`} stroke="#8a5a18" strokeWidth="1" />
            <path d="M15 13l11 5m-14 1l10 4m-4-15l10 5m-6-7c-1 7-4 15-8 20" fill="none" stroke="#996822" strokeWidth="0.9" />
            <path d="M10 31c-4-5-5-11-3-16 3 3 6 5 7 10 2-3 6-4 11-6-3 7-7 12-15 12z" fill="#6f9646" stroke="#3c5e2d" strokeWidth="1" />
          </g>
        </svg>
      );
    case "cabbage":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <radialGradient id={gElem} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#c4df8e" />
              <stop offset="65%" stopColor="#7da453" />
              <stop offset="100%" stopColor="#416131" />
            </radialGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M18 6c5-1 13 3 13 12s-5 12-13 12S5 26 5 18 12 5 18 6z" fill={`url(#${gElem})`} stroke="#3e5e2e" strokeWidth="1.3" />
            <path d="M9 13c6-1 10 5 9 14 5-5 3-13 9-16M11 23c3-1 11-2 16 1M15 9c1 2 4 3 7 3" fill="none" stroke="#b9d689" strokeWidth="1.4" strokeLinecap="round" opacity="0.8" />
          </g>
        </svg>
      );
    case "pumpkin":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <radialGradient id={gWood} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#ffbe6b" />
              <stop offset="60%" stopColor="#df7b32" />
              <stop offset="100%" stopColor="#7d3614" />
            </radialGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M18 13c-2-4 0-8 3-8" fill="none" stroke="#6c8746" strokeWidth="3" strokeLinecap="round" />
            <path d="M17 12c4-3 5 0 8 0 5 0 7 3 7 8 0 7-5 10-14 10S4 27 4 20c0-4 3-8 7-8 2 0 3-3 6 0z" fill={`url(#${gWood})`} stroke="#7a3a18" strokeWidth="1.2" />
            <path d="M12 13c-5 6-3 13 1 15m11-15c5 6 3 13-1 15m-6-16c-4 6-4 12 1 17 5-5 5-11 0-17" fill="none" stroke="#9e4d22" strokeWidth="1.2" />
          </g>
        </svg>
      );
    case "wood":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gWood} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#bd895b" />
              <stop offset="50%" stopColor="#855632" />
              <stop offset="100%" stopColor="#4f2f19" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <rect x="5" y="18" width="26" height="8" rx="3.5" fill={`url(#${gWood})`} stroke="#3d2310" strokeWidth="1" />
            <ellipse cx="28" cy="22" rx="2.6" ry="3.6" fill="#e5c69b" stroke="#6d4323" strokeWidth="0.9" />
            <circle cx="28" cy="22" r="1.3" fill="none" stroke="#b68757" strokeWidth="0.7" />
            <rect x="7" y="10" width="22" height="8" rx="3.5" fill={`url(#${gWood})`} stroke="#3d2310" strokeWidth="1" />
            <ellipse cx="9.5" cy="14" rx="2.6" ry="3.6" fill="#ebd0a7" stroke="#6d4323" strokeWidth="0.9" />
            <circle cx="9.5" cy="14" r="1.3" fill="none" stroke="#b68757" strokeWidth="0.7" />
          </g>
        </svg>
      );
    case "stone":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gStone} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#d4dad0" />
              <stop offset="50%" stopColor="#8d948a" />
              <stop offset="100%" stopColor="#464b44" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <polygon points="6,26 10,12 21,9 30,17 27,27" fill={`url(#${gStone})`} stroke="#e2e8de" strokeWidth="0.9" />
            <polygon points="10,12 21,9 18,19" fill="#ffffff" opacity="0.28" />
            <polygon points="18,19 30,17 27,27 14,27" fill="#000000" opacity="0.24" />
            <polyline points="10,12 18,19 30,17" fill="none" stroke="#dce2d8" strokeWidth="1" opacity="0.75" />
          </g>
        </svg>
      );
    case "iron":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gSteelDark} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#8c96a6" />
              <stop offset="50%" stopColor="#4b525c" />
              <stop offset="100%" stopColor="#23272e" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <polygon points="6,26 9,11 20,7 30,15 26,27" fill={`url(#${gSteelDark})`} stroke="#cbd5e1" strokeWidth="0.9" />
            <polygon points="9,11 20,7 17,16" fill="#ffffff" opacity="0.25" />
            <polygon points="13,15 19,11 22,17 16,20" fill="#ff9447" stroke="#ffd299" strokeWidth="0.6" />
            <polygon points="19,21 24,18 25,23 20,25" fill="#ffb06b" stroke="#ffe1b8" strokeWidth="0.5" />
          </g>
        </svg>
      );
    case "rare_gem":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gGem} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#b8fff0" />
              <stop offset="45%" stopColor="#1bdba6" />
              <stop offset="100%" stopColor="#096950" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <polygon points="18,4 29,13 24,30 12,30 7,13" fill={`url(#${gGem})`} stroke="#c2fff1" strokeWidth="1.1" />
            <polygon points="18,4 24,13 18,27 12,13" fill="#ffffff" opacity="0.32" />
            <polygon points="18,4 12,13 7,13" fill="#ffffff" opacity="0.52" />
            <circle cx="14" cy="11" r="1.5" fill="#ffffff" opacity="0.95" />
          </g>
        </svg>
      );
    case "wooden_sword":
      return renderSword("#e0b887", "#a67141", "#57371b", "#8b5e3c", "#523219", fGrain);
    case "stone_sword":
      return renderSword("#dce2d8", "#8d948a", "#484d46", "#8b5e3c", "#523219", fGrain);
    case "sword":
      return renderSword("#f8fbff", "#aeb8c7", "#485261", "#d7b778", "#6d4528", fMetal);
    case "gem_sword":
      return renderSword("#c9fff2", "#2be0ae", "#0b6e53", "#e6c667", "#4e3422", fMetal);
    case "wooden_shield":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <radialGradient id={gWood} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#c78d56" />
              <stop offset="65%" stopColor="#85532c" />
              <stop offset="100%" stopColor="#472a13" />
            </radialGradient>
            <radialGradient id={gSteel} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#f1f5f9" />
              <stop offset="60%" stopColor="#8e98a8" />
              <stop offset="100%" stopColor="#3c434f" />
            </radialGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <circle cx="18" cy="18" r="12" fill={`url(#${gWood})`} stroke={`url(#${gSteel})`} strokeWidth="2.4" />
            <line x1="12" y1="8" x2="12" y2="28" stroke="#3f2410" strokeWidth="1" opacity="0.6" />
            <line x1="24" y1="8" x2="24" y2="28" stroke="#3f2410" strokeWidth="1" opacity="0.6" />
            <circle cx="18" cy="18" r="4" fill={`url(#${gSteel})`} stroke="#2b313b" strokeWidth="0.8" />
            <circle cx="16.8" cy="16.8" r="1.1" fill="#ffffff" opacity="0.75" />
          </g>
        </svg>
      );
    case "iron_shield":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gSteel} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#dce4f0" />
              <stop offset="50%" stopColor="#778191" />
              <stop offset="100%" stopColor="#333945" />
            </linearGradient>
            <linearGradient id={gGold} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fff0b8" />
              <stop offset="100%" stopColor="#9e7428" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <path d="M8,6 L28,6 L28,18 C28,25.5 18,31 18,31 C18,31 8,25.5 8,18 Z" fill={`url(#${gSteel})`} stroke={`url(#${gGold})`} strokeWidth="2" />
            <path d="M18,7.5 V28.5 M10,15 H26" stroke={`url(#${gGold})`} strokeWidth="1.8" />
            <circle cx="18" cy="15" r="2.7" fill={`url(#${gGold})`} stroke="#3a2a10" strokeWidth="0.7" />
          </g>
        </svg>
      );
    case "leather_helmet":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <radialGradient id={gLeather} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#b87e4f" />
              <stop offset="65%" stopColor="#734525" />
              <stop offset="100%" stopColor="#3b2110" />
            </radialGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M8,22 C8,11 12,7 18,7 C24,7 28,11 28,22 L24,26 L12,26 Z" fill={`url(#${gLeather})`} stroke="#cfa074" strokeWidth="1.2" />
            <path d="M18,7.5 V24" stroke="#3b2110" strokeWidth="1.3" />
            <path d="M11,22 H25" stroke="#d7b778" strokeWidth="1.5" strokeDasharray="2 1.5" />
          </g>
        </svg>
      );
    case "iron_helmet":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gSteel} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#e8eef7" />
              <stop offset="50%" stopColor="#858f9e" />
              <stop offset="100%" stopColor="#383f4a" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <path d="M8,22 C8,10.5 12,6.5 18,6.5 C24,6.5 28,10.5 28,22 L24,26.5 L20,26.5 L20,19 L16,19 L16,26.5 L12,26.5 Z" fill={`url(#${gSteel})`} stroke="#e4c678" strokeWidth="1.3" />
            <path d="M18,7 V18.5" stroke="#fff5d6" strokeWidth="1.4" opacity="0.65" />
          </g>
        </svg>
      );
    case "leather_tunic":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gLeather} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#b87e4f" />
              <stop offset="55%" stopColor="#754626" />
              <stop offset="100%" stopColor="#3b2110" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M10,7 L14,10.5 L22,10.5 L26,7 L30.5,13 L26.5,17.5 L26.5,29 L9.5,29 L9.5,17.5 L5.5,13 Z" fill={`url(#${gLeather})`} stroke="#cfa074" strokeWidth="1.2" />
            <line x1="18" y1="11" x2="18" y2="28" stroke="#3b2110" strokeWidth="1.4" />
            <line x1="10" y1="22" x2="26" y2="22" stroke="#d7b778" strokeWidth="1.8" />
            <rect x="16.5" y="20.6" width="3" height="2.8" rx="0.5" fill="#f0cf88" />
          </g>
        </svg>
      );
    case "chest_armor":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gSteel} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#e2e8f2" />
              <stop offset="50%" stopColor="#747e8d" />
              <stop offset="100%" stopColor="#303640" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <path d="M10,7 L14,10.5 L22,10.5 L26,7 L30.5,13 L26.5,17.5 L26.5,29 L9.5,29 L9.5,17.5 L5.5,13 Z" fill={`url(#${gSteel})`} stroke="#d7b778" strokeWidth="1.4" />
            <path d="M18,11 V28" stroke="#e8cd8e" strokeWidth="1.4" />
            <path d="M11,16 Q18,19 25,16" fill="none" stroke="#ffffff" strokeWidth="0.9" opacity="0.45" />
          </g>
        </svg>
      );
    case "guard_uniform":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gElem} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#d94848" />
              <stop offset="55%" stopColor="#942123" />
              <stop offset="100%" stopColor="#4f1011" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M10,7 L14,10.5 L22,10.5 L26,7 L30.5,13 L26.5,17.5 L26.5,29 L9.5,29 L9.5,17.5 L5.5,13 Z" fill={`url(#${gElem})`} stroke="#cbd5e1" strokeWidth="1.4" />
            <circle cx="18" cy="18" r="3.4" fill="#f0cf88" stroke="#5c4218" strokeWidth="0.8" />
          </g>
        </svg>
      );
    case "key_cell":
    case "key_armory":
    case "key_warden":
    case "key_corridor":
    case "key_exit":
    case "key_chest_footlocker":
    case "key_chest_armory":
    case "key_chest_coffer":
    case "key_chest_infirmary":
    case "treasure_key": {
      const { color, mark } = JAIL_KEY_STYLES[id];
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gGold} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="45%" stopColor={color} />
              <stop offset="100%" stopColor="#382d1b" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <circle cx="12" cy="18" r="5.5" fill="#18221d" stroke={`url(#${gGold})`} strokeWidth="2.4" />
            <line x1="17.5" y1="18" x2="30" y2="18" stroke={`url(#${gGold})`} strokeWidth="2.6" strokeLinecap="round" />
            <line x1="25" y1="18" x2="25" y2="23.5" stroke={`url(#${gGold})`} strokeWidth="2.2" strokeLinecap="round" />
            <line x1="29" y1="18" x2="29" y2="23.5" stroke={`url(#${gGold})`} strokeWidth="2.2" strokeLinecap="round" />
            <text x="12" y="20.5" fontSize="7" textAnchor="middle" fill={color} fontWeight="bold">{mark}</text>
          </g>
        </svg>
      );
    }
    case "leather_pants":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gLeather} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#b07648" />
              <stop offset="60%" stopColor="#6e4122" />
              <stop offset="100%" stopColor="#381e0d" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M10,7 L26,7 L27.5,29 L20,29 L18,17 L16,29 L8.5,29 Z" fill={`url(#${gLeather})`} stroke="#cfa074" strokeWidth="1.2" />
            <line x1="10" y1="10" x2="26" y2="10" stroke="#d7b778" strokeWidth="1.4" />
          </g>
        </svg>
      );
    case "iron_pants":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gSteel} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#e2e8f2" />
              <stop offset="50%" stopColor="#778191" />
              <stop offset="100%" stopColor="#303640" />
            </linearGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <path d="M10,7 L26,7 L27.5,29 L20,29 L18,17 L16,29 L8.5,29 Z" fill={`url(#${gSteel})`} stroke="#e4c678" strokeWidth="1.2" />
            <path d="M11,17 H16 M20,17 H25" stroke="#ffffff" strokeWidth="1" opacity="0.45" />
          </g>
        </svg>
      );
    case "leather_satchel":
    case "explorer_pack":
    case "royal_pack":
    case "infinite_bag": {
      const top = id === "royal_pack" ? "#4f92bf" : id === "explorer_pack" ? "#778f6d" : id === "infinite_bag" ? "#9d72c9" : "#b27848";
      const bot = id === "royal_pack" ? "#1e3d57" : id === "explorer_pack" ? "#3b4a35" : id === "infinite_bag" ? "#4a2a6b" : "#543118";
      const trim = id === "royal_pack" ? "#4ff0bc" : id === "infinite_bag" ? "#ffd166" : "#e4c678";
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <linearGradient id={gLeather} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={top} />
              <stop offset="100%" stopColor={bot} />
            </linearGradient>
          </defs>
          <g filter={`url(#${fGrain})`}>
            <path d="M13,10 C13,5.5 23,5.5 23,10" fill="none" stroke={trim} strokeWidth="1.8" />
            <rect x="8.5" y="10" width="19" height="20" rx="4" fill={`url(#${gLeather})`} stroke={trim} strokeWidth="1.4" />
            <path d="M9,15 C14,18 22,18 27,15" fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth="1.6" />
            <line x1="13" y1="11" x2="13" y2="28" stroke={trim} strokeWidth="1" opacity="0.55" />
            <line x1="23" y1="11" x2="23" y2="28" stroke={trim} strokeWidth="1" opacity="0.55" />
            <rect x="15.5" y="16" width="5" height="4.5" rx="1" fill={trim} stroke="#382510" strokeWidth="0.6" />
          </g>
        </svg>
      );
    }
    case "strong_healing_potion":
    case "healing_potion":
      return (
        <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
          <defs>
            {sharedFilters}
            <radialGradient id={gElem} cx="35%" cy="35%" r="70%">
              <stop offset="0%" stopColor="#ff9494" />
              <stop offset="55%" stopColor="#d92b2b" />
              <stop offset="100%" stopColor="#6e0e0e" />
            </radialGradient>
          </defs>
          <g filter={`url(#${fMetal})`}>
            <rect x="14.5" y="5" width="7" height="4" rx="1" fill="#c79e6b" stroke="#6e4d29" strokeWidth="0.8" />
            <path d="M14.5,9 H21.5 V13 L27,21 C28,25.5 24.5,30 18,30 C11.5,30 8,25.5 9,21 L14.5,13 Z" fill="rgba(255,235,235,0.18)" stroke="#ffb4b2" strokeWidth="1.2" />
            <path d="M10.5,20 C14,18.5 22,21.5 25.5,20 L26.5,22 C26.5,26 23,29 18,29 C13,29 9.5,26 9.5,22 Z" fill={`url(#${gElem})`} />
            <path d="M12.5,16.5 L11,21" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
            <circle cx="15" cy="24" r="1.4" fill="#ffd9d9" opacity="0.8" />
          </g>
        </svg>
      );
  }
}
