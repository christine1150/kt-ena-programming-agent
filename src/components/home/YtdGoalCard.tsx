"use client";

// 올해 목표 대비 누적 시청률 카드(사용자 지시 2026-11-02, 오늘만 특별 노출).
// 판정·달성률은 서버(ytdGoalBriefing)가 계산해 내려준 값을 그대로 보여주기만 한다.
import type { YtdGoalBriefing, YtdGoalRow, YtdGoalVerdict } from "@/lib/ytdGoalBriefing";

const VERDICT_STYLE: Record<YtdGoalVerdict, string> = {
  초과: "bg-emerald-50 text-emerald-700",
  달성: "bg-sky-50 text-sky-700",
  미달: "bg-rose-50 text-rose-700",
};

// 순위 글씨 색(사용자 지시 2026-11-30): 목표보다 높으면 초록, 낮으면 붉은 계열, 목표 안팎(달성)·판정 없음은 기본 회색
const RANK_TEXT_COLOR: Record<YtdGoalVerdict, string> = {
  초과: "text-emerald-700",
  달성: "text-zinc-600",
  미달: "text-rose-700",
};

function fmtRating(v: number, code: string): string {
  const s = v.toFixed(code === "SKYUHD" ? 4 : 3);
  return parseFloat(s) === 0 ? "0" : s;
}

function md(date: string): string {
  const [, m, d] = date.split("-");
  return `${parseInt(m, 10)}/${parseInt(d, 10)}`;
}

/** 순위 문구를 앞글·달성 순위("7위")·뒷글로 나눈다 — 달성 순위만 볼드·색을 입히려는 것(사용자 지시 2026-11-30) */
function rankParts(r: YtdGoalRow): { pre: string; rank: string; post: string } | null {
  if (r.peer) return { pre: `UHD 경쟁 ${r.peer.total}개 중 `, rank: `${r.peer.rank}위`, post: `(목표 ${r.peer.targetRank}위)` };
  if (r.ytdRank !== null && r.targetRankNum !== null) return { pre: "누적 ", rank: `${r.ytdRank}위`, post: `(목표 ${r.targetRankNum}위)` };
  if (r.ytdRank !== null) return { pre: "누적 ", rank: `${r.ytdRank}위`, post: "" };
  return null;
}

const BADGE = "ml-1.5 rounded px-1.5 text-[11px] font-semibold leading-5";

export default function YtdGoalCard({ briefing, themeColorByCode }: { briefing: YtdGoalBriefing; themeColorByCode: Map<string, string | null> }) {
  return (
    <section className="rounded-xl bg-white px-4 py-4 ring-1 ring-zinc-200/80 sm:px-9">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-[15px] font-bold text-zinc-900">올해 목표 대비 누적 시청률</h2>
        <p className="text-[11px] text-zinc-400">
          {md(briefing.dateFrom)}~{md(briefing.dateTo)} 누적 · 목표 ±1% 이내는 달성
        </p>
      </div>
      <ul className="mt-3 divide-y divide-zinc-100">
        {briefing.rows.map((r) => {
          const rank = rankParts(r);
          const rankVerdict = r.peer ? r.peerVerdict : r.rankVerdict;
          // 항목별 열 맞춤(2026-11-30): 채널 · 타깃 · 순위 · 시청률 네 칸을 넓은 화면에서 고정 폭 격자로 정렬(좁은 화면은 줄바꿈)
          return (
            <li key={r.code} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 text-[12.5px] sm:grid sm:grid-cols-[6rem_5.5rem_19rem_minmax(0,1fr)] sm:gap-x-3">
              <span className="w-24 shrink-0 font-bold sm:w-auto" style={{ color: themeColorByCode.get(r.code) ?? "#3f3f46" }}>
                {r.name}
              </span>
              <span className="text-[11px] text-zinc-400">{r.targetLabel}</span>
              <span className="text-[12px] text-zinc-500">
                {rank && (
                  <>
                    {rank.pre}
                    <b className={`text-[13px] font-bold ${rankVerdict ? RANK_TEXT_COLOR[rankVerdict] : "text-zinc-700"}`}>{rank.rank}</b>
                    {rank.post}
                    {rankVerdict && <span className={`${BADGE} ${VERDICT_STYLE[rankVerdict]}`}>{rankVerdict}</span>}
                  </>
                )}
              </span>
              <span className="tabular-nums text-zinc-800">
                누적 {fmtRating(r.ytdRating, r.code)} / 목표 {fmtRating(r.targetRating, r.code)}
                <span className="ml-1 text-zinc-500">({r.achievementPct.toFixed(1)}%)</span>
                <span className={`${BADGE} ${VERDICT_STYLE[r.verdict]}`}>{r.verdict}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
