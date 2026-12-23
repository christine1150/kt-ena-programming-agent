// 편성 전략 점검 — "시작 시각 변경 + 주요 경쟁작 편성" 구간의 보고서형 결과(사용자 지시 2026-12-23).
// 기본 화면: 핵심 결론 → 변경 전후 비교표 → 실제 방송 시각 운영 결과 → 경쟁작 편성 이후 성과 → 종합 평가·한계.
// 나머지(회차별 시각·중복, 주차·요일·구간별, 경쟁작 회차별, 기타 통계)는 details로 보내 "상세 분석 보기"에서 편다.
// 값은 DB 회차 값 그대로 받고 여기서는 평균·차이·겹친 시간만 계산한다(LLM 없음). 표본이 6회뿐이라 인과는 단정하지 않는다.
import { clockText, clockTextKo, compareAirtime, durationText, durationWeightedRating, spanSeconds, statsOf, type AirtimePair } from "./airtimeCompare";
import type { OurEpisodePoint, RivalPoint, StrategyPhase, StrategyReviewPlan, StrategyRival } from "./strategyReviewPlans";

export interface StrategyTable {
  title: string;
  columns: string[];
  rows: string[][];
  /** 평균 등 마지막 강조 행 */
  foot?: string[];
  notes?: string[];
}

export interface StrategyTimelineRow {
  label: string;
  /** 방송일 기준 초 */
  ours: [number, number];
  rival: [number, number][];
}

export interface StrategyDetail {
  title: string;
  lines?: string[];
  table?: StrategyTable;
  timeline?: { ourLabel: string; rivalLabel: string; rows: StrategyTimelineRow[] };
}

export interface StrategyReport {
  /** 머리말 — "7~12회 | 방송 시작 시각 5분 조정 | tvN <두번째 시그널> 대응" */
  tags: string[];
  conclusion: string[];
  beforeAfter: StrategyTable;
  operation: string[];
  competition: string[];
  overall: string[];
  limits: string[];
  details: StrategyDetail[];
}

export interface AirtimeReportInput {
  plan: StrategyReviewPlan;
  phase: StrategyPhase;
  /** 변경 전(전체) / 경쟁작 직전 드라마 방영 중 / 그 뒤 공백 구간 / 변경 후 */
  before: OurEpisodePoint[];
  segA: OurEpisodePoint[];
  segB: OurEpisodePoint[];
  after: OurEpisodePoint[];
  epOf: (date: string) => number;
  headRival: StrategyRival;
  leadRival: StrategyRival | null;
  head: RivalPoint[];
  lead: RivalPoint[];
  rivalChannelSlot: RivalPoint[];
  /** 분당 시청률이 있는 우리 본방 날짜 */
  minuteDataDates: string[];
}

/** 증감이 이 폭(%) 안이면 "유사한 수준"으로 쓴다 — 기존 점검 문구가 쓰던 기준 그대로 */
const SIMILAR_PCT = 5;
const DOW_KO = "일월화수목금토";

const mean = (xs: (number | null | undefined)[]): number | null => {
  const v = xs.filter((x): x is number => x !== null && x !== undefined && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const pct = (to: number | null, from: number | null): number | null => (to === null || from === null || from === 0 ? null : ((to - from) / from) * 100);
const r3 = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toFixed(3)}%`);
const r1 = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toFixed(1)}%`);
const arrow = (v: number | null) => (v === null ? "—" : `${v >= 0 ? "▲" : "▼"} ${Math.abs(v).toFixed(1)}%`);
const arrowPp = (v: number | null) => (v === null ? "—" : `${v >= 0 ? "▲" : "▼"} ${Math.abs(v).toFixed(1)}%p`);
const arrowSec = (sec: number, later: string, earlier: string) => (Math.round(sec) === 0 ? "변동 없음" : `${durationText(sec)} ${sec > 0 ? later : earlier}`);
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** 연속이면 "1~3회", 아니면 "1회·4회" */
const epsText = (eps: number[]) => (eps.every((e, i) => i === 0 || e === eps[i - 1] + 1) ? range(eps) : eps.map((e) => `${e}회`).join("·"));
/** 길이 표기 + 조사 "(으)로" — "55분 31초로" / "57분으로" */
const byDuration = (sec: number) => `${durationText(sec)}${durationText(sec).endsWith("분") ? "으로" : "로"}`;
const range = (eps: number[]) => (eps.length === 0 ? "" : eps.length === 1 ? `${eps[0]}회` : `${eps[0]}~${eps[eps.length - 1]}회`);
const startSec = (p: { start: string; end: string | null }) => spanSeconds({ start: p.start, end: p.end ?? p.start })![0];
const endSec = (p: { start: string; end: string | null }) => (p.end ? spanSeconds(p)![1] : null);

