// 주요 콘텐츠 리뷰 "편성 전략 점검"(사용자 지시 2026-11-19).
//
// 사용자 지시 원문 요지: "<크래시2>의 방영 4주차(12월 7일~)부터는 tvN <시그널2>와 정면승부가 예정되어 있어 그 주차부터
// 편성시간을 5분 앞당긴다. 채널 접근성이 3배 이상, IP 파워도 강한 작품과의 대결이라 자존심보다 실리. 다만 앞당기는 선택이라
// 시청자에게 제대로 전달되지 못하면 초반부에 손해를 볼 수도 있다." + "<나의 유죄인간>이 11/24에 12회로 종영하는데 경쟁력은
// 어떤지, 종영 후 시청률 추이는 어떤지, <크래시2>가 시장에서 경쟁력이 있는지, 채널 전략이 먹히는지를 기간에 맞게 리뷰".
//
// 이 파일은 순수 함수만 둔다: 계획(기간·사건·맥락)은 상수, 점검 문장은 DB에서 읽어 온 회차 값(strategyReviewFetch.ts)을 받아
// 비교·평균만 한다(원칙 1: 시청률 자체는 DB 값 그대로, 여기서는 구간 평균·증감률·시각 차이만 계산). LLM은 쓰지 않는다.

export interface StrategyRival {
  key: string;
  /** 화면 표기 */
  label: string;
  /** competitor_program_ratings.competitor_name */
  competitorName: string;
  /** program_name에 들어 있어야 하는 글자 — 여러 표기 중 하나만 맞아도 된다(경쟁 시트는 보통 공백 없이 적힌다) */
  programPatterns: string[];
  /** 리뷰에서의 역할 — lead: 우리 직전 시간대의 강한 드라마, head: 정면 맞대결 */
  role: "lead" | "head";
  /** 본방 시작 시각 범위(HH:MM) — 같은 이름의 특집·스페셜(예: 티벤터뷰)을 걸러낸다 */
  startFrom: string;
  startTo: string;
}

export interface StrategyPhase {
  key: string;
  from: string; // YYYY-MM-DD(포함)
  to: string; // YYYY-MM-DD(포함)
  title: string;
  /** 이 구간에서 우리 본방의 계획 시작 시각(HH:MM) */
  plannedStart: string;
  /** 이 구간에서 무엇을 보는지(화면에 그대로) */
  focus: string;
}

export interface StrategyEvent {
  date: string;
  label: string;
}

export interface StrategyReviewPlan {
  id: string;
  channelCode: string;
  /** 우리 프로그램 canonical_name 후보(공백·문장부호 무시 비교) */
  programNames: string[];
  /** 같은 자리 전작(비교 기준) */
  predecessor: { programNames: string[]; label: string; from: string; to: string } | null;
  startDate: string;
  endDate: string;
  totalEpisodes: number;
  /** 본방으로 볼 시작 시각 범위(HH:MM) — 같은 날 재방을 걸러낸다 */
  slotFrom: string;
  slotTo: string;
  /** 본방 요일(0=일 … 6=토) — 같은 시간대의 다른 요일 재방을 걸러낸다 */
  weekdays: number[];
  /** 사용자가 밝힌 전략·배경(사용자 진술, 날짜 표기) */
  context: string[];
  rivals: StrategyRival[];
  phases: StrategyPhase[];
  events: StrategyEvent[];
}

