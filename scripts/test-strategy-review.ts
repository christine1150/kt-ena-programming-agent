// 편성 전략 점검(src/lib/review/strategyReviewPlans.ts) 단위 테스트 — 2026-11-19 크래시2 리뷰 계획(구간 A·B·C).
import { STRATEGY_REVIEW_PLANS, buildStrategyReview, findStrategyPlan, overlapMinutes, phaseFor, type OurEpisodePoint, type RivalPoint } from "../src/lib/review/strategyReviewPlans";

let pass = 0;
const fails: string[] = [];
function check(name: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`✅ ${name}`); } else { fails.push(name); console.log(`❌ ${name}${detail ? " — " + detail : ""}`); }
}

const plan = STRATEGY_REVIEW_PLANS.find((p) => p.id === "crash2-2026-11")!;

// 계획 찾기·구간
check("공백·쌍점 표기가 달라도 크래시2 계획을 찾는다", findStrategyPlan("ENA", "크래시2:분노의도로", "2026-11-17")?.id === plan.id);
check("다른 채널이면 계획 없음", findStrategyPlan("ENA_DRAMA", "크래시2", "2026-11-17") === null);
check("방영 기간 밖이면 계획 없음", findStrategyPlan("ENA", "크래시2", "2026-12-23") === null);
check("11/24는 구간 A", phaseFor(plan, "2026-11-24")?.key === "A");
check("11/30은 구간 B", phaseFor(plan, "2026-11-30")?.key === "B");
check("12/7은 구간 C(21:55)", phaseFor(plan, "2026-12-07")?.key === "C" && phaseFor(plan, "2026-12-07")?.plannedStart === "21:55");

// 겹친 시간(자정 넘김 포함)
check("겹친 시간 — 21:55~23:00 vs 22:10~23:30 = 50분", overlapMinutes("21:55:00", "23:00:00", "22:10:00", "23:30:00") === 50);
check("자정을 넘긴 끝 시각도 계산", overlapMinutes("22:00:00", "23:10:00", "22:30:00", "00:20:00") === 40);
check("겹치지 않으면 0", overlapMinutes("22:00:00", "23:00:00", "20:50:00", "21:54:00") === 0);

const ep = (date: string, start: string, end: string, p2049: number, household: number): OurEpisodePoint => ({ date, start, end, p2049, household });
const rv = (date: string, start: string, end: string, rating: number, programName = "TVN월화드라마(나의유죄인간<본>)"): RivalPoint => ({ date, programName, start, end, rating, share: null });
const ours = [
  ep("2026-11-16", "22:00:00", "23:02:48", 0.776, 2.8),
  ep("2026-11-17", "22:00:00", "23:03:59", 0.858, 3.67),
  ep("2026-11-23", "22:00:00", "23:03:00", 0.8, 3.2),
  ep("2026-11-24", "22:00:00", "23:03:00", 0.82, 3.3),
  ep("2026-11-30", "22:00:00", "23:03:00", 0.9, 3.5),
  ep("2026-12-01", "22:00:00", "23:03:00", 0.94, 3.6),
  ep("2026-12-07", "21:55:00", "22:58:00", 0.7, 3.0),
];
const predecessor = [ep("2026-10-05", "22:00:00", "23:10:00", 0.354, 1.76), ep("2026-10-06", "22:00:00", "23:14:00", 0.594, 2.36)];
const guilty = [rv("2026-11-16", "20:50:01", "21:54:12", 1.453), rv("2026-11-17", "20:49:54", "21:52:33", 1.944), rv("2026-11-23", "20:50:00", "21:55:00", 1.8), rv("2026-11-24", "20:50:00", "22:00:00", 2.2)];
const signal = [rv("2026-12-07", "22:10:00", "23:30:00", 2.5, "TVN월화드라마(시그널2<본>)")];

