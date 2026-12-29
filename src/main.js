// 각 부분을 연결한다.

let chatInput = null; // 마지막으로 글을 쓴 채팅 입력창
let handled = null; // 닫기를 누른 말. 이 말로 시작하는 동안은 다시 띄우지 않는다.
let picked = null; // 지금 입력창에 넣은 장면
let narration = ""; // 그 장면으로 만들어 입력창 맨 앞에 넣은 지문
let recalled = []; // 앞선 턴에서 전송한 장면들. 다음 장면과 섞이지 않게 알려주는 데 쓴다.
let openedByHand = false; // 💭 버튼으로 열었는가
let pageChanged = true; // 화면이 바뀌었을 때만 대화를 다시 읽는다.
let previousRoomEnd = null; // 방을 옮긴 직후, 이전 방 화면이 남아 있는지 확인하는 용도

const currentInput = () => (chatInput?.isConnected ? chatInput : ZetaPage.findInput());
const currentText = () => (currentInput() ? ZetaPage.readInput(currentInput()).replace(/\s+/g, " ").trim() : "");

// 우리가 넣은 지문을 뺀, 유저가 직접 쓴 말
const ownWords = () => currentText().slice(narration.length).trim();

// "기억나?" 같은 말을 쓰면 장면을 띄운다. 맞는 장면이 없으면 조용히 있는다.
function updateTray() {
  const text = currentText();
  if (narration && !text.startsWith(narration)) {
    // 지문의 첫머리까지 사라졌으면 전송한 것이고, 남아 있으면 유저가 지문을 고친 것이다.
    if (!text.includes(narration.slice(0, 20))) recalled.push(picked);
    picked = null;
    narration = "";
    openedByHand = false;
  }
  if (handled && !text.startsWith(handled)) handled = null;

  const words = ownWords();
  const wanted = openedByHand || picked || isRecallQuestion(words);
  if (!wanted || handled) return UI.hide();

  const found = isRecallQuestion(words) || openedByHand ? findScenes(words, Store.log) : [];
  const scenes = picked && !found.some((scene) => scene.key === picked.key) ? [picked, ...found] : found;
  if (scenes.length || openedByHand) UI.showScenes(scenes, picked, currentInput());
  else UI.hide();
}

function openTray() {
  openedByHand = true;
  handled = null;
  updateTray();
}

function closeTray() {
  openedByHand = false;
  handled = currentText() || null;
  UI.hide();
}

// 카드를 누르면 넣고, 다시 누르면 뺀다. 다른 카드를 누르면 바꾼다.
function pickScene(scene) {
  const input = currentInput();
  if (!input) return;
  const words = ownWords();
  picked = picked?.key === scene.key ? null : scene;

  const limit = input.maxLength > 0 ? input.maxLength - words.length - 1 : Infinity;
  narration = picked ? toNarration(picked, recalled, Store.log, Math.min(limit, MAX_NARRATION)) : "";
  // 내가 쓰던 말은 그대로 두고 앞에 지문만 붙인다. 전송은 유저가 직접 한다.
  ZetaPage.writeInput(input, `${narration} ${words}`.trim());
  updateTray();
}

// 화면에 불러온 대화를 저장한다.
async function sync() {
  const roomId = Room.path;
  if (roomId !== Store.roomId) {
    previousRoomEnd = Store.log.at(-1)?.text ?? null;
    await Store.open(roomId);
    closeTray();
    handled = null;
    picked = null;
    narration = "";
    recalled = [];
    pageChanged = true;
    return;
  }
  if (!pageChanged) return;
  pageChanged = false;

  const messages = ZetaPage.readMessages();
  if (messages.length && messages.at(-1).text !== previousRoomEnd) {
    previousRoomEnd = null;
    await Store.addMessages(messages);
  }
}

// 숨은 영역에서 생긴 일은 바깥에서 제대로 알 수 없어서, 영역마다 하나씩 지켜본다.
const watched = new WeakSet();
const observer = new MutationObserver(() => (pageChanged = true));

function watchPage() {
  for (const root of ZetaPage.findRoots(UI.host)) {
    if (watched.has(root)) continue;
    watched.add(root);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    root.addEventListener("input", (event) => {
      if (!ZetaPage.isChatInput(event.target)) return;
      chatInput = event.target;
      updateTray();
    });
    root.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !UI.tray.hidden) closeTray();
    });
    pageChanged = true;
  }
}

(async () => {
  Room.start();
  UI.mount({ onPick: pickScene, onOpen: openTray, onClose: closeTray });
  for (let round = 0; ; round++) {
    watchPage();
    const hasChat = Boolean(ZetaPage.findInput());
    Room.refresh(hasChat);

    // 채팅을 어디서도 못 찾으면, 안내라도 볼 수 있게 바깥 화면에 버튼을 띄운다.
    const nobodyFound = Room.isTop && !Room.chatIsInFrame && round >= 4;
    UI.setVisible(Room.isOpen() && (hasChat || nobodyFound));

    if (Room.isOpen() && hasChat) {
      await sync();
      updateTray(); // 전송해서 입력창이 비워지면 카드도 사라진다.
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
})();
