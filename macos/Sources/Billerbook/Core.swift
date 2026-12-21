import Foundation

/// Where things live. In the app bundle: Node in Contents/MacOS, the engine in Contents/Resources/app.
/// From source (swift run): the repository and the node on PATH, or BILLERBOOK_ROOT / BILLERBOOK_NODE.
enum Paths {
    static let bundled = Bundle.main.bundleURL.pathExtension == "app"

    static var node: URL {
        let env = ProcessInfo.processInfo.environment
        if let n = env["BILLERBOOK_NODE"] { return URL(fileURLWithPath: n) }
        let inBundle = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/billerbook-node")
        if FileManager.default.isExecutableFile(atPath: inBundle.path) { return inBundle }
        let dirs = (env["PATH"] ?? "").split(separator: ":").map(String.init) + ["/opt/homebrew/bin", "/usr/local/bin"]
        for dir in dirs {
            let c = URL(fileURLWithPath: dir).appendingPathComponent("node")
            if FileManager.default.isExecutableFile(atPath: c.path) { return c }
        }
        return inBundle
    }

    static var engine: URL {
        if let r = ProcessInfo.processInfo.environment["BILLERBOOK_ROOT"] { return URL(fileURLWithPath: r) }
        if let res = Bundle.main.resourceURL?.appendingPathComponent("app"),
           FileManager.default.fileExists(atPath: res.appendingPathComponent("server.mjs").path) { return res }
        // swift run from macos/: the repository is one level up from the package.
        var dir = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { dir.deleteLastPathComponent() }
        return dir
    }

    /// Same folder the Electron app used (userData), so projects and settings carry over.
    static let data: URL = {
        if let d = ProcessInfo.processInfo.environment["BILLERBOOK_DATA"] { return URL(fileURLWithPath: d) }
        let u = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Billerbook")
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }()
}

/// Starts the layout and print engine (server.mjs) as a Node helper, or reuses one that is
/// already running (for example started by an MCP client).
final class Core {
    private var process: Process?
    private var lifeline: Pipe?
    private(set) var base: URL?

    struct Info: Decodable { let port: Int; let pid: Int?; let version: String? }

    private func readInfo() -> Info? {
        guard let d = try? Data(contentsOf: Paths.data.appendingPathComponent("server.json")) else { return nil }
        return try? JSONDecoder().decode(Info.self, from: d)
    }

    private func alive(_ port: Int) async -> Bool {
        guard let url = URL(string: "http://127.0.0.1:\(port)/api/system") else { return false }
        var req = URLRequest(url: url); req.timeoutInterval = 2
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              (resp as? HTTPURLResponse)?.statusCode == 200,
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return obj["app"] as? String == "Billerbook"
    }

    var port: Int? { base?.port }

    func start() async throws -> URL {
        // Reuse only an engine of this very version: an older one (say a running 1.0 app) would
        // serve an editor that does not match this app.
        let mine = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        if let info = readInfo(), mine == nil || info.version == mine, await alive(info.port) {
            base = URL(string: "http://localhost:\(info.port)")
            return base!
        }
        var lastError = "no output"
        for port in [4580, 0] {
            let p = try launch(port: port)
            for _ in 0..<150 { // up to 30 s: the first start after an update compiles a lot
                try await Task.sleep(nanoseconds: 200_000_000)
                if !p.isRunning { lastError = tail(); break }
                if let info = readInfo(), info.pid == Int(p.processIdentifier), await alive(info.port) {
                    base = URL(string: "http://localhost:\(info.port)")
                    return base!
                }
            }
            if p.isRunning { p.terminate() }
        }
        throw NSError(domain: "Billerbook", code: 1, userInfo: [NSLocalizedDescriptionKey: "The Billerbook engine did not start.\n\n\(lastError)"])
    }

    private var logURL: URL { Paths.data.appendingPathComponent("engine.log") }

    private func tail() -> String {
        guard let s = try? String(contentsOf: logURL, encoding: .utf8) else { return "no output" }
        return String(s.suffix(1500))
    }

    private func launch(port: Int) throws -> Process {
        let p = Process()
        p.executableURL = Paths.node
        p.arguments = ["--disable-warning=ExperimentalWarning", Paths.engine.appendingPathComponent("server.mjs").path]
        p.currentDirectoryURL = Paths.engine
        var env = ProcessInfo.processInfo.environment
        env["BILLERBOOK_DATA"] = Paths.data.path
        env["BILLERBOOK_PORT"] = String(port)
        env["BILLERBOOK_APP"] = "macos"
        env.removeValue(forKey: "ELECTRON_RUN_AS_NODE")
        p.environment = env
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        if let h = try? FileHandle(forWritingTo: logURL) { p.standardOutput = h; p.standardError = h }
        // The engine reads this pipe and quits when it closes, so it never outlives the app.
        let lifeline = Pipe()
        p.standardInput = lifeline
        try p.run()
        self.lifeline = lifeline
        process = p
        return p
    }

    func stop() {
        guard let p = process, p.isRunning else { return }
        if let info = readInfo(), info.pid == Int(p.processIdentifier) {
            try? FileManager.default.removeItem(at: Paths.data.appendingPathComponent("server.json"))
        }
        p.terminate()
        let deadline = Date().addingTimeInterval(2)
        while p.isRunning && Date() < deadline { usleep(50_000) }
        if p.isRunning { kill(p.processIdentifier, SIGKILL) }
    }
}
