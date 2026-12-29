// 장면 찾기. 화면이나 저장소를 건드리지 않는 순수 함수만 둔다.

const RECALL_WORDS = /그때|그날|기억|저번|지난번|예전에/;

// 거의 모든 질문에 나와서 단서가 되지 않는 말
const STOP_WORDS = new Set([
  "그때", "그날", "그거", "그것", "그일", "저번", "저번에", "지난번", "지난번에", "예전", "예전에",
  "우리", "내가", "네가", "니가", "나랑", "너랑", "했던", "했잖아", "있잖아", "있었던", "정말", "진짜", "혹시",
]);

const PARTICLES = /(에서|에게|한테|이랑|으로|까지|부터|처럼|은|는|이|가|을|를|에|의|도|와|과|랑|로|만)$/;

const MAX_SCENES = 3;
const MIN_LENGTH = 5;
const SCENE_GAP = 4; // 이보다 가까운 줄은 같은 장면으로 본다.

const isRecallQuestion = (text) => RECALL_WORDS.test(text);

// "그때 옥상에서 한 말, 기억 안 나?" -> ["옥상"]
function getClues(text) {
  const words = text.toLowerCase().split(/[^0-9a-z가-힣]+/);
  const clues = words
    .filter((word) => !STOP_WORDS.has(word) && !word.startsWith("기억"))
    .map((word) => {
      const stem = word.replace(PARTICLES, "");
      return stem.length >= 2 ? stem : word;
    })
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
  return [...new Set(clues)];
}

// 입력한 말에 어울리는 장면을 고른다. 없으면 빈 배열이고, 지어내지 않는다.
function findScenes(text, log) {
  const clues = getClues(text);
  return clues.length ? searchScenes(log, clues) : recentScenes(log);
}

// 단서가 가장 잘 맞는 장면부터, 비슷하면 최근 장면부터 고른다.
function searchScenes(log, clues) {
  const texts = log.map((message) => message.text.toLowerCase());
  // 여기저기 나오는 단어보다 드물게 나오는 단어가 더 좋은 단서다.
  const weights = clues.map((clue) => {
    const count = texts.filter((text) => text.includes(clue)).length;
    return Math.log(1 + log.length / (count || 1));
  });

  const ranked = [];
  texts.forEach((text, index) => {
    // 이름표처럼 짧은 글과, 예전에 했던 "기억나?" 질문은 장면이 아니므로 뺀다.
    if (text.length < MIN_LENGTH || !clues.some((clue) => text.includes(clue)) || isRecallQuestion(text)) return;
    // 단서가 앞뒤 줄에 흩어져 있어도 같은 장면이면 절반만큼 인정한다.
    const nearby = texts.slice(Math.max(0, index - 2), index + 3).join(" ");
    let score = 0;
    clues.forEach((clue, i) => {
      if (text.includes(clue)) score += weights[i];
      else if (nearby.includes(clue)) score += weights[i] / 2;
    });
    // "기억나?"에 캐릭터가 한 대답은 지어낸 말일 수 있으니 실제 장면보다 뒤로 미룬다.
    if (texts.slice(Math.max(0, index - 8), index).some(isRecallQuestion)) score *= 0.3;
    ranked.push({ index, score });
  });
  ranked.sort((a, b) => b.score - a.score || b.index - a.index);

  const chosen = [];
  for (const { index } of ranked) {
    if (chosen.every((other) => Math.abs(other - index) >= SCENE_GAP)) chosen.push(index);
    if (chosen.length === MAX_SCENES) break;
  }
  return chosen.map((index) => toScene(log, index, clues));
}

// "그 일 기억 안 나?"처럼 단서가 없을 때 보여줄 최근 장면.
// 유저가 스냅샷을 남긴 장면을 먼저 고르고, 모자라면 최근 대화에서 채운다.
function recentScenes(log) {
  const chosen = [];
  const add = (index) => {
    const isNew = chosen.every((other) => Math.abs(other - index) >= SCENE_GAP);
    if (chosen.length < MAX_SCENES && isNew) chosen.push(index);
  };
  // "응"처럼 짧은 말은 장면으로 보여줘도 알아보기 어렵다.
  const usable = (index) => log[index]?.text.length >= MIN_LENGTH && !isRecallQuestion(log[index].text);

  for (let i = log.length - 1; i >= 0; i--) {
    if (!log[i].snapshot) continue;
    const index = [i, i - 1, i + 1].find(usable);
    if (index !== undefined) add(index);
  }
  // 방금 나눈 대화는 아직 화면에 있으니 건너뛴다.
  for (let i = log.length - 6; i >= 0; i -= 6) if (usable(i)) add(i);
  return chosen.map((index) => toScene(log, index, []));
}

function toScene(log, index, clues) {
  // 짧은 줄이면 같은 사람이 이어서 한 말까지 함께 보여준다.
  let { text } = log[index];
  const next = log.slice(index + 1, index + 4).find((line) => line.text.length >= MIN_LENGTH);
  const isSameSpeaker = next?.speaker === log[index].speaker;
  if (text.length < 60 && isSameSpeaker && !isRecallQuestion(next.text)) text += ` ${next.text}`;
  return {
    key: log[index].text,
    clues,
    speaker: log[index].speaker,
    caption: excerpt(text, clues, 60),
    image: nearest(log, index, "snapshot", 12) ?? nearest(log, index, "profile", 30),
    ago: log.length - 1 - index,
  };
}

// index에서 가까운 순서로 이미지를 찾는다.
function nearest(log, index, kind, range) {
  for (let d = 0; d <= range; d++) {
    const url = log[index - d]?.[kind] ?? log[index + d]?.[kind];
    if (url) return url;
  }
  return null;
}

// 긴 원문에서 단서 주변만 잘라낸다.
function excerpt(text, clues, size) {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= size) return flat;
  const hits = clues.map((c) => flat.toLowerCase().indexOf(c)).filter((i) => i >= 0);
  const start = hits.length ? Math.max(0, Math.min(...hits) - 20) : 0;
  const end = Math.min(flat.length, start + size);
  return (start > 0 ? "…" : "") + flat.slice(start, end) + (end < flat.length ? "…" : "");
}
