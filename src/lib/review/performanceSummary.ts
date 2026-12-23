// 주요 콘텐츠 리뷰 "핵심 요약" 문장(사용자 지시 2026-12-23: 채널별 핵심 타깃을 먼저 보고, 결론부터 간결한 보고서체로).
// 순수 함수 — DB가 내려준 본방 회차 값에서 전회 대비·연속 등락·자체 최고/최저·평균 대비·동시간대 순위만 계산한다(LLM 없음).
// 원칙
// - 성과 수준(평균 대비·순위), 추세(연속 상승/하락), 통계적 변동성(한 회 등락의 흔들림)은 서로 다른 말이다. 변동 범위 안이라는 이유로 "안정적"이라고 쓰지 않는다.
// - 한 회만 떨어진 것은 추세로 부르지 않고, 2회 이상 이어진 하락은 통상 변동으로 줄여 말하지 않는다.
// - 이력이 첫 회부터 있을 때만 "자체 최고·최저", 아니면 "최근 N회 중"이라고 쓴다.
import { formatRating } from "@/lib/audienceReport/format";

export interface EpisodeValue {
  date: string;
  rating: number;
}

export interface SeriesTrend {
  n: number;
  /** 첫 회부터 빠짐없이 있는 이력인지 */
  fullHistory: boolean;
  current: number;
  prior: number | null;
  changePct: number | null;
  /** 오늘까지 이어진 연속 상승(+)·하락(−) 횟수 — 1은 직전 회차와의 등락 한 번 */
  streak: number;
  /** 연속 등락이 시작된 기준 회차(1부터, 전체 이력일 때만 화면에 쓴다) */
  streakFromEp: number;
  isMax: boolean;
  isMin: boolean;
  avg: number;
  /** 평균 대비 % */
  vsAvgPct: number | null;
}

export function analyzeSeries(points: EpisodeValue[], seriesStart: string | null, episodeNumber: number | null): SeriesTrend | null {
  const pts = [...points].filter((p) => Number.isFinite(p.rating) && (!seriesStart || p.date >= seriesStart)).sort((a, b) => a.date.localeCompare(b.date));
  const n = pts.length;
  if (n === 0) return null;
  const v = pts.map((p) => p.rating);
  const current = v[n - 1];
  const prior = n >= 2 ? v[n - 2] : null;
  let streak = 0;
  for (let i = n - 1; i > 0; i--) {
    const d = Math.sign(v[i] - v[i - 1]);
    if (d === 0 || (streak !== 0 && Math.sign(streak) !== d)) break;
    streak += d;
  }
  const others = v.slice(0, n - 1);
  const avg = v.reduce((a, b) => a + b, 0) / n;
  return {
    n,
    fullHistory: episodeNumber !== null ? episodeNumber === n : seriesStart !== null && pts[0].date === seriesStart,
    current,
    prior,
    changePct: prior !== null && prior > 0 ? ((current - prior) / prior) * 100 : null,
    streak,
    streakFromEp: n - Math.abs(streak),
    isMax: n >= 3 && current > Math.max(...others),
    isMin: n >= 3 && current < Math.min(...others),
    avg,
    vsAvgPct: avg > 0 ? ((current - avg) / avg) * 100 : null,
  };
}

/** 종영 결산에 쓰는 비교 값 — 서버가 DB·기준표에서 계산해 준다 */
export interface FinaleFacts {
  totalEpisodes: number;
  /** 같은 자리 전작(전체 회차 평균) */
  predecessor: { label: string; p2049: number | null; household: number | null } | null;
  /** 지난 시즌 대비 비율(%) — 전체 평균과 최종회 */
  season: { label: string; p2049Pct: number | null; householdPct: number | null; finaleP2049Pct: number | null; finaleHouseholdPct: number | null } | null;
}

export interface PerformanceSummaryInput {
  channelCode: string;
  /** 채널의 핵심 타깃 */
  primary: "p2049" | "household";
  p2049: EpisodeValue[];
  household: EpisodeValue[];
  /** 이 작품(시즌)의 첫 방송일 — 그 전 기록(파일럿·재방)이 이력에 섞이지 않게 */
  seriesStart: string | null;
  episodeNumber: number | null;
  /** 핵심 타깃 / 가구 동시간대 순위 */
  targetRank: number | null;
  householdRank: number | null;
  /** 전회 대비 등락이 한 회 단위로는 흔한 크기인지(iptvNoise) — 추세가 없을 때의 단서로만 쓴다 */
  changeWithinNoise: boolean | null;
  slotBaseline: { avgRating: number | null; sampleCount: number } | null;
  finale: FinaleFacts | null;
}

