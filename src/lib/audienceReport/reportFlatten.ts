// N절 Phase 2a(2026-09-01) — Audience Intelligence Report를 문서로 내보내기 위한 공용 중간표현.
//
// 구 시스템(/api/report/channel/docx, /pptx)은 docx·pptx 라우트가 각각 리포트 내용을 처음부터
// 하드코딩했다. 그래서 "미리보기/Word/PPT 세 포맷이 서로 다른 숫자를 보여주는 사고"를 막으려고
// 두 라우트가 같은 JSON을 부르는 규칙을 주석으로만 강제하고 있었는데, 정작 **어떤 섹션을 어떤
// 문장으로 쓸지는 여전히 두 벌**이라 한쪽만 고치면 조용히 갈라졌다(실제로 구 시스템에는 Word엔
// 있고 PPT엔 없는 섹션이 존재).
//
// 신 시스템은 그 구조적 위험 자체를 없앤다: 리포트 문서(AudienceReportDocument) → 이 파일의
// FlatReport(제목/섹션/블록) → docx 렌더러 / pptx 렌더러. 내용 결정은 여기 한 곳에서만 하고,
// 렌더러는 "블록을 그리는 법"만 안다. 새 포맷(PDF 등)을 추가해도 내용은 다시 안 짠다.
//
// 차트는 문서에 이미지로 넣는 파이프라인이 이 프로젝트에 없다(구 시스템도 동일한 한계였다) —
// 차트 대신 같은 값을 표로 내보낸다. 값을 잃지 않으면서 문서에서 바로 읽을 수 있는 형태다.
import type { AudienceReportDocument, Maybe, KpiCard, RecommendationSection, ModeCSection } from "./reportModel";
import { formatRating, formatPercent } from "./format";
import { toGaejosik } from "./gaejosik";

/**
 * 표·KPI·차트가 무엇의 값인지(단계 14) — 단위·기간·타깃·출처를 블록에 붙여 웹·Word·PPT·PDF가 같은 캡션을 낸다.
 * 값은 템플릿 단계(reportSnapshot/template.ts)가 섹션 종류와 스냅샷에서 채우므로 flatten은 건드리지 않는다.
 */
export interface BlockMeta {
  unit?: string;
  period?: string;
  target?: string;
  source?: string;
  /** 잠정값·수신 미완료 등 이 블록의 값을 읽을 때 알아야 할 표시(본문 해당 위치에 그대로 나온다) */
  flags?: string[];
}

export type DocBlock =
  | { kind: "text"; text: string }
  | { kind: "kpi"; items: { label: string; value: string; delta: string | null; dir: "up" | "down" | "flat" }[]; meta?: BlockMeta }
  | { kind: "table"; headers: string[]; rows: string[][]; meta?: BlockMeta }
  | { kind: "bullets"; items: string[] }
  /** 값이 원래 없는 경우의 사유 — 화면의 Maybe<T> 빈 상태를 문서에서도 똑같이 정직하게 남긴다. */
  | { kind: "note"; text: string }
  /** 가로 막대 차트 한 계열. 값이 null이면 막대를 그리지 않고 "—"로 표시한다(0으로 그리지 않음). */
  | {
      kind: "chart";
      title: string;
      categories: string[];
      values: (number | null)[];
      decimals: number;
      meta?: BlockMeta;
      /** PPT 전용 표현(2026-11-29) — 없으면 기존처럼 세로 막대 한 색. Word는 이 값들을 쓰지 않는다. */
      shape?: "column" | "bar" | "line";
      /** 막대별 색 구분: up=상승(파랑) · down=하락(빨강) · accent=채널색 · muted=회색. 길이는 categories와 같다. */
      tones?: ChartTone[];
      /** 기준선(채널 평균 등) — 차트 아래 캡션에 "기준: 라벨 값"으로 적는다. */
      reference?: { label: string; value: number };
    };

export type ChartTone = "up" | "down" | "accent" | "muted";

/**
 * 섹션의 안정적인 종류 — 제목은 번호가 다시 매겨지고 문구가 바뀔 수 있어 템플릿(일간/주간/월간)이
 * 구분에 쓸 수 없다. 새 섹션을 만들면 여기에 키를 더해야 컴파일된다(분류 누락 방지).
 */
export type SectionKey =
  // 채널 보고서 공통
  | "ai_summary" | "rec_summary" | "rec_full" | "quality" | "kpi"
  // 채널 · 하루
  | "health" | "momentum" | "verdict" | "hourly" | "slot_dev" | "original" | "ena_live" | "audience" | "competitor" | "verify"
  // 채널 · 시작~끝
  | "range_summary" | "trend" | "heatmap" | "contribution" | "composition" | "best_worst" | "structural"
  // 채널 · 기간 비교
  | "change_summary" | "kpi_compare" | "change_breakdown" | "hour_shift" | "audience_shift" | "sched_diff" | "rating_share"
  // 채널 · 누적
  | "position" | "matrix" | "breakdown" | "turning" | "top_contrib" | "daypart" | "fit_portfolio" | "strategic"
  // 채널 · 심층·교차
  | "deep_notice" | "deep_efficiency" | "deep_lowslot" | "deep_prime" | "deep_profile" | "deep_canvas" | "deep_rerun" | "deep_firstrun"
  | "target_hourly" | "program_target" | "competitor_changes" | "weekday_flow"
  // 종합
  | "exec_decisions" | "one_liner" | "policies" | "concentration" | "prime_compare" | "peer_a" | "peer_b" | "pipeline"
  | "common_pattern" | "opportunities" | "slot_overlap" | "skyuhd" | "rights" | "top_actions"
  // 템플릿 단계에서 만드는 섹션(flatten이 만들지 않음)
  | "assumptions" | "method_notes" | "channel_policy" | "channel_rights" | "purchase_review" | "iptv_summary"
  | "change_effect" | "holiday_effect" | "forecast_accuracy" | "benchmark_gaps";

