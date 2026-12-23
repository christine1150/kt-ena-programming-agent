// 주요 콘텐츠 리뷰 핵심 요약·재방 연결 점검·방송시간 계산 단위 테스트(2026-12-23)
import { compareAirtime, durationText } from "../src/lib/review/airtimeCompare";
import { analyzeSeries, buildPerformanceSummary, isFinale, onlyBroadcastDays, type EpisodeValue, type PerformanceSummaryInput } from "../src/lib/review/performanceSummary";
import { dropMislinkedReruns, dropMislinkedSelfRerun, isRealRerun } from "../src/lib/review/rerunGuard";

let pass = 0;
const fails: string[] = [];
function check(name: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`✅ ${name}`); } else { fails.push(name); console.log(`❌ ${name}${detail ? " — " + detail : ""}`); }
}
const pts = (dates: string[], v: number[]): EpisodeValue[] => v.map((rating, i) => ({ date: dates[i], rating }));

// 미스틱 6회
const md = ["2026-11-17", "2026-11-24", "2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22"];
const mp = pts(md, [0.10764, 0.2648, 0.17897, 0.12037, 0.07674, 0.04821]);
const mh = pts(md, [0.39184, 0.318, 0.33712, 0.30847, 0.28748, 0.17992]);
const base: PerformanceSummaryInput = { channelCode: "ENA", primary: "p2049", p2049: mp, household: mh, seriesStart: "2026-11-17", episodeNumber: 6, targetRank: 10, householdRank: 7, changeWithinNoise: true, slotBaseline: null, finale: null };
const m = buildPerformanceSummary(base)!;
check("미스틱: 4회 연속 하락·자체 최저치", m.sentences[0] === "수도권 2049 시청률은 0.048%로 2회 이후 4회 연속 하락하며 자체 최저치를 기록함(동시간대 10위).", m.sentences[0]);
check("미스틱: 6회까지 평균 0.133%보다 약 64% 낮음", m.sentences[1] === "6회까지 평균 0.133%보다 약 64% 낮아 핵심 타깃 부진이 지속됨.", m.sentences[1]);
check("미스틱: 가구도 자체 최저치", m.sentences[2] === "가구 시청률 역시 0.180%로 자체 최저치를 기록함.", m.sentences[2]);
check("미스틱: 변동 범위 안이어도 '안정'이라고 쓰지 않는다", !/안정|변동 범위/.test(m.sentences.join(" ")) && m.declineStreak === 4 && m.declineFromEp === 2);
check("같은 이력이라도 첫 회부터가 아니면 '최근 N회 중'", buildPerformanceSummary({ ...base, seriesStart: null, episodeNumber: 60 })!.sentences[0].includes("최근 6회 중 최저치"));

// 크래시2 최종회
const cd = ["2026-11-16", "2026-11-17", "2026-11-23", "2026-11-24", "2026-11-30", "2026-12-01", "2026-12-07", "2026-12-08", "2026-12-14", "2026-12-15", "2026-12-21", "2026-12-22"];
const cp = pts(cd, [0.77626, 0.85827, 0.80309, 1.01399, 0.88562, 1.44312, 0.85788, 1.09366, 0.64332, 1.0593, 1.15018, 0.87167]);
const ch = pts(cd, [2.7976, 3.66833, 3.58981, 4.41168, 3.57766, 4.402, 3.61101, 3.99653, 3.73564, 4.28007, 4.07333, 3.95562]);
const cIn: PerformanceSummaryInput = { ...base, p2049: cp, household: ch, seriesStart: "2026-11-16", episodeNumber: null, targetRank: 3, householdRank: 1, finale: { totalEpisodes: 12, predecessor: { label: "<연애박사>", p2049: 0.8314, household: 2.4999 }, season: { label: "시즌1", p2049Pct: 76.7, householdPct: 80.8, finaleP2049Pct: 46.4, finaleHouseholdPct: 59.8 } } };
const c = buildPerformanceSummary(cIn)!;
check(
  "크래시2 최종회 결산(4문장)",
  c.sentences.join(" ") ===
    "수도권 2049 최종회 시청률은 0.872%로 전회 대비 24.2% 하락하며 동시간대 3위로 종영함. 가구 시청률은 3.956%로 동시간대 1위를 기록함. 전체 평균은 전작 <연애박사>를 상회했으나, 시즌1 대비 수도권 2049는 77%, 가구는 81% 수준에 그침. 특히 최종회 수도권 2049는 시즌1 최종회의 46% 수준에 그침.",
  c.sentences.join(" ")
);
const mid = buildPerformanceSummary({ ...cIn, finale: null, p2049: cp.slice(0, 9), household: ch.slice(0, 9), targetRank: 4, changeWithinNoise: false })!;
check("핵심 타깃이 낮고 가구가 1위면 나눠 쓴다", mid.sentences.some((x) => x.includes("동시간대 1위이나, 핵심 타깃은 4위에 그침")), mid.sentences.join(" "));
check("한 회 하락은 '지속'이라고 쓰지 않는다", !mid.sentences.join(" ").includes("지속"));
check("가구 채널은 가구를 핵심 타깃으로", buildPerformanceSummary({ ...base, channelCode: "OLIFE", primary: "household" })!.sentences[0].startsWith("가구 시청률은 0.180%"));
check("0%는 하락률로 부풀리지 않는다", buildPerformanceSummary({ ...base, p2049: pts(md, [0.1, 0.1, 0.1, 0.1, 0.1, 0]) })!.sentences[0] === "수도권 2049 시청률은 0%를 기록함(동시간대 10위).");
check("시리즈 시작 전 기록은 뺀다", analyzeSeries([{ date: "2026-10-05", rating: 0.4 }, { date: "2026-12-20", rating: 0.223 }], "2026-12-20", 1)!.n === 1);
check("같은 시각의 다른 요일 재방을 뺀다", onlyBroadcastDays(pts(["2026-11-03", "2026-11-08", "2026-11-09", "2026-11-10"], [1, 0.2, 0.9, 1.7]), [1, 2], "2026-11-10").length === 3);