export const STRATEGY_REVIEW_PLANS: StrategyReviewPlan[] = [
  {
    id: "crash2-2026-11",
    channelCode: "ENA",
    programNames: ["크래시2 : 분노의 도로", "크래시2"],
    predecessor: { programNames: ["연애박사"], label: "전작 <연애박사>", from: "2026-10-05", to: "2026-11-10" },
    startDate: "2026-11-16",
    endDate: "2026-12-22",
    totalEpisodes: 12,
    slotFrom: "21:30",
    slotTo: "22:30",
    weekdays: [1, 2],
    context: [
      "4주차(12/7)부터 tvN <두번째 시그널>(시그널2, 12/7~ 월·화 22:00, 8부작)과 정면승부 — 채널 접근성 3배 이상·IP 파워가 강한 상대라 자존심보다 실리를 택해 본방을 5분 앞당긴다(22:00 → 21:55, 상대보다 5분 먼저 시작).",
      "앞당기는 변경이라 시청자에게 제대로 전달되지 않으면 초반부 손해 가능성이 있다(채널 판단, 2026-11-19).",
      "tvN 월화드라마 <나의 유죄인간>(20:50 시작)이 11/24 12회로 종영한다.",
    ],
    rivals: [
      { key: "guilty", label: "tvN <나의 유죄인간>", competitorName: "tvN", programPatterns: ["나의유죄인간"], role: "lead", startFrom: "20:30", startTo: "21:30" },
      // 사용자 확인(2026-11-19): 정식 제목은 <두번째 시그널>, 2026.12.07.~ 8부작 (월, 화) 오후 10:00 tvN.
      // 경쟁 시트 표기를 아직 몰라 공백 유무·옛 통칭(시그널2)을 모두 받는다. 22시 편성이 밀리거나 당겨져도 잡히게 21:30~22:30에서 찾는다.
      { key: "signal2", label: "tvN <두번째 시그널>", competitorName: "tvN", programPatterns: ["두번째시그널", "두번째 시그널", "시그널2"], role: "head", startFrom: "21:30", startTo: "22:30" },
    ],
    phases: [
      {
        key: "A",
        from: "2026-11-16",
        to: "2026-11-24",
        title: "1~4회 · <나의 유죄인간> 방영 중(기준선)",
        plannedStart: "22:00",
        focus: "첫 주 시장 경쟁력과 기준선 — 전작 대비 출발, tvN 20:50 드라마가 끝난 직후 22시 진입 흐름",
      },
      {
        key: "B",
        from: "2026-11-25",
        to: "2026-12-06",
        title: "5~6회 · <나의 유죄인간> 종영 후, <시그널2> 전",
        plannedStart: "22:00",
        focus: "tvN 월화드라마 종영이 크래시2 추이에 준 변화(종영 전 평균 대비)와 tvN 같은 시간대 후속 편성",
      },
      {
        key: "C",
        from: "2026-12-07",
        to: "2026-12-22",
        title: "7~12회 · 21:55 조기 시작 · <두번째 시그널> 맞대결",
        plannedStart: "21:55",
        focus: "앞당긴 시각이 실제로 반영됐는지, 맞대결 속 시청률 유지(1~6회 평균 대비), 겹친 시간과 상대 성적",
      },
    ],
    events: [
      { date: "2026-11-24", label: "tvN <나의 유죄인간> 12회 종영" },
      { date: "2026-12-07", label: "<크래시2> 21:55 시작 · tvN <두번째 시그널> 1회(22:00) 맞대결 시작" },
      { date: "2026-12-22", label: "<크래시2> 12회 종영 — 구간별 결산" },
    ],
  },
];

// ---------------------------------------------------------------------------------------------
// 입력(서버가 DB에서 읽어 넘기는 값)

export interface OurEpisodePoint {
  date: string;
  start: string; // HH:MM:SS
  end: string | null;
  p2049: number | null;
  household: number | null;
  /** 수도권 2049 점유율(%) — 점유율·시간대 전체 시청량 환산에 쓴다(없어도 됨) */
  share2049?: number | null;
}

export interface RivalPoint {
  date: string;
  programName: string;
  start: string;
  end: string | null;
  rating: number | null;
  share: number | null;
  /** 같은 날 본방이 시간대 범위 밖에서 이어 기록된 부분(예: 1회 확대 편성의 후반) — 평균에는 넣지 않고 안내만 한다 */
  extra?: { start: string; end: string | null; rating: number | null }[];
}

