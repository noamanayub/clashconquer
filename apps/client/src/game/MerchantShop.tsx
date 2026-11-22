import { ITEM_DEFINITIONS, SHOP_STOCK_LIMIT, WORLD_SHOP_BY_ID, type InventorySnapshot, type ItemId } from "@clash/shared";
import { ItemArtwork } from "./InventoryPanel";

export function MerchantShop({ shopId, stock, inventory, pending, order, gift }: {
  shopId: string;
  stock: Record<string, number>;
  inventory: InventorySnapshot;
  pending: boolean;
  order: (item: ItemId, buy: boolean) => void;
  gift?: { item: ItemId; claim: () => void };
}) {
  const shop = WORLD_SHOP_BY_ID.get(shopId)!;
  const balance = inventory.shadow ?? 0;
  const equipped = new Set(Object.values(inventory.equipment));
  return <section aria-label="Shop goods" className="merchant-shop">
    <div className="merchant-balance"><span>Wallet</span><strong>{balance} Shadow</strong></div>
    {gift && <button className="button button-primary" type="button" disabled={pending || (stock[gift.item] ?? 0) < 1} onClick={gift.claim}>
      {(stock[gift.item] ?? 0) < 1 ? "Crew gift sold out" : `Claim free ${ITEM_DEFINITIONS[gift.item].name}`}
    </button>}
    <ul className="merchant-goods">
      {shop.offers.map(({ item, buy, sell }) => {
        const available = stock[item] ?? 0;
        const owned = inventory.items.filter((stack) => stack.definitionId === item && stack.upgradeLevel === 1 && !equipped.has(stack.id)).reduce((sum, stack) => sum + stack.quantity, 0);
        const name = ITEM_DEFINITIONS[item].name;
        return <li key={item} className="merchant-offer">
          <span className="merchant-art"><ItemArtwork id={item} /></span>
          <div className="merchant-item"><strong>{name}</strong><small>{available ? `${available} in stock` : "Sold out"} · {owned} to sell</small></div>
          <button className="button button-primary" type="button" disabled={pending || available < 1 || balance < buy} onClick={() => order(item, true)} aria-label={`Buy ${name} for ${buy} Shadow`}>Buy {buy}</button>
          <button className="button button-quiet" type="button" disabled={pending || owned < 1 || available >= SHOP_STOCK_LIMIT} onClick={() => order(item, false)} aria-label={`Sell ${name} for ${sell} Shadow`}>Sell {sell}</button>
        </li>;
      })}
    </ul>
  </section>;
}
