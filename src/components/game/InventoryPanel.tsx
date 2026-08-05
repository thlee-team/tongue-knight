import { Backpack } from 'lucide-react'
import type { Item } from '@/core/types'
import { itemDescription } from '@/core/itemCatalog'
import { ITEM_CATEGORY_ICONS } from './gameAssets'
import { itemCategoryOf } from './itemVisual'

/** 카테고리 대표 아이콘 (64×64 원본 → 32 표시) — 매칭 근거는 itemVisual.ts */
function ItemIcon({ item }: { item: Item }) {
  return (
    <img
      src={ITEM_CATEGORY_ICONS[itemCategoryOf(item)]}
      alt=""
      width={32}
      height={32}
      draggable={false}
      className="[image-rendering:pixelated]"
    />
  )
}

interface InventoryPanelProps {
  inventory: (Item | null)[]
  /** 회복 아이템 슬롯 클릭 → 즉시 사용 (RULES.md 7절 — 회복량은 core가 기계 적용) */
  onUse: (slot: number) => void
}

// 좌측 하단 상시 인벤토리 — 모달에서 승격 (UI 폴리싱 결정: 회복 물약을 창 열지 않고
// 즉시 쓰기 위한 배치. 지도 열 하단, 기존 상태창 자리보다 크게). 6칸 고정, 3×2 큰 슬롯
export default function InventoryPanel({ inventory, onUse }: InventoryPanelProps) {
  const itemCount = inventory.filter((item) => item !== null).length

  return (
    <section className="panel-game inventory-panel" aria-label="인벤토리">
      <h2 className="panel-game-title">
        <Backpack size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        인벤토리 {itemCount}/{inventory.length}
      </h2>
      <div className="grid min-h-0 flex-1 grid-cols-3 grid-rows-2 gap-2">
        {inventory.map((item, i) =>
          item?.type === 'potion' ? (
            // 회복 아이템만 사용 가능 — 클릭 = 사용 (그 외 아이템은 표시 전용)
            <button
              key={item.id}
              type="button"
              className="inv-slot !aspect-auto cursor-pointer hover:shadow-[inset_0_0_0_2px_var(--lantern)]"
              title={`${itemDescription(item) ?? item.name} — 클릭해서 사용 (HP +${item.effect})`}
              onClick={() => onUse(i)}
            >
              <ItemIcon item={item} />
              <span className="font-pixel px-1 text-center text-[11px] leading-tight text-[--ink-pale]">
                {item.name}
              </span>
              <span className="font-pixel text-[10px] text-[oklch(0.75_0.13_130)]">HP +{item.effect}</span>
            </button>
          ) : (
            <div
              key={item ? item.id : `empty-${i}`}
              className={item ? 'inv-slot !aspect-auto' : 'inv-slot inv-slot--empty !aspect-auto'}
              title={item ? itemDescription(item) : undefined}
            >
              {item && (
                <>
                  <ItemIcon item={item} />
                  <span className="font-pixel px-1 text-center text-[11px] leading-tight text-[--ink-pale]">
                    {item.name}
                  </span>
                </>
              )}
            </div>
          ),
        )}
      </div>
      <p className="font-pixel mt-2 shrink-0 text-[11px] text-[--ink-dim]">
        회복 아이템은 클릭해서 바로 사용
      </p>
    </section>
  )
}
