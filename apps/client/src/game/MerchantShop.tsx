import { useState } from "react";
import { DEFAULT_APPEARANCE, ITEM_DEFINITIONS, SHOP_STOCK_LIMIT, WORLD_SHOP_BY_ID, isClothes, type Appearance, type InventorySnapshot, type ItemId } from "@clash/shared";
import CharacterPreview from "./CharacterPreview";
import { ItemArtwork } from "./InventoryPanel";
import { playSfx } from "./sfx";

export function MerchantShop({ shopId, stock, inventory, pending, order, gift, appearance = DEFAULT_APPEARANCE, reducedMotion, wear }: {
  shopId: string;
  stock: Record<string, number>;
  inventory: InventorySnapshot;
  pending: boolean;
  order: (item: ItemId, buy: boolean) => void;
  gift?: { item: ItemId; claim: () => void };
  appearance?: Appearance;
  reducedMotion?: boolean;
  /** put on clothes already bought, by their place in the bag; null goes back to the village clothes */
  wear?: (stackId: string | null) => void;
}) {
  const shop = WORLD_SHOP_BY_ID.get(shopId)!;
  const tailor = isClothes(shop.offers[0]?.item);
  const [trying, setTrying] = useState<ItemId | null>(null);
  const balance = inventory.shadow ?? 0;
  const equipped = new Set(Object.values(inventory.equipment));
  const worn = inventory.publicEquipment.outfit, shown = trying ?? worn;
  const offers = <ul className="merchant-goods">
    {shop.offers.map(({ item, buy, sell }) => {
      const available = stock[item] ?? 0;
      const loose = inventory.items.filter((stack) => stack.definitionId === item && stack.upgradeLevel === 1 && !equipped.has(stack.id));
      const owned = loose.reduce((sum, stack) => sum + stack.quantity, 0);
      const { name, description } = ITEM_DEFINITIONS[item];
      return <li key={item} className={`merchant-offer ${tailor && shown === item ? "shown" : ""}`}>
        {tailor
          ? <button type="button" className="merchant-art" aria-pressed={shown === item} aria-label={`Try on ${name}`} onClick={() => setTrying(item)}><ItemArtwork id={item} /></button>
          : <span className="merchant-art"><ItemArtwork id={item} /></span>}
        <div className="merchant-item"><strong>{name}</strong>{tailor && <small>{description}</small>}<small>{available ? `${available} in stock` : "Sold out"} · {worn === item ? "wearing it" : `${owned} to sell`}</small></div>
        {tailor && wear && loose[0]
          ? <button className="button button-primary" type="button" disabled={pending} onClick={() => { setTrying(null); wear(loose[0]!.id); }} aria-label={`Wear ${name}`}>Wear</button>
          : <button className="button button-primary" type="button" disabled={pending || available < 1 || balance < buy} onClick={() => { playSfx("shop_buy"); order(item, true); }} aria-label={`Buy ${name} for ${buy} Shadow`}>Buy {buy}</button>}
        <button className="button button-quiet" type="button" disabled={pending || owned < 1 || available >= SHOP_STOCK_LIMIT} onClick={() => { playSfx("shop_buy"); order(item, false); }} aria-label={`Sell ${name} for ${sell} Shadow`}>Sell {sell}</button>
      </li>;
    })}
  </ul>;
  return <section aria-label="Shop goods" className={`merchant-shop ${tailor ? "tailor" : ""}`}>
    <div className="merchant-balance"><span>Wallet</span><strong>{balance} Shadow</strong></div>
    {gift && <button className="button button-primary" type="button" disabled={pending || (stock[gift.item] ?? 0) < 1} onClick={gift.claim}>
      {(stock[gift.item] ?? 0) < 1 ? "Crew gift sold out" : `Claim free ${ITEM_DEFINITIONS[gift.item].name}`}
    </button>}
    {tailor ? <div className="tailor-room">
      <figure className="tailor-mirror">
        <CharacterPreview appearance={appearance} equipment={{ ...inventory.publicEquipment, outfit: shown }} reducedMotion={reducedMotion} framed />
        <figcaption role="status">{shown ? `${worn === shown ? "Wearing" : "Trying on"} ${ITEM_DEFINITIONS[shown].name}` : "What you have on now"}</figcaption>
        {worn && wear && <button className="button button-quiet" type="button" disabled={pending} onClick={() => { setTrying(null); wear(null); }}>Take off</button>}
      </figure>
      {offers}
    </div> : offers}
  </section>;
}
