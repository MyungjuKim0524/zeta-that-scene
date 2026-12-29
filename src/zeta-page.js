// 제타 화면을 읽고 쓰는 코드. 제타 화면이 바뀌면 이 파일만 고친다.
//
// 채팅이 Shadow DOM 같은 별도 영역에 있으면 document.querySelector로는 보이지 않으므로,
// 영역을 모두 찾아 함께 검색한다.

const ZetaPage = {
  roots: [document], // 페이지 본체 + Shadow DOM + 같은 사이트의 iframe
  hosts: new Map(), // 영역을 품은 요소 -> 영역

  // 영역 목록을 새로 만든다. 우리가 그린 카드(ignore)는 뺀다.
  findRoots(ignore) {
    this.roots = [document];
    this.hosts = new Map();
    for (const root of this.roots) {
      for (const el of root.querySelectorAll("*")) {
        const inner = el === ignore ? null : innerRoot(el);
        if (!inner) continue;
        this.hosts.set(el, inner);
        this.roots.push(inner); // 영역 안의 영역도 이어서 찾는다.
      }
    }
    return this.roots;
  },

  queryAll(selector) {
    return this.roots.flatMap((root) => [...root.querySelectorAll(selector)]);
  },

  // el 안쪽을 검색한다. 그 안에 숨은 영역이 있으면 거기도 본다.
  queryIn(el, selector) {
    const found = [...el.querySelectorAll(selector)];
    for (const [host, inner] of this.hosts) {
      if (el.contains(host)) found.push(...this.queryIn(inner, selector));
    }
    return found;
  },

  isChatInput: (el) => el?.tagName === "TEXTAREA" || Boolean(el?.isContentEditable),

  // 화면 가장 아래에 있는 입력창을 채팅 입력창으로 본다.
  findInput() {
    return this.queryAll("textarea, [contenteditable]")
      .filter((el) => this.isChatInput(el) && el.getBoundingClientRect().height > 0)
      .sort((a, b) => screenBox(b).bottom - screenBox(a).bottom)[0];
  },

  readInput: (el) => ("value" in el ? el.value : el.innerText),

  writeInput(el, text) {
    el.focus();
    if ("value" in el) {
      // React는 el.value = "..." 만으로는 변경을 모를 수 있어서
      // 브라우저 원래 setter로 값을 넣고 input 이벤트를 보낸다.
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    } else {
      el.ownerDocument.execCommand("selectAll");
      el.ownerDocument.execCommand("insertText", false, text);
    }
  },

  // 대화가 들어 있는 영역 찾기. 입력창과 같은 세로줄에서 스크롤되는 상자 중 글이 가장 많은 것을 고른다.
  findArea() {
    const input = this.findInput();
    if (!input) return null;
    const inputBox = screenBox(input);
    const center = inputBox.left + inputBox.width / 2;

    let best = { el: null, length: 0 };
    for (const el of this.queryAll("*")) {
      if (el === input || el.scrollHeight <= el.clientHeight + 1) continue;
      if (!canScroll(el)) continue;
      const box = screenBox(el);
      if (box.height < 100 || box.left > center || box.right < center) continue;
      const length = this.textLength(el);
      if (length > best.length) best = { el, length };
    }
    if (best.el) return best.el;

    // 대화가 짧아 스크롤이 없으면, 입력창에서 바깥으로 나가며 글이 있는 첫 상자를 쓴다.
    return parentsOf(input).find((el) => this.textLength(el) >= 30) ?? null;
  },

  textLength(el) {
    return this.queryIn(el, "p, div, span, li").reduce((sum, e) => sum + ownText(e).length, 0);
  },

  // 화면에 불러온 대화를 위에서 아래 순서로, 한 줄(문단)씩 돌려준다.
  //   { text, speaker: "나" | 캐릭터 이름 | "상대", snapshot: 장면 이미지 주소, profile: 프로필 사진 주소 }
  // 지문은 (괄호)로 감싼다. 말풍선이 어떻게 묶여 있든 상관없도록 문단 단위로 읽는다.
  readMessages() {
    const area = this.findArea();
    if (!area) return [];

    const blocks = [...this.collectBlocks(area)]
      .map(([el, text]) => ({ el, text: text.replace(/\s+/g, " ").trim(), box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height > 0)
      .sort((a, b) => a.box.top - b.box.top);

    // 대화가 놓이는 세로줄의 왼쪽 끝과 오른쪽 끝
    const edges = [...blocks.map(({ box }) => box), this.findInput().getBoundingClientRect()];
    const column = { left: Math.min(...edges.map((b) => b.left)), right: Math.max(...edges.map((b) => b.right)) };

    // 왼쪽 프로필 사진이 차지하는 폭
    const photos = blocks.filter(({ el, box }) => el.tagName === "IMG" && box.width < 100 && box.left - column.left < 40);
    const indent = Math.max((column.right - column.left) * 0.12, ...photos.map(({ box }) => box.right - column.left + 32));

    const lines = [];
    let profile = null; // 방금 나온 프로필 사진
    let name = "상대"; // 지금 말하는 캐릭터
    let nextProfile = null; // 이름 줄을 건너뛰고 다음 줄에 붙일 사진
    for (const { el, text, box } of blocks) {
      if (el.tagName === "IMG") {
        const url = el.currentSrc || el.src;
        if (!url.startsWith("http")) continue;
        if (/프로필|profile/i.test(el.alt) || box.width < 100) profile = url;
        else lines.push({ text: "", speaker: name, snapshot: url, profile: null });
        continue;
      }
      const isButton = el.closest("button, a, [role=button]") && text.length < 15;
      if (!text || isButton) continue;

      const isMine = isOnRight(el, area, column, indent);
      // 제타는 프로필 사진 바로 다음에 캐릭터 이름을 적는다.
      if (profile && !isMine && text.length <= 20 && !/[.?!~…)]$/.test(text)) {
        name = text;
        nextProfile = profile;
        profile = null;
        continue;
      }
      lines.push({ text, speaker: isMine ? "나" : name, snapshot: null, profile: profile ?? nextProfile ?? null });
      nextProfile = null;
      profile = null;
    }
    return lines;
  },

  // 문단 요소 -> 그 문단의 글. 이미지는 글 없이 넣는다.
  collectBlocks(node, blocks = new Map()) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const block = blockOf(node);
        if (block) blocks.set(block, (blocks.get(block) ?? "") + child.data);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.matches("textarea, [contenteditable], script, style, noscript, svg")) continue;
        if (child.tagName === "IMG") blocks.set(child, "");
        else if (child.tagName === "EM" && child.textContent.trim()) {
          // 제타는 *지문*을 <em>으로 표시한다. 대사와 구분되게 괄호로 감싼다.
          const block = blockOf(child);
          blocks.set(block, `${blocks.get(block) ?? ""} (${child.textContent.trim()}) `);
        } else this.collectBlocks(child, blocks);
      }
    }
    if (this.hosts.has(node)) this.collectBlocks(this.hosts.get(node), blocks);
    return blocks;
  },

  // 대화를 스크롤하는 요소
  findScroller() {
    const area = this.findArea();
    if (!area) return null;
    return [area, ...parentsOf(area)].find((el) => canScroll(el) && el.scrollHeight > el.clientHeight + 1)
      ?? area.ownerDocument.scrollingElement;
  },
};

