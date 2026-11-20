import { isCastleGuardian, JAIL_BOXES, JAIL_CHESTS, JAIL_DOORS, JAIL_ESCAPE, JAIL_KEY_STYLES, JAIL_TUNNEL_ROUTE, ITEM_DEFINITIONS, type CivicSnapshot, type InventorySnapshot } from "@clash/shared";

export default function PrisonMap({ civic, player, inventory, expanded, onToggle }: {
  civic: CivicSnapshot; player: { x: number; z: number; yaw: number }; inventory: InventorySnapshot;
  expanded: boolean; onToggle: () => void;
}) {
  const has = (id: string) => inventory.items.some((item) => item.definitionId === id && item.quantity > 0);
  return <div className={expanded ? "prison-map-overlay" : "prison-map-anchor"}>
    <aside className={`prison-map hud-panel${expanded ? " expanded" : ""}`} aria-label={expanded ? "Greykeep Prison Map" : "Greykeep Prison Minimap"}>
      <header><div><strong>GREYKEEP</strong><small>{civic.inPrisonChamber ? "Chamber fighting ring" : "Find the North Exit Gate"}</small></div><button type="button" onClick={onToggle} aria-label={expanded ? "Close prison map" : "Enlarge prison map"}>{expanded ? "Close · M" : "Expand · M"}</button></header>
      <svg viewBox={civic.inPrisonChamber ? "-30 -296 60 76" : "-88 -176 176 272"} role="img" aria-label="Prison layout with the exit gate, escape tunnel, treasure and your position">
        <rect x="-88" y="-296" width="176" height="392" fill="#26322f" />
        {JAIL_BOXES.filter((b) => b.position[1] - b.size[1] / 2 < 2 && b.position[1] + b.size[1] / 2 > 0.5).map((b, i) => <rect key={i} x={b.position[0] - b.size[0] / 2} y={b.position[2] - b.size[2] / 2} width={b.size[0]} height={b.size[2]} fill={b.kind === "bar" ? "#8a999a" : b.kind === "wood" ? "#9c7950" : "#66746a"} />)}
        {JAIL_DOORS.map((door) => {
          const open = civic.unlockedJailDoors?.includes(door.id), key = JAIL_KEY_STYLES[door.keyId as keyof typeof JAIL_KEY_STYLES];
          const exit = door.id === "door-exit";
          return <g key={door.id}><title>{door.label}: {open ? "unlocked" : `${key.mark} key ${has(door.keyId) ? "in your bag" : "needed"}`}</title>
            <rect x={door.x - Math.max(3, door.w) / 2} y={door.z - Math.max(3, door.d) / 2} width={Math.max(3, door.w)} height={Math.max(3, door.d)} fill={open ? "#72d798" : key.color} stroke={exit ? "#fff1a6" : "#15221b"} strokeWidth={exit ? 1.4 : 0.5} />
            <circle cx={door.x} cy={door.z} r={exit ? 4 : 3} fill="#1c2723" stroke={key.color} strokeWidth="0.7" />
            <text x={door.x} y={door.z + 1.4} fontSize="4" textAnchor="middle" fill={key.color} fontWeight="bold">{key.mark}</text>
            {(expanded || exit) && <text x={door.x} y={door.z - 6} fontSize={exit ? 4.8 : 3.6} textAnchor="middle" fill={exit ? "#ffe79c" : "#f0e8d5"} stroke="#1a251f" strokeWidth="1" paintOrder="stroke">{exit ? "EXIT GATE · E KEY" : door.label}</text>}
          </g>;
        })}
        <path d={`M0 -61 ${JAIL_TUNNEL_ROUTE.slice(1, -1).map(([x, z]) => `L${x} ${z}`).join(" ")} L${JAIL_ESCAPE.x} ${JAIL_ESCAPE.z + 3}`} fill="none" stroke="#86e8ac" strokeWidth="1.1" strokeDasharray="2 1.5" />
        <path d={`M-2 ${JAIL_ESCAPE.z + 5} L0 ${JAIL_ESCAPE.z} L2 ${JAIL_ESCAPE.z + 5}`} fill="none" stroke="#86e8ac" strokeWidth="1.2" />
        <text x="0" y={JAIL_ESCAPE.z - 4} fontSize="4.4" fill="#a7f0bb" textAnchor="middle" fontWeight="bold">ESCAPE TUNNEL</text>
        {JAIL_CHESTS.filter((c) => !civic.lootedJailChests?.includes(c.id)).map((c) => <g key={c.id}><title>{c.label}: {c.keyId ? `${JAIL_KEY_STYLES[c.keyId as keyof typeof JAIL_KEY_STYLES].mark} key (${ITEM_DEFINITIONS[c.keyId].name}) ${has(c.keyId) ? "in your bag" : "needed"}` : "unlocked supply cache"}</title><rect x={c.x - 1.8} y={c.z - 1.8} width="3.6" height="3.6" fill={c.keyId ? JAIL_KEY_STYLES[c.keyId as keyof typeof JAIL_KEY_STYLES].color : "#dab67c"} stroke="#17241d" strokeWidth="0.4" />{expanded && c.keyId && <text x={c.x} y={c.z + 1.2} fontSize="3" fill="#15221c" textAnchor="middle">{JAIL_KEY_STYLES[c.keyId as keyof typeof JAIL_KEY_STYLES].mark}</text>}</g>)}
        {expanded && <g fontSize="4.2" fill="#d1d5bc" textAnchor="middle"><text x="0" y="67">CELL BLOCK A</text><text x="0" y="33">PRISON YARD</text><text x="-62" y="2">ARMORY</text><text x="62" y="2">ARCHIVE</text><text x="0" y="-86">OUTER TUNNEL</text></g>}
        {civic.npcs.filter((n) => n.health > 0).map((npc) => <circle key={npc.id} cx={npc.x} cy={npc.z} r="1.8" fill={npc.job === "jail_guard" ? (isCastleGuardian(npc.id) || civic.stars > 0 ? "#f78574" : "#ffd60a") : "#91d3b0"} />)}
        <circle cx={player.x} cy={player.z} r="4" fill="none" stroke="#fff4d3" strokeWidth="0.6" />
        <g transform={`translate(${player.x},${player.z}) rotate(${(-player.yaw * 180) / Math.PI})`}><path d="M0 3 L-2.5 -2 L0 -0.8 L2.5 -2 Z" fill="#fff2c0" stroke="#15231c" strokeWidth="0.5" /></g>
      </svg>
      {expanded && <section className="prison-map-legend" aria-label="Prison key legend"><h3>Match each key to its letter</h3>{Object.entries(JAIL_KEY_STYLES).map(([id, key]) => <div key={id}><b style={{ color: key.color }}>{key.mark}</b><span>{ITEM_DEFINITIONS[id as keyof typeof JAIL_KEY_STYLES].name}<small>{key.opens}</small></span><em>{has(id) ? "In bag" : "Missing"}</em></div>)}<p>Door keys are reusable. Each locked treasure consumes one T key. Open supply caches need no key.</p><p>Unlock the gold <strong>E</strong> gate to the north, then follow the green escape tunnel.</p></section>}
      {!expanded && <footer>Gold E = exit · green arrow = freedom</footer>}
    </aside>
  </div>;
}
