"use client";
// 주요 콘텐츠 리뷰의 "편성 전략 점검" 상자(사용자 지시 2026-12-23).
// 기본 화면은 핵심 결론 → 변경 전후 비교표 → 실제 운영 결과 → 경쟁작 편성 이후 성과 → 종합 평가·한계만 보이고,
// 회차별 시각·중복, 주차·요일·구간별 비교, 담당자 사전 전략 원문은 "상세 분석 보기" 안에 둔다. 계산은 서버(strategyAirtimeReport.ts)가 끝낸 값을 그대로 쓴다.
import type { ReactNode } from "react";
import { clockText } from "@/lib/review/airtimeCompare";
import type { StrategyDetail, StrategyTable } from "@/lib/review/strategyAirtimeReport";
import type { StrategyReviewOutput } from "@/lib/review/strategyReviewPlans";

interface Props {
  review: StrategyReviewOutput;
  accent: string;
  upColor: string;
  downColor: string;
  /** 문장 안 ▲▼ 수치 강조(대시보드 공용) */
  rich: (text: string) => ReactNode;
}

const TH = "border-b border-zinc-200 px-2 py-1.5 text-[11.5px] font-medium text-zinc-500 break-keep align-bottom";
const TD = "border-b border-zinc-100 px-2 py-1.5 text-[12.5px] tabular-nums text-zinc-700";