/** "0.963%에서 0.946%로 1.8% 하락" */
function moved(from: number | null, to: number | null): string {
  const c = pct(to, from);
  if (c === null) return `${r3(from)}에서 ${r3(to)}`;
  return `${r3(from)}에서 ${r3(to)}로 ${Math.abs(c).toFixed(1)}% ${c >= 0 ? "상승" : "하락"}`;
}
type Direction = "similar" | "up" | "down";
const directionOf = (c: number | null): Direction => (c === null || Math.abs(c) < SIMILAR_PCT ? "similar" : c > 0 ? "up" : "down");

export function rivalPartsOf(r: RivalPoint) {
  return [{ start: r.start, end: r.end, rating: r.rating }, ...(r.extra ?? []).map((e) => ({ start: e.start, end: e.end, rating: e.rating }))].sort((a, b) => startSec(a) - startSec(b));
}

export interface EpisodeAirtime {
  p: OurEpisodePoint;
  h: RivalPoint;
  ep: number;
  hep: number;
  a: AirtimePair;
}

/** 우리 본방과 같은 날 경쟁작 본방을 짝지어 실제 방송시간을 비교한다 */
export function pairAirtimes(after: OurEpisodePoint[], head: RivalPoint[], epOf: (d: string) => number): EpisodeAirtime[] {
  return after.flatMap((p) => {
    const i = head.findIndex((x) => x.date === p.date);
    if (i < 0) return [];
    const a = compareAirtime(p, rivalPartsOf(head[i]));
    return a ? [{ p, h: head[i], ep: epOf(p.date), hep: i + 1, a }] : [];
  });
}

