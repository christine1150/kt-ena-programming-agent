// 당일 재방 연결 점검(2026-12-23) — get_original_content_daily는 "재방 시작 > 본방 종료"를 시각 문자열로만 비교해,
// 자정을 넘겨 끝난 본방(예: 23:15:51~00:53:55)은 자기 자신(23:15:51)이 "당일재방"으로 잡혀 "본방 대비 100%"가 나왔다.
// 같은 이유로 다른 자사 채널에서 본방보다 먼저 나간 전회 재방(예: 22:29 본방인데 ENA Play 14:25)도 이번 회차의 재방으로 잡혔다.
// 닐슨 방송일(02~26시) 순서로 다시 비교해, 본방이 끝난 뒤 시작한 방송이 아니면 재방 값을 비운다(값을 고치지 않고 잘못된 연결만 뺀다).
import { toSeconds } from "./airtimeCompare";

const broadcastDaySec = (t: string) => {
  const s = toSeconds(t);
  return s < 2 * 3600 ? s + 86400 : s;
};

/** rerunStart가 본방(start~end)이 끝난 뒤에 시작한 방송인가. 끝과 시작이 1분 안팎으로 맞물리는 직재방은 허용한다 */
export function isRealRerun(start: string | null, end: string | null, rerunStart: string | null): boolean {
  if (!start || !rerunStart) return false;
  const s = broadcastDaySec(start);
  const r = broadcastDaySec(rerunStart);
  if (r <= s) return false;
  return !end || r >= broadcastDaySec(end) - 60;
}

type RerunKind = "직재방" | "당일재방" | null;

interface SelfRerunLinked {
  matched_start_time: string | null;
  matched_end_time: string | null;
  self_rerun_start_time: string | null;
  self_rerun_rating: number | null;
  self_rerun_type: RerunKind;
}

/** 같은 채널 재방 연결만 점검 */
export function dropMislinkedSelfRerun<T extends SelfRerunLinked>(row: T): T {
  if (row.self_rerun_start_time === null || isRealRerun(row.matched_start_time, row.matched_end_time, row.self_rerun_start_time)) return row;
  return { ...row, self_rerun_start_time: null, self_rerun_rating: null, self_rerun_type: null };
}

interface CrossRerunLinked extends SelfRerunLinked {
  rerun_program_name: string | null;
  rerun_start_time: string | null;
  rerun_rating: number | null;
  rerun_type: RerunKind;
  retention_pct: number | null;
}

/** 같은 채널·다른 자사 채널 재방 연결을 함께 점검. 재방 채널 설정(rerun_channel_code)은 남긴다 */
export function dropMislinkedReruns<T extends CrossRerunLinked>(row: T): T {
  const r = dropMislinkedSelfRerun(row);
  if (r.rerun_start_time === null || isRealRerun(r.matched_start_time, r.matched_end_time, r.rerun_start_time)) return r;
  return { ...r, rerun_program_name: null, rerun_start_time: null, rerun_rating: null, rerun_type: null, retention_pct: null };
}
