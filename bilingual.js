// All documents are opened from attachments in the selected item's library.
var PaperBridgeReader = {
  tabs: new Map(),
  start(pluginID) {
    this.menu = Zotero.MenuManager.registerMenu({
      menuID: "paperbridge-bilingual", pluginID, target: "main/library/item",
      menus: [{
        menuType: "menuitem",
        onShowing(event, context) {
          context.menuElem.setAttribute("label", "纸渡 · 双语对照阅读");
          context.setVisible(context.items?.length === 1 && context.items[0].isRegularItem());
        },
        onCommand: (event, context) => {
          const win = context.menuElem.ownerGlobal;
          this.open(win, context.items[0]).catch(error => {
            Zotero.logError(error);
            Services.prompt.alert(win, "纸渡 · 双语对照阅读", error.message);
          });
        }
      }]
    });
  },
  stop() {
    if (this.menu) Zotero.MenuManager.unregisterMenu(this.menu);
    for (const {win, id} of [...this.tabs.values()]) {
      if (!win.closed) win.Zotero_Tabs.close(id);
    }
    this.tabs.clear();
  },
  async open(win, parent) {
    const previous = this.tabs.get(parent.id);
    if (previous && !previous.win.closed) {
      previous.win.Zotero_Tabs.select(previous.id);
      previous.win.focus();
      return;
    }
    const files = (await Zotero.Items.getAsync(parent.getAttachments()))
      .filter(item => item.attachmentContentType === "application/pdf");
    const sources = [], translations = [];
    for (const item of files) {
      const name = item.attachmentFilename + " " + item.getField("title");
      if (/双语|對照|对照|bilingual|(?:^|[\s._-])dual(?:$|[\s._-])/i.test(name)) continue;
      if (/中文|译文|譯文|(?:^|[\s._-])mono(?:$|[\s._-])/i.test(name)) translations.push(item);
      else sources.push(item);
    }
    const choose = (options, label) => {
      if (options.length === 1) return options[0];
      const index = {};
      if (!Services.prompt.select(win, "纸渡 · 双语对照阅读", label,
          options.map(item => item.attachmentFilename + " · " + item.key), index)) return null;
      return options[index.value];
    };
    if (sources.length + translations.length < 2 || !sources.length) throw new Error("请先把原文与单语中文 PDF 添加到这篇论文。");
    const original = choose(sources, "选择英文原文");
    if (!original) return;
    const candidates = translations.length ? translations : sources;
    const options = candidates.filter(item => item.id !== original.id);
    if (!options.length) throw new Error("请选择另一份单语中文 PDF。");
    // Unmarked attachments require explicit confirmation, even when only one remains.
    let chinese;
    if (!translations.length) {
      const index = {};
      if (!Services.prompt.select(win, "选择中文译文", "请选择单语中文 PDF",
          options.map(item => item.attachmentFilename), index)) return;
      chinese = options[index.value];
    } else chinese = choose(options, "选择中文译文");
    if (!chinese) return;
    for (const item of [original, chinese]) {
      if (!await item.fileExists()) throw new Error("请先下载附件：" + item.attachmentFilename);
    }
    if (this.tabs.has(parent.id)) return;
    const lifecycle = new win.AbortController();
    const {id, container} = win.Zotero_Tabs.add({
      type: "paperbridge-bilingual", data: {itemID: parent.id}, title: "双语 · " + parent.getField("title"), select: true,
      onClose: () => {
        lifecycle.abort();
        this.tabs.delete(parent.id);
      }
    });
    this.tabs.set(parent.id, {id, win});
    try {
      await this.display(win, container, [original, chinese], lifecycle.signal);
    } catch (error) {
      if (!container.isConnected) return;
      win.Zotero_Tabs.close(id);
      throw error;
    }
  },
  async display(win, container, items, signal) {
    const doc = win.document;
    const row = doc.createXULElement("hbox");
    row.setAttribute("flex", "1");
    container.append(row);
    let primary = 0;
    const panes = items.map((item, index) => {
      const column = doc.createXULElement("vbox");
      column.style.cssText = "flex:1 1 0; min-width:0";
      const label = doc.createXULElement("button");
      label.setAttribute("label", index ? "中文" : "原文");
      label.setAttribute("tooltiptext", "设为主栏，滚动时带动另一栏");
      const browser = doc.createXULElement("browser");
      browser.setAttribute("type", "content");
      browser.setAttribute("flex", "1");
      browser.setAttribute("src", "resource://zotero/reader/pdf/web/viewer.html?file=");
      column.append(label, browser);
      row.append(column);
      return {label, browser};
    });
    const theme = win.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      for (const pane of panes) {
        pane.document?.documentElement.toggleAttribute("data-paperbridge-dark", theme.matches);
      }
    };
    theme.addEventListener("change", applyTheme, {signal});
    const sync = () => {
      const a = panes[primary], b = panes[1-primary];
      if (!a.viewer || !b.viewer || !a.viewer.pagesCount || !b.viewer.pagesCount) return;
      const index = a.viewer.currentPageNumber - 1;
      const page = a.viewer.getPageView(index)?.div;
      const target = b.viewer.getPageView(Math.min(index, b.viewer.pagesCount - 1))?.div;
      if (!page?.offsetHeight || !target?.offsetHeight) return;
      if (Math.abs(a.viewer.currentScale - b.viewer.currentScale) > 0.001)
        b.viewer.currentScale = a.viewer.currentScale;
      const dy = a.scroll.getBoundingClientRect().top - page.getBoundingClientRect().top;
      b.scroll.scrollTop += target.getBoundingClientRect().top - b.scroll.getBoundingClientRect().top
        + dy * target.offsetHeight / page.offsetHeight;
      b.scroll.scrollLeft = a.scroll.scrollLeft / Math.max(1, a.scroll.scrollWidth-a.scroll.clientWidth)
        * (b.scroll.scrollWidth-b.scroll.clientWidth);
    };
    const activate = index => {
      primary = index;
      panes.forEach((p, i) => p.label.setAttribute("label",
        (i ? "中文" : "原文") + (i === index ? " · 主栏" : "")));
      sync();
    };
    activate(0);
    await Promise.all(panes.map(async (pane, i) => {
      let inner, app;
      for (let tick = 0; tick < 200 && row.isConnected; tick++) {
        inner = pane.browser.contentWindow?.wrappedJSObject;
        app = inner?.PDFViewerApplication;
        if (app?.initialized) break;
        await Zotero.Promise.delay(50);
      }
      if (!row.isConnected) return;
      if (!app?.initialized) throw new Error("Zotero PDF 阅读器未能启动。");
      pane.document = pane.browser.contentDocument;
      const style = pane.document.createElement("style");
      style.textContent = `
        @media screen {
          :root[data-paperbridge-dark] #viewerContainer,
          :root[data-paperbridge-dark] .pdfViewer .page { background-color: #1c1c1c; }
          :root[data-paperbridge-dark] .pdfViewer .page canvas {
            filter: invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.78);
          }
        }
      `;
      pane.document.head.append(style);
      applyTheme();
      const path = await items[i].getFilePathAsync();
      const bytes = await IOUtils.read(path);
      await app.open(Cu.cloneInto({data: bytes}, inner));
      await app.pdfViewer.firstPagePromise;
      if (!row.isConnected) return;
      pane.viewer = app.pdfViewer;
      pane.viewer.currentScaleValue = "page-width";
      pane.scroll = pane.viewer.container;
      pane.scroll.addEventListener("dblclick", () => activate(i));
      pane.label.addEventListener("command", () => activate(i));
      app.eventBus.on("updateviewarea", () => { if (primary === i) sync(); });
    }));
    sync();
  }
};
