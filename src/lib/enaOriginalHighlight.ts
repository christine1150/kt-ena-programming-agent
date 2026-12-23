// 사용자 지시(2026-08-25): "ENA는 매주 오리지널 드라마·예능·독점 콘텐츠 성과가 채널에서 매우
// 중요하므로 그것이 채널 인사이트/오늘의 브리핑 첫 문장으로" — Page 1(Dashboard.tsx 채널별
// 인사이트)과 Page 2(ChannelDeepDive.tsx 오늘의 브리핑)가 공유하는 문장 조립 함수. 이미
// 계산돼 있는 값(matched_rating/matched_household_rating/retention_pct/self_rerun_rating)만
// 그대로 인용한다(새 계산 없음, CLAUDE.md 원칙).
// 사용자 재지시(2026-08-26): "채널별 인사이트 작성 시 '오늘 오리지널·독점 콘텐츠 성과: ' 같은
// 말은 필요 없음. 빼고 시작" — 프로그램명 인용부터 바로 시작하도록 라벨 접두사 제거.
const CHANNEL_NAME_BY_CODE: Record<string, string> = {
  ENA: "ENA",
  ENA_DRAMA: "ENA Drama",
  ENA_PLAY: "ENA Play",
  ENA_STORY: "ENA Story",
  OLIFE: "OLIFE",
  ONCE: "ONCE",
  SKYUHD: "skyUHD",
};

export interface EnaOriginalHighlightItem {
  matched_program_name: string;
  // 사용자 지시(2026-08-26): "신병4사보타주는 '신병4: 사보타주'로 표현되게" — 있으면 이 값을
  // 우선 인용(featured_content에 등록된 사람이 읽기 좋은 원문 제목).
  featured_display_name?: string | null;
  matched_rating: number | null;
  matched_household_rating: number | null;
  // 동시방송(다른 채널이 같은 시간대에 함께 방영) — 직후재방과는 별개 개념. 사용자 지시
  // (2026-08-26, 왕자와거지 사례로 확인): "동시방송을 할 경우에는 동시 방송 성적을 가장 먼저
  // 올려주시고, 이후 직후재방이 있을 경우에만 직후재방을 언급해주세요." ENA Play가 ENA 본방과
  // 거의 같은 시각에 함께 트는 경우가 여기 해당(직후재방처럼 본방 종료 후가 아니라 본방과
  // 겹치는 시간대에 시작).
  simulcast_channel_code?: string | null;
  simulcast_rating?: number | null;
  retention_pct: number | null;
  rerun_channel_code: string | null;
  // 사용자 지시(2026-08-26): "채널별 인사이트에서 ENA 채널 설명에 ENA Drama 재방 부분은
  // 넣지 말고, ENA Drama 채널 섹션에서 신병4사보타주 직재방에 대한 성적 및 내용을 다룰 것" —
  // 재방 성적 자체 서술(buildRerunHighlightSentence)에 필요.
  rerun_program_name?: string | null;
  rerun_rating?: number | null;
  // 사용자 지시(2026-09-07) 용어 정정: "직재방"(사이에 다른 프로그램 없이 곧바로) vs
  // "당일재방"(사이에 다른 프로그램이 끼어 있음) — SQL(get_original_content_daily)이 실제
  // 방영 데이터로 판정해 내려준다.
  rerun_type?: "직재방" | "당일재방" | null;
  self_rerun_rating: number | null;
  // 사용자 지시(2026-09-30) 후속: "본방 대비 유지율 10.1%로 4주 평균 대비 하락세를 보임"처럼
  // "4주 평균 대비"가 임의 임계값이 아니라 실제 수치이길 요구 — 같은 채널·같은 요일·비슷한
  // 시각(직재방 슬롯)의 최근 4주 평균(get_program_slot_recent_avg, route.ts에서 조회)을 그대로
  // 실어, 이 파일에서는 비교 계산만 한다(새 SQL 집계 없음).
  rerun_slot_recent_avg?: { avg_rating: number | null; sample_count: number } | null;
}

export function buildEnaOriginalHighlightSentence(
  enaDaily: EnaOriginalHighlightItem[],
  formatRating: (v: number | null) => string
): string | null {
  const withRating = enaDaily.filter((d) => d.matched_rating !== null);
  if (withRating.length === 0) return null;
  const parts = withRating.map((d) => {
    const hh = d.matched_household_rating !== null ? `(가구 ${formatRating(d.matched_household_rating)})` : "";
    // 동시방송 → (없을 때만) 자체 재방. 다른 채널로의 직후재방은 여기서 언급하지 않는다(사용자
    // 지시 2026-08-26) — 그 채널 자신의 인사이트에서 buildRerunHighlightSentence로 다룬다.
    const notes: string[] = [];
    if (d.simulcast_channel_code && d.simulcast_rating !== null && d.simulcast_rating !== undefined) {
      notes.push(`${CHANNEL_NAME_BY_CODE[d.simulcast_channel_code] ?? d.simulcast_channel_code} 동시방송 ${formatRating(d.simulcast_rating)}%`);
    } else if (d.self_rerun_rating !== null && d.matched_rating !== null && d.matched_rating > 0) {
      notes.push(`자체 재방은 본방의 ${((d.self_rerun_rating / d.matched_rating) * 100).toFixed(1)}% 수준`);
    }
    const rerunNote = notes.length > 0 ? ` — ${notes.join(", ")}` : "";
    return `'${d.featured_display_name ?? d.matched_program_name}' 수2049 ${formatRating(d.matched_rating)}${hh}${rerunNote}`;
  });
  return `${parts.join(", ")}.`;
}

