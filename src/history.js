// 옛 대화 불러오기. 사람이 스크롤하듯 위로 올리며 화면에 나온 대화를 저장한다.

const History = {
  running: false,

  // 결과를 알리는 문장을 돌려준다. 대화 화면을 못 찾으면 null.
  async load(onProgress) {
    ZetaPage.findRoots(UI.host);
    const scroller = ZetaPage.findScroller();
    if (!scroller) return null;

    const roomId = Store.roomId;
    const goBack = rememberPosition(scroller);
    this.running = true;
    let idle = 0; // 맨 위에서 새 대화가 나오지 않은 횟수

    while (this.running && idle < 6) {
      const before = { top: scroller.scrollTop, count: Store.log.length };
      // 이미 맨 위면 스크롤 이벤트가 생기지 않으니, 살짝 내렸다가 다시 올린다.
      if (idle > 0) {
        scroller.scrollTop += 120;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      scroller.scrollTop -= scroller.clientHeight * 0.8;
      await new Promise((resolve) => setTimeout(resolve, 500));

      // 도중에 다른 채팅방으로 옮기면 기록이 섞이지 않게 바로 멈춘다.
      if (Room.path !== roomId || !scroller.isConnected) {
        this.running = false;
        return "채팅방이 바뀌어서 멈췄어요.";
      }
      ZetaPage.findRoots(UI.host);
      await Store.addMessages(ZetaPage.readMessages());
      onProgress(Store.log.length);

      const moved = scroller.scrollTop !== before.top || Store.log.length !== before.count;
      idle = moved ? 0 : idle + 1;
    }

    const finished = this.running;
    this.running = false;
    goBack();
    return finished ? "더 불러올 대화가 없어요." : "멈췄어요. 다시 누르면 이어서 불러와요.";
  },

  stop() {
    this.running = false;
  },
};

// 위에 옛 대화가 붙어도 보던 곳으로 돌아오도록 맨 아래에서부터의 거리를 기억한다.
function rememberPosition(scroller) {
  // column-reverse 목록은 맨 아래가 0이라 scrollTop을 그대로 쓰면 된다.
  if (getComputedStyle(scroller).flexDirection === "column-reverse") {
    const top = scroller.scrollTop;
    return () => (scroller.scrollTop = top);
  }
  const fromBottom = scroller.scrollHeight - scroller.scrollTop;
  return () => (scroller.scrollTop = scroller.scrollHeight - fromBottom);
}
