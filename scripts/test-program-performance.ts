// 프로그램 성과(작품 × 채널 비교) 테스트 — 테스트 프레임워크 없이 tsx로 실행. DB·네트워크 접근 없음(가짜 DB, 합성 픽스처).
// 실행: npm run test:program-performance
//
// 보증하는 것: 인수 경로(오리지널 드라마·예능 한 작품의 채널별 실적·채널 일평균 대비·동슬롯 대비가 한 결과에 함께 나옴), 지표 분리,
// 0/NULL/중복/정정/타깃 중복/소표본/산출 불가 처리, 분류 규칙(승인 메타데이터만), 다른 시즌 분리, 캐시 키 분리, 기존 엔진 무변경.
// 보증하지 못하는 것: 운영 데이터에서의 값(합성 사례의 이름·수치는 실제 채널 성과가 아니다).
import { computeContentFit, computeSlotComparison, type ContentFitAiring } from "../src/lib/contentFit";
import { matchPlanRow, namesCompatible, normalizePlanRows, planNameKey } from "../src/lib/idealSchedule/planEpisodes";
import { cleanDisplayName, hasSeasonSibling, trailingSeasonOf, workDisplayName } from "../src/lib/purchaseSim/displayName";
import { allFirstRunRuleFor } from "../src/lib/broadcastPattern/followRule";
import { findAutoAliases, type AliasSourceRow } from "../src/lib/purchaseSim/autoAlias";
import { originalCompareOf, type OriginalSeries } from "../src/lib/programPerformance/originalCompare";
import { channelDailyMean, channelLineOf, classifyWork, dedupeAirings, describeRow, directionOfRatio, episodeSeries, extremesOf, extremesTextOf, matchesAiringFilter, ratioOf, insightsOf, shareStat, slotLinesOf, slotPartsOf, slotTextOf, trendTextOf, verdictOf, relText, assessmentOf, whereLineOf, shareLineOf, seriesTrendText, pickExtremes, slotLeadOf, periodTrendOf, type WorkAiring } from "../src/lib/programPerformance/metrics";
import { loadProgramPerformanceWith } from "../src/lib/programPerformance/sourceCore";
import { searchWorks } from "../src/lib/programPerformance/search";
import { performanceCacheKey } from "../src/lib/programPerformance/cacheKey";
import type { ChannelRow, PerformanceQuery, SlotLine } from "../src/lib/programPerformance/types";
import { FakeDb } from "./lib/fakeSupabase";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
  console.log(`${cond ? "✅" : "❌"} ${name}${!cond && detail ? ` — ${detail}` : ""}`);
}
const near = (a: number | null | undefined, b: number, eps = 1e-9) => a !== null && a !== undefined && Math.abs(a - b) < eps;
function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

// ── 1. 순수 함수 ─────────────────────────────────────────────
{
  const r0 = ratioOf(0, 0.5);
  check("0인 실적과 양수 기준값은 유효한 0배", r0.ratio === 0 && r0.direction === "LOWER" && r0.naReason === null);
  const rz = ratioOf(0.2, 0);
  check("기준값 0이면 배율 산출 불가·절대 차이만", rz.ratio === null && near(rz.diff, 0.2) && rz.naReason !== null && rz.direction === "HIGHER");
  const rn = ratioOf(0.2, null);
  check("기준값 NULL이면 산출 불가(0으로 채우지 않음)", rn.ratio === null && rn.diff === null && rn.direction === "NA");
  const rv = ratioOf(null, 0.3);
  check("실적 NULL이면 산출 불가", rv.ratio === null && rv.direction === "NA");
  check("1배 근처는 표시 자릿수로 반올림해 '비슷'(과장 금지)", directionOfRatio(1.004) === "SIMILAR" && directionOfRatio(1.006) === "HIGHER" && directionOfRatio(0.994) === "LOWER");

  const cd = channelDailyMean(
    [
      { date: "2026-07-01", rating: 0.4, createdAt: "a" },
      { date: "2026-07-01", rating: 0.4, createdAt: "b" }, // 같은 값 중복 — 한 번만
      { date: "2026-07-02", rating: 0.5, createdAt: "a" },
      { date: "2026-07-02", rating: 0.7, createdAt: "c" }, // 정정 — 최근 값
      { date: "2026-07-03", rating: null, createdAt: "a" }, // 측정 없음
      { date: "2026-07-09", rating: 9, createdAt: "a" }, // 기간 밖
    ],
    "2026-07-01",
    "2026-07-05",
    "개인2049"
  );
  check("채널 일평균: 날짜당 한 값·중복 1회·정정은 최근 값·NULL 제외", near(cd.mean, (0.4 + 0.7) / 2) && cd.validDays === 2 && cd.conflictDays === 1 && cd.periodDays === 5, JSON.stringify(cd));

  const dd = dedupeAirings([
    { programId: "p", date: "2026-07-01", startTime: "21:00:00", endTime: null, rating: 1, firstRun: true, episode: 1, createdAt: "a" },
    { programId: "p", date: "2026-07-01", startTime: "21:00:00", endTime: null, rating: 1.1, firstRun: true, episode: 1, createdAt: "b" },
  ]);
  check("같은 방영의 중복 행은 한 번(최근 적재 값)", dd.length === 1 && dd[0].rating === 1.1);

  check("본재 필터: <본>=본방, 표시 없음(null)·<재>는 '본방 표시 없음'(원본에 <재> 표시가 없는 현실 반영)", matchesAiringFilter(true, "first") && !matchesAiringFilter(null, "first") && matchesAiringFilter(null, "rerun") && matchesAiringFilter(false, "rerun") && !matchesAiringFilter(true, "rerun"));
  check("분류: 오리지널드라마만 있으면 오리지널 드라마", classifyWork(["오리지널드라마", "오리지널드라마"]).cls === "ORIGINAL_DRAMA");
  check("분류: 기록 없으면 미확인(비오리지널로 확정하지 않음)", classifyWork([]).cls === "UNCONFIRMED");
  check("분류: 채널별 분류가 다르면 확인 필요", classifyWork(["오리지널예능", "독점예능"]).cls === "CONFLICT");
  check("분류: 구매예능은 오리지널로 바꾸지 않음", classifyWork(["구매예능"]).cls === "OTHER_FEATURED");

  check("설명: 채널 평균 높음·슬롯 낮음", describeRow("HIGHER", "LOWER", "OK").includes("슬롯의 기준에는 못 미침"));
  check("설명: 채널 평균 낮음·슬롯 높음", describeRow("LOWER", "HIGHER", "OK").includes("해당 슬롯에서는 기준을 웃돎"));
  check("설명: 둘 다 낮아도 교체 권고로 바꾸지 않음", !/교체(하세요|권고)/.test(describeRow("LOWER", "LOWER", "OK")) && describeRow("LOWER", "LOWER", "OK").includes("확인"));
  check("설명: 소표본은 판단 보류 병기", describeRow("HIGHER", "HIGHER", "SMALL").includes("보류") && describeRow("HIGHER", "HIGHER", "NONE").includes("판단 보류"));
  check("설명: 산출 불가면 우열을 정하지 않음", describeRow("NA", "HIGHER", "OK").includes("산출 불가"));
}

// ── 2. 기존 엔진 무변경 + 슬롯 비교가 같은 정의를 쓰는가 ───────────────────
{
  const air: ContentFitAiring[] = [];
  const asOf = "2026-09-27";
  for (let i = 0; i < 84; i++) {
    const date = addDays(asOf, -i);
    for (let k = 0; k < 3; k++) air.push({ programId: `F${k}`, date, startTime: `21:0${k}:00`, rating: 1 + 0.01 * k, reach: null, timeSpentShare: null, firstRun: null });
    if (i % 7 === 0) air.push({ programId: "W", date, startTime: "21:30:00", rating: 1.5, reach: null, timeSpentShare: null, firstRun: true });
  }
  const before = JSON.stringify(computeContentFit(air, asOf));
  const sc = computeSlotComparison(air, ["W"]);
  const after = JSON.stringify(computeContentFit(air, asOf));
  check("슬롯 비교 함수가 기존 콘텐츠 적합도 결과를 바꾸지 않음", before === after);
  const item = computeContentFit(air, asOf).items.find((i) => i.programId === "W")!;
  check("단일 program_id·같은 창이면 슬롯 비교 = 콘텐츠 적합도 slotIndex", near(sc.shrunkIndex, item.slotIndex ?? -1, 1e-12), `${sc.shrunkIndex} vs ${item.slotIndex}`);
  const sc2 = computeSlotComparison(air.map((a) => (a.programId === "W" && a.date < "2026-08-01" ? { ...a, programId: "W2" } : a)), ["W", "W2"]);
  check("한 작품의 표기 변형(program_id 2개)을 합쳐도 같은 값(비교군에서 함께 제외)", near(sc2.shrunkIndex, sc.shrunkIndex ?? -1, 1e-12));
}

// ── 3. 합성 운영 형태 DB ─────────────────────────────────────
const START = "2026-06-29"; // 월요일
const WEEKS = 12;
const END = addDays(START, WEEKS * 7 - 1);