export interface PerformanceSummary {
  kind: "episode" | "finale";
  sentences: string[];
  /** 핵심 타깃 연속 하락 횟수(액션 문구용) */
  declineStreak: number;
  /** 하락이 시작된 기준 회차(첫 회부터의 이력이 있을 때만) */
  declineFromEp: number | null;
  /** 같은 방향으로 이어진 횟수(상승 +, 하락 −) */
  streak: number;
  belowAverage: boolean;
}

const LABEL = { p2049: "수도권 2049", household: "가구" } as const;
/** 평균과의 차이가 이보다 작으면 "유사한 수준" */
const NEAR_PCT = 5;

export function buildPerformanceSummary(input: PerformanceSummaryInput): PerformanceSummary | null {
  const main = analyzeSeries(input.primary === "p2049" ? input.p2049 : input.household, input.seriesStart, input.episodeNumber);
  if (!main) return null;
  const sub = input.primary === "p2049" ? analyzeSeries(input.household, input.seriesStart, input.episodeNumber) : null;
  const f = (v: number) => `${formatRating(v, input.channelCode)}%`;
  const label = LABEL[input.primary];
  const rank = input.targetRank;
  const fin = input.finale;
  const best = main.fullHistory ? "자체 최고치" : `최근 ${main.n}회 중 최고치`;
  const worst = main.fullHistory ? "자체 최저치" : `최근 ${main.n}회 중 최저치`;
  const dirWord = (c: number) => (c >= 0 ? "상승" : "하락");
  const change = main.changePct !== null ? `전회 대비 ${Math.abs(main.changePct).toFixed(1)}% ${dirWord(main.changePct)}` : null;
  const streakN = Math.abs(main.streak);
  const streakText = streakN >= 2 ? `${main.fullHistory ? `${main.streakFromEp}회 이후 ` : ""}${streakN}회 연속 ${main.streak > 0 ? "상승" : "하락"}` : null;
  const record = main.isMin ? worst : main.isMax ? best : null;
  const falling = main.streak <= -2;
  const below = main.vsAvgPct !== null && main.vsAvgPct <= -NEAR_PCT;
  const out: string[] = [];

  // 1) 핵심 타깃 — 연속 등락이 있으면 추세를, 없으면 전회 대비를 먼저 쓴다
  const subject = fin ? `${label} 최종회 시청률은 ${f(main.current)}로` : `${label} 시청률은 ${f(main.current)}로`;
  if (main.current === 0) {
    out.push(`${label} ${fin ? "최종회 " : ""}시청률은 0%를 기록함${rank !== null ? `(동시간대 ${rank}위)` : ""}.`);
  } else if (fin) {
    const move = streakText ?? change;
    const tail = record ? `${record}를 기록함${rank !== null ? `(동시간대 ${rank}위)` : ""}` : rank !== null ? `동시간대 ${rank}위로 종영함` : "종영함";
    out.push(move ? `${subject} ${move}하며 ${tail}.` : `${subject} ${tail}.`);
  } else if (streakText) {
    out.push(record ? `${subject} ${streakText}하며 ${record}를 기록함${rank !== null ? `(동시간대 ${rank}위)` : ""}.` : `${subject} ${streakText}함${rank !== null ? `(동시간대 ${rank}위)` : ""}.`);
  } else if (change) {
    out.push(
      record
        ? `${subject} ${change}하며 ${record}를 기록함${rank !== null ? `(동시간대 ${rank}위)` : ""}.`
        : rank !== null
          ? `${subject} ${change}하며 동시간대 ${rank}위를 기록함.`
          : `${subject} ${change}함.`
    );
  } else {
    out.push(rank !== null ? `${subject} 동시간대 ${rank}위를 기록함.` : `${label} 시청률은 ${f(main.current)}를 기록함.`);
  }

  // 2) 평균 대비 수준 — 종영작은 아래 결산에서 다룬다(지난 시즌·전작 비교가 없을 때만 여기서)
  const hasFinaleCompare = !!fin && (fin.predecessor !== null || fin.season !== null);
  if (main.current > 0 && main.n >= 3 && main.vsAvgPct !== null && !hasFinaleCompare) {
    const base = fin ? `전체 ${main.n}회 평균` : main.fullHistory ? `${main.n}회까지 평균` : `최근 ${main.n}회 평균`;
    const gap = Math.abs(main.vsAvgPct);
    if (gap < NEAR_PCT) out.push(`${base} ${f(main.avg)}와 유사한 수준임.`);
    else if (below) out.push(`${base} ${f(main.avg)}보다 약 ${gap.toFixed(0)}% 낮아 ${falling ? "핵심 타깃 부진이 지속됨" : "평균에 미치지 못함"}.`);
    else out.push(`${base} ${f(main.avg)}보다 약 ${gap.toFixed(0)}% 높음.`);
  } else if (main.n < 2 && input.slotBaseline?.avgRating && input.slotBaseline.sampleCount > 0 && input.primary === "p2049") {
    const c = ((main.current - input.slotBaseline.avgRating) / input.slotBaseline.avgRating) * 100;
    out.push(`같은 요일·시간대 최근 4주 평균 ${f(input.slotBaseline.avgRating)}보다 ${Math.abs(c).toFixed(1)}% ${c >= 0 ? "높음" : "낮음"}.`);
  }

  // 3) 가구 — 핵심 타깃과 어긋나면 분명히 나눠 쓴다
  if (sub) {
    const hhRank = input.householdRank;
    const subRecord = sub.isMin ? (sub.fullHistory ? "자체 최저치" : `최근 ${sub.n}회 중 최저치`) : sub.isMax ? (sub.fullHistory ? "자체 최고치" : `최근 ${sub.n}회 중 최고치`) : null;
    if ((main.isMin && sub.isMin) || (main.isMax && sub.isMax)) {
      out.push(`가구 시청률 역시 ${f(sub.current)}로 ${subRecord}를 기록함.`);
    } else if (hhRank !== null && rank !== null && hhRank < rank && hhRank <= 3) {
      out.push(fin || rank < 3 ? `가구 시청률은 ${f(sub.current)}로 동시간대 ${hhRank}위를 기록함.` : `가구 시청률은 ${f(sub.current)}로 동시간대 ${hhRank}위이나, 핵심 타깃은 ${rank}위에 그침.`);
    } else if (subRecord) {
      out.push(`가구 시청률은 ${f(sub.current)}로 ${subRecord}를 기록함.`);
    } else if (sub.changePct !== null) {
      out.push(`가구 시청률은 ${f(sub.current)}로 전회 대비 ${Math.abs(sub.changePct).toFixed(1)}% ${dirWord(sub.changePct)}함.`);
    } else {
      out.push(`가구 시청률은 ${f(sub.current)}를 기록함.`);
    }
  }

  // 4) 종영 결산 — 전작과 지난 시즌은 다른 비교이므로 나눠 쓰고, 한쪽만 강조하지 않는다
  if (fin && hasFinaleCompare) {
    const p2049Avg = analyzeSeries(input.p2049, input.seriesStart, null)?.avg ?? null;
    const hhAvg = analyzeSeries(input.household, input.seriesStart, null)?.avg ?? null;
    let pre: string | null = null;
    let preUp: boolean | null = null;
    if (fin.predecessor) {
      const d1 = p2049Avg !== null && fin.predecessor.p2049 !== null ? Math.sign(p2049Avg - fin.predecessor.p2049) : 0;
      const d2 = hhAvg !== null && fin.predecessor.household !== null ? Math.sign(hhAvg - fin.predecessor.household) : 0;
      if (d1 !== 0 && d2 !== 0 && d1 !== d2) {
        pre = `전체 평균은 전작 ${fin.predecessor.label} 대비 수도권 2049는 ${d1 > 0 ? "상회" : "하회"}, 가구는 ${d2 > 0 ? "상회" : "하회"}`;
        preUp = d1 > 0;
      } else if (d1 !== 0 || d2 !== 0) {
        preUp = (d1 || d2) > 0;
        pre = `전체 평균은 전작 ${fin.predecessor.label}${objJosa(fin.predecessor.label)} ${preUp ? "상회" : "하회"}`;
      }
    }
    let sea: string | null = null;
    let seaUp = false;
    if (fin.season && fin.season.p2049Pct !== null) {
      const a = Math.round(fin.season.p2049Pct);
      const b = fin.season.householdPct !== null ? Math.round(fin.season.householdPct) : null;
      seaUp = a >= 100 && (b === null || b >= 100);
      const bothLow = a < 100 && (b === null || b < 100);
      sea = `${fin.season.label} 대비 수도권 2049는 ${a}%${b !== null ? `, 가구는 ${b}%` : ""} 수준${bothLow ? "에 그침" : "을 기록함"}`;
    }
    if (pre && sea) out.push(`${pre}했${preUp === seaUp ? "으며" : "으나"}, ${sea}.`);
    else if (pre) out.push(`${pre}함.`);
    else if (sea) out.push(`전체 평균은 ${sea}.`);
    const last = fin.season?.finaleP2049Pct ?? null;
    if (last !== null && fin.season?.p2049Pct != null && Math.abs(last - fin.season.p2049Pct) >= 10) {
      out.push(`특히 최종회 수도권 2049는 ${fin.season.label} 최종회의 ${Math.round(last)}% 수준${last < 100 ? "에 그침" : "을 기록함"}.`);
    }
  }

  // 5) 한 회 하락뿐일 때의 단서 — 하락이 이어지면 쓰지 않는다
  if (!fin && out.length < 4 && streakN < 2 && input.changeWithinNoise === true && main.current > 0 && main.changePct !== null && main.changePct <= -10) {
    out.push(`${label}는 한 회 하락으로, 추세 여부는 다음 회차 확인이 필요함.`);
  }

  // 종영 결산은 최대 4문장 — 핵심 타깃, 가구, 전작·지난 시즌, 최종회
  return { kind: fin ? "finale" : "episode", sentences: out.slice(0, 4), declineStreak: main.streak < 0 ? streakN : 0, declineFromEp: main.streak < 0 && main.fullHistory ? main.streakFromEp : null, streak: main.streak, belowAverage: below };
}