function DataTable({ table, upColor, downColor, fit }: { table: StrategyTable; upColor: string; downColor: string; /** 좁은 화면에서도 옆으로 밀지 않고 한눈에(첫 열·마지막 열만 줄바꿈) */ fit?: boolean }) {
  const cell = (v: string) => (v.startsWith("▲") ? { color: upColor, fontWeight: 600 } : v.startsWith("▼") ? { color: downColor, fontWeight: 600 } : undefined);
  const narrow = (i: number) => (!fit ? "" : i === 0 || i === table.columns.length - 1 ? "max-sm:whitespace-normal max-sm:break-keep max-sm:px-1" : "max-sm:px-1");
  const align = (i: number) => (i === 0 ? "text-left" : "text-right");
  return (
    <div className="mt-1.5">
      {/* dense-grid: 전역 "표를 화면 폭에 눌러 맞춤" 규칙에서 제외 — 시각(21:54:55)이 줄바꿈되지 않게 하고, 좁은 화면에서는 옆으로 민다 */}
      <div className="dense-grid overflow-x-auto" tabIndex={0} role="region" aria-label={`${table.title} 표`}>
        <table className="w-full border-collapse bg-white">
          <caption className="sr-only">{table.title}</caption>
          <thead>
            <tr>
              {table.columns.map((c, i) => (
                <th key={i} scope="col" className={`${TH} ${align(i)} ${narrow(i)}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((v, i) =>
                  i === 0 ? (
                    <th key={i} scope="row" className={`${TD} text-left font-medium text-zinc-800 whitespace-nowrap ${narrow(i)}`}>
                      {v}
                    </th>
                  ) : (
                    <td key={i} className={`${TD} ${align(i)} whitespace-nowrap ${narrow(i)}`} style={cell(v)}>
                      {v}
                    </td>
                  )
                )}
              </tr>
            ))}
            {table.foot && (
              <tr className="bg-zinc-50">
                {table.foot.map((v, i) => (
                  <td key={i} className={`${TD} ${align(i)} whitespace-nowrap font-semibold text-zinc-900`}>
                    {v}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {(table.notes ?? []).map((n, i) => (
        <p key={i} className="mt-1 text-[11px] leading-snug text-zinc-500">
          ※ {n}
        </p>
      ))}
    </div>
  );
}

/** 회차별 실제 방송 구간 막대 — 두 프로그램의 시작·종료가 한눈에 보이게(정확한 시각은 아래 표) */
function Timeline({ t, accent }: { t: NonNullable<StrategyDetail["timeline"]>; accent: string }) {
  const all = t.rows.flatMap((r) => [r.ours, ...r.rival]);
  if (all.length === 0) return null;
  const from = Math.floor(Math.min(...all.map((a) => a[0])) / 900) * 900;
  const to = Math.ceil(Math.max(...all.map((a) => a[1])) / 900) * 900;
  const x = (s: number) => ((s - from) / (to - from)) * 100;
  const hours: number[] = [];
  for (let h = Math.ceil(from / 1800) * 1800; h <= to; h += 1800) hours.push(h);
  const bar = (span: [number, number], color: string, key: number) => (
    <span key={key} className="absolute inset-y-0 rounded-sm" style={{ left: `${x(span[0])}%`, width: `${x(span[1]) - x(span[0])}%`, backgroundColor: color }} title={`${clockText(span[0])}~${clockText(span[1])}`} />
  );
  return (
    <div className="mt-2" aria-hidden>
      <p className="flex flex-wrap gap-x-3 text-[11px] text-zinc-600">
        <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-sm" style={{ backgroundColor: accent }} />{t.ourLabel}</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-sm bg-zinc-500" />{t.rivalLabel}</span>
      </p>
      <div className="mt-1.5 space-y-1.5">
        {t.rows.map((r) => (
          <div key={r.label} className="flex items-center gap-2">
            <span className="w-[68px] shrink-0 text-[11.5px] tabular-nums text-zinc-600">{r.label}</span>
            <span className="relative block h-[18px] min-w-0 flex-1">
              {hours.map((h) => (
                <span key={h} className="absolute inset-y-0 w-px bg-zinc-200" style={{ left: `${x(h)}%` }} />
              ))}
              <span className="absolute inset-x-0 top-0 block h-2">{bar(r.ours, accent, 0)}</span>
              <span className="absolute inset-x-0 bottom-0 block h-2">{r.rival.map((s, i) => bar(s, "#71717a", i))}</span>
            </span>
          </div>
        ))}
        <div className="flex gap-2">
          <span className="w-[68px] shrink-0" />
          <span className="relative block h-4 min-w-0 flex-1">
            {hours.map((h) => (
              <span key={h} className="absolute -translate-x-1/2 text-[10.5px] tabular-nums text-zinc-500" style={{ left: `${x(h)}%` }}>
                {clockText(h).slice(0, 5)}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-3.5">
      <h5 className="text-[12px] font-semibold text-zinc-800">{title}</h5>
      {children}
    </section>
  );
}

export function StrategyReviewBox({ review, accent, upColor, downColor, rich }: Props) {
  const rp = review.report ?? null;
  const lines = (items: string[]) => (
    <ul className="mt-1 space-y-1">
      {items.map((f, i) => (
        <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-zinc-700">
          <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-zinc-400" />
          <span>{rich(f)}</span>
        </li>
      ))}
    </ul>
  );
  const upcoming = review.upcoming.length > 0 ? <p className="mt-2.5 text-[11.5px] font-medium text-zinc-600">다음 점검: {review.upcoming.join(" · ")}</p> : null;

  return (
    <div className="mt-5 rounded-lg border border-zinc-200 bg-zinc-50/60 px-4 py-3.5">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[11px] font-semibold" style={{ color: accent }}>편성 전략 점검</span>
        <span className="text-[13px] font-semibold text-zinc-900">{rp ? rp.tags.join(" | ") : review.phaseTitle}</span>
      </p>

      {!rp && (
        <>
          <p className="mt-1 text-[12px] leading-snug text-zinc-500">{review.focus}</p>
          <div className="mt-2">
            {lines(review.findings)}
          </div>
          {review.context.length > 0 && (
            <div className="mt-3 space-y-1 border-t border-zinc-200/70 pt-2.5 text-[11.5px] leading-snug text-zinc-500">
              {review.context.map((c, i) => (
                <p key={i}>{c}</p>
              ))}
            </div>
          )}
          {upcoming}
        </>
      )}

      {rp && (
        <>
          <div className="mt-2 space-y-1 text-[14px] font-semibold leading-relaxed text-zinc-900">
            {rp.conclusion.map((c, i) => (
              <p key={i}>{c}</p>
            ))}
          </div>
          <Section title={rp.beforeAfter.title}>
            <DataTable fit table={rp.beforeAfter} upColor={upColor} downColor={downColor} />
          </Section>
          <Section title="편성 실행 결과">
            {lines(rp.operation)}
          </Section>
          <Section title="경쟁작 편성 이후 성과">
            {lines(rp.competition)}
          </Section>
          <Section title="종합 평가">
            {lines(rp.overall)}
            <div className="mt-1.5 space-y-0.5 text-[12px] leading-snug text-zinc-500">
              {rp.limits.map((l, i) => (
                <p key={i}>※ {l}</p>
              ))}
            </div>
          </Section>
          <details className="group mt-3.5 border-t border-zinc-200/70 pt-2.5">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full border border-zinc-300 bg-white px-3 py-1 text-[12px] font-medium text-zinc-700 [&::-webkit-details-marker]:hidden">
              상세 분석 <span className="group-open:hidden">보기</span>
              <span className="hidden group-open:inline">접기</span>
              <span className="text-[10px] transition-transform group-open:rotate-180" aria-hidden>▾</span>
            </summary>
            {rp.details.map((d) => (
              <Section key={d.title} title={d.title}>
                {d.lines && lines(d.lines)}
                {d.timeline && <Timeline t={d.timeline} accent={accent} />}
                {d.table && <DataTable table={d.table} upColor={upColor} downColor={downColor} />}
              </Section>
            ))}
            {review.findings.length > 0 && (
              <Section title="기간별 참고 지표">
                {lines(review.findings)}
              </Section>
            )}
            {review.context.length > 0 && (
              <Section title="담당자 사전 전략(원문)">
                <div className="mt-1 space-y-1 text-[12px] leading-relaxed text-zinc-600">
                  {review.context.map((c, i) => (
                    <p key={i}>{c}</p>
                  ))}
                </div>
              </Section>
            )}
          </details>
          {upcoming}
        </>
      )}
    </div>
  );
}