function buildDb() {
  const db = new FakeDb();
  db.seed("channels", [
    { id: "c-ena", code: "ENA", name: "ENA", primary_target: "수도권 개인2049" },
    { id: "c-drama", code: "ENA_DRAMA", name: "ENA DRAMA", primary_target: "수도권 개인2049" },
    { id: "c-play", code: "ENA_PLAY", name: "ENA PLAY", primary_target: "수도권 개인2049" },
    { id: "c-olife", code: "OLIFE", name: "OLIFE", primary_target: "National 유료방송가입가구" },
    { id: "c-story", code: "ENA_STORY", name: "ENA STORY", primary_target: "National 유료방송가입가구" },
    { id: "c-sky", code: "SKYUHD", name: "skyUHD", primary_target: "National 유료방송가입가구" },
  ]);
  db.seed("targets", [
    { id: "t-p2049", label: "수도권 2049" },
    { id: "t-r2049", label: "개인2049" },
    { id: "t-phh", label: "전국 유료가구" },
    { id: "t-rhh", label: "National 유료방송가입가구" },
  ]);
  // 작품 식별: 테스트드라마(시즌1, ENA·ENA_DRAMA·ENA_PLAY), 테스트드라마2(다른 시즌 — 별개), 테스트예능(ENA·OLIFE)
  db.seed("program_identity", [
    { key: "테스트드라마", group_key: "테스트드라마", display_name: "테스트 드라마", own_channels: ["ENA", "ENA_DRAMA", "ENA_PLAY"], airings_total: 60, last_date: END, first_date: START },
    { key: "테스트드라마2", group_key: "테스트드라마2", display_name: "테스트 드라마2", own_channels: ["ENA"], airings_total: 3, last_date: END, first_date: START },
    { key: "테스트예능", group_key: "테스트예능", display_name: "테스트 예능", own_channels: ["ENA", "OLIFE"], airings_total: 30, last_date: END, first_date: START },
    { key: "필러", group_key: "필러", display_name: "필러", own_channels: ["ENA"], airings_total: 999, last_date: END, first_date: START },
  ]);
  db.seed("program_alias", [{ alias_key: "테스트드라마스페셜", group_key: "테스트드라마", status: "candidate", rule: "manual", source: "RULE_DB" }]);
  db.seed("programs", [
    { id: "p-dr-ena", channel_id: "c-ena", canonical_name: "테스트 드라마" },
    { id: "p-dr-drama", channel_id: "c-drama", canonical_name: "테스트,드라마" },
    { id: "p-dr2-ena", channel_id: "c-ena", canonical_name: "테스트 드라마2" },
    { id: "p-va-ena", channel_id: "c-ena", canonical_name: "테스트 예능" },
    { id: "p-va-olife", channel_id: "c-olife", canonical_name: "테스트예능" },
    { id: "p-dr-play", channel_id: "c-play", canonical_name: "테스트드라마" },
    { id: "p-dr-sky", channel_id: "c-sky", canonical_name: "테스트 드라마" },
    ...["ena", "drama", "play", "olife"].flatMap((c) => [0, 1, 2].flatMap((k) => [10, 21].map((h) => ({ id: `f-${c}-${h}-${k}`, channel_id: `c-${c}`, canonical_name: `필러${c}${h}${k}` })))),
  ]);
  // 승인 메타데이터: 드라마는 ENA 행에만, 예능은 OLIFE 행에만 분류가 있다(다른 채널 재방에도 작품 속성 유지 확인)
  db.seed("featured_content", [
    { program_id: "p-dr-ena", category: "오리지널드라마" },
    { program_id: "p-va-olife", category: "오리지널예능" },
  ]);

  const ratings: Record<string, unknown>[] = [];
  const CH_LEVEL: Record<string, { tid: string; v: number }> = { "c-ena": { tid: "t-r2049", v: 0.5 }, "c-drama": { tid: "t-r2049", v: 0.3 }, "c-play": { tid: "t-r2049", v: 0.2 }, "c-olife": { tid: "t-rhh", v: 0.8 }, "c-story": { tid: "t-rhh", v: 0.6 } };
  const progTarget: Record<string, string> = { "c-ena": "t-p2049", "c-drama": "t-p2049", "c-play": "t-p2049", "c-olife": "t-phh" };
  const FILLER: Record<string, Record<number, number>> = { "c-ena": { 10: 0.2, 21: 1.0 }, "c-drama": { 10: 0.1, 21: 0.6 }, "c-play": { 10: 0.05, 21: 0.3 }, "c-olife": { 10: 0.5, 21: 1.5 } };
  for (let i = 0; i < WEEKS * 7; i++) {
    const date = addDays(START, i);
    for (const [cid, cl] of Object.entries(CH_LEVEL)) {
      ratings.push({ source_type: "nielsen_daily", channel_id: cid, program_id: null, target_id: cl.tid, broadcast_date: date, start_time: null, rating: cl.v, rank: 5, created_at: "2026-01-01" });
      // 랭킹 시트가 아닌 채널 단위 행(순위 없음)은 채널 일평균에 섞이지 않아야 한다
      ratings.push({ source_type: "nielsen_daily", channel_id: cid, program_id: null, target_id: cl.tid, broadcast_date: date, start_time: null, rating: 99, rank: null, created_at: "2026-01-01" });
    }
    for (const [cid, hours] of Object.entries(FILLER)) {
      const c = cid.slice(2);
      for (const h of [10, 21]) for (let k = 0; k < 3; k++) ratings.push({ source_type: "nielsen_daily", channel_id: cid, program_id: `f-${c}-${h}-${k}`, target_id: progTarget[cid], broadcast_date: date, start_time: `${h}:${k}0:00`, rating: hours[h], is_first_run: null, episode_number: null, created_at: "2026-01-01" });
    }
  }
  // 테스트 드라마: ENA 수요일 21:30 본방 12회(1.2, 슬롯 1.0 대비 높음·채널 0.5 대비 높음), ENA_DRAMA 매일 10:30 재방(0.15, 슬롯 0.1 대비 높음·채널 0.3 대비 낮음)
  for (let w = 0; w < WEEKS; w++) {
    const wed = addDays(START, w * 7 + 2);
    ratings.push({ source_type: "nielsen_daily", channel_id: "c-ena", program_id: "p-dr-ena", target_id: "t-p2049", broadcast_date: wed, start_time: "21:30:00", end_time: "22:40:00", rating: 1.2, is_first_run: true, episode_number: w + 1, created_at: "2026-01-01" });
    // 같은 방영의 다른 타깃 행 — 방영 수를 늘리면 안 됨
    ratings.push({ source_type: "nielsen_daily", channel_id: "c-ena", program_id: "p-dr-ena", target_id: "t-phh", broadcast_date: wed, start_time: "21:30:00", rating: 2.5, is_first_run: true, episode_number: w + 1, created_at: "2026-01-01" });
    for (let d = 3; d < 7; d++) ratings.push({ source_type: "nielsen_daily", channel_id: "c-drama", program_id: "p-dr-drama", target_id: "t-p2049", broadcast_date: addDays(START, w * 7 + d), start_time: "10:30:00", rating: w === 0 && d === 3 ? 0 : 0.15, is_first_run: false, episode_number: w + 1, created_at: "2026-01-01" });
  }
  // 첫 방영 중복 적재(같은 방영 두 벌)
  ratings.push({ source_type: "nielsen_daily", channel_id: "c-ena", program_id: "p-dr-ena", target_id: "t-p2049", broadcast_date: addDays(START, 2), start_time: "21:30:00", rating: 1.2, is_first_run: true, episode_number: 1, created_at: "2026-01-02" });
  // ENA PLAY: 2일만 방영(소표본)
  // skyUHD 수기 파일(source_type=skyuhd, 타깃 없음): 값 3건 + 0(실측 0) 1건
  [0.02, 0.03, 0.04, 0].forEach((v, k) => ratings.push({ source_type: "skyuhd", channel_id: "c-sky", program_id: "p-dr-sky", target_id: null, broadcast_date: addDays(START, 8 + k), start_time: "10:40:00", end_time: "11:50:00", rating: v, created_at: "2026-01-01" }));
  for (const d of [5, 12]) ratings.push({ source_type: "nielsen_daily", channel_id: "c-play", program_id: "p-dr-play", target_id: "t-p2049", broadcast_date: addDays(START, d), start_time: "21:30:00", rating: 0.4, is_first_run: false, episode_number: 1, created_at: "2026-01-01" });
  // 다른 시즌(합쳐지면 안 됨)
  ratings.push({ source_type: "nielsen_daily", channel_id: "c-ena", program_id: "p-dr2-ena", target_id: "t-p2049", broadcast_date: END, start_time: "21:30:00", rating: 3.0, is_first_run: true, episode_number: 1, created_at: "2026-01-01" });
  // 테스트 예능: ENA 토 21:30 본방(0.8 — 채널 0.5보다 높고 슬롯 1.0보다 낮음), OLIFE 일 10:30 재방(가구 0.9 — 채널 0.8보다 높고 슬롯 0.5보다 높음)
  for (let w = 0; w < WEEKS; w++) {
    ratings.push({ source_type: "nielsen_daily", channel_id: "c-ena", program_id: "p-va-ena", target_id: "t-p2049", broadcast_date: addDays(START, w * 7 + 5), start_time: "21:30:00", rating: 0.8, is_first_run: true, episode_number: w + 1, created_at: "2026-01-01" });
    ratings.push({ source_type: "nielsen_daily", channel_id: "c-olife", program_id: "p-va-olife", target_id: "t-phh", broadcast_date: addDays(START, w * 7 + 6), start_time: "10:30:00", rating: 0.9, is_first_run: false, episode_number: w + 1, created_at: "2026-01-01" });
  }
  db.seed("ratings", ratings);
  // 경쟁 채널: tvN에서 테스트드라마 월 20시 <재> 4회(2049 0.3·가구 0.6), 같은 이름의 자사 채널 항목(ENA)은 빠져야 함, 다른 작품은 섞이지 않아야 함
  const comp: Record<string, unknown>[] = [];
  const compDay: Record<string, unknown>[] = [];
  for (let w = 0; w < 4; w++) {
    const mon = addDays(START, w * 7);
    for (const [sheet, v] of [["개인2049", 0.3], ["유료방송가구", 0.6]] as const) {
      comp.push({ broadcast_date: mon, competitor_name: "tvN", start_time: "20:00:00", program_name: "테스트 드라마<재>", norm_program_name: "테스트드라마", target_label: sheet, rating: v, share: 2 });
      comp.push({ broadcast_date: mon, competitor_name: "ENA", start_time: "21:30:00", program_name: "테스트 드라마<본>", norm_program_name: "테스트드라마", target_label: sheet, rating: 9, share: 9 });
      comp.push({ broadcast_date: mon, competitor_name: "tvN", start_time: "22:00:00", program_name: "다른드라마", norm_program_name: "다른드라마", target_label: sheet, rating: 5, share: 5 });
    }
    // 같은 방영 중복 행
    comp.push({ broadcast_date: mon, competitor_name: "tvN", start_time: "20:00:00", program_name: "테스트 드라마<재>", norm_program_name: "테스트드라마", target_label: "개인2049", rating: 0.3, share: 2 });
  }
  for (let i = 0; i < WEEKS * 7; i++) {
    const date = addDays(START, i);
    compDay.push({ competitor_name: "tvN", target_id: "t-r2049", broadcast_date: date, rank: 1, rating: 0.2, created_at: "2026-01-01" });
    compDay.push({ competitor_name: "tvN", target_id: "t-rhh", broadcast_date: date, rank: 1, rating: 0.5, created_at: "2026-01-01" });
    compDay.push({ competitor_name: "tvN", target_id: "t-r2049", broadcast_date: date, rank: null, rating: 99, created_at: "2026-01-01" });
  }
  db.seed("competitor_program_target_ratings", comp);
  db.seed("competitor_ratings", compDay);
  return db;
}

const fitLookup = async (code: string) => (code === "ENA" ? { asOf: END, windowFrom: addDays(END, -83), items: [{ programId: "p-dr-ena", tag: "KEEP", tier: "FORMAL", sampleDays: 12, airings: 12 }] } : null);
const Q = (over: Partial<PerformanceQuery> = {}): PerformanceQuery => ({ groupKey: "테스트드라마", channels: null, from: null, to: null, airing: "all", targetMode: "kpi", ...over });
const rowOf = (rows: ChannelRow[], code: string) => rows.find((r) => r.channelCode === code)!;

