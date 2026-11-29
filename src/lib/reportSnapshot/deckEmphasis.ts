// 채널 보고서 PPT 전용 강조·그래프(2026-11-29 사용자 지시). 순수 함수 — 서버 .pptx와 브라우저 미리보기가 같은 계획을 쓴다.
//
// 사용자 지시: "상승은 푸른색, 하락은 붉은색. 주요 상승 콘텐츠나 평균 이상의 주력 콘텐츠는 볼드. PPT 안에서 그래프를
// 그릴 수 있는 것들은 그래프를 그려서 시각적으로 보기 좋게."
//  · 굵게 할 이름: 채널 평균 이상(회당 평균이 채널 평균을 넘는 프로그램, 누적 모드는 기간 평균이 누적 평균 이상)과
//    주요 상승 콘텐츠(편성 제언의 상승 프로그램·기간 비교의 상승 유지 프로그램·하루 모드의 RISING).
//  · 그래프: 스냅샷 문서에 이미 있는 숫자만 옮긴다(새 계산 없음). Word 보고서는 그대로 두고 PPT 계획에만 넣는다.
import type { AudienceReportDocument } from "@/lib/audienceReport/reportModel";
import type { ChartTone, DocBlock, DocSection, SectionKey } from "@/lib/audienceReport/reportFlatten";
import { ratingDecimals, roundRating } from "@/lib/audienceReport/format";

const BOLD_MAX = 12;

/** 굵게 표시할 프로그램 이름(중복 없음, 최대 12개 — 너무 많으면 강조가 아니게 된다). */
export function deckBoldTerms(doc: AudienceReportDocument | undefined): string[] {
  if (!doc) return [];
  const out: string[] = [];
  const add = (name: string | null | undefined) => {
    if (name && name.length >= 2 && !out.includes(name) && out.length < BOLD_MAX) out.push(name);
  };
  const b = doc.body;
  // ① 주요 상승 콘텐츠
  const flow = doc.recommendation?.programFlow;
  if (flow?.available) for (const r of flow.data.growth) if ((r.ratingDelta ?? 0) > 0) add(r.canonicalName);
  if (b.mode === "range" && b.sections.programContribution.available) for (const r of b.sections.programContribution.data.growth) if ((r.ratingDelta ?? 0) > 0) add(r.canonicalName);
  if (b.mode === "compare") {
    const ups = b.sections.changeBreakdown.filter((r) => r.kind === "유지" && (r.ratingDelta ?? 0) > 0).sort((x, y) => (y.ratingDelta ?? 0) - (x.ratingDelta ?? 0));
    for (const r of ups.slice(0, 3)) add(r.canonicalName);
  }
  if (b.mode === "single_day" && b.sections.programMomentum.available) for (const r of b.sections.programMomentum.data) if (r.label === "RISING") add(r.canonicalName);
  // ② 평균 이상 주력 콘텐츠
  if (b.mode === "cumulative") {
    const avg = b.sections.currentPosition.cumulativeAvg;
    if (avg !== null) for (const r of b.sections.topContributors) if (r.periodAvgRating !== null && r.periodAvgRating >= avg) add(r.canonicalName);
  }
  const eff = b.sections.deepDive.efficiencyRanking;
  if (eff.available) for (const r of eff.data.rows) if (r.vsChannelAvgPct !== null && r.vsChannelAvgPct >= 100) add(r.canonicalName);
  return out;
}

type Chart = Extract<DocBlock, { kind: "chart" }>;

function deepPrimeChart(doc: AudienceReportDocument): Chart | null {
  const pg = doc.body.sections.deepDive.primeGap;
  if (!pg.available) return null;
  const rows = pg.data.rows.filter((r) => r.primeRatio !== null).slice(0, 10);
  if (rows.length < 2) return null;
  const base = pg.data.channelBaselineRatio;
  return {
    kind: "chart",
    title: "프로그램별 주요시간 배율(주요시간 평균 ÷ 그 외 평균)",
    shape: "bar",
    categories: rows.map((r) => r.canonicalName + (r.sampleSkewed ? " (표본 쏠림)" : "")),
    values: rows.map((r) => r.primeRatio),
    tones: rows.map((r): ChartTone => (base !== null && (r.primeRatio ?? 0) > base ? "accent" : "muted")),
    decimals: 2,
    ...(base !== null ? { reference: { label: "채널 전체 배율", value: base } } : {}),
  };
}

