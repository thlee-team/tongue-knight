import { Backpack } from 'lucide-react'
import type { Item } from '@/core/types'
import { itemDescription } from '@/core/itemCatalog'
import { ITEM_CATEGORY_ICONS } from './gameAssets'
import { itemCategoryOf, itemUsageLabel } from './itemVisual'

// 슬롯 내부 공통 구성 — 아이콘 존(고정 64px 기준, 좁은 창에서만 균등 축소)과 텍스트 존
// (고정 예약: 이름 2행 + 보조 줄은 없어도 자리를 지킨다)의 2행 구조. 두 존 모두 높이가
// 내용과 무관하게 일정해 모든 슬롯의 아이콘이 같은 높이에 정렬되고, 긴 이름은 슬롯
// 폭(w-full) 안에서 2행까지 줄바꿈 후 말줄임된다 — 폭 제약 없는 truncate가 콘텐츠
// 폭만큼 늘어나 슬롯을 벗어나던 문제의 수정.
// 보조 줄 = 사용 효과(HP +N · 말빨 +N) · 스택 수량(×N — 골드·물약 중첩, RULES 7절 gold 트랙)
function SlotContent({ item }: { item: Item }) {
  const sub = [
    itemUsageLabel(item),
    (item.count ?? 1) > 1 ? `×${item.count}` : null,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <>
      <span className="flex min-h-0 w-full flex-[0_1_4rem] items-center justify-center">
        <img
          src={ITEM_CATEGORY_ICONS[itemCategoryOf(item)]}
          alt=""
          width={64}
          height={64}
          draggable={false}
          className="h-auto max-h-full w-auto max-w-16 [image-rendering:pixelated]"
        />
      </span>
      <span className="flex w-full shrink-0 flex-col items-center gap-0.5 pb-1.5">
        <span className="font-pixel line-clamp-2 h-[2.5em] w-full px-1 text-center text-[11px] leading-tight text-[--ink-pale]">
          {item.name}
        </span>
        <span className="font-pixel text-[10px] leading-none text-[oklch(0.75_0.13_130)]">
          {sub || ' '}
        </span>
      </span>
    </>
  )
}

interface InventoryPanelProps {
  inventory: (Item | null)[]
  /** 사용 아이템 슬롯 클릭 → 즉시 사용 (RULES.md 7절 — 효과는 core가 기계 적용) */
  onUse: (slot: number) => void
  /** 획득 연출 재생 중인 아이템 이름 목록 (item-gain FX — 일치 슬롯에 글로우, UI 폴리싱 ⑦).
      표기는 로그 그대로라 스택은 '골드 ×10' — 이름 비교 전에 ×N 꼬리를 벗긴다 */
  gainNames?: string[] | null
}

// 좌측 하단 상시 인벤토리 — 모달에서 승격 (UI 폴리싱 결정: 회복 물약을 창 열지 않고
// 즉시 쓰기 위한 배치. 지도 열 하단, 기존 상태창 자리보다 크게). 6칸 고정, 3×2 큰 슬롯
export default function InventoryPanel({ inventory, onUse, gainNames = null }: InventoryPanelProps) {
  const itemCount = inventory.filter((item) => item !== null).length
  const gaining = new Set((gainNames ?? []).map((name) => name.replace(/ ×\d+$/, '')))
  // 슬롯 이름은 2줄에서 잘리므로 툴팁에 이름을 남긴다. 설명은 카탈로그 문구이거나
  // GM이 쓴 창작 아이템 설명이다 (RULES.md 7절, decisions/0025)
  const tooltip = (item: Item) => {
    const desc = itemDescription(item)
    return desc ? `${item.name} — ${desc}` : item.name
  }
  const slotClass = (item: Item, base: string) =>
    gaining.has(item.name) ? `${base} fx-slot-gain` : base

  return (
    <section className="panel-game inventory-panel" aria-label="인벤토리">
      <h2 className="panel-game-title">
        <Backpack size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        인벤토리 {itemCount}/{inventory.length}
      </h2>
      <div className="grid min-h-0 flex-1 grid-cols-3 grid-rows-2 gap-2">
        {inventory.map((item, i) =>
          item?.type === 'usable' ? (
            // usable만 사용 가능 — 클릭 = 사용 (그 외 아이템은 표시 전용)
            <button
              key={item.id}
              type="button"
              className={slotClass(item, 'inv-slot !aspect-auto cursor-pointer hover:shadow-[inset_0_0_0_2px_var(--lantern)]')}
              title={`${tooltip(item)} — 클릭해서 사용 (${itemUsageLabel(item)})`}
              onClick={() => onUse(i)}
            >
              <SlotContent item={item} />
            </button>
          ) : (
            <div
              key={item ? item.id : `empty-${i}`}
              className={item ? slotClass(item, 'inv-slot !aspect-auto') : 'inv-slot inv-slot--empty !aspect-auto'}
              title={item ? tooltip(item) : undefined}
            >
              {item && <SlotContent item={item} />}
            </div>
          ),
        )}
      </div>
      <p className="font-pixel mt-2 shrink-0 text-[11px] text-[--ink-dim]">
        쓸 수 있는 아이템은 클릭해서 바로 사용
      </p>
    </section>
  )
}