export function buildAirtimeReport(input: AirtimeReportInput): StrategyReport | null {
  const { plan, phase, before, segA, segB, after, epOf, headRival, head, lead, leadRival, rivalChannelSlot } = input;
  if (before.length === 0 || after.length === 0) return null;
  const our = plan.shortName;
  const rivalName = headRival.label.replace(/^\S+\s+/, ""); // "tvN <두번째 시그널>" → "<두번째 시그널>"
  const rivalCh = headRival.competitorName;
  const bLabel = range(before.map((p) => epOf(p.date)));
  const aLabel = range(after.map((p) => epOf(p.date)));
  const pairs = pairAirtimes(after, head, epOf);

  // ── 시각 통계(초) ──
  const bs = statsOf(before.map(startSec))!;
  const as = statsOf(after.map(startSec))!;
  const be = statsOf(before.map(endSec).filter((v): v is number => v !== null));
  const ae = statsOf(after.map(endSec).filter((v): v is number => v !== null));
  const lenOf = (xs: OurEpisodePoint[]) => statsOf(xs.flatMap((p) => (p.end ? [spanSeconds(p)![1] - spanSeconds(p)![0]] : [])));
  const bl = lenOf(before);
  const al = lenOf(after);
  const advance = bs.mean - as.mean; // 양수 = 앞당김
  const prevPlanned = plan.phases.find((x) => x.plannedStart !== phase.plannedStart)?.plannedStart ?? phase.plannedStart;
  const plannedAdvance = toPlan(prevPlanned) - toPlan(phase.plannedStart);
  const plannedLead = headRival.plannedStart ? toPlan(headRival.plannedStart) - toPlan(phase.plannedStart) : null;
  const leads = pairs.map((x) => x.a.leadSec);
  const leadStat = statsOf(leads);
  const overlapStat = statsOf(pairs.map((x) => x.a.overlapSec));
  const metLead = plannedLead !== null ? pairs.filter((x) => x.a.leadSec >= plannedLead) : [];
  const shortLead = plannedLead !== null ? pairs.filter((x) => x.a.leadSec > 0 && x.a.leadSec < plannedLead) : [];
  const notAhead = pairs.filter((x) => x.a.leadSec <= 0);

  // ── 성과 ──
  const perf = (seg: OurEpisodePoint[]) => ({ p: mean(seg.map((x) => x.p2049)), h: mean(seg.map((x) => x.household)), s: mean(seg.map((x) => x.share2049)) });
  const B = perf(before);
  const C = perf(after);
  const dP = pct(C.p, B.p);
  const dH = pct(C.h, B.h);
  const dSpp = C.s !== null && B.s !== null ? C.s - B.s : null;
  const ratingDir = directionOf(dP);
  const shareDir = directionOf(pct(C.s, B.s));

  const ratingVerdict = (tail: string) => (ratingDir === "similar" ? `변경 전과 유사한 수준을 기록${tail}` : `변경 전 평균보다 ${ratingDir === "up" ? "높은" : "낮은"} 수준을 기록${tail}`);

  // ① 핵심 결론
  const avgWord = after.length > 1 ? "평균 " : "";
  const conclusion: string[] = [];
  conclusion.push(
    pairs.length > 0 && leadStat
      ? `${aLabel} 방송은 ${avgWord}${clockTextKo(as.mean)}에 시작해 변경 전보다 ${arrowSec(advance, "앞당겨졌고", "늦어졌고")}, ${rivalName}보다 ${avgWord}${durationText(leadStat.mean)} ${leadStat.mean >= 0 ? "먼저" : "늦게"} 방송을 시작함.`
      : `${aLabel} 방송은 평균 ${clockTextKo(as.mean)}에 시작해 변경 전보다 ${arrowSec(advance, "앞당겨짐", "늦어짐")}.`
  );
  conclusion.push(
    `수도권 2049 ${avgWord}시청률은 ${r3(C.p)}로 ${ratingVerdict(dSpp === null ? "함" : ratingDir === shareDir || (ratingDir === "similar" && shareDir === "similar") ? "했으며" : "했으나")}${
      dSpp === null ? "" : `, 2049 점유율은 ${Math.abs(dSpp).toFixed(1)}%p ${dSpp >= 0 ? "상승함" : "하락함"}`
    }.`
  );

  // ② 변경 전후 비교표
  const beforeAfter: StrategyTable = {
    title: "편성 변경 전후 비교",
    columns: ["구분", `변경 전 ${bLabel}`, `변경 후 ${aLabel}`, "차이"],
    rows: [
      ["평균 시작 시각", clockText(bs.mean), clockText(as.mean), arrowSec(advance, "앞당김", "늦춤")],
      ["평균 종료 시각", be ? clockText(be.mean) : "—", ae ? clockText(ae.mean) : "—", be && ae ? arrowSec(be.mean - ae.mean, "앞당김", "늦춤") : "—"],
      ["평균 방송시간", bl ? durationText(bl.mean) : "—", al ? durationText(al.mean) : "—", bl && al ? arrowSec(al.mean - bl.mean, "증가", "감소") : "—"],
      ["수도권 2049 시청률", r3(B.p), r3(C.p), arrow(dP)],
      ["가구 시청률", r3(B.h), r3(C.h), arrow(dH)],
      ["2049 점유율", r1(B.s), r1(C.s), arrowPp(dSpp)],
    ],
    notes: ["시각은 닐슨 본방 기록의 실제 시작·종료 시각 기준. 시청률 차이는 증감률(%), 점유율 차이는 %p."],
  };

  // ③ 편성 실행 결과
  const operation: string[] = [];
  operation.push(
    `${epOf(after[0].date)}회부터 평균 방송 시작 시각을 ${clockTextKo(bs.mean)}에서 ${clockTextKo(as.mean)}로 ${durationText(advance)} ${advance >= 0 ? "앞당김" : "늦춤"}${
      plannedAdvance !== 0 ? `(계획 ${durationText(plannedAdvance)} 대비 ${Math.round(advance - plannedAdvance) === 0 ? "일치" : `${durationText(advance - plannedAdvance)} ${advance > plannedAdvance ? "더 이름" : "덜 이름"}`})` : ""
    }.`
  );
  if (leadStat && plannedLead !== null) {
    operation.push(
      `${rivalName}보다 ${avgWord}${durationText(leadStat.mean)}${pairs.length > 1 ? `(최소 ${durationText(leadStat.min)}, 최대 ${durationText(leadStat.max)})` : ""} ${leadStat.mean >= 0 ? "먼저" : "늦게"} 방송을 시작했으며, ${pairs.length > 1 ? (metLead.length === pairs.length ? `${pairs.length}회 모두 ` : metLead.length > 0 ? `총 ${pairs.length}회 중 ${metLead.length}회에서 ` : "") : ""}계획했던 ${durationText(plannedLead)} 이상의 선행 방송 시간을 ${metLead.length > 0 ? "확보함" : "확보하지 못함"}.` +
        (shortLead.length ? ` ${shortLead.map((x) => `${x.ep}회(${md(x.p.date)}) ${durationText(x.a.leadSec)}`).join(", ")}는 ${durationText(plannedLead)}에 미치지 못함.` : "") +
        (notAhead.length ? ` ${notAhead.map((x) => `${x.ep}회(${md(x.p.date)})`).join(", ")}는 동시 또는 늦게 시작함.` : "")
    );
  } else if (pairs.length === 0) {
    operation.push(`${headRival.label} 본방 기록이 경쟁채널 자료에 없어 선행·중복 시간은 확인하기 어려움.`);
  }
  if (overlapStat) {
    const ourPct = mean(pairs.map((x) => x.a.overlapOfOursPct))!;
    operation.push(`두 프로그램이 동시에 방송된 시간은 ${avgWord}${byDuration(overlapStat.mean)}, ${our} 방송시간의 ${ourPct.toFixed(0)}%에 해당함.`);
  }

  // ④ 경쟁작 편성 이후 성과
  const competition: string[] = [];
  competition.push(
    `수도권 2049 평균 시청률은 ${moved(B.p, C.p)}${ratingDir === "similar" ? "해 변경 전과 유사한 수준을 기록함" : "함"}.` +
      (dSpp !== null ? ` ${ratingDir !== shareDir ? "다만 " : ""}2049 점유율은 ${r1(B.s)}에서 ${r1(C.s)}로 ${Math.abs(dSpp).toFixed(1)}%p ${dSpp >= 0 ? "상승" : "하락"}함.` : "") +
      (dH !== null ? ` 가구 시청률은 ${moved(B.h, C.h)}함.` : "")
  );
  const facing = (seg: OurEpisodePoint[]) =>
    seg.map((p) => {
      const cand = rivalChannelSlot
        .filter((x) => x.date === p.date)
        .map((x) => ({ x, o: compareAirtime(p, [{ start: x.start, end: x.end }])?.overlapSec ?? 0 }))
        .filter((c) => c.o > 0)
        .sort((m, n) => n.o - m.o)[0];
      return cand ? { p, x: cand.x, o: cand.o } : null;
    });
  const faceB = facing(before).filter((v): v is NonNullable<typeof v> => v !== null);
  const faceC = facing(after).filter((v): v is NonNullable<typeof v> => v !== null);
  const fB = mean(faceB.map((f) => f.x.rating));
  const fC = mean(faceC.map((f) => f.x.rating));
  if (fB !== null && fC !== null && faceB.length === before.length) {
    competition.push(`같은 시간대 ${rivalCh} 편성의 수도권 2049 평균은 변경 전 ${r3(fB)}에서 변경 후 ${r3(fC)}로 ${fC >= fB ? "높아짐" : "낮아짐"}.`);
  }
  const dowRows = [1, 2, 3, 4, 5, 6, 0].flatMap((d) => {
    const b = before.filter((p) => dow(p.date) === d);
    const c = after.filter((p) => dow(p.date) === d);
    return b.length && c.length ? [{ d, b, c, change: pct(perf(c).p, perf(b).p) }] : [];
  });
  if (dowRows.length > 0) {
    const say = (x: (typeof dowRows)[number]) => `${DOW_KO[x.d]}요일은 변경 전 대비 ${Math.abs(x.change ?? 0).toFixed(1)}% ${(x.change ?? 0) >= 0 ? "상승" : "하락"}`;
    const mixed = dowRows.length === 2 && Math.sign(dowRows[0].change ?? 0) !== Math.sign(dowRows[1].change ?? 0);
    competition.push(mixed ? `${say(dowRows[0])}한 반면, ${say(dowRows[1]).replace("변경 전 대비 ", "")}해 요일별 성과에 차이가 나타남.` : `${dowRows.map(say).join(", ")}함.`);
  }

  // ⑤ 종합 평가·한계
  const overall: string[] = [];
  const ratingClause =
    ratingDir === "similar" ? "핵심 타깃 시청률은 변경 전과 유사한 수준을 기록" : ratingDir === "up" ? "핵심 타깃 시청률은 변경 전보다 높은 수준을 기록" : "핵심 타깃 시청률은 변경 전보다 낮은 수준을 기록";
  const shareClause = shareDir === "similar" ? "동시간대 점유율도 유사함" : `동시간대 점유율은 ${shareDir === "up" ? "상승함" : "하락함"}`;
  overall.push(`주요 경쟁작 편성 이후 ${dSpp === null ? `${ratingClause}함` : `${ratingClause}${ratingDir === shareDir ? "했으며" : "했으나"}, ${shareClause}`}.`);
  if (pairs.length > 0) {
    overall.push(
      notAhead.length === 0
        ? `${after.every((p) => Math.abs(startSec(p) - toPlan(phase.plannedStart)) <= 60) ? `방송 시작 시각은 계획(${phase.plannedStart})에 맞춰 운영됐고` : `일부 회차는 계획(${phase.plannedStart})과 1분 넘게 차이 났으나`}, 경쟁작보다 먼저 시작하는 편성은 ${pairs.length > 1 ? `${pairs.length}회 모두 유지됨` : "계획대로 이뤄짐"}.`
        : `경쟁작보다 먼저 시작한 회차는 ${pairs.length}회 중 ${pairs.length - notAhead.length}회임.`
    );
  }
  overall.push("방송 시작 시각 조정이 시청률에 미친 직접적인 효과는 추가 분석이 필요함.");

  const minuteAfter = after.filter((p) => input.minuteDataDates.includes(p.date));
  const minuteBefore = before.filter((p) => input.minuteDataDates.includes(p.date));
  const limits: string[] = [];
  limits.push(
    minuteAfter.length === 0
      ? `실제 방송 시각 변경은 확인되나, 방송 초반 시청자 이탈 여부는 분당 시청률 자료가 없어 확인하기 어려움${minuteBefore.length ? `(변경 전 ${epsText(minuteBefore.map((p) => epOf(p.date)))} 자료만 있어 전후 비교 불가)` : ""}.`
      : `분당 시청률은 변경 후 ${after.length}회 중 ${minuteAfter.length}회(${epsText(minuteAfter.map((p) => epOf(p.date)))})만 있어 방송 초반 흐름은 해당 회차에 한해 확인 가능함.`
  );
  limits.push(`변경 후 표본이 ${after.length}회로 적고 같은 기간 ${prevPlanned}에 시작한 비교 편성이 없어, 시각 조정의 효과를 다른 요인과 분리하기 어려움.`);

  // ── 상세 분석 ──
  const details: StrategyDetail[] = [];
  if (pairs.length > 0 && leadStat && overlapStat) {
    details.push({
      title: "경쟁작 실제 방송시간 비교",
      timeline: {
        ourLabel: our,
        rivalLabel: rivalName,
        rows: pairs.map((x) => ({ label: `${md(x.p.date)} ${x.ep}회`, ours: [x.a.ourStart, x.a.ourEnd], rival: rivalPartsOf(x.h).flatMap((r) => (r.end ? [spanSeconds(r)!] : [])) })),
      },
      table: {
        title: "회차별 실제 시작·종료 시각",
        columns: ["방영일", `${our} 회차`, `${our} 실제`, `${rivalName} 실제`, "선행 시간", "중복 시간"],
        rows: pairs.map((x) => [
          `${md(x.p.date)}(${DOW_KO[dow(x.p.date)]})`,
          `${x.ep}회`,
          `${x.p.start}~${x.p.end ?? "—"}`,
          `${x.hep}회 ${rivalPartsOf(x.h).map((r) => `${r.start}~${r.end ?? "—"}`).join(" / ")}`,
          x.a.leadSec === 0 ? "동시" : `${durationText(x.a.leadSec)}${x.a.leadSec < 0 ? " 늦음" : ""}`,
          durationText(x.a.overlapSec),
        ]),
        foot: ["평균", "", `${clockText(as.mean)}~${ae ? clockText(ae.mean) : "—"}`, `${clockText(mean(pairs.map((x) => x.a.rivalStart))!)}~${clockText(mean(pairs.map((x) => x.a.rivalEnd))!)}`, durationText(leadStat.mean), durationText(overlapStat.mean)],
        notes: pairs.filter((x) => x.a.rivalParts > 1).map((x) => `${rivalName} ${x.hep}회(${md(x.p.date)})는 두 부분으로 나뉘어 방송됨. 시작은 1부, 종료는 2부 시각이며 중복 시간은 실제 방송된 구간만 더함(중간 공백 ${durationText(x.a.rivalEnd - x.a.rivalStart - x.a.rivalDurationSec)} 제외).`),
      },
    });
    details.push({
      title: "중복·단독 방송시간",
      table: {
        title: "두 프로그램 간 중복·단독 방송시간",
        columns: ["회차", `${our} 중 중복 비율`, `${rivalName} 중 중복 비율`, "경쟁작 종료 시각", `경쟁작 시작 전 ${our} 단독`, `경쟁작 종료 후 ${our} 단독`, `${our} 종료 후 경쟁작 단독`],
        rows: pairs.map((x) => [
          `${x.ep}회`,
          `${x.a.overlapOfOursPct.toFixed(1)}%`,
          `${x.a.overlapOfRivalPct.toFixed(1)}%`,
          x.a.endDiffSec === 0 ? "동시 종료" : `${durationText(x.a.endDiffSec)} ${x.a.endDiffSec > 0 ? "늦음" : "빠름"}`,
          durationText(x.a.oursBeforeSec),
          durationText(x.a.oursAfterSec),
          durationText(x.a.rivalAfterSec),
        ]),
        notes: [
          "'단독'은 두 프로그램만 비교한 값이며, 다른 채널의 편성은 포함하지 않음.",
          ...pairs.filter((x) => x.a.oursGapSec > 0).map((x) => `${x.ep}회는 경쟁작 1·2부 사이 공백에도 ${durationText(x.a.oursGapSec)} 동안 ${our}만 방송됨.`),
        ],
      },
    });
  }

  // 시작 시각 분포
  const rivalStarts = pairs.map((x) => ({ date: x.p.date, s: x.a.rivalStart }));
  const rivalSpread = rivalStarts.length ? Math.max(...rivalStarts.map((x) => x.s)) - Math.min(...rivalStarts.map((x) => x.s)) : 0;
  const startRow = (label: string, xs: { date: string; s: number }[]) => {
    const st = statsOf(xs.map((x) => x.s))!;
    const by = (d: number) => mean(xs.filter((x) => dow(x.date) === d).map((x) => x.s));
    return [label, clockText(st.mean), clockText(st.median), clockText(st.min), clockText(st.max), ...plan.weekdays.map((d) => (by(d) === null ? "—" : clockText(by(d)!)))];
  };
  const asPoints = (seg: OurEpisodePoint[]) => seg.map((p) => ({ date: p.date, s: startSec(p) }));
  details.push({
    title: "시작 시각 분포",
    lines:
      rivalStarts.length > 0 && headRival.plannedStart
        ? [
            `${rivalName} 평균 시작 시각은 ${clockTextKo(mean(rivalStarts.map((x) => x.s))!)}로, 편성 시각 ${headRival.plannedStart}과의 차이는 ${durationText(mean(rivalStarts.map((x) => x.s))! - toPlan(headRival.plannedStart))}임.${rivalStarts.length > 1 ? ` 회차 간 시작 시각 차이는 최대 ${byDuration(rivalSpread)}, ${rivalSpread <= 60 ? "편성 시각을 옮긴 회차는 확인되지 않음" : "회차별 시작 시각에 차이가 있음"}.` : ""}`,
          ]
        : undefined,
    table: {
      title: "실제 시작 시각",
      columns: ["구분", "평균", "중앙값", "가장 이른 시각", "가장 늦은 시각", ...plan.weekdays.map((d) => `${DOW_KO[d]}요일 평균`)],
      rows: [startRow(`${our} 변경 전 ${bLabel}`, asPoints(before)), startRow(`${our} 변경 후 ${aLabel}`, asPoints(after)), ...(rivalStarts.length ? [startRow(rivalName, rivalStarts)] : [])],
    },
  });

  // 주차별(월요일 시작)
  const weekKey = (d: string) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return t.toISOString().slice(0, 10);
  };
  const weeks = [...new Set(after.map((p) => weekKey(p.date)))].map((w) => after.filter((p) => weekKey(p.date) === w));
  const a14 = segA.length ? perf(segA).p : null;
  const last2 = before.slice(-2);
  const firstWeek = weeks[0];
  const fw = perf(firstWeek).p;
  const versus = (v: number | null, base: number | null, name: string, last: boolean) => {
    const c = pct(v, base);
    return c === null ? null : `${name} ${r3(base)}보다 ${Math.abs(c).toFixed(1)}% ${c >= 0 ? (last ? "높음" : "높고") : last ? "낮음" : "낮고"}`;
  };
  const pairOf = (d: string) => pairs.find((x) => x.p.date === d);
  details.push({
    title: "주차별 비교",
    lines: [
      `변경 첫 주(${range(firstWeek.map((p) => epOf(p.date)))}) 수도권 2049 평균은 ${r3(fw)}로, ${[segA.length ? versus(fw, a14, `${range(segA.map((p) => epOf(p.date)))} 평균`, false) : null, versus(fw, perf(last2).p, `직전 ${range(last2.map((p) => epOf(p.date)))} 평균`, true)].filter(Boolean).join(", ")}.`,
    ],
    table: {
      title: "변경 후 주차별 운영·성과",
      columns: ["주차", "회차", `${our} 평균 시작`, "평균 선행 시간", "평균 중복 시간", "수도권 2049", "가구", `${rivalName} 2049`],
      rows: weeks.map((w, i) => {
        const wp = w.map((p) => pairOf(p.date)).filter((x): x is EpisodeAirtime => !!x);
        return [
          `${i + 1}주차(${md(w[0].date)}~)`,
          range(w.map((p) => epOf(p.date))),
          clockText(mean(w.map(startSec))!),
          wp.length ? durationText(mean(wp.map((x) => x.a.leadSec))!) : "—",
          wp.length ? durationText(mean(wp.map((x) => x.a.overlapSec))!) : "—",
          r3(perf(w).p),
          r3(perf(w).h),
          wp.length ? r3(mean(wp.map((x) => x.h.rating))) : "—",
        ];
      }),
    },
  });

  if (dowRows.length > 0) {
    details.push({
      title: "요일별 비교",
      table: {
        title: "같은 요일끼리 변경 전후 비교",
        columns: ["요일", "평균 시작(전 → 후)", "수도권 2049(전 → 후)", "가구(전 → 후)", "2049 점유율(전 → 후)", "평균 선행 시간"],
        rows: dowRows.map(({ d, b, c, change }) => {
          const pb = perf(b);
          const pc = perf(c);
          const wp = c.map((p) => pairOf(p.date)).filter((x): x is EpisodeAirtime => !!x);
          return [
            `${DOW_KO[d]}요일(${b.length}회 → ${c.length}회)`,
            `${clockText(mean(b.map(startSec))!)} → ${clockText(mean(c.map(startSec))!)}`,
            `${r3(pb.p)} → ${r3(pc.p)} (${arrow(change)})`,
            `${r3(pb.h)} → ${r3(pc.h)} (${arrow(pct(pc.h, pb.h))})`,
            pb.s !== null && pc.s !== null ? `${r1(pb.s)} → ${r1(pc.s)} (${arrowPp(pc.s - pb.s)})` : "—",
            wp.length ? durationText(mean(wp.map((x) => x.a.leadSec))!) : "—",
          ];
        }),
      },
    });
  }

  // 구간별 — 직전 드라마 방영 중 / 공백 / 변경 후. 경쟁 강도는 '그 드라마의 평균 시청률'이 아니라 실제로 겹친 편성으로 본다
  if (segA.length > 0 && segB.length > 0 && leadRival) {
    const leadName = leadRival.label.replace(/^\S+\s+/, "");
    const leadOverlap = segA.map((p) => {
      const g = lead.find((x) => x.date === p.date);
      return g ? (compareAirtime(p, rivalPartsOf(g))?.overlapSec ?? 0) : 0;
    });
    const seg = (s: OurEpisodePoint[], name: string) => {
      const v = perf(s);
      const f = facing(s).filter((x): x is NonNullable<typeof x> => x !== null);
      return [name, clockText(mean(s.map(startSec))!), r3(v.p), r3(v.h), r1(v.s), f.length ? r3(mean(f.map((x) => x.x.rating))) : "—", f.length ? durationText(mean(f.map((x) => x.o))!) : "—"];
    };
    const A = perf(segA);
    const BB = perf(segB);
    details.push({
      title: `${leadName} 종영 전후·변경 후 구간 비교`,
      lines: [
        `변경 후 수도권 2049 평균 ${r3(C.p)}는 ${leadName} 방영 기간(${range(segA.map((p) => epOf(p.date)))}) 평균 ${r3(A.p)}보다 ${Math.abs(pct(C.p, A.p) ?? 0).toFixed(1)}% ${(pct(C.p, A.p) ?? 0) >= 0 ? "높고" : "낮고"}, 종영 후 공백 기간(${range(segB.map((p) => epOf(p.date)))}) 평균 ${r3(BB.p)}보다 ${Math.abs(pct(C.p, BB.p) ?? 0).toFixed(1)}% ${(pct(C.p, BB.p) ?? 0) >= 0 ? "높음" : "낮음"}.`,
        Math.max(...leadOverlap) === 0
          ? `${leadName}은 ${our} 시작 전에 종료돼 실제 중복 시간은 없음. 두 경쟁작의 평균 시청률만으로 경쟁 강도를 비교하기 어려워, 같은 시간대에 실제로 겹친 ${rivalCh} 편성을 함께 표시함.`
          : `${leadName}과의 실제 중복 시간은 평균 ${durationText(mean(leadOverlap) ?? 0)}임.`,
      ],
      table: {
        title: "구간별 비교",
        columns: ["구간", "평균 시작", "수도권 2049", "가구", "2049 점유율", `겹친 ${rivalCh} 편성 2049`, "평균 중복 시간"],
        rows: [seg(segA, `${range(segA.map((p) => epOf(p.date)))} · ${leadName} 방영`), seg(segB, `${range(segB.map((p) => epOf(p.date)))} · 공백`), seg(after, `${aLabel} · ${rivalName} 방영`)],
        notes: [`겹친 ${rivalCh} 편성은 회차마다 중복 시간이 가장 긴 프로그램 1편 기준(${rivalName} 1회는 1부).`, ...(segB.length <= 3 ? [`${range(segB.map((p) => epOf(p.date)))}는 표본이 ${segB.length}회뿐이라 비교 기준으로 쓸 때 주의 필요.`] : [])],
      },
    });
  }

  if (head.length > 0) {
    const whole = head.map((h) => durationWeightedRating(rivalPartsOf(h)));
    details.push({
      title: "경쟁작 회차별 시청률",
      table: {
        title: `${headRival.label} 본방 성적`,
        columns: ["방영일", "회차", "2049", "2049 점유율", "가구", `${our} 2049`, `${our} ÷ 경쟁작`],
        rows: head.map((h, i) => {
          const x = pairOf(h.date);
          return [
            md(h.date),
            `${i + 1}회${h.extra?.length ? "(1부)" : ""}`,
            r3(h.rating),
            r1(h.share),
            r3(h.household),
            x ? r3(x.p.p2049) : "—",
            x && h.rating && x.p.p2049 !== null ? `${((x.p.p2049 / h.rating) * 100).toFixed(0)}%` : "—",
          ];
        }),
        foot: ["평균", "", r3(mean(head.map((h) => h.rating))), r1(mean(head.map((h) => h.share))), r3(mean(head.map((h) => h.household))), r3(mean(pairs.map((x) => x.p.p2049))), ""],
        notes: head.flatMap((h, i) =>
          h.extra?.length
            ? [`${i + 1}회는 ${our}와 겹친 1부 값이며, 2부는 ${h.extra.map((e) => `${e.start.slice(0, 5)}~${e.end?.slice(0, 5) ?? "—"} ${r3(e.rating)}`).join(", ")}. 1·2부를 방송시간으로 가중한 회차 전체 값은 ${r3(whole[i])}${head.length > 1 ? `(이 기준 ${head.length}회 평균 ${r3(mean(whole))})` : ""}.`]
            : []
        ),
      },
    });
  }

  // 시각과 성과의 관련 — 표본이 적어 관찰 사실만
  const related: string[] = [];
  const rated = pairs.filter((x) => x.p.p2049 !== null);
  if (rated.length >= 3 && leadStat) {
    const best = rated.reduce((m, x) => (x.p.p2049! > m.p.p2049! ? x : m));
    const worst = rated.reduce((m, x) => (x.p.p2049! < m.p.p2049! ? x : m));
    related.push(
      `변경 후 최고 회차는 ${best.ep}회 ${r3(best.p.p2049)}(${best.p.start} 시작, 선행 ${durationText(best.a.leadSec)}), 최저 회차는 ${worst.ep}회 ${r3(worst.p.p2049)}(${worst.p.start} 시작, 선행 ${durationText(worst.a.leadSec)})임.`
    );
    const spread = leadStat.max - leadStat.min;
    related.push(
      spread <= 60
        ? `회차별 선행 시간 차이가 최대 ${durationText(spread)}에 불과해, 선행 시간과 회차별 성과의 관련성은 이 자료로 판단하기 어려움.`
        : `회차별 선행 시간 차이는 최대 ${durationText(spread)}이나 표본이 ${rated.length}회로 적어 성과와의 관련성은 참고 수준임.`
    );
    const ov = rated.filter((x) => overlapStat && Math.abs(x.a.overlapSec - overlapStat.median) > 300);
    if (ov.length > 0) related.push(`중복 시간이 다른 회차와 5분 이상 차이 나는 회차는 ${ov.map((x) => `${x.ep}회(${durationText(x.a.overlapSec)})`).join(", ")}뿐이라, 중복 시간에 따른 성과 차이도 판단하기 어려움.`);
  }
  if (rated.length >= 5) {
    const xs = rated.map((x) => x.p.p2049!);
    const ys = rated.map((x) => x.h.rating ?? NaN);
    const c = correlation(xs, ys);
    if (c !== null) related.push(`${our}와 ${rivalName}의 회차별 2049 상관계수는 ${c.toFixed(2)}(${rated.length}회, 참고용)로, 한쪽이 오를 때 다른 쪽이 내리는 양상은 ${c <= -0.4 ? "일부 나타남" : "확인되지 않음"}. 이 값만으로 두 프로그램 간 시청자 이동 여부를 판단할 수 없음.`);
  }
  if (related.length > 0) details.push({ title: "방송 시각과 성과의 관련", lines: related });

  // 기타 통계 — 전체 시청량(환산)
  const withShare = (s: OurEpisodePoint[]) => s.filter((p) => p.p2049 !== null && p.share2049 != null && p.share2049 > 0);
  const volume = (s: OurEpisodePoint[]) => mean(withShare(s).map((p) => (p.p2049! / p.share2049!) * 100));
  const vB = volume(before);
  const vC = volume(after);
  if (vB !== null && vC !== null) {
    details.push({
      title: "전체 시청량(환산)",
      lines: [
        `시청률을 점유율로 나눠 환산한 같은 시간대 2049 전체 시청량은 변경 전 ${r1(vB)}에서 변경 후 ${r1(vC)}로 ${Math.abs(pct(vC, vB) ?? 0).toFixed(1)}% ${(pct(vC, vB) ?? 0) >= 0 ? "증가" : "감소"}함. 시청률 변화보다 점유율 변화가 큰 것은 이 시간대 전체 시청량이 함께 달라졌기 때문임(환산 값, 참고용).`,
      ],
    });
  }

  const tags = [aLabel, `방송 시작 시각 ${durationText(plannedAdvance)} 조정`, `${headRival.label} 대응`];
  return { tags, conclusion, beforeAfter, operation, competition, overall, limits, details };
}

const toPlan = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return h * 3600 + (m || 0) * 60;
};

function correlation(xs: number[], ys: number[]): number | null {
  if (xs.some((v) => !Number.isFinite(v)) || ys.some((v) => !Number.isFinite(v))) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const syy = ys.reduce((s, y) => s + (y - my) ** 2, 0);
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}
