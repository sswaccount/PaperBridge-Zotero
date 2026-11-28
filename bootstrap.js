// Requests live inside the selected Zotero data directory, in an owner-only folder.
var timer, inbox, busy = false;
function install() {}
function uninstall() {}

async function startup({rootURI, id}) {
  await Zotero.initializationPromise;
  inbox = PathUtils.join(Zotero.DataDirectory.dir, ".paperbridge-cli");
  await IOUtils.makeDirectory(inbox, {permissions: 0o700, ignoreExisting: true});
  Services.scriptloader.loadSubScript(rootURI + "bilingual.js", this);
  PaperBridgeReader.start(id);
  timer = setInterval(() => { drain().catch(e => Zotero.logError(e)); }, 1000);
}
function shutdown() { clearInterval(timer); PaperBridgeReader.stop(); }

async function drain() {
  if (busy) return;
  busy = true;
  try {
    for (const path of await IOUtils.getChildren(inbox)) {
      if (!/^task-[0-9a-f]{32}\.json$/.test(PathUtils.filename(path))) continue;
      const reply = path + ".reply";
      let result;
      try {
        if (await IOUtils.exists(reply)) {
          await IOUtils.remove(path);
          continue;
        }
        const req = JSON.parse(await IOUtils.readUTF8(path));
        result = {ok: true, ...await execute(req, path + ".files")};
      } catch (e) {
        result = {ok: false, error: String(e.message || e)};
      }
      await IOUtils.remove(path + ".files", {recursive: true, ignoreAbsent: true});
      await IOUtils.writeUTF8(reply, JSON.stringify(result), {tmpPath: reply + ".tmp"});
      await IOUtils.remove(path, {ignoreAbsent: true});
    }
  } finally { busy = false; }
}
async function execute(req, files) {
  const libraryID = Zotero.Libraries.userLibraryID;
  if (req.action === "search") {
    const search = new Zotero.Search();
    search.libraryID = libraryID;
    search.addCondition("title", "contains", req.query);
    search.addCondition("noChildren", "true");
    const ids = await search.search();
    const items = (await Zotero.Items.getAsync(ids)).filter(item => item.isRegularItem());
    return {total: items.length, items: items.slice(0, 50).map(item => ({
      key: item.key, title: item.getField("title"), date: item.getField("date")
    }))};
  }
  const item = Zotero.Items.getByLibraryAndKey(libraryID, req.key);
  if (!item || item.deleted) throw new Error("找不到该个人库条目");
  const parent = item.isAttachment() ? item.parentItem : item;
  if (!parent?.isRegularItem() || parent.deleted) throw new Error("需要有文献父条目的附件或文献 key");
  const children = await Zotero.Items.getAsync(parent.getAttachments());
  if (req.action === "resolve") {
    const pdfs = children.filter(child => child.attachmentContentType === "application/pdf");
    if (item.isAttachment() && !pdfs.some(pdf => pdf.id === item.id)) throw new Error("指定附件不是 PDF");
    const selected = item.isAttachment() ? item : pdfs.length === 1 ? pdfs[0] : null;
    return {parent: parent.key, title: parent.getField("title"),
      pdfs: pdfs.map(pdf => ({key: pdf.key, title: pdf.getField("title"), filename: pdf.attachmentFilename})),
      source: selected ? {key: selected.key, path: await selected.getFilePathAsync()} : null};
  }
  if (req.action !== "attach" || !/^[a-f0-9]{64}\.(pdf|md)$/.test(req.blob))
    throw new Error("无效附件请求");
  // Content-addressed filenames survive restarts and a lost reply.
  const filename = "PaperBridge-" + req.blob;
  const existing = children.find(child => child.attachmentFilename === filename);
  if (existing) return {parent: parent.key, attachment: existing.key, reused: true};
  const attachment = await Zotero.Attachments.importFromFile({
    parentItemID: parent.id, file: Zotero.File.pathToFile(PathUtils.join(files, filename)),
    title: req.title, contentType: filename.endsWith(".pdf") ? "application/pdf" : "text/markdown"
  });
  return {parent: parent.key, attachment: attachment.key, reused: false};
}