// 구간 A(11/17)
const a = buildStrategyReview({ plan, asOfDate: "2026-11-17", ours, predecessor, rivals: { guilty, signal2: signal }, rivalChannelSlot: [] });
check("A: 1~2회 평균과 전작 대비", !!a && a.phaseKey === "A" && a.findings[0].startsWith("1~2회 본방 평균 2049 0.817") && a.findings[0].includes("<연애박사>"), a?.findings[0]);
check("A: 나의 유죄인간 끝 시각(21:52)과 크래시2 시작 간격(8분)", !!a && a.findings.some((f) => f.includes("8분 간격")), a?.findings.join(" | "));
check("A: 다음 점검에 11/24 종영·12/7 두번째 시그널 첫 방송", !!a && a.upcoming[0].startsWith("11/24") && a.upcoming.some((u) => u.startsWith("12/7")));
check("A: 아직 오지 않은 회차는 쓰지 않는다(11/17까지 2회)", !!a && !a.findings.some((f) => f.includes("1~3회")));

// 구간 B(11/30)
const b = buildStrategyReview({
  plan,
  asOfDate: "2026-11-30",
  ours,
  predecessor,
  rivals: { guilty, signal2: [] },
  rivalChannelSlot: [{ date: "2026-11-30", programName: "벌거벗은세계사", start: "22:03:35", end: "23:35:43", rating: 0.649, share: null }],
});
check("B: 나의 유죄인간 결산(본방 4회)", !!b && b.findings.some((f) => f.includes("결산: 본방 4회")), b?.findings.join(" | "));
check("B: 종영 전(1~4회) → 종영 후(5회) 비교", !!b && b.findings.some((f) => f.includes("종영 전(1~4회)") && f.includes("종영 후(5회)")), b?.findings.join(" | "));
check("B: tvN 저녁 편성 줄", !!b && b.findings.some((f) => f.includes("벌거벗은세계사")));