// 종영 확정
const info = { startDate: "2026-11-16", endDate: "2026-12-22", expectedEpisodes: 12 };
check("종료일·회차가 맞으면 종영", isFinale(info, "2026-12-22", null, cp));
check("회차가 모자라면 종영으로 보지 않는다", !isFinale(info, "2026-12-22", null, cp.slice(1)));
check("종료일 전이면 종영 아님", !isFinale(info, "2026-12-21", null, cp.slice(0, 11)));

// 재방 연결
check("자정 넘겨 끝난 본방은 자기 자신을 재방으로 잡지 않는다", !isRealRerun("23:15:51", "00:53:55", "23:15:51"));
check("자정 뒤 재방은 인정", isRealRerun("22:30:00", "00:20:00", "00:57:05"));
check("본방 끝과 맞물린 직재방은 인정", isRealRerun("20:00:00", "21:37:20", "21:37:16"));
check("같은 방송일 오전 방송은 재방이 아니다", !isRealRerun("23:15:51", "00:53:55", "08:10:00"));
const fixed = dropMislinkedSelfRerun({ matched_start_time: "23:15:51", matched_end_time: "00:53:55", self_rerun_start_time: "23:15:51", self_rerun_rating: 0.04821, self_rerun_type: "당일재방" as const });
check("잘못 연결된 재방 값은 비운다", fixed.self_rerun_rating === null && fixed.self_rerun_type === null);

const cross = dropMislinkedReruns({ matched_start_time: "22:29:52", matched_end_time: "00:20:00", self_rerun_start_time: "00:57:05", self_rerun_rating: 0.088, self_rerun_type: "직재방" as const, rerun_program_name: "나는SOLO", rerun_start_time: "14:25:38", rerun_rating: 0, rerun_type: "당일재방" as const, retention_pct: 0 });
check("본방 전에 나간 다른 채널 방송은 당일재방으로 잡지 않는다(자체 직재방은 유지)", cross.rerun_start_time === null && cross.retention_pct === null && cross.self_rerun_rating === 0.088);

// 방송시간 비교
const a = compareAirtime({ start: "21:54:59", end: "22:57:09" }, [{ start: "22:00:25", end: "22:48:40" }, { start: "23:02:06", end: "00:14:34" }])!;
check("두 부분 편성 — 선행 5분 26초·중복 48분 15초·종료 차이 77분 25초", durationText(a.leadSec) === "5분 26초" && durationText(a.overlapSec) === "48분 15초" && durationText(a.endDiffSec) === "77분 25초");
check("두 부분 편성 — 공백 중 단독 8분 29초, 우리 종료 뒤 경쟁작 72분 28초", durationText(a.oursGapSec) === "8분 29초" && durationText(a.rivalAfterSec) === "72분 28초");

console.log(`\n${pass} pass, ${fails.length} fail`);
if (fails.length) process.exit(1);
