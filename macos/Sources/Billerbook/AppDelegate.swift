import AppKit

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let core = Core()
    let updater = Updater()
    var editor: EditorWindowController?

    var version: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "dev" }

    private var sigterm: DispatchSourceSignal?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = MainMenu.build(target: self)
        // A plain `kill` (logout, scripts) should still stop the engine cleanly.
        signal(SIGTERM, SIG_IGN)
        sigterm = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        sigterm?.setEventHandler { NSApp.terminate(nil) }
        sigterm?.resume()
        Task { @MainActor in
            do {
                let base = try await core.start()
                editor = EditorWindowController(base: base)
                editor?.showWindow(nil)
                NSApp.activate(ignoringOtherApps: true)
                updater.startSchedule()
            } catch {
                let a = NSAlert()
                a.messageText = "Billerbook could not start"
                a.informativeText = error.localizedDescription
                a.alertStyle = .critical
                a.runModal()
                NSApp.terminate(nil)
            }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag, let base = core.base {
            if editor?.window == nil || editor?.window?.isVisible == false { editor = EditorWindowController(base: base) }
            editor?.showWindow(nil)
        }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationWillTerminate(_ notification: Notification) { core.stop() }
    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    // MARK: menu actions

    @objc func showAbout(_ sender: Any?) {
        let credits = NSMutableAttributedString(string: "Open source under AGPL-3.0.\nBuilt with Claude.\n")
        let link = NSAttributedString(string: "billerbook.heidrich-digital.de", attributes: [.link: URL(string: "https://billerbook.heidrich-digital.de")!])
        credits.append(link)
        credits.addAttributes([.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.secondaryLabelColor], range: NSRange(location: 0, length: credits.length - link.length))
        NSApp.orderFrontStandardAboutPanel(options: [
            .applicationName: "Billerbook",
            .applicationVersion: version,
            .version: "",
            .credits: credits,
            NSApplication.AboutPanelOptionKey(rawValue: "Copyright"): "© 2026 Till Heidrich",
        ])
    }

    @objc func checkForUpdates(_ sender: Any?) { updater.check(manual: true) }

    @objc func showDataFolder(_ sender: Any?) { NSWorkspace.shared.open(Paths.data) }

    @objc func showExports(_ sender: Any?) {
        Task { @MainActor in
            var dir = FileManager.default.urls(for: .desktopDirectory, in: .userDomainMask)[0].appendingPathComponent("Billerbook-Export")
            if let base = core.base, let (data, _) = try? await URLSession.shared.data(from: base.appendingPathComponent("api/system")),
               let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let e = obj["exports"] as? String {
                dir = URL(fileURLWithPath: e)
            }
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            NSWorkspace.shared.open(dir)
        }
    }

    @objc func installLightroomPlugin(_ sender: Any?) {
        guard let base = core.base else { return }
        Task { @MainActor in
            var req = URLRequest(url: base.appendingPathComponent("api/lightroom/install-plugin"))
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "content-type")
            req.setValue(base.absoluteString, forHTTPHeaderField: "origin")
            let a = NSAlert()
            do {
                let (data, resp) = try await URLSession.shared.data(for: req)
                let obj = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
                guard (resp as? HTTPURLResponse)?.statusCode == 200 else { throw NSError(domain: "Billerbook", code: 2, userInfo: [NSLocalizedDescriptionKey: obj["error"] as? String ?? "Install failed"]) }
                a.messageText = "Lightroom plug-in installed"
                a.informativeText = "\(obj["installed"] as? String ?? "")\n\nRestart Lightroom Classic. Billerbook then keeps a collection per edition under “Billerbook” in the Collections panel."
            } catch {
                a.alertStyle = .warning
                a.messageText = "Billerbook"
                a.informativeText = error.localizedDescription
            }
            if let w = editor?.window { a.beginSheetModal(for: w, completionHandler: nil) } else { a.runModal() }
        }
    }

    @objc func openWebsite(_ sender: Any?) { NSWorkspace.shared.open(URL(string: "https://billerbook.heidrich-digital.de")!) }
    @objc func openSource(_ sender: Any?) { NSWorkspace.shared.open(URL(string: "https://github.com/tillheidrich/billerbook")!) }
    @objc func reportIssue(_ sender: Any?) { NSWorkspace.shared.open(URL(string: "https://github.com/tillheidrich/billerbook/issues/new/choose")!) }
}