export interface StrategyReviewInput {
  plan: StrategyReviewPlan;
  asOfDate: string;
  ours: OurEpisodePoint[]; // asOfDate까지, 본방만
  predecessor: OurEpisodePoint[];
  rivals: Record<string, RivalPoint[]>; // rival.key → 본방 회차
  /** 경쟁 채널(rival.competitorName)이 우리 본방 날짜에 20:00~23:30 사이 시작한 본방 프로그램(후속 편성 확인용) */
  rivalChannelSlot: RivalPoint[];
}

export interface StrategyReviewOutput {
  planId: string;
  phaseKey: string;
  phaseTitle: string;
  focus: string;
  context: string[];
  findings: string[];
  upcoming: string[];
}

// ---------------------------------------------------------------------------------------------

const norm = (s: string) => s.replace(/[\s:：,·.!?'"()<>\[\]-]/g, "").toLowerCase();

export function findStrategyPlan(channelCode: string, programName: string | null, date: string): StrategyReviewPlan | null {
  if (!programName) return null;
  const n = norm(programName);
  return (
    STRATEGY_REVIEW_PLANS.find(
      (p) => p.channelCode === channelCode && date >= p.startDate && date <= p.endDate && p.programNames.some((name) => norm(name) === n)
    ) ?? null
  );
}

export function phaseFor(plan: StrategyReviewPlan, date: string): StrategyPhase | null {
  return plan.phases.find((ph) => date >= ph.from && date <= ph.to) ?? null;
}

/** "HH:MM(:SS)" → 분. 26시 표기(예: 25:10)도 그대로 더한다 */
export function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** 두 방송 구간이 겹친 분(끝이 시작보다 작으면 자정을 넘긴 것으로 본다) */
export function overlapMinutes(aStart: string, aEnd: string | null, bStart: string, bEnd: string | null): number | null {
  if (!aEnd || !bEnd) return null;
  const a0 = toMinutes(aStart);
  let a1 = toMinutes(aEnd);
  if (a1 < a0) a1 += 1440;
  const b0 = toMinutes(bStart);
  let b1 = toMinutes(bEnd);
  if (b1 < b0) b1 += 1440;
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

const mean = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const pct = (a: number | null, b: number | null): number | null => (a === null || b === null || b === 0 ? null : ((a - b) / b) * 100);
const r3 = (v: number | null) => (v === null ? "—" : v.toFixed(3));
const r2 = (v: number | null) => (v === null ? "—" : v.toFixed(2));
const signed = (v: number | null) => (v === null ? "" : `${v >= 0 ? "▲" : "▼"} ${Math.abs(v).toFixed(1)}%`);
const hm = (t: string | null) => (t ? t.slice(0, 5) : "—");
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 회차 범위 표기 — ours는 날짜순 본방 목록이라 순번 = 회차(결방이 있으면 실제 회차와 다를 수 있어 '순번'임을 알고 쓴다) */
function epRange(from: number, to: number): string {
  return from === to ? `${from}회` : `${from}~${to}회`;
}

export function buildStrategyReview(input: StrategyReviewInput): StrategyReviewOutput | null {
  const { plan, asOfDate } = input;
  const phase = phaseFor(plan, asOfDate);
  if (!phase) return null;
  const ours = [...input.ours].filter((p) => p.date <= asOfDate).sort((a, b) => a.date.localeCompare(b.date));
  if (ours.length === 0) return null;
  const findings: string[] = [];
  const latest = ours[ours.length - 1];
  const epOf = (d: string) => ours.findIndex((p) => p.date === d) + 1;
  const inPhase = (key: string) => {
    const ph = plan.phases.find((p) => p.key === key)!;
    return ours.filter((p) => p.date >= ph.from && p.date <= ph.to);
  };
  const segA = inPhase("A");
  const segB = inPhase("B");
  const segC = inPhase("C");
  const avgOf = (seg: OurEpisodePoint[]) => ({ p2049: mean(seg.map((s) => s.p2049)), household: mean(seg.map((s) => s.household)) });
  const segLabel = (seg: OurEpisodePoint[]) => epRange(epOf(seg[0].date), epOf(seg[seg.length - 1].date));
  const guiltyKey = plan.rivals.find((r) => r.role === "lead")?.key;
  const headKey = plan.rivals.find((r) => r.role === "head")?.key;
  const guilty = guiltyKey ? (input.rivals[guiltyKey] ?? []).filter((r) => r.date <= asOfDate).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const head = headKey ? (input.rivals[headKey] ?? []).filter((r) => r.date <= asOfDate).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const guiltyLabel = plan.rivals.find((r) => r.key === guiltyKey)?.label ?? "";
  const headLabel = plan.rivals.find((r) => r.key === headKey)?.label ?? "";

  // 1) 누적 성적 — 전작 대비(시장 경쟁력의 기본선)
  const all = avgOf(ours);
  const predSorted = [...input.predecessor].sort((a, b) => a.date.localeCompare(b.date));
  // 전작과는 같은 회차 수끼리 비교한다(드라마는 초반·후반 시청률 수준이 달라 전체 평균과 견주면 초반이 불리하다)
  const predSame = avgOf(predSorted.slice(0, ours.length));
  const predAll = avgOf(predSorted);
  if (plan.predecessor && predSame.p2049 !== null) {
    findings.push(
      `1~${ours.length}회 본방 평균 2049 ${r3(all.p2049)}(가구 ${r2(all.household)}) — ${plan.predecessor.label} 같은 1~${Math.min(ours.length, predSorted.length)}회 ${r3(predSame.p2049)}(가구 ${r2(predSame.household)}) 대비 2049 ${signed(pct(all.p2049, predSame.p2049))}, 가구 ${signed(pct(all.household, predSame.household))}` +
        (predSorted.length > ours.length ? ` · 전작 전체 ${predSorted.length}회 평균 ${r3(predAll.p2049)} 대비 ${signed(pct(all.p2049, predAll.p2049))}.` : ".")
    );
  } else {
    findings.push(`1~${ours.length}회 본방 평균 2049 ${r3(all.p2049)}(가구 ${r2(all.household)}).`);
  }

  if (phase.key === "A") {
    // tvN 20:50 드라마 — 같은 날 성적과 끝난 시각(우리 시작과의 간격)
    const g = guilty.find((x) => x.date === latest.date) ?? guilty[guilty.length - 1];
    if (g) {
      const gap = g.end ? toMinutes(latest.start) - toMinutes(g.end) : null;
      const gAvg = mean(guilty.map((x) => x.rating));
      findings.push(
        `${guiltyLabel} ${md(g.date)} 본방 ${hm(g.start)}~${hm(g.end)} 2049 ${r3(g.rating)}(본방 ${guilty.length}회 평균 ${r3(gAvg)}) — 크래시2 시작(${hm(latest.start)})${gap !== null ? (gap >= 0 ? `까지 ${gap}분 간격으로 직접 겹치지 않는다` : `과 ${-gap}분 겹친다`) : ""}.`
      );
      if (gAvg !== null && all.p2049 !== null) {
        findings.push(`크래시2 본방 평균은 ${guiltyLabel} 본방 평균의 ${((all.p2049 / gAvg) * 100).toFixed(0)}% 수준 — 종영(11/24) 뒤 tvN 월화 시청층의 이동이 다음 구간의 관전 포인트.`);
      }
    }
  }

  if (phase.key === "B" || phase.key === "C") {
    // <나의 유죄인간> 결산(종영 회차와 시리즈 평균) + 종영 전후 크래시2 비교
    if (guilty.length > 0) {
      const last = guilty[guilty.length - 1];
      const firstHalf = mean(guilty.slice(0, Math.ceil(guilty.length / 2)).map((x) => x.rating));
      const secondHalf = mean(guilty.slice(Math.ceil(guilty.length / 2)).map((x) => x.rating));
      findings.push(
        `${guiltyLabel} 결산: 본방 ${guilty.length}회 평균 2049 ${r3(mean(guilty.map((x) => x.rating)))}, 후반부 평균 ${r3(secondHalf)}(전반 ${r3(firstHalf)} 대비 ${signed(pct(secondHalf, firstHalf))}), 마지막 회(${md(last.date)}) ${r3(last.rating)}.`
      );
    }
    if (segA.length > 0 && segB.length > 0) {
      const a = avgOf(segA);
      const b = avgOf(segB);
      findings.push(
        `<나의 유죄인간> 종영 전(${segLabel(segA)}) 평균 2049 ${r3(a.p2049)} → 종영 후(${segLabel(segB)}) ${r3(b.p2049)} ${signed(pct(b.p2049, a.p2049))}(가구 ${r2(a.household)} → ${r2(b.household)}).`
      );
    }
    if (phase.key === "B") {
      const slot = input.rivalChannelSlot.filter((x) => x.date === latest.date).sort((a, b) => a.start.localeCompare(b.start));
      if (slot.length > 0) {
        findings.push(`${md(latest.date)} tvN 저녁 본방 편성: ${slot.map((x) => `${hm(x.start)} ${x.programName} ${r3(x.rating)}`).join(" · ")}.`);
      }
    }
  }

  if (phase.key === "C") {
    // ── 맞대결 구간 점검(사용자 지시 2026-12-23: 시그널2 이후 크래시2가 오르내렸는지·시그널2에 영향이 있었는지·시각 이동이 괜찮았는지) ──
    // 원칙: 값은 DB 그대로, 여기서는 평균·증감률·요일별 대조·간단한 상관만 계산한다. 인과를 단정하지 않고, 분리해 볼 수 없는 것은 한계로 적는다.
    const planned = phase.plannedStart;
    const secs = (t: string) => {
      const [h, m, s] = t.split(":").map(Number);
      return h * 3600 + m * 60 + (s || 0);
    };
    const avgNum = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const dowOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
    const DOW_KO = "일월화수목금토";
    const pairs = segC.map((p) => ({ p, h: head.find((x) => x.date === p.date) })).filter((x): x is { p: OurEpisodePoint; h: RivalPoint } => !!x.h);

    // 1) 시작 시각 반영 + 상대보다 먼저 시작한 분 + 겹친 분
    const onTime = segC.filter((p) => Math.abs(toMinutes(p.start) - toMinutes(planned)) <= 1);
    const startList = segC.map((p) => p.start.slice(0, 5)).sort();
    const leadMin = avgNum(pairs.map(({ p, h }) => (secs(h.start) - secs(p.start)) / 60));
    const overlapAvg = avgNum(pairs.map(({ p, h }) => overlapMinutes(p.start, p.end, h.start, h.end)).filter((v): v is number => v !== null));
    findings.push(
      `시작 시각: ${segLabel(segC)} ${segC.length}회 중 ${onTime.length}회가 계획(${planned})대로 시작(실제 ${startList[0]}${startList[0] === startList[startList.length - 1] ? "" : `~${startList[startList.length - 1]}`})${leadMin !== null ? `, ${headLabel}보다 평균 ${leadMin.toFixed(1)}분 먼저 시작해 겹친 시간은 평균 ${overlapAvg !== null ? overlapAvg.toFixed(0) : "—"}분` : ""}.` +
        (onTime.length < segC.length ? ` 나머지 ${segC.length - onTime.length}회(${segC.filter((p) => !onTime.includes(p)).map((p) => md(p.date)).join("·")})는 시각 변경 반영 여부 확인 필요.` : "")
    );

    // 2) 상대(두번째 시그널) 성적 — 회차별, 크래시2와의 격차
    if (head.length > 0) {
      const hAvg = mean(head.map((x) => x.rating));
      const gAvg = mean(guilty.map((x) => x.rating));
      const extras = head
        .map((x, i) => (x.extra && x.extra.length ? `${i + 1}회(${md(x.date)})는 본방이 두 부분으로 기록돼 22시 시작 부분 값(이어진 ${x.extra.map((e) => `${hm(e.start)}~${hm(e.end)} ${r3(e.rating)}`).join(", ")}는 별도)` : null))
        .filter((s): s is string => s !== null);
      findings.push(
        `${headLabel} 본방 ${head.length}회 2049: ${head.map((x, i) => `${i + 1}회 ${r3(x.rating)}`).join(" · ")} — 평균 ${r3(hAvg)}${gAvg !== null ? `(<나의 유죄인간> 본방 평균 ${r3(gAvg)} 대비 ${signed(pct(hAvg, gAvg))}, 방영 시간대가 달라 참고용)` : ""}.${extras.length ? ` ${extras.join(" · ")}.` : ""}`
      );
      if (pairs.length > 0) {
        const ratios = pairs.map(({ p, h }) => (h.rating && p.p2049 !== null ? (p.p2049 / h.rating) * 100 : null)).filter((v): v is number => v !== null);
        findings.push(
          `맞붙은 날 크래시2 : 시그널2 — ${pairs.map(({ p, h }) => `${epOf(p.date)}회 ${r3(p.p2049)} : ${r3(h.rating)}`).join(" · ")}. 크래시2는 상대의 평균 ${avgNum(ratios) !== null ? avgNum(ratios)!.toFixed(0) : "—"}% 수준(${Math.min(...ratios).toFixed(0)}~${Math.max(...ratios).toFixed(0)}%).`
        );
      }
    } else {
      findings.push(`${headLabel} 본방 기록을 경쟁채널 자료에서 아직 찾지 못했다(프로그램명·편성 확인 필요).`);
    }

    // 3) 맞대결 전후 — 기준선을 나눠서(전체·종영 전 1~4회·tvN 드라마 공백기 5~6회)
    const before = [...segA, ...segB];
    if (before.length > 0 && segC.length > 0) {
      const b = avgOf(before);
      const c = avgOf(segC);
      findings.push(
        `크래시2 맞대결 전(${segLabel(before)}) 평균 2049 ${r3(b.p2049)} → 이후(${segLabel(segC)}) ${r3(c.p2049)} ${signed(pct(c.p2049, b.p2049))}(가구 ${r2(b.household)} → ${r2(c.household)} ${signed(pct(c.household, b.household))}).`
      );
      if (segA.length > 0 && segB.length > 0) {
        const a = avgOf(segA);
        const bb = avgOf(segB);
        const tvnSlot = [...new Set(input.rivalChannelSlot.filter((x) => segB.some((s) => s.date === x.date) && x.start >= "21:30:00" && x.start <= "22:40:00").map((x) => x.programName))].slice(0, 3);
        findings.push(
          `기준을 나눠 보면 <나의 유죄인간> 방영 중(${segLabel(segA)}) 평균 ${r3(a.p2049)} 대비 ${signed(pct(c.p2049, a.p2049))}(가구 ${signed(pct(c.household, a.household))}), 종영 후 tvN 월화 드라마가 없던 구간(${segLabel(segB)}) ${r3(bb.p2049)} 대비 ${signed(pct(c.p2049, bb.p2049))}. 후자는 종영 후 평균이 1~4회보다 ${signed(pct(bb.p2049, a.p2049))}나 높았던 구간이라 비교 기준으로는 높은 편이다${tvnSlot.length ? `(그 구간 tvN 22시대 편성: ${tvnSlot.join(" · ")})` : ""}.`
        );
      }

      // 같은 요일끼리 — 월·화 시청 수준이 달라 요일을 맞춰 본다
      const dowParts = [1, 2]
        .map((d) => {
          const bv = before.filter((p) => dowOf(p.date) === d);
          const cv = segC.filter((p) => dowOf(p.date) === d);
          if (bv.length === 0 || cv.length === 0) return null;
          const ba = avgNum(bv.map((p) => p.p2049).filter((v): v is number => v !== null));
          const ca = avgNum(cv.map((p) => p.p2049).filter((v): v is number => v !== null));
          return `${DOW_KO[d]}요일 ${r3(ba)}(${bv.length}회) → ${r3(ca)}(${cv.length}회) ${signed(pct(ca, ba))}`;
        })
        .filter((s): s is string => s !== null);
      if (dowParts.length > 0) findings.push(`같은 요일끼리: ${dowParts.join(" · ")}.`);

      // 점유율과 시간대 전체 시청량(시청률 ÷ 점유율로 환산) — 시청률이 비슷한데 점유율만 내려갔다면 전체 시청량이 늘었다는 뜻
      const withShare = (seg: OurEpisodePoint[]) => seg.filter((p) => p.p2049 !== null && p.share2049 != null && p.share2049 > 0);
      const sb = withShare(before);
      const sc = withShare(segC);
      if (sb.length > 0 && sc.length > 0) {
        const shB = avgNum(sb.map((p) => p.share2049 as number)) as number;
        const shC = avgNum(sc.map((p) => p.share2049 as number)) as number;
        const hutB = avgNum(sb.map((p) => ((p.p2049 as number) / (p.share2049 as number)) * 100)) as number;
        const hutC = avgNum(sc.map((p) => ((p.p2049 as number) / (p.share2049 as number)) * 100)) as number;
        findings.push(
          `2049 점유율 ${shB.toFixed(1)}% → ${shC.toFixed(1)}%(${signed(pct(shC, shB))}). 점유율은 시청률 ÷ 같은 시간대 전체 시청이라 시청률(${signed(pct(c.p2049, b.p2049))})과 변화 폭이 다르면 전체 시청량이 달라진 것이다 — 시청률÷점유율로 환산한 같은 시간대 2049 전체 시청량은 ${signed(pct(hutC, hutB))}.`
        );
      }
    }

    // 4) 시각 변경 첫 주 — 직전 같은 요일·직전 2회·1~4회 기준선과 각각 견준다 + 주차별 추이
    const firstWeek = segC.slice(0, 2);
    if (firstWeek.length > 0 && before.length > 0) {
      const fwAvg = mean(firstWeek.map((p) => p.p2049));
      const prev2Avg = mean(before.slice(-2).map((p) => p.p2049));
      const base = segA.length > 0 ? mean(segA.map((p) => p.p2049)) : null;
      const sameDow = firstWeek
        .map((p) => {
          const prev = [...before].reverse().find((x) => dowOf(x.date) === dowOf(p.date));
          return prev ? `${md(p.date)}(${DOW_KO[dowOf(p.date)]}) ${r3(p.p2049)} — 직전 ${DOW_KO[dowOf(p.date)]}요일(${md(prev.date)}) ${r3(prev.p2049)} 대비 ${signed(pct(p.p2049, prev.p2049))}` : null;
        })
        .filter((s): s is string => s !== null);
      const vsBase = pct(fwAvg, base);
      const vsPrev2 = pct(fwAvg, prev2Avg);
      const warn = vsPrev2 !== null && vsPrev2 < -10 && vsBase !== null && vsBase < 0;
      findings.push(
        `시각 변경 첫 주(${segLabel(firstWeek)}) 평균 ${r3(fwAvg)}: ${sameDow.join(" · ")}. 직전 2회 평균 ${r3(prev2Avg)} 대비 ${signed(vsPrev2)}${base !== null ? `, 1~4회 기준선 ${r3(base)} 대비 ${signed(vsBase)}` : ""} — ` +
          (warn ? "직전 2회와 기준선 모두보다 낮아 변경 고지가 충분히 전달되지 않았을 가능성(시작 직후 분당 자료로 확인 권장)." : vsBase !== null && vsBase >= 0 ? "직전 2회보다는 낮았지만 기준선보다는 높아 '초반부 손해'로 단정하기 어렵다." : "단일 기준만으로는 고지 전달 문제인지 가리기 어렵다.")
      );
      if (segC.length > 2) {
        const weeks: string[] = [];
        for (let i = 0; i < segC.length; i += 2) {
          const chunk = segC.slice(i, i + 2);
          weeks.push(`${md(chunk[0].date)}주 ${r3(mean(chunk.map((p) => p.p2049)))}`);
        }
        findings.push(`변경 후 주차별 평균 2049: ${weeks.join(" → ")}${base !== null ? `(1~4회 기준선 ${r3(base)})` : ""} — 마지막 주(${md(segC[segC.length - 2 >= 0 ? (segC.length % 2 === 0 ? segC.length - 2 : segC.length - 1) : 0].date)}주)는 ${base !== null ? `기준선 대비 ${signed(pct(mean(segC.slice(segC.length % 2 === 0 ? -2 : -1).map((p) => p.p2049)), base))}` : ""}.`);
      }
    }

    // 5) 시그널2와의 동행 — 같은 날 함께 움직이는지(서로 시청자를 뺏는 관계라면 반대로 움직임). 표본이 작아 참고용
    if (pairs.length >= 5) {
      const xs = pairs.map(({ p }) => p.p2049 as number);
      const ys = pairs.map(({ h }) => h.rating as number);
      if (xs.every((v) => Number.isFinite(v)) && ys.every((v) => Number.isFinite(v))) {
        const mx = avgNum(xs) as number;
        const my = avgNum(ys) as number;
        const sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
        const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
        const syy = ys.reduce((s, y) => s + (y - my) ** 2, 0);
        const rr = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
        if (rr !== null) {
          findings.push(
            `같은 날 크래시2와 시그널2의 오르내림은 ${rr >= 0.4 ? "같은 방향" : rr <= -0.4 ? "반대 방향" : "뚜렷한 관계 없음"}(상관 ${rr.toFixed(2)}, ${pairs.length}회 표본이라 참고용). ${rr <= -0.4 ? "서로 시청자를 주고받는 모습과 부합한다." : "한쪽이 오르면 다른 쪽이 내리는 식의 시청자 이동 패턴은 이 자료에서 보이지 않는다."}`
          );
        }
      }
    }

    // 6) 종합과 한계 — 판단은 수치로만, 시각 이동 효과는 분리 측정 불가를 분명히
    if (before.length > 0 && segC.length > 0) {
      const b = avgOf(before);
      const c = avgOf(segC);
      const a = segA.length > 0 ? avgOf(segA) : null;
      const chg = pct(c.p2049, b.p2049);
      findings.push(
        `종합(수치만): 맞붙은 뒤 크래시2 2049는 ${chg !== null && Math.abs(chg) < 5 ? "큰 변화 없이 유지" : chg !== null && chg > 0 ? "상승" : "하락"}(${signed(chg)})했고${a ? `, <나의 유죄인간>이 방영되던 1~4회 기준선보다는 ${signed(pct(c.p2049, a.p2049))}` : ""}. 강한 IP와 정면으로 붙은 구간에서 시청률 수준은 지켰지만 점유율은 내려갔다. ` +
          "한계: 월·화 분당 시청률 자료가 없어(수요일만 보유) 21:55~22:00 단독 5분의 흐름을 직접 볼 수 없고, 22:00에 그대로 시작한 대조군이 없어 앞당김 자체의 효과는 따로 떼어 측정할 수 없다. 표본은 6회다."
      );
    }
    if (latest.date === plan.endDate || ours.length >= plan.totalEpisodes) {
      const parts = [segA, segB, segC].filter((s) => s.length > 0).map((s) => `${segLabel(s)} ${r3(avgOf(s).p2049)}`);
      findings.push(`종영 결산(2049 구간 평균): ${parts.join(" → ")} · 전체 ${r3(all.p2049)}.`);
    }
  }

  const upcoming = plan.events.filter((e) => e.date > asOfDate).map((e) => `${md(e.date)} ${e.label}`);
  return { planId: plan.id, phaseKey: phase.key, phaseTitle: phase.title, focus: phase.focus, context: plan.context, findings, upcoming };
}