export interface DocSection {
  key: SectionKey;
  title: string;
  blocks: DocBlock[];
}
export interface FlatReport {
  title: string;
  subtitle: string;
  sections: DocSection[];
  /** 사용자 지시(2026-09-08): PPT를 ENA 디자인 시스템으로 그리기 위한 브랜딩 정보 —
   *  포인트 컬러(채널 로고색)와 우상단 로고를 고르는 데만 쓴다. 포트폴리오(다채널)
   *  리포트는 특정 채널로 좁힐 수 없어 channelCode=null(렌더러가 ENA Blue로 폴백). */
  brand: { channelCode: string | null; channelName: string; themeColor: string | null };
}

function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? "—" : `${v >= 0 ? "▲" : "▼"} ${Math.abs(v).toFixed(1)}%`;
}
function dirOf(v: number | null | undefined): "up" | "down" | "flat" {
  if (v === null || v === undefined || v === 0) return "flat";
  return v > 0 ? "up" : "down";
}
function num(v: number | null | undefined, digits = 3): string {
  return v === null || v === undefined ? "—" : v.toFixed(digits);
}

/**
 * 01 변화 요약 — 보고서 첫 쪽의 한 줄 판정(값은 이미 계산된 KPI 대조표·변화 분해에서 옮길 뿐 새로 계산하지 않는다).
 * 한 줄: 시청률 {기간 A}로 직전 기간({기간 B}) 대비 ▲x% 상승 / 이어서 오른 주역·내린 주역(변화량이 가장 큰 프로그램)과 순위 변화.
 * KPI 대조표에 Rating 행이 없으면 예전 문장(방향·크게 움직인 프로그램)으로 되돌린다.
 */
