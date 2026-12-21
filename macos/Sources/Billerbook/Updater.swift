import AppKit
import Security

/// Updates from GitHub Releases. The new app is only installed if it carries a valid signature
/// from the same developer team as the running app; otherwise the release page opens instead.
final class Updater {
    private let api = URL(string: "https://api.github.com/repos/tillheidrich/billerbook/releases/latest")!
    private let releases = URL(string: "https://github.com/tillheidrich/billerbook/releases/latest")!
    private var timer: Timer?
    private var busy = false

    private var current: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0" }

    func startSchedule() {
        guard Paths.bundled else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in self?.check(manual: false) }
        timer = Timer.scheduledTimer(withTimeInterval: 6 * 3600, repeats: true) { [weak self] _ in self?.check(manual: false) }
    }

    static func newer(_ a: String, than b: String) -> Bool {
        let pa = a.split(separator: ".").map { Int($0.prefix { $0.isNumber }) ?? 0 }
        let pb = b.split(separator: ".").map { Int($0.prefix { $0.isNumber }) ?? 0 }
        for i in 0..<max(pa.count, pb.count) {
            let x = i < pa.count ? pa[i] : 0, y = i < pb.count ? pb[i] : 0
            if x != y { return x > y }
        }
        return false
    }

    private struct Release: Decodable {
        struct Asset: Decodable { let name: String; let browser_download_url: URL }
        let tag_name: String; let html_url: URL; let assets: [Asset]
    }

    @MainActor private func say(_ title: String, _ text: String = "") {
        let a = NSAlert(); a.messageText = title; a.informativeText = text; a.runModal()
    }

    func check(manual: Bool) {
        if busy { return }
        guard Paths.bundled else { if manual { Task { @MainActor in say("Updates are available in the installed app only.") } }; return }
        busy = true
        Task { @MainActor in
            defer { busy = false }
            do {
                var req = URLRequest(url: api); req.setValue("application/vnd.github+json", forHTTPHeaderField: "accept")
                let (data, _) = try await URLSession.shared.data(for: req)
                let rel = try JSONDecoder().decode(Release.self, from: data)
                let version = rel.tag_name.hasPrefix("v") ? String(rel.tag_name.dropFirst()) : rel.tag_name
                guard Updater.newer(version, than: current) else {
                    if manual { say("You are up to date (\(current)).") }
                    return
                }
                let arm = Updater.isArm
                let asset = rel.assets.first { $0.name.hasSuffix(".zip") && $0.name.contains("mac") && ($0.name.contains("arm64") == arm) }
                let a = NSAlert()
                a.messageText = "Billerbook \(version) is available"
                a.informativeText = "You have \(current). Install it now? Billerbook restarts, your projects stay where they are."
                a.addButton(withTitle: "Install and Restart"); a.addButton(withTitle: "Later"); a.addButton(withTitle: "What's New")
                switch a.runModal() {
                case .alertFirstButtonReturn:
                    guard let asset else { NSWorkspace.shared.open(rel.html_url); return }
                    try await install(from: asset.browser_download_url)
                case .alertThirdButtonReturn:
                    NSWorkspace.shared.open(rel.html_url)
                default: break
                }
            } catch {
                if manual { say("Update check failed", error.localizedDescription) }
            }
        }
    }

    static var isArm: Bool {
        var v: Int32 = 0; var s = MemoryLayout<Int32>.size
        // Also true for this x86_64 build running under Rosetta on Apple silicon.
        if sysctlbyname("hw.optional.arm64", &v, &s, nil, 0) == 0 { return v == 1 }
        #if arch(arm64)
        return true
        #else
        return false
        #endif
    }

    private func teamID(of code: SecStaticCode) -> String? {
        var info: CFDictionary?
        guard SecCodeCopySigningInformation(code, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess,
              let d = info as? [String: Any] else { return nil }
        return d[kSecCodeInfoTeamIdentifier as String] as? String
    }

    private func ownTeamID() -> String? {
        var code: SecStaticCode?
        guard SecStaticCodeCreateWithPath(Bundle.main.bundleURL as CFURL, [], &code) == errSecSuccess, let code else { return nil }
        return teamID(of: code)
    }

    @MainActor private func install(from url: URL) async throws {
        let (zip, _) = try await URLSession.shared.download(from: url)
        let work = FileManager.default.temporaryDirectory.appendingPathComponent("billerbook-update-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        let unzip = Process()
        unzip.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
        unzip.arguments = ["-x", "-k", zip.path, work.path]
        try unzip.run(); unzip.waitUntilExit()
        guard unzip.terminationStatus == 0,
              let app = try FileManager.default.contentsOfDirectory(at: work, includingPropertiesForKeys: nil).first(where: { $0.pathExtension == "app" })
        else { throw NSError(domain: "Billerbook", code: 10, userInfo: [NSLocalizedDescriptionKey: "The update could not be unpacked."]) }

        var code: SecStaticCode?
        guard SecStaticCodeCreateWithPath(app as CFURL, [], &code) == errSecSuccess, let code,
              SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSStrictValidate | kSecCSCheckNestedCode), nil) == errSecSuccess,
              let mine = ownTeamID(), teamID(of: code) == mine
        else { throw NSError(domain: "Billerbook", code: 11, userInfo: [NSLocalizedDescriptionKey: "The downloaded update is not signed by the Billerbook developer. Nothing was installed."]) }

        let target = Bundle.main.bundleURL
        guard FileManager.default.isWritableFile(atPath: target.deletingLastPathComponent().path) else {
            NSWorkspace.shared.open(releases); return
        }
        // A small script swaps the app once this process has quit, then starts the new one.
        let script = """
        while /bin/kill -0 \(getpid()) 2>/dev/null; do sleep 0.2; done
        /bin/rm -rf "$1.previous" && /bin/mv "$1" "$1.previous" && /bin/mv "$2" "$1" && /bin/rm -rf "$1.previous"
        /usr/bin/xattr -dr com.apple.quarantine "$1" 2>/dev/null
        /usr/bin/open "$1"
        /bin/rm -rf "$3"
        """
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", script, "sh", target.path, app.path, work.path]
        try p.run()
        NSApp.terminate(nil)
    }
}
