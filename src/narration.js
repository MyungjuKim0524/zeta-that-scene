// 캐릭터에게 건넬 회상 지문 만들기.
//
// 캐릭터는 입력창에 들어간 글만 읽는다. 써보면서 알게 된 문제와 해결:
//   - 인용문 하나만 건네면 빈 곳을 지어낸다 -> 그 장면의 대화를 시작부터 끝까지 추려서 담는다.
//   - 다른 턴의 장면과 한 사건으로 묶는다 -> 별개의 일인지, 무엇이 먼저인지 알려준다.
//   - 결말이나 그 뒤의 일을 모르면 지어낸다 -> 대답을 함께 담고, 같은 화제가 다시 나온 순간을 덧붙인다.
//   - 누가 한 말인지 뒤바꾼다 -> 모든 말에 발화자를 적고, "나"가 누구인지 밝힌다.
// 내용은 새로 쓰지 않고 모두 원문에서 고른다.

const MAX_NARRATION = 1200;
const LATER_SIZE = 220; // 그중 그 뒤의 일에 쓸 글자 수
const SEPARATE_GAP = 30; // 이만큼 떨어져 있으면 별개의 일로 본다.
const SCENE_LENGTH = 45; // 한 장면으로 볼 최대 줄 수

// 이야기 속에서 시간이 흘렀음을 알려주는 말
const TIME_JUMP = /(다음 ?날|이튿날|며칠 ?(뒤|후|이)|일주일 ?(뒤|후|이)|[몇한두세\d]+ ?(시간|달|주|년|개월) ?(뒤|후)|그날 (밤|저녁)|주말이 되|방학이 (되|시작)|시간이 (흘러|지나))/;
const DATE_LINE = /^(\d{4}\s?[.년-]\s?)?\d{1,2}\s?[.월-]\s?\d{1,2}\s?[.일]?(\s?\(?[월화수목금토일](요일)?\)?)?$/;

// recalled: 앞선 턴에서 이미 떠올린 장면들 (오래된 것부터)
function toNarration(scene, recalled, log, limit = MAX_NARRATION) {
  const index = indexOf(scene, log);
  const room = Math.max(120, limit - 400); // 고정 문구를 뺀, 원문에 쓸 글자 수
  const laterSize = room >= 400 ? LATER_SIZE : 0; // 자리가 모자라면 장면을 먼저 담는다.
  const picked = pickSentences(log, index, scene.clues, room - laterSize);
  const later = pickLater(log, index, scene.clues, picked, laterSize);

  const date = log.slice(0, index).findLast((line) => DATE_LINE.test(line.text))?.text;
  const when = `${howLongAgo(log.length - index)}${date ? `(${date})` : ""}`;
  const sentences = [
    `${when} 기억이 떠오른다. 지금 상황이 아니라 이미 지난 일이다.`,
    explainSpeakers([...picked, ...later]),
    `그때 오간 말을 순서대로 옮기면: ${script(picked)}`,
    later.length ? `그 뒤 같은 이야기가 다시 나온 순간: ${script(later)}` : "",
    timePassed(log, index),
    ...compare(scene, index, recalled, log),
    "누가 누구에게 한 말인지 바꾸지 않고, 대사를 되풀이하는 대신 자기 말로 답한다. 이 사이의 일이 모두 적힌 것은 아니니, 적히지 않은 일은 지어내지 말고 잘 모르겠다고 하거나 되묻는다.",
  ];
  const text = sentences.filter(Boolean).join(" ").replace(/\*/g, "").replace(/\s+/g, " ");
  return `*${text}*`;
}

