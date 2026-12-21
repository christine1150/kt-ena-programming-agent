"use client";

// 캘린더 '방영 가능 일시' 채널 고르기(2026-12-21 사용자 요청: 각 채널 담당이 자기 채널을 로고로 바로 골라 방영 가능 시점을 빨리 확인).
// UX·디자인 검토 결론: 동그란 로고는 ENA Drama·Play·Story가 'ENA'만 남아 구별이 안 돼서, 가로형 로고를 넣은 28px 둥근 사각 단추로.
// 한 번에 한 채널 · 누르면 바로 반영 · 켜진 단추를 다시 누르면 끔. 켜진 단추는 달력의 방영 가능 표식과 같은 ENA 블루 점선 + ◇.
// 툴바(두 줄 제한) 밖 — 캘린더 바로 위 띠에 둔다. 필터 메뉴의 라디오 목록은 보조 경로로 그대로 둔다.
import { useState } from "react";
import type { OutletDto } from "@/lib/lineup/types";
import { Icon } from "./ui";

/** 채널별 로고 파일·높이(px) — ENA 계열은 가로형(_H), 획이 두껍거나 상자가 꽉 찬 ONCE·skyUHD는 시각 무게를 맞추려 조금 낮게 */
const LOGO: Record<string, { file?: string; h: number }> = {
  ENA_DRAMA: { file: "/channel-logos/ENA_DRAMA_H.png", h: 13 },
  ENA_PLAY: { file: "/channel-logos/ENA_PLAY_H.png", h: 13 },
  ENA_STORY: { file: "/channel-logos/ENA_STORY_H.png", h: 13 },
  OLIFE: { h: 13 },
  ONCE: { h: 11 },
  SKYUHD: { h: 12 },
};

function ChannelLogo({ outlet }: { outlet: OutletDto }) {
  const [broken, setBroken] = useState(false);
  const spec = LOGO[outlet.code] ?? { h: 13 };
  const src = spec.file ?? outlet.logo;
  if (!src || broken)
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--lu-text)]">
        <span aria-hidden className="size-1.5 rounded-full" style={{ background: outlet.color ?? "var(--lu-text-2)" }} />
        {outlet.name}
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element -- 작은 정적 로고(public)
  return <img src={src} alt="" onError={() => setBroken(true)} className="hb-logo inline-block w-auto object-contain" style={{ height: spec.h }} />;
}

export default function HoldbackPicker({
  outlets, value, onChange, count, next,
}: {
  /** ENA를 뺀 KT ENA 채널(그룹 A 먼저) */
  outlets: OutletDto[];
  value: string | null;
  onChange: (code: string | null) => void;
  /** 고른 채널의 이 화면 기간 방영 가능 건수(고르지 않았으면 null) */
  count: number | null;
  /** 오늘 이후 가장 가까운 방영 가능 한 건 글자(없으면 null) */
  next: string | null;
}) {
  const groupA = outlets.filter((o) => o.group === "A");
  const rest = outlets.filter((o) => o.group !== "A");
  const btn = (o: OutletDto) => {
    const on = value === o.code;
    return (
      <button
        key={o.code}
        type="button"
        aria-pressed={on}
        aria-label={`${o.name} 방영 가능 일시${on ? " 켜짐 — 다시 누르면 끄기" : " 보기"}`}
        title={on ? `${o.name} 방영 가능 일시 — 다시 누르면 끄기` : `${o.name}에서 ENA 오리지널을 방영할 수 있는 일시 보기`}
        onClick={() => onChange(on ? null : o.code)}
        className={
          "group inline-flex h-7 shrink-0 items-center gap-1 rounded-[6px] border px-2 transition-colors focus-visible:outline-offset-2 " +
          (on
            ? "hb-on border-dashed border-[var(--lu-accent)] bg-[var(--lu-accent-weak)]"
            : "border-[var(--lu-line)] bg-white hover:border-[var(--lu-control)] hover:bg-[var(--lu-hover)]")
        }
      >
        {on && <span aria-hidden className="text-[10px] leading-none text-[var(--lu-accent)]">◇</span>}
        <ChannelLogo outlet={o} />
        {on && count !== null && <span className="lu-num rounded-[3px] bg-white px-1 text-[11px] font-semibold leading-4 text-[var(--lu-accent)]">{count}</span>}
        {on && <Icon name="x" size={10} className="text-[var(--lu-accent)]" />}
      </button>
    );
  };
  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-1 gap-y-1.5 print:hidden" role="group" aria-label="방영 가능 일시 — KT ENA 채널">
      <span className="mr-1 inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-[var(--lu-text-2)]">
        <span aria-hidden className="inline-block h-3 w-5 rounded-[2px] border border-dashed border-[var(--lu-accent)]" />
        방영 가능
      </span>
      {groupA.map(btn)}
      {rest.length > 0 && <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-[var(--lu-line)]" />}
      {rest.map(btn)}
      <span aria-live="polite" className="ml-1.5 min-w-0 text-[12px] text-[var(--lu-text-2)]">
        {value === null ? (
          "채널을 누르면 ENA 방송 뒤 그 채널에서 방영할 수 있는 일시가 달력에 ◇로 표시됩니다"
        ) : count === 0 ? (
          "이 기간엔 방영 가능 회차가 없습니다"
        ) : next ? (
          <>다음 <b className="lu-num font-semibold text-[var(--lu-text)]">{next}</b></>
        ) : null}
      </span>
    </div>
  );
}
