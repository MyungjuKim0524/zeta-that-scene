// 지금 어느 채팅방인지 알려준다.
//
// 채팅은 zeta-ai.io 안의 다른 주소(frame.pingpong.ai) 프레임에 그려진다.
// 프레임 안에서는 바깥 주소를 볼 수 없어서, 바깥에서 도는 같은 스크립트에게 물어본다.

const Room = {
  isTop: window === window.top,
  path: null, // 예: /ko/rooms/123
  chatIsInFrame: false, // 바깥 화면에서만 쓴다. 채팅을 찾은 프레임이 있는가

  start() {
    window.addEventListener("message", (event) => {
      if (this.isTop && event.data?.type === "scene:ask") {
        if (event.data.hasChat) this.chatIsInFrame = true;
        event.source.postMessage({ type: "scene:room", path: location.pathname }, "*");
      }
      const fromZeta = event.source === window.top && /^https:\/\/([\w-]+\.)?zeta-ai\.io$/.test(event.origin);
      if (!this.isTop && fromZeta && event.data?.type === "scene:room") this.path = event.data.path;
    });
  },

  // 채팅방을 옮기면 주소가 바뀌므로 매번 새로 확인한다.
  refresh(hasChat) {
    if (this.isTop) this.path = location.pathname;
    else window.top.postMessage({ type: "scene:ask", hasChat }, "*");
  },

  isOpen() {
    return Boolean(this.path?.includes("/rooms/"));
  },
};
