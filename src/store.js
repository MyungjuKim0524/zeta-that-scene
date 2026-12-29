// 채팅방별 대화 저장. 모든 데이터는 이 브라우저 안(chrome.storage.local)에만 남는다.

const Store = {
  roomId: null,
  log: [], // ZetaPage.readMessages()가 돌려준 줄들

  async open(roomId) {
    const key = `talk:${roomId}`;
    const saved = await chrome.storage.local.get(key);
    this.roomId = roomId;
    this.log = saved[key] ?? [];
  },

  addMessages(seen) {
    const merged = mergeLog(this.log, seen);
    if (JSON.stringify(merged) === JSON.stringify(this.log)) return;
    this.log = merged;
    return chrome.storage.local.set({ [`talk:${this.roomId}`]: merged });
  },

  clearRoom() {
    this.log = [];
    return chrome.storage.local.remove(`talk:${this.roomId}`);
  },
};

// 저장된 기록(log)과 지금 화면(seen)을 가장 많이 겹치는 위치에 포갠다.
// 위로 스크롤해 옛 대화를 불러와도, 답변이 재생성돼도 중복 없이 합쳐진다.
//   log  = [A, B, C],  seen = [B, C, D]  ->  [A, B, C, D]
function mergeLog(log, seen) {
  if (seen.length === 0) return log;
  const keyOf = (message) => message.text || message.snapshot;

  const places = new Map(); // 메시지 -> log에서 나온 위치들
  log.forEach((message, l) => {
    const key = keyOf(message);
    if (!places.has(key)) places.set(key, []);
    places.get(key).push(l);
  });

  const matches = new Map(); // seen[0]이 log의 몇 번째에 놓이는가 -> 겹치는 개수
  seen.forEach((message, s) => {
    for (const l of places.get(keyOf(message)) ?? []) {
      matches.set(l - s, (matches.get(l - s) ?? 0) + 1);
    }
  });
  if (matches.size === 0) return [...log, ...seen];

  const [start] = [...matches].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  // 화면 맨 위에서는 이름이 잘려 "상대"로만 읽힐 수 있다. 전에 읽어둔 이름이 있으면 지킨다.
  const updated = seen.map((message, s) => {
    const old = log[start + s];
    const lostName = message.speaker === "상대" && old && keyOf(old) === keyOf(message);
    return lostName ? { ...message, speaker: old.speaker } : message;
  });
  return [...log.slice(0, Math.max(start, 0)), ...updated, ...log.slice(Math.max(start + seen.length, 0))];
}
