// 입력창 위에 떠오르는 장면 카드. 제타의 스타일과 섞이지 않도록 Shadow DOM 안에 그린다.

const STYLE = `
  :host { all: initial; }
  * { box-sizing: border-box; margin: 0; font: 13px/1.45 system-ui, sans-serif; }
  [hidden] { display: none !important; }
  button { cursor: pointer; color: inherit; background: none; border: 0; padding: 4px 8px; border-radius: 6px; }
  button:hover { background: #ffffff1f; }
  button:focus-visible { outline: 2px solid #a58bff; }
  .open { position: fixed; z-index: 2147483646; right: 0; top: 40%; padding: 10px 8px; color: #fff; background: #2b2933; border-radius: 10px 0 0 10px; font-size: 18px; }
  .open:hover { background: #403c4d; }
  .tray { position: fixed; z-index: 2147483647; padding: 10px; color: #f4f2f8; background: #1d1c22; border: 1px solid #403c4d; border-radius: 14px; box-shadow: 0 6px 24px #0008; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .card { display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; padding: 0; overflow: hidden; text-align: left; background: #2b2933; border-radius: 10px; }
  .card:hover { background: #403c4d; }
  .card[aria-pressed="true"] { outline: 2px solid #a58bff; }
  .card img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; object-position: 50% 25%; }
  .caption { display: -webkit-box; margin: 8px 10px 2px; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow-wrap: anywhere; }
  .ago { margin: 0 10px 8px; font-size: 12px; color: #b3aec2; }
  .empty { padding: 8px; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 8px; color: #b3aec2; }
  .close { margin-left: auto; color: #fff; background: #403c4d; } /* 줄이 바뀌어도 늘 오른쪽 아래 */
  .status { flex: 1; min-width: 160px; padding-left: 4px; }
`;

// 태그를 짧게 만드는 도우미. 글은 항상 textContent로 넣어 HTML로 해석되지 않는다.
function make(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

const UI = {
  host: make("div"),

  mount({ onPick, onOpen, onClose }) {
    this.onPick = onPick;
    this.cards = make("div");
    this.status = make("span", { className: "status" });
    this.loadButton = make("button", { textContent: "옛 대화 불러오기", onclick: () => this.toggleHistory() });
    this.clearButton = make("button", { textContent: "기록 지우기", onclick: () => this.clearRoom() });
    const closeButton = make("button", { className: "close", textContent: "닫기", onclick: onClose });
    this.tray = make(
      "div", { className: "tray", hidden: true },
      this.cards,
      make("div", { className: "bar" }, this.status, this.loadButton, this.clearButton, closeButton)
    );
    const openButton = make("button", { className: "open", textContent: "💭", title: "장면 떠올리기", onclick: onOpen });

    const root = this.host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets = [sheet];
    root.append(openButton, this.tray);
  },

  // 채팅이 있는 프레임에서만 보인다.
  setVisible(visible) {
    if (visible && !this.host.isConnected) document.body.append(this.host);
    if (!visible) this.host.remove();
  },

  showScenes(scenes, picked, input) {
    this.placeTray(input);

    // 내용이 그대로면 다시 그리지 않아서 이미지가 깜빡이지 않는다.
    const drawn = JSON.stringify([scenes, picked?.key]);
    if (drawn === this.drawn) return;
    this.drawn = drawn;
    if (!History.running) this.showCount();
    this.cards.className = scenes.length ? "cards" : "empty";
    this.cards.replaceChildren(
      ...(scenes.length
        ? scenes.map((scene) => this.card(scene, scene.key === picked?.key))
        : ["떠오르는 장면이 없어요. 옛날 일이라면 옛 대화를 먼저 불러와 보세요."])
    );
  },

  // 채팅 입력창 바로 위에 놓는다.
  placeTray(input) {
    const box = (input && screenBox(input)) ?? { left: innerWidth / 2 - 280, top: innerHeight - 80, width: 560 };
    const width = Math.min(Math.max(box.width, 420), innerWidth - 16);
    const left = box.left + box.width / 2 - width / 2;
    this.tray.style.width = `${width}px`;
    this.tray.style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`;
    this.tray.style.bottom = `${innerHeight - box.top + 12}px`;
    this.tray.hidden = false;
  },

  hide() {
    this.tray.hidden = true;
  },

  card(scene, isPicked) {
    const card = make("button", { className: "card", ariaPressed: String(isPicked), onclick: () => this.onPick(scene) });
    if (scene.image) {
      // 이미지 주소가 만료됐으면 글만 보여준다.
      card.append(make("img", { src: scene.image, alt: "", onerror: (event) => event.target.remove() }));
    }
    card.append(
      make("p", { className: "caption", textContent: `${scene.speaker}: ${scene.caption}` }),
      make("p", { className: "ago", textContent: `${isPicked ? "✓ 선택함 · " : ""}` + (scene.ago ? `${scene.ago.toLocaleString()}줄 전` : "방금") })
    );
    return card;
  },

  showCount() {
    const mine = Store.log.filter((line) => line.speaker === "나").length;
    const others = Store.log.length - mine;
    this.status.textContent = `저장된 대화: 내 말 ${mine.toLocaleString()}줄, 상대 ${others.toLocaleString()}줄`;
  },

  async toggleHistory() {
    if (History.running) return History.stop();
    this.loadButton.textContent = "멈추기";
    const result = await History.load(() => this.showCount());
    this.loadButton.textContent = "옛 대화 불러오기";
    this.status.textContent = result
      ? `${result} (${Store.log.length.toLocaleString()}줄 저장됨)`
      : "대화를 못 찾았어요. 채팅방을 새로고침한 뒤 다시 눌러 주세요.";
  },

  async clearRoom() {
    // 프레임 안에서는 confirm()이 막혀 있어서, 버튼을 한 번 더 누르게 한다.
    const question = "정말 지울까요?";
    if (this.clearButton.textContent !== question) {
      this.clearButton.textContent = question;
      setTimeout(() => (this.clearButton.textContent = "기록 지우기"), 4000);
      return;
    }
    this.clearButton.textContent = "기록 지우기";
    await Store.clearRoom();
    this.showCount();
  },
};