/** 목적격 조사 — "<연애박사>"처럼 괄호로 끝나면 안쪽 글자로 고른다 */
function objJosa(name: string): string {
  const ch = name.replace(/[>)\]"'\s]+$/g, "").slice(-1);
  const code = ch.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return "를";
  return (code - 0xac00) % 28 > 0 ? "을" : "를";
}

/** 등록된 본방 요일의 회차만 남긴다(예: 월·화 드라마의 일요일 재방이 같은 시각이라 섞이는 경우). 기준일 요일이 등록 요일이 아니면(특별 편성 등) 거르지 않는다 */
export function onlyBroadcastDays(points: EpisodeValue[], weekdays: number[], asOfDate: string): EpisodeValue[] {
  const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  return weekdays.length > 0 && weekdays.includes(dow(asOfDate)) ? points.filter((p) => weekdays.includes(dow(p.date))) : points;
}

/** 리뷰 카드 한 건에서 요약 입력을 만든다 — 이력의 마지막 값이 화면의 본방 시청률과 다르면(타깃 기준·매칭 차이) 이력을 쓰지 않는다 */
export function seriesForSummary(history: EpisodeValue[] | null | undefined, current: number | null, prior: { date: string | null; rating: number | null }, asOfDate: string): EpisodeValue[] {
  const pts = [...(history ?? [])].filter((p) => p.rating !== null && p.rating !== undefined).sort((a, b) => a.date.localeCompare(b.date));
  if (current === null) return [];
  const last = pts[pts.length - 1];
  if (last && Math.abs(last.rating - current) < 0.0006) return pts;
  return [...(prior.rating !== null && prior.date ? [{ date: prior.date, rating: prior.rating }] : []), { date: asOfDate, rating: current }];
}

/** 종영 확정 — 등록된 종료일이 오늘이고, 회차도 등록된 총 회차와 맞을 때만 */
export function isFinale(info: { endDate: string | null; startDate: string | null; expectedEpisodes: number | null } | null | undefined, asOfDate: string, episodeNumber: number | null, points: EpisodeValue[]): boolean {
  if (!info || info.endDate !== asOfDate || !info.expectedEpisodes) return false;
  const n = points.filter((p) => !info.startDate || p.date >= info.startDate).length;
  return episodeNumber !== null ? episodeNumber === info.expectedEpisodes : n === info.expectedEpisodes;
}