/** 섹션 키별로 PPT에서 바꿔 그릴 블록. 없으면 원래 블록 그대로. */
function deckBlocksFor(sec: DocSection, doc: AudienceReportDocument): DocBlock[] | null {
  const code = doc.channelCode;
  const dec = ratingDecimals(code);
  const b = doc.body;
  const key: SectionKey = sec.key;

  if (key === "deep_prime") {
    const chart = deepPrimeChart(doc);
    return chart ? [chart, ...sec.blocks] : null;
  }

  if (b.mode === "cumulative") {
    const s = b.sections;
    if (key === "position") {
      const pts = s.convergence.points.filter((p) => p.cumulativeAvg !== null);
      if (pts.length < 3) return null;
      const target = s.currentPosition.targetRating;
      const chart: Chart = {
        kind: "chart",
        title: "누적 평균 시청률 추이(일별)",
        shape: "line",
        categories: pts.map((p) => p.date.slice(5)),
        values: pts.map((p) => roundRating(p.cumulativeAvg, code)),
        decimals: dec,
        ...(target !== null ? { reference: { label: "목표 시청률", value: target } } : {}),
      };
      return [chart, ...sec.blocks];
    }
    if (key === "top_contrib") {
      const rows = s.topContributors.filter((r) => r.periodAvgRating !== null).slice(0, 10);
      if (rows.length < 2) return null;
      const avg = s.currentPosition.cumulativeAvg;
      const chart: Chart = {
        kind: "chart",
        title: "기간 평균 상위 프로그램(괄호는 방영 횟수)",
        shape: "bar",
        categories: rows.map((r) => `${r.canonicalName} (${r.periodAirCount ?? "—"}회)`),
        values: rows.map((r) => roundRating(r.periodAvgRating, code)),
        tones: rows.map((r): ChartTone => (avg !== null && (r.periodAvgRating ?? 0) >= avg ? "accent" : "muted")),
        decimals: dec,
        ...(avg !== null ? { reference: { label: "채널 누적 평균", value: roundRating(avg, code) ?? avg } } : {}),
      };
      // 표의 숫자(평균·횟수)가 그래프에 모두 들어 있어 PPT에서는 그래프로 대신한다(Word에는 표가 그대로 있다).
      return [chart, ...sec.blocks.filter((x) => x.kind !== "table")];
    }
    if (key === "matrix") {
      const rows = s.comparisonMatrix.rows.filter((r) => r.changePct !== null);
      if (rows.length < 2) return null;
      const chart: Chart = {
        kind: "chart",
        title: "주기별 변화율(%) — 상승 파랑 · 하락 빨강",
        shape: "column",
        categories: rows.map((r) => r.label),
        values: rows.map((r) => Math.round((r.changePct ?? 0) * 10) / 10),
        tones: rows.map((r): ChartTone => ((r.changePct ?? 0) >= 0 ? "up" : "down")),
        decimals: 1,
      };
      return [chart, ...sec.blocks];
    }
    if (key === "turning" && s.turningPoints.length >= 2) {
      const pts = [...s.turningPoints].sort((x, y) => x.periodStart.localeCompare(y.periodStart));
      const chart: Chart = {
        kind: "chart",
        title: "변곡점 등락률(%) — 상승 파랑 · 하락 빨강",
        shape: "column",
        categories: pts.map((t) => t.periodStart.slice(5)),
        values: pts.map((t) => (t.changePct === null ? null : Math.round(t.changePct * 10) / 10)),
        tones: pts.map((t): ChartTone => (t.direction === "up" ? "up" : "down")),
        decimals: 1,
      };
      return [chart, ...sec.blocks];
    }
    if (key === "fit_portfolio" && s.programPortfolio.available) {
      const strong = s.programPortfolio.data.strong.filter((f) => f.fitScore !== null);
      const weak = s.programPortfolio.data.weak.filter((f) => f.fitScore !== null);
      if (strong.length + weak.length < 2) return null;
      const chart: Chart = {
        kind: "chart",
        title: "콘텐츠 적합도 — 강화·유지(파랑) · 교체 검토(빨강)",
        shape: "bar",
        categories: [...strong, ...weak].map((f) => f.canonicalName ?? "이름 없음"),
        values: [...strong, ...weak].map((f) => (f.fitScore === null ? null : Math.round(f.fitScore))),
        tones: [...strong.map((): ChartTone => "up"), ...weak.map((): ChartTone => "down")],
        decimals: 0,
      };
      return [chart];
    }
  }

  if (b.mode === "compare" && key === "change_breakdown") {
    const rows = b.sections.changeBreakdown.filter((r) => r.kind === "유지" && r.ratingDelta !== null).sort((x, y) => Math.abs(y.ratingDelta ?? 0) - Math.abs(x.ratingDelta ?? 0)).slice(0, 10);
    if (rows.length < 2) return null;
    const chart: Chart = {
      kind: "chart",
      title: "계속 방영한 프로그램의 시청률 변화 — 상승 파랑 · 하락 빨강",
      shape: "bar",
      categories: rows.map((r) => r.canonicalName),
      values: rows.map((r) => roundRating(r.ratingDelta, code)),
      tones: rows.map((r): ChartTone => ((r.ratingDelta ?? 0) >= 0 ? "up" : "down")),
      decimals: dec,
    };
    return [chart, ...sec.blocks];
  }

  if (b.mode === "range" && key === "contribution" && b.sections.programContribution.available) {
    const d = b.sections.programContribution.data;
    const rows = [...d.growth, ...d.weakness].filter((r) => r.ratingDelta !== null).slice(0, 10);
    if (rows.length < 2) return null;
    const chart: Chart = {
      kind: "chart",
      title: "프로그램 기여도(시청률 변화) — 상승 파랑 · 하락 빨강",
      shape: "bar",
      categories: rows.map((r) => r.canonicalName),
      values: rows.map((r) => roundRating(r.ratingDelta, code)),
      tones: rows.map((r): ChartTone => ((r.ratingDelta ?? 0) >= 0 ? "up" : "down")),
      decimals: dec,
    };
    return [chart, ...sec.blocks];
  }

  return null;
}

/** PPT용 섹션 — 그래프로 그릴 수 있는 섹션에 그래프를 더한다(이미 차트가 있는 섹션은 건드리지 않는다). */
export function withDeckCharts(sec: DocSection, doc: AudienceReportDocument | undefined): DocSection {
  if (!doc || sec.blocks.some((x) => x.kind === "chart")) return sec;
  const blocks = deckBlocksFor(sec, doc);
  if (!blocks) return sec;
  // 그래프에도 같은 섹션의 단위·기간·출처 캡션을 붙인다(표·KPI에 이미 붙어 있는 값을 그대로)
  const meta = sec.blocks.map((x) => (x.kind === "table" || x.kind === "kpi" ? x.meta : undefined)).find((m) => m !== undefined);
  return { ...sec, blocks: blocks.map((x) => (x.kind === "chart" && !x.meta && meta ? { ...x, meta } : x)) };
}