const indexOf = (scene, log) => log.findLastIndex((line) => line.text === scene.key);
const howLongAgo = (lines) => (lines < 100 ? "얼마 전" : lines < 1000 ? "예전" : "오래전");
const quoteSafe = (text) => text.replace(/"/g, "'");

// 장면은 고른 줄 조금 앞에서 시작해, 시간이 건너뛰거나 다른 "기억나?" 대화가 나오면 끝난다.
function sceneRange(log, index) {
  const start = Math.max(0, index - 4);
  let end = index + 1;
  while (end < log.length && end - index < SCENE_LENGTH) {
    const { text } = log[end];
    if (isRecallQuestion(text) || (end - index > 5 && TIME_JUMP.test(text))) break;
    end += 1;
  }
  return { start, end };
}

// 장면에서 중요한 문장을 고른다. 그 장면에는 자주 나오지만 전체 대화에는 드문 단어가
// 많을수록 중요하게 본다(TF-IDF). 한쪽 말만 남지 않도록 나와 상대에게 글자 수를 나눠 준다.
function pickSentences(log, index, clues, size) {
  const { start, end } = sceneRange(log, index);
  const rows = toRows(log, start, end);

  const local = new Map();
  for (const row of rows) for (const word of row.words) local.set(word, (local.get(word) ?? 0) + 1);
  const rarity = new Map();
  for (const word of local.keys()) rarity.set(word, rarityOf(word, log));
  for (const row of rows) {
    // 같은 말이 여러 번 나와도 점수가 지나치게 커지지 않게 log를 쓴다.
    const total = row.words.reduce((sum, word) => sum + Math.log(1 + local.get(word)) * rarity.get(word), 0);
    row.score = total / Math.sqrt(row.words.length || 1);
    if (isStageDirection(row.text)) row.score *= 0.6; // 누가 무슨 말을 했는지가 먼저다.
    if (row.i < index) row.score *= 0.4;
    else row.score /= 1 + (row.i - index) / 10; // 화제가 시작된 곳에서 멀수록 덜 중요하다.
    if (row.i === index && clues.some((clue) => row.text.toLowerCase().includes(clue))) row.score = Infinity;
  }

  const isMine = (row) => row.speaker === "나";
  const both = rows.some(isMine) && rows.some((row) => !isMine(row));
  const budget = { mine: both ? size / 2 : size, others: both ? size / 2 : size };
  const chosen = new Map(); // 순서 -> 고른 문장
  const choose = (row) => {
    const side = isMine(row) ? "mine" : "others";
    const text = excerpt(row.text, clues, 120);
    if (chosen.has(row.order) || budget[side] < text.length + 8) return;
    budget[side] -= text.length + 8;
    chosen.set(row.order, { ...row, text });
  };
  for (const row of [...rows].sort((a, b) => b.score - a.score)) {
    if (row.score <= 0) continue;
    choose(row);
    if (chosen.has(row.order)) replyTo(row, rows).forEach(choose);
  }
  return [...chosen.values()].sort((a, b) => a.order - b.order);
}

// from 이상 to 미만의 줄을 문장으로 나눈다.
function toRows(log, from, to) {
  const rows = [];
  for (let i = from; i < Math.min(to, log.length); i++) {
    const { text: line, speaker } = log[i];
    for (const text of splitSentences(line)) {
      // 긴 문장이 똑같이 반복되면 한 번만 담는다. "네" 같은 짧은 대답은 그때마다 뜻이 있다.
      if (text.length > 15 && rows.some((row) => row.text === text)) continue;
      rows.push({ i, order: rows.length, text, speaker, words: getClues(text) });
    }
  }
  return rows;
}

const rarityOf = (word, log) => {
  const seen = log.filter((line) => line.text.toLowerCase().includes(word)).length;
  return Math.log(1 + log.length / (seen || 1));
};

// 바로 이어진 상대방의 짧은 대답. "좋아요" 한마디가 결말일 수 있어서 점수가 낮아도 함께 담는다.
function replyTo(row, rows) {
  if (isStageDirection(row.text)) return [];
  const next = rows.slice(row.order + 1).find((r) => r.speaker !== row.speaker && !isStageDirection(r.text));
  if (!next || next.i - row.i > 3) return [];
  return rows
    .filter((r) => r.i === next.i && r.order >= next.order && !isStageDirection(r.text) && r.text.length <= 40)
    .slice(0, 2);
}

// 장면이 끝난 뒤, 같은 화제가 다시 나온 순간을 고른다. 최근 일일수록 지금 상황을 잘 알려준다.
function pickLater(log, index, clues, picked, size) {
  if (!size) return [];
  // "약속했던", "약속하고"처럼 끝이 달라도 찾도록 앞 두 글자로 비교한다.
  const topics = [...new Set(clues.map((clue) => clue.slice(0, 2)))].filter((t) => t.length === 2);
  if (!topics.length) return [];
  const weights = topics.map((topic) => rarityOf(topic, log));

  const rows = toRows(log, sceneRange(log, index).end, log.length).filter((row) => {
    // "기억나?" 질문과 그 대답은 실제 사건이 아니므로 뺀다.
    const around = log.slice(Math.max(0, row.i - 8), row.i + 1);
    return !around.some((line) => isRecallQuestion(line.text));
  });
  rows.forEach((row, order) => (row.order = order));

  const hits = rows
    .filter((row) => !isStageDirection(row.text))
    .map((row) => ({ row, score: topics.reduce((sum, t, k) => sum + (row.text.includes(t) ? weights[k] : 0), 0) }))
    .filter(({ row, score }) => score > 0 && !picked.some((p) => p.text === row.text))
    .sort((a, b) => b.score - a.score || b.row.i - a.row.i);

  const chosen = new Map();
  let left = size;
  for (const { row } of hits) {
    for (const r of [row, ...replyTo(row, rows)]) {
      const text = excerpt(r.text, topics, 70);
      if (chosen.has(r.order) || left < text.length + 8) continue;
      left -= text.length + 8;
      chosen.set(r.order, { ...r, text });
    }
  }
  return [...chosen.values()].sort((a, b) => a.order - b.order);
}

// 지문과 대사를 나누고, 대사는 문장 단위로 자른다.
function splitSentences(text) {
  return (text.match(/\([^)]*\)|[^(.?!…~]+[.?!…~]*/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => /[0-9a-z가-힣]/i.test(sentence));
}

const isStageDirection = (text) => text.startsWith("(");

// 나: "..." 하린: "..." 처럼 이어진 말은 발화자별로 묶는다.
function script(rows) {
  const turns = [];
  for (const row of rows) {
    // 상대 쪽 지문은 누구의 행동인지 확실하지 않아서 이름을 붙이지 않는다.
    const speaker = isStageDirection(row.text) && row.speaker !== "나" ? null : row.speaker;
    const last = turns.at(-1);
    if (last && last.speaker === speaker) last.texts.push(row.text);
    else turns.push({ speaker, texts: [row.text] });
  }
  return turns
    .map(({ speaker, texts }) => {
      const text = quoteSafe(texts.join(" "));
      return speaker ? `${speaker}: "${text}"` : text;
    })
    .join(" ");
}

function explainSpeakers(rows) {
  const names = [...new Set(rows.map((row) => row.speaker))].filter((name) => name !== "나");
  if (!rows.some((row) => row.speaker === "나")) return "";
  const me = `아래에서 "나"는 지금 이 말을 하고 있는 사람`;
  if (names.length !== 1) return `${me}이고, 다른 이름은 그 말을 한 사람이다.`;
  return `${me}이고, 지금 이 말에 대답할 사람은 "${names[0]}"이다.`;
}

// 그 장면 뒤로 "다음 날" 같은 말이 나왔다면, 시간이 흘렀다는 근거로 그대로 알려준다.
function timePassed(log, index) {
  const later = log.slice(index + 1).filter((line) => !isRecallQuestion(line.text));
  const jumps = later.map((line) => line.text.match(TIME_JUMP)?.[0]).filter(Boolean);
  const unique = [...new Set(jumps)].slice(0, 3);
  return unique.length ? `그 뒤로 시간이 흘렀다(${unique.join(", ")}).` : "";
}

// 앞선 턴에서 떠올린 장면과 섞이지 않게, 어느 쪽이 먼저인지 알려준다.
function compare(scene, index, recalled, log) {
  return recalled
    .filter((other) => other.key !== scene.key)
    .slice(-2)
    .map((other) => ({ other, distance: index - indexOf(other, log) }))
    .filter(({ distance }) => Math.abs(distance) >= SEPARATE_GAP)
    .map(({ other, distance }) => {
      const name = quoteSafe(excerpt(other.key, other.clues, 24));
      return `앞서 이야기한 "${name}" 때와는 별개의 일이고, 그보다 ${distance > 0 ? "나중이다" : "먼저다"}.`;
    });
}