async function main() {
  const db = buildDb();

  // 인수 경로 1: 오리지널 드라마 → 채널별 표 → 재방만 보기
  const r = (await loadProgramPerformanceWith(db, Q(), { fitLookup }))!;
  const all = r.groups.flatMap((g) => g.rows);
  const ena = rowOf(all, "ENA");
  const drama = rowOf(all, "ENA_DRAMA");
  check("[인수1] 오리지널 드라마로 분류(ENA 행의 승인 분류가 다른 채널 재방에도 유지)", r.classification.cls === "ORIGINAL_DRAMA");
  check("[인수1] 한 결과에 채널별 실적·채널 일평균 대비·동슬롯 대비가 함께 나옴", [ena, drama].every((x) => x.status === "OBSERVED" && x.programAvg !== null && x.vsChannel.ratio !== null && x.slot?.ratio.ratio !== null));
  check("ENA: 작품 평균 1.2(타깃 행 중복·같은 방영 두 벌이 방영 수를 늘리지 않음)", near(ena.programAvg, 1.2) && ena.airings === WEEKS && ena.days === WEEKS, `${ena.airings}/${ena.programAvg}`);
  check("ENA: 채널 일평균 0.5(순위 없는 채널 행 99 미포함, 기본 기간=작품 첫 관측일부터)", near(ena.channelDaily?.mean, 0.5) && ena.channelDaily?.validDays === WEEKS * 7 - 2, JSON.stringify(ena.channelDaily));
  check("ENA: 채널 대비 2.4배·높음", near(ena.vsChannel.ratio, 2.4) && ena.vsChannel.direction === "HIGHER");
  check("ENA: 동슬롯 대비 높음(슬롯 기준 1.0)", ena.slot!.ratio.direction === "HIGHER" && ena.slot!.ratio.ratio! > 1 && ena.slot!.ratio.ratio! < 1.2);
  check("ENA_DRAMA: 0 시청률 포함 평균(0은 유효)", near(drama.programAvg, (0.15 * (WEEKS * 4 - 1)) / (WEEKS * 4)));
  check("ENA_DRAMA: 채널 일평균보다 낮지만 슬롯에서는 높음 — 두 지표 분리", drama.vsChannel.direction === "LOWER" && drama.slot!.ratio.direction === "HIGHER" && drama.summary.includes("해당 슬롯에서는 기준을 웃돎"), drama.summary);
  check("본재 구성: ENA 본방만, ENA_DRAMA 재방만", ena.firstRun.airings === WEEKS && ena.rerun.airings === 0 && drama.rerun.airings === WEEKS * 4);
  check("ENA_PLAY: 소표본(2일)은 판단 보류", rowOf(all, "ENA_PLAY").sampleState === "NONE" && rowOf(all, "ENA_PLAY").summary.includes("판단 보류"));
  check("ENA_STORY: 프로그램 자료 없음 상태(미방영·0으로 확정 안 함)", (() => { const s = rowOf(all, "ENA_STORY"); return s.status === "NO_PROGRAM_DATA" && s.programAvg === null && s.vsChannel.ratio === null; })());
  check("OLIFE: 이 작품 방영 기록 없음 → 관측 없음", rowOf(all, "OLIFE").status === "NO_OBSERVATION");
  { const sky = rowOf(all, "SKYUHD");
  check("skyUHD: 수기 파일 방영을 적음(4회·가구 그룹, 0 도 평균에 넣음 → 0.0225)", sky.status === "OBSERVED" && sky.kpiGroup === "HH" && sky.airings === 4 && sky.days === 4 && near(sky.programAvg, 0.0225), JSON.stringify([sky.status, sky.airings, sky.programAvg]));
  check("skyUHD: 채널 하루 자료가 없으면 대비 없음·슬롯 대비는 계산하지 않음, 방송 기록에 0 도 값으로 오름", sky.vsChannel.ratio === null && sky.slot === null && r.airings.filter((a) => a.channelCode === "SKYUHD").length === 4 && r.airings.filter((a) => a.channelCode === "SKYUHD" && a.rating === 0).length === 1); }
  check("2049·가구 KPI 그룹 분리", r.groups.length === 2 && r.groups.every((g) => g.rows.every((x) => x.kpiGroup === g.kpiGroup)));
  check("다른 시즌(테스트드라마2)이 합쳐지지 않음", !ena.programIds.includes("p-dr2-ena") && !r.airings.some((a) => a.rating === 3));
  check("연결 확인 필요 후보는 합치지 않고 안내만", r.work.candidateKeys.includes("테스트드라마스페셜") && r.notes.some((n) => n.includes("연결 확인 필요")));
  check("현재 판정은 최근 12주 기준과 평가 기간을 함께 반환", ena.fit?.tag === "KEEP" && ena.fit.windowFrom === addDays(END, -83));
  check("기간: 작품 첫 관측일·첫 본방일·최신 자료일 구분", r.period.workFirstObserved === addDays(START, 2) && r.period.workFirstFirstRun === addDays(START, 2) && r.period.latestDataDate === END && r.period.dbFirstDate === START);
  check("총계: 방영 채널 4(skyUHD 수기 포함)·고유 회차 12", r.totals.channels === 4 && r.totals.episodes === WEEKS, JSON.stringify(r.totals));

  const rr = (await loadProgramPerformanceWith(db, Q({ airing: "rerun" }), { fitLookup }))!;
  const all2 = rr.groups.flatMap((g) => g.rows);
  check("[인수1] 재방만 보기: ENA는 해당 조건 방영 없음, ENA_DRAMA 값 유지", rowOf(all2, "ENA").airings === 0 && rowOf(all2, "ENA").programAvg === null && near(rowOf(all2, "ENA_DRAMA").programAvg, drama.programAvg ?? -1));
  check("본재 전환이 채널 일평균(전일 기준)을 바꾸지 않음", near(rowOf(all2, "ENA").channelDaily?.mean, 0.5) && near(rowOf(all2, "ENA_DRAMA").channelDaily?.mean, 0.3));
  check("본재 전환에도 슬롯 비교 창은 같음", rowOf(all2, "ENA_DRAMA").slot?.windowFrom === drama.slot?.windowFrom);

  // 인수 경로 2: 오리지널 예능 → KPI/공통 타깃 전환 → 근거 방송
  const v = (await loadProgramPerformanceWith(db, Q({ groupKey: "테스트예능" }), { fitLookup }))!;
  const vAll = v.groups.flatMap((g) => g.rows);
  const vEna = rowOf(vAll, "ENA");
  const vOl = rowOf(vAll, "OLIFE");
  check("[인수2] 오리지널 예능으로 분류(OLIFE 행 분류가 ENA 본방에도 유지)", v.classification.cls === "ORIGINAL_VARIETY");
  check("[인수2] ENA: 채널 평균보다 높지만 슬롯 기준에는 못 미침", vEna.vsChannel.direction === "HIGHER" && vEna.slot!.ratio.direction === "LOWER" && vEna.summary.includes("못 미침"), vEna.summary);
  check("[인수2] OLIFE는 가구 그룹, 가구 타깃 값으로 계산", vOl.kpiGroup === "HH" && near(vOl.programAvg, 0.9) && near(vOl.channelDaily?.mean, 0.8));
  check("[인수2] 근거 방송이 채널·날짜·시각·본재·값을 가짐", v.airings.length === WEEKS * 2 && v.airings.every((a) => a.channelCode && a.date && a.rating !== null && a.firstRun !== undefined));
  const vc = (await loadProgramPerformanceWith(db, Q({ groupKey: "테스트예능", targetMode: "common2049" }), { fitLookup }))!;
  const vcOl = rowOf(vc.groups.flatMap((g) => g.rows), "OLIFE");
  check("[인수2] 공통 2049 전환: OLIFE에 2049 프로그램 행이 없으면 값을 만들지 않음", vcOl.programAvg === null && vcOl.status !== "OBSERVED" && vc.groups.length === 1 && vc.groups[0].kpiGroup === "2049");
  check("공통 타깃 모드에서는 KPI 기준 판정을 붙이지 않음", vc.groups[0].rows.every((x) => x.fit === null));

  // 기간 지정·미래 종료일
  const p = (await loadProgramPerformanceWith(db, Q({ from: addDays(START, 28), to: addDays(END, 30) }), { fitLookup }))!;
  const pEna = rowOf(p.groups.flatMap((g) => g.rows), "ENA");
  check("조회 종료일이 최신 자료일 뒤면 최신 자료일까지만(미래 0 채움 없음)", p.period.to === END && pEna.channelDaily?.periodDays === WEEKS * 7 - 28 && p.notes.some((n) => n.includes("최신 자료일")));
  check("분자·분모 같은 조회 기간", pEna.observedFrom! >= addDays(START, 28) && pEna.channelDaily!.firstDate === addDays(START, 28));

  // 분류 필터(검색)가 채널 평균을 바꾸지 않음 — 비교 기준은 작품 선택과 무관
  const db2 = buildDb();
  db2.rows("featured_content").length = 0;
  const u = (await loadProgramPerformanceWith(db2, Q(), { fitLookup }))!;
  check("분류 메타데이터가 없으면 미확인이지만 성과 조회는 그대로", u.classification.cls === "UNCONFIRMED" && near(rowOf(u.groups.flatMap((g) => g.rows), "ENA").channelDaily?.mean, 0.5) && near(rowOf(u.groups.flatMap((g) => g.rows), "ENA").programAvg, 1.2));

  // 캐시 키: 다른 조건이 섞이지 않음
  const keys = new Set([Q(), Q({ airing: "rerun" }), Q({ targetMode: "common2049" }), Q({ channels: ["ENA"] }), Q({ from: "2026-07-01" }), Q({ groupKey: "테스트예능" })].map(performanceCacheKey));
  check("캐시 키가 작품·본재·타깃·채널·기간마다 다름", keys.size === 6);

  // 검색: 식별 계층 재사용 + 분류 필터
  const base = new FakeDb();
  for (const t of ["program_identity", "programs", "featured_content", "channels", "targets", "ratings"]) base.seed(t, db.snapshot(t).map(({ id, ...rest }) => ({ ...rest, id })));
  const row = (key: string, name: string, chans: string[]) => ({ key, group_key: key, display_name: name, own_channels: chans, comp_channels: [], airings_total: 10, airings_91d: 5, first_date: START, last_date: END, is_special: false, is_exact: false, is_prefix: true, is_contains: true, jamo_sim: 0.8, jamo_wsim: 0.8, token_hits: 1 });
  const sdb = {
    from: (t: string) => base.from(t),
    rpc: () => Promise.resolve({ data: [row("테스트드라마", "테스트 드라마", ["ENA"]), row("테스트예능", "테스트 예능", ["ENA", "OLIFE"]), row("경쟁작", "경쟁작", [])] as unknown, error: null }),
  };
  const s1 = await searchWorks(sdb, "테스트", "all", END);
  check("검색: 자사 방영 이력 없는 후보 제외", s1.length === 2 && !s1.some((s) => s.groupKey === "경쟁작"));
  const s2 = await searchWorks(sdb, "테스트", "variety", END);
  check("검색: 오리지널 예능 필터", s2.length === 1 && s2[0].groupKey === "테스트예능");
  const s3 = await searchWorks(sdb, "", "drama", END);
  check("빠른 진입: 검색어 없이 오리지널 드라마 목록", s3.length === 1 && s3[0].groupKey === "테스트드라마" && s3[0].classification === "ORIGINAL_DRAMA");
  const s4 = await searchWorks(sdb, "", "all", END);
  check("첫 화면: 검색어 없이 '전체'면 ENA 최근 2주 방영 오리지널(마지막 방영일 순)", s4.length === 2 && s4[0].groupKey === "테스트예능" && s4[0].lastDate === addDays(START, 82) && s4[1].lastDate === addDays(START, 79), JSON.stringify(s4.map((s) => [s.groupKey, s.lastDate])));

  // 월간 추이 — 같은 달·같은 구간의 채널 평균과 짝, 방영 없는 달은 0이 아니라 NULL
  const mEna = ena.monthly;
  check("월간: 조회 기간의 달마다 한 칸(첫 달·마지막 달은 기간에 맞춰 잘림)", mEna.length === 3 && mEna[0].month === "2026-07" && mEna[0].from === addDays(START, 2) && !mEna[0].partial && mEna[2].to === END && mEna[2].partial, JSON.stringify(mEna.map((m) => [m.month, m.from, m.to])));
  check("월간: 작품 평균·채널 평균이 같은 달 값(ENA 1.2 vs 0.5)", mEna.every((m) => near(m.programAvg, 1.2) && near(m.channelAvg, 0.5) && m.vsChannel.direction === "HIGHER"));
  check("월간: 채널 평균 일수는 그 달의 조회 구간 일수", mEna[1].periodDays === 31 && mEna[1].channelValidDays === 31);
  const pm = rowOf(all, "ENA_PLAY").monthly;
  const noAir = pm.find((m) => m.airings === 0);
  check("월간: 방영 없는 달은 작품 평균 NULL(0으로 잇지 않음)·채널 평균은 유지", !!noAir && noAir.programAvg === null && noAir.vsChannel.ratio === null && near(noAir.channelAvg, 0.2), JSON.stringify(noAir));
  const rm = rowOf(all2, "ENA").monthly;
  check("월간: 본재 필터가 작품 쪽 관측만 바꿈(ENA 본방 외 → 방영 없음, 채널 평균 그대로)", rm.length === 0 || rm.every((m) => m.airings === 0 && near(m.channelAvg, 0.5)));

  // 채널별 첫 줄 — 서버 고정 템플릿(사용자 지정 형식), 방영 기록이 있는 채널만
  const lineOf = (res: typeof r, code: string) => res.lines.find((l) => l.channelCode === code)?.text ?? "";
  check("첫 줄: 방영 기록 있는 채널만(관측 없음·자료 없음·제외 채널 없음)", r.lines.length === 4 && r.lines.map((l) => l.channelCode).join() === "ENA,ENA_DRAMA,ENA_PLAY,SKYUHD", r.lines.map((l) => l.channelCode).join());
  check("첫 줄: '채널: 값(타깃, 지수%)로 채널 평균 대비 차이 높음/낮음 (n회)' 형식", lineOf(r, "ENA") === "ENA: 1.200(2049, 240%)로 채널 평균 대비 140% 높음 (12회)", lineOf(r, "ENA"));
  check("첫 줄: 낮으면 '낮음', 지수와 차이가 어긋나지 않음(49% ↔ 51%)", lineOf(r, "ENA_DRAMA").includes("(2049, 49%)로 채널 평균 대비 51% 낮음 (48회)"), lineOf(r, "ENA_DRAMA"));
  check("첫 줄: 방송일 3일 미만은 표본 부족·판단 보류 표시(수치는 유지)", lineOf(r, "ENA_PLAY").includes("(2049, 200%)") && lineOf(r, "ENA_PLAY").endsWith("(2회, 실적 2일, 표본 부족·판단 보류)"), lineOf(r, "ENA_PLAY"));
  check("첫 줄: 지수 조각은 서버 값(화면 색 입히기용)", r.lines.find((l) => l.channelCode === "ENA")!.pieces[0].index === 240 && r.lines.find((l) => l.channelCode === "ENA")!.pieces[0].direction === "HIGHER");
  check("첫 줄: 강화·교체 같은 편성 권고 문구 없음", r.lines.every((l) => !/(강화|교체|유지하세요|늘리)/.test(l.text)));

  // 두 타깃 모드 — 채널마다 수도권 2049·전국 유료가구 둘 다, KPI 타깃 먼저, 같은 방영을 두 번 세지 않음
  const b = (await loadProgramPerformanceWith(db, Q({ targetMode: "both" }), { fitLookup }))!;
  const bAll = b.groups.flatMap((g) => g.rows);
  const bEna = bAll.filter((x) => x.channelCode === "ENA");
  check("두 타깃: ENA는 KPI(수도권 2049)와 전국 유료가구 두 행", bEna.length === 2 && bEna.some((x) => x.primary && x.targetLabel === "수도권 2049" && near(x.programAvg, 1.2)) && bEna.some((x) => !x.primary && x.targetLabel === "전국 유료가구" && near(x.programAvg, 2.5)));
  check("두 타깃: 채널 하루 자료가 없는 타깃은 대비 산출 불가(0으로 채우지 않음)", bEna.find((x) => !x.primary)!.vsChannel.ratio === null);
  check("두 타깃: 총계·근거 방송·첫 줄은 KPI 타깃 기준(두 번 세지 않음)", b.totals.airings === r.totals.airings && b.airings.length === r.airings.length && b.lines.length === r.lines.length, `${b.totals.airings}/${r.totals.airings} ${b.airings.length}/${r.airings.length}`);
  check("두 타깃: 최근 12주 판정은 KPI 타깃 행에만", bEna.find((x) => x.primary)!.fit?.tag === "KEEP" && bEna.find((x) => !x.primary)!.fit === null);
  check("두 타깃: skyUHD 제외 행은 한 번만", bAll.filter((x) => x.channelCode === "SKYUHD").length === 1);

  // 첫 줄 — 두 타깃 모드에서는 채널당 한 줄에 2049·가구 함께(KPI 타깃 먼저)
  const bLine = b.lines.find((l) => l.channelCode === "ENA")!.text;
  check("첫 줄(두 타깃): 채널당 한 줄, KPI(2049) 먼저 가구 함께", b.lines.filter((l) => l.channelCode === "ENA").length === 1 && bLine === "ENA: 1.200(2049, 240%)·2.500(가구, 산출 불가)로 채널 평균 대비 2049 140% 높음·가구 산출 불가 (12회)", bLine);
  check("첫 줄(두 타깃): 방향이 같으면 '각각'", channelLineOf("X", "X", [{ targetLabel: "전국 유료가구", programAvg: 0.032, airings: 11, days: 9, vsChannel: ratioOf(0.032, 0.049), sampleState: "OK" }, { targetLabel: "수도권 2049", programAvg: 0, airings: 11, days: 9, vsChannel: ratioOf(0, 0.006), sampleState: "OK" }]).text === "X: 0.032(가구, 65%)·0(2049, 0%)로 채널 평균 대비 각각 35%·100% 낮음 (11회)");

  // 경쟁 채널 — 같은 작품 이름의 경쟁채널 방영만, 자사 이름 항목 제외, 같은 방영 한 번만, 채널 평균은 순위 있는 행
  const tvn = r.competitors.filter((c) => c.competitorName === "tvN");
  const t2049 = tvn.find((c) => c.targetLabel === "수도권 2049")!;
  const thh = tvn.find((c) => c.targetLabel === "전국 유료가구")!;
  check("경쟁: tvN 2049·가구 두 행, 자사 이름(ENA) 항목 없음", tvn.length === 2 && !r.competitors.some((c) => c.competitorName === "ENA"));
  // 전체 기간(조회 시작일 미지정)에서는 경쟁채널을 자기 첫 방영일부터 센다(2026-10-27, 결이 다른 전쟁사: 원 방송 MBN 첫 방송이 자사 첫 방영보다 앞섬) → 첫 월요일(START) 포함 4회
  check("경쟁: 다른 작품·중복 행 제외, 전체 기간은 경쟁채널 첫 방영부터(4회)", t2049.airings === 4 && near(t2049.programAvg, 0.3) && t2049.rerunAirings === 4, JSON.stringify(t2049));
  check("경쟁: 채널 평균은 순위 있는 경쟁채널 하루 행 일평균", near(t2049.channelDaily?.mean, 0.2) && near(t2049.vsChannel.pct, 50) && near(thh.vsChannel.pct, 20));
  check("경쟁: 3일은 자료 적음", t2049.sampleState === "SMALL");
  check("경쟁: 첫 줄도 채널당 한 줄", r.competitorLines.length === 1 && r.competitorLines[0].text === "tvN: 0.300(2049, 150%)·0.600(가구, 120%)로 채널 평균 대비 각각 50%·20% 높음 (4회, 실적 4일, 표본 부족)", r.competitorLines[0]?.text);
  const rFirst = (await loadProgramPerformanceWith(db, Q({ airing: "first" }), { fitLookup }))!;
  check("경쟁: 본방만 보면 <재> 방영은 빠짐(행 없음)", rFirst.competitors.length === 0);

  // 선택 채널 분석(2×2) — 서버가 문구까지 확정, 방영 있는 행만
  const enaA = rowOf(r.groups.flatMap((g) => g.rows), "ENA");
  check("분석: 방영이 있는 행에만 analysis", !!enaA.analysis && r.groups.flatMap((g) => g.rows).filter((x) => x.airings === 0).every((x) => x.analysis === null));
  check("분석: 종합 평가는 태그·권고 없이 한 줄 + 근거 최대 2개", !!enaA.analysis && enaA.analysis.reasons.length <= 2 && !/(강화|교체|우상향|잠재력)/.test(enaA.analysis.verdict + enaA.analysis.reasons.join("")), enaA.analysis?.verdict);
  check("분석: 소표본(3일 미만)은 종합 평가 보류", rowOf(r.groups.flatMap((g) => g.rows), "ENA_PLAY").analysis?.verdict.includes("판단하기 어렵습니다") === true);
  check("분석: 실제 방영한 시간대만 비교(방영 없는 시간대 행 없음)", !!enaA.analysis && enaA.analysis.slots.every((s) => s.airings > 0));

  // ── 분석 순수 함수 ─────────────────────────────────────────────
  {
  const air = (date: string, rating: number | null, over: Partial<WorkAiring> = {}): WorkAiring => ({ programId: "w", date, startTime: "20:00:00", endTime: null, rating, firstRun: true, episode: null, ...over });
  // 회차: 본방만, 재방은 같은 회차라도 넣지 않음
  const eps = episodeSeries([air("2026-01-03", 0.2, { episode: 1 }), air("2026-01-04", 0.9, { episode: 1, firstRun: null }), air("2026-01-10", 0.4, { episode: 2 }), air("2026-01-17", 0.6, { episode: 3 }), air("2026-01-24", 0.8, { episode: 4 })]);
  check("회차 추이: 본방·회차 확인분만, 재방은 다음 회차로 잇지 않음", eps.length === 4 && near(eps[0].avg, 0.2) && eps[0].airings === 1);
  const t4 = trendTextOf(eps, [], "ENA");
  check("흐름: 회차 4개 이상은 전반·후반 평균", t4.startsWith("후반 회차 평균 상승") && t4.includes("전반 0.300%") && t4.includes("후반 0.700%"), t4);
  const t2 = trendTextOf(eps.slice(0, 2), [], "ENA");
  check("흐름: 회차 2~3개는 첫·최근 회차", t2.startsWith("최근 회차 상승") && t2.includes("1회") && t2.includes("2회"), t2);
  check("흐름: 근거가 하나뿐이면 '추이 자료 부족'(0을 안정으로 읽지 않음)", trendTextOf(eps.slice(0, 1), [], "ENA").startsWith("추이 자료 부족"));
  const ext = extremesOf([air("2026-01-03", 0.5), air("2026-01-10", 0.9), air("2026-01-17", 0.1), air("2026-01-24", 0.4)]);
  check("최고·최저·최근", !!ext && ext.best.rating === 0.9 && ext.worst.rating === 0.1 && ext.recent.date === "2026-01-24" && extremesTextOf(ext).startsWith("최고는"));
  check("최고·최저: 1건이면 나누지 않음", extremesOf([air("2026-01-03", 0.5)]) === null);
  // 시간대 비교: 토 20시(2026-01-03은 토요일) 비교 방송 15건 이상만 산출
  const others = Array.from({ length: 15 }, (_, i) => ({ date: "2026-01-31", startTime: "20:10:00", rating: 0.2 + (i === 0 ? 0.0 : 0) }));
  const sl = slotLinesOf([air("2026-01-03", 0.4), air("2026-01-10", 0.4), air("2026-01-17", 0.4), air("2026-01-04", 0.3, { startTime: "14:00:00" })], others, 15);
  const sat = sl.find((s) => s.dow === 6 && s.hourBlock === 20)!;
  const sun = sl.find((s) => s.dow === 0)!;
  check("시간대 비교: 같은 요일·시 다른 프로그램 단순 평균 대비", near(sat.compAvg, 0.2) && near(sat.vs.pct, 100) && sat.days === 3);
  check("시간대 비교: 비교 방송 부족은 산출 불가(0 아님)", sun.vs.ratio === null && sun.compAvg === null && (sun.vs.naReason ?? "").includes("15건 미만"));
  check("시간대 문구: 비교 가능한 구간이 하나면 한 줄", slotTextOf(sl).startsWith("토 20시대 같은 시간대 평균보다 높음"), slotTextOf(sl));
  check("시간대 비교: 같은 요일·시 기준이면 basis=DOW_HOUR", sat.basis === "DOW_HOUR");
  {
    const cell = (dow: number, days: number, pct: number): SlotLine => ({ dow, hourBlock: 22, airings: days, days, avg: 1, compAvg: 1, compAirings: 20, basis: "DOW_HOUR", vs: ratioOf(1 + pct / 100, 1), sampleState: days >= 8 ? "OK" : days >= 3 ? "SMALL" : "NONE" });
    const t = slotTextOf([cell(1, 6, 50), cell(4, 3, 300), cell(0, 5, -20)]);
    check("시간대 문구: 극단값이 아니라 방영 많은 구간을 대표로, 소표본이면 참고 표시", t.includes("월 22시대 150%") && !t.includes("400%") && t.includes("참고만"), t);
  }
  // 같은 요일·시가 부족하면 같은 시(모든 요일)로 넓힌다 — 2026-01-26(월) 20시 15건
  const wideOthers = Array.from({ length: 15 }, () => ({ date: "2026-01-26", startTime: "20:05:00", rating: 0.5 }));
  const wl = slotLinesOf([air("2026-01-03", 0.25)], wideOthers, 15)[0];
  check("시간대 비교: 요일·시 부족이면 같은 시·모든 요일 기준(basis=HOUR)", wl.basis === "HOUR" && near(wl.compAvg, 0.5) && near(wl.vs.pct, -50));
  // 종합 평가
  const mk = (dow: number, pct: number): SlotLine => ({ dow, hourBlock: 20, airings: 4, days: 4, avg: 1, compAvg: 1, compAirings: 20, basis: "DOW_HOUR", vs: ratioOf(1 + pct / 100, 1), sampleState: "SMALL" });
  const v1 = verdictOf({ vsChannel: "HIGHER", vsSlot: "LOWER", sampleState: "OK", days: 10, slots: [mk(6, 50), mk(0, -30)], nonFirst: { vs: ratioOf(0.5, 1), days: 5 } });
  check("종합: 채널 평균은 높고 시간대 기준엔 못 미침 + 시간대 엇갈림 + 본방 외 낮음", v1.verdict.startsWith("채널 평균은 웃돌지만") && v1.reasons.length === 2 && v1.reasons[0].includes("시간대에 따라") && v1.reasons[1].includes("본방 외"), JSON.stringify(v1));
  check("종합: 비교 근거 부족", verdictOf({ vsChannel: "HIGHER", vsSlot: "NA", sampleState: "OK", days: 10, slots: [], nonFirst: null }).verdict.includes("같은 시간대 비교 근거가 부족"));
  check("종합: 소표본은 '자료 적음' 근거", verdictOf({ vsChannel: "HIGHER", vsSlot: "HIGHER", sampleState: "SMALL", days: 5, slots: [], nonFirst: null }).reasons.includes("자료 적음 · 5일"));
  // 편성 비교 한 문장(2026-10-22) — 본방 시간 기준
  {
    const sl2 = (dow: number, hb: number, days: number, firstRun: number, pct: number): SlotLine => ({ dow, hourBlock: hb, airings: days, days, avg: 1, compAvg: 1, compAirings: 20, basis: "DOW_HOUR", vs: ratioOf(1 + pct / 100, 1), sampleState: days >= 8 ? "OK" : days >= 3 ? "SMALL" : "NONE", firstRunAirings: firstRun });
    const parts = slotPartsOf([sl2(4, 22, 4, 4, 51), sl2(4, 2, 30, 0, -72)], { vs: ratioOf(0.69, 1), days: 20 });
    const txt = (parts ?? []).map((x) => x.t).join("");
    check("편성 비교 문장: 본방 시간·재방 시간·본방 외 한 문장", txt === "본방송 시간인 목 22시는 동시간대 평균 대비 151%, 목 2시는 28% 수준. 본방 외 재방은 채널 평균의 69%.", txt);
    check("편성 비교 문장: 151%는 높음(푸른색)·28%는 낮음(붉은색) 방향이 붙는다", !!parts && parts.find((x) => x.t === "151%")?.d === "HIGHER" && parts.find((x) => x.t === "28%")?.d === "LOWER");
    check("편성 비교 문장: 판단 가능한 구간이 하나뿐이면 만들지 않는다", slotPartsOf([sl2(4, 22, 4, 4, 51)], null) === null);
    check("편성 비교 문장: 본방 시간이 없으면 '본방송 시간인'을 붙이지 않는다", !(slotPartsOf([sl2(1, 20, 5, 0, 30), sl2(2, 20, 4, 0, -40)], null) ?? []).map((x) => x.t).join("").includes("본방송"));
  }
  // 종합 평가 인사이트(2026-10-22) — 다른 칸과 겹치지 않는 관계만
  {
    const st = (airings: number, days: number, avg: number | null) => ({ airings, days, avg });
    const fr = [0.58, 0.79, 0.9, 1.2].map((r, i) => ({ date: ["2026-09-24", "2026-10-01", "2026-10-08", "2026-10-15"][i], startTime: "22:30:00", episode: i + 1, firstRun: true, rating: r }));
    const ins = insightsOf({ all: true, first: st(4, 4, 0.9), rerun: st(35, 20, 0.08), unknown: st(0, 0, null), channelAvg: 0.122, overallRatio: 1.35, firstRuns: fr });
    const t0 = (ins[0] ?? []).map((x) => x.t).join("");
    check("인사이트: 본방 대비 재방 효율(매우 낮음)·재방 비중", t0 === "본방 대비 재방 효율은 9%로 매우 낮음 — 방영의 90%가 재방" && ins[0].find((x) => x.t === "9%")?.d === "LOWER", t0);
    check("인사이트: 본방만 보면 채널 평균 대비(전체 평균과 크게 다를 때)", (ins[1] ?? []).map((x) => x.t).join("") === "본방만 보면 채널 평균의 738%" && ins[1].find((x) => x.t === "738%")?.d === "HIGHER", JSON.stringify(ins[1]));
    check("인사이트: 최고가 마지막이면 하락 문구 없음·최대 3줄", ins.length === 2 && ins.length <= 3);
    const down = insightsOf({ all: true, first: st(4, 4, 0.5), rerun: st(0, 0, null), unknown: st(0, 0, null), channelAvg: 0.5, overallRatio: 1, firstRuns: [1, 0.9, 0.5].map((r, i) => ({ date: ["2026-10-01", "2026-10-02", "2026-10-03"][i], startTime: null, episode: i + 1, firstRun: true, rating: r })) });
    check("인사이트: 최근 본방이 최고의 80% 미만이면 하락", down.length === 1 && down[0].map((x) => x.t).join("") === "최근 본방(3회)은 최고 본방의 50%로 하락", JSON.stringify(down));
    check("인사이트: 재방이 본방과 비슷하면 '본방과 비슷'", (insightsOf({ all: true, first: st(5, 5, 1), rerun: st(5, 5, 0.95), unknown: st(0, 0, null), channelAvg: 1, overallRatio: 1, firstRuns: [] })[0] ?? []).map((x) => x.t).join("") === "재방 효율이 본방과 비슷(95%)");
    check("인사이트: 본재 구분 없는 조회가 아니면 본재 비교는 만들지 않는다", insightsOf({ all: false, first: st(4, 4, 1), rerun: st(9, 9, 0.1), unknown: st(0, 0, null), channelAvg: 1, overallRatio: 1, firstRuns: [] }).length === 0);
    check("인사이트: 본방 여부 미확인이 절반 이상이면 비교 제한을 알린다", (insightsOf({ all: true, first: st(1, 1, 1), rerun: st(0, 0, null), unknown: st(9, 9, 0.5), channelAvg: 1, overallRatio: 0.55, firstRuns: [] })[0] ?? []).map((x) => x.t).join("").includes("미확인"));
  }
  // 편성표 보완(2026-10-22) — 닐슨에 본방 표시가 없을 때 업로드 편성표 [본]·[재]로 채운다
  {
    const plan = normalizePlanRows([
      { week_start: "2026-10-12", broadcast_date: "2026-10-18", start_time: "20:30", end_time: "21:50", program_name_raw: "니돈내산", episode_number: 4, episode_subtitle: null, matched_program_id: "p1", tags: "[본][H][15]" },
      { week_start: "2026-10-12", broadcast_date: "2026-10-18", start_time: "13:50", end_time: "15:20", program_name_raw: "니돈내산", episode_number: 3, episode_subtitle: null, matched_program_id: null, tags: "[재][H][15]" },
    ]);
    const m1 = matchPlanRow(plan, { programId: "p1", name: "니돈내산", startTime: "20:34:00" });
    const m2 = matchPlanRow(plan, { programId: "p9", name: "니돈내산", startTime: "13:54:00" });
    check("편성표 보완: 시작 시각 ±30분·같은 이름이면 [본]/[재] 표시를 가져온다", !!m1 && m1.isNew && !m1.isRerun && m1.episodeNumber === 4 && !!m2 && m2.isRerun && !m2.isNew);
    check("편성표 보완: 시각이 30분 넘게 다르면 맞추지 않는다", matchPlanRow(plan, { programId: "p1", name: "니돈내산", startTime: "17:00:00" }) === null);
  }
  check("점유율: 값이 있는 방영만 평균(NULL은 0이 아님)", near(shareStat([air("2026-01-03", 0.1, { share: 2 }), air("2026-01-10", 0.1, { share: null }), air("2026-01-17", 0.1, { share: 0 })]).avg, 1));
  }

  // ── 성과 중심 개편(2026-10-23, F1_OUTCOME_REDESIGN_PLAN.md) ─────────────────────────────
  {
    // 상대 차이 표기: 100 기준 지수 109 → +9%, 반올림된 화면 값이 아니라 원정밀도 pct에서
    check("상대 차이: 지수 109%는 +9%", relText(ratioOf(1.09, 1).pct) === "+9%" && relText(ratioOf(0.84, 1).pct) === "−16%");
    check("상대 차이: 원정밀도 값에서(1.2÷1.1 = +9.09% → +9%)", relText(ratioOf(1.2, 1.1).pct) === "+9%");
    check("상대 차이: 기준값 0·없음·실적 없음은 —(무한대·임의 상수 없음)", relText(ratioOf(0.5, 0).pct) === "—" && relText(ratioOf(0.5, null).pct) === "—" && relText(ratioOf(null, 1).pct) === "—");
    check("상대 차이: 유효한 0 실적은 −100%(결측과 구분)", relText(ratioOf(0, 0.5).pct) === "−100%");

    // 종합평가 문장 — 방향 조합별 고정 문구, 권고·태그·점수 없음
    const as = (scale: number | null, slot: number | null, trendFalling = false) => assessmentOf({ scale, slot, trendFalling, scope: "12w" });
    const SL = "같은 시간대 다른 프로그램";
    check("종합평가: 둘 다 높음 — 비교 대상을 문장에 적는다", as(1.57, 1.84).headline === `채널 평균보다 높고, ${SL}보다도 높습니다.`, as(1.57, 1.84).headline);
    check("종합평가: 채널 평균은 높고 시간대는 낮음", as(1.3, 0.7).headline === `채널 평균보다 높지만, ${SL}보다는 낮습니다.`);
    check("종합평가: 규모는 낮고 시간대는 높음", as(0.4, 1.3).headline === `채널 평균보다 낮지만, ${SL}보다는 높습니다.`);
    check("종합평가: 둘 다 낮음", as(0.4, 0.5).headline === `채널 평균보다 낮고, ${SL}보다도 낮습니다.`);
    check("종합평가: 한 기준만 있으면 확인된 사실까지만", as(1.3, null).headline === "채널 평균보다 높습니다." && as(null, 0.8).headline === `${SL}보다 낮습니다.`);
    check("종합평가: '배정된 시간대'처럼 모호한 표현 없음", ![as(1.3, 0.7), as(0.4, 1.3), as(1, 1)].some((x) => /배정된|제 역할/.test(x.headline)));
    check("종합평가: 근거 줄은 같은 시간대 배율(보정 지수 표기)", as(1.57, 1.84).evidence === "같은 시간대 기준 1.84배 · 채널 방영 평균의 1.57배(표본 보정 지수)", as(1.57, 1.84).evidence ?? "");
    check("종합평가: 기존 하락 기준에 걸리면 하락 줄(근거 수치와 별도)", as(1.57, 1.84, true).trendNote === "최근 4주는 이전 8주보다 낮아졌습니다." && as(1.57, 1.84).trendNote === null);
    const allText = [as(1.57, 1.84), as(0.4, 0.5), as(1.3, 0.7), as(0.4, 1.3), as(1, 1)].map((x) => x.headline + (x.evidence ?? "")).join("");
    check("종합평가: 태그·점수·권고·상투어 없음, 최대 두 문장", !/(강화|교체|확대|유지하세요|적합도|몰입도|모니터링|우상향|신규유입)/.test(allText) && [as(1.57, 1.84)].every((x) => [x.headline, x.evidence].filter(Boolean).length <= 2), allText);

    // 12주 진단 연결 — 진단 지수가 있으면 '최근 12주', 표의 채널 평균 대비(%)는 그대로(분모를 섞지 않음)
    const fit12 = async (code: string) => (code === "ENA" ? { asOf: END, windowFrom: addDays(END, -83), items: [{ programId: "p-dr-ena", tag: "KEEP", tier: "FORMAL", sampleDays: 12, airings: 12, slotIndex: 1.84, scaleIndex: 1.57, trendDelta: 0 }] } : null);
    // 조회 기간 = 진단 창(최근 12주)일 때만 진단 지수를 쓴다(2026-10-23: 결론과 세부 줄의 기간이 섞이지 않게)
    const w12 = { from: addDays(END, -83), to: END };
    const f = (await loadProgramPerformanceWith(db, Q(w12), { fitLookup: fit12 }))!;
    const fEna = rowOf(f.groups.flatMap((g) => g.rows), "ENA");
    check("12주 진단: 조회 기간이 진단 창과 같으면 scope=12w, 평가 기간은 진단 창", fEna.assessment?.scope === "12w" && fEna.assessment.from === addDays(END, -83) && fEna.assessment.headline.startsWith("채널 평균보다 높고") && fEna.assessment.slotIndex === 1.84, JSON.stringify(fEna.assessment));
    const fOther = rowOf((await loadProgramPerformanceWith(db, Q(), { fitLookup: fit12 }))!.groups.flatMap((g) => g.rows), "ENA");
    check("12주 진단: 조회 기간이 다르면 진단 지수 대신 조회 기간 값(scope=period)", fOther.assessment?.scope === "period" && fOther.assessment.slotIndex === fOther.slot?.ratio.ratio, JSON.stringify(fOther.assessment));
    check("12주 진단: 진단의 1.57배를 표의 채널 평균 대비로 옮기지 않음", near(fEna.vsChannel.pct, 140) && fEna.assessment!.evidence!.includes("1.57배"));
    const rEna = rowOf(r.groups.flatMap((g) => g.rows), "ENA");
    check("12주 진단: 지수가 없으면 조회 기간 평가로(범위를 표시)", rEna.assessment?.scope === "period" && rEna.assessment.from === r.period.from, JSON.stringify(rEna.assessment));
    const fFirst = (await loadProgramPerformanceWith(db, Q({ airing: "first", ...w12 }), { fitLookup: fit12 }))!;
    check("12주 진단: 본방 조회에서 전체 방송 진단을 쓰면 '전체 방송 기준' 표시", rowOf(fFirst.groups.flatMap((g) => g.rows), "ENA").assessment?.allAiringsBasis === true);
    // 조회 기간 안의 하락(사용자 지시 2026-10-23) — 방송일 마지막 1/3(최소 3일) vs 그 앞, 같은 방송일 채널 평균 대비, log2 −0.5
    const trAir = (vals: number[]): WorkAiring[] => vals.map((v, k) => ({ programId: "t", date: addDays("2026-09-01", k * 3), startTime: "20:00:00", endTime: null, rating: v, firstRun: true, episode: null }));
    const trCh = (n: number) => Array.from({ length: n }, (_, k) => ({ date: addDays("2026-09-01", k * 3), rating: 1, createdAt: null }));
    const down = periodTrendOf(trAir([1, 1, 1, 1, 1, 1, 0.5, 0.5, 0.5]), trCh(9), "수도권 2049");
    check("기간 안 하락: 4주 분량(방송일 9일)도 최근 3일 vs 앞 6일로 판단해 약 50% 하락이면 하락", !!down && down.recentDays === 3 && down.priorDays === 6 && down.falling, JSON.stringify(down));
    const flat = periodTrendOf(trAir([1, 1, 1, 1, 1, 1, 0.8, 0.8, 0.8]), trCh(9), "수도권 2049");
    check("기간 안 하락: 20% 하락은 하락으로 보지 않음(약 30% 선)", !!flat && !flat.falling, JSON.stringify(flat));
    check("기간 안 하락: 방송일 5일(앞쪽 3일 미만)이면 판단하지 않음", periodTrendOf(trAir([1, 1, 0.2, 0.2, 0.2]), trCh(5), "수도권 2049") === null);
    const chDown = periodTrendOf(trAir([1, 1, 1, 1, 1, 1, 0.5, 0.5, 0.5]), trCh(9).map((r, k) => ({ ...r, rating: k >= 6 ? 0.5 : 1 })), "수도권 2049");
    // 종영이 확인된 오리지널 — 최근 구간 방송일의 과반이 종영일 뒤면 afterEnd(하락을 종영 뒤 구간 탓으로)
    const ended = periodTrendOf(trAir([1, 1, 1, 1, 1, 1, 0.5, 0.5, 0.5]), trCh(9), "수도권 2049", addDays("2026-09-01", 15), true);
    check("종영 확인: 방영 기간 안은 평평하고 종영 뒤에만 떨어지면 하락 아님, afterEnd = 종영일, 원 방송 채널 표시", !!ended && !ended.falling && ended.afterEnd === addDays("2026-09-01", 15) && ended.origin === true, JSON.stringify(ended));
    const live = periodTrendOf(trAir([1, 1, 1, 1, 1, 1, 0.5, 0.5, 0.5]), trCh(9), "수도권 2049", addDays("2026-09-01", 30));
    check("종영 확인: 종영일이 최근 구간 뒤면 afterEnd 없음(진짜 하락)", !!live && live.falling && !live.afterEnd, JSON.stringify(live));
    check("기간 안 하락: 채널 전체가 같이 떨어진 몫은 빼고 본다", !!chDown && !chDown.falling, JSON.stringify(chDown));
    // 종합 리뷰(제목 옆, 보유 채널 통합) — ENA 먼저·방영 많은 순, 1~3문장, 레이블·아이콘 어휘 없음, ENA가 없으면 방영 최다 채널부터(다른 채널도 계속 분석)
    const rv = r.review!;
    const ppAired = r.groups.flatMap((g) => g.rows).filter((x) => x.status === "OBSERVED" && x.airings > 0);
    check("종합 리뷰: 방영 채널을 모두 담고 ENA 먼저", !!rv && rv.channelOrder[0] === "ENA" && new Set(ppAired.map((x) => x.channelCode)).size === rv.channelOrder.length, JSON.stringify(rv));
    check("종합 리뷰: 1~2문장, 금지 레이블·수치 괄호·뭉뚱그린 표현 없음", rv.sentences.length >= 1 && rv.sentences.length <= 2 && !/(종합 판독|채널별 성과|편성 자리 경쟁력|라인업 내 위치|편성 관점|강점 우세|약점 우세|엇갈려|보유 채널 전반|일부 채널|\(\S*\d+%\)|곳 중)/.test(rv.sentences.join(" ")), rv.sentences.join(" | "));
    check("종합 리뷰: 첫 문장에 판단 채널 이름을 그대로 쓴다", rv.judgedChannels.length === 0 || rv.sentences[0].includes(ppAired.find((x) => x.channelCode === rv.judgedChannels[0])!.channelName), rv.sentences[0]);
    const noEna = (await loadProgramPerformanceWith(db, Q({ channels: ppAired.map((x) => x.channelCode).filter((c) => c !== "ENA") })))!;
    const noEnaAired = noEna.groups.flatMap((g) => g.rows).filter((x) => x.status === "OBSERVED" && x.airings > 0 && x.primary).sort((a, b) => b.airings - a.airings);
    check("종합 리뷰: ENA가 없으면 방영 최다 채널부터", !noEna.review || noEna.review.channelOrder[0] === noEnaAired[0]?.channelCode, JSON.stringify(noEna.review));
    check("종합평가: 다른 그룹 타깃 행에는 붙이지 않음", bEna.find((x) => !x.primary)!.assessment == null && bEna.find((x) => x.primary)!.assessment != null);
    check("소표본 채널도 관측 실적으로 평가(보류 문구 없음)", !!rowOf(r.groups.flatMap((g) => g.rows), "ENA_PLAY").assessment && !/(판단|보류|표본)/.test(rowOf(r.groups.flatMap((g) => g.rows), "ENA_PLAY").assessment!.headline));

    // 방영횟수 — 두 타깃을 보여도 KPI 행의 고유 방영 건수(두 배로 세지 않음)
    check("방영횟수: 두 타깃 모드에서도 같은 고유 방영 수", bEna.find((x) => x.primary)!.airings === rEna.airings && bEna.find((x) => !x.primary)!.airings === rEna.airings);
    check("보완 건수는 기본 배너(notes)가 아니라 supplement로", !r.notes.some((n) => n.includes("보완했습니다")) && Array.isArray(r.supplement));

    // 흐름 문구 — 표시 중인 단위 기준(일별 그래프에 '비교할 회차가 하나뿐' 같은 설명 없음)
    const ev = (xs: number[]) => xs.map((v, i) => ({ avg: v, label: `10/${i + 1}` }));
    check("일별 흐름: 4점 이상 전반·후반", seriesTrendText(ev([0.1, 0.1, 0.3, 0.3]), "방송일", "ENA").startsWith("후반 방송일 평균 상승"));
    check("일별 흐름: 2점은 처음·최근", seriesTrendText(ev([0.3, 0.1]), "방송일", "ENA").startsWith("최근 방송일 하락"));
    check("일별 흐름: 1점은 그 값만(추이를 만들지 않음)", seriesTrendText(ev([0.2]), "방송일", "ENA") === "방송일 하나 · 10/1 0.200%");
    check("일별 흐름: 실제 서버 응답에도 회차·달 문구 없음", !!rEna.analysis?.trendDaily && !rEna.analysis.trendDaily.includes("하나뿐"), rEna.analysis?.trendDaily);
    // 최고·최저·최근 — 그래프와 같은 자료
    const px = pickExtremes([{ v: 0.2 }, { v: 0.5 }, { v: null }, { v: 0.1 }], (x) => x.v);
    check("최고·최저·최근: 값 없는 점은 건너뛰고 최근은 마지막 유효 점", !!px && px.best.v === 0.5 && px.worst.v === 0.1 && px.recent.v === 0.1 && px.count === 3);
    check("최고·최저·최근: 한 점이면 count=1", pickExtremes([{ v: 0.2 }], (x) => x.v)?.count === 1 && pickExtremes([], (x: { v: number }) => x.v) === null);
    const fx = rEna.analysis?.firstExtremes;
    check("본방별 최고·최저는 본방 방영에서만(재방 최저를 붙이지 않음)", !fx || [fx.best, fx.worst, fx.recent].every((x) => x.firstRun === true));
    const dx = rEna.analysis?.dayExtremes;
    check("일별 최고·최저는 일별 그래프 점에서", !!dx && rEna.daily.some((d) => d.date === dx.best.date && d.programAvg === dx.best.programAvg));

    // 편성 비교 결론 — 표본 경고 없이, 우열은 판단 가능 구간(방송일 3일 이상)만
    const c = (dow: number, days: number, pct: number | null): SlotLine => ({ dow, hourBlock: 22, airings: days, days, avg: 1, compAvg: pct === null ? null : 1, compAirings: 20, basis: pct === null ? "NONE" : "DOW_HOUR", vs: pct === null ? ratioOf(1, null) : ratioOf(1 + pct / 100, 1), sampleState: days >= 8 ? "OK" : days >= 3 ? "SMALL" : "NONE" });
    check("편성 비교 결론: 엇갈리면 높은 곳(방송일 많은 대표)·낮은 곳 개수", slotLeadOf([c(6, 5, 40), c(5, 9, 20), c(1, 6, -30)]) === "같은 시간대 평균보다 높은 곳은 금 22시대 등 2곳, 낮은 곳은 1곳입니다.", slotLeadOf([c(6, 5, 40), c(5, 9, 20), c(1, 6, -30)]));
    check("편성 비교 결론: 모두 높음", slotLeadOf([c(6, 5, 40), c(1, 6, 10)]) === "방영한 시간대 모두 시간대 평균보다 높습니다.");
    check("편성 비교 결론: 비교 기준 없음", slotLeadOf([c(6, 5, null)]) === "시간대 평균과 비교할 수 있는 구간이 없습니다.");
    // 어디서 강하고 약한지·점유율 효율(2026-10-23 사용자 지시)
    const W = (dow: number, hb: number, days: number, first: number, ratio: number, share?: [number, number]): SlotLine => ({ dow, hourBlock: hb, airings: days, days, avg: 1, compAvg: 1, compAirings: 40, basis: "DOW_HOUR", vs: ratioOf(ratio, 1), sampleState: days >= 8 ? "OK" : days >= 3 ? "SMALL" : "NONE", firstRunAirings: first, shareAvg: share?.[0] ?? null, compShareAvg: share?.[1] ?? null, shareVs: share ? ratioOf(share[0], share[1]) : undefined });
    check("어디서: 본방 시간 비율 + 본방 외 시간대 높낮이 개수", whereLineOf([W(1, 22, 6, 6, 1.2), W(1, 24, 6, 0, 0.4), W(2, 12, 5, 0, 0.7), W(3, 18, 4, 0, 1.1)]) === "본방 시간(월 22시대)은 같은 시간대 평균의 120%이고, 본방 외 시간대는 3곳 중 2곳이 평균보다 낮습니다.", whereLineOf([W(1, 22, 6, 6, 1.2), W(1, 24, 6, 0, 0.4), W(2, 12, 5, 0, 0.7), W(3, 18, 4, 0, 1.1)]) ?? "");
    check("어디서: 본방 구분이 없으면 '방영한 시간대'", whereLineOf([W(1, 24, 6, 0, 1.4), W(2, 12, 5, 0, 1.3)]) === "방영한 시간대는 2곳 중 2곳이 평균보다 높습니다.");
    check("어디서: 판단 가능 구간(3일 이상)이 없으면 null", whereLineOf([W(1, 22, 2, 2, 1.2)]) === null);
    check("점유율 효율: 시청률이 채널 평균 아래여도 점유율 1.5배 이상 구간을 알린다", shareLineOf(ratioOf(0.6, 1), [W(2, 12, 5, 0, 0.9, [3.1, 1.7])]) === "시청률은 채널 평균의 60%지만, 화 12시대 점유율은 3.10%로 같은 시간대 평균의 182%입니다.", shareLineOf(ratioOf(0.6, 1), [W(2, 12, 5, 0, 0.9, [3.1, 1.7])]) ?? "");
    check("점유율 효율: 1.5배 미만이거나 시청률·점유율 모두 높으면 내지 않는다", shareLineOf(ratioOf(0.6, 1), [W(2, 12, 5, 0, 0.9, [2, 1.7])]) === null && shareLineOf(ratioOf(1.3, 1), [W(2, 12, 5, 0, 1.4, [4, 1.7])]) === null);
    // 편성 비교 비교군은 올해 1월 1일 ~ 최신 자료일(조회 기간이 짧아도 비교 방송을 충분히)
    const enaYear = rowOf(r.groups.flatMap((g) => g.rows), "ENA").analysis!;
    check("편성 비교 비교군: 올해 1월 1일(12주 미만이면 최근 12주) ~ 최신 자료일", enaYear.slotBaseTo === END && (enaYear.slotBaseFrom === `${END.slice(0, 4)}-01-01` || enaYear.slotBaseFrom === addDays(END, -83)), `${enaYear.slotBaseFrom}~${enaYear.slotBaseTo}`);

    // 오리지널 비교(§7-1) — 같은 회차 순위·직전 동시간대·흐름, 새 판정 어휘 없음
    const S = (name: string, ratings: number[], slot = "월화 22:00"): OriginalSeries => ({ name, start: "2026-01-01", slot, ratings });
    const peersO = [S("가", [1, 1, 1, 1, 1, 1]), S("나", [0.5, 0.5, 0.5, 0.6, 0.6, 0.6]), S("다", [2, 2]), S("라", [0.2, 0.3, 0.4, 0.5])];
    const oc = originalCompareOf({ classLabel: "오리지널 드라마", targetLabel: "수도권 2049", dataFrom: "2025-01-01", code: "ENA", self: S("본작", [0.6, 0.6, 0.7, 0.9]), peers: peersO, predecessor: peersO[1] })!;
    check("오리지널 비교: 같은 회차(첫 4회) 기준, 본방이 4회 이상인 작품끼리 순위(자기 포함)", oc.k === 4 && oc.peers === 4 && oc.rank === 2 && oc.lines[0] === "첫 4회 평균 0.700% · 2025년 이후 4편 중 2위(같은 회차 기준)", oc.lines[0]);
    check("오리지널 비교: 직전 동시간대 첫 k회 평균 대비 상대 차이", !!oc.predecessor && oc.predecessor.k === 4 && near(oc.predecessor.vs.pct, (0.7 / 0.525 - 1) * 100) && oc.lines[1] === "직전 월화 22:00 ‘나’ 첫 4회 평균 0.525%의 133%", oc.lines[1]);
    check("오리지널 비교: 흐름은 첫 2회 대비 3~4회, 다른 작품 중간값과 나란히", !!oc.momentum && near(oc.momentum.self, (0.8 / 0.6 - 1) * 100) && oc.lines[2].startsWith("첫 2회 대비 3~4회 +33% · 같은 시점 다른 작품 중간값"), oc.lines[2]);
    const oc1 = originalCompareOf({ classLabel: "오리지널 예능", targetLabel: "수도권 2049", dataFrom: "2025-01-01", code: "ENA", self: S("새작", [0.392]), peers: peersO, predecessor: S("앞작", [0.5, 0.3, 0.2]) })!;
    check("오리지널 비교: 1회뿐이면 '1회 본방', 직전 작품도 1회와 비교, 흐름 줄 없음", oc1.lines[0].startsWith("1회 0.392% · ") && oc1.lines[1].includes("‘앞작’ 1회 0.500%의 78%") && oc1.momentum === null && oc1.lines.length === 2, oc1.lines.join(" / "));
    check("오리지널 비교: 비교 대상이 없으면 null(빈 문구를 만들지 않음)", originalCompareOf({ classLabel: "오리지널 교양", targetLabel: "수도권 2049", dataFrom: "2025-01-01", code: "ENA", self: S("홀로", [0.1]), peers: [], predecessor: null }) === null);
    check("오리지널 비교: 평가 어휘·권고 없음", !/(좋|나쁘|우수|부진|강화|교체|확대)/.test(oc.lines.join("")));
    check("편성 비교 결론: 표본 경고 문구 없음(소표본 구간만 있어도)", ![slotLeadOf([c(6, 2, 40), c(1, 1, -30)]), slotLeadOf([c(6, 2, 40)])].some((t) => /(표본|판단|참고|3일 미만)/.test(t)));
  }

  // ── 시즌 표기·표시 이름·전부 본방 규칙(2026-11-20 사용자 지시) ──
  {
    check("편성표 매칭: '사건 파일 시즌1'(편성표) ↔ '사건파일1'(닐슨)은 같은 작품", namesCompatible(planNameKey("행동과학자의 사건 파일 \n시즌1"), planNameKey("행동과학자의사건파일1")) === 2);
    check("편성표 매칭: 시즌1 ↔ 시즌2 는 다른 작품", namesCompatible(planNameKey("행동과학자의 사건 파일 시즌2"), planNameKey("행동과학자의사건파일1")) === 0);
    const plan = normalizePlanRows([
      { week_start: "2026-11-09", broadcast_date: "2026-11-13", start_time: "23:00", end_time: "03:20", program_name_raw: "앞 프로그램", episode_number: null, episode_subtitle: null, matched_program_id: null, tags: "" },
      { week_start: "2026-11-09", broadcast_date: "2026-11-13", start_time: "03:20", end_time: "04:10", program_name_raw: "행동과학자의 사건 파일 \n시즌1", episode_number: 1, episode_subtitle: null, matched_program_id: null, tags: "[초][본]" },
    ]);
    const hit = matchPlanRow(plan.filter((p) => p.date === "2026-11-14"), { programId: "x", name: "행동과학자의사건파일1", startTime: "03:16:56" });
    check("편성표 매칭: 자정 넘긴 편성표 칸(11/13 03:20)이 닐슨 방송일(11/14 03:16) 방영에 1회로 붙는다", hit?.episodeNumber === 1, JSON.stringify(hit));
    check("표시 이름: <재> 태그를 뗀다", cleanDisplayName("아마데우스 <재>") === "아마데우스" && cleanDisplayName("암자 <재>") === "암자");
    check("표시 이름: '시즌 4' → '시즌4', ' S2' → ' 시즌2'", cleanDisplayName("골든 아워 시즌 4") === "골든 아워 시즌4" && cleanDisplayName("지혜의 숲 S2") === "지혜의 숲 시즌2");
    check("표시 이름: 사용자 지정(골든아워·대멸종)", workDisplayName("골든아워시즌4", [{ key: "골든아워4", display_name: "골든아워4" }]) === "골든아워 시즌4 (트랜스플랜트)" && workDisplayName("대멸종최후의생존자들", [{ key: "대멸종최후의생존자들", display_name: "대멸종최후의생존자들" }]) === "대멸종: 최후의 생존자들 (서바이빙 어스)");
    check("표시 이름: 시즌 묶음은 검색에 맞은 행과 무관하게 '…시즌1'", workDisplayName("행동과학자의사건파일시즌1", [{ key: "행동과학자의사건파일1", display_name: "행동과학자의사건파일1", airings_total: 25 }, { key: "행동과학자의사건파일시즌1", display_name: "행동과학자의 사건파일 시즌1", airings_total: 24 }]) === "행동과학자의 사건파일 시즌1");
    check("표시 이름: 대표 키가 '…시즌N'인데 이름에 시즌이 없으면 꼬리 숫자를 시즌으로", workDisplayName("돌싱글즈시즌3", [{ key: "돌싱글즈시즌3", display_name: "돌싱글즈 3" }]) === "돌싱글즈 시즌3");
    check("표시 이름: 띄어쓰기 없는 대표 표기는 같은 키의 띄어 쓴 표기로", workDisplayName("현무카세", [{ key: "현무카세", display_name: "현무카세" }, { key: "현무카세", display_name: "현무 카세 <재>" }]) === "현무 카세");
    check("시즌 번호 표시: 다른 시즌이 따로 있는 '크래시2'는 '크래시 시즌2', 번호 없는 '크래시'는 지정대로 '크래시 시즌1'", workDisplayName("크래시2", [{ key: "크래시2", display_name: "크래시2" }], { numberedSeason: hasSeasonSibling("크래시2", ["크래시", "크래시2"]) }) === "크래시 시즌2" && workDisplayName("크래시", [{ key: "크래시", display_name: "크래시" }]) === "크래시 시즌1");
    check("시즌 번호 표시: 형제 시즌이 없거나(서치9) 일차 번호(DAY1)·편 번호 묶음이면 그대로", !hasSeasonSibling("서치9", ["서치9"]) && trailingSeasonOf("2025KGMAWITHIMBANKDAY1") === null && trailingSeasonOf("싱싱장터라이브바른상회2") === null && trailingSeasonOf("심장이뛴다385") === null);
    {
      // 이름 변형 자동 묶기(2026-11-27) — 신인감독 김연경 시즌2 사례와 잘못 묶지 말아야 할 경우
      const R = (key: string, n: number, d0: string, d1: string, ch = ["MBC"], own: string[] = []): AliasSourceRow => ({ key, group_key: key, own_channels: own, comp_channels: ch, airings_total: n, first_date: d0, last_date: d1 });
      const rows = [
        R("신인감독김연경", 160, "2025-09-28", "2026-10-05"), R("신인감독김연경2", 48, "2026-10-11", "2026-11-24"),
        R("신인감독김연경2스페셜", 15, "2026-10-11", "2026-11-22"), R("신인감독김연경2복수혈전", 1, "2026-10-24", "2026-10-24"),
        R("신인감독김연경다시쓰는스카우팅리포트", 17, "2025-12-17", "2026-01-01"), R("추석특집전지적참견시점", 11, "2025-10-05", "2025-10-08"),
        R("전지적참견시점", 4282, "2025-01-01", "2026-11-25"), R("서인영의유행꼰대", 69, "2026-10-02", "2026-11-25"), R("서인형의유행꼰대", 1, "2026-10-14", "2026-10-14"),
        R("연애의참견", 129, "2025-01-01", "2026-02-04"), R("연애의발견", 59, "2025-11-24", "2026-07-07"),
        R("나는SOLO", 3102, "2025-01-01", "2026-11-25", [], ["ENA"]), R("나는SOLO그후사랑은계속된다", 2118, "2025-01-01", "2026-11-25", [], ["ENA"]),
        R("MBN스페셜무비", 5, "2025-01-01", "2026-11-01", ["MBN"]), R("MBN스페셜무비롱레그스", 1, "2025-06-01", "2025-06-01", ["MBN"]),
        R("강철지구", 300, "2025-01-01", "2026-11-01", ["MBN"]), R("강철지구스페셜", 22, "2025-03-01", "2025-05-01", ["TVN"]),
        R("옛날프로", 50, "2015-01-01", "2016-01-01"), R("옛날프로스페셜", 3, "2025-01-01", "2025-01-02"),
      ];
      // 한 회 길이(분) — 실측: 본편 119·복수혈전 129·스페셜 75·프리퀄 69(2026-11-27)
      const dur = new Map<string, number>([["신인감독김연경", 103], ["신인감독김연경2", 119], ["신인감독김연경2복수혈전", 129], ["신인감독김연경2스페셜", 75], ["신인감독김연경2프리퀄원더독스의시작", 69], ["신인감독김연경다시쓰는스카우팅리포트", 80], ["추석특집전지적참견시점", 85], ["전지적참견시점", 89]]);
      rows.push(R("신인감독김연경2프리퀄원더독스의시작", 3, "2026-10-10", "2026-10-11"));
      const got = new Map(findAutoAliases(rows, new Set(), dur).map((a) => [a.aliasKey, a.groupKey]));
      check("자동 묶기: 신인감독 김연경 시즌2는 본편만(회차 부제 복수혈전도 따로, 사용자 지시)", !got.has("신인감독김연경2복수혈전"), JSON.stringify([...got]));
      check("자동 묶기: 본편과 길이가 같은 회차 부제는 묶는다", new Map(findAutoAliases([R("연애박사", 300, "2026-01-01", "2026-06-01"), R("연애박사첫만남", 2, "2026-02-01", "2026-02-02")], new Set(), new Map([["연애박사", 70], ["연애박사첫만남", 72]])).map((x) => [x.aliasKey, x.groupKey])).get("연애박사첫만남") === "연애박사");
      check("자동 묶기: 길이가 다른 스페셜(75분)·프리퀄(69분)·스카우팅리포트(80/103분)는 정규 시리즈에 묶지 않는다", !got.has("신인감독김연경2스페셜") && !got.has("신인감독김연경2프리퀄원더독스의시작") && !got.has("신인감독김연경다시쓰는스카우팅리포트"));
      check("자동 묶기: 길이가 비슷해도 스페셜·몰아보기 꼬리는 묶지 않고, 길이를 모르면 묶지 않는다", !new Map(findAutoAliases([R("연애박사", 300, "2026-01-01", "2026-06-01"), R("연애박사몰아보기", 5, "2026-02-01", "2026-02-02"), R("연애박사첫만남", 2, "2026-02-01", "2026-02-02")], new Set(), new Map([["연애박사", 70], ["연애박사몰아보기", 70]])).map((a) => [a.aliasKey, a.groupKey])).size);
      check("자동 묶기: 다른 시즌(…2)은 앞 시즌에 묶지 않는다", !got.has("신인감독김연경2"));
      check("자동 묶기: 앞 기획 꼬리표(추석특집)·한 글자 오타(서인형) 묶음", got.get("추석특집전지적참견시점") === "전지적참견시점" && got.get("서인형의유행꼰대") === "서인영의유행꼰대");
      check("자동 묶기: 별개 작품(연애의참견↔발견, 나는SOLO↔그후사랑은계속된다)·영화 편성틀·다른 채널·기간 밖 변형은 묶지 않는다", !got.has("연애의발견") && !got.has("연애의참견") && !got.has("나는SOLO그후사랑은계속된다") && !got.has("MBN스페셜무비롱레그스") && !got.has("강철지구스페셜") && !got.has("옛날프로스페셜"));
      check("자동 묶기: 이미 별칭이 걸린 키는 건드리지 않는다", !findAutoAliases(rows, new Set(["신인감독김연경2스페셜"])).some((a) => a.aliasKey === "신인감독김연경2스페셜"));
    }
    check("전부 본방 규칙: OLIFE·ENA Drama 행동과학자(11월 이후)만", !!allFirstRunRuleFor("OLIFE", ["행동과학자의사건파일1"], "2026-11-14") && !!allFirstRunRuleFor("ENA_DRAMA", ["행동과학자의사건파일시즌1"], "2026-11-16") && !allFirstRunRuleFor("ENA_STORY", ["행동과학자의사건파일1"], "2026-11-14") && !allFirstRunRuleFor("OLIFE", ["행동과학자의사건파일1"], "2026-09-01"));
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(` - ${f}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