// 구간 C — 실제 방송시간 보고서(strategyAirtimeReport.ts, 2026-12-23)
const real = (date: string, start: string, end: string, p2049: number, share2049: number, household: number): OurEpisodePoint => ({ date, start, end, p2049, share2049, household });
const oursReal = [
  real("2026-11-16", "22:00:00", "23:02:48", 0.77626, 9.35, 2.7976), real("2026-11-17", "22:00:00", "23:03:59", 0.85827, 10.15, 3.66833),
  real("2026-11-23", "22:00:00", "23:01:49", 0.80309, 10.21, 3.58981), real("2026-11-24", "21:59:59", "23:03:52", 1.01399, 14.26, 4.41168),
  real("2026-11-30", "21:59:59", "23:04:54", 0.88562, 13.04, 3.57766), real("2026-12-01", "21:59:59", "23:02:19", 1.44312, 17.9, 4.402),
  real("2026-12-07", "21:54:59", "22:57:09", 0.85788, 8.71, 3.61101), real("2026-12-08", "21:55:00", "22:56:50", 1.09366, 11.22, 3.99653),
  real("2026-12-14", "21:54:53", "22:56:49", 0.64332, 7.15, 3.73564), real("2026-12-15", "21:54:52", "22:56:49", 1.0593, 12.02, 4.28007),
  real("2026-12-21", "21:54:52", "22:57:05", 1.15018, 12.22, 4.07333), real("2026-12-22", "21:54:53", "22:57:05", 0.87167, 10.37, 3.95562),
];
const sg = (date: string, start: string, end: string, rating: number): RivalPoint => ({ date, programName: "두번째시그널<본>", start, end, rating, share: 22 });
const signalReal: RivalPoint[] = [
  { ...sg("2026-12-07", "22:00:25", "22:48:40", 2.19716), extra: [{ start: "23:02:06", end: "00:14:34", rating: 2.55973 }] },
  sg("2026-12-08", "22:00:11", "23:03:24", 2.32888), sg("2026-12-14", "21:59:58", "23:06:32", 2.01861), sg("2026-12-15", "21:59:40", "23:15:29", 2.65605),
  sg("2026-12-21", "21:59:55", "23:02:54", 2.31237), sg("2026-12-22", "22:00:03", "23:10:57", 1.67872),
];
const cIn = { plan, ours: oursReal, predecessor, rivals: { guilty, signal2: signalReal }, rivalChannelSlot: signalReal, minuteDataDates: ["2026-11-16", "2026-11-17", "2026-11-23"] };
const c = buildStrategyReview({ ...cIn, asOfDate: "2026-12-22" })?.report ?? null;
const all = JSON.stringify(c);
check("C: 머리말", c?.tags.join(" | ") === "7~12회 | 방송 시작 시각 5분 조정 | tvN <두번째 시그널> 대응", c?.tags.join(" | "));
check("C: 결론 — 5분 5초 앞당김·평균 5분 7초 선행", !!c && c.conclusion[0].includes("5분 5초 앞당겨졌고") && c.conclusion[0].includes("평균 5분 7초 먼저"), c?.conclusion[0]);
check("C: 전후 비교표는 6행, 점유율 차이는 %p", !!c && c.beforeAfter.rows.length === 6 && c.beforeAfter.rows[5][3] === "▼ 2.2%p" && c.beforeAfter.rows[3][3] === "▼ 1.8%", JSON.stringify(c?.beforeAfter.rows));
check("C: 5분 이상 선행은 6회 중 5회, 10회는 4분 48초", !!c && c.operation.some((x) => x.includes("총 6회 중 5회") && x.includes("10회(12/15) 4분 48초")));
const at = c?.details.find((d) => d.title === "경쟁작 실제 방송시간 비교")?.table;
check("C: 두 부분으로 나뉜 1회의 중복은 실제 방송 구간만 더한 48분 15초", at?.rows[0][5] === "48분 15초" && at?.rows[0][4] === "5분 26초", JSON.stringify(at?.rows[0]));
check("C: 회차별 6행 + 평균(55분 31초)", at?.rows.length === 6 && at?.foot?.[5] === "55분 31초");
check("C: 요일별 월 7.6% 상승·화 8.8% 하락", !!c && c.competition.some((x) => x.includes("월요일은 변경 전 대비 7.6% 상승한 반면, 화요일은 8.8% 하락")));
check("C: 분당 자료가 없어 초반 이탈은 확인하기 어렵다고 밝힌다", !!c && c.limits[0].includes("분당 시청률 자료가 없어 확인하기 어려움"));
check("C: 쓰지 않기로 한 표현이 없다", !!c && !/맞붙|정면|기준선|초반부 손해|수치만|견인|괴리/.test(all), all.match(/맞붙|정면|기준선|초반부 손해|수치만|견인|괴리/)?.[0]);
check("C: 담당자 원문은 그대로", buildStrategyReview({ ...cIn, asOfDate: "2026-12-22" })?.context.join() === plan.context.join());
const c1 = buildStrategyReview({ ...cIn, asOfDate: "2026-12-07" })?.report ?? null;
check("C: 첫 회만 있을 때 '평균'이라고 쓰지 않는다", !!c1 && c1.conclusion[0].startsWith("7회 방송은 21시 54분 59초") && !c1.conclusion.some((x) => x.includes("평균 시청률")), c1?.conclusion.join(" "));
const c0 = buildStrategyReview({ ...cIn, rivals: { guilty, signal2: [] }, rivalChannelSlot: [], asOfDate: "2026-12-07" })?.report ?? null;
check("C: 경쟁작 자료가 없으면 확인하기 어렵다고 쓴다", !!c0 && c0.operation.some((x) => x.includes("본방 기록이 경쟁채널 자료에 없어")));

check("방영 기간 밖이면 null", buildStrategyReview({ plan, asOfDate: "2026-12-30", ours, predecessor, rivals: {}, rivalChannelSlot: [] }) === null);

console.log(`\n${pass} pass, ${fails.length} fail`);
if (fails.length) process.exit(1);