const canScroll = (el) => /auto|scroll/.test(getComputedStyle(el).overflowY);

// 자식 요소의 글을 뺀, 이 요소가 직접 가진 글
function ownText(el) {
  let text = "";
  for (const node of el.childNodes) if (node.nodeType === Node.TEXT_NODE) text += node.data;
  return text.trim();
}

// <em>, <span>처럼 줄 안에 섞이는 요소의 글은 바깥 문단에 합친다.
function blockOf(el) {
  while (el.parentElement && el.tagName !== "BUTTON" && getComputedStyle(el).display.startsWith("inline")) {
    el = el.parentElement;
  }
  return el.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? el.host : el;
}

// 말풍선이 오른쪽에 붙어 있으면 내 말이다. 안쪽 글에서 바깥 상자로 나가며 확인한다.
// 캐릭터의 긴 말도 프로필 사진 때문에 왼쪽이 조금 비므로, 그 폭(indent)보다 많이 비어야 내 말로 본다.
function isOnRight(el, area, column, indent) {
  const width = column.right - column.left;
  for (let box = el; box && box !== area; box = box.parentElement) {
    const rect = box.getBoundingClientRect();
    const leftGap = rect.left - column.left;
    const rightGap = column.right - rect.right;
    if (leftGap > indent && rightGap < width * 0.1) return true;

    const css = getComputedStyle(box);
    const parent = box.parentElement && getComputedStyle(box.parentElement);
    if (!parent?.display.includes("flex")) continue;
    const isRow = parent.flexDirection === "row";
    if (/end/.test(css.alignSelf) && !isRow) return true;
    if (/end/.test(isRow ? parent.justifyContent : parent.alignItems)) return true;
  }
  return false;
}

// 요소 안에 숨은 영역이 있으면 돌려준다.
function innerRoot(el) {
  if (el.tagName === "IFRAME") {
    try {
      return el.contentDocument; // 다른 사이트의 iframe이면 null
    } catch {
      return null;
    }
  }
  if (!(el instanceof HTMLElement)) return el.shadowRoot ?? null;
  return chrome.dom.openOrClosedShadowRoot(el);
}

// 영역의 경계를 넘어 바깥 부모까지 차례로 돌려준다.
function parentsOf(el) {
  const parents = [];
  while (el) {
    const root = el.getRootNode();
    el = el.parentElement ?? root.host ?? root.defaultView?.frameElement ?? null;
    if (el) parents.push(el);
  }
  return parents;
}

// iframe 안의 요소도 바깥 화면을 기준으로 위치를 구한다.
function screenBox(el) {
  const box = el.getBoundingClientRect();
  const frame = el.ownerDocument.defaultView?.frameElement;
  if (!frame) return box;
  const outer = screenBox(frame);
  return new DOMRect(outer.left + box.left, outer.top + box.top, box.width, box.height);
}