export function changeVerdictBlocks(s: ModeCSection, code: string): DocBlock[] {
  const cs = s.changeSummary;
  const word = cs.direction === "up" ? "상승" : cs.direction === "down" ? "하락" : "변화 없음";
  const rating = s.kpiCompareTable.rows.find((r) => r.label === "Rating");
  const rank = s.kpiCompareTable.rows.find((r) => r.label.includes("순위"));
  if (!rating || cs.magnitude === null) {
    return [{ kind: "text", text: `방향: ${word} ${cs.magnitude !== null ? `(${pct(cs.magnitude)})` : ""}${cs.topContributor ? ` · 가장 크게 움직인 프로그램: ${cs.topContributor}` : ""}` }];
  }
  const out: DocBlock[] = [{ kind: "text", text: `시청률 ${rating.formattedA}로 직전 기간(${rating.formattedB}) 대비 ${pct(cs.magnitude)} ${word}` }];
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(4)}`;
  const withDelta = s.changeBreakdown.filter((r) => r.ratingDelta !== null && r.ratingDelta !== 0);
  const up = [...withDelta].sort((p, q) => q.ratingDelta! - p.ratingDelta!)[0];
  const down = [...withDelta].sort((p, q) => p.ratingDelta! - q.ratingDelta!)[0];
  const items: string[] = [];
  const line = (label: string, r: (typeof withDelta)[number]) => `${label}: ${r.canonicalName}${r.kind === "유지" ? "" : `(${r.kind})`} ${signed(r.ratingDelta!)} (${formatRating(r.priorAvgRating, code)} → ${formatRating(r.periodAvgRating, code)})`;
  if (up && up.ratingDelta! > 0) items.push(line("오른 주역", up));
  if (down && down.ratingDelta! < 0) items.push(line("내린 주역", down));
  if (rank) items.push(`${rank.label}: ${rank.formattedA} (직전 ${rank.formattedB})`);
  if (items.length > 0) out.push({ kind: "bullets", items });
  return out;
}

function kpiBlock(cards: KpiCard[]): DocBlock {
  return {
    kind: "kpi",
    items: cards.map((c) => ({
      label: c.label,
      value: c.formatted,
      delta: c.priorDeltaPct !== null ? pct(c.priorDeltaPct) : c.baselineDeltaPct !== null ? pct(c.baselineDeltaPct) : null,
      dir: dirOf(c.priorDeltaPct ?? c.baselineDeltaPct),
    })),
  };
}

/** Maybe<T>를 블록으로 — 값이 있으면 render(), 없으면 사유를 그대로 note로 남긴다. */
function fromMaybe<T>(m: Maybe<T>, render: (data: T) => DocBlock[]): DocBlock[] {
  return m.available ? render(m.data) : [{ kind: "note", text: m.reason }];
}

// 사용자 지시(2026-09-18) — "편성 제언"의 참조 구간(referenceWindow)은 본문 심층 분석 기간과
// 완전히 독립적으로 계산된다(recommendationSection.ts 상단 주석 참고: 항상 최근 7일 또는 30일).
// 임원이 두 기간을 같은 분석 구간으로 오해하지 않도록, 제언 텍스트 맨 앞에 고지 문장을 붙인다.
function referenceWindowDays(rec: RecommendationSection): number {
  const from = new Date(`${rec.referenceWindow.dateFrom}T00:00:00`).getTime();
  const to = new Date(`${rec.referenceWindow.dateTo}T00:00:00`).getTime();
  return Math.round((to - from) / 86400000) + 1;
}
function referenceWindowNotice(rec: RecommendationSection): string {
  return `본 제언은 심층 분석 기간과 별도로 최근 ${referenceWindowDays(rec)}일(${rec.referenceWindow.dateFrom}~${rec.referenceWindow.dateTo}) 기준으로 계산됩니다.`;
}
/** [근거]→[제안]→[확인] 한 줄 서식 — 앞머리 요약본과 맨끝 전체본이 같은 문구를 쓴다. */
function recommendationLine(r: RecommendationSection["recommendations"][number]): string {
  return `[근거] ${r.basis} → [제안] ${r.suggestion} → [확인] ${r.verification}`;
}

export function flattenAudienceReport(doc: AudienceReportDocument): FlatReport {
  const code = doc.channelCode;
  const sections: DocSection[] = [];
  const body = doc.body;

  if (doc.aiSummary) {
    sections.push({ key: "ai_summary", title: "AI Executive Summary", blocks: [{ kind: "text", text: doc.aiSummary }] });
  }

  // 사용자 지시(2026-09-18) — 임원이 앞부분만 보고 넘어가도 실제 액션(편성 제언)이 보이도록,
  // AI Executive Summary 바로 다음(모드별 본문 섹션보다 앞)에 상위 2~3건만 짧게 한 번 더
  // 배치한다. 계산 로직은 §08(맨 끝 전체본)과 완전히 동일한 rec.recommendations를 재사용하며,
  // 여기서는 순서·중복 배치만 다룬다 — 맨 끝의 전체 "편성 제언" 섹션은 그대로 유지(의도적 중복).
  {
    const rec = doc.recommendation;
    const top = rec.recommendations.slice(0, 3);
    if (top.length > 0) {
      sections.push({
        key: "rec_summary", title: `${rec.title} — 요약`,
        blocks: [
          { kind: "note", text: referenceWindowNotice(rec) },
          { kind: "bullets", items: top.map(recommendationLine) },
        ],
      });
    }
  }

  if (body.mode === "single_day") {
    const s = body.sections;
    // N절 Phase 2d(2026-09-01) — Health Score/Program Momentum(구 시스템 이식). §06 번호 순서
    // 밖, 화면(page.tsx)과 같은 위치(맨 위)로 문서에도 반영.
    if (s.healthScore.available) {
      const h = s.healthScore.data;
      sections.push({
        key: "health", title: "Health Score",
        blocks: [
          { kind: "text", text: `${h.label} · ${h.score}점` },
          { kind: "bullets", items: h.axes.map((a) => `${a.label}: ${a.reason}`) },
        ],
      });
    }
    if (s.programMomentum.available) {
      sections.push({
        key: "momentum", title: "Program Momentum",
        blocks: [
          {
            kind: "table",
            headers: ["프로그램", "최근 7일/4주 평균", "판정"],
            rows: s.programMomentum.data.slice(0, 10).map((m) => [m.canonicalName ?? "이름 없음", m.momentum !== null ? m.momentum.toFixed(2) : "—", m.label ?? "—"]),
          },
        ],
      });
    }
    sections.push({ key: "verdict", title: "01 한 줄 판정", blocks: [{ kind: "text", text: s.verdict.label }] });
    sections.push({ key: "kpi", title: "02 그날의 숫자", blocks: [kpiBlock(s.kpiCards)] });
    sections.push({
      key: "hourly", title: "03 시간대 프로파일",
      blocks: fromMaybe(s.hourlyProfile, (d) => [
        {
          kind: "table",
          headers: ["시간", "시청률", "12주 기준선", "프로그램"],
          rows: d.points.map((p) => [`${p.hour}시`, formatRating(p.todayRating, code), formatRating(p.baselineRating, code), p.programNames ?? "—"]),
        },
      ]),
    });
    sections.push({
      key: "slot_dev", title: "04 그날의 프로그램(같은 슬롯 기준선 대비)",
      blocks: fromMaybe(s.programsBySlotDeviation, (d) => [
        { kind: "text", text: "기준선보다 높았던 시간대" },
        { kind: "table", headers: ["시간", "프로그램", "시청률", "기준선", "편차"], rows: d.top.map((r) => [`${r.hour}시`, r.programNames, formatRating(r.todayRating, code), formatRating(r.baselineRating, code), pct(r.deviationPct)]) },
        { kind: "text", text: "기준선보다 낮았던 시간대" },
        { kind: "table", headers: ["시간", "프로그램", "시청률", "기준선", "편차"], rows: d.bottom.map((r) => [`${r.hour}시`, r.programNames, formatRating(r.todayRating, code), formatRating(r.baselineRating, code), pct(r.deviationPct)]) },
      ]),
    });
    sections.push({ key: "original", title: "05 오리지널·독점 리뷰", blocks: fromMaybe(s.originalReview, (d) => [{ kind: "bullets", items: d.works.map((w) => `${w.canonicalName} (${w.category})`) }]) });
    sections.push({
      key: "ena_live", title: "06 ENA 본방송 실적",
      blocks: fromMaybe(s.enaLiveAiring, (d) => [
        { kind: "bullets", items: [`프로그램: ${d.programName ?? "—"}`, `본방 Rating: ${formatRating(d.matchedRating, code)}`, `본방 Share: ${formatPercent(d.matchedShare)}`, `가구 시청률: ${formatRating(d.matchedHouseholdRating, code)}`] },
      ]),
    });
    sections.push({ key: "audience", title: "07 타깃 반응", blocks: fromMaybe(s.audienceReaction, (rows) => [{ kind: "table", headers: ["연령대", "시청률", "등락"], rows: rows.map((r) => [r.targetLabel, formatRating(r.value, code), pct(r.deltaPct)]) }]) });
    sections.push({
      key: "competitor", title: "08 동시간대 경쟁",
      blocks: fromMaybe(s.competitorSameSlot, (rows) => [
        { kind: "table", headers: ["경쟁채널", "순위", "시청률", "대표 프로그램"], rows: rows.map((r) => [r.competitorName, r.todayRank !== null ? `${r.todayRank}위` : "—", formatRating(r.todayRating, code), r.topProgramName ?? "—"]) },
      ]),
    });
    sections.push({ key: "verify", title: "09 확인해야 할 것", blocks: [{ kind: "bullets", items: s.thingsToVerify }] });
  } else if (body.mode === "range") {
    const s = body.sections;
    sections.push({ key: "range_summary", title: "01 기간 요약", blocks: [{ kind: "text", text: `기간 평균 ${formatRating(s.summary.avgRating, code)} — 흐름은 ${s.summary.shape} 형태였습니다.` }] });
    sections.push({ key: "kpi", title: "02 기간 스코어카드", blocks: [kpiBlock(s.kpiCards)] });
    sections.push({
      key: "trend", title: "03 일자별 추이",
      blocks: [{ kind: "table", headers: ["일자", "시청률", "7일 이동평균"], rows: s.dailyTrend.points.map((p) => [p.date, formatRating(p.rating, code), formatRating(p.movingAvg, code)]) }],
    });
    sections.push({
      key: "heatmap", title: "04 요일 × 시간대",
      blocks: fromMaybe(s.weekdayHourHeatmap, (d) => [
        { kind: "table", headers: ["요일", "시간대", "평균 시청률", "표본"], rows: d.cells.map((c) => [c.dowLabel, `${c.hourBlock}시`, formatRating(c.avgRating, code), String(c.sampleCount)]) },
      ]),
    });
    sections.push({ key: "original", title: "05 오리지널·독점 리뷰", blocks: fromMaybe(s.originalReview, (d) => [{ kind: "bullets", items: d.works.map((w) => `${w.canonicalName} (${w.category})`) }]) });
    sections.push({
      key: "contribution", title: "07 프로그램 기여도",
      blocks: fromMaybe(s.programContribution, (d) => [
        { kind: "text", text: "채널 평균을 끌어올린 프로그램" },
        { kind: "table", headers: ["프로그램", "기간 평균", "직전 평균", "변화"], rows: d.growth.map((m) => [m.canonicalName, formatRating(m.periodAvgRating, code), formatRating(m.priorAvgRating, code), num(m.ratingDelta, 4)]) },
        { kind: "text", text: "채널 평균을 끌어내린 프로그램" },
        { kind: "table", headers: ["프로그램", "기간 평균", "직전 평균", "변화"], rows: d.weakness.map((m) => [m.canonicalName, formatRating(m.periodAvgRating, code), formatRating(m.priorAvgRating, code), num(m.ratingDelta, 4)]) },
      ]),
    });
    sections.push({ key: "composition", title: "08 타깃 구성", blocks: fromMaybe(s.audienceComposition, (rows) => [{ kind: "table", headers: ["연령대", "시청률", "등락"], rows: rows.map((r) => [r.targetLabel, formatRating(r.value, code), pct(r.deltaPct)]) }]) });
    sections.push({
      key: "best_worst", title: "09 최고일 · 최저일 해부",
      blocks: fromMaybe(s.bestWorstDay, (d) => {
        const out: DocBlock[] = [];
        if (d.best) out.push({ kind: "bullets", items: [`최고일 ${d.best.date} — ${formatRating(d.best.rating, code)}`, `편성: ${d.best.programNames.join(", ") || "—"}`] });
        if (d.worst) out.push({ kind: "bullets", items: [`최저일 ${d.worst.date} — ${formatRating(d.worst.rating, code)}`, `편성: ${d.worst.programNames.join(", ") || "—"}`] });
        return out.length > 0 ? out : [{ kind: "note", text: "최고일·최저일을 특정할 수 없습니다" }];
      }),
    });
    sections.push({ key: "structural", title: "10 일시적 vs 구조적", blocks: [{ kind: "text", text: s.structuralVerdict.label }] });
  } else if (body.mode === "compare") {
    const s = body.sections;
    sections.push({
      key: "change_summary", title: "01 변화 요약",
      blocks: [
        ...changeVerdictBlocks(s, code),
        ...(s.changeSummary.lengthMismatchNote ? ([{ kind: "note", text: s.changeSummary.lengthMismatchNote }] as DocBlock[]) : []),
      ],
    });
    sections.push({
      key: "kpi_compare", title: "02 KPI 대조표",
      blocks: [{ kind: "table", headers: ["지표", "기간 A", "기간 B", "% 변화"], rows: s.kpiCompareTable.rows.map((r) => [r.label, r.formattedA, r.formattedB, pct(r.pctChange)]) }],
    });
    sections.push({
      key: "change_breakdown", title: "03 변화 분해(신규/종영/유지)",
      blocks: [{ kind: "table", headers: ["프로그램", "구분", "기간 A", "기간 B", "변화"], rows: s.changeBreakdown.slice(0, 20).map((r) => [r.canonicalName, r.kind, formatRating(r.periodAvgRating, code), formatRating(r.priorAvgRating, code), num(r.ratingDelta, 4)]) }],
    });
    sections.push({
      key: "hour_shift", title: "05 시간대 이동",
      blocks: [{ kind: "table", headers: ["시간대", "기간 A", "기간 B", "델타"], rows: s.hourBlockShift.rows.map((r) => [`${r.hourBlock}시`, formatRating(r.periodA, code), formatRating(r.periodB, code), num(r.delta, 4)]) }],
    });
    sections.push({ key: "audience_shift", title: "06 타깃 이동", blocks: fromMaybe(s.audienceShift, (rows) => [{ kind: "table", headers: ["연령대", "기간 A", "기간 B", "델타"], rows: rows.map((r) => [r.label, formatRating(r.periodA, code), formatRating(r.periodB, code), num(r.delta, 4)]) }]) });
    sections.push({
      key: "sched_diff", title: "07 편성 자체의 차이",
      blocks: [{ kind: "bullets", items: [`신규 편성: ${s.schedulingDifference.newPrograms.join(", ") || "없음"}`, `종영: ${s.schedulingDifference.endedPrograms.join(", ") || "없음"}`] }],
    });
    if (s.ratingShareSplit.note) sections.push({ key: "rating_share", title: "08 Rating/Share 분리 해석", blocks: [{ kind: "note", text: s.ratingShareSplit.note }] });
  } else {
    const s = body.sections;
    sections.push({
      key: "position", title: "01 현재 위치",
      blocks: [
        {
          kind: "bullets",
          items: [
            `누적 평균 ${formatRating(s.currentPosition.cumulativeAvg, code)}`,
            `목표 시청률 ${formatRating(s.currentPosition.targetRating, code)}`,
            `목표 대비 ${s.currentPosition.gapToTarget !== null ? num(s.currentPosition.gapToTarget, 4) : "—"}`,
          ],
        },
      ],
    });
    sections.push({ key: "kpi", title: "02 누적 스코어카드", blocks: [kpiBlock(s.kpiCards)] });
    sections.push({
      key: "matrix", title: "04 주기 비교 매트릭스",
      blocks: [{ kind: "table", headers: ["구분", "이번", "직전", "변화"], rows: s.comparisonMatrix.rows.map((r) => [r.label, formatRating(r.currentAvg, code), formatRating(r.priorAvg, code), pct(r.changePct)]) }],
    });
    if (s.breakdown.rows.length > 0) {
      sections.push({ key: "breakdown", title: "05 구간 분해", blocks: [{ kind: "table", headers: ["구간", "평균 시청률", "표본일수"], rows: s.breakdown.rows.map((r) => [r.label, formatRating(r.avgRating, code), String(r.daysWithData)]) }] });
    }
    sections.push({
      key: "turning", title: "07 변곡점",
      blocks:
        s.turningPoints.length > 0
          ? [{ kind: "table", headers: ["시점", "방향", "등락률", "이전 → 이후"], rows: s.turningPoints.map((t) => [t.periodStart, t.direction === "up" ? "상승" : "하락", pct(t.changePct), `${formatRating(t.fromRating, code)} → ${formatRating(t.toRating, code)}`]) }]
          : [{ kind: "note", text: "임계값(±15%) 이상의 변곡점이 관찰되지 않았습니다" }],
    });
    sections.push({
      key: "top_contrib", title: "08 기간 평균 상위(편성 횟수 반영, 시간가중 분해 아님)",
      blocks:
        s.topContributors.length > 0
          ? [{ kind: "table", headers: ["프로그램", "기간 평균", "방영 횟수"], rows: s.topContributors.map((m) => [m.canonicalName, formatRating(m.periodAvgRating, code), String(m.periodAirCount ?? "—")]) }]
          : [{ kind: "note", text: "기간 평균 상위 자료가 없습니다" }],
    });
    // N절 Phase 2b(2026-09-01) — §06 번호 순서 밖.
    if (s.daypartWinWeakness.win || s.daypartWinWeakness.weakness) {
      sections.push({
        key: "daypart", title: "시간대(daypart) Win/Weakness",
        blocks: [
          { kind: "text", text: s.daypartWinWeakness.win ? `Win: ${s.daypartWinWeakness.win.daypartLabel} (${pct(s.daypartWinWeakness.win.gapChange)})` : "Win: 자료 없음" },
          { kind: "text", text: s.daypartWinWeakness.weakness ? `Weakness: ${s.daypartWinWeakness.weakness.daypartLabel} (${pct(s.daypartWinWeakness.weakness.gapChange)})` : "Weakness: 자료 없음" },
        ],
      });
    }
    sections.push({
      key: "fit_portfolio", title: "Program Portfolio(콘텐츠 적합도)",
      blocks: fromMaybe(s.programPortfolio, (d) => [
        { kind: "text", text: "STRENGTHEN/KEEP" },
        { kind: "bullets", items: d.strong.map((f) => `${f.canonicalName ?? "이름 없음"} — 적합도 ${f.fitScore !== null ? f.fitScore.toFixed(0) : "—"}`) },
        { kind: "text", text: "REPLACE" },
        { kind: "bullets", items: d.weak.map((f) => `${f.canonicalName ?? "이름 없음"} — 적합도 ${f.fitScore !== null ? f.fitScore.toFixed(0) : "—"}`) },
      ]),
    });
    if (s.strategicImplications) {
      sections.push({ key: "strategic", title: "Strategic Implications", blocks: [{ kind: "text", text: s.strategicImplications }] });
    }
  }

  // W절(2026-09-10) 심층 분석 — 4개 모드 공통. 문서에서는 표를 11행 이하로 자른다
  // (exportRenderers의 PPT_ROWS_PER_SLIDE와 같은 값이라 표 하나가 슬라이드 2장으로 안 쪼개진다).
  // 자를 때는 조용히 자르지 않고 note로 몇 건이 남았는지 밝힌다.
  const deep = body.sections.deepDive;
  const DOC_ROWS = 11;
  const cut = <T>(rows: T[]): { rows: T[]; note: DocBlock[] } => ({
    rows: rows.slice(0, DOC_ROWS),
    note: rows.length > DOC_ROWS ? [{ kind: "note", text: `이하 ${rows.length - DOC_ROWS}건은 화면에서 확인` }] : [],
  });

  const noticeBlocks: DocBlock[] = [
    {
      kind: "text",
      text:
        `주요시간 기준은 ${deep.notice.primeLabel}임. 분석 대상은 프로그램 ${deep.notice.programCount}편·편성 ${deep.notice.airings}회이며, ` +
        `회당 성과 비교에서는 편성 ${deep.notice.minAiringsForRanking}회 미만을 제외합니다.` +
        (deep.notice.holidays.length > 0
          ? ` 기간 내 공휴일 ${deep.notice.holidays.length}일 포함(${deep.notice.holidays.map((h) => `${h.date} ${h.name}`).join(", ")}) — 해당 일자는 주말 기준 주요시간이 적용됩니다.`
          : " 기간 내 공휴일은 포함되지 않음."),
    },
  ];
  sections.push({ key: "deep_notice", title: "심층 분석 — 분석 기준", blocks: noticeBlocks });

  sections.push({
    key: "deep_efficiency", title: "심층 01 회당 성과가 높은 프로그램",
    blocks: fromMaybe(deep.efficiencyRanking, (d) => {
      const c = cut(d.rows);
      return [
        { kind: "text", text: `채널 회당 평균 시청률은 ${formatRating(d.channelAvgRating, code)}임. 아래 "채널 대비"가 100%를 넘으면 채널 평균을 상회합니다.` },
        {
          kind: "table",
          headers: ["프로그램", "편성", "회당 평균", "채널 대비", "합산 기여", "유형", "보완 지표"],
          rows: c.rows.map((r) => [
            r.canonicalName,
            `${r.airings}회`,
            formatRating(r.avgRating, code),
            r.vsChannelAvgPct === null ? "—" : `${r.vsChannelAvgPct}%`,
            num(r.sumRating, 2),
            r.programType,
            r.compensatingMetrics.length > 0 ? r.compensatingMetrics.join("·") : "—",
          ]),
        },
        ...c.note,
      ];
    }),
  });

  sections.push({
    key: "deep_lowslot", title: "심층 01b 저시청 시간대(02~08시) 주목 콘텐츠",
    blocks: fromMaybe(deep.lowSlotStandouts, (d) => [
      { kind: "text", text: "채널 평균이 아니라 그 프로그램이 놓인 시간대의 채널 평균과 비교한 값입니다. 100%를 넘으면 같은 시간대 평균을 상회합니다." },
      {
        kind: "table",
        headers: ["프로그램", "편성", "새벽 비중", "시청률", "점유율", "시청시간 비율", "주목 지표"],
        rows: cut(d.rows).rows.map((r) => [
          r.canonicalName,
          `${r.airings}회`,
          `${r.lowSlotAirtimePct}%`,
          r.slotRatingPct === null ? "—" : `${r.slotRatingPct}%`,
          r.slotSharePct === null ? "—" : `${r.slotSharePct}%`,
          r.slotTimeSpentPct === null ? "—" : `${r.slotTimeSpentPct}%`,
          r.standoutMetrics.join("·"),
        ]),
      },
    ]),
  });

  sections.push({
    key: "deep_prime", title: "심층 02 주요시간이 만든 차이",
    blocks: fromMaybe(deep.primeGap, (d) => [
      {
        kind: "text",
        text: `채널 전체의 주요시간 배율은 ${d.channelBaselineRatio ?? "—"}배임. 프로그램 배율이 이보다 높으면 그 프로그램이 주요시간에 특히 강하다는 뜻이고, 낮으면 주요시간이라 함께 오른 수준입니다.`,
      },
      {
        kind: "table",
        headers: ["프로그램", "주요시간 편성", "주요시간 평균", "그 외 편성", "그 외 평균", "배율"],
        rows: cut(d.rows).rows.map((r) => [
          r.canonicalName + (r.sampleSkewed ? " (표본 쏠림)" : ""),
          `${r.primeAirings}회`,
          formatRating(r.primeAvgRating, code),
          `${r.offPrimeAirings}회`,
          formatRating(r.offPrimeAvgRating, code),
          r.primeRatio === null ? "—" : `${r.primeRatio}배`,
        ]),
      },
    ]),
  });

  sections.push({
    key: "deep_profile", title: "심층 03 프로그램별 시간대·타깃 프로파일",
    blocks: fromMaybe(deep.programProfiles, (d) => {
      const c = cut(d.programs);
      return [
        {
          kind: "table",
          headers: ["프로그램", "편성", "최고 시간대", "강세 타깃", "미진 타깃", "도달·체류"],
          rows: c.rows.map((p) => [
            p.canonicalName,
            `${p.airings}회`,
            p.peakHour === null ? "—" : `${p.peakHour}시 ${formatRating(p.peakRating, code)}`,
            p.strongTargets.slice(0, 2).map((t) => `${t.demographicLabel} ${t.index}`).join(", ") || "—",
            p.weakTargets.slice(0, 1).map((t) => `${t.demographicLabel} ${t.index}`).join(", ") || "—",
            p.engagementType ?? "—",
          ]),
        },
        ...c.note,
      ];
    }),
  });

  sections.push({
    key: "deep_canvas", title: "심층 04 요일 × 시간대 편성 배분과 성과",
    blocks: fromMaybe(deep.scheduleCanvas, (d) => {
      const blocks: DocBlock[] = [
        {
          kind: "table",
          headers: ["구분", "편성", "시청률", "점유율", "도달률", "시청시간 비율"],
          rows: d.quadrants.map((q) => [
            `${q.dayType} ${q.primeLabel}`,
            `${q.airings}회`,
            formatRating(q.avgRating, code),
            q.avgShare === null ? "—" : formatPercent(q.avgShare),
            formatRating(q.avgReach, code),
            q.avgTimeSpentShare === null ? "—" : formatPercent(q.avgTimeSpentShare),
          ]),
        },
      ];
      if (d.moveCandidates.length > 0) {
        blocks.push({
          kind: "bullets",
          items: d.moveCandidates.map(
            (m) => `${m.dowLabel} ${m.hour}시 — ${m.airings}회 편성, 회당 ${formatRating(m.avgRating, code)} · ${m.kind}`
          ),
        });
      }
      // 요일×시간대 전체 격자는 최대 168셀이라 표로 펴면 슬라이드 16장이 된다 — 문서에는 싣지 않는다.
      if (d.cells.length > 0) blocks.push({ kind: "note", text: "요일 × 시간대 전체 격자는 화면에서 확인" });
      return blocks;
    }),
  });

  sections.push({
    key: "deep_rerun", title: "심층 05 오리지널 본방·재방 확산",
    blocks: fromMaybe(deep.originalRerun, (rows) => [
      { kind: "text", text: "확산 배수는 본방일부터 1주일 내 방영분(본방·동시방영·재방 채널)의 시청률 합산을 본방 합산으로 나눈 값입니다. 1.0이면 재방 기여가 없다는 뜻입니다." },
      {
        kind: "table",
        headers: ["작품", "본방", "본방 평균", "직후재방", "당일재방", "자체재방", "유지율", "1주일 방영", "확산"],
        rows: cut(rows).rows.map((o) => [
          o.canonicalName,
          `${o.liveEpisodes}회`,
          formatRating(o.liveAvgRating, code),
          `${o.immediateRerunEpisodes}회`,
          `${o.sameDayRerunEpisodes}회`,
          `${o.selfRerunEpisodes}회`,
          o.retentionPct === null ? "—" : `${o.retentionPct}%`,
          `${o.windowAirings}회 ${num(o.windowSumRating, 2)}`,
          o.amplificationRatio === null ? "—" : `${o.amplificationRatio}배 ${o.amplificationLabel ?? ""}`.trim(),
        ]),
      },
    ]),
  });

  sections.push({
    key: "deep_firstrun", title: "심층 06 본방 vs 본방 외 효율",
    blocks: fromMaybe(deep.firstRunEfficiency, (rows) => [
      {
        kind: "text",
        text: "본방은 각 채널에서의 첫 방송이며, 그중 원 방송사의 첫 방송을 초방으로 따로 셉니다. 본방 여부는 닐슨 `<본>`·`<재>` 표시, 업로드 편성표, 관리자 등록 본방 요일·시각, 네이버 방송 정보 순으로 판정했습니다(프로그램 성과와 같은 규칙, 본방 시각은 닐슨 실제 방영 시각으로 맞춤). 본방으로 확인되지 않은 방영분은 재방으로 단정하지 않고 '본방 외'로 묶었습니다.",
      },
      {
        kind: "table",
        headers: ["프로그램", "판정 근거", "본방 편성", "그중 초방", "본방 평균", "본방 외 편성", "본방 외 평균", "유지율"],
        rows: cut(rows).rows.map((r) => [
          r.canonicalName,
          r.firstRunSource || "—",
          `${r.firstRunAirings}회`,
          r.premiereAirings > 0 ? `${r.premiereAirings}회` : "—",
          formatRating(r.firstRunAvgRating, code),
          `${r.otherAirings}회`,
          formatRating(r.otherAvgRating, code),
          r.retentionPct === null ? "—" : `${r.retentionPct}%`,
        ]),
      },
    ]),
  });

  // Phase 12 공통 섹션(4개 모드 전부 같은 모양) — §06 번호 밖.
  const cross = body.sections;
  sections.push({
    key: "target_hourly", title: "타깃 × 시간대",
    blocks: fromMaybe(cross.targetHourlyPattern, (d) => [
      // 사용자 지시(2026-09-01, "연령대별... 종합적인 분석을 모두"): 상위 6개만 요약하던 것을
      // 전체 연령대(최대 12개)로 넓혀 어느 연령대가 어느 시간대에 몰리는지 빠짐없이 보여준다.
      { kind: "bullets", items: d.peaks.slice(0, 12).map((p) => `${p.demographicLabel} — 최고 ${p.broadcastHour}시 (${formatRating(p.avgRating, code)})`) },
    ]),
  });
  sections.push({
    key: "program_target", title: "프로그램 × 타깃",
    blocks: fromMaybe(cross.programAudienceCross, (rows) => [
      // 사용자 지시(2026-09-01, "프로그램별... 시청시간... 종합적인 분석을 모두"): 지표에
      // rating뿐 아니라 share/reach/time_spent_seconds/time_spent_share(시청시간)도 이미
      // unpivot돼 있다 — 15행 캡을 30행으로 늘려 더 많은 프로그램×연령대×지표 조합을 담는다.
      { kind: "table", headers: ["프로그램", "연령대", "지표", "값", "기준선", "등락"], rows: rows.slice(0, 30).map((r) => [r.programName, r.demographicLabel, r.metric, num(r.value, 3), num(r.baselineValue, 3), pct(r.deltaPct)]) },
    ]),
  });
  sections.push({
    key: "competitor_changes", title: "경쟁채널 편성 변화 이력",
    blocks: fromMaybe(cross.competitorScheduleChanges, (groups) => [
      { kind: "table", headers: ["경쟁채널", "시간대", "평소 편성", "변경 횟수", "새로 관찰된 편성"], rows: groups.slice(0, 25).map((g) => [g.competitorName, `${g.hourBlock}시`, g.usualProgram ?? "확인 불가", `${g.changeCount}회`, g.observedPrograms.join(", ")]) },
    ]),
  });

  // 사용자 지시(2026-09-01, "주중, 주말 등 종합적인 분석을 모두") — recommendation.channelFlow.
  // weekdayFlow(4모드 공통 필드, 이미 계산돼 있음)로 요일별 평균과 주중(월~금)/주말(토·일) 평균을
  // 함께 낸다. 새 계산 없음 — 참조 구간(§08과 동일 창) 기준.
  {
    const flow = doc.recommendation.channelFlow.weekdayFlow.filter((w) => w.avgRating !== null);
    if (flow.length > 0) {
      const weekdayVals = flow.filter((w) => ["월", "화", "수", "목", "금"].includes(w.dowLabel)).map((w) => w.avgRating!);
      const weekendVals = flow.filter((w) => ["토", "일"].includes(w.dowLabel)).map((w) => w.avgRating!);
      const avg = (arr: number[]) => (arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
      const weekdayAvg = avg(weekdayVals);
      const weekendAvg = avg(weekendVals);
      sections.push({
        key: "weekday_flow", title: "요일별 · 주중 vs 주말",
        blocks: [
          { kind: "table", headers: ["요일", "평균 시청률"], rows: flow.map((w) => [w.dowLabel, formatRating(w.avgRating, code)]) },
          { kind: "text", text: `주중(월~금) 평균 ${formatRating(weekdayAvg, code)}, 주말(토·일) 평균 ${formatRating(weekendAvg, code)}` },
        ],
      });
    }
  }

  // 편성 제언(§08) — 항상 마지막(전체본). 앞머리 요약본(위)과 같은 recommendationLine 서식과
  // referenceWindowNotice 고지 문장을 그대로 재사용한다.
  const rec = doc.recommendation;
  sections.push({
    key: "rec_full", title: rec.title,
    blocks: [
      { kind: "note", text: referenceWindowNotice(rec) },
      { kind: "text", text: `참조 구간: ${rec.referenceWindow.dateFrom} ~ ${rec.referenceWindow.dateTo}` },
      ...(rec.recommendations.length > 0
        ? ([{ kind: "bullets", items: rec.recommendations.map(recommendationLine) }] as DocBlock[])
        : ([{ kind: "note", text: "이번 참조 구간에 뚜렷한 신호가 확인되지 않아 제언을 생성하지 않았습니다" }] as DocBlock[])),
    ],
  });

  // 자체 검산에서 걸린 항목이 있으면 문서에도 남긴다(화면과 동일한 투명성 원칙).
  if (doc.qualityIssues.length > 0) {
    sections.push({ key: "quality", title: "데이터 확인 사항", blocks: [{ kind: "bullets", items: doc.qualityIssues.map((i) => `[${i.severity}] ${i.message}`) }] });
  }

  return applyGaejosik({
    title: `${doc.channelName} — Audience Intelligence Report`,
    subtitle: `${doc.period.label} · ${doc.groupLabel}${doc.masterInfo.targetRating !== null ? ` · 목표 시청률 ${formatRating(doc.masterInfo.targetRating, code)}` : ""}`,
    sections: renumberSections(sections),
    brand: { channelCode: doc.channelCode, channelName: doc.channelName, themeColor: doc.themeColor },
  });
}

// 기존 섹션 제목에 붙어 있던 번호 접두어 — "01 ", "심층 01 ", "심층 01b " 세 형태를 모두 잡는다.
// "심층 분석 — 분석 기준"처럼 "심층" 뒤에 숫자가 아니라 글자가 오는 제목은 매치되지 않는다.
const SECTION_NUMBER_PREFIX_RE = /^(?:심층\s+)?\d{1,3}[a-z]?\s+/;

/** 섹션 제목 앞의 순번("01 ", "심층 01b ")을 걷어낸 제목 — 본문·부록을 따로 번호 매기는 템플릿(단계 14)이 쓴다. */
export function stripSectionNumber(title: string): string {
  return title.replace(SECTION_NUMBER_PREFIX_RE, "");
}

/**
 * 사용자 지시(2026-09-18) — 섹션 제목이 모드 전용(01~10) / 심층(심층 01~06) / 번호 없음(공통
 * 섹션·편성 제언 등) 세 체계로 섞여 있어 "01"이 문서 한 편 안에서 세 번 나타나 목차 구실을
 * 못 했다. sections 배열이 최종 확정된 뒤 이 함수 하나만 거쳐, 기존 번호 접두어를 지우고
 * 배열에 실린 순서 그대로 하나의 연속 번호를 새로 붙인다. 문자열(title)만 바꾸고 blocks(실제
 * 내용·계산)는 절대 건드리지 않는다.
 */
function renumberSections(sections: DocSection[]): DocSection[] {
  return sections.map((s, i) => ({
    ...s,
    title: `${String(i + 1).padStart(2, "0")} ${s.title.replace(SECTION_NUMBER_PREFIX_RE, "")}`,
  }));
}

/**
 * 문서(Word·PPT)로 나가는 모든 문자열을 개조식으로 바꾼다.
 *
 * 사용자 결정(2026-09-10): 화면은 경어체 그대로, 문서 출력만 개조식. 소스에 두 문체를 각각
 * 쓰면 한쪽만 고쳐지는 사고가 반복되므로, 소스 문구는 경어체 하나로 유지하고 **문서로 나가는
 * 이 길목 한 곳에서만** 기계적으로 변환한다. flattenAudienceReport와 flattenPortfolioReport가
 * 같은 FlatReport를 만들고 docx/pptx 렌더러가 그것만 소비하므로, 여기가 유일한 적용 지점이다.
 *
 * 표 헤더와 brand(채널명)는 건드리지 않는다 — 문체 대상이 아니라 고유명사·라벨이다.
 */
export function applyGaejosik(flat: FlatReport): FlatReport {
  const conv = (b: DocBlock): DocBlock => {
    switch (b.kind) {
      case "text":
      case "note":
        return { ...b, text: toGaejosik(b.text) };
      case "bullets":
        return { ...b, items: b.items.map(toGaejosik) };
      case "table":
        return { ...b, rows: b.rows.map((r) => r.map(toGaejosik)) };
      case "kpi":
      case "chart":
        return b;
    }
  };
  return {
    ...flat,
    sections: flat.sections.map((s) => ({ ...s, blocks: s.blocks.map(conv) })),
  };
}