// 재방 성적 표기(사용자 지시 2026-12-23): 본방 대비 비율은 수치 비교로만 쓴다. 50%/80%로 나누던 '성과 미흡·보통·양호' 판정과
// '유지율·흡수율·유입' 표현은 근거가 확인되지 않아 없앴다(2026-09-30 문구를 대체). 판단 근거는 같은 자리 최근 4주 평균 대비 등락이다.
const mainRatioText = (pct: number) => (Math.abs(pct - 100) < 0.5 ? "본방과 동일" : `본방의 ${pct.toFixed(1)}% 수준`);

/** 같은 채널·요일·시각의 최근 4주 평균 대비 등락(%) — 표본이 없으면 null */
function vsSlotAvgPct(d: EnaOriginalHighlightItem): number | null {
  const avg = d.rerun_slot_recent_avg;
  if (!avg?.avg_rating || avg.sample_count <= 0 || d.rerun_rating === null || d.rerun_rating === undefined) return null;
  return ((d.rerun_rating - avg.avg_rating) / avg.avg_rating) * 100;
}

// 사용자 지시(2026-08-26): 위에서 뺀 "다른 채널로의 직후재방" 성적을, 실제로 그 재방을 트는
// 채널(예: ENA Drama) 자신의 채널별 인사이트 첫 문장으로 옮겨 보여준다.
export function buildRerunHighlightSentence(
  enaDaily: EnaOriginalHighlightItem[],
  rerunChannelCode: string,
  formatRating: (v: number | null) => string
): string | null {
  const items = enaDaily.filter(
    (d) => d.rerun_channel_code === rerunChannelCode && d.rerun_rating !== null && d.rerun_rating !== undefined
  );
  if (items.length === 0) return null;
  const parts = items.map((d) => {
    const label = d.rerun_type ?? "직재방";
    const delta = vsSlotAvgPct(d);
    const notes = [
      d.retention_pct !== null ? mainRatioText(d.retention_pct) : null,
      delta !== null ? `4주 평균(${formatRating(d.rerun_slot_recent_avg!.avg_rating)}%) 대비 ${delta >= 0 ? "▲" : "▼"}${Math.abs(delta).toFixed(1)}%` : null,
    ].filter(Boolean);
    return `'${d.featured_display_name ?? d.rerun_program_name ?? d.matched_program_name}' ${label} 수2049 ${formatRating(d.rerun_rating ?? null)}%${notes.length ? ` (${notes.join(", ")})` : ""}`;
  });
  return `${parts.join(", ")}.`;
}

// 채널 심층 "원인 및 인사이트"·액션에 쓰는 재방 문장(사용자 지시 2026-09-30, 문구 기준 2026-12-23).
// 확인되는 사실(본방 대비 비율, 같은 자리 4주 평균 대비)만 적고, 점검할 일은 4주 평균보다 낮을 때만 제시한다.
export function buildRerunCauseAndStrategy(
  enaDaily: EnaOriginalHighlightItem[],
  rerunChannelCode: string
): { cause: string; strategy: string | null } | null {
  const items = enaDaily.filter(
    (d) => d.rerun_channel_code === rerunChannelCode && d.retention_pct !== null && d.retention_pct !== undefined
  );
  if (items.length === 0) return null;
  // 여러 건이면 본방 대비 비율이 가장 낮은 재방 기준
  const worst = items.reduce((a, b) => ((b.retention_pct ?? 100) < (a.retention_pct ?? 100) ? b : a));
  const label = worst.rerun_type ?? "직재방";
  const name = worst.featured_display_name ?? worst.rerun_program_name ?? worst.matched_program_name;
  const delta = vsSlotAvgPct(worst);
  const pct = worst.retention_pct as number;
  const cause = `'${name}' ${label} 시청률은 ${Math.abs(pct - 100) < 0.5 ? "본방과 동일함" : `본방 시청률의 ${pct.toFixed(1)}% 수준임`}${delta !== null ? `(같은 요일·시간대 4주 평균 대비 ${delta >= 0 ? "▲" : "▼"}${Math.abs(delta).toFixed(1)}%)` : ""}.`;
  return { cause, strategy: delta !== null && delta <= -15 ? `${label} 시청률이 같은 요일·시간대 4주 평균보다 ${Math.abs(delta).toFixed(0)}% 낮음 — 재방 편성 시각과 해당 시간대 경쟁 편성 확인.` : null };
}
