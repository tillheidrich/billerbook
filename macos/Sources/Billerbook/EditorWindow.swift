import AppKit
import WebKit

/// The bridge the editor (public/app.js) sees as window.billerbook, the same API the Electron
/// preload offered: desktop flag, real file paths for dropped files, native pickers, Finder.
private let bridgeScript = """
(() => {
  const paths = new Map();
  const key = (name, size) => name + '|' + size;
  const call = (cmd, args) => window.webkit.messageHandlers.billerbook.postMessage(Object.assign({ cmd }, args || {}));
  window.__billerbookPaths = (list) => { for (const p of list) paths.set(key(p.name, p.size), p.path); };
  window.billerbook = Object.freeze({
    desktop: true,
    native: true,
    pathFor: (f) => (f ? paths.get(key(f.name, f.size)) || null : null),
    pick: (kind, prompt) => call('pick', { kind: kind || 'folder', prompt: prompt || '' }),
    reveal: (p) => call('reveal', { path: String(p || '') }),
  });
  const mark = () => document.documentElement.classList.add('desktop', 'native');
  if (document.documentElement) mark(); else document.addEventListener('DOMContentLoaded', mark);
  // The top bar doubles as the window's title bar: drag to move, double-click to zoom.
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !e.target.closest) return;
    if (!e.target.closest('.top')) return;
    if (e.target.closest('button,input,select,textarea,a,label,.editions,[contenteditable],[draggable="true"]')) return;
    call('titlebar', { double: e.detail === 2 });
  }, true);
})();
"""

/// WKWebView that remembers the real paths of files dragged in from Finder, so the editor can
/// link photos where they are instead of uploading copies (like webUtils.getPathForFile in Electron).
final class EditorWebView: WKWebView {
    func publishPaths(_ urls: [URL]) {
        let list: [[String: Any]] = urls.compactMap { u in
            let size = (try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
            return ["name": u.lastPathComponent, "size": size, "path": u.path]
        }
        guard !list.isEmpty, let data = try? JSONSerialization.data(withJSONObject: list),
              let json = String(data: data, encoding: .utf8) else { return }
        evaluateJavaScript("window.__billerbookPaths && window.__billerbookPaths(\(json))")
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        let urls = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        publishPaths(urls)
        return super.draggingEntered(sender)
    }
}

final class EditorWindowController: NSWindowController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, WKDownloadDelegate, NSWindowDelegate {
    let base: URL
    private(set) var web: EditorWebView!
    private var lastMouseDown: NSEvent?
    private var monitor: Any?
    private var downloadTargets: [ObjectIdentifier: URL] = [:]

    init(base: URL) {
        self.base = base
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1500, height: 960),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                              backing: .buffered, defer: false)
        window.title = "Billerbook"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.minSize = NSSize(width: 1100, height: 700)
        window.tabbingMode = .disallowed
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("BillerbookEditor")
        super.init(window: window)
        window.delegate = self

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.preferences.isElementFullscreenEnabled = true
        config.userContentController.addUserScript(WKUserScript(source: bridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "billerbook")
        web = EditorWebView(frame: window.contentView!.bounds, configuration: config)
        web.autoresizingMask = [.width, .height]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsMagnification = false
        web.allowsBackForwardNavigationGestures = false
        web.setValue(false, forKey: "drawsBackground")
        #if DEBUG
        if #available(macOS 13.3, *) { web.isInspectable = true }
        #endif
        window.contentView = web
        window.backgroundColor = .windowBackgroundColor
        web.load(URLRequest(url: base))

        // performDrag needs the original mouse-down event; the page reports the click afterwards.
        monitor = NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] ev in
            if ev.window === self?.window { self?.lastMouseDown = ev }
            return ev
        }
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    deinit { if let m = monitor { NSEvent.removeMonitor(m) } }

    private func sameOrigin(_ url: URL?) -> Bool {
        guard let u = url else { return false }
        return u.scheme == base.scheme && u.host == base.host && u.port == base.port
    }

    private func openOutside(_ url: URL) {
        if ["https", "http", "mailto"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
    }

    // MARK: bridge

    func userContentController(_ uc: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard origin.host == base.host, origin.port == base.port ?? 0, let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else {
            replyHandler(nil, "refused"); return
        }
        switch cmd {
        case "pick":
            let panel = NSOpenPanel()
            let file = (body["kind"] as? String) == "file"
            panel.canChooseFiles = file
            panel.canChooseDirectories = !file
            panel.canCreateDirectories = !file
            panel.allowsMultipleSelection = false
            panel.message = body["prompt"] as? String ?? ""
            panel.beginSheetModal(for: window!) { r in replyHandler(r == .OK ? panel.url?.path : nil, nil) }
        case "reveal":
            if let p = body["path"] as? String, p.hasPrefix("/") {
                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: p)])
            }
            replyHandler(nil, nil)
        case "titlebar":
            if body["double"] as? Bool == true { window?.performZoom(nil) }
            else if let ev = lastMouseDown, ProcessInfo.processInfo.systemUptime - ev.timestamp < 2 { window?.performDrag(with: ev) }
            replyHandler(nil, nil)
        default:
            replyHandler(nil, "unknown")
        }
    }

    // MARK: navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { decisionHandler(.download); return }
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if sameOrigin(url) || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" { decisionHandler(.allow); return }
        openOutside(url)
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disp = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        if !response.canShowMIMEType || disp.lowercased().hasPrefix("attachment") { decisionHandler(.download) } else { decisionHandler(.allow) }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { showLoadError(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showLoadError(error) }

    private func showLoadError(_ error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self else { return }
            if self.web.url == nil || !self.sameOrigin(self.web.url) { self.web.load(URLRequest(url: self.base)) }
        }
    }

    // MARK: downloads (exports, packages)

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
        var target = dir.appendingPathComponent(suggestedFilename)
        let stem = target.deletingPathExtension().lastPathComponent, ext = target.pathExtension
        var n = 2
        while FileManager.default.fileExists(atPath: target.path) {
            target = dir.appendingPathComponent(ext.isEmpty ? "\(stem) \(n)" : "\(stem) \(n).\(ext)"); n += 1
        }
        downloadTargets[ObjectIdentifier(download)] = target
        completionHandler(target)
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let t = downloadTargets.removeValue(forKey: ObjectIdentifier(download)) { NSWorkspace.shared.activateFileViewerSelecting([t]) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloadTargets.removeValue(forKey: ObjectIdentifier(download))
        NSAlert(error: error).runModal()
    }

    // MARK: UI: links that open windows, dialogs, file inputs

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if sameOrigin(url) { webView.load(action.request) } else { openOutside(url) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message
        a.beginSheetModal(for: window!) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window!) { r in completionHandler(r == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.stringValue = defaultText ?? ""
        a.accessoryView = field
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.window.initialFirstResponder = field
        a.beginSheetModal(for: window!) { r in completionHandler(r == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        panel.beginSheetModal(for: window!) { [weak self] r in
            let urls = r == .OK ? panel.urls : nil
            if let urls { self?.web.publishPaths(urls) }
            completionHandler(urls)
        }
    }

    // MARK: View menu

    @objc func reloadEditor(_ sender: Any?) { web.reload() }
    @objc func zoomReset(_ sender: Any?) { web.pageZoom = 1 }
    @objc func zoomIn(_ sender: Any?) { web.pageZoom = min(2, web.pageZoom + 0.1) }
    @objc func zoomOut(_ sender: Any?) { web.pageZoom = max(0.6, web.pageZoom - 0.1) }
}
